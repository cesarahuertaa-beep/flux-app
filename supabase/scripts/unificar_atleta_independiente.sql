-- ============================================================================
-- FLUX: Unificación del Perfil Personal bajo el Modelo Atleta Independiente
-- ----------------------------------------------------------------------------
-- Objetivo:
--   1. Eliminar la necesidad del "paciente sombra" (nutriologo_id = myId +
--      objetivo = 'Mi entrenamiento personal') a nivel de backend.
--   2. Garantizar que todo usuario con rol operativo/profesional (superadmin,
--      nutriologo, nutriologo_estudiante, staff) use su fila única de Atleta
--      Independiente (nutriologo_id IS NULL, auth_id = profile.id) con
--      plan_tipo = 'premium' y premium_origen ('staff' | 'profesional').
--   3. Migrar IN-PLACE las filas sombra existentes conservando exactamente
--      el mismo clientes.id para garantizar 0% pérdida de ciclos, rutinas,
--      dietas, fotos, métricas, pasos ni expedientes clínicos.
--
-- Seguro e idempotente: se puede ejecutar en Supabase → SQL Editor.
-- ============================================================================

-- 1. Asegurar columna premium_origen en public.clientes
ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS premium_origen text; -- null | 'pago' | 'staff' | 'patrocinado' | 'profesional'

-- 2. Actualizar verificar_premium_cliente para cubrir staff, profesional y patrocinado
CREATE OR REPLACE FUNCTION public.verificar_premium_cliente(p_cliente uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.clientes%ROWTYPE;
  v_ok boolean := false;
  v_pat public.premium_patrocinado%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.clientes WHERE id = p_cliente;
  IF c.id IS NULL OR c.auth_id IS DISTINCT FROM auth.uid() THEN
    RETURN NULL;
  END IF;

  IF c.premium_origen = 'staff' THEN
    v_ok := EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = c.auth_id
        AND role = 'staff'
        AND COALESCE(activo, true) = true
    );
  ELSIF c.premium_origen = 'profesional' THEN
    v_ok := EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = c.auth_id
        AND role IN ('superadmin', 'nutriologo', 'nutriologo_estudiante')
        AND COALESCE(activo, true) = true
        AND COALESCE(bloqueado, false) = false
    );
  ELSIF c.premium_origen = 'patrocinado' THEN
    SELECT * INTO v_pat
      FROM public.premium_patrocinado
     WHERE miembro_profile_id = c.auth_id
       AND desactivado_en IS NULL;
    IF v_pat.id IS NOT NULL THEN
      v_ok := EXISTS (
        SELECT 1 FROM public.profiles s
         WHERE s.id = v_pat.patrocinador_id
           AND COALESCE(s.activo, true) = true
           AND COALESCE(s.bloqueado, false) = false
      ) AND EXISTS (
        SELECT 1 FROM public.profiles m
         WHERE m.id = c.auth_id
           AND m.role = 'administrativo'
           AND m.nutriologo_id = v_pat.patrocinador_id
           AND COALESCE(m.activo, true) = true
      );
    END IF;
  ELSE
    -- origen 'pago' o NULL: lo gestiona el flujo normal de recibos civiles
    RETURN c.plan_tipo;
  END IF;

  IF v_ok THEN
    UPDATE public.clientes
       SET plan_tipo = 'premium', activo = true, deactivated_at = NULL
     WHERE id = c.id;
    RETURN 'premium';
  ELSE
    UPDATE public.clientes
       SET plan_tipo = 'estandar', premium_origen = NULL
     WHERE id = c.id;
    IF c.premium_origen = 'patrocinado' THEN
      UPDATE public.premium_patrocinado
         SET desactivado_en = now()
       WHERE miembro_profile_id = c.auth_id
         AND desactivado_en IS NULL;
    END IF;
    RETURN 'estandar';
  END IF;
END;
$$;

-- 3. Trigger unificado: Staff + Profesionales (superadmin/nutriologo/estudiante)
--    siempre tienen su fila de Atleta Independiente (nutriologo_id IS NULL) en Premium.
CREATE OR REPLACE FUNCTION public.sync_staff_premium()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cli public.clientes%ROWTYPE;
  v_origen text := NULL;
BEGIN
  IF NEW.role = 'staff' AND COALESCE(NEW.activo, true) = true THEN
    v_origen := 'staff';
  ELSIF NEW.role IN ('superadmin', 'nutriologo', 'nutriologo_estudiante')
    AND COALESCE(NEW.activo, true) = true THEN
    v_origen := 'profesional';
  END IF;

  IF v_origen IS NOT NULL THEN
    SELECT * INTO v_cli
      FROM public.clientes
     WHERE nutriologo_id IS NULL
       AND (
         auth_id = NEW.id
         OR (NEW.email IS NOT NULL AND lower(trim(email)) = lower(trim(NEW.email)))
       )
     ORDER BY (CASE WHEN auth_id = NEW.id THEN 0 ELSE 1 END), created_at ASC
     LIMIT 1;

    IF v_cli.id IS NULL THEN
      INSERT INTO public.clientes (nombre, email, auth_id, activo, nutriologo_id, plan_tipo, premium_origen)
      VALUES (COALESCE(NULLIF(trim(NEW.nombre), ''), 'Atleta'), NEW.email, NEW.id, true, NULL, 'premium', v_origen);
    ELSE
      UPDATE public.clientes
         SET plan_tipo = 'premium',
             premium_origen = v_origen,
             activo = true,
             deactivated_at = NULL,
             auth_id = COALESCE(auth_id, NEW.id),
             email = COALESCE(NULLIF(trim(email), ''), NEW.email)
       WHERE id = v_cli.id;
    END IF;
  ELSIF TG_OP = 'UPDATE'
    AND OLD.role IN ('staff', 'superadmin', 'nutriologo', 'nutriologo_estudiante')
    AND (NEW.role NOT IN ('staff', 'superadmin', 'nutriologo', 'nutriologo_estudiante') OR COALESCE(NEW.activo, true) = false) THEN
    UPDATE public.clientes
       SET plan_tipo = 'estandar', premium_origen = NULL
     WHERE auth_id = NEW.id
       AND nutriologo_id IS NULL
       AND premium_origen IN ('staff', 'profesional');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_staff_premium ON public.profiles;
CREATE TRIGGER trg_sync_staff_premium
  AFTER INSERT OR UPDATE OF role, activo ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_staff_premium();

-- 4. Migración IN-PLACE de filas sombra existentes (0% pérdida de datos)
DO $$
DECLARE
  rec public.clientes%ROWTYPE;
  v_owner_id uuid;
  v_prof public.profiles%ROWTYPE;
  v_other public.clientes%ROWTYPE;
  v_origen text;
  v_plan text;
  v_shadow_has_data boolean;
  v_other_has_data boolean;
BEGIN
  FOR rec IN
    SELECT *
      FROM public.clientes
     WHERE objetivo = 'Mi entrenamiento personal'
        OR (nutriologo_id IS NOT NULL AND auth_id IS NOT NULL AND auth_id = nutriologo_id)
     ORDER BY created_at ASC
  LOOP
    v_owner_id := COALESCE(rec.auth_id, rec.nutriologo_id);
    SELECT * INTO v_prof FROM public.profiles WHERE id = v_owner_id;

    -- Si por alguna razón no existe perfil por ID, intentar por email
    IF v_prof.id IS NULL AND rec.email IS NOT NULL AND trim(rec.email) <> '' THEN
      SELECT * INTO v_prof
        FROM public.profiles
       WHERE lower(trim(email)) = lower(trim(rec.email))
       ORDER BY created_at ASC
       LIMIT 1;
      IF v_prof.id IS NOT NULL THEN
        v_owner_id := v_prof.id;
      END IF;
    END IF;

    v_origen := CASE
      WHEN v_prof.role = 'staff' AND COALESCE(v_prof.activo, true) = true THEN 'staff'
      WHEN v_prof.role IN ('superadmin', 'nutriologo', 'nutriologo_estudiante') AND COALESCE(v_prof.activo, true) = true THEN 'profesional'
      ELSE NULL
    END;
    v_plan := CASE
      WHEN v_origen IS NOT NULL THEN 'premium'
      ELSE COALESCE(NULLIF(rec.plan_tipo, ''), 'estandar')
    END;

    -- Buscar si ya existe otra fila civil limpia (nutriologo_id IS NULL) para el mismo usuario
    SELECT * INTO v_other
      FROM public.clientes
     WHERE id <> rec.id
       AND nutriologo_id IS NULL
       AND (
         (v_owner_id IS NOT NULL AND auth_id = v_owner_id)
         OR (rec.email IS NOT NULL AND trim(rec.email) <> '' AND lower(trim(email)) = lower(trim(rec.email)))
       )
     ORDER BY created_at ASC
     LIMIT 1;

    IF v_other.id IS NULL THEN
      -- Caso principal: promover la fila sombra IN-PLACE conservando exactamente su ID y todo su historial
      UPDATE public.clientes
         SET nutriologo_id = NULL,
             auth_id = COALESCE(auth_id, v_owner_id),
             objetivo = NULL,
             plan_tipo = v_plan,
             premium_origen = COALESCE(v_origen, premium_origen),
             activo = true,
             deactivated_at = NULL
       WHERE id = rec.id;
    ELSE
      -- Caso borde: el usuario tenía tanto fila sombra como fila civil.
      -- Verificar cuál tiene datos reales para no perder absolutamente nada.
      v_shadow_has_data :=
        EXISTS (SELECT 1 FROM public.ciclos WHERE cliente_id = rec.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.rutinas WHERE cliente_id = rec.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.nutricion WHERE cliente_id = rec.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.progreso WHERE cliente_id = rec.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.metricas_progreso WHERE cliente_id = rec.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.pasos_diarios WHERE cliente_id = rec.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.rutina_sesiones WHERE cliente_id = rec.id LIMIT 1)
        OR rec.expediente_clinico IS NOT NULL;

      v_other_has_data :=
        EXISTS (SELECT 1 FROM public.ciclos WHERE cliente_id = v_other.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.rutinas WHERE cliente_id = v_other.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.nutricion WHERE cliente_id = v_other.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.progreso WHERE cliente_id = v_other.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.metricas_progreso WHERE cliente_id = v_other.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.pasos_diarios WHERE cliente_id = v_other.id LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.rutina_sesiones WHERE cliente_id = v_other.id LIMIT 1)
        OR v_other.expediente_clinico IS NOT NULL;

      IF v_shadow_has_data AND NOT v_other_has_data THEN
        DELETE FROM public.clientes WHERE id = v_other.id;
        UPDATE public.clientes
           SET nutriologo_id = NULL,
               auth_id = COALESCE(auth_id, v_owner_id),
               objetivo = NULL,
               plan_tipo = v_plan,
               premium_origen = COALESCE(v_origen, premium_origen),
               activo = true,
               deactivated_at = NULL
         WHERE id = rec.id;
      ELSIF NOT v_shadow_has_data THEN
        DELETE FROM public.clientes WHERE id = rec.id;
        UPDATE public.clientes
           SET auth_id = COALESCE(auth_id, v_owner_id),
               plan_tipo = CASE WHEN v_origen IS NOT NULL THEN 'premium' ELSE plan_tipo END,
               premium_origen = COALESCE(v_origen, premium_origen),
               activo = true,
               deactivated_at = NULL
         WHERE id = v_other.id;
      ELSE
        -- Ambas filas tienen datos: promover la sombra sin eliminar ninguna (0% pérdida)
        UPDATE public.clientes
           SET nutriologo_id = NULL,
               auth_id = COALESCE(auth_id, v_owner_id),
               objetivo = NULL,
               plan_tipo = v_plan,
               premium_origen = COALESCE(v_origen, premium_origen),
               activo = true,
               deactivated_at = NULL
         WHERE id = rec.id;
      END IF;
    END IF;
  END LOOP;
END;
$$;

-- 5. Backfill: garantizar fila Atleta Independiente Premium para todo staff/profesional activo
UPDATE public.profiles
   SET role = role
 WHERE role IN ('staff', 'superadmin', 'nutriologo', 'nutriologo_estudiante')
   AND COALESCE(activo, true) = true;

GRANT EXECUTE ON FUNCTION public.verificar_premium_cliente(uuid) TO authenticated;

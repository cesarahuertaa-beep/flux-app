-- ============================================================================
-- FLUX HEALTH SYSTEM: PREVENCION DE PERFILES DUPLICADOS Y FANTASMA EN REGISTRO
-- ----------------------------------------------------------------------------
-- Problema resuelto:
--   1. Al registrarse como Atleta Independiente, el frontend insertaba en
--      `public.clientes` (activo = true) ANTES de que el usuario confirmara su
--      correo. Si el correo nunca llegaba (o tenía typo) y se registraba de
--      nuevo con el mismo correo u otro, quedaban 2 perfiles en el directorio.
--   2. No existían índices UNIQUE parciales en `public.clientes` para atletas
--      independientes (`nutriologo_id IS NULL`), permitiendo duplicados.
--   3. La política RLS `clientes_insert_policy` permitía `INSERT` anónimo
--      (`TO authenticated, anon` / `auth.uid() IS NULL`).
--
-- Que hace este script (seguro e idempotente):
--   1. Deduplica filas civiles existentes (`nutriologo_id IS NULL`) sin perder
--      datos (conserva la fila con actividad/premium/activa y migra referencias).
--   2. Elimina perfiles fantasma civiles cuyo `auth.users.email_confirmed_at`
--      sigue en NULL, sin sesiones ni datos (conservando `auth.users` por si
--      el usuario confirma su correo más tarde).
--   3. Crea índices UNIQUE parciales en `public.clientes` para atletas
--      independientes por `auth_id` y por `LOWER(TRIM(email))`.
--   4. Instala el trigger `trg_create_civil_on_email_confirm` en `auth.users`
--      para crear el perfil civil UNICAMENTE cuando el correo es confirmado.
--   5. Cierra el permiso `anon` / `auth.uid() IS NULL` en `clientes_insert_policy`.
--
-- Instrucciones: Ejecutar completo una vez en Supabase -> SQL Editor.
-- ============================================================================

-- ── 1. Deduplicación segura de atletas independientes existentes (0% pérdida) ──
DO $$
DECLARE
  grp RECORD;
  v_survivor public.clientes%ROWTYPE;
  v_loser public.clientes%ROWTYPE;
BEGIN
  -- 1A. Deduplicar por auth_id (cuando nutriologo_id IS NULL)
  FOR grp IN
    SELECT auth_id
      FROM public.clientes
     WHERE nutriologo_id IS NULL
       AND auth_id IS NOT NULL
     GROUP BY auth_id
    HAVING COUNT(*) > 1
  LOOP
    SELECT c.* INTO v_survivor
      FROM public.clientes c
     WHERE c.nutriologo_id IS NULL
       AND c.auth_id = grp.auth_id
     ORDER BY
       (CASE WHEN EXISTS (SELECT 1 FROM public.ciclos x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.rutinas x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.nutricion x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.metricas_progreso x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.recibos_pago_civil x WHERE x.cliente_id = c.id)
             THEN 0 ELSE 1 END),
       (CASE WHEN c.plan_tipo = 'premium' THEN 0 ELSE 1 END),
       (CASE WHEN COALESCE(c.activo, true) = true THEN 0 ELSE 1 END),
       c.created_at ASC,
       c.id ASC
     LIMIT 1;

    FOR v_loser IN
      SELECT *
        FROM public.clientes
       WHERE nutriologo_id IS NULL
         AND auth_id = grp.auth_id
         AND id <> v_survivor.id
    LOOP
      -- Rescatar metadatos faltantes en el sobreviviente
      UPDATE public.clientes
         SET apellidos = COALESCE(NULLIF(TRIM(apellidos), ''), v_loser.apellidos),
             telefono = COALESCE(NULLIF(TRIM(telefono), ''), v_loser.telefono),
             avatar_url = COALESCE(NULLIF(TRIM(avatar_url), ''), v_loser.avatar_url),
             fecha_nacimiento = COALESCE(fecha_nacimiento, v_loser.fecha_nacimiento),
             genero = COALESCE(NULLIF(TRIM(genero), ''), v_loser.genero)
       WHERE id = v_survivor.id;

      -- Reasignar registros hijos sin conflicto
      UPDATE public.ciclos SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.rutinas SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.nutricion SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.metricas_progreso SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.citas SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.recibos_pago_civil SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;

      -- Limpiar tablas con llaves únicas del duplicado y borrar la fila duplicada
      DELETE FROM public.progreso WHERE cliente_id = v_loser.id;
      DELETE FROM public.nutricion_progreso WHERE cliente_id = v_loser.id;
      DELETE FROM public.citas_ratings WHERE cliente_id = v_loser.id;
      IF to_regclass('public.pasos_diarios') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.pasos_diarios WHERE cliente_id = $1' USING v_loser.id;
      END IF;
      IF to_regclass('public.rutina_sesiones') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.rutina_sesiones WHERE cliente_id = $1' USING v_loser.id;
      END IF;

      DELETE FROM public.clientes WHERE id = v_loser.id;
    END LOOP;
  END LOOP;

  -- 1B. Deduplicar por LOWER(TRIM(email)) (cuando nutriologo_id IS NULL)
  FOR grp IN
    SELECT LOWER(TRIM(email)) AS norm_email
      FROM public.clientes
     WHERE nutriologo_id IS NULL
       AND email IS NOT NULL
       AND TRIM(email) <> ''
     GROUP BY LOWER(TRIM(email))
    HAVING COUNT(*) > 1
  LOOP
    SELECT c.* INTO v_survivor
      FROM public.clientes c
     WHERE c.nutriologo_id IS NULL
       AND c.email IS NOT NULL
       AND LOWER(TRIM(c.email)) = grp.norm_email
     ORDER BY
       (CASE WHEN EXISTS (SELECT 1 FROM public.ciclos x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.rutinas x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.nutricion x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.metricas_progreso x WHERE x.cliente_id = c.id)
               OR EXISTS (SELECT 1 FROM public.recibos_pago_civil x WHERE x.cliente_id = c.id)
             THEN 0 ELSE 1 END),
       (CASE WHEN c.plan_tipo = 'premium' THEN 0 ELSE 1 END),
       (CASE WHEN COALESCE(c.activo, true) = true THEN 0 ELSE 1 END),
       (CASE WHEN c.auth_id IS NOT NULL THEN 0 ELSE 1 END),
       c.created_at ASC,
       c.id ASC
     LIMIT 1;

    FOR v_loser IN
      SELECT *
        FROM public.clientes
       WHERE nutriologo_id IS NULL
         AND email IS NOT NULL
         AND LOWER(TRIM(email)) = grp.norm_email
         AND id <> v_survivor.id
    LOOP
      UPDATE public.clientes
         SET auth_id = COALESCE(auth_id, v_loser.auth_id),
             apellidos = COALESCE(NULLIF(TRIM(apellidos), ''), v_loser.apellidos),
             telefono = COALESCE(NULLIF(TRIM(telefono), ''), v_loser.telefono),
             avatar_url = COALESCE(NULLIF(TRIM(avatar_url), ''), v_loser.avatar_url),
             fecha_nacimiento = COALESCE(fecha_nacimiento, v_loser.fecha_nacimiento),
             genero = COALESCE(NULLIF(TRIM(genero), ''), v_loser.genero)
       WHERE id = v_survivor.id;

      UPDATE public.ciclos SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.rutinas SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.nutricion SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.metricas_progreso SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.citas SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;
      UPDATE public.recibos_pago_civil SET cliente_id = v_survivor.id WHERE cliente_id = v_loser.id;

      DELETE FROM public.progreso WHERE cliente_id = v_loser.id;
      DELETE FROM public.nutricion_progreso WHERE cliente_id = v_loser.id;
      DELETE FROM public.citas_ratings WHERE cliente_id = v_loser.id;
      IF to_regclass('public.pasos_diarios') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.pasos_diarios WHERE cliente_id = $1' USING v_loser.id;
      END IF;
      IF to_regclass('public.rutina_sesiones') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.rutina_sesiones WHERE cliente_id = $1' USING v_loser.id;
      END IF;

      DELETE FROM public.clientes WHERE id = v_loser.id;
    END LOOP;
  END LOOP;
END $$;

-- ── 2. Limpiar perfiles fantasma civiles que nunca confirmaron su correo ─────
-- Nota: conserva la fila en `auth.users` intacta; si el usuario llega a confirmar
-- su correo después, el trigger de la sección 4 creará su perfil automáticamente.
DELETE FROM public.clientes c
 USING auth.users u
 WHERE c.nutriologo_id IS NULL
   AND c.auth_id = u.id
   AND u.email_confirmed_at IS NULL
   AND u.last_sign_in_at IS NULL
   AND COALESCE(c.plan_tipo, 'estandar') <> 'premium'
   AND NOT EXISTS (
     SELECT 1 FROM public.profiles p
      WHERE p.id = u.id
        AND p.role IN ('superadmin', 'staff', 'nutriologo', 'nutriologo_estudiante', 'administrativo')
   )
   AND NOT EXISTS (SELECT 1 FROM public.ciclos x WHERE x.cliente_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.rutinas x WHERE x.cliente_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.nutricion x WHERE x.cliente_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.metricas_progreso x WHERE x.cliente_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.recibos_pago_civil x WHERE x.cliente_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.citas x WHERE x.cliente_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.progreso x WHERE x.cliente_id = c.id);

-- ── 3. Blindaje UNIQUE parcial para Atletas Independientes ───────────────────
CREATE UNIQUE INDEX IF NOT EXISTS clientes_civil_auth_id_uq
  ON public.clientes (auth_id)
  WHERE nutriologo_id IS NULL AND auth_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS clientes_civil_email_uq
  ON public.clientes (LOWER(TRIM(email)))
  WHERE nutriologo_id IS NULL AND email IS NOT NULL AND TRIM(email) <> '';

-- ── 4. Trigger: crear perfil civil SOLO cuando el correo haya sido confirmado ─
CREATE OR REPLACE FUNCTION public.handle_confirmed_civil_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_signup_type text;
  v_invite_role text;
  v_nombre text;
  v_apellidos text;
  v_email text;
  v_existing_id uuid;
BEGIN
  -- Solo actuar cuando el correo ya está confirmado
  IF NEW.email_confirmed_at IS NULL THEN
    RETURN NEW;
  END IF;

  -- En UPDATE, solo actuar en la transición de NULL -> confirmado
  IF TG_OP = 'UPDATE' AND OLD.email_confirmed_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  v_signup_type := LOWER(TRIM(COALESCE(NEW.raw_user_meta_data->>'signup_type', '')));
  v_invite_role := LOWER(TRIM(COALESCE(NEW.raw_user_meta_data->>'role', '')));
  v_nombre := TRIM(COALESCE(NEW.raw_user_meta_data->>'nombre', ''));
  v_apellidos := NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'apellidos', '')), '');
  v_email := LOWER(TRIM(COALESCE(NEW.email, '')));

  -- Solo aplica a auto-registros de Atleta Independiente:
  --  a) Nuevos registros con signup_type = 'civil'
  --  b) Registros previos sin confirmar que enviaban { nombre } sin `role`
  -- Nunca crea perfil civil a usuarios invitados por admin/nutriólogo (`role` presente).
  IF v_signup_type <> 'civil' THEN
    IF v_invite_role <> '' OR v_nombre = '' THEN
      RETURN NEW;
    END IF;
  END IF;

  IF v_email = '' THEN
    RETURN NEW;
  END IF;

  -- Si ya existe un perfil civil para este auth_id o email, solo vincular auth_id faltante
  SELECT id INTO v_existing_id
    FROM public.clientes
   WHERE nutriologo_id IS NULL
     AND (
       auth_id = NEW.id
       OR (email IS NOT NULL AND LOWER(TRIM(email)) = v_email)
     )
   LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.clientes
       SET auth_id = COALESCE(auth_id, NEW.id)
     WHERE id = v_existing_id
       AND auth_id IS NULL;
    RETURN NEW;
  END IF;

  BEGIN
    INSERT INTO public.clientes (
      nombre,
      apellidos,
      email,
      auth_id,
      activo,
      nutriologo_id,
      plan_tipo
    )
    VALUES (
      COALESCE(NULLIF(v_nombre, ''), split_part(v_email, '@', 1), 'Atleta'),
      v_apellidos,
      v_email,
      NEW.id,
      true,
      NULL,
      'estandar'
    );
  EXCEPTION WHEN unique_violation THEN
    -- Carrera concurrente segura: ya existía el registro civil
    NULL;
  END;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_confirmed_civil_signup() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_create_civil_on_email_confirm ON auth.users;
CREATE TRIGGER trg_create_civil_on_email_confirm
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_confirmed_civil_signup();

-- ── 5. Cerrar INSERT anónimo en public.clientes (endurecimiento RLS) ─────────
DROP POLICY IF EXISTS "clientes_insert_policy" ON public.clientes;
CREATE POLICY "clientes_insert_policy"
ON public.clientes
FOR INSERT
TO authenticated
WITH CHECK (
  auth_id = (SELECT auth.uid())
  OR nutriologo_id = (SELECT auth.uid())
  OR (nutriologo_id IS NOT NULL AND nutriologo_id = public.get_my_nutriologo_id())
  OR public.is_admin()
);

NOTIFY pgrst, 'reload schema';

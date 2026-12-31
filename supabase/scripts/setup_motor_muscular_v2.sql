-- ==============================================================================
-- FLUX HEALTH SYSTEM: Motor Muscular v2 (Ledger Inmutable + Borrado Lógico)
-- ------------------------------------------------------------------------------
-- Ejecutar una vez en el SQL Editor de Supabase (100% idempotente).
-- Incluye:
--   1. Borrado lógico en `public.ejercicios` (`activo`, `desactivado_at`) para
--      conservar el historial semanal y evitar trampas al borrar ejercicios
--      a mitad de semana.
--   2. Tabla `public.entrenamiento_cierres_semanales`: ledger inmutable por
--      (cliente_id, week_start) con saldos musculares, deltas y disciplina.
--   3. Tabla `public.entrenamiento_estado_ejercicios`: estado vivo por
--      (cliente_id, exercise_key) con racha de faltas e historial 1RM (12 sem).
--   4. Políticas RLS seguras (con `(SELECT auth.uid())`) e índices optimizados.
-- ==============================================================================

-- 1. Borrado lógico invisible en ejercicios
ALTER TABLE public.ejercicios
  ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS desactivado_at TIMESTAMPTZ DEFAULT NULL;

UPDATE public.ejercicios
   SET activo = true
 WHERE activo IS NULL;

CREATE INDEX IF NOT EXISTS idx_ejercicios_rutina_activo
  ON public.ejercicios(rutina_id)
  WHERE activo = true;

-- 2. Ledger inmutable de cierres semanales (Lunes a Domingo)
CREATE TABLE IF NOT EXISTS public.entrenamiento_cierres_semanales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  week_start DATE NOT NULL,
  plan_activo BOOLEAN NOT NULL DEFAULT true,
  saldo_muscular JSONB NOT NULL DEFAULT '{}'::jsonb,
  delta_por_musculo JSONB NOT NULL DEFAULT '{}'::jsonb,
  disciplina_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  score_global NUMERIC(8,2) NOT NULL DEFAULT 0,
  ejercicios_evaluados JSONB NOT NULL DEFAULT '[]'::jsonb,
  es_migracion_base BOOLEAN NOT NULL DEFAULT false,
  engine_version SMALLINT NOT NULL DEFAULT 2,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_entrenamiento_cierres_cliente_week UNIQUE (cliente_id, week_start)
);

CREATE INDEX IF NOT EXISTS idx_entrenamiento_cierres_cliente_week
  ON public.entrenamiento_cierres_semanales(cliente_id, week_start DESC);

ALTER TABLE public.entrenamiento_cierres_semanales ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "entrenamiento_cierres_own_or_admin" ON public.entrenamiento_cierres_semanales;
CREATE POLICY "entrenamiento_cierres_own_or_admin"
  ON public.entrenamiento_cierres_semanales
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.clientes c
      WHERE c.id = entrenamiento_cierres_semanales.cliente_id
        AND (c.auth_id = (SELECT auth.uid()) OR c.nutriologo_id = (SELECT auth.uid()))
    )
    OR is_admin()
    OR get_my_role() IN ('superadmin', 'staff', 'administrativo')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.clientes c
      WHERE c.id = entrenamiento_cierres_semanales.cliente_id
        AND (c.auth_id = (SELECT auth.uid()) OR c.nutriologo_id = (SELECT auth.uid()))
    )
    OR is_admin()
    OR get_my_role() IN ('superadmin', 'staff', 'administrativo')
  );

-- 3. Estado vivo por ejercicio canónico (racha de faltas + ventana móvil 12 semanas de e1RM)
CREATE TABLE IF NOT EXISTS public.entrenamiento_estado_ejercicios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  exercise_key TEXT NOT NULL,
  biblioteca_id UUID REFERENCES public.biblioteca_ejercicios(id) ON DELETE SET NULL,
  grupo_muscular TEXT NOT NULL,
  nombre_ref TEXT,
  puntaje_ejercicio NUMERIC(8,2) NOT NULL DEFAULT 0,
  racha_faltas SMALLINT NOT NULL DEFAULT 0,
  historial_1rm_12sem JSONB NOT NULL DEFAULT '[]'::jsonb,
  ultimo_cierre DATE DEFAULT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_entrenamiento_estado_cliente_key UNIQUE (cliente_id, exercise_key)
);

CREATE INDEX IF NOT EXISTS idx_entrenamiento_estado_cliente
  ON public.entrenamiento_estado_ejercicios(cliente_id);

CREATE INDEX IF NOT EXISTS idx_entrenamiento_estado_biblio
  ON public.entrenamiento_estado_ejercicios(biblioteca_id)
  WHERE biblioteca_id IS NOT NULL;

ALTER TABLE public.entrenamiento_estado_ejercicios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "entrenamiento_estado_own_or_admin" ON public.entrenamiento_estado_ejercicios;
CREATE POLICY "entrenamiento_estado_own_or_admin"
  ON public.entrenamiento_estado_ejercicios
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.clientes c
      WHERE c.id = entrenamiento_estado_ejercicios.cliente_id
        AND (c.auth_id = (SELECT auth.uid()) OR c.nutriologo_id = (SELECT auth.uid()))
    )
    OR is_admin()
    OR get_my_role() IN ('superadmin', 'staff', 'administrativo')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.clientes c
      WHERE c.id = entrenamiento_estado_ejercicios.cliente_id
        AND (c.auth_id = (SELECT auth.uid()) OR c.nutriologo_id = (SELECT auth.uid()))
    )
    OR is_admin()
    OR get_my_role() IN ('superadmin', 'staff', 'administrativo')
  );

-- 4. Helper opcional para reasignar claves al fusionar duplicados de biblioteca
CREATE OR REPLACE FUNCTION public.reconciliar_estado_ejercicios_fusion(
  p_survivor_id UUID,
  p_duplicate_ids UUID[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_surv_key TEXT := 'bib:' || p_survivor_id::text;
  v_rec RECORD;
  v_moved INT := 0;
BEGIN
  IF p_survivor_id IS NULL OR COALESCE(array_length(p_duplicate_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  FOR v_rec IN
    SELECT *
    FROM public.entrenamiento_estado_ejercicios
    WHERE biblioteca_id = ANY(p_duplicate_ids)
      AND biblioteca_id <> p_survivor_id
  LOOP
    INSERT INTO public.entrenamiento_estado_ejercicios (
      cliente_id, exercise_key, biblioteca_id, grupo_muscular, nombre_ref,
      puntaje_ejercicio, racha_faltas, historial_1rm_12sem, ultimo_cierre, updated_at
    )
    VALUES (
      v_rec.cliente_id, v_surv_key, p_survivor_id, v_rec.grupo_muscular, v_rec.nombre_ref,
      v_rec.puntaje_ejercicio, v_rec.racha_faltas, v_rec.historial_1rm_12sem, v_rec.ultimo_cierre, NOW()
    )
    ON CONFLICT (cliente_id, exercise_key) DO UPDATE SET
      puntaje_ejercicio = GREATEST(entrenamiento_estado_ejercicios.puntaje_ejercicio, EXCLUDED.puntaje_ejercicio),
      racha_faltas = LEAST(entrenamiento_estado_ejercicios.racha_faltas, EXCLUDED.racha_faltas),
      historial_1rm_12sem = (
        SELECT COALESCE(jsonb_agg(item ORDER BY item->>'week_start' ASC), '[]'::jsonb)
        FROM (
          SELECT DISTINCT ON (x->>'week_start') x AS item
          FROM (
            SELECT jsonb_array_elements(entrenamiento_estado_ejercicios.historial_1rm_12sem) AS x
            UNION ALL
            SELECT jsonb_array_elements(EXCLUDED.historial_1rm_12sem) AS x
          ) merged
          ORDER BY x->>'week_start', COALESCE((x->>'max_1rm_kg')::numeric, 0) DESC
        ) dedup
      ),
      updated_at = NOW();

    DELETE FROM public.entrenamiento_estado_ejercicios WHERE id = v_rec.id;
    v_moved := v_moved + 1;
  END LOOP;

  RETURN v_moved;
END;
$$;

NOTIFY pgrst, 'reload schema';

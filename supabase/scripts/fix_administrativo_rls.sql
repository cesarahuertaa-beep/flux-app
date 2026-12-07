-- ============================================================================
-- FLUX HEALTH SYSTEM: PERMISOS RLS PARA ROL ADMINISTRATIVO (RECEPCIÓN)
-- ============================================================================
-- Corrige 2 bloqueos RLS que impedían al rol `administrativo` operar el
-- consultorio de su nutriólogo:
--   1. `public.clientes`: el administrativo no podía leer/crear/editar los
--      pacientes de su `nutriologo_id` (mostraba 0 en Resumen de Pacientes).
--   2. `public.profiles`: el nutriólogo no podía actualizar el perfil de sus
--      propios administrativos (vincular nutriologo_id, editar o suspender).
--   3. `public.citas`: asegura que el administrativo pueda gestionar la agenda
--      de su `nutriologo_id` si la tabla tiene RLS habilitado.
--
-- Instrucciones: Ejecutar en el SQL Editor del panel de Supabase.
-- ============================================================================

-- 1. Función auxiliar SECURITY DEFINER (sin recursión RLS)
CREATE OR REPLACE FUNCTION public.get_my_nutriologo_id()
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT nutriologo_id
  FROM public.profiles
  WHERE id = auth.uid()
    AND role = 'administrativo'
    AND COALESCE(activo, true) = true
  LIMIT 1;
$$;

-- 2. Permitir que un nutriólogo gestione el perfil de sus administrativos
DROP POLICY IF EXISTS "profiles_update_team_by_nutri" ON public.profiles;

CREATE POLICY "profiles_update_team_by_nutri"
ON public.profiles
FOR UPDATE
TO authenticated
USING (
  public.get_my_role() IN ('nutriologo', 'nutriologo_estudiante')
  AND (
    (role = 'administrativo' AND nutriologo_id = auth.uid())
    OR role = 'cliente'
  )
)
WITH CHECK (
  public.get_my_role() IN ('nutriologo', 'nutriologo_estudiante')
  AND role IN ('administrativo', 'cliente')
  AND (nutriologo_id = auth.uid() OR nutriologo_id IS NULL)
);

-- 3. Actualizar políticas RLS de `public.clientes` para incluir `administrativo`
DROP POLICY IF EXISTS "clientes_select_policy" ON public.clientes;
CREATE POLICY "clientes_select_policy"
ON public.clientes
FOR SELECT
TO authenticated
USING (
  auth_id = auth.uid()
  OR nutriologo_id = auth.uid()
  OR (nutriologo_id IS NOT NULL AND nutriologo_id = public.get_my_nutriologo_id())
  OR public.is_admin()
);

DROP POLICY IF EXISTS "clientes_insert_policy" ON public.clientes;
CREATE POLICY "clientes_insert_policy"
ON public.clientes
FOR INSERT
TO authenticated, anon
WITH CHECK (
  auth_id = auth.uid()
  OR nutriologo_id = auth.uid()
  OR (nutriologo_id IS NOT NULL AND nutriologo_id = public.get_my_nutriologo_id())
  OR public.is_admin()
  OR auth.uid() IS NULL
);

DROP POLICY IF EXISTS "clientes_update_policy" ON public.clientes;
CREATE POLICY "clientes_update_policy"
ON public.clientes
FOR UPDATE
TO authenticated
USING (
  auth_id = auth.uid()
  OR nutriologo_id = auth.uid()
  OR (nutriologo_id IS NOT NULL AND nutriologo_id = public.get_my_nutriologo_id())
  OR public.is_admin()
  OR (email IS NOT NULL AND LOWER(TRIM(email)) = LOWER(TRIM(auth.jwt() ->> 'email')))
)
WITH CHECK (
  auth_id = auth.uid()
  OR nutriologo_id = auth.uid()
  OR (nutriologo_id IS NOT NULL AND nutriologo_id = public.get_my_nutriologo_id())
  OR public.is_admin()
  OR (email IS NOT NULL AND LOWER(TRIM(email)) = LOWER(TRIM(auth.jwt() ->> 'email')))
);

DROP POLICY IF EXISTS "clientes_delete_policy" ON public.clientes;
CREATE POLICY "clientes_delete_policy"
ON public.clientes
FOR DELETE
TO authenticated
USING (
  auth_id = auth.uid()
  OR nutriologo_id = auth.uid()
  OR (nutriologo_id IS NOT NULL AND nutriologo_id = public.get_my_nutriologo_id())
  OR public.is_admin()
);

-- 4. Permitir que `administrativo` gestione `public.citas` de su nutriólogo (si RLS está activo)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'citas'
  ) THEN
    DROP POLICY IF EXISTS "citas_administrativo_clinic_policy" ON public.citas;
    CREATE POLICY "citas_administrativo_clinic_policy"
    ON public.citas
    FOR ALL
    TO authenticated
    USING (
      nutriologo_id IS NOT NULL
      AND nutriologo_id = public.get_my_nutriologo_id()
    )
    WITH CHECK (
      nutriologo_id IS NOT NULL
      AND nutriologo_id = public.get_my_nutriologo_id()
    );
  END IF;
END $$;

-- 5. Recargar caché de PostgREST
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- OPCIONAL: Si ya tienes un administrativo de prueba con nutriologo_id = NULL,
-- descomenta y ejecuta esta línea reemplazando ambos correos:
--
-- UPDATE public.profiles
-- SET nutriologo_id = (SELECT id FROM public.profiles WHERE email ILIKE 'CORREO_DEL_NUTRIOLOGO' LIMIT 1)
-- WHERE email ILIKE 'CORREO_DEL_ADMINISTRATIVO' AND role = 'administrativo';
-- ============================================================================

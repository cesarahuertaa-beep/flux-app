-- ==============================================================================
-- FLUX: Permisos RLS y RPCs Seguras para Tienda, Catálogo y Ajustes & Redes
-- Ejecutar una vez en Supabase → SQL Editor.
-- ==============================================================================

-- 1. Helper reutilizable: ¿el usuario actual puede administrar la Tienda?
--    (Superadmin, admin o colaborador Staff activo cuyo rol incluye el módulo 'tienda')
CREATE OR REPLACE FUNCTION public.can_manage_tienda()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    LEFT JOIN public.staff_roles sr
      ON sr.id = COALESCE(NULLIF(p.especialidad, ''), 'staff_general')
     AND COALESCE(sr.activo, true) = true
    WHERE p.id = (SELECT auth.uid())
      AND COALESCE(p.activo, true) = true
      AND (
        p.role IN ('superadmin', 'admin')
        OR (
          p.role = 'staff'
          AND (
            'tienda' = ANY(COALESCE(sr.modulos, ARRAY[]::text[]))
            OR COALESCE(NULLIF(p.especialidad, ''), 'staff_general') IN ('staff_general', 'staff_ventas', 'staff_finanzas', 'staff_marketing')
          )
        )
      )
  );
$$;

-- 2. Políticas RLS de public.productos (incluye productos pausados para gestores y acceso a Staff de Tienda)
ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura pública de productos" ON public.productos;
DROP POLICY IF EXISTS "Productos visibles para todos" ON public.productos;
DROP POLICY IF EXISTS "Admins pueden crear productos" ON public.productos;
DROP POLICY IF EXISTS "Admins pueden actualizar productos" ON public.productos;
DROP POLICY IF EXISTS "Admins pueden eliminar productos" ON public.productos;
DROP POLICY IF EXISTS "Admins pueden editar productos" ON public.productos;
DROP POLICY IF EXISTS "productos_select_public_or_tienda" ON public.productos;
DROP POLICY IF EXISTS "productos_insert_tienda" ON public.productos;
DROP POLICY IF EXISTS "productos_update_tienda" ON public.productos;
DROP POLICY IF EXISTS "productos_delete_tienda" ON public.productos;

CREATE POLICY "productos_select_public_or_tienda"
ON public.productos FOR SELECT
TO public
USING (
  activo = true
  OR public.can_manage_tienda()
);

CREATE POLICY "productos_insert_tienda"
ON public.productos FOR INSERT
TO authenticated
WITH CHECK (public.can_manage_tienda());

CREATE POLICY "productos_update_tienda"
ON public.productos FOR UPDATE
TO authenticated
USING (public.can_manage_tienda())
WITH CHECK (public.can_manage_tienda());

CREATE POLICY "productos_delete_tienda"
ON public.productos FOR DELETE
TO authenticated
USING (public.can_manage_tienda());

-- 3. Asegurar columna landing_config en configuracion_plataforma
ALTER TABLE public.configuracion_plataforma
  ADD COLUMN IF NOT EXISTS landing_config jsonb DEFAULT '{}'::jsonb;

-- 4. RPC pública de lectura (para visitantes anónimos en Landing sin exponer SPEI ni overrides internos)
CREATE OR REPLACE FUNCTION public.get_public_landing_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(landing_config, '{}'::jsonb) - 'nutri_status_overrides'
  FROM public.configuracion_plataforma
  WHERE id = 1
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_landing_config() TO anon, authenticated;

-- 5. RPC atómica de guardado para Tienda / Ajustes & Redes
--    Preserva claves internas (como nutri_status_overrides) y evita sobrescrituras concurrentes.
CREATE OR REPLACE FUNCTION public.save_tienda_landing_config(p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_patch jsonb;
  v_result jsonb;
BEGIN
  IF NOT public.can_manage_tienda() THEN
    RAISE EXCEPTION 'No tienes permiso para modificar los ajustes de Tienda y Landing.'
      USING ERRCODE = '42501';
  END IF;

  v_clean_patch := COALESCE(p_patch, '{}'::jsonb) - 'nutri_status_overrides';

  INSERT INTO public.configuracion_plataforma (id, clabe, banco, beneficiario, landing_config, updated_at)
  VALUES (1, '', '', '', v_clean_patch, timezone('utc', now()))
  ON CONFLICT (id) DO UPDATE
  SET landing_config = COALESCE(public.configuracion_plataforma.landing_config, '{}'::jsonb) || v_clean_patch,
      updated_at = timezone('utc', now())
  RETURNING landing_config INTO v_result;

  RETURN COALESCE(v_result, '{}'::jsonb) - 'nutri_status_overrides';
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_tienda_landing_config(jsonb) TO authenticated;

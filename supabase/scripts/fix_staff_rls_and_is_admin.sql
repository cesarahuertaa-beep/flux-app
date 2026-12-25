-- ============================================================================
-- FLUX: Endurecimiento de `public.is_admin()` y normalización de Staff legado
-- ----------------------------------------------------------------------------
-- 1. Normaliza cualquier perfil guardado con `role = 'administrativo'` cuyo
--    `nutriologo_id` sea un `superadmin` a `role = 'staff'` (eliminando la
--    brecha entre el ascenso visual del frontend y las políticas RLS de BD).
-- 2. Actualiza `public.is_admin()` para exigir que `staff`/`admin` estén
--    activos (`COALESCE(activo, true) = true`), revocando permisos RLS al
--    instante si un colaborador es suspendido. `superadmin` conserva acceso.
--
-- Seguro e idempotente: ejecutar una vez en Supabase -> SQL Editor.
-- ============================================================================

-- 1. Normalizar staff legado (administrativo subordinado a superadmin -> staff)
UPDATE public.profiles AS p
   SET role = 'staff'
  FROM public.profiles AS boss
 WHERE p.role = 'administrativo'
   AND p.nutriologo_id = boss.id
   AND boss.role = 'superadmin';

-- 2. Endurecer public.is_admin() sin recursión RLS (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles
     WHERE id = auth.uid()
       AND (
         role = 'superadmin'
         OR (role IN ('staff', 'admin') AND COALESCE(activo, true) = true)
       )
  );
$$;

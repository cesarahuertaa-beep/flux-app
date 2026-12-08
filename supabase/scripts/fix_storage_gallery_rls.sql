-- ==============================================================================
-- FLUX: Endurecimiento de RLS en Storage para Galería Privada y Fotos de Progreso
-- Impide que usuarios autenticados sobrescriban o eliminen fotos de otros perfiles,
-- restringiendo `<cliente_id>/personal/*` exclusivamente al dueño del expediente
-- (o superadmin) y `<cliente_id>/*` de evaluaciones al dueño, su nutriólogo,
-- colaboradores autorizados del consultorio o superadmin.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.can_manage_progress_photo_path(object_name text, is_delete boolean DEFAULT false)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH parsed AS (
    SELECT
      split_part(COALESCE(object_name, ''), '/', 1) AS cliente_id_text,
      split_part(COALESCE(object_name, ''), '/', 2) AS second_segment
  )
  SELECT EXISTS (
    SELECT 1
    FROM parsed pr
    LEFT JOIN public.clientes c ON c.id::text = pr.cliente_id_text
    WHERE
      -- Superadmin siempre autorizado
      EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'superadmin'
      )
      OR (
        c.id IS NOT NULL
        AND (
          -- Carpeta personal privada: solo el titular del expediente (y nutriólogo titular únicamente al eliminar cuenta)
          CASE
            WHEN pr.second_segment = 'personal' THEN
              c.auth_id = (SELECT auth.uid())
              OR (c.auth_id IS NULL AND c.nutriologo_id = (SELECT auth.uid()) AND c.objetivo = 'Mi entrenamiento personal')
              OR (is_delete AND c.nutriologo_id = (SELECT auth.uid()))
            ELSE
              -- Fotos de evaluación clínica: titular, nutriólogo titular o staff del consultorio
              c.auth_id = (SELECT auth.uid())
              OR c.nutriologo_id = (SELECT auth.uid())
              OR EXISTS (
                SELECT 1
                FROM public.profiles st
                WHERE st.id = (SELECT auth.uid())
                  AND st.role IN ('staff', 'administrativo')
                  AND COALESCE(st.activo, true) = true
                  AND (st.nutriologo_id = c.nutriologo_id OR st.nutriologo_id IS NULL)
              )
          END
        )
      )
  );
$$;

-- Reemplazar políticas abiertas en progress-photos por políticas aisladas por titular/consultorio
DROP POLICY IF EXISTS "Permitir subida segura en progress-photos FLUX" ON storage.objects;
DROP POLICY IF EXISTS "Permitir actualizacion segura en progress-photos FLUX" ON storage.objects;
DROP POLICY IF EXISTS "Permitir borrado seguro en progress-photos FLUX" ON storage.objects;

-- Ajustar políticas globales previas para excluir progress-photos de escritura/borrado indiscriminado
DROP POLICY IF EXISTS "Permitir subida a usuarios autenticados FLUX" ON storage.objects;
CREATE POLICY "Permitir subida a usuarios autenticados FLUX"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id IN ('comidas', 'logos', 'comprobantes', 'ejercicios'));

DROP POLICY IF EXISTS "Permitir actualizacion a usuarios autenticados FLUX" ON storage.objects;
CREATE POLICY "Permitir actualizacion a usuarios autenticados FLUX"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id IN ('comidas', 'logos', 'comprobantes', 'ejercicios'))
WITH CHECK (bucket_id IN ('comidas', 'logos', 'comprobantes', 'ejercicios'));

DROP POLICY IF EXISTS "Permitir borrado a usuarios autenticados FLUX" ON storage.objects;
CREATE POLICY "Permitir borrado a usuarios autenticados FLUX"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id IN ('comidas', 'logos', 'comprobantes', 'ejercicios'));

-- Políticas aisladas para progress-photos
CREATE POLICY "Permitir subida segura en progress-photos FLUX"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'progress-photos'
  AND public.can_manage_progress_photo_path(name, false)
);

CREATE POLICY "Permitir actualizacion segura en progress-photos FLUX"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'progress-photos'
  AND public.can_manage_progress_photo_path(name, false)
)
WITH CHECK (
  bucket_id = 'progress-photos'
  AND public.can_manage_progress_photo_path(name, false)
);

CREATE POLICY "Permitir borrado seguro en progress-photos FLUX"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'progress-photos'
  AND public.can_manage_progress_photo_path(name, true)
);

-- ==============================================================================
-- FLUX: Archivado (`activo`) y Fusión Atómica de Duplicados en Biblioteca
-- ------------------------------------------------------------------------------
-- Objetivo:
--   1. Añadir columna `activo boolean NOT NULL DEFAULT true` en
--      `public.biblioteca_ejercicios` para ocultar ejercicios descontinuados
--      en nuevas rutinas sin romper rutinas ni historiales existentes.
--   2. Crear la función RPC `public.fusionar_ejercicios_biblioteca` para unir
--      N ejercicios duplicados en 1 sobreviviente dentro de una sola transacción:
--        - Reasigna `public.ejercicios.biblioteca_id` y propaga nombre/grupo/GIF.
--        - Actualiza referencias dentro de `public.ejercicios.alternativas` (JSONB).
--        - Actualiza referencias dentro de `public.plantillas.datos` (JSONB).
--        - Elimina los registros duplicados de `public.biblioteca_ejercicios`
--          sin violar la llave foránea `ejercicios_biblioteca_id_fkey`.
--
-- Seguro e idempotente: ejecutar una vez en Supabase → SQL Editor.
-- ==============================================================================

-- 1. Columna para archivar ejercicios sin romper rutinas existentes
ALTER TABLE public.biblioteca_ejercicios
  ADD COLUMN IF NOT EXISTS activo boolean NOT NULL DEFAULT true;

UPDATE public.biblioteca_ejercicios
   SET activo = true
 WHERE activo IS NULL;

CREATE INDEX IF NOT EXISTS biblioteca_ejercicios_activo_idx
  ON public.biblioteca_ejercicios(activo);

-- 2. Función RPC atómica para fusionar duplicados hacia un ejercicio sobreviviente
CREATE OR REPLACE FUNCTION public.fusionar_ejercicios_biblioteca(
  p_survivor_id uuid,
  p_duplicate_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_surv public.biblioteca_ejercicios%ROWTYPE;
  v_dup_ids uuid[];
  v_dup_texts text[];
  v_removed_gifs text[];
  v_surv_grupo text;
  v_surv_gif text;
  v_ej_updated int := 0;
  v_alt_updated int := 0;
  v_tpl_updated int := 0;
BEGIN
  -- Verificar permiso (superadmin o staff activo)
  IF NOT EXISTS (
    SELECT 1
      FROM public.profiles
     WHERE id = auth.uid()
       AND COALESCE(activo, true) = true
       AND role IN ('superadmin', 'staff')
  ) THEN
    RAISE EXCEPTION 'No tienes permiso para fusionar ejercicios de la biblioteca.'
      USING ERRCODE = '42501';
  END IF;

  IF p_survivor_id IS NULL THEN
    RAISE EXCEPTION 'Debes seleccionar el ejercicio sobreviviente.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_surv
    FROM public.biblioteca_ejercicios
   WHERE id = p_survivor_id;

  IF v_surv.id IS NULL THEN
    RAISE EXCEPTION 'El ejercicio sobreviviente no existe en la biblioteca.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Normalizar duplicados únicos excluyendo al sobreviviente
  SELECT COALESCE(array_agg(DISTINCT d), ARRAY[]::uuid[])
    INTO v_dup_ids
    FROM unnest(COALESCE(p_duplicate_ids, ARRAY[]::uuid[])) AS d
   WHERE d IS NOT NULL
     AND d <> p_survivor_id;

  IF COALESCE(array_length(v_dup_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Selecciona al menos un ejercicio duplicado distinto al sobreviviente.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(id::text), ARRAY[]::text[])
    INTO v_dup_texts
    FROM unnest(v_dup_ids) AS id;

  v_surv_grupo := LOWER(TRIM(COALESCE(v_surv.grupo_muscular, 'pecho')));
  v_surv_gif   := COALESCE(v_surv.gif_url, '');

  -- Recolectar GIFs de duplicados que no queden en uso por ningún otro ejercicio ni por el sobreviviente
  SELECT COALESCE(array_agg(DISTINCT b1.gif_url), ARRAY[]::text[])
    INTO v_removed_gifs
    FROM public.biblioteca_ejercicios b1
   WHERE b1.id = ANY(v_dup_ids)
     AND NULLIF(TRIM(b1.gif_url), '') IS NOT NULL
     AND COALESCE(b1.gif_url, '') <> v_surv_gif
     AND NOT EXISTS (
       SELECT 1
         FROM public.biblioteca_ejercicios b2
        WHERE NOT (b2.id = ANY(v_dup_ids))
          AND COALESCE(b2.gif_url, '') = b1.gif_url
     );

  -- 1) Reasignar ejercicios principales en rutinas activas/históricas
  UPDATE public.ejercicios
     SET biblioteca_id  = v_surv.id,
         nombre         = v_surv.nombre,
         grupo_muscular = v_surv_grupo,
         gif_url        = v_surv_gif
   WHERE biblioteca_id = ANY(v_dup_ids);
  GET DIAGNOSTICS v_ej_updated = ROW_COUNT;

  -- 2) Reasignar referencias dentro del arreglo JSONB `alternativas`
  UPDATE public.ejercicios
     SET alternativas = (
       SELECT jsonb_agg(
         CASE
           WHEN (elem->>'biblioteca_id') = ANY(v_dup_texts) THEN
             elem || jsonb_build_object(
               'biblioteca_id', v_surv.id::text,
               'nombre', v_surv.nombre,
               'grupo_muscular', v_surv_grupo,
               'gif_url', v_surv_gif
             )
           ELSE elem
         END
       )
       FROM jsonb_array_elements(alternativas) AS elem
     )
   WHERE jsonb_typeof(alternativas) = 'array'
     AND EXISTS (
       SELECT 1
         FROM jsonb_array_elements(alternativas) AS elem
        WHERE (elem->>'biblioteca_id') = ANY(v_dup_texts)
     );
  GET DIAGNOSTICS v_alt_updated = ROW_COUNT;

  -- 3) Reasignar referencias dentro de `public.plantillas.datos` (rutinas guardadas)
  IF EXISTS (
    SELECT 1
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'plantillas'
  ) THEN
    UPDATE public.plantillas p
       SET datos = jsonb_set(
             p.datos,
             '{rutinas}',
             COALESCE((
               SELECT jsonb_agg(
                 CASE
                   WHEN jsonb_typeof(rut->'ejercicios') = 'array' THEN
                     jsonb_set(
                       rut,
                       '{ejercicios}',
                       COALESCE((
                         SELECT jsonb_agg(
                           CASE
                             WHEN (ej->>'biblioteca_id') = ANY(v_dup_texts) THEN
                               ej || jsonb_build_object(
                                 'biblioteca_id', v_surv.id::text,
                                 'nombre', v_surv.nombre,
                                 'grupo_muscular', v_surv_grupo,
                                 'gif_url', v_surv_gif
                               )
                             ELSE ej
                           END
                           || CASE
                                WHEN jsonb_typeof(ej->'alternativas') = 'array' THEN
                                  jsonb_build_object(
                                    'alternativas',
                                    COALESCE((
                                      SELECT jsonb_agg(
                                        CASE
                                          WHEN (alt->>'biblioteca_id') = ANY(v_dup_texts) THEN
                                            alt || jsonb_build_object(
                                              'biblioteca_id', v_surv.id::text,
                                              'nombre', v_surv.nombre,
                                              'grupo_muscular', v_surv_grupo,
                                              'gif_url', v_surv_gif
                                            )
                                          ELSE alt
                                        END
                                      )
                                      FROM jsonb_array_elements(ej->'alternativas') AS alt
                                    ), '[]'::jsonb)
                                  )
                                ELSE '{}'::jsonb
                              END
                         )
                         FROM jsonb_array_elements(rut->'ejercicios') AS ej
                       ), '[]'::jsonb)
                     )
                   ELSE rut
                 END
               )
               FROM jsonb_array_elements(p.datos->'rutinas') AS rut
             ), '[]'::jsonb)
           ),
           updated_at = timezone('utc', now())
     WHERE p.tipo = 'rutina'
       AND jsonb_typeof(p.datos->'rutinas') = 'array'
       AND EXISTS (
         SELECT 1
           FROM jsonb_array_elements(p.datos->'rutinas') AS rut,
                jsonb_array_elements(COALESCE(rut->'ejercicios', '[]'::jsonb)) AS ej
          WHERE (ej->>'biblioteca_id') = ANY(v_dup_texts)
             OR (
               jsonb_typeof(ej->'alternativas') = 'array'
               AND EXISTS (
                 SELECT 1
                   FROM jsonb_array_elements(ej->'alternativas') AS alt
                  WHERE (alt->>'biblioteca_id') = ANY(v_dup_texts)
               )
             )
       );
    GET DIAGNOSTICS v_tpl_updated = ROW_COUNT;
  END IF;

  -- 4) Asegurar que el sobreviviente quede activo y eliminar duplicados
  UPDATE public.biblioteca_ejercicios
     SET activo = true
   WHERE id = v_surv.id
     AND COALESCE(activo, true) = false;

  DELETE FROM public.biblioteca_ejercicios
   WHERE id = ANY(v_dup_ids);

  RETURN jsonb_build_object(
    'survivor_id', v_surv.id,
    'survivor_nombre', v_surv.nombre,
    'merged_count', array_length(v_dup_ids, 1),
    'ejercicios_reassigned', v_ej_updated,
    'alternativas_reassigned', v_alt_updated,
    'plantillas_reassigned', v_tpl_updated,
    'removed_gifs', to_jsonb(v_removed_gifs)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.fusionar_ejercicios_biblioteca(uuid, uuid[]) TO authenticated;

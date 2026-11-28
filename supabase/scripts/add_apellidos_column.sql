-- Agrega la columna opcional `apellidos` en profiles y clientes para separar Nombre(s) y Apellido(s)
-- manteniendo `nombre` con el nombre completo para compatibilidad con búsquedas, PDFs y recibos.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS apellidos text;

ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS apellidos text;

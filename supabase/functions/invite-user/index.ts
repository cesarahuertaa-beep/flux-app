import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, getPublicAppUrl } from "../_shared/cors.ts";

const ROLE_GRANT_MATRIX: Record<string, string[]> = {
  superadmin: ["staff", "nutriologo", "nutriologo_estudiante", "administrativo", "cliente"],
  admin: ["staff", "nutriologo", "nutriologo_estudiante", "administrativo", "cliente"],
  staff: ["nutriologo", "nutriologo_estudiante", "cliente"],
  nutriologo: ["administrativo", "cliente"],
  nutriologo_estudiante: ["administrativo", "cliente"],
  administrativo: ["cliente"],
};

const jsonResponse = (
  payload: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  try {
    // ── 1. Validar que el llamador es un usuario autenticado con JWT vigente ──
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      throw new HttpError(401, "No autorizado");
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const { data: { user: caller }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !caller) {
      throw new HttpError(401, "Token inválido o expirado");
    }

    // ── 2. Verificar perfil activo y rol efectivo del llamador ──
    const { data: callerProfile, error: callerErr } = await supabase
      .from("profiles")
      .select("id, role, nombre, activo, nutriologo_id")
      .eq("id", caller.id)
      .single();

    if (callerErr || !callerProfile) {
      throw new HttpError(403, "No tienes permisos para invitar usuarios");
    }

    if (callerProfile.activo === false && callerProfile.role !== "superadmin") {
      throw new HttpError(403, "Tu cuenta está desactivada y no puede invitar usuarios");
    }

    let effectiveCallerRole = String(callerProfile.role || "").trim();
    if (effectiveCallerRole === "administrativo" && callerProfile.nutriologo_id) {
      const { data: boss } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", callerProfile.nutriologo_id)
        .maybeSingle();
      if (boss?.role === "superadmin") {
        effectiveCallerRole = "staff";
      }
    }

    const allowedTargetRoles = ROLE_GRANT_MATRIX[effectiveCallerRole];
    if (!allowedTargetRoles) {
      throw new HttpError(403, "No tienes permisos para invitar usuarios");
    }

    // ── 3. Parsear y validar payload ──
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new HttpError(400, "Cuerpo de solicitud inválido");
    }

    const {
      email,
      role,
      nombre,
      apellidos,
      nombre_marca,
      logo_url,
      color_primario,
      telefono,
      nutriologo_id,
      cedula,
      mapa_url,
      creado_por_nombre,
    } = body as Record<string, unknown>;

    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!cleanEmail) {
      throw new HttpError(400, "Email requerido");
    }

    const resolvedRole = typeof role === "string" && role.trim() ? role.trim() : "nutriologo";
    if (!allowedTargetRoles.includes(resolvedRole)) {
      throw new HttpError(403, `Tu rol (${effectiveCallerRole}) no tiene permisos para crear usuarios de tipo ${resolvedRole}`);
    }

    const cleanNombre = typeof nombre === "string" && nombre.trim()
      ? nombre.trim()
      : cleanEmail.split("@")[0];
    const cleanApellidos = typeof apellidos === "string" && apellidos.trim() ? apellidos.trim() : null;
    const cleanMarca = typeof nombre_marca === "string" && nombre_marca.trim() ? nombre_marca.trim() : null;
    const cleanLogo = typeof logo_url === "string" && logo_url.trim() ? logo_url.trim() : null;
    const cleanColor = typeof color_primario === "string" && color_primario.trim() ? color_primario.trim() : undefined;
    const cleanTelefono = typeof telefono === "string" && telefono.trim() ? telefono.trim() : null;
    const cleanCedula = resolvedRole !== "nutriologo_estudiante" && typeof cedula === "string" && cedula.trim()
      ? cedula.trim()
      : null;
    const cleanMapa = typeof mapa_url === "string" && mapa_url.trim() ? mapa_url.trim() : null;

    // ── 4. Enviar invitación de Supabase Auth ──
    const redirectTo = `${getPublicAppUrl()}/login`;
    const { data, error } = await supabase.auth.admin.inviteUserByEmail(cleanEmail, {
      data: {
        role: resolvedRole,
        nombre: cleanNombre,
        nombre_marca: cleanMarca || cleanNombre,
        color_primario: cleanColor,
      },
      redirectTo,
    });

    if (error) {
      const errMsg = error.message || JSON.stringify(error);
      const isDuplicate =
        errMsg.toLowerCase().includes("already been registered") ||
        errMsg.toLowerCase().includes("already exists");
      throw new HttpError(isDuplicate ? 409 : 400, errMsg);
    }

    // ── 5. Crear/actualizar perfil de forma atómica con SERVICE_ROLE_KEY ──
    if (data.user) {
      let resolvedNutriId: string | null = null;
      if (resolvedRole === "administrativo") {
        resolvedNutriId =
          effectiveCallerRole === "nutriologo" || effectiveCallerRole === "nutriologo_estudiante"
            ? caller.id
            : (typeof nutriologo_id === "string" && nutriologo_id.trim() ? nutriologo_id.trim() : caller.id);
      } else if (resolvedRole === "staff") {
        resolvedNutriId = typeof nutriologo_id === "string" && nutriologo_id.trim()
          ? nutriologo_id.trim()
          : caller.id;
      } else if (typeof nutriologo_id === "string" && nutriologo_id.trim()) {
        resolvedNutriId = nutriologo_id.trim();
      }

      const profileData: Record<string, unknown> = {
        id: data.user.id,
        email: data.user.email || cleanEmail,
        role: resolvedRole,
        nombre: cleanNombre,
        activo: true,
      };

      if (cleanColor) profileData.color_primario = cleanColor;

      if (resolvedRole !== "administrativo") {
        profileData.nombre_marca = cleanMarca || cleanNombre;
      } else if (cleanMarca) {
        profileData.nombre_marca = cleanMarca;
      }

      if (cleanApellidos) profileData.apellidos = cleanApellidos;
      if (cleanTelefono) profileData.telefono = cleanTelefono;
      if (cleanLogo) profileData.logo_url = cleanLogo;
      if (resolvedNutriId) profileData.nutriologo_id = resolvedNutriId;
      if (cleanCedula) profileData.cedula = cleanCedula;
      if (cleanMapa) profileData.mapa_url = cleanMapa;

      const requestedCreator =
        typeof creado_por_nombre === "string" && creado_por_nombre.trim()
          ? creado_por_nombre.trim()
          : null;
      if (
        (resolvedRole === "nutriologo" || resolvedRole === "nutriologo_estudiante") &&
        (effectiveCallerRole === "superadmin" || effectiveCallerRole === "admin" || effectiveCallerRole === "staff")
      ) {
        const finalCreator = requestedCreator || (typeof callerProfile.nombre === "string" && callerProfile.nombre.trim() ? callerProfile.nombre.trim() : null);
        if (finalCreator) profileData.creado_por_nombre = finalCreator;
      } else if (requestedCreator) {
        profileData.creado_por_nombre = requestedCreator;
      }

      let { error: profileError } = await supabase.from("profiles").upsert(profileData);

      // Compatibilidad defensiva si la columna opcional `apellidos` no existiera en alguna instancia
      if (profileError && "apellidos" in profileData && /apellidos/i.test(profileError.message || "")) {
        const { apellidos: _omit, ...fallbackProfile } = profileData;
        const retry = await supabase.from("profiles").upsert(fallbackProfile);
        profileError = retry.error;
      }

      if (profileError) {
        throw new HttpError(
          500,
          `Error en tabla profiles: ${profileError.message}${profileError.details ? ` (Detalles: ${profileError.details})` : ""}`,
        );
      }
    }

    return jsonResponse(data.user as unknown as Record<string, unknown>, 200, corsHeaders);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : "Error interno al invitar usuario";
    return jsonResponse({ error: message }, status, corsHeaders);
  }
});

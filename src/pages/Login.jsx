import { Link } from "react-router-dom";
import { useState, useEffect, useMemo } from "react";
import {
  Mail, Lock, Eye, EyeOff, ArrowRight, CheckCircle, AlertCircle, User,
  Dumbbell, Apple, TrendingUp, ShoppingBag, ShieldCheck, ArrowLeft, Flame
} from "lucide-react";
import {
  authSignIn, authResetPassword, authUpdatePassword, setAuthToken,
  setProfileId, dbGet, dbGetFresh, authSignUp, authResendSignUp, dbPost, dbPostMinimal, dbPatch,
  captureAuthHashSynchronously
} from "../lib/supabase";
import { refreshUserRoles, checkAndCleanOrphanedEmail } from "../lib/authRoles";
import { useBackButton } from "../lib/backButtonHandler";
import { Capacitor } from "@capacitor/core";
import { joinFullName } from "../utils/helpers";

const FALLBACK_SHOWCASE = [
  { id: "fb-1", name: "FLUX Clinical", specialty: "Nutrición Clínica", logo_url: "/flux_logo.jpeg", verified: true, badge: "Especialistas" },
  { id: "fb-2", name: "FLUX Performance", specialty: "Alto Rendimiento", logo_url: "/flux_logo.jpeg", verified: true, badge: "Entrenamiento" },
  { id: "fb-3", name: "FLUX Sports", specialty: "Ecosistema Integral", logo_url: "/flux_logo.jpeg", verified: true, badge: "Certificado" },
  { id: "fb-4", name: "FLUX Anthropometry", specialty: "Composición Corporal", logo_url: "/flux_logo.jpeg", verified: true, badge: "ISAK / Progreso" },
  { id: "fb-5", name: "FLUX Lab", specialty: "Suplementación", logo_url: "/flux_logo.jpeg", verified: true, badge: "Evidencia" },
];

// Semilla diaria determinista para rotación de nutriólogos día a día (se actualiza a las 00:00 cada día)
function getDailySeed() {
  const now = new Date();
  return now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
}

function seededShuffle(array, seed) {
  const copy = [...array];
  let m = copy.length;
  let s = seed;
  while (m) {
    s = (s * 9301 + 49297) % 233280;
    const i = Math.floor((s / 233280) * m--);
    const t = copy[m];
    copy[m] = copy[i];
    copy[i] = t;
  }
  return copy;
}

export default function Login({ onLogin }) {
  const [accessToken, setAccessToken] = useState(() => sessionStorage.getItem('flux_pending_auth_token') || "");
  const [mode, setMode] = useState(() => {
    if (sessionStorage.getItem('flux_pending_auth_token')) return "set_password";
    const pendingErr = sessionStorage.getItem('flux_pending_auth_error');
    if (pendingErr) {
      return pendingErr.toLowerCase().includes("enlace") ? "reset" : "login";
    }
    if (sessionStorage.getItem('flux_pending_auth_info')) return "login";
    const saved = sessionStorage.getItem('flux_login_mode') || "welcome";
    if (saved === "set_password" && !sessionStorage.getItem('flux_pending_auth_token')) return "welcome";
    return saved;
  });

  const [nombre, setNombre] = useState(() => sessionStorage.getItem('flux_login_nombre') || "");
  const [apellidos, setApellidos] = useState(() => sessionStorage.getItem('flux_login_apellidos') || "");
  const [email, setEmail] = useState(() => sessionStorage.getItem('flux_login_email') || "");
  const [pass, setPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [signupType, setSignupType] = useState(() => sessionStorage.getItem('flux_signupType') || "civil");
  const [nombreMarca, setNombreMarca] = useState("");
  const [mapaUrl, setMapaUrl] = useState("");
  const [cedula, setCedula] = useState(() => sessionStorage.getItem('flux_login_cedula') || "");
  const [err, setErr] = useState(() => sessionStorage.getItem('flux_pending_auth_error') || "");
  const [info, setInfo] = useState(() => sessionStorage.getItem('flux_pending_auth_info') || "");
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [showSplash, setShowSplash] = useState(() => {
    return !(
      sessionStorage.getItem('flux_pending_auth_token') ||
      sessionStorage.getItem('flux_pending_auth_error') ||
      sessionStorage.getItem('flux_pending_auth_info')
    );
  });
  const [fadeSplash, setFadeSplash] = useState(false);
  const [avisoAceptado, setAvisoAceptado] = useState(() => sessionStorage.getItem('flux_aviso') === 'true');
  const [nutriPool, setNutriPool] = useState([]);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendingConfirm, setResendingConfirm] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  // Solo interceptar botón físico en Android nativo. En Web/PWA el usuario cuenta con el botón visual 'Inicio'
  // y evitamos alterar la pila de historial del navegador para prevenir cualquier desincronización tras iniciar sesión.
  useBackButton(
    Capacitor.isNativePlatform() && mode !== "welcome" && mode !== "set_password" && !loading,
    () => setMode("welcome"),
    5
  );

  // Sincronizar color de barras del sistema en Android y PWA en blanco con iconos oscuros
  useEffect(() => {
    const color = "#FFFFFF";
    const darkIcons = true;
    if (typeof document !== "undefined") {
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", color);
    }
    if (typeof window !== "undefined" && window.FluxAndroidBars) {
      try {
        window.FluxAndroidBars.setBars(color, darkIcons);
      } catch (e) {}
    }
  }, [showSplash, mode]);

  // Cargar nutriólogos públicos y estudiantes con foto de identidad profesional / consultorio
  useEffect(() => {
    let active = true;
    const fetchShowcaseNutris = async () => {
      try {
        let nutris = await dbGet('profiles?select=id,nombre,role,nombre_marca,especialidad,verificado,logo_url&role=in.(nutriologo,nutriologo_estudiante)&logo_url=not.is.null&logo_url=neq.');
        if (!Array.isArray(nutris) || nutris.length === 0) {
          nutris = await dbGet('directorio_nutriologos_publicos?select=id,nombre,nombre_marca,especialidad,verificado,logo_url');
        }
        if (active && Array.isArray(nutris) && nutris.length > 0) {
          const valid = nutris
            .filter(n => n.logo_url && typeof n.logo_url === 'string' && n.logo_url.trim() !== '' && !n.logo_url.startsWith('photo-') && n.logo_url !== '/flux_logo.jpeg')
            .map(n => ({
              id: n.id,
              name: n.nombre_marca || n.nombre || "Especialista FLUX",
              specialty: n.especialidad || (n.role === 'nutriologo_estudiante' ? "Estudiante de Nutrición" : "Nutrición y Deporte"),
              logo_url: n.logo_url,
              verified: Boolean(n.verificado),
              badge: n.verificado ? "Verificado" : (n.role === 'nutriologo_estudiante' ? "Estudiante" : "Especialista")
            }));
          setNutriPool(valid);
        }
      } catch (e) {
        // Silencioso: usa el fallback de la marca
      }
    };
    fetchShowcaseNutris();
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (!table || table === "*" || table === "profiles" || table === "directorio_nutriologos_publicos") {
        fetchShowcaseNutris();
      }
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("focus", fetchShowcaseNutris);
    return () => {
      active = false;
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("focus", fetchShowcaseNutris);
    };
  }, []);

  // Construir las 5 tarjetas del escaparate con rotación diaria justa
  const showcaseCards = useMemo(() => {
    const seed = getDailySeed();

    // Nutriólogos con foto válida de identidad profesional / consultorio
    const withLogo = nutriPool.filter(
      n => n.logo_url && typeof n.logo_url === "string" && n.logo_url.trim() !== "" && !n.logo_url.startsWith("photo-") && n.logo_url !== "/flux_logo.jpeg"
    );

    if (withLogo.length === 0) {
      return FALLBACK_SHOWCASE.slice(0, 5);
    }

    // Rotación diaria determinista: barajamos justamente a los especialistas según la fecha del día
    const rotated = seededShuffle(withLogo, seed);

    // Si hay 5 o más nutriólogos, tomamos 5 distintos sin repetir
    if (rotated.length >= 5) {
      return rotated.slice(0, 5);
    }

    // Si hay menos de 5 nutriólogos:
    // Se presentan los que haya SIN repetirse, y las posiciones restantes se cubren
    // con las fotos del logo de FLUX (FALLBACK_SHOWCASE)
    const count = rotated.length;
    const finalFive = Array(5).fill(null);

    if (count === 1) {
      finalFive[0] = FALLBACK_SHOWCASE[0];
      finalFive[1] = FALLBACK_SHOWCASE[1];
      finalFive[2] = rotated[0]; // Hero central
      finalFive[3] = FALLBACK_SHOWCASE[3];
      finalFive[4] = FALLBACK_SHOWCASE[4];
    } else if (count === 2) {
      finalFive[0] = FALLBACK_SHOWCASE[0];
      finalFive[1] = rotated[0];
      finalFive[2] = rotated[1]; // Hero central
      finalFive[3] = FALLBACK_SHOWCASE[3];
      finalFive[4] = FALLBACK_SHOWCASE[4];
    } else if (count === 3) {
      // 3 nutriólogos: centrados simétricamente en slots 1, 2, 3 flanqueados por el logo de FLUX en 0 y 4
      finalFive[0] = FALLBACK_SHOWCASE[0];
      finalFive[1] = rotated[0];
      finalFive[2] = rotated[1]; // Hero central
      finalFive[3] = rotated[2];
      finalFive[4] = FALLBACK_SHOWCASE[4];
    } else if (count === 4) {
      finalFive[0] = rotated[0];
      finalFive[1] = rotated[1];
      finalFive[2] = rotated[2]; // Hero central
      finalFive[3] = rotated[3];
      finalFive[4] = FALLBACK_SHOWCASE[4];
    }

    return finalFive;
  }, [nutriPool]);

  useEffect(() => {
    sessionStorage.setItem('flux_login_mode', mode);
    sessionStorage.setItem('flux_signupType', signupType);
    sessionStorage.setItem('flux_login_nombre', nombre);
    sessionStorage.setItem('flux_login_apellidos', apellidos);
    sessionStorage.setItem('flux_login_email', email);
    sessionStorage.setItem('flux_login_cedula', cedula);
    sessionStorage.setItem('flux_aviso', avisoAceptado ? 'true' : 'false');
  }, [mode, signupType, nombre, apellidos, email, cedula, avisoAceptado]);

  // Precargar las vistas autenticadas en segundo plano mientras el usuario está en el login
  // para que la transición tras autenticarse sea instantánea y sin riesgo de fallo de red
  useEffect(() => {
    const timer = setTimeout(() => {
      import("./Admin").catch(() => {});
      import("./Cliente").catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const syncPendingAuthState = () => {
      captureAuthHashSynchronously();
      const pendingToken = sessionStorage.getItem('flux_pending_auth_token');
      const pendingError = sessionStorage.getItem('flux_pending_auth_error');
      const pendingInfo = sessionStorage.getItem('flux_pending_auth_info');
      const pendingEmail = sessionStorage.getItem('flux_login_email');

      if (pendingEmail) setEmail(pendingEmail);

      if (pendingToken) {
        setAccessToken(pendingToken);
        setMode("set_password");
        setErr("");
        setInfo("Crea tu contraseña para activar y acceder a tu cuenta.");
        setShowSplash(false);
      } else if (pendingError) {
        sessionStorage.removeItem('flux_pending_auth_error');
        setErr(pendingError);
        const isRecoveryLinkErr = pendingError.toLowerCase().includes("enlace");
        setMode(isRecoveryLinkErr ? "reset" : "login");
        setShowSplash(false);
      } else if (pendingInfo) {
        sessionStorage.removeItem('flux_pending_auth_info');
        setInfo(pendingInfo);
        setMode("login");
        setShowSplash(false);
      }
    };

    syncPendingAuthState();
    window.addEventListener("hashchange", syncPendingAuthState);

    const timer1 = setTimeout(() => setFadeSplash(true), 1800);
    const timer2 = setTimeout(() => setShowSplash(false), 2500);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      window.removeEventListener("hashchange", syncPendingAuthState);
    };
  }, []);

  const formatAuthError = (err) => {
    if (!err) return "Ocurrió un error inesperado. Intenta de nuevo.";
    let rawMsg = typeof err === "string" ? err : err.message || "";
    rawMsg = rawMsg.replace(/^ERR_CATCH:\s*/i, "").trim();

    try {
      if (rawMsg.startsWith("{") && rawMsg.endsWith("}")) {
        const parsed = JSON.parse(rawMsg);
        if (parsed.message) rawMsg = parsed.message;
      }
    } catch {}

    const m = rawMsg.toLowerCase();
    if (m.includes("invalid login credentials") || m.includes("invalid_grant") || m.includes("invalid password") || m.includes("credenciales")) {
      return "Correo o contraseña incorrectos. Verifica tus datos e intenta de nuevo.";
    }
    if (m.includes("email not confirmed")) {
      return "Tu correo electrónico aún no ha sido confirmado. Revisa tu bandeja de entrada o spam.";
    }
    if (m.includes("already registered") || m.includes("already been registered") || m.includes("already exists")) {
      return "Este correo ya tiene una cuenta registrada. Inicia sesión o usa '¿Olvidaste tu contraseña?'.";
    }
    if (m.includes("password should be at least")) {
      return "La contraseña debe tener al menos 6 caracteres.";
    }
    if (m.includes("failed to fetch") || m.includes("network") || m.includes("offline")) {
      return "Error de conexión. Verifica tu acceso a internet e intenta de nuevo.";
    }
    if (m.includes("rate limit") || m.includes("too many requests")) {
      return "Demasiados intentos seguidos. Espera unos momentos antes de reintentar.";
    }
    if (m.includes("solicitudes_profesionales") || m.includes("duplicate key") || m.includes("unique constraint")) {
      return "Ya existe una solicitud registrada con este correo en proceso de revisión. Por favor espera la respuesta del superadministrador.";
    }
    if (m.includes("violates row-level security") || m.includes("schema cache") || m.includes("pgrst")) {
      return "No se pudo registrar la solicitud en este momento. Por favor contacta a soporte.";
    }
    return rawMsg;
  };

  const submit = async (overrideEmail, overridePass) => {
    const loginEmail = (typeof overrideEmail === "string" ? overrideEmail : email).trim();
    const loginPass = typeof overridePass === "string" ? overridePass : pass;
    if (!loginEmail || !loginPass) {
      setErr("Ingresa tu correo y contraseña");
      return;
    }
    setLoading(true); setErr(""); setInfo("");
    try {
      const data = await authSignIn(loginEmail, loginPass);
      setAuthToken(data.access_token);
      setProfileId(data.user.id);

      let availableRoles = await refreshUserRoles(data.user.id, loginEmail);

      // Respaldo idempotente tras confirmar correo: si el usuario se auto-registró como
      // Atleta Independiente y aún no existe su fila en `clientes`, crearla ya autenticado.
      if (availableRoles.length === 0) {
        const meta = data?.user?.user_metadata || {};
        const isCivilSelfSignup =
          meta.signup_type === "civil" || (!meta.role && Boolean(meta.nombre));
        if (isCivilSelfSignup) {
          const cleanEmail = loginEmail.toLowerCase();
          const existingCiv = await dbGetFresh(
            `clientes?auth_id=eq.${data.user.id}&nutriologo_id=is.null&limit=1`
          ).catch(() => []);
          if (!Array.isArray(existingCiv) || existingCiv.length === 0) {
            await dbPostMinimal("clientes", {
              nombre: String(meta.nombre || cleanEmail.split("@")[0] || "Atleta").trim(),
              apellidos: meta.apellidos || null,
              email: cleanEmail,
              auth_id: data.user.id,
              activo: true,
              nutriologo_id: null,
              plan_tipo: "estandar",
            }).catch(() => {});
            availableRoles = await refreshUserRoles(data.user.id, loginEmail);
          }
        }
      }

      if (availableRoles.length === 0) {
        setErr("No se encontró un perfil activo asociado a este correo.");
        setLoading(false);
        return;
      }

      setPendingConfirmEmail("");
      const primary = availableRoles[0];
      const isCivilUser = primary.role === "cliente" && !primary.data?.nutriologo_id;
      const finalPrimaryRole = isCivilUser ? "civil" : primary.role;

      onLogin({
        role: finalPrimaryRole,
        data: primary.data,
        token: data.access_token,
        refresh_token: data.refresh_token,
        profileId: data.user.id,
        multiRoles: availableRoles
      });
    } catch (e) {
      const rawMsg = String(e?.message || e || "").toLowerCase();
      if (rawMsg.includes("email not confirmed")) {
        setPendingConfirmEmail(loginEmail.toLowerCase());
      }
      setErr(formatAuthError(e));
    }
    setLoading(false);
  };

  const submitProRequest = async () => {
    const cleanNombres = (nombre || "").trim();
    const cleanApellidos = (apellidos || "").trim();
    const fullNombre = joinFullName(cleanNombres, cleanApellidos);
    if (!cleanNombres || !email || !email.trim()) {
      setErr("Completa tu nombre y correo electrónico");
      return;
    }
    if (signupType === 'nutriologo' && (!cedula || !cedula.trim())) {
      setErr("La cédula profesional es obligatoria para nutriólogos titulados");
      return;
    }
    if (!avisoAceptado) {
      setErr("Debes aceptar el Aviso de Privacidad para continuar");
      return;
    }
    setLoading(true); setErr(""); setInfo("");
    try {
      await checkAndCleanOrphanedEmail(email.trim()).catch(() => {});
      await dbPostMinimal("solicitudes_profesionales", {
        nombre: fullNombre,
        email: email.trim(),
        tipo: signupType,
        cedula: signupType === 'nutriologo' ? cedula.trim() : null,
        nombre_marca: nombreMarca.trim() || null,
        mapa_url: mapaUrl.trim() || null,
        estado: "pendiente"
      });
      sessionStorage.removeItem('flux_login_nombre');
      sessionStorage.removeItem('flux_login_apellidos');
      sessionStorage.removeItem('flux_login_email');
      sessionStorage.removeItem('flux_login_cedula');
      setNombre("");
      setApellidos("");
      setEmail("");
      setCedula("");
      setNombreMarca("");
      setMapaUrl("");
      setInfo("¡Solicitud enviada con éxito! Revisaremos tus credenciales y te enviaremos un correo de activación pronto.");
      setMode("login");
    } catch (e) {
      setErr(formatAuthError(e));
    }
    setLoading(false);
  };

  const signUpSubmit = async () => {
    const cleanNombres = (nombre || "").trim();
    const cleanApellidos = (apellidos || "").trim();
    const cleanNombre = joinFullName(cleanNombres, cleanApellidos);
    const cleanEmail = (email || "").trim().toLowerCase();
    if (!cleanNombres || !cleanEmail || !pass) {
      setErr("Completa todos los campos");
      return;
    }
    if (pass.length < 6) {
      setErr("La contraseña debe tener mínimo 6 caracteres");
      return;
    }
    if (!avisoAceptado) {
      setErr("Debes aceptar el Aviso de Privacidad para crear tu cuenta");
      return;
    }
    setLoading(true); setErr(""); setInfo("");

    // Helper para vincular un rol de Atleta Independiente a una cuenta ya existente en FLUX
    const linkExistingUserAsCivil = async () => {
      try {
        const signInData = await authSignIn(cleanEmail, pass);
        setAuthToken(signInData.access_token);
        setProfileId(signInData.user.id);

        const encodedEmail = encodeURIComponent(cleanEmail);
        const [existingClientes, existingProfiles] = await Promise.all([
          dbGet(`clientes?email=ilike.${encodedEmail}`).catch(() => []),
          dbGet(`profiles?email=ilike.${encodedEmail}`).catch(() => [])
        ]);

        const alreadyHasCivil = (existingClientes || []).some(
          c => !c.nutriologo_id && (c.objetivo || "").trim() !== "Mi entrenamiento personal"
        );

        if (!alreadyHasCivil) {
          const donor = (existingProfiles && existingProfiles[0]) || (existingClientes && existingClientes[0]) || {};
          await dbPostMinimal("clientes", {
            nombre: cleanNombre || donor.nombre || "Atleta",
            apellidos: cleanApellidos || donor.apellidos || null,
            email: cleanEmail,
            auth_id: signInData.user.id,
            activo: true,
            nutriologo_id: null,
            plan_tipo: "estandar",
            telefono: donor.telefono || null,
            fecha_nacimiento: donor.fecha_nacimiento || null,
            genero: donor.genero || null,
            pais: donor.pais || "México",
            estado_provincia: donor.estado_provincia || null,
            avatar_url: donor.avatar_url || null
          });
        }

        await submit(cleanEmail, pass);
        return true;
      } catch (signInErr) {
        const msg = (signInErr?.message || String(signInErr || "")).toLowerCase();
        if (msg.includes("invalid login") || msg.includes("invalid_grant") || msg.includes("credenciales")) {
          setErr("Este correo ya cuenta con un perfil en FLUX. Ingresa tu contraseña actual de FLUX para activar tu perfil de Atleta Independiente o usa '¿Olvidaste tu contraseña?'.");
        } else {
          setErr(formatAuthError(signInErr));
        }
        setLoading(false);
        return false;
      }
    };

    try {
      await checkAndCleanOrphanedEmail(cleanEmail).catch(() => {});
      const data = await authSignUp(cleanEmail, pass, cleanNombre, {
        apellidos: cleanApellidos || null,
        signup_type: "civil",
      });
      const userId = data?.user?.id || data?.id;
      const sessionToken = data?.session?.access_token || data?.access_token;
      const identities = data?.user?.identities ?? data?.identities;

      // Si Supabase devuelve identities vacío, el correo ya existe y fue confirmado en auth.users
      if (Array.isArray(identities) && identities.length === 0) {
        await linkExistingUserAsCivil();
        return;
      }

      if (sessionToken && userId) {
        setAuthToken(sessionToken);
        setProfileId(userId);
        try {
          const existingCiv = await dbGetFresh(
            `clientes?auth_id=eq.${userId}&nutriologo_id=is.null&limit=1`
          ).catch(() => []);
          if (!Array.isArray(existingCiv) || existingCiv.length === 0) {
            await dbPostMinimal("clientes", {
              nombre: cleanNombre,
              apellidos: cleanApellidos || null,
              email: cleanEmail,
              auth_id: userId,
              activo: true,
              nutriologo_id: null,
              plan_tipo: "estandar",
            });
          }
        } catch (postErr) {
          console.error("Client creation handled in submit:", postErr);
        }
        await submit(cleanEmail, pass);
        return;
      }

      // NO insertar en `public.clientes` antes de confirmar el correo:
      // el perfil se crea automáticamente en BD cuando el usuario confirma el enlace (o en su primer login).
      // Así evitamos perfiles fantasma o duplicados si el correo no llega o reintenta con otro correo.
      setPass("");
      setPendingConfirmEmail(cleanEmail);
      setResendCooldown(60);
      setInfo("¡Cuenta creada! Revisa tu bandeja de entrada (y carpeta de Spam) para confirmar tu correo e iniciar sesión.");
      setMode("login");
      setLoading(false);
    } catch (e) {
      const m = (e?.message || String(e || "")).toLowerCase();
      if (m.includes("already registered") || m.includes("already been registered") || m.includes("already exists")) {
        await linkExistingUserAsCivil();
        return;
      }
      setErr(formatAuthError(e));
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    const targetEmail = (pendingConfirmEmail || email || "").trim().toLowerCase();
    if (!targetEmail || resendingConfirm || resendCooldown > 0) return;
    setResendingConfirm(true);
    setErr("");
    try {
      await authResendSignUp(targetEmail);
      setResendCooldown(60);
      setInfo(`Reenviamos el correo de confirmación a ${targetEmail}. Revisa tu bandeja de entrada y carpeta de Spam.`);
    } catch (e) {
      setErr(formatAuthError(e));
    } finally {
      setResendingConfirm(false);
    }
  };

  const sendReset = async () => {
    if (!email || !email.trim()) { setErr("Escribe tu correo electrónico"); return; }
    setLoading(true); setErr(""); setInfo("");
    try {
      await authResetPassword(email.trim());
      setInfo("Te enviamos un enlace a tu correo para crear o restablecer tu contraseña. Revisa también tu carpeta de Spam.");
      setMode("login");
    } catch (e) {
      setErr(formatAuthError(e));
    }
    setLoading(false);
  };

  const setPassword = async () => {
    if (!newPass || newPass.length < 6) { setErr("La contraseña debe tener mínimo 6 caracteres"); return; }
    if (newPass !== confirmPass) { setErr("Las contraseñas no coinciden"); return; }
    const tokenToUse = accessToken || sessionStorage.getItem('flux_pending_auth_token');
    if (!tokenToUse) {
      setErr("Tu sesión de enlace expiró. Solicita un nuevo enlace en '¿Olvidaste tu contraseña?'.");
      setMode("reset");
      return;
    }
    setLoading(true); setErr(""); setInfo("");
    try {
      const updatedUser = await authUpdatePassword(tokenToUse, newPass);
      const userEmail = (email || updatedUser?.email || sessionStorage.getItem('flux_login_email') || "").trim();

      sessionStorage.removeItem('flux_pending_auth_token');
      sessionStorage.removeItem('flux_pending_auth_type');
      sessionStorage.removeItem('flux_pending_auth_refresh');
      setAccessToken("");

      if (userEmail) {
        setEmail(userEmail);
        setPass(newPass);
        await submit(userEmail, newPass);
        return;
      }

      setInfo("¡Contraseña establecida con éxito! Ya puedes iniciar sesión.");
      setMode("login");
    } catch (e) {
      setErr(formatAuthError(e));
    }
    setLoading(false);
  };

  // Tarjetas superiores: el borde y contorno azul van directamente sobre el borde natural del logo (sin padding blanco)
  const cardSlotStyles = [
    "w-[50px] h-[50px] sm:w-[60px] sm:h-[60px] rounded-2xl opacity-75 scale-95 -mr-1.5 z-10 border border-[#E2E8F0] shadow-sm",
    "w-[62px] h-[62px] sm:w-[72px] sm:h-[72px] rounded-2xl opacity-90 scale-95 -mr-1 z-20 border border-[#CBD5E1] shadow-sm",
    "w-[80px] h-[80px] sm:w-[94px] sm:h-[94px] rounded-2xl opacity-100 scale-100 z-30 border-2 border-[var(--brand-primary)] shadow-lg shadow-sky-500/25 ring-4 ring-[var(--brand-primary)]/15",
    "w-[62px] h-[62px] sm:w-[72px] sm:h-[72px] rounded-2xl opacity-90 scale-95 -ml-1 z-20 border border-[#CBD5E1] shadow-sm",
    "w-[50px] h-[50px] sm:w-[60px] sm:h-[60px] rounded-2xl opacity-75 scale-95 -ml-1.5 z-10 border border-[#E2E8F0] shadow-sm",
  ];

  const renderAuthFormCard = () => (
    <div className="animate-in w-full max-w-[420px] px-5 sm:px-8 pt-5 pb-6 bg-white text-[#0B1929] rounded-3xl border border-[#E2E8F0] shadow-lg relative my-auto md:max-h-[calc(100vh-5.5rem)] md:overflow-y-auto md:overscroll-contain">
            
            {/* Botón superior para regresar a la pantalla de Bienvenida */}
            <div className="flex items-center justify-between mb-4">
              <button
                onClick={() => { setMode("welcome"); setErr(""); setInfo(""); }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B7A8D] hover:text-[#0B1929] transition-colors cursor-pointer"
              >
                <ArrowLeft size={15} /> Inicio
              </button>
              <div className="flex items-center gap-1.5">
                <img src="/flux_logo.jpeg" alt="Flux" className="w-6 h-6 rounded-lg object-cover" />
                <span className="text-xs font-extrabold tracking-wider text-[#0B1929]" style={{ fontFamily: "DM Sans, sans-serif" }}>FLUX</span>
              </div>
            </div>

            {/* Selector Iniciar Sesión / Crear Cuenta */}
            <div className={`text-center ${mode === "reset" || mode === "set_password" ? 'mb-5' : 'mb-5'}`}>
              {(mode === "reset" || mode === "set_password") && (
                <div className="mt-1 text-sm font-bold text-[#0B1929]">
                  {mode === "reset" ? "Recuperar contraseña" : "Crear nueva contraseña"}
                </div>
              )}
              {(mode === "login" || mode.startsWith("signup")) && (
                <div className="flex bg-[#F0F4FA] rounded-full p-1 mx-auto w-full">
                  <button
                    onClick={() => { setMode("login"); setErr(""); setInfo(""); }}
                    className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${mode === "login" ? 'bg-white shadow-sm text-[var(--brand-primary)]' : 'text-[#6B7A8D] hover:text-[#0B1929]'}`}
                  >
                    Iniciar Sesión
                  </button>
                  <button
                    onClick={() => { setMode("signup_type"); setErr(""); setInfo(""); }}
                    className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${mode.startsWith("signup") ? 'bg-white shadow-sm text-[var(--brand-primary)]' : 'text-[#6B7A8D] hover:text-[#0B1929]'}`}
                  >
                    Crear Cuenta
                  </button>
                </div>
              )}
            </div>

            {/* Alertas */}
            {info && (
              <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-[13px] text-green-700 mb-5 leading-relaxed flex items-center gap-2 select-text">
                <CheckCircle size={16} className="text-green-600 shrink-0" />
                <span>{info}</span>
              </div>
            )}
            {err && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-[13px] text-red-600 mb-5 leading-relaxed text-center flex items-center gap-2 justify-center select-text">
                <AlertCircle size={16} className="text-red-500 shrink-0" />
                <span>{err}</span>
              </div>
            )}
            {mode === "login" && pendingConfirmEmail && (
              <div className="bg-[#F0F4FA] border border-[#E2E8F0] rounded-xl px-3.5 py-2.5 mb-5 flex items-center justify-between gap-2 text-xs">
                <span className="text-[#6B7A8D] leading-snug">
                  ¿No llegó el correo de confirmación?
                </span>
                <button
                  type="button"
                  onClick={handleResendConfirmation}
                  disabled={resendingConfirm || resendCooldown > 0}
                  className={`shrink-0 font-bold transition-colors ${
                    resendingConfirm || resendCooldown > 0
                      ? "text-[#94A3B8] cursor-not-allowed"
                      : "text-[var(--brand-primary)] hover:underline cursor-pointer"
                  }`}
                >
                  {resendingConfirm
                    ? "Enviando..."
                    : resendCooldown > 0
                    ? `Reenviar (${resendCooldown}s)`
                    : "Reenviar correo"}
                </button>
              </div>
            )}

            {/* ── LOGIN FORM ── */}
            {mode === "login" && <>
              <div className="mb-4">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Email</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    <Mail size={18} />
                  </div>
                  <input
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && submit()}
                    placeholder="tu@email.com"
                    type="email"
                    className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-4 py-3 w-full outline-none transition-all text-sm"
                  />
                </div>
              </div>
              <div className="mb-6">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Contraseña</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    <Lock size={18} />
                  </div>
                  <input
                    type={showPass ? "text" : "password"}
                    value={pass}
                    onChange={e => setPass(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && submit()}
                    placeholder="••••••••"
                    className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-12 py-3 w-full outline-none transition-all text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                  >
                    {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button onClick={submit} disabled={loading} className={`w-full p-3.5 rounded-xl font-extrabold text-sm mb-4 tracking-[1.5px] font-['Space_Grotesk',sans-serif] transition-all duration-300 flex items-center justify-center gap-2 ${loading ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-[var(--brand-primary)] text-white hover:opacity-90 cursor-pointer shadow-lg shadow-sky-500/25'}`}>
                {loading ? "VERIFICANDO…" : <>ENTRAR <ArrowRight size={16} /></>}
              </button>

              <div className="text-center">
                <button
                  onClick={() => { setMode("reset"); setErr(""); }}
                  className="bg-transparent border-none text-[#6B7A8D] text-xs cursor-pointer font-['Inter',sans-serif] transition-colors hover:text-[var(--brand-primary)] tracking-wide"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
            </>}

            {/* SIGNUP TYPE */}
            {mode === "signup_type" && <>
              <div className="mb-5 text-center">
                <h3 className="text-base font-bold text-[#0B1929] mb-1">¿Cómo usarás Flux?</h3>
                <p className="text-xs text-[#6B7A8D]">Selecciona el tipo de cuenta que deseas crear.</p>
              </div>
              <div className="flex flex-col gap-3 mb-2">
                <button onClick={() => { setSignupType("civil"); setMode("signup_civil"); }} className="p-3.5 bg-white border border-[#E2E8F0] rounded-2xl flex items-center gap-3.5 hover:border-[var(--brand-primary)] hover:shadow-md transition-all text-left cursor-pointer">
                  <div className="w-10 h-10 bg-blue-50 rounded-full flex items-center justify-center text-[var(--brand-primary)] shrink-0">
                    <User size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#0B1929]">Atleta Independiente</p>
                    <p className="text-xs text-[#6B7A8D] mt-0.5">Entrena, sigue tu dieta y vincula a tu nutriólogo.</p>
                  </div>
                </button>
                <button onClick={() => { setSignupType("nutriologo"); setMode("signup_pro"); }} className="p-3.5 bg-white border border-[#E2E8F0] rounded-2xl flex items-center gap-3.5 hover:border-emerald-500 hover:shadow-md transition-all text-left cursor-pointer">
                  <div className="w-10 h-10 bg-emerald-50 rounded-full flex items-center justify-center text-emerald-600 shrink-0">
                    <ShieldCheck size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#0B1929]">Nutriólogo</p>
                    <p className="text-xs text-[#6B7A8D] mt-0.5">Gestiona pacientes y crea planes personalizados.</p>
                  </div>
                </button>
                <button onClick={() => { setSignupType("nutriologo_estudiante"); setMode("signup_pro"); }} className="p-3.5 bg-white border border-[#E2E8F0] rounded-2xl flex items-center gap-3.5 hover:border-amber-500 hover:shadow-md transition-all text-left cursor-pointer">
                  <div className="w-10 h-10 bg-amber-50 rounded-full flex items-center justify-center text-amber-600 shrink-0">
                    <AlertCircle size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#0B1929]">Estudiante de Nutrición</p>
                    <p className="text-xs text-[#6B7A8D] mt-0.5">Para estudiantes con credencial vigente.</p>
                  </div>
                </button>
              </div>
            </>}

            {/* SIGNUP CIVIL */}
            {mode === "signup_civil" && <>
              <div className="mb-4">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Nombre(s)</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><User size={18} /></div>
                  <input value={nombre} onChange={e => setNombre(e.target.value)} onKeyDown={e => e.key === "Enter" && signUpSubmit()} placeholder="Tu(s) nombre(s)" type="text" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-4 py-3 w-full outline-none transition-all text-sm" />
                </div>
              </div>
              <div className="mb-4">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Apellido(s)</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><User size={18} /></div>
                  <input value={apellidos} onChange={e => setApellidos(e.target.value)} onKeyDown={e => e.key === "Enter" && signUpSubmit()} placeholder="Tus apellidos" type="text" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-4 py-3 w-full outline-none transition-all text-sm" />
                </div>
              </div>
              <div className="mb-4">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Email</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><Mail size={18} /></div>
                  <input value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === "Enter" && signUpSubmit()} placeholder="tu@email.com" type="email" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-4 py-3 w-full outline-none transition-all text-sm" />
                </div>
              </div>
              <div className="mb-5">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Contraseña</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><Lock size={18} /></div>
                  <input type={showPass ? "text" : "password"} value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === "Enter" && signUpSubmit()} placeholder="Mínimo 6 caracteres" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-12 py-3 w-full outline-none transition-all text-sm" />
                  <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none">{showPass ? <EyeOff size={18} /> : <Eye size={18} />}</button>
                </div>
              </div>
              <div className="mb-4 flex items-start gap-2">
                <input type="checkbox" id="aviso_civil" checked={avisoAceptado} onChange={e => setAvisoAceptado(e.target.checked)} className="mt-1 accent-[var(--brand-primary)]" />
                <label htmlFor="aviso_civil" className="text-xs text-[#6B7A8D] leading-tight cursor-pointer">
                  He leído y acepto el <Link to="/privacidad" className="text-[var(--brand-primary)] underline">Aviso de Privacidad</Link> para el tratamiento de mis datos personales y de salud.
                </label>
              </div>
              <button onClick={signUpSubmit} disabled={loading} className={`w-full p-3.5 rounded-xl font-extrabold text-sm mb-3 tracking-[1.5px] font-['Space_Grotesk',sans-serif] transition-all duration-300 flex items-center justify-center gap-2 ${loading ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-[var(--brand-primary)] text-white hover:opacity-90 cursor-pointer shadow-lg shadow-sky-500/25'}`}>
                {loading ? "CREANDO..." : <>CREAR CUENTA <ArrowRight size={16} /></>}
              </button>
              <div className="text-center">
                <button onClick={() => setMode("signup_type")} className="text-xs text-[#6B7A8D] hover:text-[#0B1929] cursor-pointer">Volver</button>
              </div>
            </>}

            {/* SIGNUP PRO */}
            {mode === "signup_pro" && <>
              <div className="mb-3 text-center">
                <h3 className="text-base font-bold text-[#0B1929] mb-0.5">{signupType === 'nutriologo' ? 'Solicitud Nutriólogo' : 'Solicitud Estudiante de Nutrición'}</h3>
                <p className="text-xs text-[#6B7A8D]">Revisaremos tus datos para habilitar tu cuenta.</p>
              </div>
              <div className="mb-2.5">
                <div className="text-[10px] text-[#6B7A8D] mb-1 font-semibold uppercase tracking-[1px]">Nombre(s)</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><User size={16} /></div>
                  <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Tu(s) nombre(s)" type="text" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-9 pr-3 py-2 w-full outline-none transition-all text-xs sm:text-sm" />
                </div>
              </div>
              <div className="mb-2.5">
                <div className="text-[10px] text-[#6B7A8D] mb-1 font-semibold uppercase tracking-[1px]">Apellido(s)</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><User size={16} /></div>
                  <input value={apellidos} onChange={e => setApellidos(e.target.value)} placeholder="Tus apellidos" type="text" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-9 pr-3 py-2 w-full outline-none transition-all text-xs sm:text-sm" />
                </div>
              </div>
              <div className="mb-2.5">
                <div className="text-[10px] text-[#6B7A8D] mb-1 font-semibold uppercase tracking-[1px]">Email</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><Mail size={16} /></div>
                  <input value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@email.com" type="email" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-9 pr-3 py-2 w-full outline-none transition-all text-xs sm:text-sm" />
                </div>
              </div>
              <div className="mb-2.5">
                <div className="text-[10px] text-[#6B7A8D] mb-1 font-semibold uppercase tracking-[1px]">Nombre de Consultorio/Marca</div>
                <div className="relative">
                  <input value={nombreMarca} onChange={e => setNombreMarca(e.target.value)} placeholder="Ej. NutriFit" type="text" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-3 py-2 w-full outline-none transition-all text-xs sm:text-sm" />
                </div>
              </div>
              <div className="mb-2.5">
                <div className="text-[10px] text-[#6B7A8D] mb-1 font-semibold uppercase tracking-[1px]">Ubicación (Google Maps) (Opcional)</div>
                <div className="relative">
                  <input value={mapaUrl} onChange={e => setMapaUrl(e.target.value)} placeholder="Enlace de Maps" type="text" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-3 py-2 w-full outline-none transition-all text-xs sm:text-sm" />
                </div>
              </div>
              {signupType === 'nutriologo' && (
                <div className="mb-2.5">
                  <div className="text-[10px] text-[#6B7A8D] mb-1 font-semibold uppercase tracking-[1px]">Número de Cédula Profesional</div>
                  <div className="relative">
                    <input value={cedula} onChange={e => setCedula(e.target.value)} placeholder="Tu número de cédula" type="text" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-3 py-2 w-full outline-none transition-all text-xs sm:text-sm" />
                  </div>
                </div>
              )}
              <div className="mb-3 flex items-start gap-2">
                <input type="checkbox" id="aviso_pro" checked={avisoAceptado} onChange={e => setAvisoAceptado(e.target.checked)} className="mt-0.5 accent-[#10B981]" />
                <label htmlFor="aviso_pro" className="text-[11px] text-[#6B7A8D] leading-tight cursor-pointer">
                  He leído y acepto el <Link to="/privacidad" className="text-[var(--brand-primary)] underline">Aviso de Privacidad</Link> para el tratamiento de mis datos personales y de salud.
                </label>
              </div>
              <button onClick={submitProRequest} disabled={loading} className={`w-full py-2.5 px-4 rounded-xl font-extrabold text-xs tracking-[1.5px] font-['Space_Grotesk',sans-serif] transition-all duration-300 flex items-center justify-center gap-2 mb-2 ${loading ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-[#10B981] text-white hover:bg-[#059669] cursor-pointer shadow-md shadow-emerald-500/25'}`}>
                {loading ? "ENVIANDO..." : <>ENVIAR SOLICITUD <CheckCircle size={15} /></>}
              </button>
              <div className="text-center">
                <button onClick={() => setMode("signup_type")} className="text-xs text-[#6B7A8D] hover:text-[#0B1929] cursor-pointer">Volver</button>
              </div>
            </>}

            {/* ── RESET FORM ── */}
            {mode === "reset" && <>
              <div className="mb-5">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Tu email</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    <Mail size={18} />
                  </div>
                  <input
                    value={email} onChange={e => setEmail(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && sendReset()}
                    placeholder="tu@email.com" type="email"
                    className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-4 py-3 w-full outline-none transition-all text-sm"
                  />
                </div>
              </div>
              <button onClick={sendReset} disabled={loading} className={`w-full p-3.5 rounded-xl font-extrabold text-sm mb-4 tracking-[1px] font-['Space_Grotesk',sans-serif] transition-all flex items-center justify-center gap-2 ${loading ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-[var(--brand-primary)] text-white hover:opacity-90 cursor-pointer shadow-lg shadow-sky-500/25'}`}>
                {loading ? "ENVIANDO…" : "ENVIAR ENLACE A MI CORREO"}
              </button>
              <div className="text-center">
                <button onClick={() => { setMode("login"); setErr(""); setInfo(""); }} className="bg-transparent border-none text-[#6B7A8D] text-xs cursor-pointer font-['Inter',sans-serif] transition-colors hover:text-[var(--brand-primary)]">
                  Volver al login
                </button>
              </div>
            </>}

            {/* ── SET PASSWORD FORM ── */}
            {mode === "set_password" && <>
              {email && (
                <div className="mb-4 bg-[#F0F4FA] border border-[#E2E8F0] rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#0B1929]">
                  <Mail size={15} className="text-[var(--brand-primary)] shrink-0" />
                  <div className="truncate">
                    <span className="text-[#6B7A8D] mr-1">Cuenta:</span>
                    <span className="font-semibold">{email}</span>
                  </div>
                </div>
              )}
              <div className="mb-4">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Nueva contraseña</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    <Lock size={18} />
                  </div>
                  <input type={showPass ? "text" : "password"} value={newPass} onChange={e => setNewPass(e.target.value)} placeholder="Mínimo 6 caracteres" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-12 py-3 w-full outline-none transition-all text-sm" />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                  >
                    {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              <div className="mb-6">
                <div className="text-[11px] text-[#6B7A8D] mb-2 font-semibold uppercase tracking-[1px]">Confirmar contraseña</div>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    <Lock size={18} />
                  </div>
                  <input type={showPass ? "text" : "password"} value={confirmPass} onChange={e => setConfirmPass(e.target.value)} onKeyDown={e => e.key === "Enter" && setPassword()} placeholder="Repite tu contraseña" className="bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-10 pr-12 py-3 w-full outline-none transition-all text-sm" />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                  >
                    {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              <button onClick={setPassword} disabled={loading} className={`w-full p-3.5 rounded-xl font-extrabold text-sm mb-4 tracking-[1px] font-['Space_Grotesk',sans-serif] transition-all flex items-center justify-center gap-2 ${loading ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-[var(--brand-primary)] text-white hover:opacity-90 cursor-pointer shadow-lg shadow-sky-500/25'}`}>
                {loading ? "GUARDANDO…" : "ESTABLECER CONTRASEÑA Y ENTRAR"}
              </button>
              <div className="text-center">
                <button
                  onClick={() => {
                    sessionStorage.removeItem('flux_pending_auth_token');
                    sessionStorage.removeItem('flux_pending_auth_type');
                    sessionStorage.removeItem('flux_pending_auth_refresh');
                    setAccessToken("");
                    setMode("login");
                    setErr("");
                    setInfo("");
                  }}
                  className="bg-transparent border-none text-[#6B7A8D] text-xs cursor-pointer font-['Inter',sans-serif] transition-colors hover:text-[var(--brand-primary)]"
                >
                  Volver al login
                </button>
              </div>
            </>}

            {/* Footer */}
            <div className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-[#6B7A8D] tracking-[2px] uppercase font-['Space_Grotesk',sans-serif]">
              <span>KEEP GOING</span>
              <Flame size={12} className="text-[var(--brand-primary)]" />
            </div>
          </div>
  );

  return (
    <div
      style={{ height: '100dvh', minHeight: '100dvh' }}
      className="h-screen min-h-screen md:h-auto md:min-h-screen bg-gradient-to-br from-[#F8FAFC] via-[#F1F5F9] to-[#E2E8F0]/50 flex flex-col justify-between relative overflow-hidden md:overflow-y-auto font-['Inter',sans-serif] text-[#0B1929] select-none"
    >
      {/* ── Splash Screen Overlay ── */}
      {showSplash && (
        <div className={`fixed inset-0 bg-white z-50 flex items-center justify-center transition-opacity duration-[700ms] ease-out ${fadeSplash ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
          <img src="/flux_logo.jpeg" alt="Flux Splash" className="w-[260px] h-auto" />
        </div>
      )}

      {/* ── Top Bar Desktop (Visible solo en pantallas medianas y grandes) ── */}
      <header className="hidden md:flex items-center justify-between px-8 lg:px-12 py-3.5 bg-white/80 backdrop-blur-md border-b border-[#E2E8F0] shrink-0 z-20">
        <div className="flex items-center gap-3">
          <img src="/flux_logo.jpeg" alt="FLUX Logo" className="w-8 h-8 rounded-xl object-cover shadow-xs border border-[#E2E8F0]" />
          <div>
            <span className="font-extrabold text-sm tracking-wider text-[#0B1929] block leading-tight font-['Space_Grotesk',sans-serif]">FLUX</span>
            <span className="text-[10px] font-bold text-[var(--brand-primary)] tracking-[1.5px] uppercase block font-mono">Health & Performance</span>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <Link to="/" className="text-xs font-semibold text-[#6B7A8D] hover:text-[var(--brand-primary)] transition-colors flex items-center gap-1.5">
            <ShoppingBag size={14} className="text-[var(--brand-primary)]" />
            <span>Tienda y Suplementos</span>
          </Link>
          <Link to="/privacidad" className="text-xs font-semibold text-[#6B7A8D] hover:text-[#0B1929] transition-colors">
            Aviso de Privacidad
          </Link>
          <Link to="/terminos" className="text-xs font-semibold text-[#6B7A8D] hover:text-[#0B1929] transition-colors">
            Términos y Condiciones
          </Link>
        </div>
      </header>

      {/* ══════════════════════════════════════════════════════════════════
          VISTA 1: MÓVIL (< md) - CONSERVA 100% EL DISEÑO PWA Y PLAY STORE
         ══════════════════════════════════════════════════════════════════ */}
      <div className="md:hidden flex-1 w-full h-full flex flex-col overflow-hidden" style={{ minHeight: 0 }}>
        {mode === "welcome" ? (
          <div className="flex-1 h-full flex flex-col justify-between w-full max-w-[420px] mx-auto px-6 pt-5 pb-6 sm:pb-8 relative z-10 animate-in overflow-hidden">
          
          {/* 1. Escaparate Superior: Logos de los 5 nutriólogos con el contorno sobre su borde natural */}
          <div className="flex flex-col items-center pt-1">
            <div className="flex items-center justify-center w-full py-1">
              {showcaseCards.map((card, idx) => (
                <div
                  key={card.id || idx}
                  className={`${cardSlotStyles[idx]} bg-white flex items-center justify-center relative overflow-hidden transition-all duration-300`}
                >
                  <img
                    src={card.logo_url || "/flux_logo.jpeg"}
                    alt="Logo especialista"
                    onError={(e) => { e.currentTarget.src = "/flux_logo.jpeg"; }}
                    className="w-full h-full object-cover"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 2. Bloque de Información: Asentado en el centro del espacio vertical */}
          <div className="flex flex-col items-center text-center my-auto px-1">
            {/* Wordmark FLUX estilo Netflix */}
            <div className="text-4xl sm:text-5xl font-black tracking-[4px] sm:tracking-[6px] text-[#0B1929] uppercase leading-none font-['Space_Grotesk',sans-serif]">
              FLUX
            </div>

            <div className="tracking-[3.5px] text-[11px] sm:text-xs font-bold text-[var(--brand-primary)] uppercase mt-2 mb-1.5 font-['Space_Grotesk',sans-serif]">
              SPORT SUPPLEMENTS
            </div>

            <h1 className="text-sm sm:text-base font-bold text-[#0B1929] leading-snug max-w-[290px] sm:max-w-[320px] mx-auto mt-1 mb-3" style={{ fontFamily: "DM Sans, sans-serif" }}>
              Tu nutrición clínica y entrenamiento de alto rendimiento, en un mismo lugar.
            </h1>

            {/* Barra de 4 pilares en UNA SOLA FILA */}
            <div className="flex items-center justify-center gap-1.5 sm:gap-2 text-[8.5px] sm:text-[9.5px] font-bold tracking-wider uppercase text-[#6B7A8D] whitespace-nowrap overflow-x-hidden px-1">
              <span className="flex items-center gap-1 text-[#0B1929]">
                <Apple size={11} className="text-[var(--brand-primary)] shrink-0" /> Nutrición
              </span>
              <span className="text-[#CBD5E1] text-[7px]">•</span>
              <span className="flex items-center gap-1 text-[#0B1929]">
                <Dumbbell size={11} className="text-[var(--brand-primary)] shrink-0" /> Rutinas
              </span>
              <span className="text-[#CBD5E1] text-[7px]">•</span>
              <span className="flex items-center gap-1 text-[#0B1929]">
                <TrendingUp size={11} className="text-[var(--brand-primary)] shrink-0" /> Progreso
              </span>
              <span className="text-[#CBD5E1] text-[7px]">•</span>
              <span className="flex items-center gap-1 text-[#0B1929]">
                <ShoppingBag size={11} className="text-[var(--brand-primary)] shrink-0" /> Store
              </span>
            </div>
          </div>

          {/* 3. Bloque Inferior: Botón COMENZAR tipo Píldora + KEEP GOING + Línea divisoria de lado a lado */}
          <div className="w-full flex flex-col items-center shrink-0">
            <button
              onClick={() => { setMode("signup_type"); setErr(""); setInfo(""); }}
              className="w-full py-4 rounded-full bg-[var(--brand-primary)] hover:opacity-90 text-white font-extrabold text-sm tracking-[2px] uppercase shadow-lg shadow-sky-500/30 active:scale-[0.98] transition-all cursor-pointer font-['Space_Grotesk',sans-serif]"
            >
              COMENZAR
            </button>

            <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] font-bold tracking-[2.5px] uppercase text-[#6B7A8D] font-['Space_Grotesk',sans-serif]">
              <span>KEEP GOING</span>
              <Flame size={13} className="text-[var(--brand-primary)]" />
            </div>

            {/* Línea divisoria que cruza de lado a lado la pantalla */}
            <div className="w-[calc(100%+3rem)] -mx-6 border-t border-[#E2E8F0] mt-4 pt-3 text-center">
              <button
                onClick={() => { setMode("login"); setErr(""); setInfo(""); }}
                className="w-full py-1 text-xs font-bold tracking-[2px] uppercase text-[#0B1929] hover:text-[var(--brand-primary)] transition-colors cursor-pointer font-['Space_Grotesk',sans-serif]"
              >
                INICIAR SESIÓN
              </button>
            </div>
          </div>
        </div>
        ) : (
          <div className="flex-1 h-full flex flex-col items-center justify-start px-3.5 py-4 pb-16 relative z-10 overflow-y-auto overscroll-y-contain w-full min-h-0">
            {renderAuthFormCard()}
          </div>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════════════════
          VISTA 2: ESCRITORIO (>= md) - DISEÑO HERO WEB INTEGRAL
         ══════════════════════════════════════════════════════════════════ */}
      <main className="hidden md:flex flex-1 w-full max-w-6xl mx-auto px-6 lg:px-10 py-4 lg:py-6 items-center justify-between gap-8 lg:gap-14 z-10 my-auto">
        
        {/* Columna Izquierda: Showcase de Marca, Pilares y Especialistas */}
        <div className="flex-1 flex flex-col justify-center max-w-xl pr-2">
          
          {/* Badge superior */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-50 border border-blue-100 text-[11px] font-bold text-[var(--brand-primary)] uppercase tracking-wider mb-4 w-fit shadow-2xs">
            <Flame size={14} className="text-[var(--brand-primary)]" />
            <span>Ecosistema de Salud Clínica & Alto Rendimiento</span>
          </div>

          {/* Gran titular */}
          <h1 className="text-3xl lg:text-4xl xl:text-5xl font-black text-[#0B1929] tracking-tight leading-[1.15]" style={{ fontFamily: "Space Grotesk, sans-serif" }}>
            Tu nutrición clínica y entrenamiento, <span className="text-[var(--brand-primary)]">en un mismo lugar.</span>
          </h1>

          <p className="text-sm lg:text-base text-[#6B7A8D] mt-3.5 mb-6 leading-relaxed" style={{ fontFamily: "DM Sans, sans-serif" }}>
            Accede a tus planes dietoterapéuticos calculados al gramo, registra tus rutinas con sobrecarga progresiva y sincroniza tus avances antropométricos directamente con tu especialista.
          </p>

          {/* Grid de 4 Pilares */}
          <div className="grid grid-cols-2 gap-3 mb-7">
            <div className="p-3.5 bg-white/90 backdrop-blur-xs rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100">
                <Apple size={18} />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#0B1929] leading-tight">Nutrición Clínica</h4>
                <p className="text-[11px] text-[#6B7A8D] mt-0.5 leading-snug">Menús y macros adaptados a tu salud.</p>
              </div>
            </div>

            <div className="p-3.5 bg-white/90 backdrop-blur-xs rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[var(--brand-primary)] flex items-center justify-center shrink-0 border border-blue-100">
                <Dumbbell size={18} />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#0B1929] leading-tight">Rutinas Progresivas</h4>
                <p className="text-[11px] text-[#6B7A8D] mt-0.5 leading-snug">Sobrecarga, series y control de cargas.</p>
              </div>
            </div>

            <div className="p-3.5 bg-white/90 backdrop-blur-xs rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 border border-purple-100">
                <TrendingUp size={18} />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#0B1929] leading-tight">Analítica & Progreso</h4>
                <p className="text-[11px] text-[#6B7A8D] mt-0.5 leading-snug">Bioimpedancia, medidas e histórico visual.</p>
              </div>
            </div>

            <div className="p-3.5 bg-white/90 backdrop-blur-xs rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0 border border-sky-100">
                <ShoppingBag size={18} />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#0B1929] leading-tight">FLUX Store</h4>
                <p className="text-[11px] text-[#6B7A8D] mt-0.5 leading-snug">Suplementación y ropa oficial.</p>
              </div>
            </div>
          </div>

          {/* Escaparate de Especialistas Certificados en Desktop */}
          <div className="flex items-center gap-4 pt-1 border-t border-[#E2E8F0]/80">
            <div className="flex items-center -space-x-2">
              {showcaseCards.map((card, idx) => (
                <div key={card.id || idx} className="w-9 h-9 rounded-full border-2 border-white shadow-sm overflow-hidden bg-white shrink-0">
                  <img
                    src={card.logo_url || "/flux_logo.jpeg"}
                    alt="Especialista"
                    className="w-full h-full object-cover"
                    onError={(e) => { e.currentTarget.src = "/flux_logo.jpeg"; }}
                  />
                </div>
              ))}
            </div>
            <div>
              <p className="text-xs font-bold text-[#0B1929] leading-tight flex items-center gap-1.5">
                <span>Especialistas y Consultorios Verificados</span>
                <ShieldCheck size={14} className="text-emerald-500" />
              </p>
              <p className="text-[11px] text-[#6B7A8D] mt-0.5">Atención presencial y consulta en línea personalizada.</p>
            </div>
          </div>
        </div>

        {/* Columna Derecha: Tarjeta de Acceso Interactiva */}
        <div className="w-full max-w-[420px] shrink-0 flex items-center justify-center">
          {mode === "welcome" ? (
            <div className="w-full bg-white text-[#0B1929] rounded-3xl border border-[#E2E8F0] shadow-xl p-7 lg:p-8 flex flex-col items-center text-center animate-in">
              
              {/* Escaparate de logos sobre la tarjeta */}
              <div className="flex items-center justify-center w-full py-1 mb-5">
                {showcaseCards.map((card, idx) => (
                  <div
                    key={card.id || idx}
                    className={`${cardSlotStyles[idx]} bg-white flex items-center justify-center relative overflow-hidden transition-all duration-300`}
                  >
                    <img
                      src={card.logo_url || "/flux_logo.jpeg"}
                      alt="Logo especialista"
                      onError={(e) => { e.currentTarget.src = "/flux_logo.jpeg"; }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>

              <div className="text-3xl font-black tracking-[4px] text-[#0B1929] uppercase leading-none font-['Space_Grotesk',sans-serif]">
                FLUX
              </div>
              <div className="tracking-[3px] text-[10px] font-bold text-[var(--brand-primary)] uppercase mt-2 mb-2 font-['Space_Grotesk',sans-serif]">
                SPORT SUPPLEMENTS
              </div>
              
              <p className="text-xs text-[#6B7A8D] mb-6 max-w-[280px] leading-relaxed">
                Ingresa con tu cuenta para acceder a tu expediente o regístrate en la plataforma.
              </p>

              <div className="w-full space-y-3">
                <button
                  onClick={() => { setMode("login"); setErr(""); setInfo(""); }}
                  className="w-full py-3.5 rounded-2xl bg-[var(--brand-primary)] hover:opacity-90 text-white font-extrabold text-xs tracking-[2px] uppercase shadow-lg shadow-sky-500/25 active:scale-[0.98] transition-all cursor-pointer font-['Space_Grotesk',sans-serif] flex items-center justify-center gap-2"
                >
                  <span>INICIAR SESIÓN</span>
                  <ArrowRight size={15} />
                </button>
                <button
                  onClick={() => { setMode("signup_type"); setErr(""); setInfo(""); }}
                  className="w-full py-3.5 rounded-2xl bg-[#F0F4FA] hover:bg-[#E2E8F0] text-[#0B1929] font-bold text-xs tracking-[1.5px] uppercase transition-all cursor-pointer font-['Space_Grotesk',sans-serif] flex items-center justify-center gap-2"
                >
                  <span>COMENZAR / CREAR CUENTA</span>
                </button>
              </div>

              <div className="mt-6 pt-4 border-t border-[#E2E8F0] w-full flex items-center justify-center gap-1.5 text-[10px] font-bold tracking-[2px] uppercase text-[#6B7A8D] font-['Space_Grotesk',sans-serif]">
                <span>KEEP GOING</span>
                <Flame size={12} className="text-[var(--brand-primary)]" />
              </div>
            </div>
          ) : (
            renderAuthFormCard()
          )}
        </div>
      </main>

      {/* ── Pie de página Desktop ── */}
      <footer className="hidden md:flex items-center justify-between px-8 lg:px-12 py-3 text-[11px] text-[#94A3B8] border-t border-[#E2E8F0]/70 bg-white/50 shrink-0">
        <span>FLUX Health System &copy; {new Date().getFullYear()} &bull; Todos los derechos reservados</span>
        <span>Nutrición Clínica &bull; Rendimiento Físico &bull; Suplementación Deportiva</span>
      </footer>
    </div>
  );
}

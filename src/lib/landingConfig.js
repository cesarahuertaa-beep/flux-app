import { dbGet, dbGetFresh, dbPatch, dbPost, getValidToken, invalidateCache, storageUpload } from "./supabase";

const SUPA_URL = import.meta.env.VITE_SUPABASE_URL;
const KEY_LANDING_CONFIG = "flux_landing_tienda_config";

export const DEFAULT_LANDING_CONFIG = {
  // Lista de números de ventas para rotación / balanceo
  whatsapp_ventas_numeros: [
    { id: "v1", nombre: "Ventas Principal", numero: "7751016733", activo: true }
  ],
  whatsapp_ventas: "7751016733",
  whatsapp_mensaje: "¡Hola FLUX! Me interesa adquirir [producto] por $[precio].",
  tienda_activa: true,

  // Configuración de Tiendas (Play Store / App Store) y Descargas
  playstore_url: "https://play.google.com/store/apps/details?id=com.fluxsport.app",
  playstore_activo: false, // true = publicado para todos, false = fase beta/testers
  appstore_url: "",
  appstore_activo: false, // true = publicado en App Store, false = oculto/pendiente
  qr_destino_url: "https://www.flux-sport.com/app",
  qr_imagen_url: "",

  // Canales de contacto y soporte
  whatsapp_soporte: "7751016733",
  email_contacto: "Flux.Sport.C@gmail.com",
  instagram_url: "",
  tiktok_url: "",
  youtube_url: "",
  facebook_url: "",
  app_video_url: "", // Video vertical 9:16 de la app para el showcase del smartphone
  app_screenshots: [], // array de { id, url, title }
  external_links: {} // mapa { [prodId]: url }
};

const TIENDA_OWNED_KEYS = Object.keys(DEFAULT_LANDING_CONFIG);

/**
 * Normaliza una URL externa ingresada por el usuario (agrega https:// si falta
 * y bloquea esquemas peligrosos como javascript:/data:).
 */
export function normalizeExternalUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^(javascript|data|vbscript):/i.test(val)) return "";
  if (/^https?:\/\//i.test(val)) return val;
  if (val.startsWith("//")) return `https:${val}`;
  return `https://${val}`;
}

/**
 * Normaliza un número de teléfono capturado para WhatsApp:
 * - Si tiene 12 dígitos empezando con 52 (o 13 con 521), extrae los 10 dígitos nacionales.
 * - Conserva otros códigos internacionales sin duplicar +52.
 */
export function normalizeWhatsAppDigits(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 13 && digits.startsWith("521")) return digits.slice(3);
  if (digits.length === 12 && digits.startsWith("52")) return digits.slice(2);
  return digits;
}

export function formatPhoneDisplay(raw) {
  const digits = normalizeWhatsAppDigits(raw);
  if (!digits) return "";
  if (digits.length === 10) return `+52 ${digits}`;
  return `+${digits}`;
}

const normalizeLoadedLandingConfig = (data) => {
  const merged = { ...DEFAULT_LANDING_CONFIG, ...(data && typeof data === "object" ? data : {}) };
  if (!Array.isArray(merged.whatsapp_ventas_numeros) || merged.whatsapp_ventas_numeros.length === 0) {
    merged.whatsapp_ventas_numeros = [
      { id: "v1", nombre: "Ventas Principal", numero: normalizeWhatsAppDigits(merged.whatsapp_ventas || "7751016733") || "7751016733", activo: true }
    ];
  } else {
    merged.whatsapp_ventas_numeros = merged.whatsapp_ventas_numeros.map((item, idx) => ({
      id: item?.id || `v_${idx + 1}`,
      nombre: item?.nombre || `Asesor ${idx + 1}`,
      numero: normalizeWhatsAppDigits(item?.numero || ""),
      activo: item?.activo !== false,
    })).filter((item) => Boolean(item.numero));
  }
  return merged;
};

/**
 * Devuelve la configuración de Landing/Tienda en memoria/localStorage inmediatamente.
 */
export function peekLandingConfig() {
  try {
    const raw = localStorage.getItem(KEY_LANDING_CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw);
      return normalizeLoadedLandingConfig(parsed);
    }
  } catch {}
  return { ...DEFAULT_LANDING_CONFIG };
}

/**
 * Obtiene la configuración desde PostgreSQL (con fallback a RPC pública / Storage JSON).
 */
export async function fetchLandingConfig({ force = false } = {}) {
  const local = peekLandingConfig();

  // 1. Intentar desde la tabla PostgreSQL public.configuracion_plataforma (solo con sesión autenticada)
  if (getValidToken()) {
    try {
      const fetcher = force ? dbGetFresh : dbGet;
      const rows = await fetcher("configuracion_plataforma?id=eq.1&select=landing_config");
      if (rows && rows.length > 0 && rows[0].landing_config) {
        const merged = normalizeLoadedLandingConfig(rows[0].landing_config);
        try {
          localStorage.setItem(KEY_LANDING_CONFIG, JSON.stringify(merged));
        } catch {}
        return merged;
      }
    } catch {
      // Continuar a RPC pública / Storage
    }
  }

  // 2. Intentar vía RPC pública SECURITY DEFINER (para visitantes anónimos en Landing sin exponer SPEI ni overrides)
  try {
    const rpcRes = await dbPost("rpc/get_public_landing_config", {});
    const rpcData = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
    if (rpcData && typeof rpcData === "object") {
      const merged = normalizeLoadedLandingConfig(rpcData);
      try {
        localStorage.setItem(KEY_LANDING_CONFIG, JSON.stringify(merged));
      } catch {}
      return merged;
    }
  } catch {
    // Continuar al fallback de Storage si aún no se corre el SQL
  }

  // 3. Fallback a Supabase Storage JSON
  if (SUPA_URL) {
    try {
      const url = `${SUPA_URL}/storage/v1/object/public/logos/tienda_config.json?t=${Date.now()}`;
      const r = await fetch(url, { cache: "no-store" });
      if (r.ok) {
        const data = await r.json();
        if (data && typeof data === "object") {
          const merged = normalizeLoadedLandingConfig(data);
          try {
            localStorage.setItem(KEY_LANDING_CONFIG, JSON.stringify(merged));
          } catch {}
          return merged;
        }
      }
    } catch (e) {
      console.warn("fetchLandingConfig storage fallback:", e);
    }
  }

  return local;
}

const buildPublicSnapshot = (cfg) => {
  const clean = {};
  TIENDA_OWNED_KEYS.forEach((k) => {
    if (cfg[k] !== undefined) clean[k] = cfg[k];
  });
  return clean;
};

const normalizeTiendaPatchFields = (source, { fillUrlDefaults = false } = {}) => {
  const patch = {};
  if (!source || typeof source !== "object") return patch;

  TIENDA_OWNED_KEYS.forEach((k) => {
    if (!Object.prototype.hasOwnProperty.call(source, k) || source[k] === undefined) return;
    const val = source[k];
    if (k === "playstore_url") {
      patch[k] = normalizeExternalUrl(val) || (fillUrlDefaults ? DEFAULT_LANDING_CONFIG.playstore_url : "");
    } else if (k === "qr_destino_url") {
      patch[k] = normalizeExternalUrl(val) || (fillUrlDefaults ? DEFAULT_LANDING_CONFIG.qr_destino_url : "");
    } else if (
      k === "instagram_url" ||
      k === "tiktok_url" ||
      k === "youtube_url" ||
      k === "facebook_url" ||
      k === "app_video_url"
    ) {
      patch[k] = normalizeExternalUrl(val);
    } else if (k === "whatsapp_soporte" || k === "whatsapp_ventas") {
      patch[k] = normalizeWhatsAppDigits(val);
    } else if (k === "email_contacto") {
      patch[k] = String(val || "").trim();
    } else {
      patch[k] = val;
    }
  });
  return patch;
};

export async function saveLandingConfig(newConfig, { partial = false, silentStorage = false } = {}) {
  const baseLocal = peekLandingConfig();
  const merged = partial ? baseLocal : normalizeLoadedLandingConfig(newConfig);

  // Construir parche solo con claves de Tienda/Landing para no pisar claves internas como `nutri_status_overrides`
  const tiendaPatch = partial
    ? normalizeTiendaPatchFields(newConfig, { fillUrlDefaults: true })
    : normalizeTiendaPatchFields(buildPublicSnapshot(merged), { fillUrlDefaults: true });

  if (Object.keys(tiendaPatch).length === 0) {
    return baseLocal;
  }

  let persisted = normalizeLoadedLandingConfig({ ...merged, ...tiendaPatch });
  let dbSaved = false;
  let dbError = null;

  // 1. Intentar guardado atómico vía RPC (funciona para superadmin y staff con módulo tienda sin exponer SPEI)
  try {
    const rpcRes = await dbPost("rpc/save_tienda_landing_config", { p_patch: tiendaPatch });
    const rpcData = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
    if (rpcData && !Array.isArray(rpcData) && typeof rpcData === "object") {
      persisted = normalizeLoadedLandingConfig(rpcData);
    }
    dbSaved = true;
  } catch (rpcErr) {
    // 2. Fallback directo a configuracion_plataforma haciendo merge sobre la lectura FRESCA en BD
    try {
      const freshRows = await dbGetFresh("configuracion_plataforma?id=eq.1&select=landing_config").catch(() => []);
      const freshExisting =
        freshRows?.[0]?.landing_config && typeof freshRows[0].landing_config === "object"
          ? freshRows[0].landing_config
          : {};
      const nextDbPayload = {
        ...freshExisting,
        ...tiendaPatch,
      };
      await dbPatch("configuracion_plataforma?id=eq.1", { landing_config: nextDbPayload });
      persisted = normalizeLoadedLandingConfig(nextDbPayload);
      dbSaved = true;
    } catch (patchErr) {
      dbError = patchErr || rpcErr;
    }
  }

  // 3. Respaldo público en Supabase Storage (sin `nutri_status_overrides` ni datos internos)
  let storageSaved = false;
  if (SUPA_URL) {
    try {
      const publicJson = buildPublicSnapshot(persisted);
      const blob = new Blob([JSON.stringify(publicJson, null, 2)], {
        type: "application/json",
      });
      await storageUpload("logos", "tienda_config.json", blob, { upsert: true });
      storageSaved = true;
    } catch (e) {
      if (!silentStorage) {
        console.error("Error guardando config de tienda/landing en Storage:", e);
      }
    }
  }

  if (!dbSaved) {
    throw dbError || new Error("No se pudieron guardar los ajustes en la base de datos.");
  }

  try {
    localStorage.setItem(KEY_LANDING_CONFIG, JSON.stringify(persisted));
  } catch {}
  invalidateCache("configuracion_plataforma");

  window.dispatchEvent(
    new CustomEvent("flux:landing-config-updated", { detail: persisted })
  );
  if (!storageSaved && !silentStorage) {
    console.warn("Configuración guardada en PostgreSQL; el respaldo en Storage JSON no se pudo actualizar.");
  }
  return persisted;
}

/**
 * Formatea un número de WhatsApp para enlace internacional (por defecto México +52).
 */
export function formatWhatsAppUrl(number, message = "") {
  const clean = normalizeWhatsAppDigits(number);
  if (!clean) return "#";
  const fullNumber = clean.length === 10 ? `52${clean}` : clean;
  const encodedMsg = message ? encodeURIComponent(message) : "";
  return `https://wa.me/${fullNumber}${encodedMsg ? `?text=${encodedMsg}` : ""}`;
}

/**
 * Obtiene un número de ventas activo rotando aleatoriamente entre los asesores habilitados.
 * Si existen asesores configurados pero todos están pausados, retorna "" (no redirige a un asesor pausado).
 */
export function getActiveSalesWhatsApp(config) {
  const list = Array.isArray(config?.whatsapp_ventas_numeros) ? config.whatsapp_ventas_numeros : [];
  if (list.length > 0) {
    const activeList = list.filter(
      (item) => item && item.activo !== false && normalizeWhatsAppDigits(item.numero || "").length >= 10
    );
    if (activeList.length > 0) {
      const chosen = activeList[Math.floor(Math.random() * activeList.length)];
      return normalizeWhatsAppDigits(chosen.numero);
    }
    return "";
  }
  return normalizeWhatsAppDigits(config?.whatsapp_ventas || "7751016733");
}

// ── Shared Helpers ──────────────────────────────────────────────────────────

/**
 * Escapa caracteres HTML para prevenir XSS al inyectar en HTML strings.
 */
export const escapeHtml = (str) => {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

/**
 * Parsea el campo `fotos` que puede ser array, JSON string, o URL string.
 */
export const parseFotos = (fotos) => {
  if (!fotos) return [];
  if (Array.isArray(fotos)) return fotos;
  try {
    return JSON.parse(fotos);
  } catch (e) {
    return typeof fotos === "string" && fotos.startsWith("http") ? [fotos] : [];
  }
};

/**
 * Parsea una fecha o timestamp a mediodía local (12:00:00) para evitar desfases
 * por zona horaria UTC (ej. UTC-6 en México convirtiendo T00:00:00Z al día anterior)
 * o por cambios de horario de verano (23h / 25h).
 */
export const parseLocalDateNoon = (dateStr) => {
  if (!dateStr) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  }
  const str = String(dateStr).trim();
  // Si es fecha pura YYYY-MM-DD o medianoche UTC (T00:00:00), tomar año/mes/día literal en zona local
  if (/^\d{4}-\d{2}-\d{2}$/.test(str) || /^\d{4}-\d{2}-\d{2}T00:00:00/.test(str)) {
    const [y, m, d] = str.slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0);
  }
  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) {
    const [y, m, d] = str.slice(0, 10).split("-").map(Number);
    if (y && m && d) return new Date(y, m - 1, d, 12, 0, 0, 0);
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0, 0);
};

/**
 * Calcula la semana actual del ciclo (1-indexed) en la zona horaria local del usuario.
 * El corte a la siguiente semana ocurre exactamente a las 00:00:00 hora local del día 8, 15, 22, etc.
 */
export const getCurrentCycleWeekInfo = (startStr) => {
  if (!startStr) return { currentCycleWeek: 1, isFuture: false };
  const t0 = parseLocalDateNoon(startStr);
  const now = new Date();
  const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const diffDays = Math.round((todayNoon.getTime() - t0.getTime()) / 86400000);
  const isFut = diffDays < 0;
  const wk = isFut ? 1 : Math.floor(diffDays / 7) + 1;
  return { currentCycleWeek: isNaN(wk) ? 1 : Math.max(1, wk), isFuture: isFut };
};

/**
 * Genera array de semanas con labels de fecha para una rutina o ciclo y determina cuál es la semana actual
 * usando aritmética segura en zona horaria local.
 */
export const getSemanasConFecha = (item, ciclo = null) => {
  if (!item && !ciclo) return [];
  const startRaw = item?.fecha_inicio || ciclo?.fecha_inicio || ciclo?.created_at || item?.created_at;
  const inicioNoon = parseLocalDateNoon(startRaw);

  let totalWeeks = parseInt(item?.semanas) || 0;
  if (!totalWeeks && ciclo?.nombre?.includes("|")) {
    totalWeeks = parseInt(ciclo.nombre.split("|")[1]) || 4;
  }
  if (!totalWeeks) totalWeeks = 4;

  const now = new Date();
  const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);

  return Array.from({ length: totalWeeks }, (_, i) => {
    const start = new Date(inicioNoon);
    start.setDate(start.getDate() + i * 7);

    const end = new Date(start);
    end.setDate(end.getDate() + 6);

    const isCurrent = todayNoon.getTime() >= start.getTime() && todayNoon.getTime() <= end.getTime();

    const fmt = (d) =>
      `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;

    return { label: `${fmt(start)}-${fmt(end)}`, idx: i, weekNum: i + 1, isCurrent };
  });
};

/**
 * Filtra las semanas generadas por `getSemanasConFecha` para mostrar únicamente hasta la semana actual:
 * - Ciclo futuro (aún no inicia): solo Semana 1 (sin exponer semanas futuras).
 * - Ciclo en curso: semanas 1..actual.
 * - Ciclo concluido: todas las semanas del ciclo.
 */
export const getVisibleCycleWeeks = (item, ciclo = null) => {
  const all = getSemanasConFecha(item, ciclo);
  if (all.length === 0) return [];
  const startRaw = item?.fecha_inicio || ciclo?.fecha_inicio || ciclo?.created_at || item?.created_at;
  const { isFuture } = getCurrentCycleWeekInfo(startRaw);

  if (isFuture) {
    return all.slice(0, 1);
  }
  const currentIdx = all.findIndex((s) => s.isCurrent);
  if (currentIdx !== -1) {
    return all.slice(0, currentIdx + 1);
  }
  return all;
};

const CYCLE_WEEKDAY_MAP = {
  DOM: 0, DOMINGO: 0,
  LUN: 1, LUNES: 1,
  MAR: 2, MARTES: 2,
  MIE: 3, MIÉ: 3, MIERCOLES: 3, MIÉRCOLES: 3,
  JUE: 4, JUEVES: 4,
  VIE: 5, VIERNES: 5,
  SAB: 6, SÁB: 6, SABADO: 6, SÁBADO: 6,
};

/** Extrae el día JS (`0..6`) de una etiqueta tipo `LUN|...` / `MIE`, o `null` si no tiene día de semana explícito. */
export const parseScheduleJsWeekday = (rawLabel) => {
  const parts = String(rawLabel || "").split("|");
  const rawTag = (parts.length > 1 ? parts[0] : parts[0] || "").trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(CYCLE_WEEKDAY_MAP, rawTag)
    ? CYCLE_WEEKDAY_MAP[rawTag]
    : null;
};

/**
 * Determina si un slot/sesión (rutina o día nutricional) ya llegó al día calendario actual (`todayNoon`)
 * dentro de la semana `weekIdx` (0-based) de un ciclo iniciado en `startStr`.
 */
export const hasCycleSlotArrived = ({
  dayTagOrName,
  slotIdx = 0,
  totalSlots = 1,
  weekIdx = 0,
  startStr,
  todayNoon,
}) => {
  if (!startStr) return true;
  const inicioNoon = parseLocalDateNoon(startStr);
  const weekStart = new Date(inicioNoon.getFullYear(), inicioNoon.getMonth(), inicioNoon.getDate() + weekIdx * 7, 12, 0, 0, 0);
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6, 12, 0, 0, 0);

  if (weekEnd.getTime() < todayNoon.getTime()) return true;
  if (weekStart.getTime() > todayNoon.getTime()) return false;

  const jsWeekday = parseScheduleJsWeekday(dayTagOrName);
  const safeTotal = Math.max(1, totalSlots);
  const offsetDays = jsWeekday !== null
    ? (jsWeekday - weekStart.getDay() + 7) % 7
    : (safeTotal <= 1 ? 0 : Math.floor((slotIdx * 7) / safeTotal));

  const sessionDate = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + offsetDays, 12, 0, 0, 0);
  return sessionDate.getTime() <= todayNoon.getTime();
};

/**
 * Comprime y redimensiona una imagen antes de subirla para evitar timeouts,
 * optimizar ancho de banda móvil y acelerar la carga en la galería.
 * Si el archivo no es imagen o falla el procesamiento, retorna el archivo original.
 */
export const compressImageIfNeeded = async (file, maxDimension = 1920, quality = 0.82) => {
  if (!file || typeof window === "undefined" || !file.type?.startsWith("image/")) {
    return file;
  }
  // Si es GIF o SVG, no recomprimir para preservar animación o vectores
  if (file.type === "image/gif" || file.type === "image/svg+xml") {
    return file;
  }

  return new Promise((resolve) => {
    try {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        let { width, height } = img;
        if (width <= maxDimension && height <= maxDimension && file.size < 1024 * 1024) {
          // Ya es pequeña (<1MB y dimensiones moderadas), subir directa
          return resolve(file);
        }

        if (width > height && width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(file);

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size < file.size) {
              try {
                const compressedFile = new File([blob], file.name || "foto.jpg", {
                  type: "image/jpeg",
                  lastModified: Date.now(),
                });
                resolve(compressedFile);
              } catch {
                resolve(blob);
              }
            } else {
              resolve(file);
            }
          },
          "image/jpeg",
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    } catch (e) {
      resolve(file);
    }
  });
};

/**
 * Determina qué módulos de atleta (Nutrición / Entrenamiento) están activos según el ciclo vigente.
 * Cuando todavía no existe ningún plan creado (cicloActivo === null), ambos permanecen ocultos.
 */
export const getCycleServices = (cicloActivo, fallbackServicios = null) => {
  if (!cicloActivo) {
    return { hasPlan: false, nutricion: false, entrenamiento: false };
  }
  const parts = String(cicloActivo.nombre || "").split("|");
  const servicesList = parts[2] ? parts[2].split(",") : null;
  if (servicesList) {
    return {
      hasPlan: true,
      nutricion: servicesList.includes("nutri"),
      entrenamiento: servicesList.includes("entreno"),
    };
  }
  return {
    hasPlan: true,
    nutricion: fallbackServicios?.nutricion !== false,
    entrenamiento: fallbackServicios?.entrenamiento !== false,
  };
};

/**
 * Separa un nombre completo en { nombres, apellidos }.
 * Si `apellidosGuardados` ya existe en BD, extrae `nombres` exacto sin adivinar.
 */
export const splitFullName = (nombreCompleto, apellidosGuardados = "") => {
  const full = String(nombreCompleto || "").trim().replace(/\s+/g, " ");
  const apSaved = String(apellidosGuardados || "").trim().replace(/\s+/g, " ");

  if (apSaved) {
    if (full.toLowerCase().endsWith(apSaved.toLowerCase()) && full.length > apSaved.length) {
      return {
        nombres: full.slice(0, full.length - apSaved.length).trim(),
        apellidos: apSaved,
      };
    }
    return { nombres: full, apellidos: apSaved };
  }

  if (!full) return { nombres: "", apellidos: "" };
  const words = full.split(" ").filter(Boolean);
  if (words.length === 1) return { nombres: words[0], apellidos: "" };
  if (words.length === 2) return { nombres: words[0], apellidos: words[1] };
  if (words.length === 3) return { nombres: words[0], apellidos: `${words[1]} ${words[2]}` };
  return {
    nombres: `${words[0]} ${words[1]}`,
    apellidos: words.slice(2).join(" "),
  };
};

/**
 * Une Nombre(s) y Apellido(s) en un solo string completo para compatibilidad en BD.
 */
export const joinFullName = (nombres, apellidos) =>
  [String(nombres || "").trim(), String(apellidos || "").trim()].filter(Boolean).join(" ").replace(/\s+/g, " ");

/**
 * Devuelve "PrimerNombre PrimerApellido" para tarjetas, listas y enlaces compactos.
 */
export const formatShortName = (nombreCompleto, apellidosGuardados = "") => {
  const full = String(nombreCompleto || "").trim();
  if (!full) return "";
  const { nombres, apellidos } = splitFullName(full, apellidosGuardados);
  const firstNombre = String(nombres || "").trim().split(/\s+/).filter(Boolean)[0] || "";
  const firstApellido = String(apellidos || "").trim().split(/\s+/).filter(Boolean)[0] || "";
  return [firstNombre, firstApellido].filter(Boolean).join(" ") || full;
};

/**
 * Obtiene iniciales de 1 o 2 letras a partir del nombre del paciente.
 */
export const getInitials = (name) => {
  if (!name) return "P";
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

/**
 * Descarga o comparte una imagen (Blob o URL remota) de forma compatible con
 * Android Capacitor WebView (Web Share API con archivo real) y navegadores Web/PWA/Electron
 * (convirtiendo URLs cross-origin a Blob URL same-origin para respetar `a.download`).
 */
export const downloadOrShareMedia = async ({ blob = null, url = "", fileName = "FLUX_Foto.jpg", title = "FLUX" }) => {
  if (typeof window === "undefined") return false;
  const isNative = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());

  let resolvedBlob = blob;
  if (!resolvedBlob && url) {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        resolvedBlob = await resp.blob();
      }
    } catch {
      // ignore fetch CORS/offline errors, handled below
    }
  }

  if (resolvedBlob) {
    const mime = resolvedBlob.type || (fileName.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg");
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "FLUX_Foto.jpg";

    if (isNative && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        const file = new File([resolvedBlob], safeName, { type: mime });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title });
          return true;
        }
      } catch (err) {
        if (err?.name === "AbortError") return true;
      }
    }

    try {
      const blobUrl = URL.createObjectURL(resolvedBlob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = safeName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => {
        try { URL.revokeObjectURL(blobUrl); } catch {}
      }, 10000);
      return true;
    } catch {
      // fallback below
    }
  }

  if (url) {
    window.open(url, "_blank", "noopener,noreferrer");
    return true;
  }
  return false;
};




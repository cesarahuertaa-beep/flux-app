import { dbGet, dbGetFresh, dbPatch, storageUpload, storageRemoveMany, broadcastTableChange, invalidateCache } from "./supabase";

const SUPA_URL = import.meta.env.VITE_SUPABASE_URL;

export const EMPTY_ANAMNESIS = {
  // Antecedentes Médicos y Clínicos
  patologias: "",
  antecedentes_heredofamiliares: "",
  medicacion_suplementos: "",
  alergias_intolerancias: "",
  sintomas_gi: "",
  cirugias_lesiones: "",
  salud_hormonal_ciclo: "",
  historial_dietas_peso: "",
  calidad_sueno: "",
  ocupacion_actividad: "",
  consumo_alcohol_tabaco: "",
  notas_consulta: "",
  resumen_ia: null,
  updated_at: null,
  completado_por: null, // 'nutriologo' | 'paciente'
};

export const EMPTY_CHECKIN = {
  energia: 4, // 1-5
  saciedad: 4, // 1-5
  digestion: 4, // 1-5
  descanso: 4, // 1-5
  observaciones: "",
  ajustes_solicitados: "",
};

export function getDefaultClinicalRecord() {
  return {
    anamnesis: { ...EMPTY_ANAMNESIS },
    checkins: [], // [{ id, fecha, energia, saciedad, digestion, descanso, observaciones, ajustes_solicitados, adherencia_comidas_pct, adherencia_agua_pct, autor }]
    solicitud_activa: null, // null | 'historia_inicial' | 'checkin_seguimiento'
    solicitud_fecha: null,
    ultima_respuesta_paciente: null,
    servicios_activos: { nutricion: true, entrenamiento: true },
    resumenes_programacion: null,
  };
}

function getCacheKey(clienteId) {
  return `flux_expediente_${clienteId}`;
}

function normalizeClinicalRecord(parsed) {
  return {
    ...getDefaultClinicalRecord(),
    ...(parsed && typeof parsed === "object" ? parsed : {}),
    anamnesis: { ...EMPTY_ANAMNESIS, ...(parsed?.anamnesis || {}) },
    checkins: Array.isArray(parsed?.checkins) ? parsed.checkins : [],
    servicios_activos: {
      nutricion: true,
      entrenamiento: true,
      ...(parsed?.servicios_activos || {}),
    },
  };
}

function getRecordTimestamp(rec) {
  const raw = rec?.updated_at || rec?.anamnesis?.updated_at || rec?.ultima_respuesta_paciente;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function recordHasClinicalContent(rec) {
  return Boolean(
    rec?.anamnesis_completada ||
    rec?.anamnesis?.completado_por ||
    hasAnamnesisData(rec?.anamnesis) ||
    (Array.isArray(rec?.checkins) && rec.checkins.length > 0)
  );
}

function isMissingExpedienteColError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return (
    msg.includes("expediente_clinico") &&
    (msg.includes("schema cache") || msg.includes("column") || msg.includes("pgrst204") || msg.includes("42703"))
  );
}

export function peekClinicalRecord(clienteId) {
  if (!clienteId) return getDefaultClinicalRecord();
  try {
    const raw = localStorage.getItem(getCacheKey(clienteId));
    if (raw) {
      return normalizeClinicalRecord(JSON.parse(raw));
    }
  } catch {
    // ignore
  }
  return getDefaultClinicalRecord();
}

export async function fetchClinicalRecord(clienteId, { fresh = false } = {}) {
  const local = peekClinicalRecord(clienteId);
  if (!clienteId) return local;
  const fetcher = fresh ? dbGetFresh : dbGet;
  const localTs = getRecordTimestamp(local);

  // 1. Intentar desde la tabla PostgreSQL public.clientes (columna expediente_clinico)
  try {
    const rows = await fetcher(`clientes?id=eq.${clienteId}&select=expediente_clinico`);
    if (rows && rows.length > 0 && rows[0].expediente_clinico) {
      const remote = normalizeClinicalRecord(rows[0].expediente_clinico);
      const remoteTs = getRecordTimestamp(remote);
      // Si local es estrictamente más reciente (p. ej. cambio offline aún sin reflejar) o remoto está vacío y local no
      if (
        (localTs > remoteTs && recordHasClinicalContent(local)) ||
        (!recordHasClinicalContent(remote) && recordHasClinicalContent(local) && remoteTs === 0)
      ) {
        return local;
      }
      try {
        localStorage.setItem(getCacheKey(clienteId), JSON.stringify(remote));
      } catch { /* ignore storage error */ }
      return remote;
    }
  } catch {
    // Continuar al fallback de Storage si no existe la columna o falla la lectura
  }

  // 2. Fallback a Supabase Storage JSON
  if (SUPA_URL) {
    try {
      const url = `${SUPA_URL}/storage/v1/object/public/logos/expediente_clinico_${clienteId}.json?t=${Date.now()}`;
      const r = await fetch(url, { cache: "no-store" });
      if (r.ok) {
        const remote = normalizeClinicalRecord(await r.json());
        const remoteTs = getRecordTimestamp(remote);
        if (localTs > remoteTs && recordHasClinicalContent(local)) {
          return local;
        }
        try {
          localStorage.setItem(getCacheKey(clienteId), JSON.stringify(remote));
        } catch {}
        return remote;
      }
    } catch {}
  }

  return local;
}

export async function saveClinicalRecord(
  clienteId,
  nextRecord,
  { throwOnDbError = false, allowReset = false } = {}
) {
  if (!clienteId) return getDefaultClinicalRecord();
  let normalized = normalizeClinicalRecord(nextRecord);

  // Salvaguarda anti-pérdida: nunca sobrescribir un expediente con datos usando un esqueleto vacío accidental
  if (!allowReset) {
    const existingLocal = peekClinicalRecord(clienteId);
    if (recordHasClinicalContent(existingLocal) && !recordHasClinicalContent(normalized)) {
      normalized = normalizeClinicalRecord({
        ...existingLocal,
        solicitud_activa:
          nextRecord?.solicitud_activa !== undefined ? nextRecord.solicitud_activa : existingLocal.solicitud_activa,
        solicitud_fecha:
          nextRecord?.solicitud_fecha !== undefined ? nextRecord.solicitud_fecha : existingLocal.solicitud_fecha,
        servicios_activos: nextRecord?.servicios_activos || existingLocal.servicios_activos,
      });
    }
  }

  normalized.updated_at = new Date().toISOString();

  try {
    localStorage.setItem(getCacheKey(clienteId), JSON.stringify(normalized));
  } catch {
    // ignore
  }

  // 1. Guardar en Supabase Database (public.clientes.expediente_clinico)
  try {
    await dbPatch(`clientes?id=eq.${clienteId}`, { expediente_clinico: normalized });
  } catch (e) {
    console.warn("Guardado de expediente en Supabase Database:", e);
    if (throwOnDbError && !isMissingExpedienteColError(e)) {
      throw e;
    }
  }

  // 2. Respaldo secundario en Supabase Storage
  if (SUPA_URL) {
    try {
      const blob = new Blob([JSON.stringify(normalized)], {
        type: "application/json",
      });
      await storageUpload(
        "logos",
        `expediente_clinico_${clienteId}.json`,
        blob,
        { upsert: true }
      );
    } catch (e) {
      console.warn("Guardado de expediente en caché local (sin red):", e);
    }
  }

  try {
    window.dispatchEvent(
      new CustomEvent("flux:expediente-updated", {
        detail: { clienteId, record: normalized },
      })
    );
    invalidateCache("expediente_clinico", { clienteId });
    broadcastTableChange("expediente_clinico", { clienteId });
  } catch {}
  return normalized;
}

/**
 * Actualiza parcialmente el expediente leyendo primero la versión más reciente en BD/caché
 * para jamás sobrescribir antecedentes o check-ins desde un dispositivo sin caché local.
 */
export async function updateClinicalRecord(clienteId, updater, opts = {}) {
  if (!clienteId) return getDefaultClinicalRecord();
  const latest = await fetchClinicalRecord(clienteId, { fresh: true });
  const next = typeof updater === "function" ? updater(latest) : { ...latest, ...updater };
  return saveClinicalRecord(clienteId, next, opts);
}

export async function deleteClinicalRecord(clienteId) {
  if (!clienteId) return;
  try {
    localStorage.removeItem(getCacheKey(clienteId));
  } catch {
    // ignore
  }
  try {
    await storageRemoveMany("logos", [`expediente_clinico_${clienteId}.json`]);
  } catch {
    // ignore
  }
  try {
    invalidateCache("expediente_clinico", { clienteId });
  } catch {
    // ignore
  }
}

export function hasAnamnesisData(anamnesis) {
  if (!anamnesis) return false;
  const textKeys = [
    "patologias",
    "antecedentes_heredofamiliares",
    "medicacion_suplementos",
    "alergias_intolerancias",
    "sintomas_gi",
    "cirugias_lesiones",
    "salud_hormonal_ciclo",
    "historial_dietas_peso",
    "calidad_sueno",
    "ocupacion_actividad",
    "consumo_alcohol_tabaco",
    "notas_consulta",
    // Backward compatibility for existing records
    "preferencias_alimentos",
    "aversiones_alimentos",
    "r24h_desayuno",
    "r24h_comida",
    "r24h_cena",
  ];
  return textKeys.some(
    (k) => typeof anamnesis[k] === "string" && anamnesis[k].trim().length > 0
  );
}

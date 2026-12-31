import { GRUPOS, normalizeMuscleGroup } from "./constants.js";
import {
  normalizeExerciseName,
  normalizeSeriesDetalle,
  parseRawWeightToKg,
} from "../utils/routineHelpers.js";

/**
 * ============================================================================
 * FLUX Motor Muscular v2 — INPUT → PROCESS → LEDGER → OUTPUT
 * ============================================================================
 * - Identidad estable por ejercicio (`bib:<uuid>` o `custom:<grupo>:<nombre>`).
 * - Parseo unificado de pesos (`kg` y `LB:`) vía `parseRawWeightToKg`.
 * - Exclusión estricta de series `warmup` en objetivo, cumplimiento y 1RM.
 * - Motor en 2 capas (Ejercicio → Músculo) que promedia los deltas semanales
 *   por músculo para evitar ventajas por volumen basura y proteger el saldo
 *   muscular al rotar ejercicios en ciclos nuevos.
 * - Cierres semanales inmutables (Lunes a Domingo) + vista previa en vivo
 *   (solo ganancias positivas en la semana en curso, cero castigos hasta cierre).
 */

export const MUSCLE_ENGINE_VERSION = 2;

export const MUSCLE_RANKS = [
  { name: "Clase G",   material: "Grafito",          min: 0,    color: "#475569", level: 1 },
  { name: "Clase F",   material: "Piedra cálida",    min: 50,   color: "#78716C", level: 2 },
  { name: "Clase E",   material: "Bronce",           min: 160,  color: "#B45309", level: 3 },
  { name: "Clase D",   material: "Cobre brillante",  min: 350,  color: "#D97706", level: 4 },
  { name: "Clase C",   material: "Acero",            min: 700,  color: "#64748B", level: 5 },
  { name: "Clase B",   material: "Zafiro",           min: 1300, color: "#0EA5E9", level: 6 },
  { name: "Clase A",   material: "Violeta profundo", min: 2500, color: "#8B5CF6", level: 7 },
  { name: "Clase S",   material: "Oro puro",         min: 3600, color: "#EAB308", level: 8 },
  { name: "Clase SS",  material: "Plasma",           min: 4800, color: "#F97316", level: 9 },
  {
    name: "Clase SSS",
    material: "Rubí vibrante",
    min: 6000,
    color: "#F43F5E",
    gradient: "linear-gradient(90deg, #F43F5E 0%, #FB7185 60%, #FDE047 100%)",
    glow: "0 0 12px rgba(244, 63, 94, 0.42)",
    level: 10,
  },
];

// Color neutro suave para músculos en 0 XP (sin iniciar), evitando que Grafito
// pese visualmente más que Acero/Piedra en músculos no entrenados.
export const MODEL_IDLE_BODY_COLOR = "#CBD5E1";

// Índices 0..9 corresponden exactamente a frequency 1..10 en @phelian/react-body-highlighter
export const MODEL_HIGHLIGHT_COLORS = MUSCLE_RANKS.map((r) => r.color);

export const MUSCLE_SVG_TO_GROUP = {
  chest: "pecho",
  abs: "abdomen",
  obliques: "oblicuos",
  "front-deltoids": "deltoide_anterior",
  "back-deltoids": "deltoide_posterior",
  trapezius: "trapecio",
  "upper-back": "dorsal",
  "lower-back": "lumbar",
  biceps: "biceps",
  triceps: "triceps",
  forearm: "antebrazo",
  gluteal: "gluteo",
  quadriceps: "cuadriceps",
  hamstring: "isquiotibial",
  calves: "pantorrilla",
  adductor: "aductor",
  abductors: "abductor",
  "left-soleus": "soleo",
  "right-soleus": "soleo",
  neck: "cuello",
};

export const GROUP_TO_SVG_MUSCLES = {
  pecho: ["chest"],
  abdomen: ["abs"],
  oblicuos: ["obliques"],
  deltoide_anterior: ["front-deltoids"],
  deltoide_posterior: ["back-deltoids"],
  trapecio: ["trapezius"],
  dorsal: ["upper-back"],
  lumbar: ["lower-back"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  antebrazo: ["forearm"],
  gluteo: ["gluteal"],
  cuadriceps: ["quadriceps"],
  isquiotibial: ["hamstring"],
  pantorrilla: ["calves"],
  aductor: ["adductor"],
  abductor: ["abductors"],
  soleo: ["left-soleus", "right-soleus"],
  cuello: ["neck"],
};

export const getRankForXP = (xp) => {
  const safeXp = Math.max(0, Number(xp) || 0);
  return [...MUSCLE_RANKS].reverse().find((r) => safeXp >= r.min) || MUSCLE_RANKS[0];
};

export const getNextRankForXP = (xp) => {
  const safeXp = Math.max(0, Number(xp) || 0);
  return MUSCLE_RANKS.find((r) => r.min > safeXp) || null;
};

export const getModelFrequencyForXP = (xp) => {
  const safeXp = Math.max(0, Number(xp) || 0);
  if (safeXp <= 0) return 0; // #CBD5E1 (sin iniciar)
  return getRankForXP(safeXp).level; // 1..10 -> índice 0..9 en MODEL_HIGHLIGHT_COLORS
};

export const buildModelBodyData = (muscleXPMap = {}) => {
  const data = [];
  for (const [groupKey, muscles] of Object.entries(GROUP_TO_SVG_MUSCLES)) {
    const freq = getModelFrequencyForXP(muscleXPMap[groupKey]);
    if (freq > 0) {
      data.push({ name: groupKey, muscles, frequency: freq });
    }
  }
  return data;
};

// ── Normalización de fechas y semanas calendario (Lunes–Domingo) ──────────────

export const parseLocalDayNoon = (input) => {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return new Date(input.getFullYear(), input.getMonth(), input.getDate(), 12, 0, 0, 0);
  }
  const raw = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const [y, m, d] = raw.slice(0, 10).split("-").map(Number);
    if (y && m && d) return new Date(y, m - 1, d, 12, 0, 0, 0);
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0, 0);
};

export const toISODateLocal = (date) => {
  const d = parseLocalDayNoon(date);
  if (!d) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const getMondayStartISO = (input) => {
  const d = parseLocalDayNoon(input);
  if (!d) return null;
  const mondayOffset = (d.getDay() + 6) % 7; // Lunes = 0 ... Domingo = 6
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - mondayOffset, 12, 0, 0, 0);
  return toISODateLocal(monday);
};

const MONDAY_EPOCH_MS = 4 * 86400000; // 1970-01-05T00:00:00Z (Lunes exacto)
const WEEK_MS = 7 * 86400000;

export const weekISOToIndex = (weekStartISO) => {
  if (!weekStartISO) return null;
  const [y, m, d] = String(weekStartISO).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return Math.floor((Date.UTC(y, m - 1, d) - MONDAY_EPOCH_MS) / WEEK_MS);
};

export const weekIndexToISO = (weekIdx) => {
  const dt = new Date(weekIdx * WEEK_MS + MONDAY_EPOCH_MS);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

// ── Identidad y parsing de ejercicios/series ──────────────────────────────────

export const normalizeGroupSafe = (rawGroup) => {
  if (!rawGroup) return "otro";
  const norm = normalizeMuscleGroup(rawGroup);
  return GRUPOS.includes(norm) ? norm : "otro";
};

export const getCanonicalExerciseKey = ({ biblioteca_id, nombre, grupo_muscular }) => {
  if (biblioteca_id) return `bib:${String(biblioteca_id).trim()}`;
  const g = normalizeGroupSafe(grupo_muscular);
  const n = normalizeExerciseName(nombre || "ejercicio");
  return `custom:${g}:${n || "sin_nombre"}`;
};

// Epley acotado a <= 12 reps y con parseRawWeightToKg (soporta kg y LB:)
export const calcCappedEpley1RM = (rawPeso, rawReps) => {
  const pesoKg = parseRawWeightToKg(rawPeso);
  const reps = parseFloat(rawReps);
  if (!pesoKg || !reps || Number.isNaN(reps) || pesoKg <= 0 || reps <= 0) return 0;
  const cappedReps = Math.min(12, reps);
  if (cappedReps <= 1) return Number(pesoKg.toFixed(2));
  return Number((pesoKg * (1 + cappedReps / 30)).toFixed(2));
};

const isValidCompletedReps = (rawReps) => {
  if (rawReps === null || rawReps === undefined) return false;
  const s = String(rawReps).trim();
  if (!s || s === "-" || s === "Falta" || s === "N/A") return false;
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0;
};

const getEffectiveTargetSetsAndWarmups = (ejLike) => {
  const det = normalizeSeriesDetalle(ejLike?.series_detalle);
  const warmupIndices = new Set();
  if (det.length > 0) {
    let effective = 0;
    det.forEach((s, idx) => {
      if (s?.tipo === "warmup") warmupIndices.add(idx);
      else effective += 1;
    });
    return { targetSets: Math.max(1, effective), warmupIndices };
  }
  const n = parseInt(ejLike?.num_series ?? ejLike?.series, 10);
  return { targetSets: Number.isFinite(n) && n > 0 ? n : 4, warmupIndices };
};

const getCycleDurationWeeks = (ciclo, rutinasDelCiclo = []) => {
  const fromRutinas = rutinasDelCiclo.reduce((mx, r) => Math.max(mx, parseInt(r?.semanas, 10) || 0), 0);
  const fromCiclo = parseInt(ciclo?.semanas, 10) || 0;
  return Math.max(fromCiclo, fromRutinas, 4);
};

// Cálculo legado para proteger el piso inicial en la migración (evita caídas de rango)
const computeLegacyFloorXP = (rutinas, progs, directEjs = []) => {
  const ejMap = {};
  const warmupMap = {};
  const regWarmup = (key, detalle) => {
    const { warmupIndices } = getEffectiveTargetSetsAndWarmups({ series_detalle: detalle });
    if (warmupIndices.size > 0) warmupMap[key] = warmupIndices;
  };
  const registerEj = (e) => {
    if (!e?.id) return;
    if (e.grupo_muscular) ejMap[String(e.id)] = e.grupo_muscular;
    regWarmup(String(e.id), e.series_detalle);
    if (Array.isArray(e.alternativas)) {
      e.alternativas.forEach((alt, idx) => {
        const g = alt?.grupo_muscular || e.grupo_muscular;
        if (g) ejMap[`${e.id}__alt_${idx}`] = g;
        regWarmup(`${e.id}__alt_${idx}`, alt?.series_detalle);
      });
    }
  };
  (rutinas || []).forEach((r) => (r.ejercicios || []).forEach(registerEj));
  (directEjs || []).forEach(registerEj);

  const byEj = {};
  (progs || []).forEach((p) => {
    if (!p?.ejercicio_id || p.semana == null) return;
    const varId = p.variante_id || "original";
    const key = varId === "original" ? String(p.ejercicio_id) : `${p.ejercicio_id}__${varId}`;
    const w = Number(p.semana);
    if (!Number.isFinite(w)) return;
    if (!byEj[key]) byEj[key] = {};
    if (!byEj[key][w]) byEj[key][w] = {};
    const s = p.serie != null ? p.serie : 0;
    if (!byEj[key][w][s]) byEj[key][w][s] = {};
    byEj[key][w][s][p.tipo] = p.valor;
  });

  const muscleXP = {};
  GRUPOS.forEach((g) => { muscleXP[g] = 0; });
  const allW = new Set();
  Object.values(byEj).forEach((wMap) => Object.keys(wMap).forEach((w) => allW.add(Number(w))));
  const sorted = Array.from(allW).sort((a, b) => a - b);
  if (sorted.length === 0) return muscleXP;

  const last1RM = {};
  for (const w of sorted) {
    const trained = new Set();
    for (const key in byEj) {
      const baseId = key.split("__")[0];
      const g = normalizeGroupSafe(ejMap[key] || ejMap[baseId]);
      if (!Object.prototype.hasOwnProperty.call(muscleXP, g)) continue;
      const wData = byEj[key][w];
      if (!wData) continue;
      const warm = warmupMap[key];
      const eff = Object.entries(wData).filter(([sk]) => !(warm && warm.has(Number(sk))));
      const check = eff.length > 0 ? eff : Object.entries(wData);
      if (check.some(([, s]) => isValidCompletedReps(s?.reps))) {
        trained.add(g);
        let best = 0;
        eff.forEach(([, s]) => {
          if (isValidCompletedReps(s?.reps)) {
            const e1rm = calcCappedEpley1RM(s?.peso, s?.reps);
            if (e1rm > best) best = e1rm;
          }
        });
        if (best > 0) {
          if (last1RM[key]) {
            const pct = ((best - last1RM[key]) / last1RM[key]) * 100;
            if (pct > 0 && pct <= 60) muscleXP[g] += Math.min(15, Math.round(pct));
          }
          last1RM[key] = best;
        }
      }
    }
    trained.forEach((g) => { muscleXP[g] += 10; });
  }
  return muscleXP;
};

// ── Evaluador puro de una semana (cerrada o vista previa en vivo) ─────────────

const getMissPenalty = (streak) => {
  if (streak <= 1) return -8;
  if (streak === 2) return -10;
  if (streak === 3) return -12;
  return -14;
};

const evaluateSingleWeek = ({
  weekIdx,
  weekStartISO,
  isLivePreview,
  hasActivePlan,
  scheduledExercisesMap, // Map<exercise_key, { exercise_key, biblioteca_id, nombre, grupo, targetSets, completedSets, best1RM }>
  prevMuscleXP,
  prevExerciseStates, // Map<exercise_key, { puntaje_ejercicio, racha_faltas, historial_1rm_12sem, grupo_muscular, biblioteca_id, nombre_ref }>
}) => {
  const nextMuscleXP = { ...prevMuscleXP };
  const nextExerciseStates = new Map();
  prevExerciseStates.forEach((val, k) => {
    nextExerciseStates.set(k, {
      ...val,
      historial_1rm_12sem: Array.isArray(val.historial_1rm_12sem) ? [...val.historial_1rm_12sem] : [],
    });
  });

  const deltaPorMusculo = {};
  const ejerciciosEvaluados = [];
  let sumComplianceRatio = 0;
  let scheduledCount = 0;

  if (!hasActivePlan && scheduledExercisesMap.size === 0) {
    // Semana sin plan vigente: drenaje pasivo -5 pts/semana en músculos iniciados (solo al cierre)
    if (!isLivePreview) {
      for (const g of GRUPOS) {
        const prev = Number(nextMuscleXP[g]) || 0;
        if (prev > 0) {
          const next = Math.max(0, prev - 5);
          deltaPorMusculo[g] = next - prev;
          nextMuscleXP[g] = next;
        }
      }
    }
    return {
      weekStartISO,
      planActivo: false,
      saldoMuscular: nextMuscleXP,
      deltaPorMusculo,
      disciplinaPct: 0,
      ejerciciosEvaluados,
      nextExerciseStates,
    };
  }

  // Agrupar deltas semanales de ejercicios por músculo
  const muscleDeltasBuckets = {};

  for (const item of scheduledExercisesMap.values()) {
    const { exercise_key, biblioteca_id, nombre, grupo, targetSets, completedSets, best1RM } = item;
    if (!GRUPOS.includes(grupo)) continue;

    const prevState = nextExerciseStates.get(exercise_key) || {
      exercise_key,
      biblioteca_id: biblioteca_id || null,
      grupo_muscular: grupo,
      nombre_ref: nombre || "",
      puntaje_ejercicio: 0,
      racha_faltas: 0,
      historial_1rm_12sem: [],
      ultimo_cierre: null,
    };

    const safeTarget = Math.max(1, targetSets);
    const ratio = completedSets / safeTarget;
    scheduledCount += 1;
    sumComplianceRatio += Math.min(1, ratio);

    let consistencia = 0;
    let bonoRm = 0;
    let nextStreak = Number(prevState.racha_faltas) || 0;

    if (completedSets >= safeTarget) {
      consistencia = 10;
      nextStreak = 0;
    } else if (completedSets > 0 && ratio >= 0.5) {
      consistencia = Math.max(2, Math.round(10 * ratio));
      nextStreak = 0;
    } else if (completedSets > 0) {
      // Menos del 50%: neutro (0 pts) y no reinicia la racha
      consistencia = 0;
    } else if (!isLivePreview) {
      // Falta total (0 series al cerrar la semana): penalización escalonada
      nextStreak += 1;
      consistencia = getMissPenalty(nextStreak);
    }

    // Ventana móvil de 12 semanas para e1RM
    const minWindowIdx = weekIdx - 12;
    const recent1RMList = (prevState.historial_1rm_12sem || []).filter((entry) => {
      const idx = weekISOToIndex(entry?.week_start);
      return idx != null && idx >= minWindowIdx && idx < weekIdx && Number(entry?.max_1rm_kg) > 0;
    });
    const ref1RM = recent1RMList.reduce((mx, entry) => Math.max(mx, Number(entry.max_1rm_kg) || 0), 0);

    const updatedHistory = [...recent1RMList];
    if (completedSets > 0 && best1RM > 0) {
      if (ref1RM > 0) {
        const pct = ((best1RM - ref1RM) / ref1RM) * 100;
        if (pct > 0 && pct <= 60) {
          bonoRm = Math.min(15, Math.round(pct));
          updatedHistory.push({ week_start: weekStartISO, max_1rm_kg: best1RM });
        } else if (pct <= 0) {
          // Mantuvo o descarga: bono 0 pero conserva el registro en la ventana
          updatedHistory.push({ week_start: weekStartISO, max_1rm_kg: best1RM });
        }
        // Si pct > 60: filtro anti-typo (ignorado para récord y bono)
      } else {
        // Semana 1 del ejercicio (sin referencia previa en 12 sem): fija baseline sin bono artificial
        bonoRm = 0;
        updatedHistory.push({ week_start: weekStartISO, max_1rm_kg: best1RM });
      }
    }

    const deltaEj = consistencia + bonoRm;
    const nextEjScore = Math.max(0, Math.round((Number(prevState.puntaje_ejercicio) || 0) + deltaEj));

    if (!isLivePreview) {
      nextExerciseStates.set(exercise_key, {
        ...prevState,
        biblioteca_id: biblioteca_id || prevState.biblioteca_id || null,
        grupo_muscular: grupo,
        nombre_ref: nombre || prevState.nombre_ref || "",
        puntaje_ejercicio: nextEjScore,
        racha_faltas: nextStreak,
        historial_1rm_12sem: updatedHistory.slice(-12),
        ultimo_cierre: weekStartISO,
      });
    }

    if (!muscleDeltasBuckets[grupo]) muscleDeltasBuckets[grupo] = [];
    muscleDeltasBuckets[grupo].push(deltaEj);

    ejerciciosEvaluados.push({
      exercise_key,
      nombre: nombre || "",
      grupo_muscular: grupo,
      series_objetivo: safeTarget,
      series_hechas: completedSets,
      consistencia,
      bono_rm: bonoRm,
      delta: deltaEj,
      racha_faltas: nextStreak,
      mejor_1rm_kg: best1RM > 0 ? best1RM : null,
    });
  }

  // Aplicar delta promedio por músculo (evita inflación por cantidad de ejercicios)
  for (const g of GRUPOS) {
    const prev = Number(nextMuscleXP[g]) || 0;
    const deltas = muscleDeltasBuckets[g];
    if (Array.isArray(deltas) && deltas.length > 0) {
      const avgDelta = Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length);
      const effectiveDelta = isLivePreview ? Math.max(0, avgDelta) : avgDelta;
      const next = Math.max(0, prev + effectiveDelta);
      if (next - prev !== 0) {
        deltaPorMusculo[g] = next - prev;
      }
      nextMuscleXP[g] = next;
    } else if (!isLivePreview && prev > 0) {
      // Músculo NO incluido en la rutina de esta semana (con plan activo): drenaje suave -1 pt/sem
      const next = Math.max(0, prev - 1);
      deltaPorMusculo[g] = next - prev;
      nextMuscleXP[g] = next;
    }
  }

  const disciplinaPct = scheduledCount > 0 ? Math.round((sumComplianceRatio / scheduledCount) * 100) : 0;

  return {
    weekStartISO,
    planActivo: true,
    saldoMuscular: nextMuscleXP,
    deltaPorMusculo,
    disciplinaPct,
    ejerciciosEvaluados,
    nextExerciseStates,
  };
};

// ── Entrada principal del motor ───────────────────────────────────────────────

/**
 * Procesa el ledger inmutable + semanas pendientes + vista previa en vivo.
 * Retorna los datos listos para UI (`Progreso.jsx`) y las filas nuevas a persistir.
 */
export function computeMuscularProgressV2({
  clienteId,
  ciclos = [],
  rutinas = [],
  progs = [],
  directEjs = [],
  existingClosures = [],
  existingExerciseStates = [],
  now = new Date(),
}) {
  const validCiclos = Array.isArray(ciclos) ? ciclos : [];
  const validRutinas = Array.isArray(rutinas) ? rutinas : [];
  const validProgs = Array.isArray(progs) ? progs : [];

  const currentWeekISO = getMondayStartISO(now);
  const currentWeekIdx = weekISOToIndex(currentWeekISO);

  // 1. Indexar ciclos, rutinas y ejercicios (incluyendo borrados lógicos para evaluar su semana de baja)
  const rutinasByCiclo = new Map();
  validRutinas.forEach((r) => {
    const cid = r?.ciclo_id ? String(r.ciclo_id) : "__none__";
    if (!rutinasByCiclo.has(cid)) rutinasByCiclo.set(cid, []);
    rutinasByCiclo.get(cid).push(r);
  });

  const cycleWindows = []; // { id, startIdx, endIdxExclusive, rutinas }
  const cycleStartMsById = new Map();

  validCiclos.forEach((c) => {
    if (!c?.id) return;
    const startDate = parseLocalDayNoon(c.fecha_inicio || c.created_at);
    if (!startDate) return;
    const startMonday = getMondayStartISO(startDate);
    const startIdx = weekISOToIndex(startMonday);
    const rList = rutinasByCiclo.get(String(c.id)) || [];
    const duration = getCycleDurationWeeks(c, rList);
    cycleStartMsById.set(String(c.id), startDate.getTime());
    cycleWindows.push({
      id: String(c.id),
      activo: Boolean(c.activo),
      startIdx,
      endIdxExclusive: startIdx + duration,
      rutinas: rList,
    });
  });

  // Mapa completo de ejercicios (rutinas + directEjs huérfanos)
  const ejMetaById = new Map();
  const ejCycleStartMs = new Map();

  const registerEjMeta = (ej, cicloStartMs = null) => {
    if (!ej?.id) return;
    const idStr = String(ej.id);
    if (cicloStartMs != null) ejCycleStartMs.set(idStr, cicloStartMs);
    const grupo = normalizeGroupSafe(ej.grupo_muscular);
    const { targetSets, warmupIndices } = getEffectiveTargetSetsAndWarmups(ej);
    const deactivatedWeekIdx = ej.activo === false && ej.desactivado_at
      ? weekISOToIndex(getMondayStartISO(ej.desactivado_at))
      : null;

    ejMetaById.set(idStr, {
      id: idStr,
      biblioteca_id: ej.biblioteca_id || null,
      nombre: ej.nombre || "",
      grupo,
      exercise_key: getCanonicalExerciseKey(ej),
      targetSets,
      warmupIndices,
      activo: ej.activo !== false,
      deactivatedWeekIdx,
      alternativas: Array.isArray(ej.alternativas) ? ej.alternativas : [],
    });
  };

  validRutinas.forEach((r) => {
    const cMs = r?.ciclo_id ? cycleStartMsById.get(String(r.ciclo_id)) ?? null : null;
    (r.ejercicios || []).forEach((e) => registerEjMeta(e, cMs));
  });
  (directEjs || []).forEach((e) => {
    if (!ejMetaById.has(String(e.id))) registerEjMeta(e, null);
  });

  // 2. Indexar el INPUT de `progreso` por semana calendario real -> (ejId, variante) -> series
  //    (Evita el bug de fallbackStartMs en huérfanos: si no tiene ciclo conocido, usa updated_at/created_at)
  const logsByWeek = new Map(); // weekIdx -> Map<`${ejId}::${varId}`, Map<serieIdx, { peso, reps }>>
  const closedWeekProgs = [];

  validProgs.forEach((p) => {
    if (!p?.ejercicio_id || p.semana == null) return;
    const ejIdStr = String(p.ejercicio_id);
    const baseMs = ejCycleStartMs.get(ejIdStr);
    let weekISO = null;
    if (baseMs != null && Number.isFinite(Number(p.semana))) {
      weekISO = getMondayStartISO(new Date(baseMs + Number(p.semana) * 7 * 86400000));
    }
    if (!weekISO) {
      weekISO = getMondayStartISO(p.updated_at || p.created_at);
    }
    const wIdx = weekISOToIndex(weekISO);
    if (wIdx == null) return;
    if (wIdx < currentWeekIdx) closedWeekProgs.push(p);

    const varId = p.variante_id || "original";
    const slotKey = `${ejIdStr}::${varId}`;
    if (!logsByWeek.has(wIdx)) logsByWeek.set(wIdx, new Map());
    const weekMap = logsByWeek.get(wIdx);
    if (!weekMap.has(slotKey)) weekMap.set(slotKey, new Map());
    const seriesMap = weekMap.get(slotKey);
    const serieIdx = p.serie != null ? Number(p.serie) : 0;
    if (!seriesMap.has(serieIdx)) seriesMap.set(serieIdx, {});
    seriesMap.get(serieIdx)[p.tipo] = p.valor;
  });

  // Helper: construir el mapa de ejercicios programados + completados para una semana wIdx
  const buildWeekScheduleAndPerformance = (wIdx) => {
    // Ciclos vigentes en esta semana (si hay solapamiento, priorizar ciclo activo o el iniciado más recientemente)
    const coveringCycles = cycleWindows
      .filter((cw) => wIdx >= cw.startIdx && wIdx < cw.endIdxExclusive)
      .sort((a, b) => b.startIdx - a.startIdx);
    const hasActivePlan = coveringCycles.length > 0;
    const activeCovering = coveringCycles.filter((cw) => cw.activo);
    const chosenCycles = activeCovering.length > 0 ? activeCovering : coveringCycles.slice(0, 1);

    const scheduled = new Map(); // exercise_key -> aggregated stats
    const weekLogs = logsByWeek.get(wIdx) || new Map();

    // A) Recorrer ejercicios programados en los ciclos vigentes de esa semana
    const accountedLogSlots = new Set();

    chosenCycles.forEach((cw) => {
      cw.rutinas.forEach((r) => {
        (r.ejercicios || []).forEach((rawEj) => {
          const meta = ejMetaById.get(String(rawEj.id));
          if (!meta || !GRUPOS.includes(meta.grupo)) return;
          // Regla antitrampa: si se desactivó ANTES de esta semana, ya no cuenta;
          // si se desactivó DURANTE esta semana (deactivatedWeekIdx === wIdx), SÍ cuenta.
          if (!meta.activo && meta.deactivatedWeekIdx != null && meta.deactivatedWeekIdx < wIdx) {
            return;
          }
          // Si se desactivó pero no tiene fecha (dato viejo), solo cuenta si tuvo logs esa semana
          const origSlot = `${meta.id}::original`;
          const origSeries = weekLogs.get(origSlot);
          if (!meta.activo && meta.deactivatedWeekIdx == null && !origSeries) return;

          // Verificar si el usuario usó alguna alternativa esa semana en lugar del original
          let activeMeta = meta;
          let activeSlot = origSlot;
          let activeSeriesMap = origSeries;
          let activeWarmups = meta.warmupIndices;
          let activeTargetSets = meta.targetSets;

          if ((!origSeries || origSeries.size === 0) && meta.alternativas.length > 0) {
            for (let altIdx = 0; altIdx < meta.alternativas.length; altIdx++) {
              const altSlot = `${meta.id}::alt_${altIdx}`;
              const altSeries = weekLogs.get(altSlot);
              if (altSeries && altSeries.size > 0) {
                const alt = meta.alternativas[altIdx];
                const altGroup = normalizeGroupSafe(alt?.grupo_muscular || meta.grupo);
                const altCfg = getEffectiveTargetSetsAndWarmups({
                  series_detalle: alt?.series_detalle,
                  num_series: alt?.num_series ?? alt?.series ?? meta.targetSets,
                });
                activeMeta = {
                  ...meta,
                  biblioteca_id: alt?.biblioteca_id || meta.biblioteca_id,
                  nombre: alt?.nombre || meta.nombre,
                  grupo: altGroup,
                  exercise_key: getCanonicalExerciseKey({
                    biblioteca_id: alt?.biblioteca_id,
                    nombre: alt?.nombre || meta.nombre,
                    grupo_muscular: altGroup,
                  }),
                };
                activeSlot = altSlot;
                activeSeriesMap = altSeries;
                activeWarmups = altCfg.warmupIndices;
                activeTargetSets = altCfg.targetSets;
                break;
              }
            }
          }

          accountedLogSlots.add(activeSlot);

          let completedSets = 0;
          let best1RM = 0;
          if (activeSeriesMap) {
            activeSeriesMap.forEach((sData, sIdx) => {
              if (activeWarmups.has(Number(sIdx))) return;
              if (isValidCompletedReps(sData?.reps)) {
                completedSets += 1;
                const e1rm = calcCappedEpley1RM(sData?.peso, sData?.reps);
                if (e1rm > best1RM) best1RM = e1rm;
              }
            });
          }

          const existing = scheduled.get(activeMeta.exercise_key);
          if (existing) {
            existing.targetSets += activeTargetSets;
            existing.completedSets += completedSets;
            if (best1RM > existing.best1RM) existing.best1RM = best1RM;
          } else {
            scheduled.set(activeMeta.exercise_key, {
              exercise_key: activeMeta.exercise_key,
              biblioteca_id: activeMeta.biblioteca_id,
              nombre: activeMeta.nombre,
              grupo: activeMeta.grupo,
              targetSets: activeTargetSets,
              completedSets,
              best1RM,
            });
          }
        });
      });
    });

    // B) Incluir también entrenamientos registrados en esa semana de ejercicios fuera del ciclo seleccionado
    //    (ej. sesiones antiguas o alternativas adicionales) para nunca perder trabajo real hecho.
    weekLogs.forEach((seriesMap, slotKey) => {
      if (accountedLogSlots.has(slotKey)) return;
      const [ejIdStr, varId] = slotKey.split("::");
      const meta = ejMetaById.get(ejIdStr);
      if (!meta) return;

      let targetMeta = meta;
      let warmups = meta.warmupIndices;
      let targetSets = meta.targetSets;
      if (varId && varId.startsWith("alt_")) {
        const altIdx = parseInt(varId.slice(4), 10);
        const alt = meta.alternativas?.[altIdx];
        if (alt) {
          const altGroup = normalizeGroupSafe(alt.grupo_muscular || meta.grupo);
          const altCfg = getEffectiveTargetSetsAndWarmups({
            series_detalle: alt.series_detalle,
            num_series: alt.num_series ?? alt.series ?? meta.targetSets,
          });
          targetMeta = {
            ...meta,
            biblioteca_id: alt.biblioteca_id || meta.biblioteca_id,
            nombre: alt.nombre || meta.nombre,
            grupo: altGroup,
            exercise_key: getCanonicalExerciseKey({
              biblioteca_id: alt.biblioteca_id,
              nombre: alt.nombre || meta.nombre,
              grupo_muscular: altGroup,
            }),
          };
          warmups = altCfg.warmupIndices;
          targetSets = altCfg.targetSets;
        }
      }
      if (!GRUPOS.includes(targetMeta.grupo)) return;

      let completedSets = 0;
      let best1RM = 0;
      seriesMap.forEach((sData, sIdx) => {
        if (warmups.has(Number(sIdx))) return;
        if (isValidCompletedReps(sData?.reps)) {
          completedSets += 1;
          const e1rm = calcCappedEpley1RM(sData?.peso, sData?.reps);
          if (e1rm > best1RM) best1RM = e1rm;
        }
      });
      if (completedSets === 0) return;

      const existing = scheduled.get(targetMeta.exercise_key);
      if (existing) {
        existing.completedSets += completedSets;
        if (best1RM > existing.best1RM) existing.best1RM = best1RM;
      } else {
        scheduled.set(targetMeta.exercise_key, {
          exercise_key: targetMeta.exercise_key,
          biblioteca_id: targetMeta.biblioteca_id,
          nombre: targetMeta.nombre,
          grupo: targetMeta.grupo,
          targetSets,
          completedSets,
          best1RM,
        });
      }
    });

    return { hasActivePlan: hasActivePlan || scheduled.size > 0, scheduled };
  };

  // 3. Cargar estado desde el último cierre inmutable en el Ledger (si existe)
  const sortedClosures = (Array.isArray(existingClosures) ? existingClosures : [])
    .filter((c) => c?.week_start)
    .sort((a, b) => String(a.week_start).localeCompare(String(b.week_start)));

  let currentMuscleXP = {};
  GRUPOS.forEach((g) => { currentMuscleXP[g] = 0; });

  let exerciseStates = new Map();
  (Array.isArray(existingExerciseStates) ? existingExerciseStates : []).forEach((st) => {
    if (!st?.exercise_key) return;
    exerciseStates.set(st.exercise_key, {
      exercise_key: st.exercise_key,
      biblioteca_id: st.biblioteca_id || null,
      grupo_muscular: normalizeGroupSafe(st.grupo_muscular),
      nombre_ref: st.nombre_ref || "",
      puntaje_ejercicio: Number(st.puntaje_ejercicio) || 0,
      racha_faltas: Number(st.racha_faltas) || 0,
      historial_1rm_12sem: Array.isArray(st.historial_1rm_12sem) ? st.historial_1rm_12sem : [],
      ultimo_cierre: st.ultimo_cierre || null,
    });
  });

  let lastClosedWeekIdx = null;
  let lastClosedDeltas = {};
  const isInitialSeed = sortedClosures.length === 0;

  if (!isInitialSeed) {
    const latest = sortedClosures[sortedClosures.length - 1];
    lastClosedWeekIdx = weekISOToIndex(latest.week_start);
    const savedSaldo = latest.saldo_muscular && typeof latest.saldo_muscular === "object" ? latest.saldo_muscular : {};
    GRUPOS.forEach((g) => {
      currentMuscleXP[g] = Math.max(0, Number(savedSaldo[g]) || 0);
    });
    lastClosedDeltas = latest.delta_por_musculo && typeof latest.delta_por_musculo === "object"
      ? { ...latest.delta_por_musculo }
      : {};
  }

  // 4. Determinar qué semanas cerradas (< currentWeekIdx) faltan por procesar
  const lastCompletedWeekIdx = currentWeekIdx - 1;
  const newClosuresToPersist = [];
  const allWeekIndicesWithLogs = Array.from(logsByWeek.keys()).filter((w) => w <= lastCompletedWeekIdx).sort((a, b) => a - b);

  let firstWeekToProcess = null;
  if (lastClosedWeekIdx != null) {
    if (lastClosedWeekIdx < lastCompletedWeekIdx) {
      firstWeekToProcess = lastClosedWeekIdx + 1;
    }
  } else if (allWeekIndicesWithLogs.length > 0) {
    firstWeekToProcess = allWeekIndicesWithLogs[0];
  }

  // Evitar procesar bucles gigantes por fechas corruptas (> 156 semanas = 3 años atrás de golpe)
  if (firstWeekToProcess != null && lastCompletedWeekIdx - firstWeekToProcess > 156) {
    firstWeekToProcess = lastCompletedWeekIdx - 156;
  }

  if (firstWeekToProcess != null && firstWeekToProcess <= lastCompletedWeekIdx) {
    for (let wIdx = firstWeekToProcess; wIdx <= lastCompletedWeekIdx; wIdx++) {
      const weekStartISO = weekIndexToISO(wIdx);
      const { hasActivePlan, scheduled } = buildWeekScheduleAndPerformance(wIdx);
      const res = evaluateSingleWeek({
        weekIdx: wIdx,
        weekStartISO,
        isLivePreview: false,
        hasActivePlan,
        scheduledExercisesMap: scheduled,
        prevMuscleXP: currentMuscleXP,
        prevExerciseStates: exerciseStates,
      });

      currentMuscleXP = res.saldoMuscular;
      exerciseStates = res.nextExerciseStates;
      lastClosedDeltas = res.deltaPorMusculo;

      // En la siembra inicial, aplicamos el piso legado SOLO en la última semana cerrada
      // para garantizar que ningún usuario actual baje de rango al migrar al motor v2.
      let isMigrationBaseline = false;
      if (isInitialSeed && wIdx === lastCompletedWeekIdx && closedWeekProgs.length > 0) {
        const legacyFloor = computeLegacyFloorXP(validRutinas, closedWeekProgs, directEjs);
        let adjusted = false;
        for (const g of GRUPOS) {
          if ((legacyFloor[g] || 0) > (currentMuscleXP[g] || 0)) {
            currentMuscleXP[g] = legacyFloor[g];
            adjusted = true;
          }
        }
        isMigrationBaseline = adjusted;
      }

      const activeScores = Object.values(currentMuscleXP).filter((v) => v > 0);
      const scoreGlobal = activeScores.length > 0
        ? Number((activeScores.reduce((a, b) => a + b, 0) / activeScores.length).toFixed(2))
        : 0;

      newClosuresToPersist.push({
        cliente_id: clienteId,
        week_start: weekStartISO,
        plan_activo: res.planActivo,
        saldo_muscular: { ...currentMuscleXP },
        delta_por_musculo: { ...res.deltaPorMusculo },
        disciplina_pct: res.disciplinaPct,
        score_global: scoreGlobal,
        ejercicios_evaluados: res.ejerciciosEvaluados,
        es_migracion_base: isMigrationBaseline,
        engine_version: MUSCLE_ENGINE_VERSION,
        closed_at: now.toISOString(),
      });
    }
  }

  // 5. Vista previa en vivo de la semana en curso (solo ganancias positivas; 0 penalizaciones)
  const { hasActivePlan: liveHasPlan, scheduled: liveScheduled } = buildWeekScheduleAndPerformance(currentWeekIdx);
  const liveRes = evaluateSingleWeek({
    weekIdx: currentWeekIdx,
    weekStartISO: currentWeekISO,
    isLivePreview: true,
    hasActivePlan: liveHasPlan,
    scheduledExercisesMap: liveScheduled,
    prevMuscleXP: currentMuscleXP,
    prevExerciseStates: exerciseStates,
  });

  const finalMuscleXP = liveRes.saldoMuscular;

  // Combinar deltas para mostrar en UI: si hay ganancia en vivo esta semana se muestra, si no el último cierre
  const displayDeltas = {};
  GRUPOS.forEach((g) => {
    const liveDelta = Number(liveRes.deltaPorMusculo[g]) || 0;
    const prevDelta = Number(lastClosedDeltas[g]) || 0;
    if (liveDelta > 0) displayDeltas[g] = { value: liveDelta, isLive: true };
    else if (prevDelta !== 0) displayDeltas[g] = { value: prevDelta, isLive: false };
  });

  // 6. Calcular Score de Disciplina (0–100% promedio de las últimas 4 semanas con plan)
  const allClosuresCombined = [...sortedClosures, ...newClosuresToPersist]
    .filter((c) => c?.plan_activo !== false);
  const recentPlanClosures = allClosuresCombined.slice(-4);
  let disciplineScore = null;
  if (recentPlanClosures.length > 0) {
    disciplineScore = Math.round(
      recentPlanClosures.reduce((acc, c) => acc + (Number(c.disciplina_pct) || 0), 0) / recentPlanClosures.length
    );
  } else if (liveHasPlan && liveScheduled.size > 0) {
    disciplineScore = liveRes.disciplinaPct;
  }

  // 7. Determinar qué músculos mostrar en las tarjetas (los de la rutina activa + cualquiera con XP > 0)
  const activeCycle = validCiclos.find((c) => c.activo) || validCiclos[0];
  const activeRutinas = activeCycle
    ? validRutinas.filter((r) => String(r.ciclo_id) === String(activeCycle.id))
    : validRutinas;
  const sourceRutinas = activeRutinas.length > 0 ? activeRutinas : validRutinas;

  const visibleGroupsSet = new Set();
  sourceRutinas.forEach((r) => {
    (r.ejercicios || []).forEach((e) => {
      if (e?.activo === false) return;
      const g = normalizeGroupSafe(e?.grupo_muscular);
      if (GRUPOS.includes(g)) visibleGroupsSet.add(g);
    });
  });
  GRUPOS.forEach((g) => {
    if ((finalMuscleXP[g] || 0) > 0) visibleGroupsSet.add(g);
  });

  const visibleMuscleXP = {};
  GRUPOS.forEach((g) => {
    if (visibleGroupsSet.has(g)) {
      visibleMuscleXP[g] = Math.max(0, Math.round(finalMuscleXP[g] || 0));
    }
  });

  // Filas listas para persistir en entrenamiento_estado_ejercicios (solo si cerramos semanas nuevas)
  const exerciseStatesToPersist = newClosuresToPersist.length > 0
    ? Array.from(exerciseStates.values()).map((st) => ({
        cliente_id: clienteId,
        exercise_key: st.exercise_key,
        biblioteca_id: st.biblioteca_id || null,
        grupo_muscular: st.grupo_muscular,
        nombre_ref: st.nombre_ref || "",
        puntaje_ejercicio: Number(st.puntaje_ejercicio) || 0,
        racha_faltas: Number(st.racha_faltas) || 0,
        historial_1rm_12sem: st.historial_1rm_12sem || [],
        ultimo_cierre: st.ultimo_cierre || null,
        updated_at: now.toISOString(),
      }))
    : [];

  return {
    visibleMuscleXP,
    allMuscleXP: finalMuscleXP,
    displayDeltas,
    disciplineScore,
    currentWeekISO,
    closuresToPersist: newClosuresToPersist,
    exerciseStatesToPersist,
  };
}

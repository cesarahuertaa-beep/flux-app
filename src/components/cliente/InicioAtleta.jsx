import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  UtensilsCrossed,
  Dumbbell,
  Footprints,
  Droplets,
  CalendarDays,
  Scale,
  ArrowRight,
  ArrowLeftRight,
  Check,
  Plus,
  Minus,
  Flame,
  Activity,
  ChevronRight,
  Settings,
  ClipboardList,
  Smartphone,
  X,
} from "lucide-react";
import { dbPeek, dbGet } from "../../lib/supabase";
import { CachedImage } from "../../lib/mediaCache";
import { parseDiaMetadata, resolveNutritionDayWaterGoalMl } from "../../lib/mealOptions";
import { evaluateRoutineWeekStatus } from "../../utils/routineHelpers";
import { enrichMetrica } from "../../lib/bodyComposition";
import { useStepsTracker } from "../../lib/useStepsTracker";
import { useBackButton } from "../../lib/backButtonHandler";
import RoleSwitcher from "../RoleSwitcher";

const DAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DAY_FULL = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const JS_DAY_CODES = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const ROUTINE_WEEKDAY_CODES = ["DOM", "LUN", "MAR", "MIE", "JUE", "VIE", "SAB"];

const normalizeCode = (str) =>
  String(str || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString("es-MX");

const extractRoutineDayToken = (nombre) => {
  const raw = String(nombre || "").trim();
  if (!raw) return "";
  const firstPart = raw.split("|")[0].trim().split(" ")[0].toUpperCase();
  const map = {
    LUNES: "LUN",
    MARTES: "MAR",
    MIERCOLES: "MIE",
    "MIÉRCOLES": "MIE",
    JUEVES: "JUE",
    VIERNES: "VIE",
    SABADO: "SAB",
    "SÁBADO": "SAB",
    DOMINGO: "DOM",
  };
  return map[firstPart] || firstPart;
};

const formatRoutineTitle = (nombre, idx) => {
  if (!nombre) return `Rutina ${idx + 1}`;
  const parts = String(nombre).split("|");
  return (parts.length > 1 ? parts.slice(1).join("|") : parts[0]).trim() || `Rutina ${idx + 1}`;
};

const resolveTodayDietDayIndex = (dias) => {
  if (!Array.isArray(dias) || dias.length === 0) return 0;
  const todayCodeNorm = normalizeCode(JS_DAY_CODES[new Date().getDay()]);
  const getShort = (d, i) => {
    const raw = d?.dia || d?.nombre;
    if (!raw) return DAY_SHORT[i] ?? `Día ${i + 1}`;
    const meta = parseDiaMetadata(raw);
    return meta.dayCode && meta.dayCode !== "S/D" ? meta.dayCode : DAY_SHORT[i] || "S/D";
  };
  const matchIdx = dias.findIndex((d, i) => normalizeCode(getShort(d, i)) === todayCodeNorm);
  if (matchIdx >= 0) return matchIdx;
  if (todayCodeNorm === "sab" || todayCodeNorm === "dom") {
    const friIdx = dias.findIndex((d, i) => normalizeCode(getShort(d, i)) === "vie");
    return friIdx >= 0 ? friIdx : dias.length - 1;
  }
  return 0;
};

const isMealDoneCheck = (meal, idx, doneMap) => {
  if (!doneMap || typeof doneMap !== "object") return false;
  return Boolean(
    (meal?.id && doneMap[meal.id]) ||
      doneMap[idx] ||
      doneMap[String(idx)] ||
      (meal?.orden != null && doneMap[meal.orden])
  );
};

export default function InicioAtleta({
  session,
  cliente,
  nutri,
  dias = [],
  rutinas = [],
  progreso = {},
  finalizedSessions = {},
  nutriProgreso = {},
  onNutriProgressChange,
  semanaActualCiclo = 1,
  ultimoPeso = null,
  ultimaEstatura = null,
  clinicalRec = null,
  metaPasos = null,
  cicloActivo = null,
  hasNutriService = false,
  hasEntrenamientoService = false,
  isSelfManaged = false,
  isActuallyCivil = false,
  isCivil = false,
  hasMultipleRoles = false,
  multiRoles = [],
  onChangeRole = null,
  isFinished = false,
  isActive = true,
  onNavigateTab,
  onOpenAjustes,
}) {
  const [showRoleModal, setShowRoleModal] = useState(false);
  useBackButton(isActive && showRoleModal, () => setShowRoleModal(false), 50);
  const clienteId = cliente?.id;
  const firstName = String(cliente?.nombre || session?.data?.nombre || "Atleta")
    .trim()
    .split(/\s+/)[0];

  const todayFormatted = useMemo(() => {
    const d = new Date();
    const text = d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }, []);

  const openMiPlanWith = (subtab, planAction = null) => {
    const actionPayload = planAction ? { ...planAction, clienteId } : null;
    try {
      sessionStorage.setItem("flux_programar_subtab", subtab);
      if (actionPayload) {
        sessionStorage.setItem("flux_programar_plan_action", JSON.stringify(actionPayload));
      } else {
        sessionStorage.removeItem("flux_programar_plan_action");
      }
    } catch {}
    window.dispatchEvent(new CustomEvent("flux:programar-subtab", { detail: { subtab } }));
    if (actionPayload) {
      window.dispatchEvent(new CustomEvent("flux:programar-plan-action", { detail: actionPayload }));
    }
    onNavigateTab?.("mi_plan");
  };

  // ── Tracker compartido de pasos NEAT ──
  const stepsState = useStepsTracker({
    cliente,
    isActive,
    pollActive: isActive,
    autoRequestPermission: false,
    ultimoPeso: ultimoPeso || parseFloat(clinicalRec?.anamnesis?.peso) || null,
    ultimaEstatura: ultimaEstatura || parseFloat(clinicalRec?.anamnesis?.estatura) || null,
    sexoFallback: clinicalRec?.anamnesis?.genero || clinicalRec?.anamnesis?.sexo || null,
    metaPasos,
    isSelfManaged,
  });

  // ── Día nutricional actual y sincronización bidireccional de comidas/hidratación ──
  const safeDayIdx = useMemo(() => resolveTodayDietDayIndex(dias), [dias]);
  const diaActual = hasNutriService && Array.isArray(dias) && dias.length > 0 ? dias[safeDayIdx] || dias[0] : null;
  const diaId = diaActual?.id || null;
  const comidas = useMemo(() => (Array.isArray(diaActual?.comidas) ? diaActual.comidas : []), [diaActual]);

  const pesoKg = parseFloat(ultimoPeso || cliente?.peso || nutri?.peso || 0);
  const fallbackWaterMl = pesoKg > 0 ? Math.round((pesoKg * 35) / 50) * 50 : 2500;
  const serverRec = diaId ? nutriProgreso?.[`${diaId}-${semanaActualCiclo}`] : null;
  const metaAguaMl = diaActual
    ? resolveNutritionDayWaterGoalMl(diaActual, serverRec, fallbackWaterMl)
    : fallbackWaterMl;

  const habitStorageKey = diaId
    ? `flux_nutri_habits_${clienteId || "user"}_s${semanaActualCiclo}_dia_${diaId}`
    : null;
  const standaloneWaterKey = `flux_daily_water_${clienteId || "user"}_${stepsState.todayKey}`;

  const [standaloneWaterMap, setStandaloneWaterMap] = useState({});
  const [mountNowMs, setMountNowMs] = useState(() => Date.now());

  const habitsState = useMemo(() => {
    if (diaId) {
      if (serverRec) {
        return {
          agua: Number(serverRec.agua_ml) || 0,
          comidasDone: serverRec.comidas_done || {},
        };
      }
      try {
        const raw = habitStorageKey ? localStorage.getItem(habitStorageKey) : null;
        if (raw) {
          const parsed = JSON.parse(raw);
          return { agua: Number(parsed?.agua) || 0, comidasDone: parsed?.comidasDone || {} };
        }
      } catch {
        // ignore storage errors
      }
      return { agua: 0, comidasDone: {} };
    }

    if (standaloneWaterMap[standaloneWaterKey] !== undefined) {
      return { agua: standaloneWaterMap[standaloneWaterKey], comidasDone: {} };
    }
    try {
      const savedWater = Number(localStorage.getItem(standaloneWaterKey));
      return { agua: savedWater > 0 ? savedWater : 0, comidasDone: {} };
    } catch {
      return { agua: 0, comidasDone: {} };
    }
  }, [diaId, serverRec, habitStorageKey, standaloneWaterKey, standaloneWaterMap]);

  const persistHabits = (updater) => {
    const next = typeof updater === "function" ? updater(habitsState) : updater;
    if (diaId) {
      try {
        if (habitStorageKey) localStorage.setItem(habitStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      if (typeof onNutriProgressChange === "function") {
        const doneCount = comidas.filter((m, idx) => isMealDoneCheck(m, idx, next.comidasDone)).length;
        onNutriProgressChange({
          dia_id: diaId,
          semana: Number(semanaActualCiclo) || 1,
          agua_ml: Number(next.agua) || 0,
          meta_agua_ml: metaAguaMl,
          comidas_done: next.comidasDone || {},
          comidas_realizadas: doneCount,
          total_comidas: comidas.length,
        });
      }
    } else {
      const nextAgua = Math.max(0, Number(next.agua) || 0);
      setStandaloneWaterMap((prev) => ({ ...prev, [standaloneWaterKey]: nextAgua }));
      try {
        localStorage.setItem(standaloneWaterKey, String(nextAgua));
      } catch {
        // ignore storage errors
      }
    }
  };

  const addAgua = (deltaMl) => {
    persistHabits((prev) => ({
      ...prev,
      agua: Math.max(0, (Number(prev.agua) || 0) + deltaMl),
    }));
  };

  const toggleMealDone = (meal, idx) => {
    const isDone = isMealDoneCheck(meal, idx, habitsState.comidasDone);
    const nextVal = !isDone;
    persistHabits((prev) => {
      const nextDone = { ...(prev.comidasDone || {}) };
      nextDone[idx] = nextVal;
      nextDone[String(idx)] = nextVal;
      if (meal?.id) nextDone[meal.id] = nextVal;
      if (meal?.orden != null) nextDone[meal.orden] = nextVal;
      return { ...prev, comidasDone: nextDone };
    });
  };

  const doneMealsCount = comidas.filter((m, idx) => isMealDoneCheck(m, idx, habitsState.comidasDone)).length;
  const nextPendingMeals = useMemo(() => {
    const pending = comidas
      .map((m, idx) => ({ meal: m, idx, done: isMealDoneCheck(m, idx, habitsState.comidasDone) }))
      .filter((x) => !x.done);
    return pending.slice(0, 2);
  }, [comidas, habitsState.comidasDone]);

  const caloriasMeta = Number(nutri?.calorias || nutri?.calorias_meta) || 0;
  const sumKcal = comidas.reduce((s, m) => s + (Number(m.calorias) || 0), 0);
  const sumProt = comidas.reduce((s, m) => s + (Number(m.proteina) || 0), 0);
  const sumCarbs = comidas.reduce((s, m) => s + (Number(m.carbohidratos) || 0), 0);
  const sumGrasas = comidas.reduce((s, m) => s + (Number(m.grasas) || 0), 0);
  const totalKcal = sumKcal > 0 ? sumKcal : caloriasMeta;
  const totalProt = sumProt > 0 ? sumProt : Number(nutri?.proteina) || 0;
  const totalCarbs = sumCarbs > 0 ? sumCarbs : Number(nutri?.carbohidratos) || 0;
  const totalGrasas = sumGrasas > 0 ? sumGrasas : Number(nutri?.grasas) || 0;
  const pctAgua = metaAguaMl > 0 ? Math.min(100, Math.round((habitsState.agua / metaAguaMl) * 100)) : 0;

  // ── Selección inteligente de rutina de hoy ──
  const weekIdx = Math.max(0, (Number(semanaActualCiclo) || 1) - 1);
  const rutinasValidas = useMemo(
    () => (Array.isArray(rutinas) ? rutinas.filter((r) => Array.isArray(r.ejercicios) && r.ejercicios.length > 0) : []),
    [rutinas]
  );

  const todayRoutineSummary = useMemo(() => {
    if (!hasEntrenamientoService || rutinasValidas.length === 0) return null;
    const todayToken = ROUTINE_WEEKDAY_CODES[new Date().getDay()];
    const evaluated = rutinasValidas.map((r, idx) => ({
      rutina: r,
      idx,
      token: extractRoutineDayToken(r.nombre),
      eval: evaluateRoutineWeekStatus(r, weekIdx, progreso, finalizedSessions, {
        currentWeekIdx: weekIdx,
        isCycleFuture: false,
      }),
    }));

    const exactUnsealed = evaluated.find((e) => e.token === todayToken && e.eval.status !== "sealed" && e.eval.status !== "complete");
    const partialOne = evaluated.find((e) => e.eval.status === "partial");
    const pendingOne = evaluated.find((e) => e.eval.status === "pending");
    const exactAny = evaluated.find((e) => e.token === todayToken);
    const chosen = exactUnsealed || partialOne || pendingOne || exactAny || evaluated[0];
    if (!chosen) return null;

    const pct =
      chosen.eval.expectedSets > 0
        ? Math.min(100, Math.round((chosen.eval.completedSets / chosen.eval.expectedSets) * 100))
        : 0;
    return { ...chosen, pct };
  }, [hasEntrenamientoService, rutinasValidas, weekIdx, progreso, finalizedSessions]);

  // ── Próxima Cita (para pacientes con especialista) & Última Métrica ──
  const showCitasCard = !isActuallyCivil && cliente?.objetivo !== "Mi entrenamiento personal";
  const citasPath = clienteId
    ? `citas?cliente_id=eq.${clienteId}&order=fecha_hora.desc&select=id,fecha_hora,modalidad,estado,motivo_rechazo,duracion_minutos`
    : null;
  const [citasList, setCitasList] = useState(() => {
    const p = citasPath ? dbPeek(citasPath) : null;
    return Array.isArray(p) ? p : [];
  });

  const metricasPath = clienteId
    ? `metricas_progreso?cliente_id=eq.${clienteId}&order=fecha.desc,created_at.desc&limit=20`
    : null;
  const [latestMetric, setLatestMetric] = useState(() => {
    const p = metricasPath ? dbPeek(metricasPath) : null;
    return Array.isArray(p) && p.length > 0 ? enrichMetrica(p[0]) : null;
  });

  useEffect(() => {
    let active = true;
    if (!clienteId) return undefined;

    const loadExtras = () => {
      if (active) setMountNowMs(Date.now());
      if (showCitasCard && citasPath) {
        dbGet(citasPath)
          .then((rows) => {
            if (active && Array.isArray(rows)) setCitasList(rows);
          })
          .catch(() => {});
      }
      if (metricasPath) {
        dbGet(metricasPath)
          .then((rows) => {
            if (active && Array.isArray(rows) && rows.length > 0) {
              setLatestMetric(enrichMetrica(rows[0]));
            }
          })
          .catch(() => {});
      }
    };

    loadExtras();
    const onSync = (ev) => {
      const t = ev?.detail?.table;
      if (t && t !== "*" && t !== "citas" && t !== "metricas_progreso") return;
      loadExtras();
    };
    window.addEventListener("flux:cache-updated", onSync);
    window.addEventListener("flux:synced", onSync);
    window.addEventListener("flux:metricas-updated", loadExtras);
    return () => {
      active = false;
      window.removeEventListener("flux:cache-updated", onSync);
      window.removeEventListener("flux:synced", onSync);
      window.removeEventListener("flux:metricas-updated", loadExtras);
    };
  }, [clienteId, showCitasCard, citasPath, metricasPath]);

  const nextCita = useMemo(() => {
    if (!showCitasCard || !Array.isArray(citasList)) return null;
    const upcoming = citasList
      .filter(
        (c) =>
          c?.fecha_hora &&
          (c.estado === "confirmada" || c.estado === "pendiente") &&
          new Date(c.fecha_hora).getTime() >= mountNowMs - 15 * 60000
      )
      .sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));
    return upcoming[0] || null;
  }, [showCitasCard, citasList, mountNowMs]);

  const cicloNombreLimpio = cicloActivo?.nombre ? String(cicloActivo.nombre).split("|")[0].trim() : null;
  const stepsPct = stepsState.goal > 0 ? Math.min(100, Math.round((stepsState.todaySteps / stepsState.goal) * 100)) : 0;

  return (
    <div className="flex-1 flex flex-col bg-[#F7F9FC] min-h-full">
      {/* ── Cabecera Hub Inicio: Avatar -> Ajustes arriba a la izquierda + Saludo ── */}
      <div className="px-4 sm:px-6 md:px-8 py-3.5 md:pt-7 md:pb-5 bg-white flux-hairline-b shrink-0">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onOpenAjustes}
              className="relative shrink-0 group cursor-pointer rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
              title="Abrir Ajustes y Cambiar Perfil"
            >
              {cliente?.avatar_url ? (
                <CachedImage
                  src={cliente.avatar_url}
                  alt={firstName}
                  className="w-11 h-11 md:w-12 md:h-12 rounded-full object-cover border-2 border-[var(--brand-primary)]/25 bg-[#F0F4FA]"
                  fallback={
                    <div className="w-11 h-11 md:w-12 md:h-12 rounded-full bg-[var(--brand-primary-light)] text-[var(--brand-primary)] font-bold flex items-center justify-center border border-[var(--brand-primary)]/25">
                      {firstName.slice(0, 1).toUpperCase()}
                    </div>
                  }
                />
              ) : (
                <div className="w-11 h-11 md:w-12 md:h-12 rounded-full bg-[var(--brand-primary-light)] text-[var(--brand-primary)] font-bold flex items-center justify-center border border-[var(--brand-primary)]/25">
                  {firstName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-white border border-[rgba(15,23,42,0.1)] shadow-xs flex items-center justify-center text-[#0B1929]">
                <Settings size={10} />
              </span>
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                  Hola, {firstName}
                </h1>
              </div>
              <button
                type="button"
                onClick={onOpenAjustes}
                className="flex items-center gap-1.5 text-xs text-[#6B7A8D] hover:text-[var(--brand-primary)] transition-colors cursor-pointer truncate"
              >
                <span>{todayFormatted}</span>
                {cicloNombreLimpio && (
                  <>
                    <span className="hidden sm:inline">·</span>
                    <span className="hidden sm:inline truncate max-w-[260px] text-[#475569] font-medium">
                      {cicloNombreLimpio} <span className="flux-num">S{semanaActualCiclo}</span>
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasMultipleRoles && typeof onChangeRole === "function" && (
              <button
                type="button"
                onClick={() => setShowRoleModal(true)}
                className="h-[38px] md:h-[40px] px-3 rounded-xl text-xs font-bold bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Cambiar de perfil o clínica"
              >
                <ArrowLeftRight size={13} className="text-[var(--brand-primary)]" />
                <span>Perfil</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Cuerpo Dual Minimal-Editorial: 1 Tarjeta Focal (Von Restorff) + Superficies Calmas ── */}
      <div className="px-3 sm:px-5 md:px-8 py-4 md:py-6 pb-28 md:pb-10 max-w-5xl w-full mx-auto">
        <div className="flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 space-y-4 lg:space-y-0">
          {/* Columna izquierda Desktop (7 cols): Tarjeta Focal Nutrición/Hidratación + Entrenamiento */}
          <div className="lg:col-span-7 flex flex-col space-y-4">
            {/* Tarjeta Focal Única (Editorial Health M1/D2 — Efecto Von Restorff) */}
            <div className="flux-focal-card rounded-2xl p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                    <UtensilsCrossed size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono uppercase tracking-widest text-white/55">
                      {diaActual ? `${DAY_FULL[safeDayIdx] || "Hoy"} · En foco` : "Hábitos de hoy"}
                    </p>
                    <h2 className="text-base sm:text-lg font-bold text-white truncate" style={{ fontFamily: "DM Sans" }}>
                      {diaActual ? "Alimentación e Hidratación" : "Nutrición e Hidratación"}
                    </h2>
                  </div>
                </div>

                {hasNutriService && diaActual && !isFinished && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("nutricion")}
                    className="text-xs font-semibold text-white/85 hover:text-white bg-white/10 hover:bg-white/15 px-3 py-1.5 rounded-xl inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                  >
                    <span>Menú</span>
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>

              {hasNutriService && diaActual && !isFinished ? (
                <>
                  {/* Tira tabular de kcal y macros (sin cajas con bordes) */}
                  {totalKcal > 0 && (
                    <div className="grid grid-cols-4 divide-x divide-white/10 bg-white/[0.06] rounded-xl py-2.5 text-center">
                      <div>
                        <p className="text-[10px] font-mono uppercase text-white/55">Kcal</p>
                        <p className="text-sm font-bold flux-num text-white">{fmtInt(totalKcal)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-mono uppercase text-white/55">Prot</p>
                        <p className="text-sm font-bold flux-num text-white">{Math.round(totalProt)}g</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-mono uppercase text-white/55">Carbs</p>
                        <p className="text-sm font-bold flux-num text-white">{Math.round(totalCarbs)}g</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-mono uppercase text-white/55">Grasa</p>
                        <p className="text-sm font-bold flux-num text-white">{Math.round(totalGrasas)}g</p>
                      </div>
                    </div>
                  )}

                  {/* Próximas comidas pendientes con check directo (Zeigarnik + Parkinson) */}
                  {comidas.length > 0 && (
                    nextPendingMeals.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-[11px] text-white/60">
                          {doneMealsCount} de {comidas.length} comidas cumplidas hoy
                        </p>
                        {nextPendingMeals.map(({ meal, idx }) => (
                          <div
                            key={meal.id || idx}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.11] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => onNavigateTab?.("nutricion")}
                              className="min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <p className="text-xs sm:text-sm font-bold text-white truncate">
                                {meal.nombre || `Comida ${idx + 1}`}
                              </p>
                              <p className="text-[11px] text-white/65 flux-num truncate">
                                {meal.calorias ? `${Math.round(meal.calorias)} kcal` : "Toca para ver opciones"}
                                {meal.hora ? ` · ${meal.hora}` : ""}
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleMealDone(meal, idx)}
                              className="w-10 h-10 rounded-xl bg-white/15 hover:bg-emerald-500 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                              title="Marcar comida como cumplida"
                              aria-label="Marcar comida como cumplida"
                            >
                              <Check size={17} strokeWidth={2.5} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/20 text-xs font-semibold text-emerald-200">
                        <span className="flex items-center gap-1.5">
                          <Check size={15} /> Todas las comidas de hoy completadas
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigateTab?.("nutricion")}
                          className="underline cursor-pointer text-white"
                        >
                          Revisar
                        </button>
                      </div>
                    )
                  )}
                </>
              ) : (
                <div className="px-3.5 py-3 rounded-xl bg-white/[0.06] text-xs text-white/75 space-y-2">
                  <p>
                    {isFinished
                      ? "Completaste todas las semanas de tu ciclo actual."
                      : !cicloActivo && isCivil
                      ? "Aún no tienes un plan activo. Crea tu primer plan para diseñar tu alimentación y metas."
                      : !hasNutriService
                      ? isCivil
                        ? "El módulo de nutrición está desactivado en tu plan actual."
                        : "La pauta de nutrición está desactivada en tu plan actual."
                      : isSelfManaged
                      ? "Aún no tienes un plan alimenticio diseñado para hoy. Puedes seguir registrando tu agua aquí debajo."
                      : "Tu especialista está preparando o actualizando tu plan alimenticio. Mientras tanto puedes registrar tu agua diaria."}
                  </p>
                  {isCivil && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isFinished || !cicloActivo) {
                          openMiPlanWith("nutri", {
                            mode: "create",
                            enableService: "nutricion",
                            subtab: "nutri",
                          });
                        } else if (!hasNutriService) {
                          openMiPlanWith("nutri", {
                            mode: "edit",
                            enableService: "nutricion",
                            subtab: "nutri",
                          });
                        } else {
                          openMiPlanWith("nutri");
                        }
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-white hover:underline cursor-pointer"
                    >
                      <span>
                        {isFinished
                          ? "Diseñar nuevo ciclo"
                          : !cicloActivo
                          ? "Crear mi primer plan"
                          : !hasNutriService
                          ? "Activar nutrición en Mi Plan"
                          : "Diseñar mi dieta"}
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  )}
                </div>
              )}

              {/* Control de Hidratación SIEMPRE accesible */}
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white/85 flex items-center gap-1.5">
                    <Droplets size={15} className="text-sky-400" />
                    Hidratación
                  </span>
                  <span className="text-xs flux-num font-bold text-white">
                    {fmtInt(habitsState.agua)} / {fmtInt(metaAguaMl)} ml · {pctAgua}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pctAgua}%`,
                      background: pctAgua >= 100 ? "#10B981" : "var(--brand-primary)",
                    }}
                  />
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  {habitsState.agua > 0 && (
                    <button
                      type="button"
                      onClick={() => addAgua(-250)}
                      className="h-[40px] w-[40px] rounded-xl bg-white/10 hover:bg-white/15 text-white/80 hover:text-white inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                      title="Restar 250 ml"
                      aria-label="Restar 250 ml"
                    >
                      <Minus size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => addAgua(250)}
                    className="flex-1 h-[40px] px-3 rounded-xl bg-white/12 hover:bg-white/18 text-xs font-bold text-white inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                  >
                    <Plus size={13} /> 250 ml
                  </button>
                  <button
                    type="button"
                    onClick={() => addAgua(500)}
                    className="flex-1 h-[40px] px-3 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 inline-flex items-center justify-center gap-1 transition-opacity cursor-pointer"
                  >
                    <Plus size={13} /> 500 ml
                  </button>
                </div>
              </div>
            </div>

            {/* Tarjeta de Entrenamiento de Hoy (Superficie Minimal-Editorial) */}
            <div className="flux-card rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#F3F6FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                    <Dumbbell size={18} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                      {todayRoutineSummary
                        ? formatRoutineTitle(todayRoutineSummary.rutina.nombre, todayRoutineSummary.idx)
                        : "Entrenamiento de Hoy"}
                    </h2>
                    <p className="text-xs text-[#6B7A8D] truncate">
                      {todayRoutineSummary && !isFinished
                        ? `${todayRoutineSummary.eval.completedSets}/${todayRoutineSummary.eval.expectedSets} series · Semana ${semanaActualCiclo}`
                        : isFinished && rutinas.length > 0
                        ? "Ciclo finalizado"
                        : hasEntrenamientoService
                        ? "Sin ejercicios asignados aún"
                        : "Módulo de entrenamiento inactivo"}
                    </p>
                  </div>
                </div>

                {todayRoutineSummary && !isFinished && (
                  <span
                    className={`text-xs font-bold flux-num shrink-0 ${
                      todayRoutineSummary.eval.status === "sealed" || todayRoutineSummary.eval.status === "complete"
                        ? "text-emerald-600"
                        : todayRoutineSummary.eval.status === "partial"
                        ? "text-amber-600"
                        : "text-[#6B7A8D]"
                    }`}
                  >
                    {todayRoutineSummary.eval.status === "sealed"
                      ? "Sellado"
                      : todayRoutineSummary.eval.status === "complete"
                      ? "100%"
                      : todayRoutineSummary.eval.status === "partial"
                      ? `${todayRoutineSummary.pct}%`
                      : todayRoutineSummary.eval.status === "missed"
                      ? "Sin registro"
                      : "Pendiente"}
                  </span>
                )}
              </div>

              {todayRoutineSummary && !isFinished ? (
                <>
                  <div className="w-full h-1.5 bg-[#EEF2F7] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${todayRoutineSummary.pct}%`,
                        background: todayRoutineSummary.pct >= 100 ? "#10B981" : "var(--brand-primary)",
                      }}
                    />
                  </div>
                  <div className="divide-y divide-[rgba(15,23,42,0.06)]">
                    {(todayRoutineSummary.rutina.ejercicios || []).slice(0, 3).map((ej, idx) => (
                      <div
                        key={ej.id || idx}
                        className="flex items-center justify-between text-xs py-2"
                      >
                        <span className="font-medium text-[#0B1929] truncate pr-2">{ej.nombre}</span>
                        <span className="flux-num text-[#6B7A8D] shrink-0">
                          {ej.num_series || 4}×{ej.reps || 10}
                        </span>
                      </div>
                    ))}
                    {(todayRoutineSummary.rutina.ejercicios || []).length > 3 && (
                      <p className="text-[11px] text-[#6B7A8D] pt-2">
                        +{todayRoutineSummary.rutina.ejercicios.length - 3} ejercicios más en la rutina
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("deporte")}
                    className="w-full h-[42px] px-4 rounded-xl bg-[#F3F6FA] hover:bg-[var(--brand-primary)] hover:text-white text-[#0B1929] text-xs sm:text-sm font-bold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {todayRoutineSummary.eval.status === "partial"
                        ? "Continuar entrenamiento"
                        : todayRoutineSummary.eval.status === "sealed" || todayRoutineSummary.eval.status === "complete"
                        ? "Revisar entrenamiento"
                        : "Iniciar entrenamiento"}
                    </span>
                    <ArrowRight size={15} />
                  </button>
                </>
              ) : (
                <div className="px-3.5 py-3 rounded-xl bg-[#F7F9FC] text-xs text-[#6B7A8D] space-y-2">
                  <p>
                    {isFinished
                      ? "Ciclo de entrenamiento concluido."
                      : !cicloActivo && isCivil
                      ? "Aún no tienes un plan activo. Crea tu primer plan para configurar tus rutinas."
                      : !hasEntrenamientoService
                      ? "El módulo de entrenamiento está desactivado en tu plan actual."
                      : isCivil
                      ? "Configura tus rutinas para registrar series y cargas."
                      : "Consulta tu pestaña de Entrenamiento cuando tu rutina esté lista."}
                  </p>
                  {isCivil && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isFinished || !cicloActivo) {
                          openMiPlanWith("deporte", {
                            mode: "create",
                            enableService: "entrenamiento",
                            subtab: "deporte",
                          });
                        } else if (!hasEntrenamientoService) {
                          openMiPlanWith("deporte", {
                            mode: "edit",
                            enableService: "entrenamiento",
                            subtab: "deporte",
                          });
                        } else {
                          openMiPlanWith("deporte");
                        }
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-primary)] hover:underline cursor-pointer"
                    >
                      <span>
                        {isFinished
                          ? "Diseñar nuevo ciclo"
                          : !cicloActivo
                          ? "Crear mi primer plan"
                          : !hasEntrenamientoService
                          ? "Activar rutina en Mi Plan"
                          : "Diseñar mi rutina"}
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Columna derecha Desktop (5 cols): Pasos NEAT + Cita / Mi Plan + Progreso */}
          <div className="lg:col-span-5 flex flex-col space-y-4">
            {/* Tarjeta Pasos / Actividad NEAT */}
            <div className="flux-card rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#F3F6FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                    <Footprints size={18} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                      Pasos y Actividad
                    </h2>
                    <p className="text-xs text-[#6B7A8D]">Meta diaria: <span className="flux-num">{fmtInt(stepsState.goal)}</span></p>
                  </div>
                </div>
                {(stepsState.showTracking || stepsState.hasAnyData) && (
                  <span className="inline-flex items-center gap-1 text-[#C2410C] text-xs font-bold flux-num shrink-0">
                    <Flame size={13} className="text-orange-500" /> {stepsState.streak}d
                  </span>
                )}
              </div>

              {stepsState.native && stepsState.supported && !stepsState.permission ? (
                <div className="p-3 rounded-xl bg-[#F7F9FC] space-y-2.5">
                  <p className="text-xs text-[#6B7A8D]">
                    {stepsState.permissionBlocked
                      ? "Habilita el permiso de actividad física en Ajustes para medir tus pasos diarios."
                      : "Activa el contador de pasos para medir tu NEAT automático en segundo plano."}
                  </p>
                  <button
                    type="button"
                    onClick={stepsState.handleRequestPermission}
                    disabled={stepsState.requesting}
                    className="w-full h-[40px] px-3 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 disabled:opacity-60 cursor-pointer"
                  >
                    {stepsState.permissionBlocked
                      ? "Abrir Ajustes"
                      : stepsState.requesting
                      ? "Esperando respuesta..."
                      : "Activar contador de pasos"}
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl sm:text-3xl font-bold text-[#0B1929] flux-num">
                        {fmtInt(stepsState.todaySteps)}
                      </span>
                      <span className="text-xs text-[#6B7A8D]">pasos hoy</span>
                    </div>
                    <span className={`text-xs flux-num font-bold ${stepsPct >= 100 ? "text-emerald-600" : "text-[var(--brand-primary)]"}`}>
                      {stepsPct}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#EEF2F7] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${stepsPct}%`,
                        background: stepsPct >= 100 ? "#10B981" : "var(--brand-primary)",
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#6B7A8D] flux-num pt-0.5">
                    <span>{stepsState.metrics.km} km</span>
                    <span>{fmtInt(stepsState.metrics.kcal)} kcal</span>
                    <span>{stepsState.metrics.minutes} min</span>
                  </div>
                  {!stepsState.native && stepsState.platform !== "android" && (
                    <p className="text-[11px] text-[#6B7A8D] flex items-center gap-1.5">
                      <Smartphone size={12} className="shrink-0" />
                      <span>Sincronizados desde la app móvil FLUX.</span>
                    </p>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => onNavigateTab?.("actividad")}
                className="w-full pt-2.5 flux-hairline-t text-xs font-semibold text-[#6B7A8D] hover:text-[var(--brand-primary)] inline-flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Ver historial semanal y constancia</span>
                <ChevronRight size={14} />
              </button>
            </div>

            {/* Tarjeta Próxima Cita (para pacientes con nutriólogo) o Mi Plan (civil) */}
            {showCitasCard ? (
              <button
                type="button"
                onClick={() => onNavigateTab?.("citas")}
                className="w-full text-left flux-card rounded-2xl p-4 sm:p-5 hover:border-[var(--brand-primary)]/30 transition-colors space-y-2.5 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#F3F6FA] text-[#0B1929] flex items-center justify-center shrink-0">
                      <CalendarDays size={18} />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                        Próxima Cita
                      </h2>
                      <p className="text-xs text-[#6B7A8D]">Seguimiento con tu especialista</p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-[#94A3B8] shrink-0" />
                </div>
                {nextCita ? (
                  <div className="px-3.5 py-2.5 rounded-xl bg-[#F7F9FC] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0B1929] truncate">
                        {new Date(nextCita.fecha_hora).toLocaleDateString("es-MX", {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}{" "}
                        ·{" "}
                        {new Date(nextCita.fecha_hora).toLocaleTimeString("es-MX", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                      <p className="text-[11px] text-[#6B7A8D] capitalize">
                        {nextCita.modalidad || "Consulta"}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-bold shrink-0 ${
                        nextCita.estado === "confirmada" ? "text-emerald-600" : "text-amber-600"
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${nextCita.estado === "confirmada" ? "bg-emerald-500" : "bg-amber-500"}`} />
                      {nextCita.estado === "confirmada" ? "Confirmada" : "Pendiente"}
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-[#6B7A8D]">Sin citas programadas · Toca para agendar</p>
                )}
              </button>
            ) : isCivil ? (
              <button
                type="button"
                onClick={() => onNavigateTab?.("mi_plan")}
                className="hidden md:flex w-full text-left flux-card rounded-2xl p-5 hover:border-[var(--brand-primary)]/30 transition-colors items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#F3F6FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                    <ClipboardList size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                      Editor de Mi Plan
                    </p>
                    <p className="text-xs text-[#6B7A8D] truncate">
                      Dieta SMAE, rutinas y evaluaciones
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-[#94A3B8] shrink-0" />
              </button>
            ) : null}

            {/* Tarjeta Última Evaluación / Progreso Corporal */}
            <button
              type="button"
              onClick={() => onNavigateTab?.("progreso")}
              className="w-full text-left flux-card rounded-2xl p-4 sm:p-5 hover:border-[var(--brand-primary)]/30 transition-colors space-y-3 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#F3F6FA] text-[#0B1929] flex items-center justify-center shrink-0">
                    <Scale size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                      Resultados y Evolución
                    </h2>
                    <p className="text-xs text-[#6B7A8D]">
                      {latestMetric?.fecha
                        ? `Último registro: ${new Date(String(latestMetric.fecha).slice(0, 10) + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" })}`
                        : "Métricas, fuerza muscular y fotos"}
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-[#94A3B8] shrink-0" />
              </div>

              {(latestMetric?.peso || ultimoPeso || latestMetric?.grasa_pct) && (
                <div className="grid grid-cols-3 divide-x divide-[rgba(15,23,42,0.08)] bg-[#F7F9FC] rounded-xl py-2.5 text-center">
                  <div className="px-2">
                    <p className="text-[10px] font-mono uppercase text-[#6B7A8D]">Peso</p>
                    <p className="text-sm font-bold flux-num text-[#0B1929]">
                      {latestMetric?.peso || ultimoPeso ? `${latestMetric?.peso || ultimoPeso} kg` : "—"}
                    </p>
                  </div>
                  <div className="px-2">
                    <p className="text-[10px] font-mono uppercase text-[#6B7A8D]">Grasa</p>
                    <p className="text-sm font-bold flux-num text-[#0B1929]">
                      {latestMetric?.grasa_pct ? `${latestMetric.grasa_pct}%` : "—"}
                    </p>
                  </div>
                  <div className="px-2">
                    <p className="text-[10px] font-mono uppercase text-[#6B7A8D]">Músculo</p>
                    <p className="text-sm font-bold flux-num text-[#0B1929]">
                      {latestMetric?.masa_libre_grasa
                        ? `${latestMetric.masa_libre_grasa}kg`
                        : latestMetric?.musculo_pct
                        ? `${latestMetric.musculo_pct}%`
                        : "—"}
                    </p>
                  </div>
                </div>
              )}
            </button>
          </div>
        </div>
      </div>

      {showRoleModal && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[130] bg-[#0B1929]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowRoleModal(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[rgba(15,23,42,0.08)] overflow-hidden max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 flux-hairline-b flex items-center justify-between modal-safe-header">
              <span className="text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                Cambiar Perfil
              </span>
              <button
                type="button"
                onClick={() => setShowRoleModal(false)}
                className="w-8 h-8 rounded-lg bg-[#F3F6FA] text-[#6B7A8D] hover:text-[#0B1929] flex items-center justify-center cursor-pointer"
                aria-label="Cerrar"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1 min-h-0">
              <RoleSwitcher
                embedded={true}
                currentRole={isCivil ? "civil" : session?.role}
                currentData={cliente}
                multiRoles={multiRoles}
                onChangeRole={(r, all) => {
                  setShowRoleModal(false);
                  onChangeRole?.(r, all);
                }}
              />
            </div>
            <div className="px-5 py-3 flux-hairline-t bg-[#F7F9FC] modal-safe-footer flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowRoleModal(false);
                  onOpenAjustes?.();
                }}
                className="text-xs font-bold text-[var(--brand-primary)] hover:underline cursor-pointer"
              >
                Ir a Ajustes completos →
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

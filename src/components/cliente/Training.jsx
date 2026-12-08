import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Play, Pause, RotateCcw, Save, ChevronDown, ChevronRight, TrendingUp, TrendingDown, Minus, Plus, Dumbbell, Check, CheckCheck, X, Square, Trophy, Sparkles, Flame, Lock, Unlock, CheckCircle2, Timer, Link2, StickyNote } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { useBackButton } from "../../lib/backButtonHandler";
import { CachedImage } from "../../lib/mediaCache";
import { timerStore } from "../../lib/timerStore";
import { GRUPO_LABELS, normalizeMuscleGroup } from "../../lib/constants";
import { ConfirmModal } from "../ui/ConfirmModal";
import { dbPeek } from "../../lib/supabase";
import { getSeriesSuggestion, lookupExerciseHistory, getSeriesVisualLabels, getEffectiveSeriesIndices, isWarmupSeries, groupExercisesIntoBlocks, formatRestLabel, parseRawWeightToKg, evaluateRoutineWeekStatus } from "../../utils/routineHelpers";

function TimerCard({ brandColor, embedded = false }) {
  const [tState, setTState] = useState(() => timerStore.getState());
  const [editingField, setEditingField] = useState(null); // "min" | "sec" | null
  const [editText, setEditText] = useState("");
  const [drumShift, setDrumShift] = useState({ min: 0, sec: 0 });

  const touchStateRef = useRef({
    startY: 0,
    lastY: 0,
    accumY: 0,
    lastTime: 0,
    moved: false,
    velocity: 0,
    inertiaFrame: null,
  });
  const longPressTimerRef = useRef(null);
  const longPressTriggeredRef = useRef(false);
  const inputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (touchStateRef.current.inertiaFrame) {
        cancelAnimationFrame(touchStateRef.current.inertiaFrame);
      }
    };
  }, []);

  useEffect(() => {
    if (brandColor) timerStore.setBrandColor(brandColor);
  }, [brandColor]);

  useEffect(() => {
    return timerStore.subscribe(setTState);
  }, []);

  useEffect(() => {
    if (editingField && inputRef.current) {
      inputRef.current.focus();
    }
  }, [editingField]);

  const { seconds, status, presetSeconds, isProgrammingPreset } = tState;

  const triggerDrumPulse = (type, isUp) => {
    setDrumShift((prev) => ({ ...prev, [type]: isUp ? -7 : 7 }));
    setTimeout(() => {
      setDrumShift((prev) => ({ ...prev, [type]: 0 }));
    }, 90);
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      try {
        navigator.vibrate(6);
      } catch (e) {}
    }
  };

  const changeTime = (type, isUp, steps = 1) => {
    if (status !== "IDLE") return;
    const cur = timerStore.getState().seconds;
    let mins = Math.floor(cur / 60);
    let secs = cur % 60;
    const delta = (isUp ? 1 : -1) * steps;

    if (type === "min") {
      mins = Math.max(0, Math.min(99, mins + delta));
    } else {
      let total = mins * 60 + secs + delta;
      total = Math.max(0, Math.min(5999, total));
      mins = Math.floor(total / 60);
      secs = total % 60;
    }
    const newVal = mins * 60 + secs;
    if (newVal !== cur) {
      timerStore.setSeconds(newVal, true);
      triggerDrumPulse(type, isUp);
    }
  };

  const handleWheel = (e, type) => {
    if (status !== "IDLE") return;
    e.preventDefault();
    changeTime(type, e.deltaY < 0, 1);
  };

  const stopInertia = () => {
    if (touchStateRef.current.inertiaFrame) {
      cancelAnimationFrame(touchStateRef.current.inertiaFrame);
      touchStateRef.current.inertiaFrame = null;
    }
  };

  const handleTouchStart = (e) => {
    if (status !== "IDLE") return;
    stopInertia();
    const y = e.touches[0].clientY;
    touchStateRef.current = {
      startY: y,
      lastY: y,
      accumY: 0,
      lastTime: performance.now(),
      moved: false,
      velocity: 0,
      inertiaFrame: null,
    };
  };

  const handleTouchMove = (e, type) => {
    if (status !== "IDLE") return;
    const currentY = e.touches[0].clientY;
    const now = performance.now();
    const dy = touchStateRef.current.lastY - currentY; // > 0 means swipe up (increase)
    const dt = Math.max(1, now - touchStateRef.current.lastTime);

    if (Math.abs(currentY - touchStateRef.current.startY) > 6) {
      touchStateRef.current.moved = true;
    }

    touchStateRef.current.velocity = 0.7 * (dy / dt) + 0.3 * touchStateRef.current.velocity;
    touchStateRef.current.accumY += dy;
    touchStateRef.current.lastY = currentY;
    touchStateRef.current.lastTime = now;

    const STEP_PX = 13;
    if (Math.abs(touchStateRef.current.accumY) >= STEP_PX) {
      const steps = Math.trunc(Math.abs(touchStateRef.current.accumY) / STEP_PX);
      const isUp = touchStateRef.current.accumY > 0;
      touchStateRef.current.accumY -= (isUp ? 1 : -1) * steps * STEP_PX;
      const speedMult = Math.abs(touchStateRef.current.velocity) > 1.3 ? 2 : 1;
      changeTime(type, isUp, steps * speedMult);
    }
  };

  const handleTouchEnd = (type) => {
    if (status !== "IDLE") return;
    if (!touchStateRef.current.moved) {
      // Tap without dragging -> open inline direct numeric input
      setEditText("");
      setEditingField(type);
      return;
    }

    // Smooth Samsung-style drum inertia on fast flick
    let v = touchStateRef.current.velocity;
    if (Math.abs(v) > 0.45) {
      let carry = 0;
      const stepInertia = () => {
        v *= 0.88;
        carry += v * 16;
        if (Math.abs(carry) >= 13) {
          const isUp = carry > 0;
          carry -= (isUp ? 1 : -1) * 13;
          changeTime(type, isUp, 1);
        }
        if (Math.abs(v) > 0.08) {
          touchStateRef.current.inertiaFrame = requestAnimationFrame(stepInertia);
        }
      };
      touchStateRef.current.inertiaFrame = requestAnimationFrame(stepInertia);
    }
  };

  const handleUnitClickDesktop = (type) => {
    if (status !== "IDLE") return;
    if (touchStateRef.current.moved) return;
    setEditText("");
    setEditingField(type);
  };

  const commitEditedValue = () => {
    if (!editingField) return;
    const parsed = parseInt(editText.replace(/\D/g, ""), 10);
    const cur = timerStore.getState().seconds;
    let mins = Math.floor(cur / 60);
    let secs = cur % 60;

    if (!isNaN(parsed)) {
      if (editingField === "min") {
        mins = Math.max(0, Math.min(99, parsed));
      } else {
        if (parsed > 59) {
          mins = Math.min(99, mins + Math.floor(parsed / 60));
          secs = parsed % 60;
        } else {
          secs = Math.max(0, parsed);
        }
      }
      timerStore.setSeconds(mins * 60 + secs, true);
    }
    setEditingField(null);
  };

  // Quick-access "+" / MIN:SEG button handlers (tap + long-press)
  const startPresetPress = () => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate(25);
        } catch (e) {}
      }
      timerStore.enterPresetProgramming();
    }, 450);
  };

  const endPresetPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePresetClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (editingField) commitEditedValue();

    if (isProgrammingPreset) {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate([12, 40, 12]);
        } catch (e) {}
      }
      timerStore.savePresetFromCurrent();
      return;
    }

    if (presetSeconds === null) {
      timerStore.enterPresetProgramming();
    } else {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate(10);
        } catch (e) {}
      }
      timerStore.applyPreset();
    }
  };

  const pad = (n) => String(n).padStart(2, "0");

  let btnIcon = <Play size={16} className="ml-0.5" />;
  let btnClass = "text-white";
  let btnBg = brandColor || "var(--brand-primary)";

  if (status === "RUNNING") {
    btnIcon = <Square size={14} className="fill-current" />;
  } else if (status === "ALARMING") {
    btnIcon = <Square size={14} className="fill-current" />;
    btnClass = "text-white animate-pulse";
    btnBg = "#ef4444";
  }

  const presetLabel =
    presetSeconds !== null
      ? `${pad(Math.floor(presetSeconds / 60))}:${pad(presetSeconds % 60)}`
      : null;

  return (
    <div
      className={`${
        embedded
          ? `pt-3.5 flex items-center gap-4 transition-all duration-200 ${isProgrammingPreset ? "rounded-xl bg-amber-50/40 px-2 py-2" : ""}`
          : `flux-card rounded-2xl p-4 flex items-center gap-4 mb-3 transition-all duration-200 ${
              isProgrammingPreset ? "bg-amber-50/40 border-amber-400 ring-2 ring-amber-400/20" : ""
            }`
      }`}
    >
      <div>
        <p
          className={`text-[10px] font-mono tracking-widest uppercase transition-colors ${
            status === "ALARMING"
              ? "text-red-500 font-bold"
              : isProgrammingPreset
              ? "text-amber-600 font-bold"
              : "text-[#6B7A8D]"
          }`}
        >
          {status === "ALARMING"
            ? "¡TIEMPO!"
            : isProgrammingPreset
            ? "Guardar Acceso Rápido"
            : "Descanso"}
        </p>

        <div
          className={`flex items-center text-3xl font-mono font-bold mt-1 select-none touch-none ${
            status === "ALARMING"
              ? "text-red-500"
              : isProgrammingPreset
              ? "text-amber-600"
              : "text-[#0B1929]"
          }`}
        >
          {/* MINUTOS */}
          {editingField === "min" ? (
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              value={editText}
              placeholder={pad(Math.floor(seconds / 60))}
              onContextMenu={(e) => e.preventDefault()}
              onChange={(e) => setEditText(e.target.value.replace(/\D/g, "").slice(0, 2))}
              onBlur={commitEditedValue}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEditedValue();
                if (e.key === "Escape") setEditingField(null);
              }}
              className="w-[46px] text-center bg-[#F0F4FA] text-[var(--brand-primary)] placeholder:text-[var(--brand-primary)]/40 rounded px-1 outline-none ring-2 ring-[var(--brand-primary)] text-3xl font-mono font-bold select-none"
            />
          ) : (
            <div
              style={{
                transform: `translateY(${drumShift.min}px)`,
                transition: "transform 90ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
              className={`cursor-ns-resize px-1 rounded transition-colors ${
                status === "IDLE" ? "hover:bg-gray-100 active:bg-gray-100" : "pointer-events-none"
              }`}
              onWheel={(e) => handleWheel(e, "min")}
              onTouchStart={handleTouchStart}
              onTouchMove={(e) => handleTouchMove(e, "min")}
              onTouchEnd={() => handleTouchEnd("min")}
              onClick={() => handleUnitClickDesktop("min")}
              title="Desliza para girar o toca para escribir minutos"
            >
              {pad(Math.floor(seconds / 60))}
            </div>
          )}

          <span className="pb-1 opacity-50">:</span>

          {/* SEGUNDOS */}
          {editingField === "sec" ? (
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              value={editText}
              placeholder={pad(seconds % 60)}
              onContextMenu={(e) => e.preventDefault()}
              onChange={(e) => setEditText(e.target.value.replace(/\D/g, "").slice(0, 2))}
              onBlur={commitEditedValue}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEditedValue();
                if (e.key === "Escape") setEditingField(null);
              }}
              className="w-[46px] text-center bg-[#F0F4FA] text-[var(--brand-primary)] placeholder:text-[var(--brand-primary)]/40 rounded px-1 outline-none ring-2 ring-[var(--brand-primary)] text-3xl font-mono font-bold select-none"
            />
          ) : (
            <div
              style={{
                transform: `translateY(${drumShift.sec}px)`,
                transition: "transform 90ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
              className={`cursor-ns-resize px-1 rounded transition-colors ${
                status === "IDLE" ? "hover:bg-gray-100 active:bg-gray-100" : "pointer-events-none"
              }`}
              onWheel={(e) => handleWheel(e, "sec")}
              onTouchStart={handleTouchStart}
              onTouchMove={(e) => handleTouchMove(e, "sec")}
              onTouchEnd={() => handleTouchEnd("sec")}
              onClick={() => handleUnitClickDesktop("sec")}
              title="Desliza para girar o toca para escribir segundos"
            >
              {pad(seconds % 60)}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 ml-auto">
        {/* Botón gemelo de Acceso Rápido ("+" inicial -> "MIN:SEG" guardado; mantener presionado para editar) */}
        <button
          type="button"
          onTouchStart={startPresetPress}
          onTouchEnd={endPresetPress}
          onTouchCancel={endPresetPress}
          onMouseDown={startPresetPress}
          onMouseUp={endPresetPress}
          onMouseLeave={endPresetPress}
          onClick={handlePresetClick}
          onContextMenu={(e) => e.preventDefault()}
          title={
            isProgrammingPreset
              ? "Toca para guardar este tiempo rápido"
              : presetLabel
              ? `Toca para cargar ${presetLabel} · Mantén presionado para editar`
              : "Configurar tiempo de acceso rápido"
          }
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all shadow-md select-none ${
            isProgrammingPreset
              ? "bg-amber-500 text-white ring-4 ring-amber-400/30 scale-105"
              : "bg-[#F0F4FA] text-[#0B1929] border border-[#E2E8F0] hover:bg-[#E2E8F0]/70 active:scale-95"
          }`}
        >
          {isProgrammingPreset ? (
            <Check size={20} strokeWidth={2.8} />
          ) : presetLabel ? (
            <span className="text-[11px] font-mono font-extrabold tracking-tighter leading-none">
              {presetLabel}
            </span>
          ) : (
            <Plus size={20} strokeWidth={2.5} />
          )}
        </button>

        {/* Botón Play / Stop */}
        <button
          type="button"
          onClick={() => {
            if (editingField) commitEditedValue();
            if (isProgrammingPreset) {
              timerStore.savePresetFromCurrent();
            }
            timerStore.toggleAction();
          }}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all shadow-md active:scale-95 ${btnClass}`}
          style={{ background: btnBg }}
        >
          {btnIcon}
        </button>
      </div>
    </div>
  );
}

const WEEKDAY_CODES = ["DOM", "LUN", "MAR", "MIE", "JUE", "VIE", "SAB"];

const resolveRoutineWeekdayCode = (nombre) => {
  const raw = String(nombre || "").trim();
  if (!raw) return "";
  const firstWord = raw.split("|")[0].trim().split(" ")[0].toUpperCase();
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
  return map[firstWord] || firstWord;
};

function StickyRestStrip() {
  const [tState, setTState] = useState(() => timerStore.getState());

  useEffect(() => timerStore.subscribe(setTState), []);

  const { status, seconds } = tState;
  if (status !== "RUNNING" && status !== "ALARMING") return null;

  const isAlarm = status === "ALARMING";
  const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");

  return (
    <div
      className={`lg:hidden mt-2 px-3 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs font-bold shadow-xs transition-colors ${
        isAlarm
          ? "bg-red-600 text-white animate-pulse"
          : "bg-[#0B1929] text-white"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Timer size={14} className={isAlarm ? "text-white shrink-0" : "text-[var(--brand-primary)] shrink-0"} />
        <span className="truncate">{isAlarm ? "¡Tiempo cumplido!" : "Descanso"}</span>
        <span className="font-mono text-sm tracking-tight">{mins}:{secs}</span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {!isAlarm && (
          <button
            type="button"
            onClick={() => timerStore.addSeconds(15)}
            className="px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold cursor-pointer"
          >
            +15s
          </button>
        )}
        <button
          type="button"
          onClick={() => timerStore.stopAndReset()}
          className="px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold cursor-pointer"
        >
          {isAlarm ? "Apagar" : "Parar"}
        </button>
      </div>
    </div>
  );
}

export default function Training({
  rutinas,
  progreso,
  progresoSemanaAnterior = {}, 
  historicalBest1RMMap = {},
  finalizedSessions = {},
  onSetSessionFinalized,
  clienteNombre,
  onProgressChange,
  semanaActualCiclo = 1,
  syncStatus ="synced",
  isLocked = false,
  ultimoPeso = null,
  isSelfManaged = false,
  ciclo = null,
  isActive = true,
}) {
  // Semana actual (índice 0-based para leer de progreso)
  const wi = Math.max(0, semanaActualCiclo - 1);

  useEffect(() => {
    timerStore.setInTrainingView(Boolean(isActive));
    return () => timerStore.setInTrainingView(false);
  }, [isActive]);

  const biblioMap = useMemo(() => {
    const raw = dbPeek("biblioteca_ejercicios?order=nombre.asc") || [];
    const byId = new Map();
    const byName = new Map();
    if (Array.isArray(raw)) {
      raw.forEach((b) => {
        if (b?.id) byId.set(String(b.id), b);
        if (b?.nombre) byName.set(normalizeMuscleGroup(b.nombre), b);
      });
    }
    return { byId, byName };
  }, []);

  const resolveCanonicalGroup = useCallback((exObj) => {
    if (!exObj) return "General";
    if (exObj.biblioteca_id && biblioMap.byId.has(String(exObj.biblioteca_id))) {
      return biblioMap.byId.get(String(exObj.biblioteca_id)).grupo_muscular || exObj.grupo_muscular;
    }
    const norm = normalizeMuscleGroup(exObj.nombre);
    if (norm && biblioMap.byName.has(norm)) {
      return biblioMap.byName.get(norm).grupo_muscular || exObj.grupo_muscular;
    }
    return exObj.grupo_muscular || exObj.musculo || "General";
  }, [biblioMap]);

  const [rutinaPick, setRutinaPick] = useState({ sig: "", idx: null });
  const [expandedEx,      setExpandedEx]      = useState(0); // Primer ejercicio abierto por defecto
  const [supersetMode,    setSupersetMode]    = useState({}); // { [blockKey]: 'rondas' | 'detalle' }
  const [activeVariant,   setActiveVariant]   = useState({}); // { [exId]: 'original' | 'alt_0' }
  const [previewEx, setPreviewEx] = useState(null);
  const [showResumen,     setShowResumen]     = useState(false);
  const [confirmReopenSession, setConfirmReopenSession] = useState(false);
  const [finalizingSession, setFinalizingSession] = useState(false);

  useBackButton(isActive && !!previewEx, () => setPreviewEx(null), 50);
  useBackButton(isActive && showResumen, () => setShowResumen(false), 30);
  useBackButton(isActive && confirmReopenSession, () => setConfirmReopenSession(false), 40);
  const [unitPrefs, setUnitPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem("flux_client_unit_prefs");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const updateUnitPref = useCallback((key, unit) => {
    setUnitPrefs(prev => {
      const next = { ...prev, [key]: unit, lastUsed: unit };
      try {
        localStorage.setItem("flux_client_unit_prefs", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const [focusedInput,    setFocusedInput]    = useState(null); // { exId, wi, si }
  // Local raw text while user is typing — prevents React from overwriting mid-keystroke
  const [localWeightInputs, setLocalWeightInputs] = useState({}); // { [kgKey]: string }

  // Rutinas activas válidas (filtrar rutinas vacías sin ejercicios si existen otras con ejercicios)
  const rutinasValidas = useMemo(() => {
    if (!rutinas || rutinas.length === 0) return [];
    const conEjercicios = rutinas.filter(r => (r.ejercicios || []).length > 0);
    return conEjercicios.length > 0 ? conEjercicios : rutinas;
  }, [rutinas]);

  const planSig = `${wi}_${rutinasValidas.map((r) => r.id).join(",")}`;
  const todayWeekCode = WEEKDAY_CODES[new Date().getDay()];
  const recommendedRutinaIdx = useMemo(() => {
    if (rutinasValidas.length === 0) return 0;
    const statuses = rutinasValidas.map((r) => evaluateRoutineWeekStatus(r, wi, progreso, finalizedSessions).status);
    const exactMatchIndices = rutinasValidas
      .map((r, i) => (resolveRoutineWeekdayCode(r.nombre) === todayWeekCode ? i : -1))
      .filter((i) => i >= 0);

    const activeTodayIdx = exactMatchIndices.find((i) => statuses[i] !== "sealed" && statuses[i] !== "complete");
    if (activeTodayIdx !== undefined) return activeTodayIdx;

    const firstPartialIdx = statuses.findIndex((s) => s === "partial");
    if (firstPartialIdx >= 0) return firstPartialIdx;

    const firstPendingIdx = statuses.findIndex((s) => s === "pending");
    if (firstPendingIdx >= 0) return firstPendingIdx;

    if (exactMatchIndices.length > 0) return exactMatchIndices[0];
    return 0;
  }, [rutinasValidas, wi, progreso, finalizedSessions, todayWeekCode]);

  const activeRutinaIdx =
    rutinaPick.sig === planSig && rutinaPick.idx !== null && rutinaPick.idx < rutinasValidas.length
      ? rutinaPick.idx
      : recommendedRutinaIdx;

  const lockActiveRutina = useCallback(
    (idxToLock = activeRutinaIdx) => {
      setRutinaPick((prev) => (prev.sig === planSig && prev.idx === idxToLock ? prev : { sig: planSig, idx: idxToLock }));
    },
    [planSig, activeRutinaIdx]
  );

  if (!rutinasValidas || rutinasValidas.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <div className="w-16 h-16 bg-[#F0F4FA] rounded-full flex items-center justify-center mb-4">
          <Dumbbell size={32} className="text-[#6B7A8D]" />
        </div>
        <h2 className="text-xl font-bold text-[#0B1929] mb-2" style={{ fontFamily:"DM Sans" }}>
          Rutina en preparación
        </h2>
        <p className="text-sm text-[#6B7A8D] max-w-sm">
          {isSelfManaged ? "Aún no has diseñado tu plan de entrenamiento." : "Tu nutriólogo está diseñando tu plan de entrenamiento."}
        </p>
        {isSelfManaged && (
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.setItem("flux_programar_subtab", "deporte");
              } catch {}
              window.dispatchEvent(new CustomEvent("flux:programar-subtab", { detail: { subtab: "deporte" } }));
              window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "mi_plan" } }));
            }}
            className="mt-5 h-[42px] px-5 rounded-xl bg-[var(--brand-primary)] text-white text-sm font-bold hover:opacity-90 transition-opacity inline-flex items-center gap-2 cursor-pointer"
          >
            <span>Diseñar mi rutina</span>
            <ChevronRight size={16} />
          </button>
        )}
      </div>
    );
  }

  const safeActiveIdx = activeRutinaIdx >= rutinasValidas.length ? 0 : activeRutinaIdx;
  const rutinaActiva = rutinasValidas[safeActiveIdx];
  const ejercicios   = rutinaActiva?.ejercicios || [];

  const getVariantObj = (ex) => {
    const variantId = activeVariant[ex.id] ||"original";
    if (variantId ==="original") return { obj: ex, variantId:"original" };
    const altIdx = parseInt(variantId.replace("alt_",""));
    const altObj = (ex.alternativas || [])[altIdx];
    if (!altObj) return { obj: ex, variantId };
    return {
      obj: {
        ...altObj,
        grupo_muscular: altObj.grupo_muscular || ex.grupo_muscular || "",
      },
      variantId,
    };
  };

  const cycleWeeks = ciclo?.nombre?.includes("|") ? (parseInt(ciclo.nombre.split("|")[1], 10) || 0) : 0;
  const routineWeeks = parseInt(rutinaActiva?.semanas, 10) || 0;
  const totalSemanas = Math.max(cycleWeeks, routineWeeks, semanaActualCiclo, 4);

  const calcular1RMForGraph = (peso, reps) => {
    const p = parseFloat(peso), r = parseFloat(reps);
    if (!p || !r || p <= 0 || r <= 0) return null;
    if (r === 1) return p;
    return p * (1 + r / 30);
  };

  const getExerciseGraphData = (ex, activeObj, variantId, unit = "kg") => {
    if (!ex || !activeObj) return [];
    const nSeries = parseInt(activeObj.num_series || ex.num_series, 10) || 3;
    const factor = unit === "lb" ? 2.20462262 : 1;
    const raw = Array.from({ length: totalSemanas }, (_, w) => {
      const dataPoint = { week: `Sem ${w + 1}` };
      let hasData = false;
      for (let s = 0; s < nSeries; s++) {
        if (isWarmupSeries(activeObj, s)) continue;
        const pKg = parseRawWeightToKg(progreso[`${ex.id}-${w}-${s}-peso-${variantId}`]);
        const rVal = progreso[`${ex.id}-${w}-${s}-reps-${variantId}`];
        const r = rVal === "Falta" ? 0 : parseFloat(rVal);

        if (pKg !== null && !isNaN(r) && pKg > 0 && r > 0) {
          const e1rm = calcular1RMForGraph(pKg, r);
          if (e1rm) {
            dataPoint[`serie_${s}`] = Math.round(e1rm * factor * 10) / 10;
            hasData = true;
          }
        }
      }
      return { dataPoint, hasData };
    });

    const lastDataIndex = raw.reduce((lastIdx, item, idx) => (item.hasData ? idx : lastIdx), -1);
    return lastDataIndex === -1 ? [] : raw.slice(0, lastDataIndex + 1).map(i => i.dataPoint);
  };

  const getPrevVal = (exId, variantId, exObj, si, tipo) => {
    const suggested = getSeriesSuggestion(exObj, si);
    if (wi === 0) {
      if (tipo === "reps") return suggested.reps;
      if (tipo === "peso") return suggested.peso;
      return "";
    }
    // Buscar en semanas anteriores desde wi - 1 hacia atrás hasta encontrar el último registro real
    for (let prevW = wi - 1; prevW >= 0; prevW--) {
      const key = `${exId}-${prevW}-${si}-${tipo}-${variantId}`;
      const val = (prevW === wi - 1 ? progresoSemanaAnterior[key] : null) || progreso[key];
      if (val && val !== "-" && val !== "N/A" && val !== "Falta") {
        return val;
      }
    }
    if (tipo === "reps") return suggested.reps;
    if (tipo === "peso") return suggested.peso;
    return "N/A";
  };

  const parseDisplayWeight = (dbVal, unit) => {
    if (typeof dbVal === 'string' && dbVal.startsWith("LB:")) return dbVal.replace("LB:","");
    if (!dbVal || dbVal ==="-" || isNaN(dbVal)) return dbVal;
    
    const num = parseFloat(dbVal);
    if (isNaN(num)) return dbVal;

    // If unit is lb, convert stored kg back to lb
    if (unit === 'lb') {
      const lb = num * 2.20462262;
      return (Math.abs(lb - Math.round(lb)) < 0.08)
        ? Math.round(lb).toString()
        : Number(lb.toFixed(1)).toString();
    }
    // For kg: if virtually integer or clean round, format cleanly without trailing raw decimals
    return (Math.abs(num - Math.round(num)) < 0.05)
      ? Math.round(num).toString()
      : Number(num.toFixed(1)).toString();
  };

  const parseDBWeight = (inputVal, unit) => {
    if (!inputVal || inputVal === "-") return inputVal;
    // Allow trailing dot or trailing zero after dot — don't convert yet
    if (inputVal.endsWith('.') || inputVal.endsWith('.0')) return inputVal;
    if (unit === 'lb') {
      const p = parseFloat(inputVal);
      if (isNaN(p)) return inputVal;
      return (p * 0.45359237).toFixed(4);
    }
    // For kg, return exactly what they typed
    return inputVal;
  };

  // ── 1RM Estimado (Fórmula Epley) ──────────────────────────────
  const calcular1RM = (peso, reps) => {
    const p = parseFloat(peso), r = parseFloat(reps);
    if (!p || !r || p <= 0 || r <= 0) return null;
    if (r === 1) return p;
    return p * (1 + r / 30);
  };

  // Retorna el Δ% entre semana actual y anterior, o null si faltan datos
  const calcularAvance = (pesoActual, repsActual, pesoPrev, repsPrev) => {
    const e1RM_actual = calcular1RM(pesoActual, repsActual);
    const e1RM_prev   = calcular1RM(pesoPrev, repsPrev);
    if (!e1RM_actual || !e1RM_prev) return null;
    return ((e1RM_actual - e1RM_prev) / e1RM_prev) * 100;
  };

  // ── Detección de Récord Personal (PR 🏆) por ejercicio (cruzando ciclos previos + semanas previas) ──
  const getExercisePRData = (ex, variantId, activeObj) => {
    const nSeries = parseInt(activeObj?.num_series || ex.num_series) || 3;
    let bestHistorical1RM = Number(lookupExerciseHistory(historicalBest1RMMap, activeObj)) || 0;

    // Buscar el mejor 1RM en todas las semanas anteriores (0 .. wi - 1)
    for (let w = 0; w < wi; w++) {
      for (let s = 0; s < nSeries; s++) {
        if (isWarmupSeries(activeObj, s)) continue;
        const pKey = `${ex.id}-${w}-${s}-peso-${variantId}`;
        const rKey = `${ex.id}-${w}-${s}-reps-${variantId}`;
        const p = progreso[pKey] ?? (w === wi - 1 ? progresoSemanaAnterior[pKey] : null);
        const r = progreso[rKey] ?? (w === wi - 1 ? progresoSemanaAnterior[rKey] : null);
        const e1rm = calcular1RM(p, r);
        if (e1rm && e1rm > bestHistorical1RM) bestHistorical1RM = e1rm;
      }
    }

    let bestCurrent1RM = 0;
    let bestSetIdx = -1;
    let bestWeight = 0;
    let bestReps = 0;

    for (let s = 0; s < nSeries; s++) {
      if (isWarmupSeries(activeObj, s)) continue;
      const p = progreso[`${ex.id}-${wi}-${s}-peso-${variantId}`];
      const r = progreso[`${ex.id}-${wi}-${s}-reps-${variantId}`];
      const e1rm = calcular1RM(p, r);
      if (e1rm && e1rm > bestCurrent1RM) {
        bestCurrent1RM = e1rm;
        bestSetIdx = s;
        bestWeight = parseFloat(p);
        bestReps = parseFloat(r);
      }
    }

    const isPR =
      bestCurrent1RM > 0 &&
      bestHistorical1RM > 0 &&
      bestCurrent1RM > bestHistorical1RM + 0.1;

    const gainPct =
      bestHistorical1RM > 0
        ? ((bestCurrent1RM - bestHistorical1RM) / bestHistorical1RM) * 100
        : 0;

    return {
      isPR,
      bestHistorical1RM,
      bestCurrent1RM,
      gainPct,
      bestSetIdx,
      bestWeight,
      bestReps,
    };
  };

  const sessionKey = rutinaActiva?.id ? `${rutinaActiva.id}-${semanaActualCiclo}` : null;
  const currentSessionRec = sessionKey ? finalizedSessions?.[sessionKey] : null;
  const isSessionFinalized = Boolean(currentSessionRec?.finalizada);
  const inputsDisabled = isLocked || isSessionFinalized;

  // ── Métricas en vivo de la sesión del día (reales vs resueltas con 'Falta') ──
  let totalSetsDay = 0;
  let completedSetsDay = 0;
  let faltaSetsDay = 0;
  let totalVolumeKg = 0;
  const sessionPRs = [];
  const musclesTrainedMap = {};

  ejercicios.forEach((ex) => {
    const { obj: activeObj, variantId } = getVariantObj(ex);
    const nSeries = parseInt(activeObj?.num_series || ex.num_series) || 3;
    const effectiveIdxSet = new Set(getEffectiveSeriesIndices(activeObj, nSeries));
    totalSetsDay += effectiveIdxSet.size;

    let exHasCompletedSet = false;
    for (let s = 0; s < nSeries; s++) {
      if (!effectiveIdxSet.has(s)) continue;
      const rVal = progreso[`${ex.id}-${wi}-${s}-reps-${variantId}`];
      const pVal = progreso[`${ex.id}-${wi}-${s}-peso-${variantId}`];
      const setIsFalta = rVal === "Falta";
      const rStr = String(rVal ?? "").trim();
      const rNum = parseFloat(rStr);
      const pKg = parseRawWeightToKg(pVal);

      if (setIsFalta) {
        faltaSetsDay++;
      } else if (rStr !== "" && !isNaN(rNum) && rNum > 0 && pKg !== null && pKg >= 0) {
        completedSetsDay++;
        exHasCompletedSet = true;
        if (pKg > 0) {
          totalVolumeKg += rNum * pKg;
        }
      }
    }

    const prInfo = getExercisePRData(ex, variantId, activeObj);
    if (prInfo.isPR) {
      sessionPRs.push({
        id: ex.id,
        nombre: activeObj.nombre,
        grupo: resolveCanonicalGroup(activeObj),
        ...prInfo,
      });
    }

    if (exHasCompletedSet) {
      const grp = resolveCanonicalGroup(activeObj);
      if (!musclesTrainedMap[grp]) {
        musclesTrainedMap[grp] = { baseXP: 10, bonusXP: 0 };
      }
      if (prInfo.isPR && prInfo.gainPct > 0) {
        musclesTrainedMap[grp].bonusXP = Math.max(
          musclesTrainedMap[grp].bonusXP,
          Math.round(prInfo.gainPct)
        );
      }
    }
  });

  const resolvedSetsDay = completedSetsDay + faltaSetsDay;
  const allSetsResolved = totalSetsDay > 0 && resolvedSetsDay === totalSetsDay;
  const completionPct =
    totalSetsDay > 0 ? Math.min(100, Math.round((completedSetsDay / totalSetsDay) * 100)) : 0;

  return (
    <div className="flex-1 flex flex-col relative bg-[#F7F9FC]">
      {isLocked && (
        <div className="bg-amber-100 text-amber-800 px-4 py-2 text-center text-[11px] md:text-xs font-semibold">
          Este plan arranca en el futuro. Puedes ver tu rutina, pero aún no puedes registrar progreso.
        </div>
      )}
      {/* ── Header ── */}
      <div className="px-4 md:px-8 py-3.5 md:pt-7 md:pb-5 bg-white flux-hairline-b shrink-0">
        <div className="max-w-6xl mx-auto flex items-start justify-between gap-4">
          <div>
            <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
              Rutina Semanal
            </p>
            <h1 className="text-lg md:text-2xl font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
              Entrenamiento
            </h1>
            <p className="md:hidden text-[11px] flux-num text-[#6B7A8D] mt-0.5 truncate">
              <span className="font-bold text-[var(--brand-primary)]">{ejercicios.length} ejercicios</span>
              {totalSetsDay > 0 && ` · ${completedSetsDay}/${totalSetsDay} series`}
            </p>
            {isSelfManaged ? (
              <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                Tu rutina activa — Semana {semanaActualCiclo}
              </p>
            ) : clienteNombre ? (
              <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                Paciente:{" "}
                <span className="text-[var(--brand-primary)] font-medium">{clienteNombre}</span>
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {/* ── Day tabs (las rutinas/días del cliente) ── */}
      <div className="sticky top-0 z-30 bg-[#F7F9FC]/95 backdrop-blur-md px-4 sm:px-6 md:px-8 py-2.5 shrink-0">
        <div className="max-w-6xl mx-auto">
          <div className="flex gap-1.5 overflow-x-auto scroll-hide">
            {rutinasValidas.map((r, i) => {
              const isActive = safeActiveIdx === i;
              
              let shortTab = `Día ${i + 1}`;
              if (r.nombre) {
                const parts = String(r.nombre).split('|');
                if (parts.length > 1) {
                  shortTab = parts[0];
                } else if (/^d[íi]a\s*\d+/i.test(r.nombre.trim())) {
                  shortTab = r.nombre.trim();
                } else {
                  const resolved = resolveRoutineWeekdayCode(r.nombre);
                  shortTab = resolved.length <= 4 ? resolved : resolved.substring(0, 3);
                }
              }

              const rStatus = evaluateRoutineWeekStatus(r, wi, progreso, finalizedSessions).status;
              return (
                <button
                  key={r.id || i}
                  type="button"
                  onClick={() => { setRutinaPick({ sig: planSig, idx: i }); setExpandedEx(0); }}
                  className={`flex-1 min-w-[58px] h-[38px] px-3 rounded-xl text-xs font-bold transition-all flex flex-col items-center justify-center shrink-0 cursor-pointer ${
                    isActive
                      ? "bg-[var(--brand-primary)] text-white shadow-xs"
                      : "bg-white text-[#6B7A8D] hover:text-[#0B1929] hover:bg-white/80"
                  }`}
                >
                  <span className="uppercase inline-flex items-center gap-1">
                    <span>{shortTab}</span>
                    {(rStatus === "sealed" || rStatus === "complete") && (
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? "bg-emerald-300" : "bg-emerald-500"}`} />
                    )}
                    {rStatus === "partial" && (
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? "bg-amber-200" : "bg-amber-400"}`} />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <StickyRestStrip />
        </div>
      </div>

      {/* ── Lista de ejercicios y workspace dual ── */}
      <div
        className="px-0 md:px-8 lg:py-6 flex-1 pb-28 md:pb-10 min-h-0 max-w-6xl w-full mx-auto"
        onFocusCapture={() => lockActiveRutina()}
      >
        {/* Bloque de builders compartidos + layout Móvil (< lg) y Split Escritorio (>= lg) */}
        {(() => {
          const renderProgressAndSeal = (embedded = false) => (
            <div className={embedded ? "space-y-3" : "space-y-0 md:space-y-3"}>
              {/* Barra de Progreso de la Sesión del Día */}
              <div
                className={
                  embedded
                    ? "pb-3.5 flux-hairline-b flex flex-col gap-2"
                    : "flux-card rounded-2xl px-4 py-3.5 flex flex-col gap-2"
                }
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0B1929]">
                    Progreso del Día: {completedSetsDay}/{totalSetsDay} series
                    {faltaSetsDay > 0 && (
                      <span className="text-[#6B7A8D] font-medium ml-1">
                        ({faltaSetsDay} falta{faltaSetsDay === 1 ? "" : "s"})
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {sessionPRs.length > 0 && (
                      <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap">
                        <Trophy size={11} className="text-amber-500" /> {sessionPRs.length} PR
                      </span>
                    )}
                    <span
                      className={`font-mono font-bold ${
                        completionPct === 100 ? "text-emerald-600" : "text-[var(--brand-primary)]"
                      }`}
                    >
                      {completionPct}%
                    </span>
                  </div>
                </div>
                <div className="w-full h-2 bg-[#F0F4FA] rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 rounded-full ${
                      completionPct === 100 ? "bg-emerald-500" : "bg-[var(--brand-primary)]"
                    }`}
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>

              {/* Aviso compacto de Sesión Sellada (bloqueo seguro contra ediciones accidentales) */}
              {isSessionFinalized && !isLocked && (
                <div className="bg-emerald-50/90 border-b md:border border-emerald-200 rounded-none md:rounded-xl px-3.5 py-2 flex items-center justify-between gap-2.5 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock size={14} className="text-emerald-600 shrink-0" />
                    <span className="text-xs font-bold text-emerald-900 truncate">
                      Sesión sellada (Sem {semanaActualCiclo})
                    </span>
                    <span className="hidden xl:inline text-[11px] text-emerald-700">
                      · Protegida
                    </span>
                  </div>
                  {typeof onSetSessionFinalized === "function" && (
                    <button
                      type="button"
                      onClick={() => setConfirmReopenSession(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-600 hover:text-white text-[11px] font-bold transition-colors cursor-pointer shrink-0"
                    >
                      <Unlock size={11} />
                      <span>Desbloquear</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );

          const renderSummaryActionBtn = () => {
            if (!(resolvedSetsDay > 0 || isSessionFinalized)) return null;
            return (
              <div className="pt-3 px-4 md:px-0">
                <button
                  onClick={() => setShowResumen(true)}
                  className="w-full py-3.5 px-6 rounded-2xl font-bold text-sm text-white shadow-lg hover:opacity-95 transition-all flex items-center justify-center gap-2.5 cursor-pointer"
                  style={{
                    background: isSessionFinalized
                      ? "linear-gradient(135deg, #0B1929 0%, #1E293B 100%)"
                      : allSetsResolved
                      ? "linear-gradient(135deg, #10B981 0%, #059669 100%)"
                      : "var(--brand-primary)",
                  }}
                >
                  {isSessionFinalized ? <CheckCircle2 size={18} className="text-emerald-400" /> : <Trophy size={18} />}
                  <span>
                    {isSessionFinalized
                      ? "Sesión Finalizada • Ver Resumen y Récords"
                      : completionPct === 100
                      ? "¡Entrenamiento al 100%! Finalizar y Ver Resumen"
                      : allSetsResolved
                      ? `Día listo (${completedSetsDay}/${totalSetsDay}) • Finalizar y Sellar`
                      : "Ver Resumen de Sesión y Récords (PR)"}
                  </span>
                </button>
              </div>
            );
          };

          return (
            <div className="space-y-0 md:space-y-3 lg:space-y-0">
              <div className="lg:hidden px-4 sm:px-6 md:px-0 pt-1.5 pb-3.5">
                <div className="flux-card rounded-2xl p-4">
                  {renderProgressAndSeal(true)}
                  <TimerCard brandColor="var(--brand-primary)" embedded />
                </div>
              </div>

              {(() => {
                const exerciseBlocks = groupExercisesIntoBlocks(ejercicios);

                const triggerRestTimer = (sec) => {
                  const n = parseInt(sec, 10);
                  if (!n || n <= 0) return;
                  timerStore.stopAndReset();
                  timerStore.setSeconds(n, true);
                  timerStore.start();
                };

                const renderDiscreteRestBtn = (restSec, titleHint = "") => {
                const n = restSec ? parseInt(restSec, 10) : 0;
                const lbl = n > 0 ? formatRestLabel(n) : "";
                if (!lbl) return null;
                return (
                  <button
                    type="button"
                    onClick={() => triggerRestTimer(n)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[var(--brand-secondary)] hover:border-[var(--brand-primary)]/40 text-[#475569] hover:text-[var(--brand-primary)] text-[10px] font-mono font-bold transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/40"
                    title={titleHint || `Iniciar descanso (${lbl})`}
                  >
                    <Timer size={11} className="text-[var(--brand-primary)] shrink-0" />
                    <span>{lbl}</span>
                  </button>
                );
              };

              const renderUnitToggle = (exId, activeVarId, activeObj) => {
                const curPref = unitPrefs[`${exId}_${activeVarId}`] || unitPrefs.lastUsed || activeObj?.unidad || "kg";
                return (
                  <div className="inline-flex items-center p-0.5 bg-[#F1F5F9] rounded-md border border-[#E2E8F0] shadow-2xs shrink-0">
                    <button
                      type="button"
                      onClick={() => updateUnitPref(`${exId}_${activeVarId}`, "kg")}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer focus:outline-none ${
                        curPref === "kg"
                          ? "bg-white text-[#0B1929] shadow-2xs font-extrabold"
                          : "text-[#64748B] hover:text-[#0B1929]"
                      }`}
                      title="Mostrar en Kilogramos"
                    >
                      KG
                    </button>
                    <button
                      type="button"
                      onClick={() => updateUnitPref(`${exId}_${activeVarId}`, "lb")}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer focus:outline-none ${
                        curPref === "lb"
                          ? "bg-white text-[#0B1929] shadow-2xs font-extrabold"
                          : "text-[#64748B] hover:text-[#0B1929]"
                      }`}
                      title="Mostrar en Libras"
                    >
                      LB
                    </button>
                  </div>
                );
              };

              const renderSetRow = ({ ex, activeObj, activeVarId, prefUnit, exPR, sMeta, si, leadingSlot = null, compactBottomSpace = false }) => {
                const repKey = `${ex.id}-${wi}-${si}-reps-${activeVarId}`;
                const kgKey = `${ex.id}-${wi}-${si}-peso-${activeVarId}`;
                const repVal = progreso[repKey] || "";
                const kgVal = progreso[kgKey] || "";

                const prevReps = getPrevVal(ex.id, activeVarId, activeObj, si, "reps");
                const prevKg = getPrevVal(ex.id, activeVarId, activeObj, si, "peso");

                const displayKgVal = parseDisplayWeight(kgVal, prefUnit);
                const displayPrevKg = parseDisplayWeight(prevKg, prefUnit);

                const avancePct = calcularAvance(kgVal, repVal, prevKg, prevReps);
                const isSetPR = exPR.isPR && exPR.bestSetIdx === si;
                const isFalta = repVal === "Falta";

                return (
                  <div key={si} className={`flex flex-col ${compactBottomSpace ? "" : "mb-3"}`}>
                    <div className="flex gap-2 items-center">
                      {leadingSlot}

                      <div className="flex-1">
                        <input
                          type="text"
                          inputMode={isFalta ? "text" : "numeric"}
                          pattern={isFalta ? undefined : "[0-9]*"}
                          placeholder={prevReps}
                          value={repVal}
                          disabled={inputsDisabled}
                          onFocus={() => !inputsDisabled && setFocusedInput({ exId: ex.id, wi, si })}
                          onBlur={() => setTimeout(() => setFocusedInput(null), 250)}
                          onChange={(e) => onProgressChange(ex.id, wi, si, "reps", e.target.value, activeVarId)}
                          className={`w-full h-10 rounded-lg border px-2 text-center text-[15px] font-semibold transition-shadow ${
                            isFalta
                              ? "border-red-300 bg-red-50/70 text-red-600 font-bold"
                              : inputsDisabled
                              ? "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] cursor-not-allowed"
                              : sMeta.isWarmup
                              ? "border-amber-200/80 bg-amber-50/20 text-[#0B1929] placeholder-[#9BA5B0] focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] outline-none"
                              : "border-[#E2E8F0] bg-white text-[#0B1929] placeholder-[#9BA5B0] focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] outline-none"
                          }`}
                        />
                      </div>

                      <div className="flex-1 relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder={displayPrevKg}
                          value={localWeightInputs[kgKey] !== undefined ? localWeightInputs[kgKey] : displayKgVal}
                          disabled={inputsDisabled || isFalta}
                          onFocus={() => {
                            if (inputsDisabled) return;
                            setFocusedInput({ exId: ex.id, wi, si });
                            setLocalWeightInputs(prev => ({ ...prev, [kgKey]: displayKgVal || "" }));
                          }}
                          onBlur={() => {
                            setTimeout(() => setFocusedInput(null), 250);
                            const raw = localWeightInputs[kgKey];
                            if (raw !== undefined) {
                              const dbVal = parseDBWeight(raw, prefUnit);
                              onProgressChange(ex.id, wi, si, "peso", dbVal, activeVarId);
                              setLocalWeightInputs(prev => {
                                const next = { ...prev };
                                delete next[kgKey];
                                return next;
                              });
                            }
                          }}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (!/^-?\d*\.?\d*$/.test(raw) && raw !== "") return;
                            setLocalWeightInputs(prev => ({ ...prev, [kgKey]: raw }));
                            if (!raw.endsWith(".")) {
                              const dbVal = parseDBWeight(raw, prefUnit);
                              onProgressChange(ex.id, wi, si, "peso", dbVal, activeVarId);
                            }
                          }}
                          className={`w-full h-10 rounded-lg border px-2 pr-7 text-center text-[15px] font-semibold transition-shadow ${
                            isFalta
                              ? "border-red-200 bg-red-50/30 text-red-400"
                              : inputsDisabled
                              ? "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] cursor-not-allowed"
                              : sMeta.isWarmup
                              ? "border-amber-200/80 bg-amber-50/20 text-[#0B1929] placeholder-[#9BA5B0] focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] outline-none"
                              : "border-[#E2E8F0] bg-white text-[#0B1929] placeholder-[#9BA5B0] focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] outline-none"
                          }`}
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-[#94A3B8] pointer-events-none uppercase">
                          {prefUnit}
                        </span>
                      </div>

                      <div className="w-14 flex flex-col justify-center items-center shrink-0">
                        {isSetPR ? (
                          <span className="inline-flex items-center gap-0.5 bg-amber-100 text-amber-700 border border-amber-300 px-1.5 py-0.5 rounded text-[9px] font-bold whitespace-nowrap">
                            <Trophy size={10} className="text-amber-500 shrink-0" /> PR
                          </span>
                        ) : avancePct !== null ? (
                          <div className="flex items-center gap-0.5">
                            {avancePct === 0
                              ? <Minus size={12} className="text-[#9BA5B0]" />
                              : avancePct > 0
                                ? <TrendingUp size={12} className="text-emerald-500" />
                                : <TrendingDown size={12} className="text-red-400" />
                            }
                            {avancePct !== 0 && (
                              <span className={`text-[10px] font-bold flux-num ${avancePct > 0 ? "text-emerald-500" : "text-red-400"}`}>
                                {Math.abs(avancePct).toFixed(0)}%
                              </span>
                            )}
                          </div>
                        ) : <span className="text-[10px] text-[#CBD5E1] font-mono">-</span>}
                      </div>
                    </div>

                    {/* Barra de Acciones Accesible (Falté / Corporal) */}
                    {!inputsDisabled && focusedInput?.exId === ex.id && focusedInput?.wi === wi && focusedInput?.si === si && (
                      <div className={`flex flex-wrap gap-2 mt-1.5 ${leadingSlot ? "pl-11" : "pl-0"} pr-0 sm:pr-14 animate-in fade-in slide-in-from-top-1 duration-200`}>
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (isFalta) {
                              onProgressChange(ex.id, wi, si, "reps", "", activeVarId);
                              onProgressChange(ex.id, wi, si, "peso", "", activeVarId);
                            } else {
                              onProgressChange(ex.id, wi, si, "reps", "Falta", activeVarId);
                              onProgressChange(ex.id, wi, si, "peso", "0", activeVarId);
                            }
                            setLocalWeightInputs(prev => {
                              const next = { ...prev };
                              delete next[kgKey];
                              return next;
                            });
                            setFocusedInput(null);
                          }}
                          className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-bold py-2 px-3 rounded-lg shadow-2xs active:scale-95 transition-all cursor-pointer ${
                            isFalta
                              ? "bg-slate-100 text-[#0B1929] hover:bg-slate-200 border border-slate-300"
                              : "bg-[#FEE2E2] text-[#EF4444] hover:bg-[#FCA5A5] border border-red-200"
                          }`}
                        >
                          <span>{isFalta ? "Reactivar serie" : "Falté a esta serie"}</span>
                        </button>

                        {ultimoPeso && (
                          <button
                            type="button"
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              onProgressChange(ex.id, wi, si, "peso", ultimoPeso.toString(), activeVarId);
                              setLocalWeightInputs(prev => {
                                const next = { ...prev };
                                delete next[kgKey];
                                return next;
                              });
                              setFocusedInput(null);
                            }}
                            className="flex-1 flex items-center justify-center gap-1.5 bg-[#E0E7FF] text-[#4F46E5] hover:bg-[#C7D2FE] border border-indigo-200 text-xs font-bold py-2 px-3 rounded-lg shadow-2xs active:scale-95 transition-all cursor-pointer"
                          >
                            <span>
                              Corporal ({prefUnit === "lb" ? `${(Number(ultimoPeso) * 2.20462262).toFixed(1)} lb` : `${ultimoPeso} kg`})
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              };

              const renderSyncFooter = () => (
                <div className="flex items-center justify-end gap-1.5 mt-4 text-[11px] font-medium text-[#6B7A8D]">
                  {syncStatus === "saving" && <RotateCcw size={14} className="animate-spin text-[var(--brand-primary)]" />}
                  {syncStatus === "local" && <Check size={14} />}
                  {syncStatus === "synced" && <CheckCheck size={14} className="text-[var(--brand-primary)]" />}
                  <span>
                    {syncStatus === "saving" ? "Guardando..." : syncStatus === "local" ? "Guardado localmente" : "Sincronizado"}
                  </span>
                </div>
              );

              const renderSingleExerciseDetails = (ex, i) => {
                const varData = getVariantObj(ex);
                const activeObj = varData.obj;
                const activeVarId = varData.variantId;
                const numSeries = parseInt(activeObj?.num_series || ex.num_series, 10) || 3;
                const exPR = getExercisePRData(ex, activeVarId, activeObj);
                const visualLabels = getSeriesVisualLabels(activeObj, numSeries);
                const restSeg = activeObj?.descanso_seg ?? ex.descanso_seg;
                const rirTarget = activeObj?.rir_objetivo ?? ex.rir_objetivo;
                const techNote = activeObj?.nota_tecnica ?? ex.nota_tecnica;
                const prefUnit = unitPrefs[`${ex.id}_${activeVarId}`] || unitPrefs.lastUsed || activeObj.unidad || "kg";

                const otherVariants = [];
                if (activeVarId !== "original") {
                  otherVariants.push({ obj: ex, variantId: "original" });
                }
                (ex.alternativas || []).forEach((alt, altIdx) => {
                  const vid = `alt_${altIdx}`;
                  if (vid !== activeVarId) otherVariants.push({ obj: alt, variantId: vid });
                });

                const exGraphData = getExerciseGraphData(ex, activeObj, activeVarId, prefUnit);
                const graphSeries = visualLabels.filter((l) => !l.isWarmup);
                const seriesColors = ["#0ea5e9", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#14b8a6"];

                return (
                  <div className="px-4 md:px-5 pb-4 md:pb-5 bg-[#FAFBFD] lg:bg-white border-t border-[#F0F4FA] pt-4">
                    {/* Fila superior: Miniatura GIF + Alternativas */}
                    <div className="flex items-start gap-4 mb-4">
                      <button
                        type="button"
                        onClick={() => setPreviewEx(activeObj)}
                        className="w-24 h-24 sm:w-28 sm:h-28 flex-shrink-0 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl overflow-hidden shadow-sm relative flex items-center justify-center hover:opacity-90 transition-opacity cursor-pointer text-left p-0 focus:outline-none"
                      >
                        {activeObj.gif_url ? (
                          <CachedImage
                            src={activeObj.gif_url}
                            alt={activeObj.nombre}
                            className="w-full h-full object-contain mix-blend-multiply"
                            fallback={<Dumbbell size={28} className="text-[#6B7A8D]" />}
                          />
                        ) : (
                          <Dumbbell size={28} className="text-[#6B7A8D]" />
                        )}
                        {activeObj.gif_url && (
                          <div className="absolute bottom-1 right-1 bg-white/90 backdrop-blur border border-[#E2E8F0] rounded px-1.5 py-0.5">
                            <span className="text-[8px] font-mono font-bold text-[#0B1929] tracking-widest uppercase">GIF</span>
                          </div>
                        )}
                      </button>

                      <div className="flex-1 min-w-0 flex gap-3 overflow-x-auto pb-2 scroll-hide">
                        {otherVariants.map((v) => (
                          <button
                            key={v.variantId}
                            type="button"
                            disabled={inputsDisabled}
                            onClick={() => !inputsDisabled && setActiveVariant(s => ({ ...s, [ex.id]: v.variantId }))}
                            className={`w-16 sm:w-20 flex-shrink-0 flex flex-col gap-1.5 items-center transition-opacity ${
                              inputsDisabled ? "opacity-40 cursor-not-allowed" : "opacity-60 hover:opacity-100 cursor-pointer"
                            }`}
                          >
                            <div className="w-16 h-16 sm:w-20 sm:h-20 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg flex items-center justify-center shadow-sm relative overflow-hidden">
                              {v.obj.gif_url ? (
                                <CachedImage
                                  src={v.obj.gif_url}
                                  alt={v.obj.nombre}
                                  className="w-full h-full object-contain mix-blend-multiply"
                                  fallback={<Dumbbell size={20} className="text-[#6B7A8D]" />}
                                />
                              ) : (
                                <Dumbbell size={20} className="text-[#6B7A8D]" />
                              )}
                              <div className="absolute top-1 left-1 bg-white/90 backdrop-blur border border-[#E2E8F0] rounded px-1 py-0.5">
                                <span className="text-[7px] font-bold text-[#0B1929] uppercase">{v.variantId === "original" ? "ORG" : "ALT"}</span>
                              </div>
                            </div>
                            <p className="text-[9px] font-medium text-center text-[#6B7A8D] leading-tight line-clamp-2">
                              {v.obj.nombre}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>

                    {techNote && (
                      <div className="mb-4 px-3 py-2 rounded-xl bg-[var(--brand-secondary)]/55 border border-[var(--brand-primary)]/20 text-xs text-[#0B1929] flex items-start gap-2">
                        <StickyNote size={14} className="text-[var(--brand-primary)] shrink-0 mt-0.5" />
                        <span className="leading-snug">{techNote}</span>
                      </div>
                    )}

                    {/* Barra discreta de guía + descanso (única cuando está abierto) */}
                    {(restSeg || rirTarget) && (
                      <div className="mb-3 flex items-center justify-between gap-2 px-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {rirTarget && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] text-[10px] font-bold">
                              RIR {rirTarget}
                            </span>
                          )}
                        </div>
                        {renderDiscreteRestBtn(restSeg)}
                      </div>
                    )}

                    {/* Tabla de Series */}
                    <div>
                      <div className="flex gap-2 mb-2 px-1 items-center">
                        <div className="w-9 text-center text-[10px] font-mono text-[#6B7A8D] uppercase">Serie</div>
                        <div className="flex-1 text-center text-[10px] font-mono text-[#6B7A8D] uppercase">Reps</div>
                        <div className="flex-1 flex items-center justify-center gap-1.5 text-[10px] font-mono text-[#6B7A8D] uppercase">
                          <span>Peso</span>
                          {renderUnitToggle(ex.id, activeVarId, activeObj)}
                        </div>
                        <div className="w-14 text-center text-[10px] font-mono text-[#6B7A8D] uppercase">Avance</div>
                      </div>

                      {Array.from({ length: numSeries }).map((_, si) => {
                        const sMeta = visualLabels[si] || { label: String(si + 1), isWarmup: false, tipo: "normal", shortTag: "" };
                        const leadingSlot = (
                          <div className="w-9 flex flex-col items-center justify-center shrink-0">
                            <span
                              className={`inline-flex items-center justify-center min-w-[26px] px-1 py-0.5 rounded text-[11px] font-mono font-bold ${
                                sMeta.isWarmup
                                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                                  : sMeta.tipo === "dropset"
                                  ? "bg-purple-50 text-purple-700 border border-purple-200"
                                  : sMeta.tipo === "failure"
                                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                                  : "text-[#0B1929]"
                              }`}
                              title={sMeta.shortTag || `Serie ${sMeta.label}`}
                            >
                              {sMeta.label}
                            </span>
                            {sMeta.shortTag && (
                              <span className="text-[8px] font-bold text-[#6B7A8D] leading-none mt-0.5">{sMeta.shortTag}</span>
                            )}
                          </div>
                        );
                        return renderSetRow({ ex, activeObj, activeVarId, prefUnit, exPR, sMeta, si, leadingSlot });
                      })}
                    </div>

                    {exGraphData && exGraphData.length > 0 && graphSeries.length > 0 && (
                      <div className="mt-4 pt-4 border-t border-[#F0F4FA]">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1929]">
                            <TrendingUp size={14} className="text-[var(--brand-primary)]" />
                            <span>Progresión de 1RM Estimado</span>
                          </div>
                          <span className="text-[10px] text-[#6B7A8D] font-mono">Por serie ({prefUnit})</span>
                        </div>
                        <div className="bg-[#F8FAFC] rounded-xl p-3 border border-[#E2E8F0] h-[160px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={exGraphData} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                              <XAxis dataKey="week" tick={{ fontSize: 10, fontFamily: "JetBrains Mono", fill: "#6B7A8D" }} axisLine={{ stroke: "#CBD5E1" }} tickLine={false} />
                              <YAxis tick={{ fontSize: 10, fontFamily: "JetBrains Mono", fill: "#6B7A8D" }} axisLine={false} tickLine={false} />
                              <Tooltip
                                contentStyle={{
                                  fontFamily: "JetBrains Mono",
                                  fontSize: 11,
                                  border: "1px solid #E2E8F0",
                                  borderRadius: 8,
                                  boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)"
                                }}
                                formatter={(value, name) => [`${value} ${prefUnit}`, name]}
                              />
                              {graphSeries.map((gl, idx) => (
                                <Line
                                  key={gl.si}
                                  type="monotone"
                                  dataKey={`serie_${gl.si}`}
                                  stroke={seriesColors[idx % seriesColors.length]}
                                  strokeWidth={2}
                                  dot={{ fill: seriesColors[idx % seriesColors.length], r: 3 }}
                                  name={`Serie ${gl.label}`}
                                  connectNulls={true}
                                />
                              ))}
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}

                    {renderSyncFooter()}
                  </div>
                );
              };

              const renderSupersetRoundsView = (block, blockKey) => {
                const maxRounds = Math.max(
                  1,
                  ...block.items.map((it) => {
                    const { obj } = getVariantObj(it.ex);
                    return parseInt(obj?.num_series || it.ex.num_series, 10) || 3;
                  })
                );

                return (
                  <div className="bg-white">
                    {/* Tarjetas resumen verticales de A1, A2... (ancho completo arriba/abajo) */}
                    <div className="px-4 md:px-5 py-3 bg-[#F8FAFC]/70 border-b border-[#E2E8F0] flex flex-col gap-2">
                      {block.items.map((it) => {
                        const { obj: activeObj, variantId: activeVarId } = getVariantObj(it.ex);
                        const exPR = getExercisePRData(it.ex, activeVarId, activeObj);
                        const rirTarget = activeObj?.rir_objetivo ?? it.ex.rir_objetivo;
                        const techNote = activeObj?.nota_tecnica ?? it.ex.nota_tecnica;
                        const totalVariants = 1 + (it.ex.alternativas || []).length;
                        const variantCycleList = [
                          "original",
                          ...(it.ex.alternativas || []).map((_, aIdx) => `alt_${aIdx}`),
                        ];
                        const cycleNextVariant = () => {
                          if (inputsDisabled || totalVariants <= 1) return;
                          const curPos = Math.max(0, variantCycleList.indexOf(activeVarId));
                          const nextVid = variantCycleList[(curPos + 1) % variantCycleList.length];
                          setActiveVariant((s) => ({ ...s, [it.ex.id]: nextVid }));
                        };

                        return (
                          <div key={it.ex.id || it.index} className="bg-white rounded-xl border border-[#E2E8F0] p-2.5 flex flex-col gap-1.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => setPreviewEx(activeObj)}
                                className="w-11 h-11 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] overflow-hidden shrink-0 flex items-center justify-center relative cursor-pointer focus:outline-none"
                                title="Ver demostración"
                              >
                                {activeObj.gif_url ? (
                                  <CachedImage
                                    src={activeObj.gif_url}
                                    alt={activeObj.nombre}
                                    className="w-full h-full object-contain mix-blend-multiply"
                                    fallback={<Dumbbell size={18} className="text-[#6B7A8D]" />}
                                  />
                                ) : (
                                  <Dumbbell size={18} className="text-[#6B7A8D]" />
                                )}
                              </button>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="px-1.5 py-0.5 rounded bg-[var(--brand-secondary)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/30 text-[10px] font-mono font-extrabold shrink-0">
                                    {it.meta.codeLabel}
                                  </span>
                                  <p className="text-xs font-bold text-[#0B1929] truncate">{activeObj.nombre}</p>
                                </div>
                                <div className="flex items-center flex-wrap gap-1.5 mt-1">
                                  <span className="text-[10px] text-[#6B7A8D]">
                                    {GRUPO_LABELS[normalizeMuscleGroup(resolveCanonicalGroup(activeObj))] || resolveCanonicalGroup(activeObj) || "General"}
                                  </span>
                                  {rirTarget && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569]">
                                      RIR {rirTarget}
                                    </span>
                                  )}
                                  {exPR.isPR && (
                                    <span className="inline-flex items-center gap-0.5 text-[9px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded font-bold border border-amber-200">
                                      <Trophy size={9} className="text-amber-500" /> PR
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-1 shrink-0">
                                {renderUnitToggle(it.ex.id, activeVarId, activeObj)}
                                {totalVariants > 1 && !inputsDisabled && (
                                  <button
                                    type="button"
                                    onClick={cycleNextVariant}
                                    className="text-[9px] font-bold text-[var(--brand-primary)] hover:underline cursor-pointer"
                                    title="Cambiar por alternativa"
                                  >
                                    {activeVarId === "original" ? "Alternativa" : "Volver ORG"}
                                  </button>
                                )}
                              </div>
                            </div>
                            {techNote && (
                              <div className="px-2 py-1 rounded-lg bg-[var(--brand-secondary)]/45 border border-[var(--brand-primary)]/15 text-[10px] text-[#334155] flex items-start gap-1.5">
                                <StickyNote size={11} className="text-[var(--brand-primary)] shrink-0 mt-0.5" />
                                <span className="leading-snug">{techNote}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Rondas intercaladas (Ronda 1: A1 -> A2, Ronda 2: A1 -> A2...) */}
                    <div className="divide-y divide-[#E2E8F0]">
                      {Array.from({ length: maxRounds }, (_, si) => {
                        const activeInRound = block.items.filter((it) => {
                          const { obj } = getVariantObj(it.ex);
                          const cnt = parseInt(obj?.num_series || it.ex.num_series, 10) || 3;
                          return si < cnt;
                        });
                        if (activeInRound.length === 0) return null;

                        const doneInRound = activeInRound.filter((it) => {
                          const { variantId } = getVariantObj(it.ex);
                          const rVal = String(progreso[`${it.ex.id}-${wi}-${si}-reps-${variantId}`] ?? "").trim();
                          const pVal = String(progreso[`${it.ex.id}-${wi}-${si}-peso-${variantId}`] ?? "").trim();
                          return rVal !== "" && (rVal === "Falta" || pVal !== "");
                        }).length;

                        return (
                          <div key={si} className="px-4 md:px-5 py-3 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--brand-primary)]">
                                Ronda {si + 1}
                              </span>
                              <div className="flex items-center gap-3 text-[10px] font-mono text-[#6B7A8D] uppercase">
                                <span className={`font-bold ${doneInRound === activeInRound.length ? "text-emerald-600" : "text-[#64748B]"}`}>
                                  {doneInRound}/{activeInRound.length}
                                </span>
                                <span className="hidden sm:inline">Reps · Peso · Avance</span>
                              </div>
                            </div>

                            <div className="space-y-3">
                              {activeInRound.map((it) => {
                                const { obj: activeObj, variantId: activeVarId } = getVariantObj(it.ex);
                                const numSeries = parseInt(activeObj?.num_series || it.ex.num_series, 10) || 3;
                                const visualLabels = getSeriesVisualLabels(activeObj, numSeries);
                                const sMeta = visualLabels[si] || { label: String(si + 1), isWarmup: false, tipo: "normal", shortTag: "" };
                                const exPR = getExercisePRData(it.ex, activeVarId, activeObj);
                                const prefUnit = unitPrefs[`${it.ex.id}_${activeVarId}`] || unitPrefs.lastUsed || activeObj?.unidad || "kg";
                                const restSeg = activeObj?.descanso_seg ?? it.ex.descanso_seg;

                                return (
                                  <div key={`${it.ex.id}-${si}`} className="bg-[#F7F9FC] rounded-xl border border-[rgba(15,23,42,0.06)] p-2.5">
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="px-1.5 py-0.5 rounded bg-[var(--brand-primary)]/[0.1] text-[var(--brand-primary)] text-[10px] font-mono font-extrabold shrink-0">
                                          {it.meta.codeLabel}
                                        </span>
                                        <span className="text-xs font-semibold text-[#0B1929] truncate">{activeObj.nombre}</span>
                                        {(sMeta.isWarmup || sMeta.shortTag) && (
                                          <span
                                            className={`text-[10px] font-bold shrink-0 ${
                                              sMeta.isWarmup
                                                ? "text-amber-700"
                                                : sMeta.tipo === "dropset"
                                                ? "text-purple-700"
                                                : "text-rose-700"
                                            }`}
                                          >
                                            · {sMeta.label} {sMeta.shortTag}
                                          </span>
                                        )}
                                      </div>
                                      {renderDiscreteRestBtn(restSeg, `Iniciar descanso (${formatRestLabel(restSeg)}) después de ${it.meta.codeLabel}`)}
                                    </div>
                                    {renderSetRow({
                                      ex: it.ex,
                                      activeObj,
                                      activeVarId,
                                      prefUnit,
                                      exPR,
                                      sMeta,
                                      si,
                                      leadingSlot: null,
                                      compactBottomSpace: true,
                                    })}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="px-4 md:px-5 pb-4 pt-1 border-t border-[#F0F4FA]">
                      <div className="flex items-center justify-between gap-2 flex-wrap mt-2">
                        <button
                          type="button"
                          onClick={() => setSupersetMode((prev) => ({ ...prev, [blockKey]: "detalle" }))}
                          className="text-[11px] font-bold text-[#64748B] hover:text-[var(--brand-primary)] cursor-pointer transition-colors"
                        >
                          Ver alternativas y gráfica de 1RM →
                        </button>
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6B7A8D]">
                          {syncStatus === "saving" && <RotateCcw size={14} className="animate-spin text-[var(--brand-primary)]" />}
                          {syncStatus === "local" && <Check size={14} />}
                          {syncStatus === "synced" && <CheckCheck size={14} className="text-[var(--brand-primary)]" />}
                          <span>
                            {syncStatus === "saving" ? "Guardando..." : syncStatus === "local" ? "Guardado localmente" : "Sincronizado"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              };

              const renderAccordionExerciseRow = ({ ex, index, codeLabel, isSupersetMember = false, allowExpand = true }) => {
                const isRowExpanded = allowExpand && expandedEx === index;
                const { obj: activeObj, variantId: activeVarId } = getVariantObj(ex);
                const exPR = getExercisePRData(ex, activeVarId, activeObj);
                const restSeg = activeObj?.descanso_seg ?? ex.descanso_seg;
                const restLabel = restSeg && parseInt(restSeg, 10) > 0 ? formatRestLabel(restSeg) : "";
                const rirTarget = activeObj?.rir_objetivo ?? ex.rir_objetivo;
                const isSaved = ["original", "alt_0", "alt_1"].some((vid) => progreso[`${ex.id}-${wi}-0-reps-${vid}`] !== undefined);

                return (
                  <div key={ex.id || index}>
                    <button
                      type="button"
                      className={`w-full flex items-center gap-3.5 md:gap-4 px-4 md:px-5 ${
                        allowExpand ? "py-3.5 md:py-4" : "py-3"
                      } text-left cursor-pointer hover:bg-[#F8FAFC]/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-primary)]/40`}
                      onClick={() => setExpandedEx(isRowExpanded ? null : index)}
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                          isSupersetMember
                            ? "bg-[var(--brand-secondary)] border border-[var(--brand-primary)]/30"
                            : "bg-[#E8F1FB]"
                        }`}
                      >
                        <span className="text-xs font-mono font-bold text-[var(--brand-primary)]">{codeLabel}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-[#0B1929] truncate">{activeObj.nombre}</p>
                        <p className="text-xs text-[#6B7A8D] truncate mt-0.5">
                          {[
                            GRUPO_LABELS[normalizeMuscleGroup(resolveCanonicalGroup(activeObj))] || resolveCanonicalGroup(activeObj) || "General",
                            !isRowExpanded && restLabel ? restLabel : null,
                            !isRowExpanded && rirTarget ? `RIR ${rirTarget}` : null,
                          ].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {exPR.isPR && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 font-bold whitespace-nowrap shrink-0">
                          <Trophy size={12} className="text-amber-500" /> PR
                        </span>
                      )}
                      {isSaved && (
                        <span className="text-xs bg-green-50 text-green-600 px-2 py-0.5 rounded font-medium border border-green-100 hidden md:block">
                          ✓ Guardado
                        </span>
                      )}
                      <ChevronDown
                        size={16}
                        className={`text-[#CBD5E1] transition-transform flex-shrink-0 ${isRowExpanded ? "rotate-180" : ""}`}
                      />
                    </button>

                    {isRowExpanded && renderSingleExerciseDetails(ex, index)}
                  </div>
                );
              };

                const desktopExIdx =
                  expandedEx !== null && expandedEx >= 0 && expandedEx < ejercicios.length ? expandedEx : 0;
                const desktopSelectedBlock =
                  exerciseBlocks.find((b) => b.items.some((it) => it.index === desktopExIdx)) || exerciseBlocks[0];
                const desktopBlockIndex = exerciseBlocks.indexOf(desktopSelectedBlock);

                const mobileRoutineTitle = (() => {
                  const nombre = rutinaActiva?.nombre;
                  if (!nombre) return `Rutina — Semana ${semanaActualCiclo}`;
                  const parts = String(nombre).split("|");
                  const title = parts.length > 1 ? parts.slice(1).join("|") : parts[0];
                  return `${title} — Semana ${semanaActualCiclo}`;
                })();

                const mobileAccordions = (
                  <div className="lg:hidden">
                    <div className="bg-white md:bg-transparent flux-hairline-t flux-hairline-b md:border-t-0 md:border-b-0">
                      <div className="px-4 md:px-0 pt-3.5 pb-3 flex items-center justify-between gap-2 flux-hairline-b md:border-b-0">
                        <p className="text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase truncate">
                          {mobileRoutineTitle}
                        </p>
                        <span className="text-[11px] flux-num text-[#6B7A8D] shrink-0">{ejercicios.length} ej.</span>
                      </div>
                      {ejercicios.length === 0 ? (
                        <div className="bg-white md:border border-[#E2E8F0] rounded-none md:rounded-xl p-6 text-center">
                          <p className="text-sm text-[#6B7A8D] italic">No hay ejercicios registrados para este día.</p>
                        </div>
                      ) : (
                        <div className="divide-y divide-[rgba(15,23,42,0.06)] md:divide-y-0 md:space-y-3">
                        {exerciseBlocks.map((block, bIdx) => {
                          if (block.type === "superset") {
                            const blockKey = `${rutinaActiva?.id || "rut"}_${block.groupCode}_${bIdx}`;
                            const isBlockExpanded = block.items.some((it) => expandedEx === it.index);
                            const mode = supersetMode[blockKey] || "rondas";

                            return (
                              <div
                                key={`block-${block.groupCode}-${bIdx}`}
                                className="bg-white rounded-none md:rounded-2xl border-y md:border border-[var(--brand-primary)]/40 border-l-4 border-l-[var(--brand-primary)] overflow-hidden md:shadow-xs"
                              >
                                <div className="px-4 md:px-5 py-2.5 bg-[var(--brand-secondary)]/75 border-b border-[var(--brand-primary)]/20 flex items-center justify-between gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedEx(isBlockExpanded ? null : block.items[0].index)}
                                    className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer focus:outline-none"
                                  >
                                    <Link2 size={14} className="text-[var(--brand-primary)] shrink-0" />
                                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--brand-primary)]">
                                      {block.blockTitle}
                                    </span>
                                    <span className="text-[11px] text-[#475569] font-medium hidden sm:inline">
                                      · Alterna serie por serie ({block.blockCodesJoined})
                                    </span>
                                  </button>

                                  <div className="flex items-center gap-2 shrink-0">
                                    {isBlockExpanded && (
                                      <div className="inline-flex items-center p-0.5 bg-white/90 rounded-lg border border-[var(--brand-primary)]/25">
                                        <button
                                          type="button"
                                          onClick={() => setSupersetMode((prev) => ({ ...prev, [blockKey]: "rondas" }))}
                                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer focus:outline-none ${
                                            mode === "rondas"
                                              ? "bg-[var(--brand-primary)] text-white"
                                              : "text-[#475569] hover:text-[var(--brand-primary)]"
                                          }`}
                                        >
                                          Rondas
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setSupersetMode((prev) => ({ ...prev, [blockKey]: "detalle" }))}
                                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer focus:outline-none ${
                                            mode === "detalle"
                                              ? "bg-[var(--brand-primary)] text-white"
                                              : "text-[#475569] hover:text-[var(--brand-primary)]"
                                          }`}
                                        >
                                          Detalle
                                        </button>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setExpandedEx(isBlockExpanded ? null : block.items[0].index)}
                                      className="p-1 rounded-md text-[#64748B] hover:text-[var(--brand-primary)] cursor-pointer focus:outline-none"
                                      aria-label={isBlockExpanded ? "Colapsar bloque" : "Expandir bloque"}
                                    >
                                      <ChevronDown size={16} className={`transition-transform ${isBlockExpanded ? "rotate-180" : ""}`} />
                                    </button>
                                  </div>
                                </div>

                                {!isBlockExpanded ? (
                                  <div className="divide-y divide-[#E2E8F0]">
                                    {block.items.map((it) =>
                                      renderAccordionExerciseRow({
                                        ex: it.ex,
                                        index: it.index,
                                        codeLabel: it.meta.codeLabel,
                                        isSupersetMember: true,
                                        allowExpand: false,
                                      })
                                    )}
                                  </div>
                                ) : mode === "rondas" ? (
                                  renderSupersetRoundsView(block, blockKey)
                                ) : (
                                  <div className="divide-y divide-[#E2E8F0]">
                                    {block.items.map((it) =>
                                      renderAccordionExerciseRow({
                                        ex: it.ex,
                                        index: it.index,
                                        codeLabel: it.meta.codeLabel,
                                        isSupersetMember: true,
                                        allowExpand: true,
                                      })
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          const singleItem = block.items[0];
                          const ex = singleItem.ex;
                          const i = singleItem.index;
                          const isExpanded = expandedEx === i;

                          return (
                            <div
                              key={ex.id || i}
                              className={`bg-white rounded-none md:rounded-xl border-0 md:border overflow-hidden transition-all ${
                                isExpanded
                                  ? "bg-white md:border-[var(--brand-primary)] md:shadow-sm"
                                  : "bg-white md:border-[#E2E8F0]"
                              }`}
                            >
                              {renderAccordionExerciseRow({
                                ex,
                                index: i,
                                codeLabel: String(i + 1),
                                isSupersetMember: false,
                                allowExpand: true,
                              })}
                            </div>
                          );
                        })}
                        </div>
                      )}
                    </div>
                    {renderSummaryActionBtn()}
                  </div>
                );

                const desktopSplitView = (
                  <div className="hidden lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
                    {/* Panel Izquierdo (5 cols): Progreso + Timer Fijo + Lista de Ejercicios */}
                    <div className="col-span-5 space-y-3">
                      {renderProgressAndSeal()}
                      <TimerCard brandColor="var(--brand-primary)" />

                      <div className="flux-card rounded-2xl overflow-hidden">
                        <div className="px-4 py-3 flux-hairline-b bg-[#FAFBFC] flex items-center justify-between">
                          <p className="text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase font-semibold truncate">
                            {(() => {
                              const nombre = rutinaActiva?.nombre;
                              if (!nombre) return `Rutina — Semana ${semanaActualCiclo}`;
                              const parts = String(nombre).split('|');
                              const title = parts.length > 1 ? parts.slice(1).join('|') : parts[0];
                              return `${title} — S${semanaActualCiclo}`;
                            })()}
                          </p>
                          <span className="text-[11px] font-mono text-[#6B7A8D] shrink-0">{ejercicios.length} ej.</span>
                        </div>

                        {ejercicios.length === 0 ? (
                          <p className="text-sm text-[#6B7A8D] italic p-6 text-center">No hay ejercicios registrados para este día.</p>
                        ) : (
                          <div className="divide-y divide-[#F0F4FA]">
                            {exerciseBlocks.map((block, bIdx) => {
                              if (block.type === "superset") {
                                const isSelBlock = block.items.some((it) => desktopExIdx === it.index);
                                return (
                                  <div
                                    key={`desk-block-${block.groupCode}-${bIdx}`}
                                    className={`${isSelBlock ? "bg-[#F0F7FF]/70 border-l-4 border-l-[var(--brand-primary)]" : "hover:bg-[#F8FAFC]"}`}
                                  >
                                    <div className="px-4 pt-2.5 pb-1 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--brand-primary)]">
                                      <Link2 size={12} />
                                      <span>{block.blockTitle}</span>
                                      <span className="text-[#6B7A8D] font-normal">({block.blockCodesJoined})</span>
                                    </div>
                                    {block.items.map((it) => {
                                      const { obj: activeObj, variantId: activeVarId } = getVariantObj(it.ex);
                                      const exPR = getExercisePRData(it.ex, activeVarId, activeObj);
                                      const isSaved = ["original", "alt_0", "alt_1"].some((vid) => progreso[`${it.ex.id}-${wi}-0-reps-${vid}`] !== undefined);
                                      const isSelectedItem = desktopExIdx === it.index;
                                      return (
                                        <button
                                          key={it.ex.id || it.index}
                                          type="button"
                                          onClick={() => setExpandedEx(it.index)}
                                          className="w-full px-4 py-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                                        >
                                          <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-mono font-bold shrink-0 ${
                                            isSelectedItem ? "bg-[var(--brand-primary)] text-white" : "bg-[var(--brand-secondary)] text-[var(--brand-primary)]"
                                          }`}>
                                            {it.meta.codeLabel}
                                          </span>
                                          <div className="min-w-0 flex-1">
                                            <p className={`text-xs font-semibold truncate ${isSelectedItem ? "text-[var(--brand-primary)]" : "text-[#0B1929]"}`}>
                                              {activeObj.nombre}
                                            </p>
                                            <p className="text-[10px] text-[#6B7A8D] truncate">
                                              {GRUPO_LABELS[normalizeMuscleGroup(resolveCanonicalGroup(activeObj))] || resolveCanonicalGroup(activeObj) || "General"}
                                            </p>
                                          </div>
                                          {exPR.isPR && (
                                            <span className="inline-flex items-center gap-0.5 text-[10px] bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full font-bold border border-amber-200 whitespace-nowrap shrink-0">
                                              <Trophy size={10} className="text-amber-500" /> Nuevo PR
                                            </span>
                                          )}
                                          {isSaved && <Check size={14} className="text-emerald-600 shrink-0" />}
                                        </button>
                                      );
                                    })}
                                  </div>
                                );
                              }

                              const singleItem = block.items[0];
                              const ex = singleItem.ex;
                              const i = singleItem.index;
                              const { obj: activeObj, variantId: activeVarId } = getVariantObj(ex);
                              const exPR = getExercisePRData(ex, activeVarId, activeObj);
                              const restSeg = activeObj?.descanso_seg ?? ex.descanso_seg;
                              const restLabel = restSeg && parseInt(restSeg, 10) > 0 ? formatRestLabel(restSeg) : "";
                              const isSaved = ["original", "alt_0", "alt_1"].some((vid) => progreso[`${ex.id}-${wi}-0-reps-${vid}`] !== undefined);
                              const isSel = desktopExIdx === i;

                              return (
                                <button
                                  key={ex.id || i}
                                  type="button"
                                  onClick={() => setExpandedEx(i)}
                                  className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                                    isSel
                                      ? "bg-[#F0F7FF]/85 border-l-4 border-l-[var(--brand-primary)]"
                                      : "hover:bg-[#F8FAFC]"
                                  }`}
                                >
                                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                                    isSel ? "bg-[var(--brand-primary)] text-white" : "bg-[#E8F1FB] text-[var(--brand-primary)]"
                                  }`}>
                                    {i + 1}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className={`text-sm font-semibold truncate ${isSel ? "text-[var(--brand-primary)]" : "text-[#0B1929]"}`}>
                                      {activeObj.nombre}
                                    </p>
                                    <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[#6B7A8D]">
                                      <span>{GRUPO_LABELS[normalizeMuscleGroup(resolveCanonicalGroup(activeObj))] || resolveCanonicalGroup(activeObj) || "General"}</span>
                                      {restLabel && <span>· {restLabel}</span>}
                                    </div>
                                  </div>
                                  {exPR.isPR && (
                                    <span className="inline-flex items-center gap-1 text-[10px] bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full font-bold border border-amber-200 whitespace-nowrap shrink-0">
                                      <Trophy size={10} className="text-amber-500" /> Nuevo PR
                                    </span>
                                  )}
                                  {isSaved && <Check size={15} className="text-emerald-600 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {renderSummaryActionBtn()}
                    </div>

                    {/* Panel Derecho (7 cols): Tarjeta compacta de 4 columnas + Gráfica 1RM */}
                    <div className="col-span-7 sticky top-20">
                      {!desktopSelectedBlock || ejercicios.length === 0 ? (
                        <div className="flux-card rounded-2xl p-10 text-center text-sm text-[#6B7A8D]">
                          Selecciona un ejercicio de la lista para registrar tus series.
                        </div>
                      ) : desktopSelectedBlock.type === "superset" ? (() => {
                        const blockKey = `${rutinaActiva?.id || "rut"}_${desktopSelectedBlock.groupCode}_${desktopBlockIndex}`;
                        const mode = supersetMode[blockKey] || "rondas";
                        return (
                          <div className="bg-white rounded-2xl border border-[var(--brand-primary)]/40 border-l-4 border-l-[var(--brand-primary)] shadow-sm overflow-hidden max-w-2xl">
                            <div className="px-5 py-3 bg-[var(--brand-secondary)]/75 border-b border-[var(--brand-primary)]/20 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <Link2 size={15} className="text-[var(--brand-primary)] shrink-0" />
                                <span className="text-xs font-extrabold uppercase tracking-wider text-[var(--brand-primary)]">
                                  {desktopSelectedBlock.blockTitle}
                                </span>
                                <span className="text-xs text-[#475569] font-medium">
                                  · {desktopSelectedBlock.blockCodesJoined}
                                </span>
                              </div>
                              <div className="inline-flex items-center p-0.5 bg-white/90 rounded-lg border border-[var(--brand-primary)]/25 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setSupersetMode((prev) => ({ ...prev, [blockKey]: "rondas" }))}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                                    mode === "rondas"
                                      ? "bg-[var(--brand-primary)] text-white"
                                      : "text-[#475569] hover:text-[var(--brand-primary)]"
                                  }`}
                                >
                                  Rondas
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSupersetMode((prev) => ({ ...prev, [blockKey]: "detalle" }))}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                                    mode === "detalle"
                                      ? "bg-[var(--brand-primary)] text-white"
                                      : "text-[#475569] hover:text-[var(--brand-primary)]"
                                  }`}
                                >
                                  Detalle
                                </button>
                              </div>
                            </div>

                            {mode === "rondas" ? (
                              renderSupersetRoundsView(desktopSelectedBlock, blockKey)
                            ) : (
                              <div className="divide-y divide-[#E2E8F0]">
                                {desktopSelectedBlock.items.map((it) =>
                                  renderAccordionExerciseRow({
                                    ex: it.ex,
                                    index: it.index,
                                    codeLabel: it.meta.codeLabel,
                                    isSupersetMember: true,
                                    allowExpand: true,
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })() : (() => {
                        const singleItem = desktopSelectedBlock.items[0];
                        const ex = singleItem.ex;
                        const i = singleItem.index;
                        const { obj: activeObj, variantId: activeVarId } = getVariantObj(ex);
                        const exPR = getExercisePRData(ex, activeVarId, activeObj);
                        return (
                          <div className="flux-card rounded-2xl overflow-hidden max-w-2xl">
                            <div className="px-5 py-4 flex items-center justify-between gap-3 bg-white flux-hairline-b">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-xl bg-[#E8F1FB] flex items-center justify-center shrink-0">
                                  <span className="text-xs font-mono font-bold text-[var(--brand-primary)]">{i + 1}</span>
                                </div>
                                <div className="min-w-0">
                                  <h2 className="text-base font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                                    {activeObj.nombre}
                                  </h2>
                                  <p className="text-xs text-[#6B7A8D]">
                                    {GRUPO_LABELS[normalizeMuscleGroup(resolveCanonicalGroup(activeObj))] || resolveCanonicalGroup(activeObj) || "General"}
                                  </p>
                                </div>
                              </div>
                              {exPR.isPR && (
                                <span className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-700 px-2.5 py-0.5 rounded-full font-bold border border-amber-200 whitespace-nowrap shrink-0">
                                  <Trophy size={12} className="text-amber-500" /> Nuevo PR
                                </span>
                              )}
                            </div>
                            {renderSingleExerciseDetails(ex, i)}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                );

                return (
                  <>
                    {mobileAccordions}
                    {desktopSplitView}
                  </>
                );
              })()}
            </div>
          );
        })()}
      </div>

      {/* Modal de Recompensa al Terminar de Entrenar */}
      {showResumen && (
        <div
          onClick={() => setShowResumen(false)}
          className="fixed inset-0 bg-[#0B1929]/55 backdrop-blur-sm z-[200] flex items-center justify-center p-0 md:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-none md:rounded-3xl md:max-w-md w-full h-full max-h-full md:h-auto md:max-h-[90vh] p-5 md:p-7 border-0 md:border md:border-[#E2E8F0] shadow-2xl relative overflow-y-auto modal-safe-header modal-safe-footer"
          >
            <button
              onClick={() => setShowResumen(false)}
              className="absolute top-4 right-4 text-[#6B7A8D] hover:text-[#0B1929] transition-colors"
            >
              <X size={20} />
            </button>

            <div className="text-center mb-6">
              <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-500 flex items-center justify-center mx-auto mb-3 shadow-sm">
                <Trophy size={32} />
              </div>
              <p className="text-[10px] font-mono uppercase tracking-widest text-[var(--brand-primary)] font-bold">
                Semana {semanaActualCiclo} • Resumen de Sesión
              </p>
              <h2 className="text-2xl font-bold text-[#0B1929] mt-1" style={{ fontFamily: "DM Sans" }}>
                {isSessionFinalized
                  ? "¡Sesión Finalizada!"
                  : completionPct === 100
                  ? "¡Sesión Completada al 100%!"
                  : allSetsResolved
                  ? "¡Sesión Lista para Sellar!"
                  : "Avance de Entrenamiento"}
              </h2>
              <p className="text-xs text-[#6B7A8D] mt-1">
                {isSessionFinalized
                  ? "Tus series quedaron protegidas contra ediciones accidentales mientras siga activa la semana."
                  : completionPct === 100
                  ? "Todas tus series (reps y peso) están completas. Puedes sellar el día ahora."
                  : allSetsResolved
                  ? `Completaste ${completedSetsDay} series y marcaste ${faltaSetsDay} con falta. Puedes sellar el día ahora.`
                  : "Cada serie registrada (reps y peso) suma XP a tu mapa muscular."}
              </p>
            </div>

            {/* KPIs de la sesión */}
            <div className="grid grid-cols-3 gap-2.5 mb-6">
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-3 text-center">
                <p className="text-[10px] font-bold text-[#6B7A8D] uppercase">Series</p>
                <p className="text-lg font-bold text-[#0B1929] mt-0.5">
                  {completedSetsDay}/{totalSetsDay}
                </p>
              </div>
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-3 text-center">
                <p className="text-[10px] font-bold text-[#6B7A8D] uppercase">Volumen</p>
                <p className="text-lg font-bold text-[var(--brand-primary)] mt-0.5">
                  {Math.round(totalVolumeKg).toLocaleString("es-MX")}{" "}
                  <span className="text-[10px] text-[#6B7A8D]">kg</span>
                </p>
              </div>
              <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3 text-center">
                <p className="text-[10px] font-bold text-amber-700 uppercase">Nuevos PR</p>
                <p className="text-lg font-bold text-amber-600 mt-0.5 flex items-center justify-center gap-1">
                  <span>{sessionPRs.length}</span>
                  <Trophy className="w-4 h-4 text-amber-500 fill-amber-500/30" />
                </p>
              </div>
            </div>

            {/* Nuevos Récords Personales */}
            {sessionPRs.length > 0 && (
              <div className="mb-6">
                <p className="text-[11px] font-bold text-[#0B1929] uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-amber-500" /> Nuevos Récords Personales (1RM)
                </p>
                <div className="space-y-2">
                  {sessionPRs.map((pr) => (
                    <div
                      key={pr.id}
                      className="bg-amber-50/50 border border-amber-200/80 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0B1929] truncate">{pr.nombre}</p>
                        <p className="text-[11px] text-[#6B7A8D] mt-0.5">
                          Mejor serie: <strong>{pr.bestWeight} kg × {pr.bestReps} reps</strong>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="inline-block bg-emerald-100 text-emerald-700 text-[11px] font-bold px-2 py-0.5 rounded-full">
                          +{pr.gainPct.toFixed(1)}% 1RM
                        </span>
                        <p className="text-[10px] font-mono text-[#6B7A8D] mt-1">
                          {pr.bestHistorical1RM.toFixed(1)} →{" "}
                          <strong className="text-[#0B1929]">{pr.bestCurrent1RM.toFixed(1)} kg</strong>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recompensa XP por grupo muscular */}
            {Object.keys(musclesTrainedMap).length > 0 && (
              <div className="mb-6">
                <p className="text-[11px] font-bold text-[#0B1929] uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                  <Flame size={14} className="text-[var(--brand-primary)]" /> XP Muscular Ganado Hoy
                </p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(musclesTrainedMap).map(([grp, xp]) => (
                    <div
                      key={grp}
                      className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2 flex items-center gap-2"
                    >
                      <span className="text-xs font-semibold text-[#0B1929] capitalize">
                        {grp.replace(/_/g, " ")}
                      </span>
                      <span className="text-xs font-mono font-bold text-emerald-600">
                        +{xp.baseXP + xp.bonusXP} XP
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {allSetsResolved && !isSessionFinalized && !isLocked && typeof onSetSessionFinalized === "function" ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={finalizingSession}
                  onClick={async () => {
                    setFinalizingSession(true);
                    try {
                      await onSetSessionFinalized(rutinaActiva.id, semanaActualCiclo, true, {
                        series: `${completedSetsDay}/${totalSetsDay}`,
                        ...(faltaSetsDay > 0 ? { faltas: faltaSetsDay } : {}),
                        volumeKg: Math.round(totalVolumeKg),
                        prs: sessionPRs.length,
                      });
                      setShowResumen(false);
                    } finally {
                      setFinalizingSession(false);
                    }
                  }}
                  className="w-full py-3.5 rounded-xl bg-[var(--brand-primary)] hover:opacity-90 disabled:opacity-60 text-white text-sm font-bold transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock size={16} />
                  <span>{finalizingSession ? "Guardando y cerrando..." : "Finalizar sesión y sellar día"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowResumen(false)}
                  className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1929] text-xs font-bold transition-colors cursor-pointer"
                >
                  Seguir editando
                </button>
              </div>
            ) : isSessionFinalized ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowResumen(false)}
                  className="w-full py-3 rounded-xl bg-[#0B1929] text-white text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Cerrar
                </button>
                {!isLocked && typeof onSetSessionFinalized === "function" && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowResumen(false);
                      setConfirmReopenSession(true);
                    }}
                    className="w-full py-2 rounded-xl border border-[#E2E8F0] text-[#6B7A8D] hover:text-[#0B1929] hover:bg-slate-50 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Unlock size={13} />
                    <span>Desbloquear sesión para corregir un dato</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] text-center text-[#6B7A8D]">
                  Completa todas las series (reps y peso) al 100% para habilitar el cierre de sesión.
                </p>
                <button
                  type="button"
                  onClick={() => setShowResumen(false)}
                  className="w-full py-3 rounded-xl bg-[#0B1929] text-white text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Continuar
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={confirmReopenSession}
        onClose={() => setConfirmReopenSession(false)}
        onConfirm={async () => {
          setConfirmReopenSession(false);
          if (rutinaActiva?.id && typeof onSetSessionFinalized === "function") {
            await onSetSessionFinalized(rutinaActiva.id, semanaActualCiclo, false);
          }
        }}
        title="¿Desbloquear sesión finalizada?"
        description="Podrás corregir repeticiones o pesos mientras siga activa esta semana. Cuando termines, podrás volver a sellar el día."
        confirmText="Desbloquear"
        cancelText="Mantener sellada"
        danger={false}
        icon="alert"
      />
    
      {/* Modal preview */}
      {previewEx && (
        <div 
          onClick={() => setPreviewEx(null)} 
          className="fixed inset-0 bg-[#0B1929]/40 backdrop-blur-sm z-[200] flex items-center justify-center p-5"
        >
          <div 
            className="animate-in bg-white rounded-2xl p-6 max-w-[440px] w-full text-center border border-[#E2E8F0] shadow-2xl relative"
            onClick={e => e.stopPropagation()}
          >
            <button onClick={() => setPreviewEx(null)} className="absolute top-4 right-4 text-[#6B7A8D] hover:text-[#0B1929] transition-colors"><X size={20}/></button>
            {previewEx.gif_url ? (
              <CachedImage
                src={previewEx.gif_url}
                alt={previewEx.nombre}
                className="w-full rounded-xl mb-4 shadow-sm bg-[#F8FAFC] border border-[#E2E8F0] object-contain max-h-[300px] mix-blend-multiply"
                fallback={
                  <div className="w-full h-[200px] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl mb-4 flex items-center justify-center shadow-sm">
                    <Dumbbell size={48} className="text-[#CBD5E1]" />
                  </div>
                }
              />
            ) : (
              <div className="w-full h-[200px] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl mb-4 flex items-center justify-center shadow-sm">
                <Dumbbell size={48} className="text-[#CBD5E1]" />
              </div>
            )}
            <div className="font-bold text-[18px] text-[#0B1929] mb-2 font-['Space_Grotesk',sans-serif]">
              {previewEx.nombre}
            </div>
            <div className="flex gap-1.5 justify-center mb-4">
              <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-blue-50 text-blue-600">
                {GRUPO_LABELS[normalizeMuscleGroup(resolveCanonicalGroup(previewEx))] || resolveCanonicalGroup(previewEx)}
              </span>
            </div>
            <button
              onClick={() => setPreviewEx(null)}
              className="px-5 py-2 bg-[#F0F4FA] hover:bg-[#E2E8F0] text-[#0B1929] rounded-xl text-[13px] font-semibold transition-colors border border-[#E2E8F0]"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { stripSmaeTag } from "../../lib/smaeData";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { Flame, ChevronRight, Apple, FileText, ShoppingBag, Droplets, Plus, Minus, Check, CheckCircle2, Pill } from "lucide-react";
import { useBrand } from "../BrandContext";
import { generateNutriPDF } from "../../utils/pdf";
import { CachedImage } from "../../lib/mediaCache";
import { parseMealOptions, parseDiaMetadata } from "../../lib/mealOptions";
import { ActionMenu } from "../ui/ActionMenu";

const GroceryListModal = lazy(() => import("../ui/GroceryListModal"));

const DAY_SHORT = ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"];
const DAY_FULL  = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
const JS_DAY_CODES = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

const normalizeDayCode = (str) =>
  String(str || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export default function Nutrition({
  dias,
  cliente,
  nutri,
  semanaActualCiclo = 1,
  ultimoPeso = null,
  nutriProgreso = {},
  onNutriProgressChange,
  isSelfManaged,
}) {
  const [activeDay, setActiveDay]       = useState(0);
  const [expandedMeal, setExpandedMeal] = useState(0); // Primer comida abierta por defecto
  const [showGrocery, setShowGrocery]   = useState(false);
  const [activeMealOptions, setActiveMealOptions] = useState({});
  const autoSelectedForPlanRef          = useRef(null);
  const brand = useBrand();

  const getDayShort = (nombre, i) => {
    if (!nombre) return DAY_SHORT[i] ?? `Día ${i + 1}`;
    const meta = parseDiaMetadata(nombre);
    return meta.dayCode && meta.dayCode !== "S/D" ? meta.dayCode : (DAY_SHORT[i] || "S/D");
  };

  const getDayFull = (nombre, i) => {
    const meta = parseDiaMetadata(nombre);
    const dayLabel = DAY_FULL[i] || `Día ${i + 1}`;
    const customTitle = meta.titulo && meta.titulo !== "DIETA" ? meta.titulo.trim() : "";
    if (customTitle) {
      return `${dayLabel} • ${customTitle} • Semana ${semanaActualCiclo}`;
    }
    return `${dayLabel} • Semana ${semanaActualCiclo}`;
  };

  // Auto-seleccionar la pestaña del día actual (en hora local del dispositivo) al cargar el plan
  useEffect(() => {
    if (!Array.isArray(dias) || dias.length === 0) return;
    const planSignature = `${cliente?.id || ""}_${dias.map((d) => d.id).join(",")}`;
    if (autoSelectedForPlanRef.current === planSignature) return;
    autoSelectedForPlanRef.current = planSignature;

    const todayCodeNorm = normalizeDayCode(JS_DAY_CODES[new Date().getDay()]);
    const matchIdx = dias.findIndex((d, i) => {
      const code = getDayShort(d.dia || d.nombre, i);
      return normalizeDayCode(code) === todayCodeNorm;
    });

    if (matchIdx >= 0) {
      setActiveDay(matchIdx);
    } else {
      // Si el plan es de 5 días (ej. Lun–Vie) y hoy es Sáb o Dom, mostrar el último día hábil del plan (ej. Vie)
      const isWeekend = todayCodeNorm === "sab" || todayCodeNorm === "dom";
      if (isWeekend) {
        const friIdx = dias.findIndex((d, i) => normalizeDayCode(getDayShort(d.dia || d.nombre, i)) === "vie");
        setActiveDay(friIdx >= 0 ? friIdx : dias.length - 1);
      } else {
        setActiveDay(0);
      }
    }
  }, [dias, cliente?.id]);

  const safeActiveDay = Array.isArray(dias) && activeDay < dias.length ? activeDay : 0;
  const diaActual     = Array.isArray(dias) ? dias[safeActiveDay] : null;
  const diaId         = diaActual?.id;
  const comidas       = diaActual?.comidas || [];

  const pesoKg = parseFloat(ultimoPeso || cliente?.peso || nutri?.peso || 0);
  const parsedDiaMeta = parseDiaMetadata(diaActual?.dia || diaActual?.nombre);
  const parsedAguaLitros = parseFloat(parsedDiaMeta?.agua);
  const metaAguaMl = (!isNaN(parsedAguaLitros) && parsedAguaLitros > 0)
    ? Math.round(parsedAguaLitros * 1000)
    : (pesoKg > 0 ? Math.round((pesoKg * 35) / 50) * 50 : 2500);

  // ── Hábitos por Día del Plan + Semana del Ciclo (se conserva toda la semana y se reinicia al llegar la nueva semana) ──
  const habitStorageKey = `flux_nutri_habits_${cliente?.id || "user"}_s${semanaActualCiclo}_dia_${diaId || safeActiveDay}`;
  const legacyStorageKey = `flux_nutri_habits_${cliente?.id || "user"}_s${semanaActualCiclo}_d${safeActiveDay}`;

  const readLocalHabits = () => {
    try {
      const saved = localStorage.getItem(habitStorageKey) || localStorage.getItem(legacyStorageKey);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  };

  const serverRec = diaId ? nutriProgreso?.[`${diaId}-${semanaActualCiclo}`] : null;

  const [habitsData, setHabitsData] = useState(() => {
    if (serverRec) {
      return { agua: Number(serverRec.agua_ml) || 0, comidasDone: serverRec.comidas_done || {} };
    }
    return readLocalHabits() || { agua: 0, comidasDone: {} };
  });

  // Al cambiar de día, de semana o recibir datos sincronizados, actualizar el estado del día activo
  useEffect(() => {
    const rec = diaId ? nutriProgreso?.[`${diaId}-${semanaActualCiclo}`] : null;
    const local = readLocalHabits();

    if (rec) {
      const next = { agua: Number(rec.agua_ml) || 0, comidasDone: rec.comidas_done || {} };
      setHabitsData(next);
      try { localStorage.setItem(habitStorageKey, JSON.stringify(next)); } catch {}
    } else if (local) {
      setHabitsData(local);
      // Si había datos en localStorage que aún no estaban en Supabase, sincronizarlos automáticamente
      const hasLocalData = (Number(local.agua) > 0) || Object.values(local.comidasDone || {}).some(Boolean);
      if (hasLocalData && diaId && typeof onNutriProgressChange === "function") {
        const doneCount = comidas.filter((m, idx) => Boolean(
          (m?.id && local.comidasDone?.[m.id]) ||
          local.comidasDone?.[idx] ||
          local.comidasDone?.[String(idx)] ||
          (m?.orden != null && local.comidasDone?.[m.orden])
        )).length;
        onNutriProgressChange({
          dia_id: diaId,
          semana: Number(semanaActualCiclo) || 1,
          agua_ml: Number(local.agua) || 0,
          meta_agua_ml: metaAguaMl,
          comidas_done: local.comidasDone || {},
          comidas_realizadas: doneCount,
          total_comidas: comidas.length,
        });
      }
    } else {
      setHabitsData({ agua: 0, comidasDone: {} });
    }
  }, [habitStorageKey, diaId, semanaActualCiclo, serverRec?.updated_at]);

  const isMealDone = (meal, idx, doneObj = habitsData?.comidasDone) => {
    if (!doneObj || typeof doneObj !== "object") return false;
    return Boolean(
      (meal?.id && doneObj[meal.id]) ||
      doneObj[idx] ||
      doneObj[String(idx)] ||
      (meal?.orden != null && doneObj[meal.orden])
    );
  };

  // Persistir cambios en localStorage + Supabase (Local-First)
  const updateHabits = (updater) => {
    setHabitsData((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      try {
        localStorage.setItem(habitStorageKey, JSON.stringify(next));
      } catch (e) {
        console.error(e);
      }
      if (diaId && typeof onNutriProgressChange === "function") {
        const doneCount = comidas.filter((m, idx) => Boolean(
          (m?.id && next.comidasDone?.[m.id]) ||
          next.comidasDone?.[idx] ||
          next.comidasDone?.[String(idx)] ||
          (m?.orden != null && next.comidasDone?.[m.orden])
        )).length;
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
      return next;
    });
  };

  const aguaActual = habitsData?.agua || 0;
  const pctAgua = Math.min(100, Math.round((aguaActual / metaAguaMl) * 100));

  const addAgua = (ml) => {
    updateHabits((prev) => ({
      ...prev,
      agua: Math.max(0, (prev.agua || 0) + ml)
    }));
  };

  const toggleComidaDone = (meal, idx, e) => {
    if (e) e.stopPropagation();
    const isDone = isMealDone(meal, idx);
    const nextVal = !isDone;

    updateHabits((prev) => {
      const nextDone = { ...(prev.comidasDone || {}) };
      nextDone[idx] = nextVal;
      nextDone[String(idx)] = nextVal;
      if (meal?.id) {
        nextDone[meal.id] = nextVal;
      }
      if (meal?.orden != null) {
        nextDone[meal.orden] = nextVal;
      }
      return {
        ...prev,
        comidasDone: nextDone
      };
    });
  };

  if (!dias || dias.length === 0) {
    return (
      <div className="h-full flex-1 flex flex-col items-center justify-center p-8 text-center">
        <div className="w-16 h-16 bg-[#F0F4FA] rounded-full flex items-center justify-center mb-4">
          <Apple size={32} className="text-[#6B7A8D]" />
        </div>
        <h2 className="text-xl font-bold text-[#0B1929] mb-2" style={{ fontFamily: "DM Sans" }}>
          Dieta en preparación
        </h2>
        <p className="text-sm text-[#6B7A8D] max-w-sm">
          {isSelfManaged ? "Aún no has diseñado tu plan alimenticio." : "Tu nutriólogo está diseñando tu plan alimenticio."}
        </p>
        {isSelfManaged && (
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.setItem("flux_programar_subtab", "nutri");
              } catch {}
              window.dispatchEvent(new CustomEvent("flux:programar-subtab", { detail: { subtab: "nutri" } }));
              window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "mi_plan" } }));
            }}
            className="mt-5 h-[42px] px-5 rounded-xl bg-[var(--brand-primary)] text-white text-sm font-bold hover:opacity-90 transition-opacity inline-flex items-center gap-2 cursor-pointer"
          >
            <span>Diseñar mi dieta</span>
            <ChevronRight size={16} />
          </button>
        )}
      </div>
    );
  }

  const caloriasMeta = Number(nutri?.calorias || nutri?.calorias_meta) || 0;
  const sumKcal = comidas.reduce((s, m) => s + (Number(m.calorias) || 0), 0);
  const sumProt = comidas.reduce((s, m) => s + (Number(m.proteina) || 0), 0);
  const sumCarbs = comidas.reduce((s, m) => s + (Number(m.carbohidratos) || 0), 0);
  const sumGrasas = comidas.reduce((s, m) => s + (Number(m.grasas) || 0), 0);
  const totalKcal = sumKcal > 0 ? sumKcal : caloriasMeta;
  const totalProt = sumProt > 0 ? sumProt : (Number(nutri?.proteina) || 0);
  const totalCarbs = sumCarbs > 0 ? sumCarbs : (Number(nutri?.carbohidratos) || 0);
  const totalGrasas = sumGrasas > 0 ? sumGrasas : (Number(nutri?.grasas) || 0);
  const clienteNombre = cliente?.nombre;

  const handleDownloadPDF = () => {
    generateNutriPDF(cliente, nutri, dias, brand);
  };

  const metaDiaActual = parseDiaMetadata(diaActual?.dia || diaActual?.nombre);
  const realizadasCount = comidas.filter((m, idx) => isMealDone(m, idx)).length;
  const pctComidas = comidas.length > 0 ? Math.round((realizadasCount / comidas.length) * 100) : 0;
  const hasMacrosSummary = totalProt > 0 || totalCarbs > 0 || totalGrasas > 0;
  const desktopMealIdx =
    comidas.length > 0
      ? (expandedMeal !== null && expandedMeal >= 0 && expandedMeal < comidas.length ? expandedMeal : 0)
      : null;
  const desktopSelectedMeal = desktopMealIdx !== null ? comidas[desktopMealIdx] : null;

  const renderMealOptionsAndRecipe = (meal, idx, showTitleInBody = true) => {
    const mealName = (meal.nombre || "").trim() || `Comida ${idx + 1}`;
    const hora = meal.hora || "";
    const options = parseMealOptions(meal);
    const activeOptIdx = options.length > 1 ? (activeMealOptions[meal.id || idx] || 0) : 0;
    const currentOptionText = options[activeOptIdx] || options[0] || stripSmaeTag(meal.opcion1) || "";

    return (
      <>
        <div className={`flex ${showTitleInBody ? "mt-4" : "mt-3"} gap-3 sm:gap-4`}>
          {(meal.foto_url || meal.imagen_url) && (
            <div className="w-24 h-24 sm:w-32 sm:h-32 flex-shrink-0 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl overflow-hidden shadow-xs relative flex items-center justify-center">
              <CachedImage
                src={meal.foto_url || meal.imagen_url}
                alt={mealName}
                className="w-full h-full object-contain mix-blend-multiply"
                fallback={<Apple size={28} className="text-[#6B7A8D]" />}
              />
            </div>
          )}

          <div className="flex flex-col gap-2 flex-1 min-w-0">
            {showTitleInBody && (
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-base sm:text-lg font-bold text-[#0B1929] leading-snug">{mealName}</p>
                {hora && <span className="text-xs font-mono text-[#6B7A8D]">({hora})</span>}
              </div>
            )}

            <div className="space-y-3">
              {options.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto scroll-hide pb-0.5">
                  {options.map((_, oIdx) => {
                    const letter = String.fromCharCode(65 + oIdx);
                    const isActive = activeOptIdx === oIdx;
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        onClick={() => setActiveMealOptions((p) => ({ ...p, [meal.id || idx]: oIdx }))}
                        className={`min-h-[38px] md:min-h-[40px] text-xs px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
                          isActive
                            ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                            : "bg-[#F0F4FA] text-[#6B7A8D] hover:bg-[#E2E8F0]"
                        }`}
                      >
                        {oIdx === 0 ? "Opción A (Principal)" : `Opción ${letter}`}
                      </button>
                    );
                  })}
                </div>
              )}

              {currentOptionText && (
                <p className="text-sm text-[#475569] leading-relaxed whitespace-pre-line">
                  {currentOptionText}
                </p>
              )}
            </div>
          </div>
        </div>

        {(meal.proteina > 0 || meal.carbohidratos > 0 || meal.grasas > 0) && (
          <div className="grid grid-cols-3 divide-x divide-[rgba(15,23,42,0.08)] bg-[#F7F9FC] rounded-xl py-2.5 mt-4 text-center max-w-sm">
            <div className="px-2">
              <span className="block text-[10px] uppercase tracking-wider text-[#6B7A8D] font-semibold">Prot</span>
              <span className="text-sm flux-num font-bold text-[#0B1929]">{meal.proteina || 0}g</span>
            </div>
            <div className="px-2">
              <span className="block text-[10px] uppercase tracking-wider text-[#6B7A8D] font-semibold">Carbs</span>
              <span className="text-sm flux-num font-bold text-[#0B1929]">{meal.carbohidratos || 0}g</span>
            </div>
            <div className="px-2">
              <span className="block text-[10px] uppercase tracking-wider text-[#6B7A8D] font-semibold">Grasa</span>
              <span className="text-sm flux-num font-bold text-[#0B1929]">{meal.grasas || 0}g</span>
            </div>
          </div>
        )}
      </>
    );
  };

  const renderHydrationBlock = (compactDesktop = false) => (
    <div className={compactDesktop ? "space-y-2.5" : "flex-1 flex flex-col gap-2"}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-bold text-[#0B1929] whitespace-nowrap">
          <Droplets size={16} className="text-cyan-500 fill-cyan-500 shrink-0" />
          <span>Hidratación del Día</span>
        </div>
        <span className="font-mono text-cyan-600 font-bold text-xs whitespace-nowrap">
          {aguaActual} / {metaAguaMl} ml ({pctAgua}%)
        </span>
      </div>

      <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
        <div
          className="bg-gradient-to-r from-cyan-400 to-blue-500 h-full rounded-full transition-all duration-300"
          style={{ width: `${pctAgua}%` }}
        />
      </div>

      <div className="flex items-center gap-2 mt-0.5">
        {aguaActual > 0 && (
          <button
            type="button"
            onClick={() => addAgua(-250)}
            className="h-[40px] w-[40px] flex items-center justify-center rounded-xl bg-[#F3F6FA] text-[#6B7A8D] hover:bg-[#E8EEF6] hover:text-[#0B1929] text-xs transition-colors cursor-pointer shrink-0"
            title="Restar 250 ml"
            aria-label="Restar 250 ml"
          >
            <Minus size={14} />
          </button>
        )}
        <button
          type="button"
          onClick={() => addAgua(250)}
          className="flex-1 h-[40px] flex items-center justify-center gap-1 px-3.5 rounded-xl bg-[#F3F6FA] text-[#0B1929] hover:bg-[#E8EEF6] font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus size={13} className="shrink-0 text-[var(--brand-primary)]" />
          <span>+250 ml</span>
        </button>
        <button
          type="button"
          onClick={() => addAgua(500)}
          className="flex-1 h-[40px] flex items-center justify-center gap-1 px-3.5 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-90 font-semibold text-xs transition-opacity cursor-pointer whitespace-nowrap"
        >
          <Plus size={13} className="shrink-0" />
          <span>+500 ml</span>
        </button>
      </div>
    </div>
  );

  const renderAdherenceBlock = (fullWidth = false) => (
    <div className={fullWidth ? "w-full flex flex-col gap-2" : "w-full md:w-64 flex flex-col gap-2"}>
      <div className="flex items-center justify-between text-xs">
        <span className="font-bold text-[#0B1929]">Adherencia del Día</span>
        <span className="font-mono text-emerald-600 font-bold text-xs">
          {realizadasCount} / {comidas.length} comidas ({pctComidas}%)
        </span>
      </div>
      <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
        <div
          className="bg-emerald-500 h-full rounded-full transition-all duration-300"
          style={{ width: `${pctComidas}%` }}
        />
      </div>
      <p className="text-[11px] text-[#6B7A8D] flex items-center gap-1.5">
        {pctComidas === 100 && comidas.length > 0 ? (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>¡Excelente! Cumpliste todas las comidas hoy.</span>
          </>
        ) : (
          <span>Marca cada comida cumplida con el botón de verificación.</span>
        )}
      </p>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col bg-[#F7F9FC]">
      {/* ── Header unificado Minimal-Editorial (Regla 1 + ⋮ + macros tabulares) ── */}
      <div className="px-4 sm:px-6 md:px-8 py-3.5 md:pt-7 md:pb-5 bg-white flux-hairline-b shrink-0">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 md:gap-4">
          <div className="min-w-0 flex-1">
            <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1 whitespace-nowrap">
              Plan de Alimentación
            </p>
            <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
              Nutrición Semanal
            </h1>
            <p className="md:hidden text-[11px] flux-num text-[#6B7A8D] mt-0.5 truncate">
              <span className="font-bold text-[var(--brand-primary)]">{totalKcal} kcal</span>
              {hasMacrosSummary && ` · P ${Math.round(totalProt)}g · C ${Math.round(totalCarbs)}g · G ${Math.round(totalGrasas)}g`}
            </p>
            {isSelfManaged ? (
              <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                Tu plan de alimentación activo — Semana {semanaActualCiclo}
              </p>
            ) : clienteNombre ? (
              <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                Paciente: <span className="text-[var(--brand-primary)] font-medium">{clienteNombre}</span>
              </p>
            ) : null}
          </div>

          {/* Total Día Desktop + Presupuesto 1 + ⋮ (Lista del Súper + ⋮ PDF) */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="hidden md:flex bg-[#F7F9FC] rounded-xl px-4 py-2 flex-shrink-0 items-center gap-4 border border-[rgba(15,23,42,0.06)]">
              <div className="text-left">
                <p className="text-[10px] text-[#6B7A8D] font-mono uppercase tracking-wider">Total Día</p>
                <p className="flex items-center gap-1 text-lg font-bold text-[var(--brand-primary)] flux-num leading-none mt-0.5">
                  <Flame size={16} className="text-[var(--brand-primary)]" />
                  {totalKcal} <span className="text-[11px] font-sans font-semibold text-[#6B7A8D]">kcal</span>
                </p>
              </div>
              {hasMacrosSummary && (
                <div className="flex items-center gap-3 pl-3 border-l border-[rgba(15,23,42,0.08)] text-xs flux-num">
                  <div className="text-center">
                    <span className="block text-[9px] text-[#6B7A8D] uppercase">Prot</span>
                    <span className="font-bold text-[#0B1929]">{Math.round(totalProt)}g</span>
                  </div>
                  <div className="text-center">
                    <span className="block text-[9px] text-[#6B7A8D] uppercase">Carbs</span>
                    <span className="font-bold text-[#0B1929]">{Math.round(totalCarbs)}g</span>
                  </div>
                  <div className="text-center">
                    <span className="block text-[9px] text-[#6B7A8D] uppercase">Grasa</span>
                    <span className="font-bold text-[#0B1929]">{Math.round(totalGrasas)}g</span>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGrocery(true)}
              className="hidden md:flex h-[42px] items-center justify-center gap-1.5 bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShoppingBag size={15} className="text-[var(--brand-primary)] shrink-0" />
              <span>Lista del Súper</span>
            </button>

            <ActionMenu
              title="Opciones del plan"
              size="lg"
              variant="subtle"
              buttonLabel="Más opciones del plan alimenticio"
              items={[
                {
                  id: "grocery",
                  label: "Lista del Súper",
                  subtitle: "Ingredientes agrupados de la semana",
                  icon: <ShoppingBag size={16} />,
                  onClick: () => setShowGrocery(true),
                },
                {
                  id: "pdf",
                  label: "Descargar PDF completo",
                  subtitle: "Plan semanal e indicaciones",
                  icon: <FileText size={16} />,
                  onClick: handleDownloadPDF,
                },
              ]}
            />
          </div>
        </div>
      </div>

      {/* ── Day tabs ── */}
      <div className="sticky top-0 z-30 bg-[#F7F9FC]/95 backdrop-blur-md px-4 sm:px-6 md:px-8 py-2.5 flux-hairline-b shrink-0">
        <div className="max-w-6xl mx-auto flex gap-1.5 overflow-x-auto scroll-hide">
          {dias.map((d, i) => {
            const nombreDia = d.dia || d.nombre;
            return (
              <button
                key={d.id || i}
                type="button"
                onClick={() => {
                  setActiveDay(i);
                  setExpandedMeal(0);
                }}
                className={`flex-1 min-w-[54px] h-[38px] px-3 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
                  safeActiveDay === i
                    ? "bg-[var(--brand-primary)] text-white shadow-xs"
                    : "bg-white text-[#6B7A8D] hover:text-[#0B1929] hover:bg-white/80"
                }`}
              >
                {getDayShort(nombreDia, i)}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Móvil & Tablet (< lg): flujo Minimal-Editorial con divisores hairline ── */}
      <div className="lg:hidden px-0 md:px-8 flex-1 space-y-0 md:space-y-3 pb-28 md:pb-8 min-h-0">
        <div className="bg-white rounded-none md:rounded-2xl flux-hairline-b md:border md:border-[rgba(15,23,42,0.08)] px-4 py-3.5 sm:p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4">
          {renderHydrationBlock(false)}
          <div className="hidden md:block w-px h-12 bg-[rgba(15,23,42,0.08)]" />
          {renderAdherenceBlock(false)}
        </div>

        <div className="py-2 px-4 md:px-0 bg-[#F7F9FC] md:bg-transparent flux-hairline-b md:border-b-0">
          <p className="text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase">
            {getDayFull(diaActual?.dia || diaActual?.nombre, safeActiveDay)}
          </p>
        </div>

        {metaDiaActual.suplementos && (
          <div className="px-4 py-2.5 bg-purple-50/55 flux-hairline-b md:border md:border-purple-200/50 md:rounded-xl flex items-center gap-2.5 text-xs text-purple-950">
            <div className="w-7 h-7 rounded-lg bg-purple-100/90 flex items-center justify-center shrink-0">
              <Pill className="w-3.5 h-3.5 text-purple-600" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold text-purple-700 uppercase tracking-wider">Suplementación</div>
              <div className="text-xs font-semibold text-purple-900 truncate" title={metaDiaActual.suplementos}>
                {metaDiaActual.suplementos}
              </div>
            </div>
          </div>
        )}

        {comidas.length === 0 && (
          <p className="text-sm text-[#6B7A8D] italic px-4 md:px-0 py-4">No hay comidas registradas para este día.</p>
        )}

        <div className="bg-white md:bg-transparent rounded-none md:rounded-xl flux-hairline-b md:border-b-0 divide-y divide-[rgba(15,23,42,0.06)] md:divide-y-0 md:space-y-3">
          {comidas.map((meal, idx) => {
            const isExpanded = expandedMeal === idx;
            const isDone = isMealDone(meal, idx);
            const mealName = (meal.nombre || "").trim() || `Comida ${idx + 1}`;
            const hora = meal.hora || "";
            const preview = meal.opcion1 ? stripSmaeTag(meal.opcion1).split("\n")[0].substring(0, 65) : "";

            return (
              <div
                key={meal.id || idx}
                className={`bg-white rounded-none md:rounded-2xl border-0 md:border overflow-hidden transition-all ${
                  isDone
                    ? "bg-emerald-50/15 md:border-emerald-200/70"
                    : isExpanded
                    ? "bg-white md:border-[var(--brand-primary)]/40"
                    : "bg-white md:border-[rgba(15,23,42,0.08)]"
                }`}
              >
                <div className="w-full flex items-center gap-3 px-4 md:px-5 py-3.5 md:py-4">
                  <button
                    type="button"
                    onClick={(e) => toggleComidaDone(meal, idx, e)}
                    title={isDone ? "Comida cumplida (clic para desmarcar)" : "Marcar como comida realizada"}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                      isDone
                        ? "bg-emerald-500 text-white"
                        : "bg-[#F3F6FA] hover:bg-emerald-50 text-[#94A3B8] hover:text-emerald-600"
                    }`}
                  >
                    <Check size={17} className="stroke-[3]" />
                  </button>

                  <button
                    type="button"
                    className="flex-1 flex items-center gap-3 text-left min-w-0 cursor-pointer"
                    onClick={() => setExpandedMeal(isExpanded ? null : idx)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {hora && (
                          <>
                            <span className="text-[11px] font-mono text-[#6B7A8D]">{hora}</span>
                            <span className="text-[#CBD5E1]">·</span>
                          </>
                        )}
                        <span className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 ${isDone ? "text-emerald-600" : "text-[var(--brand-primary)]"}`}>
                          <span>{mealName}</span>
                        </span>
                      </div>
                      {preview && preview !== mealName && (
                        <p className={`text-sm font-medium mt-0.5 truncate ${isDone ? "text-[#6B7A8D] line-through decoration-emerald-400/60" : "text-[#0B1929]"}`}>
                          {preview}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {meal.calorias > 0 && (
                        <span className="text-xs font-bold flux-num text-[#6B7A8D] whitespace-nowrap">
                          {meal.calorias} <span className="text-[10px] font-normal">kcal</span>
                        </span>
                      )}
                      <ChevronRight
                        size={16}
                        className={`text-[#94A3B8] transition-transform ${isExpanded ? "rotate-90 text-[var(--brand-primary)]" : ""}`}
                      />
                    </div>
                  </button>
                </div>

                {isExpanded && (
                  <div className="px-4 md:px-5 pb-4 md:pb-5 flux-hairline-t">
                    {renderMealOptionsAndRecipe(meal, idx, false)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Escritorio (>= lg): Workspace Dual 2 Columnas reales (Lista + Controles a la izq / Lector de Comida a la der) ── */}
      <div className="hidden lg:block px-8 py-6 pb-10 max-w-6xl w-full mx-auto">
        <div className="grid grid-cols-12 gap-6 items-start">
          {/* Panel Izquierdo (5 cols): Hábitos, Suplementación y Selector de Comidas */}
          <div className="col-span-5 space-y-4">
            <div className="flux-card rounded-2xl p-5 space-y-4">
              {renderHydrationBlock(true)}
              <div className="flux-hairline-t pt-4">
                {renderAdherenceBlock(true)}
              </div>
            </div>

            {metaDiaActual.suplementos && (
              <div className="px-4 py-3 bg-purple-50/75 border border-purple-200/50 rounded-2xl flex items-center gap-3 text-xs text-purple-950">
                <div className="w-8 h-8 rounded-xl bg-purple-100 flex items-center justify-center shrink-0">
                  <Pill className="w-4 h-4 text-purple-600" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-semibold text-purple-700 uppercase tracking-wider">Suplementación prescrita</div>
                  <div className="text-xs font-bold text-purple-900 mt-0.5" title={metaDiaActual.suplementos}>
                    {metaDiaActual.suplementos}
                  </div>
                </div>
              </div>
            )}

            <div className="flux-card rounded-2xl overflow-hidden">
              <div className="px-4 py-3 flux-hairline-b bg-[#FAFBFC] flex items-center justify-between">
                <p className="text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase font-semibold">
                  {getDayFull(diaActual?.dia || diaActual?.nombre, safeActiveDay)}
                </p>
                <span className="text-[11px] flux-num text-[#6B7A8D]">{comidas.length} tiempos</span>
              </div>

              {comidas.length === 0 ? (
                <p className="text-sm text-[#6B7A8D] italic p-5">No hay comidas registradas para este día.</p>
              ) : (
                <div className="divide-y divide-[#F0F4FA]">
                  {comidas.map((meal, idx) => {
                    const isSelected = desktopMealIdx === idx;
                    const isDone = isMealDone(meal, idx);
                    const mealName = (meal.nombre || "").trim() || `Comida ${idx + 1}`;
                    const hora = meal.hora || "";
                    const preview = meal.opcion1 ? stripSmaeTag(meal.opcion1).split("\n")[0].substring(0, 55) : "";

                    return (
                      <div
                        key={meal.id || idx}
                        className={`flex items-center gap-3 px-4 py-3.5 transition-colors ${
                          isSelected
                            ? "bg-[#F0F7FF]/80 border-l-4 border-l-[var(--brand-primary)]"
                            : isDone
                            ? "bg-emerald-50/20 hover:bg-emerald-50/40"
                            : "hover:bg-[#F8FAFC]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => toggleComidaDone(meal, idx, e)}
                          title={isDone ? "Comida cumplida (clic para desmarcar)" : "Marcar como comida realizada"}
                          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                            isDone
                              ? "bg-emerald-500 text-white shadow-xs"
                              : "bg-[#F3F6FA] hover:bg-emerald-50 text-[#94A3B8] hover:text-emerald-600"
                          }`}
                        >
                          <Check size={16} className="stroke-[3]" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedMeal(idx)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            {hora && <span className="text-[11px] font-mono text-[#6B7A8D]">{hora}</span>}
                            <span className={`text-xs font-bold uppercase tracking-wider ${isDone ? "text-emerald-700" : isSelected ? "text-[var(--brand-primary)]" : "text-[#0B1929]"}`}>
                              {mealName}
                            </span>
                          </div>
                          {preview && preview !== mealName && (
                            <p className="text-xs text-[#6B7A8D] truncate mt-0.5">{preview}</p>
                          )}
                        </button>

                        {meal.calorias > 0 && (
                          <span className="text-xs flux-num font-bold text-[#6B7A8D] bg-[#F3F6FA] px-2.5 py-1 rounded-lg shrink-0 whitespace-nowrap">
                            {meal.calorias} <span className="text-[10px] font-medium">kcal</span>
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Panel Derecho (7 cols): Detalle completo, Opciones A/B/C y Receta */}
          <div className="col-span-7 sticky top-20">
            {desktopSelectedMeal ? (
              <div className="flux-card rounded-2xl p-6 space-y-5">
                {(() => {
                  const idx = desktopMealIdx;
                  const meal = desktopSelectedMeal;
                  const isDone = isMealDone(meal, idx);
                  const mealName = (meal.nombre || "").trim() || `Comida ${idx + 1}`;
                  const hora = meal.hora || "";

                  return (
                    <>
                      <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#F0F4FA]">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono uppercase tracking-widest text-[var(--brand-primary)] font-bold">
                              Tiempo de comida #{idx + 1}
                            </span>
                            {hora && (
                              <span className="text-xs font-mono text-[#6B7A8D] bg-[#F7F9FC] px-2 py-0.5 rounded-md border border-[#E2E8F0]">
                                {hora}
                              </span>
                            )}
                          </div>
                          <h2 className="text-2xl font-bold text-[#0B1929] mt-1" style={{ fontFamily: "DM Sans" }}>
                            {mealName}
                          </h2>
                          {meal.calorias > 0 && (
                            <p className="text-xs font-mono text-orange-600 font-semibold mt-1 inline-flex items-center gap-1">
                              <Flame size={13} /> {meal.calorias} kcal estimadas
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => toggleComidaDone(meal, idx, e)}
                          className={`h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all shrink-0 cursor-pointer ${
                            isDone
                              ? "bg-emerald-500 text-white shadow-sm hover:bg-emerald-600"
                              : "bg-[#F0F4FA] text-[#0B1929] hover:bg-emerald-50 hover:text-emerald-700 border border-[#E2E8F0]"
                          }`}
                        >
                          <Check size={16} className="stroke-[3]" />
                          <span>{isDone ? "Comida cumplida" : "Marcar cumplida"}</span>
                        </button>
                      </div>

                      {renderMealOptionsAndRecipe(meal, idx, false)}
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-[#E2E8F0] p-10 text-center text-sm text-[#6B7A8D]">
                Selecciona un día con comidas registradas para ver su menú y opciones.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Modal de Lista de Compras del Súper ── */}
      {showGrocery && (
        <Suspense fallback={null}>
          <GroceryListModal
            dias={dias}
            onClose={() => setShowGrocery(false)}
            clienteNombre={clienteNombre}
            semanaActualCiclo={semanaActualCiclo}
          />
        </Suspense>
      )}
    </div>
  );
}

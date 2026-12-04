import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from "react";
import ReactCrop, { centerCrop, makeAspectCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { ListSkeleton } from "../ui/Skeleton";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { SortableItem } from "../SortableItem";
import { RefreshCw, ChevronDown, Trash2, Calendar, Activity, CheckCircle2, AlertCircle, ShieldAlert, AlertTriangle, Save, Edit2, Plus, Search, FileText, Download, Lock, X, Utensils, Dumbbell, BarChart2, Camera, Image as ImageIcon, Bookmark, Calculator, ArrowLeft, ArrowRight, ArrowUp, User, Check, ClipboardList, RotateCcw, MessageCircle, Copy, TrendingUp, Sparkles, Flame, Target, Droplets, Pill, Clock, Loader2, ListOrdered, Trophy, Link2, Unlink2, SlidersHorizontal, Timer, Footprints } from "lucide-react";
import { EjercicioSelector } from "./EjercicioSelector";
import { GRUPO_LABELS, normalizeMuscleGroup } from "../../lib/constants";
import { ConfirmModal } from "../ui/ConfirmModal";
import { CustomSelect } from "../ui/CustomSelect";
import { generateNutriPDF, generateRutinaPDF } from "../../utils/pdf";
import { dbPeek, dbGet, dbGetFresh, dbPost, dbPatch, dbDel, dbUpsert, storageUpload, updateQueryCache, invalidateCache } from "../../lib/supabase";
import {
  fetchClientExerciseHistoryData,
  fetchPagedProgresoRows,
  lookupExerciseHistory,
  migrateClonedExerciseWithProgress,
  normalizeSeriesDetalle,
  seriesDetalleToForm,
  seriesFormToDb,
  convertWeightToInput,
  convertInputWeightToKg,
  hasCustomSeriesBreakdown,
  SERIES_TYPES,
  normalizeSeriesType,
  getSeriesVisualLabels,
  countEffectiveSeries,
  computeWeeklyMuscleVolume,
  parseRecommendedVolumeRange,
  normalizeSupersetBlocks,
  computeSupersetMetadata,
  formatRestLabel,
} from "../../utils/routineHelpers";
import { formatShortName, getCurrentCycleWeekInfo } from "../../utils/helpers";
import { useBrand } from "../BrandContext";
import { useBackButton } from "../../lib/backButtonHandler";
import { CachedImage } from "../../lib/mediaCache";
import { calcEdadFromBirthdate, normalizeSexo, enrichMetrica, linkMetricasToCiclos, generateSmartMacroPrescription, generateSmartTrainingPrescription } from "../../lib/bodyComposition";
import { extractCycleStepGoal, withCycleStepGoal, DEFAULT_STEP_GOAL } from "../../lib/steps";
import { peekClinicalRecord, fetchClinicalRecord, saveClinicalRecord, hasAnamnesisData, EMPTY_ANAMNESIS } from "../../lib/clinicalRecord";
import { parseMealOptions, parseMealOptionsStructured, formatMealOptions, formatMealOptionsKeepSmae, parseDiaMetadata, formatDiaMetadata } from "../../lib/mealOptions";
import { SMAE_GROUPS, SMAE_GROUPS_MAP, SMAE_FOODS_BY_GROUP, calculateSmaeTotals, autoDistributeSmaeFromMacros, serializeSmaeMap, parseSmaeString, formatScaledSmaePortion, estimateMealSmaeMap, estimateDaySmaeUsage, suggestMealSmaeSplit, extractSmaeMapFromMealText, embedSmaeMapInMealText, embedMealIngredientsInText, extractMealIngredientsFromText } from "../../lib/smaeData";
import { optimizeMealWithAi, generateMealFromPantryWithAi, generateDishFromIngredientsWithAi, generateBatchDishesFromIngredientsWithAi, auditFullDayWithAi, auditTrainingDayWithAi, computeDualSummarySourceHash, buildFallbackDualSummaries, syncDualDomainSummariesInBackground } from "../../lib/clinicalAi";
import { buscarIngredientes, CATEGORIAS_INGREDIENTES, INGREDIENTES_CATALOGO, getIngredientesCatalog, formatIngredientSmaePortion, evaluateIngredientForPatient, resolveDishStructuredIngredients, computeSmaeFromIngredientItems } from "../../lib/ingredientsCatalog";
import { searchDishPhotoInCatalog, registerDishPhotoInCatalog, CATALOGO_PLATILLOS_BASE, getPlatillosCatalog, CATEGORIAS_PLATILLOS, buscarPlatillosCatalogo } from "../../lib/foodPhotoCatalog";

import { ProgresoCliente } from "./ProgresoCliente";
import TemplatesManagerModal from "../ui/TemplatesManagerModal";
import MacroCalculatorModal from "../clinical/MacroCalculatorModal";
import ExpedienteClinicoModal from "../clinical/ExpedienteClinicoModal";
import NuevoExpedienteForms from "../clinical/NuevoExpedienteForms";
import ClinicalAiSummaryCard from "../clinical/ClinicalAiSummaryCard";
import ProgresoHistoricoModal from "./ProgresoHistoricoModal";
import UpgradeModal from "../ui/UpgradeModal";
import {
  resolvePlantillasCreatorId,
  serializeDiaForTemplate,
  serializeRutinaForTemplate,
  stripWeightsFromTemplateExercise,
  upsertUserTemplate,
} from "../../lib/plantillasStore";

const sanitizeWhatsAppPhone = (phone) => {
  if (!phone) return "";
  let clean = String(phone).replace(/\D/g, "");
  if (clean.length === 10) clean = "52" + clean;
  return clean;
};


const HORAS_ESTANDAR_AM_PM = [
  "05:00 AM", "05:30 AM", "06:00 AM", "06:30 AM", "07:00 AM", "07:30 AM",
  "08:00 AM", "08:30 AM", "09:00 AM", "09:30 AM", "10:00 AM", "10:30 AM",
  "11:00 AM", "11:30 AM", "12:00 PM", "12:30 PM", "01:00 PM", "01:30 PM",
  "02:00 PM", "02:30 PM", "03:00 PM", "03:30 PM", "04:00 PM", "04:30 PM",
  "05:00 PM", "05:30 PM", "06:00 PM", "06:30 PM", "07:00 PM", "07:30 PM",
  "08:00 PM", "08:30 PM", "09:00 PM", "09:30 PM", "10:00 PM", "10:30 PM",
  "11:00 PM", "11:30 PM", "12:00 AM"
];

const isOfflineError = (e) => {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (!e) return false;
  const m = (e.message || String(e)).toLowerCase();
  return m.includes("offline") || m.includes("failed to fetch") || m.includes("network") || m.includes("aborted");
};

// ── Helpers de Tiempos y Ciclos ──
const fmtDate = (d) => {
  if (!d) return "";
  try {
    return new Date(d + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" });
  } catch {
    return d;
  }
};

const toDateStr = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const addDaysToDate = (dateStr, days) => {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() + Number(days));
  return toDateStr(d);
};

const diffDaysBetween = (startStr, endStr) => {
  if (!startStr || !endStr) return 0;
  const d1 = new Date(startStr + "T12:00:00");
  const d2 = new Date(endStr + "T12:00:00");
  const diff = d2.getTime() - d1.getTime();
  return Math.round(diff / (1000 * 60 * 60 * 24)) + 1;
};

const parseCycleData = (cycle, fallbackServicios = { nutricion: true, entrenamiento: true }) => {
  if (!cycle) {
    return {
      nombreBase: "Plan",
      semanas: 4,
      dias: 28,
      servicios: fallbackServicios,
      enfoque: ""
    };
  }
  const parts = (cycle.nombre || "").split("|");
  const nombreBase = parts[0] || "Plan";
  const semanas = parseInt(parts[1], 10) || 4;
  let servicios = { ...fallbackServicios };
  if (parts[2]) {
    const sList = parts[2].split(",");
    servicios = {
      nutricion: sList.includes("nutri"),
      entrenamiento: sList.includes("entreno")
    };
  }
  const dias = parseInt(parts[3], 10) || (semanas * 7);
  const enfoque = (parts[4] || "").trim();

  return { nombreBase, semanas, dias, servicios, enfoque };
};

export function ProgramarCliente({ clientes, selected, setSelected, onBackToList, onEditClient = null, setMsg, biblioteca, isMiPlan, miPlanEyebrow = "Mi Seguimiento", profileId, templateWorkspace = null }) {
  const brand = useBrand();
  const isTemplateMode = Boolean(templateWorkspace);
  const templateType = templateWorkspace?.type || "nutri";
  const catalogRef = useRef(null);
  const [tplMeta, setTplMeta] = useState(() => ({
    id: templateWorkspace?.template?.id || "",
    nombre: templateWorkspace?.template?.nombre || "",
    tags: templateWorkspace?.template?.tags || "",
    smaeDistribution:
      templateWorkspace?.template?.smaeDistribution ||
      templateWorkspace?.template?.macros?.smaeDistribution ||
      {},
  }));
  const [subtab, setSubtab] = useState(() => {
    if (templateWorkspace) {
      return templateWorkspace.type === "rutina" ? "deporte" : "nutri";
    }
    const s = sessionStorage.getItem("flux_programar_subtab");
    return s ? s : "progreso";
  });

  useEffect(() => {
    if (isTemplateMode) return;
    if (subtab) sessionStorage.setItem("flux_programar_subtab", subtab);
  }, [subtab, isTemplateMode]);

  const [searchProg, setSearchProg] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);

  const _peekCiclos = !isTemplateMode && selected?.id ? dbPeek(`ciclos?cliente_id=eq.${selected.id}&order=created_at.desc`) : null;
  const _peekActiveCiclo = Array.isArray(_peekCiclos) ? (_peekCiclos.find(c => c.activo) || _peekCiclos[0] || null) : null;
  const _peekFilter = _peekActiveCiclo ? `ciclo_id=eq.${_peekActiveCiclo.id}` : `ciclo_id=is.null`;
  const _peekNs = !isTemplateMode && selected?.id ? dbPeek(`nutricion?cliente_id=eq.${selected.id}&${_peekFilter}`) : null;
  const _peekNutri = Array.isArray(_peekNs) && _peekNs.length ? _peekNs[0] : null;
  const _peekDs = !isTemplateMode && _peekNutri ? dbPeek(`nutricion_dias?nutricion_id=eq.${_peekNutri.id}&select=*,comidas(*)&order=orden.asc`) : null;
  const _peekRs = !isTemplateMode && selected?.id ? dbPeek(`rutinas?cliente_id=eq.${selected.id}&${_peekFilter}&select=*,ejercicios(*)&order=orden.asc`) : null;

  // ── Ciclos ──
  const [ciclos, setCiclos] = useState(() => (!isTemplateMode && Array.isArray(_peekCiclos)) ? _peekCiclos : []);
  const [cicloSel, setCicloSel] = useState(() => (!isTemplateMode ? _peekActiveCiclo : null));
  const isReadOnly = isTemplateMode ? false : Boolean(cicloSel && !cicloSel.activo);
  const [showPastCycles, setShowPastCycles] = useState(false);
  useEffect(() => { 
    if (isTemplateMode) return;
    if (cicloSel && !cicloSel.activo) setShowPastCycles(true); 
    if (cicloSel && selected?.id) sessionStorage.setItem(`flux_programar_ciclo_${selected.id}`, cicloSel.id);
  }, [cicloSel, selected?.id, isTemplateMode]); // ciclo seleccionado para ver/editar

  // ── Datos del ciclo seleccionado ──
  const [nutri, setNutri] = useState(() => (!isTemplateMode ? _peekNutri : null));
  const [dias, setDias] = useState(() => {
    if (isTemplateMode) {
      const seed = Date.now();
      return (templateWorkspace?.template?.dias || []).map((d, dIdx) => ({
        ...d,
        id: d.id || `tpl_dia_${seed}_${dIdx}`,
        dia: d.dia || `Día ${dIdx + 1}`,
        orden: d.orden ?? dIdx,
        comidas: (d.comidas || []).map((c, cIdx) => {
          const opts = Array.isArray(c.opciones) && c.opciones.length > 0 ? c.opciones : parseMealOptions(c);
          const { opcion1, opcion2 } = formatMealOptionsKeepSmae(opts, c);
          return {
            ...c,
            id: c.id || `tpl_com_${seed}_${dIdx}_${cIdx}`,
            hora: c.hora || "",
            nombre: c.nombre || `Comida ${cIdx + 1}`,
            opcion1: opcion1 || c.opcion1 || "",
            opcion2: opcion2 || c.opcion2 || "",
            opciones: opts,
            orden: c.orden ?? cIdx,
          };
        }),
      }));
    }
    return Array.isArray(_peekDs)
      ? _peekDs.map(d => ({ ...d, comidas: (d.comidas || []).sort((a,b) => a.orden - b.orden) }))
      : [];
  });
  const [rutinas, setRutinas] = useState(() => {
    if (isTemplateMode) {
      const seed = Date.now();
      return (templateWorkspace?.template?.rutinas || []).map((r, rIdx) => ({
        ...r,
        id: r.id || `tpl_rut_${seed}_${rIdx}`,
        nombre: r.nombre || `Rutina ${rIdx + 1}`,
        orden: r.orden ?? rIdx,
        ejercicios: (r.ejercicios || []).map((e, eIdx) => ({
          ...e,
          id: e.id || `tpl_ej_${seed}_${rIdx}_${eIdx}`,
          orden: e.orden ?? eIdx,
        })),
      }));
    }
    return Array.isArray(_peekRs)
      ? _peekRs.map(r => ({ ...r, ejercicios: (r.ejercicios || []).sort((a,b) => a.orden - b.orden) }))
      : [];
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRutinaRef = useRef(false);
  const savingDiaRef = useRef(false);
  const [macros, setMacros] = useState(() => (
    isTemplateMode
      ? {
          calorias: templateWorkspace?.template?.macros?.calorias ?? "",
          proteina: templateWorkspace?.template?.macros?.proteina ?? "",
          carbohidratos: templateWorkspace?.template?.macros?.carbohidratos ?? "",
          grasas: templateWorkspace?.template?.macros?.grasas ?? "",
        }
      : {
          calorias: _peekNutri?.calorias || "",
          proteina: _peekNutri?.proteina || "",
          carbohidratos: _peekNutri?.carbohidratos || "",
          grasas: _peekNutri?.grasas || ""
        }
  ));
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planModalMode, setPlanModalMode] = useState("create"); // "create" | "edit"
  const [editingCycle, setEditingCycle] = useState(null);
  const [hasPatientData, setHasPatientData] = useState(false);
  const [checkingPatientData, setCheckingPatientData] = useState(false);
  const [planForm, setPlanForm] = useState(() => {
    const start = toDateStr(new Date());
    const dias = 28;
    const semanas = 4;
    const fin = addDaysToDate(start, dias - 1);
    return {
      fecha_inicio: start,
      semanas,
      dias,
      fecha_fin: fin,
      servicios: { nutricion: true, entrenamiento: true },
      enfoque: "",
      clonarAnterior: true,
      migrarMarcas: true,
    };
  });
  const [patientHistoryMarks, setPatientHistoryMarks] = useState({});
  const [loadingPatientHistory, setLoadingPatientHistory] = useState(false);
  const loadedHistoryClientRef = useRef(null);
  const [autoOpenCheckinTrigger, setAutoOpenCheckinTrigger] = useState(0);
  const [nutriView, setNutriView] = useState("programar"); // "programar" | "tracking"
  const [entrenoView, setEntrenoView] = useState("programar"); // "programar" | "tracking"
  const [visitedNutriTracking, setVisitedNutriTracking] = useState(false);
  const [visitedEntrenoTracking, setVisitedEntrenoTracking] = useState(false);

  useEffect(() => {
    if (nutriView === "tracking") setVisitedNutriTracking(true);
  }, [nutriView]);

  useEffect(() => {
    if (entrenoView === "tracking") setVisitedEntrenoTracking(true);
  }, [entrenoView]);

  const [isAuditingTrainingDay, setIsAuditingTrainingDay] = useState(false);
  const [trainingDayAuditResult, setTrainingDayAuditResult] = useState(null);

  useEffect(() => {
    setVisitedNutriTracking(false);
    setVisitedEntrenoTracking(false);
    setTrainingDayAuditResult(null);
  }, [selected?.id, cicloSel?.id]);
  const [showDiaModal, setShowDiaModal] = useState(false);
  const [editDia, setEditDia] = useState(null);
  const [diaForm, setDiaForm] = useState({ dia:"", orden:0, comidas:[], aguaLitros:"", suplementos:"", smaeMap:{} });
  const [smaePanelExpanded, setSmaePanelExpanded] = useState(false);
  const [aiOptimizingIndex, setAiOptimizingIndex] = useState(null);
  const [isAuditingDay, setIsAuditingDay] = useState(false);
  const [dayAuditResult, setDayAuditResult] = useState(null);
  const [aiGeneratingDishIndex, setAiGeneratingDishIndex] = useState(null);
  const [ingredientSearchMap, setIngredientSearchMap] = useState({});
  const [ingredientCatMap, setIngredientCatMap] = useState({});
  const [ingredientEqMap, setIngredientEqMap] = useState({});
  const [dishCatalogOpenMap, setDishCatalogOpenMap] = useState({});
  const [dishCatalogSearchMap, setDishCatalogSearchMap] = useState({});
  const [dishCatalogCatMap, setDishCatalogCatMap] = useState({});

  const [aiGeneratingDishMap, setAiGeneratingDishMap] = useState({});
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState("general");
  const openPaywall = (feature = "general") => {
    setPaywallFeature(feature);
    setPaywallOpen(true);
  };

  const applyAutoMacrosToMealOption0 = (c, mealIdx, eqMapOverride = null) => {
    const names = c.ingredientesSeleccionados || [];
    const eqSource = c.ingredientesEq?.[0] || {};
    const items = names.map((ingNombre) => ({
      nombre: ingNombre,
      eq: Number(
        eqSource[ingNombre] ??
          eqMapOverride?.[`${mealIdx}_0_${ingNombre}`] ??
          ingredientEqMap[`${mealIdx}_0_${ingNombre}`] ??
          1
      ),
    }));
    const computed = computeSmaeFromIngredientItems(items);
    c.smaeMap = computed.smaeMap;
    c.calorias = computed.totalKcal;
    c.proteina = computed.totalProt;
    c.carbohidratos = computed.totalCarbs;
    c.grasas = computed.totalGrasas;
    return computed;
  };

  const handleSelectDishFromCatalog = (mealIdx, dish, optIdx = 0) => {
    const optKey = `${mealIdx}_${optIdx}`;
    const resolvedIngs = resolveDishStructuredIngredients(dish);
    const ingNames = resolvedIngs.map((it) => it.nombre);
    const eqForOpt = {};
    const eqUpdates = {};
    resolvedIngs.forEach((it) => {
      eqForOpt[it.nombre] = it.eq;
      eqUpdates[`${mealIdx}_${optIdx}_${it.nombre}`] = it.eq;
    });
    setIngredientEqMap((prev) => ({ ...prev, ...eqUpdates }));

    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      const recipeText = dish.texto ? (dish.nombre && !dish.texto.startsWith(dish.nombre) ? `${dish.nombre}\n\n${dish.texto}` : dish.texto) : "";
      const opts = [...(c.opciones && c.opciones.length > 0 ? c.opciones : [c.opcion1 || ""])];
      while (opts.length <= optIdx) opts.push("");
      opts[optIdx] = recipeText;
      c.opciones = opts;

      c.opcionesIngredientes = {
        ...(c.opcionesIngredientes || {}),
        [optIdx]: ingNames,
      };
      c.ingredientesEq = {
        ...(c.ingredientesEq || {}),
        [optIdx]: eqForOpt,
      };
      c.opcionesPendienteIa = {
        ...(c.opcionesPendienteIa || {}),
        [optIdx]: !recipeText.trim(),
      };
      c.opcionesIdea = {
        ...(c.opcionesIdea || {}),
        [optIdx]: dish.nombre || "",
      };
      c.opcionesPlatilloBase = {
        ...(c.opcionesPlatilloBase || {}),
        [optIdx]: {
          nombre: dish.nombre || "",
          texto: recipeText || dish.texto || "",
          baseNames: ingNames,
        },
      };

      if (optIdx === 0) {
        c.ingredientesSeleccionados = ingNames;
        c.opcion1 = recipeText;
        if (dish.foto_url) c.foto_url = dish.foto_url;
        const computed = computeSmaeFromIngredientItems(resolvedIngs);
        c.smaeMap = computed.smaeMap;
        c.calorias = computed.totalKcal > 0 ? computed.totalKcal : (dish.calorias || 0);
        c.proteina = computed.totalKcal > 0 ? computed.totalProt : (dish.proteina || 0);
        c.carbohidratos = computed.totalKcal > 0 ? computed.totalCarbs : (dish.carbohidratos || 0);
        c.grasas = computed.totalKcal > 0 ? computed.totalGrasas : (dish.grasas || 0);
        c.modoEdicion = "manual";
      }
      c.opcionesModoEdicion = {
        ...(c.opcionesModoEdicion || {}),
        [optIdx]: "manual",
      };
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
    setDishCatalogOpenMap((prev) => ({ ...prev, [optKey]: false, [mealIdx]: false }));
    const optLetter = String.fromCharCode(65 + optIdx);
    setMsg(
      <div className="flex items-center gap-1.5 text-purple-700">
        <Sparkles className="w-4 h-4 text-purple-600" />
        <span>Platillo "{dish.nombre}" cargado con sus alimentos SMAE en Opción {optLetter}.</span>
      </div>
    );
  };

  const toggleIngrediente = (mealIdx, ingredienteNombre, optIdx = 0) => {
    const eqKey = `${mealIdx}_${optIdx}_${ingredienteNombre}`;
    setIngredientEqMap((prev) => ({ ...prev, [eqKey]: prev[eqKey] || 1 }));
    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      const currentList =
        optIdx === 0
          ? c.ingredientesSeleccionados || []
          : c.opcionesIngredientes?.[optIdx] || [];
      const list = [...currentList];
      const exists = list.includes(ingredienteNombre);
      const nextList = exists
        ? list.filter((x) => x !== ingredienteNombre)
        : [...list, ingredienteNombre];

      if (optIdx === 0) c.ingredientesSeleccionados = nextList;
      c.opcionesIngredientes = { ...(c.opcionesIngredientes || {}), [optIdx]: nextList };
      const prevOptEq = { ...(c.ingredientesEq?.[optIdx] || {}) };
      if (!exists && !prevOptEq[ingredienteNombre]) {
        prevOptEq[ingredienteNombre] = Number(ingredientEqMap[eqKey]) || 1;
      }
      c.ingredientesEq = { ...(c.ingredientesEq || {}), [optIdx]: prevOptEq };
      c.opcionesPendienteIa = { ...(c.opcionesPendienteIa || {}), [optIdx]: true };

      if (nextList.length === 0 && c.opcionesPlatilloBase?.[optIdx]) {
        const nextBase = { ...(c.opcionesPlatilloBase || {}) };
        delete nextBase[optIdx];
        c.opcionesPlatilloBase = nextBase;
      }
      if (optIdx === 0) {
        applyAutoMacrosToMealOption0(c, mealIdx);
      }
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
  };

  const clearIngredientes = (mealIdx, optIdx = 0) => {
    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      const opts = [...(c.opciones && c.opciones.length > 0 ? c.opciones : [c.opcion1 || ""])];
      if (opts[optIdx] !== undefined) opts[optIdx] = "";
      c.opciones = opts;
      if (optIdx === 0) {
        c.opcion1 = "";
        c.ingredientesSeleccionados = [];
        c.smaeMap = {};
        c.calorias = 0;
        c.proteina = 0;
        c.carbohidratos = 0;
        c.grasas = 0;
      }
      c.opcionesIngredientes = {
        ...(c.opcionesIngredientes || {}),
        [optIdx]: [],
      };
      c.ingredientesEq = {
        ...(c.ingredientesEq || {}),
        [optIdx]: {},
      };
      c.opcionesPendienteIa = {
        ...(c.opcionesPendienteIa || {}),
        [optIdx]: true,
      };
      if (c.opcionesPlatilloBase?.[optIdx]) {
        const nextBase = { ...(c.opcionesPlatilloBase || {}) };
        delete nextBase[optIdx];
        c.opcionesPlatilloBase = nextBase;
      }
      if (c.opcionesIdea?.[optIdx]) {
        const nextIdea = { ...(c.opcionesIdea || {}) };
        delete nextIdea[optIdx];
        c.opcionesIdea = nextIdea;
      }
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
  };

  const setMealOptionIdea = (mealIdx, optIdx, idea) => {
    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      c.opcionesIdea = {
        ...(c.opcionesIdea || {}),
        [optIdx]: idea,
      };
      c.opcionesPendienteIa = {
        ...(c.opcionesPendienteIa || {}),
        [optIdx]: true,
      };
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
  };

  const setMealOptionMode = (mealIdx, optIdx, mode) => {
    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      if (optIdx === 0) {
        c.modoEdicion = mode;
      }
      c.opcionesModoEdicion = {
        ...(c.opcionesModoEdicion || {}),
        [optIdx]: mode,
      };
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
  };

  const adjustIngredientEq = (mealIdx, optIdx, ingNombre, delta) => {
    const key = `${mealIdx}_${optIdx}_${ingNombre}`;
    const meal = diaForm.comidas?.[mealIdx];
    const rawCur = meal?.ingredientesEq?.[optIdx]?.[ingNombre] ?? ingredientEqMap[key] ?? 1;
    const cur = parseFloat(rawCur);
    const base = !isNaN(cur) && cur > 0 ? cur : 1;
    const next = Math.max(0.1, Math.min(20, Math.round((base + delta) * 100) / 100));
    setIngredientEqMap((prev) => ({ ...prev, [key]: next }));

    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      const prevOptEq = { ...(c.ingredientesEq?.[optIdx] || {}) };
      prevOptEq[ingNombre] = next;
      c.ingredientesEq = { ...(c.ingredientesEq || {}), [optIdx]: prevOptEq };
      c.opcionesPendienteIa = { ...(c.opcionesPendienteIa || {}), [optIdx]: true };
      if (optIdx === 0) {
        applyAutoMacrosToMealOption0(c, mealIdx, { [key]: next });
      }
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
  };

  const setIngredientEqDirect = (mealIdx, optIdx, ingNombre, rawVal) => {
    const key = `${mealIdx}_${optIdx}_${ingNombre}`;
    setIngredientEqMap((prev) => ({ ...prev, [key]: rawVal }));
    const parsed = parseFloat(rawVal);
    const numericForCalc = !isNaN(parsed) && parsed > 0
      ? Math.max(0.1, Math.min(20, Math.round(parsed * 100) / 100))
      : null;

    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      const prevOptEq = { ...(c.ingredientesEq?.[optIdx] || {}) };
      prevOptEq[ingNombre] = rawVal;
      c.ingredientesEq = { ...(c.ingredientesEq || {}), [optIdx]: prevOptEq };
      c.opcionesPendienteIa = { ...(c.opcionesPendienteIa || {}), [optIdx]: true };
      if (optIdx === 0 && numericForCalc !== null) {
        applyAutoMacrosToMealOption0(c, mealIdx, { [key]: numericForCalc });
      }
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
  };

  const commitIngredientEqDirect = (mealIdx, optIdx, ingNombre, rawVal) => {
    const key = `${mealIdx}_${optIdx}_${ingNombre}`;
    const parsed = parseFloat(rawVal);
    const normalized = !isNaN(parsed) && parsed > 0
      ? Math.max(0.1, Math.min(20, Math.round(parsed * 100) / 100))
      : 0.5;
    setIngredientEqMap((prev) => ({ ...prev, [key]: normalized }));

    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      const prevOptEq = { ...(c.ingredientesEq?.[optIdx] || {}) };
      prevOptEq[ingNombre] = normalized;
      c.ingredientesEq = { ...(c.ingredientesEq || {}), [optIdx]: prevOptEq };
      c.opcionesPendienteIa = { ...(c.opcionesPendienteIa || {}), [optIdx]: true };
      if (optIdx === 0) {
        applyAutoMacrosToMealOption0(c, mealIdx, { [key]: normalized });
      }
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });
  };

  const getScaledSelectedIngredients = (mealIdx, optIdx = 0) => {
    const meal = diaForm.comidas?.[mealIdx];
    const items =
      optIdx === 0
        ? meal?.ingredientesSeleccionados || []
        : meal?.opcionesIngredientes?.[optIdx] || [];
    const eqSource = meal?.ingredientesEq?.[optIdx] || {};
    const structuredItems = items.map((ingNombre) => ({
      nombre: ingNombre,
      eq: eqSource[ingNombre] ?? ingredientEqMap[`${mealIdx}_${optIdx}_${ingNombre}`] ?? 1,
    }));
    return computeSmaeFromIngredientItems(structuredItems);
  };

  const handleInsertIngredientsDirectly = (mealIdx, optIdx = 0) => {
    const { details, smaeMap, totalKcal, totalProt, totalCarbs, totalGrasas } =
      getScaledSelectedIngredients(mealIdx, optIdx);
    if (details.length === 0) return;

    setDiaForm((p) => {
      const cs = [...p.comidas];
      const c = { ...cs[mealIdx] };
      c.opcionesPendienteIa = {
        ...(c.opcionesPendienteIa || {}),
        [optIdx]: true,
      };
      if (optIdx === 0) {
        c.smaeMap = smaeMap;
        c.calorias = totalKcal;
        c.proteina = totalProt;
        c.carbohidratos = totalCarbs;
        c.grasas = totalGrasas;
        c.modoEdicion = "manual";
      }
      c.opcionesModoEdicion = {
        ...(c.opcionesModoEdicion || {}),
        [optIdx]: "manual",
      };
      cs[mealIdx] = c;
      return { ...p, comidas: cs };
    });

    const optLetter = String.fromCharCode(65 + optIdx);
    setMsg(
      <div className="flex items-center gap-1.5 text-emerald-700">
        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
        <span>{details.length} alimento(s) SMAE agregados al platillo ({optLetter}) · {totalKcal} kcal</span>
      </div>
    );
  };

  const handleGenerateDishFromIngredients = async (mealIdx, optIdx = 0) => {
    if (isEstandar) {
      openPaywall("ia");
      return;
    }
    const meal = diaForm.comidas[mealIdx];
    const items = optIdx === 0
      ? (meal?.ingredientesSeleccionados || [])
      : (meal?.opcionesIngredientes?.[optIdx] || []);
    if (items.length === 0) {
      alert("Selecciona al menos 2 ingredientes marcando sus casillas para generar un platillo.");
      return;
    }
    const scaledPack = getScaledSelectedIngredients(mealIdx, optIdx);
    const scaledIngredientStrings = scaledPack.details.map((d) => d.label || d.nombre);
    const optKey = `${mealIdx}_${optIdx}`;
    setAiGeneratingDishMap(prev => ({ ...prev, [optKey]: true }));
    setAiGeneratingDishIndex(mealIdx);
    try {
      const nextSmaeMap = {};
      scaledPack.details.forEach((d) => {
        if (d.smaeGroup && d.smaeGroup !== "libres" && d.smaeGroup !== "libre" && d.equivalents > 0) {
          nextSmaeMap[d.smaeGroup] = Math.round(((Number(nextSmaeMap[d.smaeGroup]) || 0) + d.equivalents) * 10) / 10;
        }
      });
      const smaeTotals = calculateSmaeTotals(nextSmaeMap);

      // Las calorías y macros nacen 100% de los equivalentes SMAE seleccionados por literatura
      const targetKcal = smaeTotals.kcal > 0 ? smaeTotals.kcal : (scaledPack.totalKcal || 500);
      const pMeta = smaeTotals.kcal > 0 ? smaeTotals.proteina : (scaledPack.totalProt || Math.round((targetKcal * 0.30) / 4));
      const cMeta = smaeTotals.kcal > 0 ? smaeTotals.carbohidratos : (scaledPack.totalCarbs || Math.round((targetKcal * 0.45) / 4));
      const fMeta = smaeTotals.kcal > 0 ? smaeTotals.grasas : (scaledPack.totalGrasas || Math.round((targetKcal * 0.25) / 9));

      const res = await generateDishFromIngredientsWithAi({
        ingredientes: scaledIngredientStrings,
        cliente: selected,
        clinicalRec,
        targetMacros: { calorias: targetKcal, proteina: pMeta, carbohidratos: cMeta, grasas: fMeta },
      });

      let autoPhoto = meal.foto_url;
      if (optIdx === 0 && !autoPhoto && res?.titulo) {
        try {
          const match = await searchDishPhotoInCatalog(res.titulo, [res.titulo, ...items]);
          if (match?.foto_url) {
            autoPhoto = match.foto_url;
          }
        } catch {}
      }

      const optLetter = String.fromCharCode(65 + optIdx);
      const dishText = res.titulo && res.texto && !res.texto.startsWith(res.titulo)
        ? `${res.titulo}\n\n${res.texto}`
        : (res.texto || res.titulo || "");

      setDiaForm(p => {
        const cs = [...p.comidas];
        const c = { ...cs[mealIdx] };
        const opts = [...(c.opciones && c.opciones.length > 0 ? c.opciones : [c.opcion1 || ""])];
        while (opts.length <= optIdx) opts.push("");
        opts[optIdx] = dishText;
        c.opciones = opts;
        const { opcion1, opcion2 } = formatMealOptions(opts);
        c.opcion1 = opcion1;
        c.opcion2 = opcion2;
        if (optIdx === 0) {
          if (autoPhoto) c.foto_url = autoPhoto;

          // Conservar 1:1 los equivalentes SMAE seleccionados y sus macros oficiales de literatura
          c.smaeMap = nextSmaeMap;
          c.calorias = targetKcal;
          c.proteina = pMeta;
          c.carbohidratos = cMeta;
          c.grasas = fMeta;

          c.modoEdicion = "manual";
        }
        c.opcionesModoEdicion = {
          ...(c.opcionesModoEdicion || {}),
          [optIdx]: "manual",
        };
        cs[mealIdx] = c;
        return { ...p, comidas: cs };
      });

      setMsg(
        <div className="flex items-center gap-1.5 text-purple-700">
          <Sparkles className="w-4 h-4 text-purple-600" />
          <span>{`¡Platillo generado con IA para la Opción ${optLetter}!`}</span>
        </div>
      );
    } catch (err) {
      alert("No se pudo generar el platillo con IA: " + (err?.message || "Error"));
    } finally {
      setAiGeneratingDishMap(prev => ({ ...prev, [optKey]: false }));
      setAiGeneratingDishIndex(null);
    }
  };
  const [photoCatalogModal, setPhotoCatalogModal] = useState(null);
  const [catalogCategory, setCatalogCategory] = useState("Todos");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [showRutinaModal, setShowRutinaModal] = useState(false);
  const [editRutina, setEditRutina] = useState(null);
  const [rutinaForm, setRutinaForm] = useState({ nombre:"", ejercicios:[] });
  const [activeAltSlot, setActiveAltSlot] = useState(null);
  const [templateModal, setTemplateModal] = useState(null); // 'nutri' | 'rutina' | null
  const [activeTemplateEditor, setActiveTemplateEditor] = useState(null); // { type: 'nutri' | 'rutina', template }
  const [tplSmaeExpanded, setTplSmaeExpanded] = useState(false);
  const [tplSmaeManual, setTplSmaeManual] = useState(false);
  const [tplSmaeDrafts, setTplSmaeDrafts] = useState({});
  const tplSyncTimerRef = useRef(null);
  const pendingTemplateSnapshotRef = useRef(null);

  const buildTemplateSnapshot = useCallback((overrides = {}) => {
    if (!isTemplateMode) return null;
    const mergedMeta = overrides.meta ?? tplMeta;
    const mergedMacros = overrides.macros ?? macros;
    const mergedDias = overrides.dias ?? dias;
    const mergedRutinas = overrides.rutinas ?? rutinas;
    const baseTpl = templateWorkspace?.template || {};
    const smaeMapClean = {};
    Object.entries(mergedMeta?.smaeDistribution || {}).forEach(([k, v]) => {
      const n = Number(v) || 0;
      if (n > 0) smaeMapClean[k] = n;
    });
    return {
      ...baseTpl,
      id: mergedMeta?.id || baseTpl.id,
      type: templateType,
      nombre: mergedMeta?.nombre ?? baseTpl.nombre ?? "",
      tags: mergedMeta?.tags ?? baseTpl.tags ?? "",
      smaeDistribution: smaeMapClean,
      ...(templateType === "nutri"
        ? {
            macros: {
              calorias: Number(mergedMacros?.calorias) || 0,
              proteina: Number(mergedMacros?.proteina) || 0,
              carbohidratos: Number(mergedMacros?.carbohidratos) || 0,
              grasas: Number(mergedMacros?.grasas) || 0,
              ...(Object.keys(smaeMapClean).length > 0 ? { smaeDistribution: smaeMapClean } : {}),
            },
            dias: (mergedDias || []).map((d, dIdx) => serializeDiaForTemplate(d, dIdx)),
          }
        : {
            rutinas: (mergedRutinas || []).map((r, rIdx) =>
              serializeRutinaForTemplate(r, rIdx, null)
            ),
          }),
    };
  }, [isTemplateMode, templateType, templateWorkspace?.template, tplMeta, macros, dias, rutinas]);

  const syncTemplateSnapshot = useCallback((overrides = {}, { debounce = false } = {}) => {
    if (!isTemplateMode || !templateWorkspace?.onChangeTemplate) return;
    const snapshot = buildTemplateSnapshot(overrides);
    if (!snapshot) return;
    if (debounce) {
      pendingTemplateSnapshotRef.current = snapshot;
      if (tplSyncTimerRef.current) clearTimeout(tplSyncTimerRef.current);
      tplSyncTimerRef.current = setTimeout(() => {
        const pending = pendingTemplateSnapshotRef.current;
        pendingTemplateSnapshotRef.current = null;
        if (pending) templateWorkspace.onChangeTemplate(pending);
      }, 450);
    } else {
      if (tplSyncTimerRef.current) clearTimeout(tplSyncTimerRef.current);
      pendingTemplateSnapshotRef.current = null;
      templateWorkspace.onChangeTemplate(snapshot);
    }
  }, [isTemplateMode, templateWorkspace, buildTemplateSnapshot]);

  const flushTemplateSync = useCallback(() => {
    if (!isTemplateMode || !templateWorkspace?.onChangeTemplate) return;
    if (tplSyncTimerRef.current) {
      clearTimeout(tplSyncTimerRef.current);
      tplSyncTimerRef.current = null;
    }
    const pending = pendingTemplateSnapshotRef.current;
    pendingTemplateSnapshotRef.current = null;
    if (pending) {
      templateWorkspace.onChangeTemplate(pending);
    }
  }, [isTemplateMode, templateWorkspace]);

  useEffect(() => {
    return () => {
      if (tplSyncTimerRef.current) {
        clearTimeout(tplSyncTimerRef.current);
        tplSyncTimerRef.current = null;
      }
      if (pendingTemplateSnapshotRef.current && templateWorkspace?.onChangeTemplate) {
        const pending = pendingTemplateSnapshotRef.current;
        pendingTemplateSnapshotRef.current = null;
        templateWorkspace.onChangeTemplate(pending);
      }
    };
  }, [templateWorkspace]);

  const tplCurKcal = Number(macros.calorias) || 0;
  const tplCurP = Number(macros.proteina) || 0;
  const tplCurC = Number(macros.carbohidratos) || 0;
  const tplCurG = Number(macros.grasas) || 0;
  const tplCalcKcalFromMacros = Math.round(tplCurP * 4 + tplCurC * 4 + tplCurG * 9);
  const tplPPct = tplCalcKcalFromMacros > 0 ? Math.round(((tplCurP * 4) / tplCalcKcalFromMacros) * 100) : 0;
  const tplCPct = tplCalcKcalFromMacros > 0 ? Math.round(((tplCurC * 4) / tplCalcKcalFromMacros) * 100) : 0;
  const tplGPct = tplCalcKcalFromMacros > 0 ? Math.max(0, 100 - tplPPct - tplCPct) : 0;
  const tplPctSum = tplCalcKcalFromMacros > 0 ? tplPPct + tplCPct + tplGPct : 0;
  const tplSmaeMap = tplMeta.smaeDistribution || {};
  const tplSmaeTotals = isTemplateMode && templateType === "nutri" ? calculateSmaeTotals(tplSmaeMap) : { totalEquivalentes: 0, kcal: 0, proteina: 0, carbohidratos: 0, grasas: 0 };

  const syncAutoSmaeForMacros = (nextMacros, { debounce = false, forceSync = false } = {}) => {
    if (!forceSync && tplSmaeManual) {
      syncTemplateSnapshot({ macros: nextMacros }, { debounce });
      return;
    }
    const k = Number(nextMacros.calorias) || 0;
    const p = Number(nextMacros.proteina) || 0;
    const c = Number(nextMacros.carbohidratos) || 0;
    const g = Number(nextMacros.grasas) || 0;
    if (k > 0 && (p > 0 || c > 0 || g > 0)) {
      const autoDist = autoDistributeSmaeFromMacros({
        calorias: k,
        proteina: p,
        carbohidratos: c,
        grasas: g,
      });
      const nextMeta = { ...tplMeta, smaeDistribution: autoDist };
      setTplMeta(nextMeta);
      setTplSmaeDrafts({});
      syncTemplateSnapshot({ macros: nextMacros, meta: nextMeta }, { debounce });
    } else {
      syncTemplateSnapshot({ macros: nextMacros }, { debounce });
    }
  };

  const handleAdjustTplPct = (which, rawPct) => {
    const baseKcal = tplCurKcal > 0 ? tplCurKcal : 2000;
    const clamped = Math.max(5, Math.min(80, Math.round(Number(rawPct) || 0)));
    let p = tplPPct || 30;
    let c = tplCPct || 40;
    let g = tplGPct || 30;
    const rem = Math.max(0, 100 - clamped);
    if (which === "p") {
      p = clamped;
      const otherSum = c + g;
      if (otherSum > 0) {
        c = Math.round((c / otherSum) * rem);
        g = Math.max(0, rem - c);
      } else {
        c = Math.round(rem * 0.6);
        g = Math.max(0, rem - c);
      }
    } else if (which === "c") {
      c = clamped;
      const otherSum = p + g;
      if (otherSum > 0) {
        p = Math.round((p / otherSum) * rem);
        g = Math.max(0, rem - p);
      } else {
        p = Math.round(rem * 0.55);
        g = Math.max(0, rem - p);
      }
    } else {
      g = clamped;
      const otherSum = p + c;
      if (otherSum > 0) {
        p = Math.round((p / otherSum) * rem);
        c = Math.max(0, rem - p);
      } else {
        p = Math.round(rem * 0.45);
        c = Math.max(0, rem - p);
      }
    }
    const nextMacros = {
      calorias: baseKcal,
      proteina: Math.round((baseKcal * (p / 100)) / 4),
      carbohidratos: Math.round((baseKcal * (c / 100)) / 4),
      grasas: Math.round((baseKcal * (g / 100)) / 9),
    };
    setMacros(nextMacros);
    syncAutoSmaeForMacros(nextMacros, { debounce: true });
  };

  const updateTplMacroField = (field, rawVal) => {
    const cleanVal = rawVal === "" ? "" : Math.max(0, Math.round(Number(rawVal) || 0));
    let nextMacros = { ...macros, [field]: cleanVal };
    if (field === "calorias") {
      const k = Number(cleanVal) || 0;
      if (k > 0) {
        const pShare = tplCalcKcalFromMacros > 0 ? (tplPPct / 100) : 0.3;
        const cShare = tplCalcKcalFromMacros > 0 ? (tplCPct / 100) : 0.4;
        const gShare = tplCalcKcalFromMacros > 0 ? (tplGPct / 100) : 0.3;
        nextMacros = {
          calorias: k,
          proteina: Math.round((k * pShare) / 4),
          carbohidratos: Math.round((k * cShare) / 4),
          grasas: Math.round((k * gShare) / 9),
        };
      }
    } else {
      const p = Number(field === "proteina" ? cleanVal : nextMacros.proteina) || 0;
      const c = Number(field === "carbohidratos" ? cleanVal : nextMacros.carbohidratos) || 0;
      const g = Number(field === "grasas" ? cleanVal : nextMacros.grasas) || 0;
      const sum = Math.round(p * 4 + c * 4 + g * 9);
      if (sum > 0) {
        nextMacros.calorias = sum;
      }
    }
    setMacros(nextMacros);
    syncAutoSmaeForMacros(nextMacros, { debounce: true });
  };

  const updateTplSmaeQty = (groupId, delta) => {
    const prevQty = Number(tplSmaeMap[groupId]) || 0;
    const nextQty = Math.max(0, Math.round((prevQty + delta) * 2) / 2);
    const nextDist = { ...tplSmaeMap, [groupId]: nextQty };
    if (nextQty <= 0) delete nextDist[groupId];
    const nextMeta = { ...tplMeta, smaeDistribution: nextDist };
    setTplSmaeManual(true);
    setTplSmaeDrafts((prev) => {
      const copy = { ...prev };
      delete copy[groupId];
      return copy;
    });
    setTplMeta(nextMeta);
    syncTemplateSnapshot({ meta: nextMeta });
  };

  const setTplSmaeDirect = (groupId, rawVal) => {
    setTplSmaeDrafts((prev) => ({ ...prev, [groupId]: rawVal }));
    if (rawVal === "" || rawVal === "." || rawVal.endsWith(".")) return;
    const parsed = parseFloat(rawVal);
    if (isNaN(parsed) || parsed < 0) return;
    const nextQty = Math.max(0, Math.round(parsed * 10) / 10);
    const nextDist = { ...tplSmaeMap, [groupId]: nextQty };
    if (nextQty <= 0) delete nextDist[groupId];
    const nextMeta = { ...tplMeta, smaeDistribution: nextDist };
    setTplSmaeManual(true);
    setTplMeta(nextMeta);
    syncTemplateSnapshot({ meta: nextMeta }, { debounce: true });
  };

  const commitTplSmaeDraft = (groupId) => {
    const raw = tplSmaeDrafts[groupId];
    if (raw !== undefined) {
      const parsed = parseFloat(raw);
      const nextQty = !isNaN(parsed) && parsed > 0 ? Math.round(parsed * 10) / 10 : 0;
      const nextDist = { ...tplSmaeMap, [groupId]: nextQty };
      if (nextQty <= 0) delete nextDist[groupId];
      const nextMeta = { ...tplMeta, smaeDistribution: nextDist };
      setTplSmaeManual(true);
      setTplMeta(nextMeta);
      syncTemplateSnapshot({ meta: nextMeta });
      setTplSmaeDrafts((prev) => {
        const copy = { ...prev };
        delete copy[groupId];
        return copy;
      });
    } else {
      flushTemplateSync();
    }
  };

  const handleAutoDistributeTplSmae = () => {
    const targetK = tplCurKcal > 0 ? tplCurKcal : (tplCalcKcalFromMacros > 0 ? tplCalcKcalFromMacros : 2000);
    const targetP = tplCurP > 0 ? tplCurP : Math.round((targetK * 0.3) / 4);
    const targetC = tplCurC > 0 ? tplCurC : Math.round((targetK * 0.4) / 4);
    const targetG = tplCurG > 0 ? tplCurG : Math.round((targetK * 0.3) / 9);
    const nextMacros = tplCurKcal > 0 ? macros : { calorias: targetK, proteina: targetP, carbohidratos: targetC, grasas: targetG };
    setTplSmaeManual(false);
    if (tplCurKcal <= 0) setMacros(nextMacros);
    syncAutoSmaeForMacros(nextMacros, { forceSync: true });
  };

  const handleSyncMacrosFromSmae = () => {
    if (tplSmaeTotals.kcal <= 0) return;
    const nextMacros = {
      calorias: Math.round(tplSmaeTotals.kcal),
      proteina: Math.round(tplSmaeTotals.proteina),
      carbohidratos: Math.round(tplSmaeTotals.carbohidratos),
      grasas: Math.round(tplSmaeTotals.grasas),
    };
    setMacros(nextMacros);
    syncTemplateSnapshot({ macros: nextMacros });
  };

  const [showMacroCalc, setShowMacroCalc] = useState(false);
  const [showExpediente, setShowExpediente] = useState(false);
  const [metaPrescritaCollapsed, setMetaPrescritaCollapsed] = useState(true);
  const [metaEntrenoCollapsed, setMetaEntrenoCollapsed] = useState(true);
  const [allMetricas, setAllMetricas] = useState(() => {
    if (isTemplateMode) return [];
    const ms = selected?.id ? dbPeek(`metricas_progreso?cliente_id=eq.${selected.id}&order=fecha.desc`) : null;
    return Array.isArray(ms) ? ms.map(enrichMetrica) : [];
  });
  const [latestMetrica, setLatestMetrica] = useState(() => {
    if (isTemplateMode) return null;
    const ms = selected?.id ? dbPeek(`metricas_progreso?cliente_id=eq.${selected.id}&order=fecha.desc`) : null;
    return Array.isArray(ms) && ms.length > 0 ? enrichMetrica(ms[0]) : null;
  });
  const [clinicalLoaded, setClinicalLoaded] = useState(() => isTemplateMode);
  const [skipExpedienteForNow, setSkipExpedienteForNow] = useState(false);
  const [clinicalRec, setClinicalRec] = useState(() => {
    return !isTemplateMode && selected?.id ? peekClinicalRecord(selected.id) : null;
  });

  const biblioMap = useMemo(() => {
    const byId = new Map();
    const byName = new Map();
    (biblioteca || []).forEach((b) => {
      if (b?.id) byId.set(String(b.id), b);
      if (b?.nombre) byName.set(normalizeMuscleGroup(b.nombre), b);
    });
    return { byId, byName };
  }, [biblioteca]);

  const resolveCanonicalExercise = useCallback((e) => {
    if (!e) return e;
    const match = (e.biblioteca_id && biblioMap.byId.get(String(e.biblioteca_id))) ||
      (e.nombre && biblioMap.byName.get(normalizeMuscleGroup(e.nombre)));
    if (!match) return e;
    return {
      ...e,
      grupo_muscular: match.grupo_muscular || e.grupo_muscular,
      biblioteca_id: e.biblioteca_id || match.id || null,
      gif_url: e.gif_url || match.gif_url || "",
    };
  }, [biblioMap]);

  const cycleMetrica = useMemo(() => {
    if (!Array.isArray(allMetricas) || allMetricas.length === 0) return null;
    const linked = linkMetricasToCiclos(allMetricas, ciclos);
    const getEvalTime = (m) => {
      if (!m) return 0;
      const f = m.fecha ? (String(m.fecha).split("T")[0] + "T12:00:00") : m.created_at;
      const t = new Date(f || 0).getTime();
      return isNaN(t) ? 0 : t;
    };
    if (cicloSel?.id) {
      const forCycle = linked.filter((m) => String(m.ciclo_id) === String(cicloSel.id));
      if (forCycle.length > 0) {
        return [...forCycle].sort((a, b) => {
          const diff = getEvalTime(b) - getEvalTime(a);
          if (diff !== 0) return diff;
          return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        })[0];
      }
      // El plan seleccionado no tiene evaluación registrada aún
      return null;
    }
    // Fallback únicamente si el cliente no tiene ningún plan/ciclo creado todavía
    if (!ciclos || ciclos.length === 0) {
      return [...linked].sort((a, b) => {
        const diff = getEvalTime(b) - getEvalTime(a);
        if (diff !== 0) return diff;
        return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
      })[0];
    }
    return null;
  }, [allMetricas, ciclos, cicloSel?.id]);

  // Meta de pasos diarios del plan actual: prioridad a evaluación activa del ciclo; si no existe, espejo editable en la rutina del ciclo
  const evalCycleStepGoal = useMemo(() => {
    const v = Number(cycleMetrica?.eval_meta_pasos);
    return v > 0 ? Math.round(v) : null;
  }, [cycleMetrica]);

  const cycleRoutineStepGoal = useMemo(
    () => extractCycleStepGoal(cicloSel),
    [cicloSel]
  );

  const [routineStepGoalDraft, setRoutineStepGoalDraft] = useState("");

  useEffect(() => {
    if (evalCycleStepGoal) {
      setRoutineStepGoalDraft(String(evalCycleStepGoal));
    } else if (cycleRoutineStepGoal) {
      setRoutineStepGoalDraft(String(cycleRoutineStepGoal));
    } else {
      setRoutineStepGoalDraft("");
    }
  }, [showRutinaModal, cicloSel?.id, evalCycleStepGoal, cycleRoutineStepGoal]);

  const saveCycleRoutineStepGoal = useCallback(async (rawVal) => {
    if (isTemplateMode || isReadOnly || evalCycleStepGoal || !cicloSel?.id || !selected?.id) return;
    const trimmed = String(rawVal ?? "").trim();
    const parsed = trimmed === "" ? null : Math.max(1000, Math.min(100000, Math.round(Number(trimmed) || 0)));
    const prevGoal = extractCycleStepGoal(cicloSel);
    if (parsed === prevGoal) return;
    const nextNombre = withCycleStepGoal(cicloSel.nombre, parsed);
    const updatedCycle = { ...cicloSel, nombre: nextNombre };
    setCiclos(prev => prev.map(c => (c.id === updatedCycle.id ? updatedCycle : c)));
    setCicloSel(updatedCycle);
    updateQueryCache(`ciclos?cliente_id=eq.${selected.id}&order=created_at.desc`, (old) => {
      if (!Array.isArray(old)) return [updatedCycle];
      return old.map(c => (c.id === updatedCycle.id ? updatedCycle : c));
    });
    try {
      await dbPatch(`ciclos?id=eq.${cicloSel.id}`, { nombre: nextNombre });
      invalidateCache("ciclos");
    } catch (err) {
      console.warn("No se pudo guardar meta de pasos del ciclo:", err);
    }
  }, [isTemplateMode, isReadOnly, evalCycleStepGoal, cicloSel, selected?.id]);

  const smartPrescription = useMemo(() => {
    if (isTemplateMode || !selected) {
      return { hasEvaluation: false, targetKcal: 0, proteinG: 0, carbsG: 0, fatsG: 0 };
    }
    return generateSmartMacroPrescription({
      cliente: selected,
      metrica: cycleMetrica || latestMetrica,
      clinicalRec,
      ciclo: cicloSel,
      cicloNombre: cicloSel?.nombre || "",
    });
  }, [isTemplateMode, selected, cycleMetrica, latestMetrica, clinicalRec, cicloSel]);

  const smartTrainingPrescription = useMemo(() => {
    if (isTemplateMode || !selected) {
      return { hasEvaluation: false };
    }
    return generateSmartTrainingPrescription({
      cliente: selected,
      metrica: cycleMetrica,
      clinicalRec,
      ciclo: cicloSel,
      cicloNombre: cicloSel?.nombre || "",
      smartPrescription,
      isMiPlan,
    });
  }, [isTemplateMode, selected, cycleMetrica, clinicalRec, cicloSel, smartPrescription, isMiPlan]);

  // ── Síntesis secundaria automática y 100% silenciosa en segundo plano (Dieta y Rutina exclusivas por dominio) ──
  const triedDualHashesRef = useRef(new Set());

  const dualSummaryHash = useMemo(() => {
    return computeDualSummarySourceHash({
      anamnesis: clinicalRec?.anamnesis,
      metrica: cycleMetrica,
      smartPrescription,
      smartTrainingPrescription,
    });
  }, [clinicalRec?.anamnesis, cycleMetrica, smartPrescription, smartTrainingPrescription]);

  const fallbackDualSummaries = useMemo(() => {
    return buildFallbackDualSummaries({
      anamnesis: clinicalRec?.anamnesis,
      metrica: cycleMetrica,
      smartPrescription,
      smartTrainingPrescription,
    });
  }, [clinicalRec?.anamnesis, cycleMetrica, smartPrescription, smartTrainingPrescription]);

  const cachedDualSummaries = useMemo(() => {
    const rp = clinicalRec?.resumenes_programacion;
    if (!rp) return null;
    if (rp.byHash && rp.byHash[dualSummaryHash]) return rp.byHash[dualSummaryHash];
    if (rp.latestHash === dualSummaryHash && rp.dieta && rp.rutina) return rp;
    return null;
  }, [clinicalRec?.resumenes_programacion, dualSummaryHash]);

  const activeDualSummaries = useMemo(() => {
    if (cachedDualSummaries?.dieta && cachedDualSummaries?.rutina) {
      return cachedDualSummaries;
    }
    return fallbackDualSummaries;
  }, [cachedDualSummaries, fallbackDualSummaries]);

  useEffect(() => {
    const targetClienteId = selected?.id;
    if (!targetClienteId || !clinicalLoaded) return;
    const hasSources =
      Boolean(smartPrescription?.hasEvaluation) ||
      Boolean(smartTrainingPrescription?.hasEvaluation) ||
      hasAnamnesisData(clinicalRec?.anamnesis);
    if (!hasSources) return;

    const isAlreadyAiSynced =
      cachedDualSummaries?.dieta &&
      cachedDualSummaries?.rutina &&
      cachedDualSummaries?.origen &&
      cachedDualSummaries.origen !== "analitico_local";
    if (isAlreadyAiSynced) return;

    const attemptKey = `${targetClienteId}::${dualSummaryHash}`;
    if (triedDualHashesRef.current.has(attemptKey)) return;
    triedDualHashesRef.current.add(attemptKey);

    syncDualDomainSummariesInBackground({
      clienteId: targetClienteId,
      cliente: selected,
      clinicalRec,
      metrica: cycleMetrica,
      smartPrescription,
      smartTrainingPrescription,
    })
      .then((res) => {
        if (res?.dieta && res?.rutina) {
          setClinicalRec((prev) => {
            if (!prev) return prev;
            const prevByHash = prev?.resumenes_programacion?.byHash || {};
            return {
              ...prev,
              resumenes_programacion: {
                latestHash: dualSummaryHash,
                updatedAt: res.generadoEn,
                dieta: res.dieta,
                rutina: res.rutina,
                origen: res.origen,
                byHash: {
                  ...prevByHash,
                  [dualSummaryHash]: res,
                },
              },
            };
          });
        }
      })
      .catch(() => {});
  }, [
    selected?.id,
    clinicalLoaded,
    dualSummaryHash,
    cachedDualSummaries,
    smartPrescription,
    smartTrainingPrescription,
    cycleMetrica,
    clinicalRec,
    selected,
  ]);

  // Sincronización inmediata de métricas cuando cambia el cliente seleccionado
  useEffect(() => {
    if (selected?.id) {
      const ms = dbPeek(`metricas_progreso?cliente_id=eq.${selected.id}&order=fecha.desc`);
      const enrichedList = Array.isArray(ms) ? ms.map(enrichMetrica) : [];
      setAllMetricas(enrichedList);
      setLatestMetrica(enrichedList[0] || null);
    } else {
      setAllMetricas([]);
      setLatestMetrica(null);
    }
  }, [selected?.id]);

  useEffect(() => {
    let active = true;
    if (selected?.id) {
      setSkipExpedienteForNow(false);
      setClinicalLoaded(false);
      setClinicalRec(peekClinicalRecord(selected.id));
      fetchClinicalRecord(selected.id).then(rec => {
        if (active) {
          if (rec) setClinicalRec(rec);
          setClinicalLoaded(true);
        }
      }).catch(() => {
        if (active) setClinicalLoaded(true);
      });

      // Refrescar datos frescos del paciente desde la base de datos (nombre, teléfono, fecha_nacimiento, genero, objetivo)
      dbGetFresh(`clientes?id=eq.${selected.id}`).then(freshRows => {
        if (active && Array.isArray(freshRows) && freshRows.length > 0) {
          setSelected(prev => ({ ...prev, ...freshRows[0] }));
        }
      }).catch(() => {});
    } else {
      setClinicalRec(null);
      setClinicalLoaded(true);
    }
    return () => { active = false; };
  }, [selected?.id]);

  const applyPrescribedMacrosRef = useRef(null);

  useEffect(() => {
    const onExpedienteUpdated = (e) => {
      const targetId = e?.detail?.clienteId;
      if (!targetId || targetId === selected?.id) {
        if (e?.detail?.record) setClinicalRec(e.detail.record);
        else if (selected?.id) fetchClinicalRecord(selected.id).then(rec => rec && setClinicalRec(rec)).catch(() => {});
      }
    };
    const onMetricasUpdated = (e) => {
      const targetId = e?.detail?.clienteId;
      if (!targetId || targetId === selected?.id) {
        if (selected?.id) {
          dbGetFresh(`metricas_progreso?cliente_id=eq.${selected.id}&order=fecha.desc&limit=30`)
            .then(ms => {
              const enrichedList = Array.isArray(ms) ? ms.map(enrichMetrica) : [];
              setAllMetricas(enrichedList);
              setLatestMetrica(enrichedList.length > 0 ? enrichedList[0] : null);
            })
            .catch(() => {});
        }
        const pm = e?.detail?.prescribedMacros;
        if (pm && pm.targetKcal > 0 && applyPrescribedMacrosRef.current) {
          applyPrescribedMacrosRef.current({
            calorias: pm.targetKcal,
            proteinas: pm.proteinG,
            carbohidratos: pm.carbsG,
            grasas: pm.fatsG,
          });
        }
      }
    };
    const onOpenHistorico = (ev) => {
      const targetId = ev?.detail?.clienteId;
      const targetMiPlan = ev?.detail?.isMiPlan;
      if (targetId && selected?.id && String(targetId) !== String(selected.id)) return;
      if (typeof targetMiPlan === "boolean" && targetMiPlan !== Boolean(isMiPlan)) return;
      setShowHistorico(true);
    };
    const onOpenExpediente = (ev) => {
      const targetId = ev?.detail?.clienteId;
      const targetMiPlan = ev?.detail?.isMiPlan;
      if (targetId && selected?.id && String(targetId) !== String(selected.id)) return;
      if (typeof targetMiPlan === "boolean" && targetMiPlan !== Boolean(isMiPlan)) return;
      setShowExpediente(true);
    };
    const onCustomCatalogsUpdated = () => {
      setDishCatalogSearchMap(prev => ({ ...prev }));
    };
    window.addEventListener("flux:expediente-updated", onExpedienteUpdated);
    window.addEventListener("flux:metricas-updated", onMetricasUpdated);
    window.addEventListener("flux:open-historico", onOpenHistorico);
    window.addEventListener("flux:open-expediente", onOpenExpediente);
    window.addEventListener("flux:platillos-updated", onCustomCatalogsUpdated);
    window.addEventListener("flux:ingredientes-updated", onCustomCatalogsUpdated);
    return () => {
      window.removeEventListener("flux:expediente-updated", onExpedienteUpdated);
      window.removeEventListener("flux:metricas-updated", onMetricasUpdated);
      window.removeEventListener("flux:open-historico", onOpenHistorico);
      window.removeEventListener("flux:open-expediente", onOpenExpediente);
      window.removeEventListener("flux:platillos-updated", onCustomCatalogsUpdated);
      window.removeEventListener("flux:ingredientes-updated", onCustomCatalogsUpdated);
    };
  }, [selected?.id, isMiPlan]);

  // Sincronización automática inicial de macros cuando el plan aún no tiene calorías prescritas
  // (respeta los ajustes personalizados hechos desde el Simulador de Macros o Plantillas)
  useEffect(() => {
    if (isTemplateMode || !selected?.id || isReadOnly || !smartPrescription?.targetKcal || !cycleMetrica) return;
    const sKcal = Number(smartPrescription.targetKcal) || 0;
    const sP = Number(smartPrescription.proteinG) || 0;
    const sC = Number(smartPrescription.carbsG) || 0;
    const sF = Number(smartPrescription.fatsG) || 0;
    if (sKcal <= 0) return;

    const curKcal = Number(macros.calorias) || 0;

    if (curKcal === 0) {
      const nextMacros = {
        calorias: sKcal,
        proteina: sP,
        carbohidratos: sC,
        grasas: sF,
      };
      setMacros(nextMacros);
      const targetCicloId = cicloSel?.id || null;
      const cycleQuery = targetCicloId ? `ciclo_id=eq.${targetCicloId}` : `ciclo_id=is.null`;
      dbGetFresh(`nutricion?cliente_id=eq.${selected.id}&${cycleQuery}&limit=1`).then(rows => {
        if (rows && rows.length > 0) {
          const dbKcal = Number(rows[0].calorias) || 0;
          if (dbKcal === 0) {
            dbPatch(`nutricion?id=eq.${rows[0].id}`, nextMacros).catch(() => {});
          }
        } else {
          dbPost("nutricion", {
            cliente_id: selected.id,
            ...nextMacros,
            ...(targetCicloId ? { ciclo_id: targetCicloId } : {})
          }).catch(() => {});
        }
      }).catch(() => {});
    }
  }, [isTemplateMode, selected?.id, cicloSel?.id, smartPrescription?.targetKcal, smartPrescription?.proteinG, smartPrescription?.carbsG, smartPrescription?.fatsG, isReadOnly, cycleMetrica, macros.calorias]);

  const parsedActiveCycle = useMemo(() => {
    if (isTemplateMode) {
      return {
        servicios: {
          nutricion: templateType === "nutri",
          entrenamiento: templateType === "rutina",
        },
        semanas: null,
        dias: null,
        enfoque: tplMeta.nombre || "",
      };
    }
    return parseCycleData(cicloSel, clinicalRec?.servicios_activos);
  }, [isTemplateMode, templateType, tplMeta.nombre, cicloSel, clinicalRec?.servicios_activos]);

  const serviciosActivos = parsedActiveCycle.servicios;

  // Reorientar subtab si el servicio seleccionado fue desactivado
  useEffect(() => {
    if (isTemplateMode) {
      const desired = templateType === "rutina" ? "deporte" : "nutri";
      if (subtab !== desired) setSubtab(desired);
      return;
    }
    if (!serviciosActivos.nutricion && subtab === "nutri") {
      setSubtab(serviciosActivos.entrenamiento ? "deporte" : "progreso");
    } else if (!serviciosActivos.entrenamiento && subtab === "deporte") {
      setSubtab(serviciosActivos.nutricion ? "nutri" : "progreso");
    }
  }, [isTemplateMode, templateType, serviciosActivos.nutricion, serviciosActivos.entrenamiento, subtab]);

  const ORDINALES = ["Primer","Segundo","Tercer","Cuarto","Quinto","Sexto","Séptimo","Octavo","Noveno","Décimo"];

  const isEstandar = !isTemplateMode && localStorage.getItem("flux_role") === "civil" && selected && !selected.nutriologo_id && selected.plan_tipo !== 'premium' && selected.objetivo !== 'Mi entrenamiento personal';

  // ── Historial para Plantillas ──
  const [historialRutinas, setHistorialRutinas] = useState([]);
  const [historialDias, setHistorialDias] = useState([]);
  const [historialCiclos, setHistorialCiclos] = useState([]);
  const historialLoadedRef = useRef(false);

  // ── Crop de foto de comida y subidas en segundo plano ──
  const [cropModal, setCropModal] = useState(null); // { objectUrl, mealIndex }
  const [crop, setCrop] = useState();
  const [completedCrop, setCompletedCrop] = useState(null);
  const imgCropRef = useRef(null);
  const pendingPhotoUploadsRef = useRef({});
  const [showHistorico, setShowHistorico] = useState(false);

  useBackButton(!!cropModal, () => {
    if (cropModal?.objectUrl) {
      try { URL.revokeObjectURL(cropModal.objectUrl); } catch (e) {}
    }
    setCropModal(null);
  }, 50);
  useBackButton(showHistorico, () => setShowHistorico(false), 30);
  useBackButton(showExpediente, () => setShowExpediente(false), 25);
  useBackButton(Boolean(activeTemplateEditor), () => setActiveTemplateEditor(null), 45);
  useBackButton(!!templateModal, () => setTemplateModal(null), 40);
  useBackButton(!!showDiaModal, () => {
    if (photoCatalogModal) setPhotoCatalogModal(null);
    else setShowDiaModal(false);
  }, 20);
  useBackButton(!!showRutinaModal, () => setShowRutinaModal(false), 20);
  useBackButton(!!showPlanModal, () => setShowPlanModal(false), 20);
  
  const getClientName = (id) => clientes?.find(c => c.id === id)?.nombre ||"Desconocido";

  const DAY_ORDER_MAP = {
    LUN: 1,
    MAR: 2,
    MIE: 3,
    JUE: 4,
    VIE: 5,
    SAB: 6,
    DOM: 7,
    "S/D": 8,
  };

  const allActiveCicloIds = useMemo(() => {
    const activeMap = new Map();
    // 1. Guardar ciclos marcados como activo === true desde historialCiclos
    (historialCiclos || []).forEach(c => {
      if (c.activo) {
        activeMap.set(String(c.cliente_id), String(c.id));
      }
    });
    // 2. Si un cliente tiene ciclos pero ninguno con activo: true, tomar el primero (más reciente)
    (historialCiclos || []).forEach(c => {
      const cid = String(c.cliente_id);
      if (!activeMap.has(cid)) {
        activeMap.set(cid, String(c.id));
      }
    });
    // 3. El ciclo activo del cliente seleccionado en el estado local 'ciclos' tiene máxima prioridad
    if (selected?.id && ciclos && ciclos.length > 0) {
      const act = ciclos.find(c => c.activo) || ciclos[0];
      if (act) {
        activeMap.set(String(selected.id), String(act.id));
      }
    }
    return activeMap;
  }, [historialCiclos, ciclos, selected?.id]);

  const historialRutinasOptions = useMemo(() => {
    if (!historialRutinas || historialRutinas.length === 0) return [];
    const mapped = historialRutinas.map(hr => {
      const rawParts = String(hr.nombre || "").split("|");
      const firstPart = (rawParts[0] || "").trim().toUpperCase();
      const isDayCode = ["LUN", "MAR", "MIE", "JUE", "VIE", "SAB", "DOM", "S/D"].includes(firstPart);
      const dayCode = isDayCode ? firstPart : "S/D";
      const cleanDayCode = dayCode.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
      const titulo = isDayCode ? rawParts.slice(1).join(" ").trim() : String(hr.nombre || "").trim();
      const patientName = getClientName(hr.cliente_id);
      const label = titulo
        ? `${dayCode} - ${titulo} - ${patientName}`
        : `${dayCode} - ${patientName}`;
      
      const cid = String(hr.cliente_id);
      const activeCicloId = allActiveCicloIds.get(cid);
      const isCycleActive = activeCicloId
        ? (hr.ciclo_id && String(hr.ciclo_id) === activeCicloId)
        : true; // Si el cliente no tiene ciclos registrados, su plan es el activo

      const isCurrentClient = (selected?.id && cid === String(selected.id));
      const clientIdx = clientes ? clientes.findIndex(c => String(c.id) === cid) : -1;
      const patientOrder = isCurrentClient ? -1 : (clientIdx >= 0 ? clientIdx : 9999);
      const planDate = new Date(hr.created_at || hr.updated_at || 0).getTime();
      const dayOrder = DAY_ORDER_MAP[cleanDayCode] || 8;
      const itemOrder = Number(hr.orden) || 0;

      return {
        value: hr.id,
        label,
        isCycleActive: isCycleActive ? 0 : 1, // 0 = Activo (arriba), 1 = Pasado (abajo)
        patientOrder,
        patientName,
        planDate,
        dayOrder,
        itemOrder,
        titulo,
      };
    });

    mapped.sort((a, b) => {
      // 1. Prioridad: Ciclos Activos arriba (0), Inactivos/Pasados abajo (1)
      if (a.isCycleActive !== b.isCycleActive) {
        return a.isCycleActive - b.isCycleActive;
      }
      // 2. Agrupado por Paciente (Paciente actual primero, luego en orden de clientes)
      if (a.patientOrder !== b.patientOrder) {
        return a.patientOrder - b.patientOrder;
      }
      // 3. Si son ciclos pasados del mismo paciente, del más reciente al más antiguo
      if (b.planDate !== a.planDate) {
        return b.planDate - a.planDate;
      }
      // 4. Internamente dentro del ciclo: Días en orden (Día 1 a Día N: LUN -> DOM -> S/D)
      if (a.dayOrder !== b.dayOrder) {
        return a.dayOrder - b.dayOrder;
      }
      // 5. Orden de la rutina en el día
      if (a.itemOrder !== b.itemOrder) {
        return a.itemOrder - b.itemOrder;
      }
      // 6. Título alfabético
      return (a.titulo || "").localeCompare(b.titulo || "", "es", { sensitivity: "base" });
    });

    return [
      { value: "", label: "-- Seleccionar rutina preexistente --" },
      ...mapped.map(item => ({ value: item.value, label: item.label }))
    ];
  }, [historialRutinas, allActiveCicloIds, selected?.id, clientes]);

  const historialDiasOptions = useMemo(() => {
    if (!historialDias || historialDias.length === 0) return [];
    const mapped = historialDias.map(hd => {
      const meta = parseDiaMetadata(hd.dia || "");
      const dayCode = (meta.dayCode && meta.dayCode !== "S/D") ? meta.dayCode.trim().toUpperCase() : "S/D";
      const cleanDayCode = dayCode.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
      const titulo = (meta.titulo || "").trim();
      const patientName = getClientName(hd.cliente_id);
      const label = titulo
        ? `${dayCode} - ${titulo} - ${patientName}`
        : `${dayCode} - ${patientName}`;

      const cid = String(hd.cliente_id);
      const activeCicloId = allActiveCicloIds.get(cid);
      const isCycleActive = activeCicloId
        ? (hd.ciclo_id && String(hd.ciclo_id) === activeCicloId)
        : true; // Si el cliente no tiene ciclos registrados, su plan es el activo

      const isCurrentClient = (selected?.id && cid === String(selected.id));
      const clientIdx = clientes ? clientes.findIndex(c => String(c.id) === cid) : -1;
      const patientOrder = isCurrentClient ? -1 : (clientIdx >= 0 ? clientIdx : 9999);
      const planDate = new Date(hd.created_at || hd.nutricion_created_at || hd.fecha_inicio || 0).getTime();
      const dayOrder = DAY_ORDER_MAP[cleanDayCode] || 8;
      const itemOrder = Number(hd.orden) || 0;

      return {
        value: hd.id,
        label,
        isCycleActive: isCycleActive ? 0 : 1, // 0 = Activo (arriba), 1 = Pasado (abajo)
        patientOrder,
        patientName,
        planDate,
        dayOrder,
        itemOrder,
        titulo,
      };
    });

    mapped.sort((a, b) => {
      // 1. Prioridad: Ciclos Activos arriba (0), Inactivos/Pasados abajo (1)
      if (a.isCycleActive !== b.isCycleActive) {
        return a.isCycleActive - b.isCycleActive;
      }
      // 2. Agrupado por Paciente (Paciente actual primero, luego en orden de clientes)
      if (a.patientOrder !== b.patientOrder) {
        return a.patientOrder - b.patientOrder;
      }
      // 3. Si son ciclos pasados del mismo paciente, del más reciente al más antiguo
      if (b.planDate !== a.planDate) {
        return b.planDate - a.planDate;
      }
      // 4. Internamente dentro del ciclo: Días en orden (Día 1 a Día N: LUN -> DOM -> S/D)
      if (a.dayOrder !== b.dayOrder) {
        return a.dayOrder - b.dayOrder;
      }
      // 5. Orden del día en la nutrición
      if (a.itemOrder !== b.itemOrder) {
        return a.itemOrder - b.itemOrder;
      }
      // 6. Título alfabético
      return (a.titulo || "").localeCompare(b.titulo || "", "es", { sensitivity: "base" });
    });

    return [
      { value: "", label: "-- Seleccionar día preexistente --" },
      ...mapped.map(item => ({ value: item.value, label: item.label }))
    ];
  }, [historialDias, allActiveCicloIds, selected?.id, clientes]);

  const notifyPlanUpdate = (table) => {
    if (table) invalidateCache(table);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("flux:plan-updated", {
        detail: { clienteId: selected?.id, table }
      }));
    }
  };

  const activeSpecialistId = selected?.nutriologo_id || profileId || null;
  useEffect(() => {
    historialLoadedRef.current = false;
  }, [activeSpecialistId]);

  const loadPatientExerciseHistory = useCallback(async (clientId, { force = false } = {}) => {
    if (!clientId) return;
    if (!force && loadedHistoryClientRef.current === clientId) return;
    setLoadingPatientHistory(true);
    try {
      const getter = force ? dbGetFresh : dbGet;
      const res = await fetchClientExerciseHistoryData(getter, clientId);
      setPatientHistoryMarks(res.bestByKey || {});
      if (res.ok || Object.keys(res.bestByKey || {}).length > 0) {
        loadedHistoryClientRef.current = clientId;
      } else {
        loadedHistoryClientRef.current = null;
      }
    } catch {
      loadedHistoryClientRef.current = null;
    } finally {
      setLoadingPatientHistory(false);
    }
  }, []);

  useEffect(() => {
    setPatientHistoryMarks({});
    loadedHistoryClientRef.current = null;
    setLoadingPatientHistory(false);
    if (selected?.id) {
      loadPatientExerciseHistory(selected.id);
    }
  }, [selected?.id, loadPatientExerciseHistory]);

  /** Extrae los campos opcionales de prescripción (descanso, RIR, nota, biserie) para persistencia uniforme. */
  const extractOptionalExerciseFields = (src, { includeBlock = true } = {}) => {
    const restRaw = src?.descanso_seg;
    const restParsed =
      restRaw !== null && restRaw !== undefined && String(restRaw).trim() !== ""
        ? parseInt(restRaw, 10)
        : NaN;
    const rir = src?.rir_objetivo ? String(src.rir_objetivo).trim() : "";
    const nota = src?.nota_tecnica ? String(src.nota_tecnica).trim() : "";
    const base = {
      descanso_seg: !isNaN(restParsed) && restParsed > 0 ? Math.min(600, restParsed) : null,
      rir_objetivo: rir || null,
      nota_tecnica: nota || null,
    };
    if (!includeBlock) return base;
    const bloque = src?.bloque_grupo ? String(src.bloque_grupo).trim() : "";
    return { ...base, bloque_grupo: bloque || null };
  };

  /** Redimensiona filas editables por serie al cambiar el total de series. */
  const resizeSeriesFormRows = (seriesForm, nextCount, fallbackReps = 10, fallbackPeso = "") => {
    if (!Array.isArray(seriesForm) || seriesForm.length === 0) return seriesForm;
    const count = Math.max(1, Math.min(12, parseInt(nextCount, 10) || 1));
    const last = seriesForm[seriesForm.length - 1] || {
      reps: String(fallbackReps || 10),
      peso: String(fallbackPeso || ""),
      tipo: "normal",
    };
    return Array.from({ length: count }, (_, idx) =>
      seriesForm[idx] ? { ...seriesForm[idx] } : { reps: last.reps, peso: last.peso, tipo: "normal" }
    );
  };

  /** Hidrata una alternativa al formato editable completo del modal híbrido. */
  const hydrateAltFormItem = (alt, parentUnit = "kg", numSeries = 4, fallbackReps = 10) => {
    const altResolved = resolveCanonicalExercise(alt);
    const altUnit = alt.unidad || parentUnit;
    const altReps = alt.reps_sugeridas ?? fallbackReps ?? 10;
    const altPesoInput = formatWeightForInput(alt.peso_sugerido, altUnit);
    const altNormDetalle = normalizeSeriesDetalle(alt.series_detalle);
    const altSeriesForm =
      altNormDetalle.length > 0
        ? seriesDetalleToForm(altNormDetalle, numSeries, altReps, altPesoInput, altUnit)
        : [];
    return {
      ...altResolved,
      reps_sugeridas: altReps,
      peso_sugerido: altPesoInput,
      unidad: altUnit,
      series_detalle: altNormDetalle,
      seriesForm: altSeriesForm,
      descanso_seg: alt.descanso_seg != null && alt.descanso_seg !== "" ? String(alt.descanso_seg) : "",
      rir_objetivo: alt.rir_objetivo || "",
      nota_tecnica: alt.nota_tecnica || "",
      _showOptions: false,
      _historyApplied: false,
    };
  };

  /** Persiste ejercicios con campos opcionales, haciendo fallback si alguna columna aún no existe en BD. */
  const persistEjerciciosSafe = async (rows, { upsert = false } = {}) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const optionalCols = ["series_detalle", "descanso_seg", "rir_objetivo", "nota_tecnica", "bloque_grupo"];
    const exec = (payload) =>
      upsert
        ? dbUpsert("ejercicios?on_conflict=id", payload, {
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          })
        : dbPost("ejercicios", payload, { headers: { Prefer: "return=minimal" } });

    let currentPayload = rows;
    let remainingCols = [...optionalCols];

    for (let attempt = 0; attempt <= optionalCols.length; attempt++) {
      try {
        await exec(currentPayload);
        return;
      } catch (err) {
        const msg = String(err?.message || err || "");
        const isMissingColErr = msg.includes("PGRST204") || msg.includes("column");
        if (!isMissingColErr || remainingCols.length === 0) {
          throw err;
        }
        const matchedCols = remainingCols.filter((c) => msg.includes(c));
        const colsToStrip = matchedCols.length > 0 ? matchedCols : remainingCols;
        remainingCols = remainingCols.filter((c) => !colsToStrip.includes(c));
        currentPayload = currentPayload.map((r) => {
          const clone = { ...r };
          colsToStrip.forEach((c) => delete clone[c]);
          return clone;
        });
      }
    }
  };

  /** Convierte un registro de ejercicio (BD o historial) al formato editable del modal híbrido. */
  const exerciseToFormItem = (x, { clearIds = false } = {}) => {
    const resolved = resolveCanonicalExercise(x);
    const unit = resolved.unidad || x.unidad || "kg";
    const numSeries = parseInt(resolved.num_series || x.num_series, 10) || 4;
    const scalarPesoInput = formatWeightForInput(resolved.peso_sugerido || x.peso_sugerido, unit);
    const normDetalle = normalizeSeriesDetalle(resolved.series_detalle || x.series_detalle);
    const seriesForm =
      normDetalle.length > 0
        ? seriesDetalleToForm(normDetalle, numSeries, resolved.reps_sugeridas || x.reps_sugeridas || 10, scalarPesoInput, unit)
        : [];
    const copy = {
      ...resolved,
      peso_sugerido: scalarPesoInput,
      unidad: unit,
      series_detalle: normDetalle,
      seriesForm,
      descanso_seg: x.descanso_seg != null && x.descanso_seg !== "" ? String(x.descanso_seg) : "",
      rir_objetivo: x.rir_objetivo || "",
      nota_tecnica: x.nota_tecnica || "",
      bloque_grupo: x.bloque_grupo || null,
      _showOptions: false,
      alternativas: (x.alternativas || []).map((alt) =>
        hydrateAltFormItem(alt, unit, numSeries, resolved.reps_sugeridas || x.reps_sugeridas || 10)
      ),
      _dndId: String((!clearIds && x.id) || Math.random().toString(36).slice(2, 9)),
    };
    if (clearIds) {
      delete copy.id;
      delete copy.rutina_id;
    }
    return copy;
  };

  const loadHistorial = useCallback(async ({ force = false } = {}) => {
    if (isTemplateMode || !clientes || clientes.length === 0) return;
    if (historialLoadedRef.current && !force) return;
    const ownClientes = activeSpecialistId
      ? clientes.filter((c) => String(c.nutriologo_id) === String(activeSpecialistId))
      : clientes;
    if (ownClientes.length === 0) {
      setHistorialDias([]);
      setHistorialRutinas([]);
      setHistorialCiclos([]);
      return;
    }
    historialLoadedRef.current = true;
    try {
      const ids = ownClientes.map(c => c.id).join(",");
      const fetchFn = force ? dbGetFresh : dbGet;
      const [hr, hn, hc] = await Promise.all([
        fetchFn(`rutinas?cliente_id=eq.${selected?.id || ownClientes[0].id}`).catch(() => []),
        fetchFn(`nutricion?cliente_id=in.(${ids})`).catch(() => []),
        fetchFn(`ciclos?cliente_id=in.(${ids})&order=created_at.desc`).catch(() => []),
      ]);
      if (hc) setHistorialCiclos(hc);
      // Cargar todas las rutinas del especialista en segundo plano sin bloquear
      fetchFn(`rutinas?cliente_id=in.(${ids})`).then(allHr => {
        if (allHr) setHistorialRutinas(allHr);
      }).catch(() => {});
      if (hr) setHistorialRutinas(hr);
      
      if (hn && hn.length > 0) {
        const nids = hn.map(n => n.id).join(",");
        const hd = await fetchFn(`nutricion_dias?nutricion_id=in.(${nids})`).catch(() => []);
        if (hd) {
          const hdMapped = hd.map(d => {
            const nut = hn.find(n => n.id === d.nutricion_id);
            return {
              ...d,
              cliente_id: nut?.cliente_id,
              ciclo_id: nut?.ciclo_id,
              nutricion_created_at: nut?.created_at,
              nutricion_fecha_inicio: nut?.fecha_inicio
            };
          });
          setHistorialDias(hdMapped);
        }
      }
    } catch(e) { 
      historialLoadedRef.current = false;
    }
  }, [clientes, selected?.id, activeSpecialistId]);

  const formatWeightForInput = (val, unit) => {
    if ((unit || "kg") === "lb" && val && !isNaN(val)) {
      const lb = parseFloat(val) * 2.20462262;
      return Number(lb.toFixed(1)).toString();
    }
    return val;
  };

  const onSelectHistorialRutina = async (e) => {
    const rid = e?.target ? e.target.value : (e || "");
    if (!rid) return;
    if (e?.target) e.target.value = "";
    const r = historialRutinas.find(x => String(x.id) === String(rid));
    if (!r) return;
    try {
      const ejs = await dbGet(`ejercicios?rutina_id=eq.${rid}&order=orden.asc`);
      const parts = (r.nombre || "").split("|");
      let dSel = [];
      let tPers = r.nombre || "";
      if (parts.length > 1) {
        dSel = [parts[0].trim()].filter(Boolean);
        tPers = parts.slice(1).join("|").trim();
      } else if (["LUN","MAR","MIE","JUE","VIE","SAB","DOM"].includes(r.nombre?.trim())) {
        dSel = [r.nombre.trim()];
        tPers = "";
      }
      setRutinaForm(p => ({
        ...p,
        nombre: (r.nombre || "") + " (Copia)",
        diasSeleccionados: p.diasSeleccionados?.length > 0 ? p.diasSeleccionados : dSel,
        tituloPersonalizado: tPers ? `${tPers} (Copia)` : "Rutina importada",
        semanas: r.semanas,
        ejercicios: (ejs || []).map(x => exerciseToFormItem(x, { clearIds: true }))
      }));
      setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Rutina cargada del historial</div>);
    } catch(err) { 
      if (!isOfflineError(err)) {
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> Error cargando rutina</div>);
      }
    }
  };

  const onSelectHistorialDia = async (e) => {
    const did = e?.target ? e.target.value : (e || "");
    if (!did) return;
    if (e?.target) e.target.value = "";
    const d = historialDias.find(x => String(x.id) === String(did));
    if (!d) return;
    try {
      const coms = await dbGet(`comidas?dia_id=eq.${did}&order=orden.asc`);
      const meta = parseDiaMetadata(d.dia || "");
      const importedEqMap = {};
      const mappedComidas = (coms || []).map((x, mealIdx) => {
        const { opciones: structuredOpts, ingredientesPorOpcion } = parseMealOptionsStructured(x);
        const extractedMealSmae = extractSmaeMapFromMealText(x.opcion1 || "");
        const opcionesIngredientes = {};
        const ingredientesEq = {};
        const opcionesPendienteIa = {};
        const opcionesIdea = {};

        structuredOpts.forEach((optTxt, optIdx) => {
          const listForOpt = ingredientesPorOpcion[optIdx] || [];
          opcionesIngredientes[optIdx] = listForOpt.map((it) => it.nombre);
          const eqObj = {};
          listForOpt.forEach((it) => {
            eqObj[it.nombre] = it.eq;
            importedEqMap[`${mealIdx}_${optIdx}_${it.nombre}`] = it.eq;
          });
          ingredientesEq[optIdx] = eqObj;
          opcionesPendienteIa[optIdx] = false;
          if (typeof optTxt === "string" && optTxt.includes("\n\n")) {
            const firstLine = optTxt.split("\n\n")[0].trim();
            if (firstLine && firstLine.length <= 90 && !firstLine.startsWith("•")) {
              opcionesIdea[optIdx] = firstLine;
            }
          }
        });

        const copy = {
          ...x,
          _dndId: Math.random().toString(36).slice(2, 9),
          opciones: structuredOpts.length > 0 ? structuredOpts : [extractedMealSmae.cleanText || x.opcion1 || ""],
          ingredientesSeleccionados: opcionesIngredientes[0] || [],
          opcionesIngredientes,
          ingredientesEq,
          opcionesPendienteIa,
          opcionesIdea,
          smaeMap: extractedMealSmae.smaeMap || {},
          alertaClinica: null,
        };
        delete copy.id;
        delete copy.dia_id;
        return copy;
      });
      setIngredientEqMap((prev) => ({ ...prev, ...importedEqMap }));
      setDiaForm(p => ({
        ...p,
        dia: (d.dia || "") + " (Copia)",
        diasSeleccionados: p.diasSeleccionados?.length > 0 ? p.diasSeleccionados : (meta.dayCode && meta.dayCode !== "S/D" ? [meta.dayCode] : []),
        tituloPersonalizado: meta.titulo || "",
        aguaLitros: meta.agua || p.aguaLitros || "",
        suplementos: meta.suplementos || p.suplementos || "",
        smaeMap: meta.smae ? parseSmaeString(meta.smae) : (p.smaeMap || {}),
        comidas: mappedComidas,
      }));
      setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Día cargado del historial</div>);
    } catch(err) { 
      if (!isOfflineError(err)) {
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> Error cargando día</div>);
      }
    }
  };

  // ── Cargar ciclos del cliente ──
  const loadCiclos = useCallback(async (preferCycleId = null, opts = {}) => {
    if (isTemplateMode || !selected) return null;
    const { forceFresh = false } = opts;
    try {
      const fetchFn = forceFresh ? dbGetFresh : dbGet;
      const cs = await fetchFn(`ciclos?cliente_id=eq.${selected.id}&order=created_at.desc`).catch(() => []);
      const finalCycles = Array.isArray(cs) ? cs : [];
      setCiclos(finalCycles);
      
      const activeCycle = finalCycles.find(c => c.activo);
      let chosen = null;

      // 1. Si se pasa un ciclo preferido explícitamente (ej: recién creado o recién aplicado)
      if (preferCycleId) {
        chosen = finalCycles.find(c => c.id === preferCycleId);
      }

      // 2. Si no, en "Mi Plan", SIEMPRE priorizar el ciclo activo
      if (!chosen && isMiPlan && activeCycle) {
        chosen = activeCycle;
      }

      // 3. Si no, revisar si había un ciclo guardado para este cliente específico
      if (!chosen) {
        const savedCycleId = sessionStorage.getItem(`flux_programar_ciclo_${selected.id}`);
        if (savedCycleId) {
          const found = finalCycles.find(c => c.id === savedCycleId);
          // Si el cliente tiene ciclo activo pero el guardado es inactivo, preferir el activo
          if (found && (found.activo || !activeCycle)) {
            chosen = found;
          }
        }
      }

      // 4. Fallback al ciclo activo o al más reciente
      if (!chosen) {
        chosen = activeCycle || finalCycles[0] || null;
      }

      setCicloSel(prev => {
        if (
          prev &&
          chosen &&
          prev.id === chosen.id &&
          prev.nombre === chosen.nombre &&
          prev.activo === chosen.activo &&
          prev.fecha_inicio === chosen.fecha_inicio
        ) {
          return prev;
        }
        return chosen;
      });
      return chosen;
    } catch(e) { 
      if (!isOfflineError(e)) {
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> { e.message }</div>); 
      }
      return null;
    }
  }, [selected?.id, isMiPlan]);

  const loadedCycleKeyRef = useRef(null);

  // ── Cargar datos del ciclo seleccionado ──
  const loadData = useCallback(async (targetCiclo = cicloSel, opts = {}) => {
    if (isTemplateMode || !selected?.id) return;
    const { silent = false, forceFresh = false } = opts;
    const currentCiclo = targetCiclo !== undefined ? targetCiclo : cicloSel;
    const cycleKey = `${selected.id}_${currentCiclo?.id || "null"}`;
    const cicloFilter = currentCiclo
      ? `ciclo_id=eq.${currentCiclo.id}`
      : `ciclo_id=is.null`;
    const hasCached = dbPeek(`nutricion?cliente_id=eq.${selected.id}&${cicloFilter}`) !== null ||
                      dbPeek(`rutinas?cliente_id=eq.${selected.id}&${cicloFilter}&select=*,ejercicios(*)&order=orden.asc`) !== null;
    if (!silent && !hasCached && loadedCycleKeyRef.current !== cycleKey) setLoading(true);
    try {

      const fetchFn = forceFresh ? dbGetFresh : dbGet;

      const [ns, rs, ms] = await Promise.all([
        fetchFn(`nutricion?cliente_id=eq.${selected.id}&${cicloFilter}`).catch(() => []),
        fetchFn(`rutinas?cliente_id=eq.${selected.id}&${cicloFilter}&select=*,ejercicios(*)&order=orden.asc`).catch(() => []),
        fetchFn(`metricas_progreso?cliente_id=eq.${selected.id}&order=fecha.desc&limit=30`).catch(() => []),
      ]);

      if (Array.isArray(ms) && ms.length > 0) {
        const enrichedList = ms.map(enrichMetrica);
        setAllMetricas(enrichedList);
        setLatestMetrica(enrichedList[0]);
      } else {
        setAllMetricas([]);
        setLatestMetrica(null);
      }

      if (rs) {
        setRutinas(prev => {
          const mapped = rs.map(r => {
            const sortedEjercicios = (r.ejercicios || [])
              .sort((a,b) => a.orden - b.orden)
              .map(resolveCanonicalExercise);
            // Si el servidor aún no tiene los ejercicios porque se están guardando en segundo plano,
            // pero en el estado local ya los tenemos, preservarlos para que nunca se muestre "0 ejercicios"
            if (sortedEjercicios.length === 0) {
              const localMatch = prev.find(p => p.id === r.id || (p.nombre === r.nombre && (p.ejercicios || []).length > 0));
              if (localMatch && (localMatch.ejercicios || []).length > 0) {
                return { ...r, ejercicios: localMatch.ejercicios.map(resolveCanonicalExercise) };
              }
            }
            return { ...r, ejercicios: sortedEjercicios };
          });
          // Retener rutinas temporales que sigan guardándose en segundo plano y aún no hayan llegado en rs
          const tempRutinas = prev.filter(p => String(p.id).startsWith("temp_") && !mapped.some(m => m.nombre === p.nombre));
          return [...mapped, ...tempRutinas];
        });
      }

      if (ns && ns.length) {
        setNutri(ns[0]);
        setMacros({ calorias:ns[0].calorias||"", proteina:ns[0].proteina||"", carbohidratos:ns[0].carbohidratos||"", grasas:ns[0].grasas||"" });
        const ds = await fetchFn(`nutricion_dias?nutricion_id=eq.${ns[0].id}&select=*,comidas(*)&order=orden.asc`).catch(() => []);
        if (ds) {
          setDias(prev => {
            const mapped = ds.map(d => {
              const sortedComidas = (d.comidas || []).sort((a,b) => a.orden - b.orden);
              if (sortedComidas.length === 0) {
                const localMatch = prev.find(p => p.id === d.id || (p.dia === d.dia && (p.comidas || []).length > 0));
                if (localMatch && (localMatch.comidas || []).length > 0) {
                  return { ...d, comidas: localMatch.comidas };
                }
              }
              return { ...d, comidas: sortedComidas };
            });
            const tempDias = prev.filter(p => String(p.id).startsWith("temp_") && !mapped.some(m => m.dia === p.dia));
            return [...mapped, ...tempDias];
          });
        }
      } else { setNutri(null); setMacros({ calorias:"", proteina:"", carbohidratos:"", grasas:"" }); setDias([]); }
    } catch(e) { 
      if (!isOfflineError(e)) {
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> { e.message }</div>); 
      }
    }
    loadedCycleKeyRef.current = cycleKey;
    setLoading(false);
  }, [selected?.id, cicloSel?.id]);

  const handleApplyPrescribedMacros = async ({ calorias, proteinas, carbohidratos, grasas }) => {
    if (!selected) return;
    if (interceptNoPlan()) return;
    const nextMacros = {
      calorias: Number(calorias) || 0,
      proteina: Number(proteinas) || 0,
      carbohidratos: Number(carbohidratos) || 0,
      grasas: Number(grasas) || 0,
    };
    setMacros(nextMacros);
    try {
      if (nutri?.id) {
        setNutri(prev => ({ ...prev, ...nextMacros }));
        await dbPatch(`nutricion?id=eq.${nutri.id}`, nextMacros);
      } else {
        const payload = {
          cliente_id: selected.id,
          ...nextMacros,
          ...(cicloSel ? { ciclo_id: cicloSel.id } : {}),
        };
        const res = await dbPost("nutricion", payload);
        if (res && res[0]) setNutri(res[0]);
      }
      notifyPlanUpdate("nutricion");
      setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Prescripción energética aplicada al plan</div>);
    } catch (e) {
      if (!isOfflineError(e)) {
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {e.message}</div>);
      }
    }
  };
  applyPrescribedMacrosRef.current = handleApplyPrescribedMacros;

  const pendingCacheReloadRef = useRef(false);

  useEffect(() => {
    if (isTemplateMode) return;
    loadCiclos();
  }, [loadCiclos, isTemplateMode]);
  useEffect(() => {
    if (isTemplateMode) return;
    if (cicloSel !== undefined && !savingDiaRef.current && !savingRutinaRef.current) {
      loadData();
    }
  }, [loadData, isTemplateMode]);

  useEffect(() => {
    if (isTemplateMode) return;
    if (!saving && !showDiaModal && !showRutinaModal && !showPlanModal && !savingRutinaRef.current && !savingDiaRef.current && pendingCacheReloadRef.current) {
      pendingCacheReloadRef.current = false;
      loadCiclos(cicloSel?.id || null, { forceFresh: true });
      if (cicloSel !== undefined) loadData(cicloSel, { silent: true, forceFresh: true });
    }
  }, [saving, showDiaModal, showRutinaModal, showPlanModal, loadCiclos, loadData, cicloSel, isTemplateMode]);

  useEffect(() => {
    if (isTemplateMode) return;
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table === "progreso" || table === "rutinas" || table === "ejercicios") {
        loadedHistoryClientRef.current = null;
      }
      if (table && !["ciclos", "nutricion", "nutricion_dias", "comidas", "rutinas", "ejercicios", "metricas_progreso", "clientes", "*"].includes(table)) return;
      if (saving || showDiaModal || showRutinaModal || showPlanModal || savingRutinaRef.current || savingDiaRef.current) {
        pendingCacheReloadRef.current = true;
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!table || table === "*" || table === "ciclos") loadCiclos();
        if (cicloSel !== undefined) loadData(cicloSel, { silent: true, forceFresh: false });
      }, 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, [saving, showDiaModal, showRutinaModal, showPlanModal, loadCiclos, loadData, cicloSel, isTemplateMode]);

  // ── (Ciclos se crean ahora desde los modales de Día/Rutina) ──

  // ── Eliminar ciclo ──
  const eliminarCiclo = async (ciclo, e) => {
    e.stopPropagation(); // no seleccionar el ciclo al dar clic en borrar
    try {
      // Verificar si tiene datos en paralelo (nutrición, rutinas y evaluaciones de este ciclo)
      const [nutris, ruts, directMetricas] = await Promise.all([
        dbGet(`nutricion?ciclo_id=eq.${ciclo.id}`).catch(() => []),
        dbGet(`rutinas?ciclo_id=eq.${ciclo.id}`).catch(() => []),
        selected?.id
          ? dbGet(`metricas_progreso?cliente_id=eq.${selected.id}&ciclo_id=eq.${ciclo.id}`).catch(() => [])
          : Promise.resolve([]),
      ]);

      // Incluir también cualquier métrica en memoria o caché vinculada a este ciclo
      const localEvals = (allMetricas || []).filter((m) => String(m.ciclo_id) === String(ciclo.id));
      const evalsMap = new Map();
      (directMetricas || []).forEach((m) => evalsMap.set(String(m.id), m));
      localEvals.forEach((m) => evalsMap.set(String(m.id), m));
      const evals = Array.from(evalsMap.values());

      const doDelete = async () => {
        // Cierre y actualización optimista en 0ms
        setConfirmDelete(null);
        const prevCiclos = ciclos;
        const remainingCiclos = ciclos.filter(c => c.id !== ciclo.id);
        setCiclos(remainingCiclos);

        if (ciclo.activo) {
          const anterior = remainingCiclos.find(c => !c.activo) || remainingCiclos[0] || null;
          if (anterior) {
            setCicloSel(anterior);
            setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> {`Ciclo eliminado. Se restauró: "${anterior.nombre}"`}</div>);
            dbPatch(`ciclos?id=eq.${anterior.id}`, { activo: true }).catch(() => {});
          } else {
            setCicloSel(null);
            setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Ciclo eliminado.</div>);
          }
        } else {
          setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Ciclo eliminado.</div>);
        }

        try {
          const delPromises = [];
          if (nutris?.length > 0) {
            delPromises.push(dbDel(`nutricion?id=in.(${nutris.map(n => n.id).join(",")})`));
          }
          if (ruts?.length > 0) {
            delPromises.push(dbDel(`rutinas?id=in.(${ruts.map(r => r.id).join(",")})`));
          }
          if (evals.length > 0) {
            delPromises.push(dbDel(`metricas_progreso?id=in.(${evals.map(m => m.id).join(",")})`));
          }
          delPromises.push(dbDel(`ciclos?id=eq.${ciclo.id}`));
          await Promise.all(delPromises);

          if (evals.length > 0) {
            const evalIdsSet = new Set(evals.map((m) => String(m.id)));
            updateQueryCache("metricas_progreso", (cachedList) => {
              if (!Array.isArray(cachedList)) return [];
              return cachedList.filter((m) => !evalIdsSet.has(String(m.id)) && String(m.ciclo_id) !== String(ciclo.id));
            });
            setAllMetricas((prev) => prev.filter((m) => !evalIdsSet.has(String(m.id))));
            if (typeof window !== "undefined" && selected?.id) {
              window.dispatchEvent(
                new CustomEvent("flux:metricas-updated", {
                  detail: { clienteId: selected.id, source: "ProgramarCliente" },
                })
              );
            }
          }

          invalidateCache("ciclos");
          loadCiclos(null, { forceFresh: true });
          loadData(undefined, { silent: true, forceFresh: true });
          notifyPlanUpdate("ciclos");
        } catch(err) {
          if (!isOfflineError(err)) {
            setCiclos(prevCiclos);
            setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> { err.message }</div>); 
          }
        }
      };

      const totalItems = (nutris?.length || 0) + (ruts?.length || 0) + evals.length;
      if (totalItems > 0) {
        const parts = [];
        if (ruts?.length > 0) parts.push(`${ruts.length} rutina(s)`);
        if (nutris?.length > 0) parts.push(`${nutris.length} plan(es) de nutrición`);
        if (evals.length > 0) parts.push(`${evals.length} evaluación(es)`);
        setConfirmDelete({
          title: "¡Cuidado! Eliminar ciclo completo",
          description: `Este ciclo contiene ${parts.join(", ")}. Si continúas, se destruirá todo su contenido permanentemente sin dejar datos huérfanos.`,
          confirmText: "Eliminar todo",
          danger: true,
          icon: "alert",
          onConfirm: doDelete
        });
      } else {
        setConfirmDelete({
          title: `¿Eliminar "${ciclo.nombre}"?`,
          description: "Esta acción no se puede deshacer.",
          confirmText: "Eliminar",
          danger: true,
          icon: "trash",
          onConfirm: doDelete
        });
      }
    } catch(e) { 
      if (!isOfflineError(e)) {
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> { e.message }</div>); 
      }
    }
  };

  // ── Operaciones de Planes (Ciclos) ──
  const getCycleWeeks = (c) => c?.nombre?.includes("|") ? parseInt(c.nombre.split("|")[1], 10) || 4 : 4;

  const handlePlanStartChange = (newStart) => {
    if (!newStart) return;
    const currentDays = Number(planForm.dias) || 28;
    const newEnd = addDaysToDate(newStart, currentDays - 1);
    setPlanForm(p => ({
      ...p,
      fecha_inicio: newStart,
      fecha_fin: newEnd
    }));
  };

  const handlePlanWeeksChange = (newWeeks) => {
    const w = Math.max(1, parseInt(newWeeks, 10) || 1);
    const d = w * 7;
    const newEnd = addDaysToDate(planForm.fecha_inicio, d - 1);
    setPlanForm(p => ({
      ...p,
      semanas: w,
      dias: d,
      fecha_fin: newEnd
    }));
  };

  const handlePlanDaysChange = (newDays) => {
    const d = Math.max(1, parseInt(newDays, 10) || 1);
    const w = Math.max(1, Math.round(d / 7));
    const newEnd = addDaysToDate(planForm.fecha_inicio, d - 1);
    setPlanForm(p => ({
      ...p,
      dias: d,
      semanas: w,
      fecha_fin: newEnd
    }));
  };

  const handlePlanEndChange = (newEnd) => {
    if (!newEnd) return;
    if (newEnd < planForm.fecha_inicio) return;
    const d = Math.max(1, diffDaysBetween(planForm.fecha_inicio, newEnd));
    const w = Math.max(1, Math.round(d / 7));
    setPlanForm(p => ({
      ...p,
      fecha_fin: newEnd,
      dias: d,
      semanas: w
    }));
  };

  const openCreatePlan = () => {
    setPlanModalMode("create");
    setEditingCycle(null);
    setHasPatientData(false);
    setCheckingPatientData(false);

    let suggestedStart = toDateStr(new Date());
    const activeCycle = ciclos.find(c => c.activo) || ciclos[0];
    if (activeCycle) {
      const parsedOld = parseCycleData(activeCycle);
      const oldEnd = addDaysToDate(activeCycle.fecha_inicio, (parsedOld.dias || (parsedOld.semanas * 7)) - 1);
      const dayAfterOld = addDaysToDate(oldEnd, 1);
      if (dayAfterOld > suggestedStart) suggestedStart = dayAfterOld;
    }

    const defaultDays = 28;
    const defaultWeeks = 4;
    const defaultEnd = addDaysToDate(suggestedStart, defaultDays - 1);
    const prevServices = activeCycle
      ? parseCycleData(activeCycle, clinicalRec?.servicios_activos).servicios
      : (clinicalRec?.servicios_activos || { nutricion: true, entrenamiento: true });

    setPlanForm({
      fecha_inicio: suggestedStart,
      semanas: defaultWeeks,
      dias: defaultDays,
      fecha_fin: defaultEnd,
      servicios: { ...prevServices },
      enfoque: "",
      clonarAnterior: ciclos.length > 0,
      migrarMarcas: true,
    });

    setShowPlanModal(true);
  };

  useEffect(() => {
    const onRequestCreatePlan = (ev) => {
      const targetId = ev?.detail?.clienteId;
      if (targetId && selected?.id && String(targetId) !== String(selected.id)) return;
      openCreatePlan();
    };
    window.addEventListener("flux:request-create-plan", onRequestCreatePlan);
    return () => window.removeEventListener("flux:request-create-plan", onRequestCreatePlan);
  }, [selected?.id, ciclos, clinicalRec]);

  const openEditPlan = async (ciclo) => {
    setPlanModalMode("edit");
    setEditingCycle(ciclo);
    const parsed = parseCycleData(ciclo, clinicalRec?.servicios_activos);
    const start = ciclo.fecha_inicio || toDateStr(new Date());
    const dias = parsed.dias || (parsed.semanas * 7);
    const fin = addDaysToDate(start, dias - 1);

    setPlanForm({
      fecha_inicio: start,
      semanas: parsed.semanas,
      dias: dias,
      fecha_fin: fin,
      servicios: { ...parsed.servicios },
      enfoque: parsed.enfoque,
      clonarAnterior: false,
    });

    setShowPlanModal(true);
    setHasPatientData(false);
    setCheckingPatientData(true);

    try {
      const hoy = toDateStr(new Date());
      const yaInicio = start <= hoy;
      let tieneDatos = false;

      if (yaInicio && selected?.id) {
        // 1. Verificar registros en nutrición_progreso para días de este ciclo
        const nutris = await dbGet(`nutricion?ciclo_id=eq.${ciclo.id}&select=id,nutricion_dias(id)`).catch(() => []);
        const diaIds = [];
        if (Array.isArray(nutris)) {
          nutris.forEach(n => {
            (n.nutricion_dias || []).forEach(d => { if (d.id) diaIds.push(d.id); });
          });
        }
        if (diaIds.length > 0) {
          const npRows = await dbGet(`nutricion_progreso?cliente_id=eq.${selected.id}&dia_id=in.(${diaIds.join(",")})&limit=1`).catch(() => []);
          if (Array.isArray(npRows) && npRows.length > 0) {
            tieneDatos = true;
          }
        }

        // 2. Si aún no, verificar en rutinas de este ciclo
        if (!tieneDatos) {
          const ruts = await dbGet(`rutinas?ciclo_id=eq.${ciclo.id}&select=id,ejercicios(id)`).catch(() => []);
          const ejIds = [];
          if (Array.isArray(ruts)) {
            ruts.forEach(r => {
              (r.ejercicios || []).forEach(ej => { if (ej.id) ejIds.push(ej.id); });
            });
          }
          if (ejIds.length > 0) {
            const pRows = await dbGet(`progreso?cliente_id=eq.${selected.id}&ejercicio_id=in.(${ejIds.join(",")})&limit=1`).catch(() => []);
            if (Array.isArray(pRows) && pRows.length > 0) {
              tieneDatos = true;
            }
          }
        }
      }

      setHasPatientData(tieneDatos);
    } catch (err) {
      console.warn("Error al verificar datos del ciclo:", err);
    } finally {
      setCheckingPatientData(false);
    }
  };

  const savePlan = async () => {
    setSaving(true);
    try {
      const start = new Date(planForm.fecha_inicio + "T12:00:00");
      const end = new Date(planForm.fecha_fin + "T12:00:00");
      const options = { day: "numeric", month: "short" };
      const rangeStr = `${start.toLocaleDateString("es-ES", options)} - ${end.toLocaleDateString("es-ES", options)}`;

      const sList = [];
      if (planForm.servicios.nutricion) sList.push("nutri");
      if (planForm.servicios.entrenamiento) sList.push("entreno");
      const serviciosStr = sList.join(",");

      if (planModalMode === "edit" && editingCycle) {
        // ── EDICIÓN DE PLAN EXISTENTE ──
        const existingParts = (editingCycle.nombre || "").split("|");
        const ordinalMatch = existingParts[0].match(/^([^\(]+)/);
        const prefix = ordinalMatch ? ordinalMatch[1].trim() : `${editingCycle.nombre.split(" ")[0] || "1º"} Plan`;
        const baseFinalName = `${prefix} (${rangeStr})|${planForm.semanas}|${serviciosStr}|${planForm.dias}|${(planForm.enfoque || "").trim()}`;
        const finalName = withCycleStepGoal(baseFinalName, extractCycleStepGoal(editingCycle));

        await dbPatch(`ciclos?id=eq.${editingCycle.id}`, {
          nombre: finalName,
          fecha_inicio: planForm.fecha_inicio,
        });

        const updatedCycle = {
          ...editingCycle,
          nombre: finalName,
          fecha_inicio: planForm.fecha_inicio,
        };

        // Actualización optimista inmediata en 0ms
        setCiclos(prev => prev.map(c => c.id === updatedCycle.id ? updatedCycle : c));
        if (cicloSel?.id === updatedCycle.id) {
          setCicloSel(updatedCycle);
        }

        invalidateCache("ciclos");
        updateQueryCache(`ciclos?cliente_id=eq.${selected.id}&order=created_at.desc`, (old) => {
          if (!Array.isArray(old)) return [updatedCycle];
          return old.map(c => (c.id === updatedCycle.id ? updatedCycle : c));
        });

        if (cicloSel?.id === editingCycle.id) {
          const nextRec = {
            ...(clinicalRec || {}),
            servicios_activos: { ...planForm.servicios }
          };
          setClinicalRec(nextRec);
          saveClinicalRecord(selected.id, nextRec).catch(() => {});
        }

        setShowPlanModal(false);
        setMsg(
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-green-500" /> Plan actualizado exitosamente
          </div>
        );
        await loadCiclos(editingCycle.id, { forceFresh: true });
        await loadData(updatedCycle, { silent: true, forceFresh: true });
        notifyPlanUpdate("ciclos");
      } else {
        // ── CREACIÓN DE NUEVO PLAN ──
        const idx = ciclos.length;
        const ordinal = ORDINALES[idx] || `${idx + 1}º`;
        const finalName = `${ordinal} Plan (${rangeStr})|${planForm.semanas}|${serviciosStr}|${planForm.dias}|${(planForm.enfoque || "").trim()}`;

        if (ciclos.some((c) => c.activo)) {
          await dbPatch(`ciclos?cliente_id=eq.${selected.id}&activo=eq.true`, { activo: false });
        }
        const cRes = await dbPost("ciclos", {
          cliente_id: selected.id,
          nombre: finalName,
          fecha_inicio: planForm.fecha_inicio,
          activo: true,
        });

        const newCiclo = cRes[0];

        // Actualización optimista inmediata en 0ms para desbloquear herramientas de abajo
        setCiclos(prev => [
          newCiclo,
          ...prev.filter(c => c.id !== newCiclo.id).map(c => ({ ...c, activo: false }))
        ]);
        setCicloSel(newCiclo);
        if (selected?.id) sessionStorage.setItem(`flux_programar_ciclo_${selected.id}`, newCiclo.id);

        invalidateCache("ciclos");
        updateQueryCache(`ciclos?cliente_id=eq.${selected.id}&order=created_at.desc`, (old) => {
          const prev = Array.isArray(old) ? old : [];
          return [newCiclo, ...prev.filter(c => c.id !== newCiclo.id).map(c => ({ ...c, activo: false }))];
        });

        // Sincronizar servicios en expediente clínico
        const nextRec = {
          ...(clinicalRec || {}),
          servicios_activos: { ...planForm.servicios }
        };
        setClinicalRec(nextRec);
        saveClinicalRecord(selected.id, nextRec).catch(() => {});

        // Clonar plan anterior si fue solicitado
        const cicloAnterior = ciclos.find((c) => c.activo) || ciclos[0];
        if (planForm.clonarAnterior && cicloAnterior) {
          try {
            // 1. Clonar Nutrición
            const oldNutris = await dbGet(`nutricion?ciclo_id=eq.${cicloAnterior.id}`).catch(() => []);
            if (oldNutris && oldNutris.length > 0) {
              const oldN = oldNutris[0];
              const nRes = await dbPost("nutricion", {
                cliente_id: selected.id,
                ciclo_id: newCiclo.id,
                calorias: oldN.calorias || 0,
                proteina: oldN.proteina || 0,
                carbohidratos: oldN.carbohidratos || 0,
                grasas: oldN.grasas || 0,
              });
              const newN = nRes && nRes[0];
              if (newN) {
                const oldDias = await dbGet(`nutricion_dias?nutricion_id=eq.${oldN.id}&select=*,comidas(*)&order=orden.asc`).catch(() => []);
                if (Array.isArray(oldDias)) {
                  for (const od of oldDias) {
                    const dRes = await dbPost("nutricion_dias", {
                      nutricion_id: newN.id,
                      dia: od.dia,
                      orden: od.orden || 0,
                    });
                    const newD = dRes && dRes[0];
                    if (newD && od.comidas && od.comidas.length > 0) {
                      const comsData = od.comidas.map((c, cIdx) => ({
                        dia_id: newD.id,
                        hora: c.hora || "",
                        nombre: c.nombre || `Comida ${cIdx + 1}`,
                        opcion1: c.opcion1 || "",
                        opcion2: c.opcion2 || "",
                        calorias: +c.calorias || 0,
                        proteina: +c.proteina || 0,
                        carbohidratos: +c.carbohidratos || 0,
                        grasas: +c.grasas || 0,
                        foto_url: c.foto_url || "",
                        orden: c.orden != null ? c.orden : cIdx,
                      }));
                      await dbPost("comidas", comsData);
                    }
                  }
                }
              }
            }

            // 2. Clonar Rutinas (con migración opcional de últimas marcas reales alcanzadas)
            const oldRuts = await dbGet(`rutinas?ciclo_id=eq.${cicloAnterior.id}&select=*,ejercicios(*)&order=orden.asc`).catch(() => []);
            if (Array.isArray(oldRuts) && oldRuts.length > 0) {
              let progByEjVar = new Map();
              if (planForm.migrarMarcas) {
                const oldEjIds = oldRuts.flatMap((r) => (r.ejercicios || []).map((ej) => ej.id)).filter(Boolean);
                if (oldEjIds.length > 0) {
                  const progRes = await fetchPagedProgresoRows(dbGetFresh, selected.id, `ejercicio_id=in.(${oldEjIds.join(",")})`).catch(() => ({ rows: [] }));
                  (Array.isArray(progRes?.rows) ? progRes.rows : []).forEach((pr) => {
                    const mapKey = `${pr.ejercicio_id}:${pr.variante_id || "original"}`;
                    if (!progByEjVar.has(mapKey)) progByEjVar.set(mapKey, []);
                    progByEjVar.get(mapKey).push(pr);
                  });
                }
              }

              savingRutinaRef.current = true;
              try {
                for (const r of oldRuts) {
                  const rRes = await dbPost("rutinas", {
                    cliente_id: selected.id,
                    ciclo_id: newCiclo.id,
                    nombre: r.nombre,
                    semanas: r.semanas || planForm.semanas,
                    orden: r.orden || 0,
                  });
                  const newR = rRes && rRes[0];
                  if (newR && r.ejercicios && r.ejercicios.length > 0) {
                    const ejsData = r.ejercicios.map((ej, ejIdx) => {
                      const migrated = planForm.migrarMarcas
                        ? migrateClonedExerciseWithProgress(ej, progByEjVar)
                        : {
                            reps_sugeridas: +ej.reps_sugeridas || +ej.repeticiones || 10,
                            peso_sugerido: (ej.peso_sugerido !== "" && ej.peso_sugerido !== null && ej.peso_sugerido !== undefined && !isNaN(ej.peso_sugerido)) ? Number(ej.peso_sugerido) : null,
                            series_detalle: normalizeSeriesDetalle(ej.series_detalle),
                            alternativas: (ej.alternativas || []).map(alt => ({
                              ...alt,
                              peso_sugerido: (alt.peso_sugerido !== "" && alt.peso_sugerido !== null && alt.peso_sugerido !== undefined && !isNaN(alt.peso_sugerido)) ? Number(alt.peso_sugerido) : null,
                              series_detalle: normalizeSeriesDetalle(alt.series_detalle),
                            })),
                          };
                      return {
                        rutina_id: newR.id,
                        biblioteca_id: ej.biblioteca_id || null,
                        nombre: ej.nombre || ej.ejercicio || "",
                        gif_url: ej.gif_url || "",
                        grupo_muscular: ej.grupo_muscular || "",
                        tipo_movimiento: ej.tipo_movimiento || ej.tipo_ejercicio || "",
                        num_series: +ej.num_series || +ej.series || 4,
                        reps_sugeridas: migrated.reps_sugeridas,
                        peso_sugerido: migrated.peso_sugerido,
                        unidad: ej.unidad || "kg",
                        series_detalle: migrated.series_detalle,
                        ...extractOptionalExerciseFields(ej),
                        alternativas: migrated.alternativas,
                        orden: ej.orden != null ? ej.orden : ejIdx,
                      };
                    });
                    await persistEjerciciosSafe(ejsData);
                  }
                }
              } finally {
                savingRutinaRef.current = false;
              }
            }
          } catch (cloneErr) {
            console.warn("Aviso al clonar plan anterior:", cloneErr);
          }
        }

        setShowPlanModal(false);
        setSubtab("progreso");
        setTimeout(() => {
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("flux:open-new-evaluation", { detail: { ciclo: newCiclo, clienteId: selected?.id } }));
            window.dispatchEvent(new CustomEvent("flux:open-checkin", { detail: { ciclo: newCiclo, clienteId: selected?.id } }));
          }
        }, 150);
        setMsg(
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-green-500" /> Plan creado exitosamente
          </div>
        );
        await loadCiclos(newCiclo.id, { forceFresh: true });
        await loadData(newCiclo, { silent: true, forceFresh: true });
        notifyPlanUpdate("ciclos");

        if (!isMiPlan && selected.auth_id) {
          dbPost("notificaciones", {
            profile_id: selected.auth_id,
            titulo: "Nuevo plan disponible",
            mensaje: "Tu especialista ha creado un nuevo ciclo para ti.",
            tipo: "plan",
            link_url: "mi_plan",
            entidad_id: newCiclo.id,
          }, { headers: { Prefer: "return=minimal" } }).catch(() => {});
        }
      }
    } catch(e) { 
      setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> { e.message }</div>); 
    }
    setSaving(false);
  };

  const handleApplyNutriTemplate = async (tpl, applyOpts = {}) => {
    if (!selected) return;
    const { mode = "append", selectedIndices = null, applyMacros = false } = applyOpts || {};
    const allTplDias = Array.isArray(tpl.dias) ? tpl.dias : [];
    const sourceDias = Array.isArray(selectedIndices)
      ? allTplDias.filter((_, i) => selectedIndices.includes(i))
      : allTplDias;

    const baseDias = mode === "replace" ? [] : dias;
    if (isEstandar && (baseDias.length + sourceDias.length > 3)) {
      openPaywall("dias");
      return;
    }

    const prevDias = dias;
    const prevMacros = macros;
    const tplMacros = tpl.macros
      ? {
          calorias: Number(tpl.macros.calorias) || 0,
          proteina: Number(tpl.macros.proteina) || 0,
          carbohidratos: Number(tpl.macros.carbohidratos) || 0,
          grasas: Number(tpl.macros.grasas) || 0,
        }
      : null;
    const hasValidTplMacros = Boolean(
      tplMacros && (tplMacros.calorias > 0 || tplMacros.proteina > 0 || tplMacros.carbohidratos > 0 || tplMacros.grasas > 0)
    );
    const hasPatientMacros = Number(macros?.calorias || nutri?.calorias || 0) > 0;
    const shouldApplyMacros = hasValidTplMacros && (applyMacros === true || (!hasPatientMacros && applyMacros !== false));

    // 1. Actualización Optimista Instantánea en 0ms
    const nowTs = Date.now();
    const optimisticNewDias = sourceDias.map((d, i) => {
      const tempDiaId = `temp_tpl_dia_${nowTs}_${i}`;
      return {
        id: tempDiaId,
        nutricion_id: nutri?.id || "temp_nutri",
        dia: d.dia || `Día ${baseDias.length + i + 1}`,
        orden: baseDias.length + i,
        comidas: (d.comidas || []).map((c, cIdx) => {
          const optsList = Array.isArray(c.opciones) && c.opciones.length > 0
            ? c.opciones
            : parseMealOptions(c);
          const { opcion1, opcion2 } = formatMealOptionsKeepSmae(optsList, c);
          return {
            ...c,
            id: `temp_tpl_com_${nowTs}_${i}_${cIdx}`,
            dia_id: tempDiaId,
            hora: c.hora || "",
            nombre: c.nombre || `Comida ${cIdx + 1}`,
            opcion1: opcion1 || c.opcion1 || "",
            opcion2: opcion2 || c.opcion2 || "",
            opciones: optsList,
            calorias: +c.calorias || 0,
            proteina: +c.proteina || 0,
            carbohidratos: +c.carbohidratos || 0,
            grasas: +c.grasas || 0,
            foto_url: c.foto_url || c.imagen_url || "",
            orden: cIdx,
          };
        }),
      };
    });

    if (shouldApplyMacros) {
      setMacros(tplMacros);
    }
    setDias([...baseDias, ...optimisticNewDias]);
    updateQueryCache("nutricion_dias", (list) => {
      if (!Array.isArray(list)) return list;
      const filtered = mode === "replace"
        ? list.filter((d) => String(d.nutricion_id) !== String(nutri?.id))
        : list;
      return [...filtered, ...optimisticNewDias];
    });

    savingDiaRef.current = true;
    setSaving(true);
    try {
      let activeCiclo = cicloSel;
      if (!activeCiclo || (!activeCiclo.activo && ciclos.some((c) => c.activo))) {
        activeCiclo = ciclos.find((c) => c.activo) || activeCiclo;
      }
      if (!activeCiclo) {
        const start = new Date(planForm.fecha_inicio + "T12:00:00");
        const end = new Date(start);
        end.setDate(end.getDate() + 27);
        const options = { day: "numeric", month: "short" };
        const rangeStr = `${start.toLocaleDateString("es-ES", options)} - ${end.toLocaleDateString("es-ES", options)}`;
        const idx = ciclos.length;
        const ordinal = ORDINALES[idx] || `${idx + 1}º`;
        const finalName = `${ordinal} Plan (${rangeStr})|4`;
        if (ciclos.some((c) => c.activo)) {
          await dbPatch(`ciclos?cliente_id=eq.${selected.id}&activo=eq.true`, { activo: false });
        }
        const cRes = await dbPost("ciclos", {
          cliente_id: selected.id,
          nombre: finalName,
          fecha_inicio: planForm.fecha_inicio,
          activo: true
        });
        activeCiclo = cRes[0];
        setCiclos(prev => [activeCiclo, ...prev.filter(c => c.id !== activeCiclo.id).map(c => ({ ...c, activo: false }))]);
        setCicloSel(activeCiclo);
        invalidateCache("ciclos");
      }

      setCicloSel(activeCiclo);
      if (selected?.id) sessionStorage.setItem(`flux_programar_ciclo_${selected.id}`, activeCiclo.id);

      let currentNutri = nutri;
      if (!currentNutri) {
        const payload = {
          cliente_id: selected.id,
          calorias: shouldApplyMacros ? tplMacros.calorias : 0,
          proteina: shouldApplyMacros ? tplMacros.proteina : 0,
          carbohidratos: shouldApplyMacros ? tplMacros.carbohidratos : 0,
          grasas: shouldApplyMacros ? tplMacros.grasas : 0,
          ciclo_id: activeCiclo.id
        };
        const res = await dbPost("nutricion", payload);
        currentNutri = res[0];
        setNutri(currentNutri);
        if (shouldApplyMacros) setMacros(tplMacros);
      } else if (shouldApplyMacros) {
        setNutri((prev) => ({ ...prev, ...tplMacros }));
        setMacros(tplMacros);
        await dbPatch(`nutricion?id=eq.${currentNutri.id}`, tplMacros);
      }

      if (mode === "replace" && currentNutri?.id) {
        const existingIds = prevDias
          .map((d) => d.id)
          .filter((id) => id && !String(id).startsWith("temp_"));
        if (existingIds.length > 0) {
          await dbDel(`nutricion_dias?id=in.(${existingIds.join(",")})`);
        }
      }

      const diasPayload = sourceDias.map((d, i) => ({
        nutricion_id: currentNutri.id,
        dia: d.dia || `Día ${baseDias.length + i + 1}`,
        orden: baseDias.length + i,
      }));

      if (diasPayload.length > 0) {
        const creados = await dbPost("nutricion_dias", diasPayload);

        if (Array.isArray(creados) && creados.length > 0) {
          setDias((prev) =>
            prev.map((d) => {
              if (!String(d.id).startsWith("temp_tpl_dia_")) return d;
              const idxMatch = Number(String(d.id).split("_").pop());
              const createdMatch = creados[idxMatch] || creados.find((c) => c.dia === d.dia);
              return createdMatch ? { ...d, id: createdMatch.id, nutricion_id: currentNutri.id } : d;
            })
          );
        }

        const allComidasPayload = [];
        (creados || []).forEach((nuevoDia, dIdx) => {
          const sourceDia = sourceDias[dIdx];
          if (!nuevoDia || !sourceDia?.comidas?.length) return;
          sourceDia.comidas.forEach((c, cIdx) => {
            const optsList = Array.isArray(c.opciones) && c.opciones.length > 0
              ? c.opciones
              : parseMealOptions(c);
            const { opcion1, opcion2 } = formatMealOptionsKeepSmae(optsList, c);
            allComidasPayload.push({
              dia_id: nuevoDia.id,
              hora: c.hora || "",
              nombre: c.nombre || `Comida ${cIdx + 1}`,
              opcion1: opcion1 || c.opcion1 || "",
              opcion2: opcion2 || c.opcion2 || "",
              calorias: +c.calorias || 0,
              proteina: +c.proteina || 0,
              carbohidratos: +c.carbohidratos || 0,
              grasas: +c.grasas || 0,
              foto_url: c.foto_url || c.imagen_url || "",
              orden: cIdx,
            });
          });
        });

        if (allComidasPayload.length > 0) {
          await dbPost("comidas", allComidasPayload, { headers: { Prefer: "return=minimal" } });
        }
      }

      savingDiaRef.current = false;
      pendingCacheReloadRef.current = false;
      invalidateCache("nutricion_dias");
      invalidateCache("comidas");
      await loadData(activeCiclo, { silent: true, forceFresh: true });
      notifyPlanUpdate("nutricion");
      setMsg(
        <div className="flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-green-500" /> Plantilla "{tpl.nombre || "de nutrición"}" aplicada con éxito
        </div>
      );
    } catch (e) {
      savingDiaRef.current = false;
      if (!isOfflineError(e)) {
        setDias(prevDias);
        setMacros(prevMacros);
        setMsg(
          <div className="flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 text-red-500" /> Error aplicando plantilla: {e.message}
          </div>
        );
      }
    }
    setSaving(false);
  };

  const handleApplyRutinaTemplate = async (tpl, applyOpts = {}) => {
    if (!selected) return;
    const { mode = "append", selectedIndices = null, clearWeights = false } = applyOpts || {};
    const allTplRutinas = Array.isArray(tpl.rutinas) ? tpl.rutinas : [];
    const sourceRutinas = Array.isArray(selectedIndices)
      ? allTplRutinas.filter((_, i) => selectedIndices.includes(i))
      : allTplRutinas;

    const validExisting = mode === "replace" ? [] : rutinas.filter((r) => (r.ejercicios || []).length > 0);
    if (isEstandar && (validExisting.length + sourceRutinas.length > 3)) {
      openPaywall("rutinas");
      return;
    }

    const prevRutinas = rutinas;
    const nowTs = Date.now();
    const initialWeeks = cicloSel ? getCycleWeeks(cicloSel) : (parsedActiveCycle?.semanas || 4);

    // 1. Actualización Optimista Instantánea en 0ms
    const optimisticNewRutinas = sourceRutinas.map((r, i) => {
      const tempRutId = `temp_tpl_rut_${nowTs}_${i}`;
      return {
        id: tempRutId,
        cliente_id: selected.id,
        ciclo_id: cicloSel?.id || null,
        nombre: r.nombre || `Rutina ${validExisting.length + i + 1}`,
        semanas: initialWeeks,
        orden: validExisting.length + i,
        ejercicios: (r.ejercicios || []).map((rawEx, eIdx) => {
          const e = clearWeights ? stripWeightsFromTemplateExercise(rawEx) : rawEx;
          return {
            ...e,
            id: `temp_tpl_ej_${nowTs}_${i}_${eIdx}`,
            rutina_id: tempRutId,
            biblioteca_id: e.biblioteca_id || null,
            nombre: e.nombre || "",
            gif_url: e.gif_url || "",
            grupo_muscular: e.grupo_muscular || "",
            tipo_movimiento: e.tipo_movimiento || "",
            num_series: +e.num_series || 4,
            reps_sugeridas: +e.reps_sugeridas || 10,
            peso_sugerido: (e.peso_sugerido !== "" && e.peso_sugerido !== null && e.peso_sugerido !== undefined && !isNaN(e.peso_sugerido)) ? Number(e.peso_sugerido) : null,
            unidad: e.unidad || "kg",
            alternativas: (e.alternativas || []).map((alt) => ({
              ...alt,
              peso_sugerido: (alt.peso_sugerido !== "" && alt.peso_sugerido !== null && alt.peso_sugerido !== undefined && !isNaN(alt.peso_sugerido)) ? Number(alt.peso_sugerido) : null,
            })),
            orden: eIdx,
          };
        }),
      };
    });

    setRutinas([...validExisting, ...optimisticNewRutinas]);
    updateQueryCache("rutinas", (list) => {
      if (!Array.isArray(list)) return list;
      const base = mode === "replace"
        ? list.filter((r) => String(r.ciclo_id) !== String(cicloSel?.id))
        : list.filter((r) => (r.ejercicios || []).length > 0);
      return [...base, ...optimisticNewRutinas];
    });

    savingRutinaRef.current = true;
    setSaving(true);
    try {
      let activeCiclo = cicloSel;
      if (!activeCiclo || (!activeCiclo.activo && ciclos.some((c) => c.activo))) {
        activeCiclo = ciclos.find((c) => c.activo) || activeCiclo;
      }
      if (!activeCiclo) {
        const start = new Date(planForm.fecha_inicio + "T12:00:00");
        const end = new Date(start);
        end.setDate(end.getDate() + 27);
        const options = { day: "numeric", month: "short" };
        const rangeStr = `${start.toLocaleDateString("es-ES", options)} - ${end.toLocaleDateString("es-ES", options)}`;
        const idx = ciclos.length;
        const ordinal = ORDINALES[idx] || `${idx + 1}º`;
        const finalName = `${ordinal} Plan (${rangeStr})|4`;
        if (ciclos.some((c) => c.activo)) {
          await dbPatch(`ciclos?cliente_id=eq.${selected.id}&activo=eq.true`, { activo: false });
        }
        const cRes = await dbPost("ciclos", {
          cliente_id: selected.id,
          nombre: finalName,
          fecha_inicio: planForm.fecha_inicio,
          activo: true
        });
        activeCiclo = cRes[0];
        setCiclos(prev => [activeCiclo, ...prev.filter(c => c.id !== activeCiclo.id).map(c => ({ ...c, activo: false }))]);
        setCicloSel(activeCiclo);
        invalidateCache("ciclos");
      }

      if (mode === "replace") {
        const toDeleteIds = prevRutinas
          .filter((r) => !String(r.id).startsWith("temp_") && (!activeCiclo?.id || String(r.ciclo_id) === String(activeCiclo.id)))
          .map((r) => r.id);
        if (toDeleteIds.length > 0) {
          await dbDel(`rutinas?id=in.(${toDeleteIds.join(",")})`);
        }
      } else {
        // Limpiar rutinas fantasma vacías (0 ejercicios) en este ciclo si existían
        const existingEmpty = prevRutinas.filter(
          (r) => !String(r.id).startsWith("temp_") && (r.ejercicios || []).length === 0 && r.ciclo_id === activeCiclo.id
        );
        for (const er of existingEmpty) {
          try { await dbDel(`rutinas?id=eq.${er.id}`); } catch(_) {}
        }
      }

      const currentValidCount = validExisting.filter((r) => r.ciclo_id === activeCiclo.id).length;
      const cycleWeeks = getCycleWeeks(activeCiclo) || 4;

      const rutinasPayload = sourceRutinas.map((r, i) => ({
        cliente_id: selected.id,
        ciclo_id: activeCiclo.id,
        nombre: r.nombre || `Rutina ${currentValidCount + i + 1}`,
        semanas: cycleWeeks,
        orden: currentValidCount + i,
      }));

      if (rutinasPayload.length > 0) {
        const creadas = await dbPost("rutinas", rutinasPayload);

        if (Array.isArray(creadas) && creadas.length > 0) {
          setRutinas((prev) =>
            prev.map((r) => {
              if (!String(r.id).startsWith("temp_tpl_rut_")) return r;
              const idxMatch = Number(String(r.id).split("_").pop());
              const createdMatch = creadas[idxMatch] || creadas.find((c) => c.nombre === r.nombre);
              return createdMatch ? { ...r, id: createdMatch.id, ciclo_id: activeCiclo.id } : r;
            })
          );
        }

        const allEjerciciosPayload = [];
        (creadas || []).forEach((nuevaRutina, rIdx) => {
          const sourceRut = sourceRutinas[rIdx];
          if (!nuevaRutina || !sourceRut?.ejercicios?.length) return;
          sourceRut.ejercicios.forEach((rawEx, eIdx) => {
            const e = clearWeights ? stripWeightsFromTemplateExercise(rawEx) : rawEx;
            allEjerciciosPayload.push({
              rutina_id: nuevaRutina.id,
              biblioteca_id: e.biblioteca_id || null,
              nombre: e.nombre || "",
              gif_url: e.gif_url || "",
              grupo_muscular: e.grupo_muscular || "",
              tipo_movimiento: e.tipo_movimiento || "",
              num_series: +e.num_series || 4,
              reps_sugeridas: +e.reps_sugeridas || 10,
              peso_sugerido: (e.peso_sugerido !== "" && e.peso_sugerido !== null && e.peso_sugerido !== undefined && !isNaN(e.peso_sugerido)) ? Number(e.peso_sugerido) : null,
              unidad: e.unidad || "kg",
              series_detalle: normalizeSeriesDetalle(e.series_detalle),
              ...extractOptionalExerciseFields(e),
              alternativas: (e.alternativas || []).map((alt) => ({
                ...alt,
                peso_sugerido: (alt.peso_sugerido !== "" && alt.peso_sugerido !== null && alt.peso_sugerido !== undefined && !isNaN(alt.peso_sugerido)) ? Number(alt.peso_sugerido) : null,
                series_detalle: normalizeSeriesDetalle(alt.series_detalle),
              })),
              orden: eIdx,
            });
          });
        });

        if (allEjerciciosPayload.length > 0) {
          await persistEjerciciosSafe(allEjerciciosPayload);
        }
      }

      savingRutinaRef.current = false;
      pendingCacheReloadRef.current = false;
      setCicloSel(activeCiclo);
      if (selected?.id) sessionStorage.setItem(`flux_programar_ciclo_${selected.id}`, activeCiclo.id);
      invalidateCache("rutinas");
      invalidateCache("ejercicios");
      await loadData(activeCiclo, { silent: true, forceFresh: true });
      notifyPlanUpdate("rutinas");
      if (!isMiPlan && selected?.auth_id) {
        dbPost("notificaciones", {
          profile_id: selected.auth_id,
          titulo: "Nuevo plan asignado",
          mensaje: `Tu especialista te ha asignado el plan "${tpl.nombre || "de entrenamiento"}".`,
          tipo: "plan",
          link_url: "nutricion",
          entidad_id: activeCiclo?.id || selected.id
        }, { headers: { Prefer: "return=minimal" } }).catch(() => {});
      }
      setMsg(
        <div className="flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-green-500" /> Plantilla "{tpl.nombre || "de rutinas"}" aplicada con éxito
        </div>
      );
    } catch (e) {
      savingRutinaRef.current = false;
      if (!isOfflineError(e)) {
        setRutinas(prevRutinas);
        setMsg(
          <div className="flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 text-red-500" /> Error aplicando plantilla: {e.message}
          </div>
        );
      }
    }
    setSaving(false);
  };

  const interceptNoPlan = () => {
    if (isTemplateMode) return false;
    if (!cicloSel) {
      setShowPlanModal(true);
      return true;
    }
    return false;
  };

  const isEstandarLimit = (listLength, feature = "dias") => {
    if (isEstandar) {
      if (listLength >= 3) {
        openPaywall(feature);
        return true;
      }
    }
    return false;
  };

  const getClinicalSuggestedWater = () => {
    const evalMetrica = cycleMetrica || latestMetrica || null;
    const pesoActual = parseFloat(evalMetrica?.peso || selected?.peso) || 0;
    if (pesoActual <= 0) return "2.5";
    let litros = pesoActual * 0.035;
    const diasEj = parseFloat(evalMetrica?.dias_ejercicio_actual) || 0;
    const faf = parseFloat(evalMetrica?.eval_faf || smartPrescription?.faf) || 1.2;
    if (diasEj >= 5 || faf >= 1.725) {
      litros += 0.5;
    } else if (diasEj >= 3 || faf >= 1.55) {
      litros += 0.3;
    } else if (diasEj >= 1 || faf >= 1.375) {
      litros += 0.15;
    }
    return (Math.round(litros * 10) / 10).toFixed(1);
  };

  const openNewDia  = () => { 
    if (interceptNoPlan()) return; 
    if (isEstandarLimit(dias.length)) return;
    loadHistorial({ force: true });
    setEditDia(null); 
    const suggestedWater = getClinicalSuggestedWater();
    setDiaForm({ 
      dia:"", 
      diasSeleccionados:[], 
      tituloPersonalizado:"", 
      aguaLitros: suggestedWater,
      suplementos: "",
      smaeMap: {},
      orden:dias.length, 
      comidas:[{ 
        _dndId: Math.random().toString(36).slice(2,9), 
        hora:"08:00 AM", 
        nombre:"", 
        opciones: [""],
        opcion1:"", 
        opcion2:"", 
        smaeMap: {},
        calorias:"", 
        proteina:"", 
        carbohidratos:"", 
        grasas:"", 
        foto_url:"",
        alertaClinica: null
      }] 
    }); 
    setShowDiaModal(true); 
  };
  const openEditDia = (d) => { 
    const meta = parseDiaMetadata(d.dia || "");
    const parsedSmae = parseSmaeString(meta.smae || "");
    const initialEqMap = {};

    setEditDia(d); 
    setSmaePanelExpanded(Object.keys(parsedSmae).length > 0);
    const mappedComidas = (d.comidas || []).map((c, mealIdx) => {
      const { opciones: structuredOpts, ingredientesPorOpcion } = parseMealOptionsStructured(c);
      const extractedMealSmae = extractSmaeMapFromMealText(c.opcion1 || "");
      const finalMealSmae =
        c.smaeMap && Object.keys(c.smaeMap).length > 0
          ? { ...c.smaeMap }
          : extractedMealSmae.smaeMap && Object.keys(extractedMealSmae.smaeMap).length > 0
          ? extractedMealSmae.smaeMap
          : {};

      // Si es una comida anterior que tenía smaeMap pero aún no tenía [INGS:...], reconstruir sus alimentos SMAE
      let ings0 = ingredientesPorOpcion[0] || [];
      if (ings0.length === 0 && Object.keys(finalMealSmae).length > 0) {
        ings0 = resolveDishStructuredIngredients({
          nombre: c.nombre || "",
          texto: structuredOpts[0] || "",
          smae_equivalentes: finalMealSmae,
        });
      }

      const opcionesIngredientes = {};
      const ingredientesEq = {};
      const opcionesPendienteIa = {};
      const opcionesIdea = { ...(c.opcionesIdea || {}) };

      structuredOpts.forEach((optTxt, optIdx) => {
        const listForOpt = optIdx === 0 ? ings0 : (ingredientesPorOpcion[optIdx] || []);
        opcionesIngredientes[optIdx] = listForOpt.map((it) => it.nombre);
        const eqObj = {};
        listForOpt.forEach((it) => {
          eqObj[it.nombre] = it.eq;
          initialEqMap[`${mealIdx}_${optIdx}_${it.nombre}`] = it.eq;
        });
        ingredientesEq[optIdx] = eqObj;
        opcionesPendienteIa[optIdx] = !String(optTxt || "").trim() && listForOpt.length > 0;

        if (!opcionesIdea[optIdx] && typeof optTxt === "string" && optTxt.includes("\n\n")) {
          const firstLine = optTxt.split("\n\n")[0].trim();
          if (firstLine && firstLine.length <= 90 && !firstLine.startsWith("•")) {
            opcionesIdea[optIdx] = firstLine;
          }
        }
      });

      return {
        ...c,
        _dndId: String(c.id || Math.random().toString(36).slice(2,9)),
        opciones: structuredOpts.length > 0 ? structuredOpts : [extractedMealSmae.cleanText || c.opcion1 || ""],
        ingredientesSeleccionados: opcionesIngredientes[0] || [],
        opcionesIngredientes,
        ingredientesEq,
        opcionesPendienteIa,
        opcionesIdea,
        smaeMap: finalMealSmae,
        alertaClinica: null
      };
    });

    setIngredientEqMap((prev) => ({ ...prev, ...initialEqMap }));
    setDiaForm({ 
      dia:d.dia, 
      diasSeleccionados: meta.dayCode && meta.dayCode !== "S/D" ? [meta.dayCode] : [],
      tituloPersonalizado: meta.titulo || "",
      aguaLitros: meta.agua || getClinicalSuggestedWater(),
      suplementos: meta.suplementos || "",
      smaeMap: parsedSmae,
      orden:d.orden, 
      comidas: mappedComidas
    }); 
    setShowDiaModal(true); 
  };

  const saveDia = async () => {
    // 0. Detectar comidas/opciones que tienen ingredientes SMAE y requieren redacción automática con IA al guardar
    const batchItemsToGenerate = [];
    (diaForm.comidas || []).forEach((c, mealIdx) => {
      const optsList = c.opciones && c.opciones.length > 0 ? c.opciones : [c.opcion1 || ""];
      optsList.forEach((optTxt, optIdx) => {
        const names =
          optIdx === 0
            ? c.ingredientesSeleccionados || []
            : c.opcionesIngredientes?.[optIdx] || [];
        if (names.length === 0) return;
        const isPendingIa =
          Boolean(c.opcionesPendienteIa?.[optIdx]) || !String(optTxt || "").trim();
        if (!isPendingIa) return;

        const eqSource = c.ingredientesEq?.[optIdx] || {};
        const structuredItems = names.map((ingNombre) => ({
          nombre: ingNombre,
          eq: Number(eqSource[ingNombre] ?? ingredientEqMap[`${mealIdx}_${optIdx}_${ingNombre}`] ?? 1),
        }));
        const computed = computeSmaeFromIngredientItems(structuredItems);
        const baseMeta = c.opcionesPlatilloBase?.[optIdx] || null;
        let baseDishPayload = null;
        if (baseMeta && (baseMeta.nombre || baseMeta.texto)) {
          const baseSet = new Set(baseMeta.baseNames || []);
          const baseIngs = computed.details
            .filter((d) => baseSet.has(d.nombre))
            .map((d) => d.label || d.nombre);
          const extraIngs = computed.details
            .filter((d) => !baseSet.has(d.nombre))
            .map((d) => d.label || d.nombre);
          baseDishPayload = {
            nombre: baseMeta.nombre,
            texto: baseMeta.texto,
            baseIngredientes: baseIngs.length > 0 ? baseIngs : computed.details.map((d) => d.label || d.nombre),
            extraIngredientes: extraIngs,
          };
        }
        batchItemsToGenerate.push({
          key: `${mealIdx}_${optIdx}`,
          mealIdx,
          optIdx,
          mealNombre: c.nombre || `Comida ${mealIdx + 1}`,
          dishIdea: String(c.opcionesIdea?.[optIdx] || baseMeta?.nombre || "").trim(),
          baseDish: baseDishPayload,
          ingredientes: computed.details.map((d) => d.label || d.nombre),
          targetMacros: {
            calorias: computed.totalKcal,
            proteina: computed.totalProt,
            carbohidratos: computed.totalCarbs,
            grasas: computed.totalGrasas,
          },
        });
      });
    });

    let generatedRecipesMap = {};
    if (batchItemsToGenerate.length > 0) {
      setSaving(true);
      try {
        generatedRecipesMap = await generateBatchDishesFromIngredientsWithAi({
          itemsToGenerate: batchItemsToGenerate,
          cliente: selected,
          clinicalRec,
        });
      } catch (err) {
        console.warn("Fallback en redacción IA al guardar día:", err);
      } finally {
        setSaving(false);
      }
    }

    const formSnap = {
      ...diaForm,
      diasSeleccionados: [...(diaForm.diasSeleccionados || [])],
      comidas: (diaForm.comidas || []).map((c, mealIdx) => {
        const rawOpts = [...(c.opciones && c.opciones.length > 0 ? c.opciones : [c.opcion1 || ""])];
        const serializedOptsWithIngs = rawOpts.map((optTxt, optIdx) => {
          const genKey = `${mealIdx}_${optIdx}`;
          const finalCleanTxt = generatedRecipesMap[genKey]?.texto || optTxt || "";
          const names =
            optIdx === 0
              ? c.ingredientesSeleccionados || []
              : c.opcionesIngredientes?.[optIdx] || [];
          const eqSource = c.ingredientesEq?.[optIdx] || {};
          const structuredItems = names.map((ingNombre) => ({
            nombre: ingNombre,
            eq: Number(eqSource[ingNombre] ?? ingredientEqMap[`${mealIdx}_${optIdx}_${ingNombre}`] ?? 1),
          }));
          return embedMealIngredientsInText(finalCleanTxt, structuredItems);
        });

        const cleanOptsForState = rawOpts.map((optTxt, optIdx) => {
          const genKey = `${mealIdx}_${optIdx}`;
          return generatedRecipesMap[genKey]?.texto || optTxt || "";
        });

        const { opcion1, opcion2 } = formatMealOptions(serializedOptsWithIngs);
        const opcion1WithSmae = embedSmaeMapInMealText(opcion1, c.smaeMap || {});
        return {
          ...c,
          opciones: cleanOptsForState,
          opcion1: opcion1WithSmae,
          opcion2,
        };
      }),
    };
    const editDiaSnap = editDia;
    const prevDias = dias;

    if (isEstandar && !editDiaSnap) {
      const dSeleccionados = formSnap.diasSeleccionados || [];
      const creationDays = dSeleccionados.length > 0 ? dSeleccionados : ["S/D"];
      const remaining = Math.max(0, 3 - dias.length);
      if (creationDays.length > remaining) {
        setMsg(
          <div className="flex items-center gap-2">
            <span className="text-xl">⭐</span>
            <div>
              <strong>Límite de Plan Estándar.</strong>
              <div className="text-xs opacity-90 mt-0.5">
                {remaining <= 0
                  ? "Has alcanzado el límite de 3 días en el Plan Estándar. Ve a tu Membresía para adquirir Premium y tener días ilimitados."
                  : `Solo puedes agregar ${remaining} día${remaining > 1 ? "s" : ""} más (máximo 3 días en total). Seleccionaste ${creationDays.length} días.`}
              </div>
            </div>
          </div>
        );
        return;
      }
    }

    const dayCode = formSnap.diasSeleccionados?.length > 0 ? formSnap.diasSeleccionados[0] : "S/D";
    const serializedSmae = serializeSmaeMap(formSnap.smaeMap || {});
    const finalName = formatDiaMetadata({
      dayCode,
      titulo: formSnap.tituloPersonalizado,
      agua: formSnap.aguaLitros,
      suplementos: formSnap.suplementos,
      smae: serializedSmae
    });

    // 1. Actualización Optimista Instantánea en 0ms y cierre de modal inmediato
    let nextDiasList;
    if (editDiaSnap) {
      const optimisticComidas = formSnap.comidas.map((c, i) => ({
        ...c,
        id: c.id || `temp_${Date.now()}_${i}`,
        dia_id: editDiaSnap.id,
        hora: c.hora || "",
        nombre: c.nombre || "",
        opcion1: c.opcion1 || "",
        opcion2: c.opcion2 || "",
        opciones: c.opciones || [c.opcion1 || ""],
        calorias: +c.calorias || null,
        proteina: +c.proteina || null,
        carbohidratos: +c.carbohidratos || null,
        grasas: +c.grasas || null,
        foto_url: c.foto_url || "",
        orden: i,
      }));
      const optimisticDia = {
        ...editDiaSnap,
        dia: finalName,
        orden: formSnap.orden,
        comidas: optimisticComidas,
      };
      nextDiasList = prevDias.map(d => d.id === editDiaSnap.id ? optimisticDia : d);
      setDias(nextDiasList);
      if (!isTemplateMode) {
        updateQueryCache("nutricion_dias", (list) =>
          Array.isArray(list) ? list.map(d => d.id === editDiaSnap.id ? optimisticDia : d) : list
        );
      }
    } else {
      const dSeleccionados = formSnap.diasSeleccionados || [];
      const creationDays = dSeleccionados.length > 0 ? dSeleccionados : ["S/D"];
      let orderCounter = formSnap.orden;
      const optimisticNewDias = creationDays.map((dCode, idx) => {
        const optimisticDayName = formatDiaMetadata({
          dayCode: dCode,
          titulo: formSnap.tituloPersonalizado,
          agua: formSnap.aguaLitros,
          suplementos: formSnap.suplementos,
          smae: serializedSmae
        });
        const tempDiaId = `temp_dia_${Date.now()}_${idx}`;
        const dObj = {
          id: tempDiaId,
          nutricion_id: nutri?.id || "temp_nutri",
          dia: optimisticDayName,
          orden: orderCounter++,
          comidas: formSnap.comidas.map((c, i) => ({
            ...c,
            id: `temp_com_${Date.now()}_${idx}_${i}`,
            dia_id: tempDiaId,
            hora: c.hora || "",
            nombre: c.nombre || `Comida ${i + 1}`,
            opcion1: c.opcion1 || "",
            opcion2: c.opcion2 || "",
            opciones: c.opciones || [c.opcion1 || ""],
            calorias: +c.calorias || 0,
            proteina: +c.proteina || 0,
            carbohidratos: +c.carbohidratos || 0,
            grasas: +c.grasas || 0,
            foto_url: c.foto_url || "",
            orden: i,
          })),
        };
        return dObj;
      });
      nextDiasList = [...prevDias, ...optimisticNewDias];
      setDias(nextDiasList);
      if (!isTemplateMode) {
        updateQueryCache("nutricion_dias", (list) =>
          Array.isArray(list) ? [...list, ...optimisticNewDias] : list
        );
      }
    }

    setShowDiaModal(false);
    setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> {isTemplateMode ? "Día guardado en plantilla" : "Día guardado"}</div>);

    if (isTemplateMode) {
      syncTemplateSnapshot({ dias: nextDiasList });
      return;
    }

    // 2. Persistencia asíncrona en segundo plano (sin bloquear la interfaz)
    savingDiaRef.current = true;
    try {
      // Esperar subidas de fotos de comidas que sigan en curso
      const resolvedComidas = await Promise.all(
        formSnap.comidas.map(async (c, idx) => {
          let finalFotoUrl = c.foto_url || "";
          if (pendingPhotoUploadsRef.current[idx]) {
            try {
              const uploadedUrl = await pendingPhotoUploadsRef.current[idx];
              if (uploadedUrl) finalFotoUrl = uploadedUrl;
            } catch {}
          }
          return { ...c, foto_url: finalFotoUrl.startsWith("blob:") ? "" : finalFotoUrl };
        })
      );

      let currentNutri = nutri;
      if (!currentNutri) {
        const payload = { cliente_id: selected.id, calorias: 0, proteina: 0, carbohidratos: 0, grasas: 0 };
        if (cicloSel) payload.ciclo_id = cicloSel.id;
        const res = await dbPost("nutricion", payload);
        currentNutri = res[0];
        setNutri(currentNutri);
      }

      if (editDiaSnap && !String(editDiaSnap.id).startsWith("temp_")) {
        const diaId = editDiaSnap.id;

        const oldIds = (editDiaSnap.comidas || []).map(c => c.id).filter(id => id && !String(id).startsWith("temp_"));
        const newIds = resolvedComidas.filter(c => c.id && !String(c.id).startsWith("temp_")).map(c => c.id);
        const toDelete = oldIds.filter(id => !newIds.includes(id));

        const toUpdate = [];
        const toInsert = [];

        resolvedComidas.forEach((c, i) => {
          const data = {
            dia_id: diaId,
            hora: c.hora || "",
            nombre: c.nombre || "",
            opcion1: c.opcion1 || "",
            opcion2: c.opcion2 || "",
            calorias: +c.calorias || null,
            proteina: +c.proteina || null,
            carbohidratos: +c.carbohidratos || null,
            grasas: +c.grasas || null,
            foto_url: c.foto_url || "",
            orden: i,
          };
          if (c.id && !String(c.id).startsWith("temp_")) {
            data.id = c.id;
            toUpdate.push(data);
          } else {
            toInsert.push(data);
          }
        });

        const ops = [
          dbPatch(`nutricion_dias?id=eq.${diaId}`, { dia: finalName, orden: formSnap.orden }),
        ];
        if (toDelete.length > 0) {
          ops.push(dbDel(`comidas?id=in.(${toDelete.join(",")})`));
        }
        if (toUpdate.length > 0) {
          ops.push(
            dbUpsert("comidas?on_conflict=id", toUpdate, {
              headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            })
          );
        }
        if (toInsert.length > 0) {
          ops.push(
            dbPost("comidas", toInsert, {
              headers: { Prefer: "return=minimal" },
            })
          );
        }
        await Promise.all(ops);
      } else {
        const dSeleccionados = formSnap.diasSeleccionados || [];
        const creationDays = dSeleccionados.length > 0 ? dSeleccionados : ["S/D"];
        let orderCounter = formSnap.orden;

        const diasData = creationDays.map(dCode => {
          const optimisticDayName = formatDiaMetadata({
            dayCode: dCode,
            titulo: formSnap.tituloPersonalizado,
            agua: formSnap.aguaLitros,
            suplementos: formSnap.suplementos,
            smae: serializedSmae
          });
          const d = { nutricion_id: currentNutri.id, dia: optimisticDayName, orden: orderCounter };
          orderCounter++;
          return d;
        });

        const creados = await dbPost("nutricion_dias", diasData);

        if (Array.isArray(creados) && creados.length > 0) {
          setDias(prev => prev.map(d => {
            const match = creados.find(c => c.dia === d.dia && String(d.id).startsWith("temp_"));
            return match ? { ...d, id: match.id } : d;
          }));
          updateQueryCache("nutricion_dias", (cachedList) => {
            if (!Array.isArray(cachedList)) return cachedList;
            return cachedList.map(d => {
              const match = creados.find(c => c.dia === d.dia && String(d.id).startsWith("temp_"));
              return match ? { ...d, id: match.id } : d;
            });
          });
        }

        const comidasData = [];
        (creados || []).forEach(nuevoDia => {
          resolvedComidas.forEach((c, i) => {
            comidasData.push({
              dia_id: nuevoDia.id,
              hora: c.hora || "",
              nombre: c.nombre || "",
              opcion1: c.opcion1 || "",
              opcion2: c.opcion2 || "",
              calorias: +c.calorias || 0,
              proteina: +c.proteina || 0,
              carbohidratos: +c.carbohidratos || 0,
              grasas: +c.grasas || 0,
              foto_url: c.foto_url || "",
              orden: i,
            });
          });
        });

        if (comidasData.length > 0) {
          await dbPost("comidas", comidasData, {
            headers: { Prefer: "return=minimal" },
          });
        }
      }

      savingDiaRef.current = false;
      historialLoadedRef.current = false;
      await loadData(cicloSel, { silent: true, forceFresh: true });
      notifyPlanUpdate("nutricion_dias");

      if (!isMiPlan && selected?.auth_id) {
        const throttleKey = `flux_notif_nutri_${selected.id}`;
        const lastSent = Number(sessionStorage.getItem(throttleKey) || 0);
        if (Date.now() - lastSent > 3600000) {
          sessionStorage.setItem(throttleKey, String(Date.now()));
          dbPost("notificaciones", {
            profile_id: selected.auth_id,
            tipo: "plan",
            titulo: "Tu plan de nutrición ha sido actualizado",
            mensaje: `Tu nutriólogo actualizó tu plan nutricional para ${cicloSel?.nombre || "este ciclo"}. Revisa tus nuevas metas y opciones de comida.`,
            link_url: "nutricion",
            entidad_id: cicloSel?.id || selected.id,
          }).catch(() => {});
        }
      }
    } catch (e) {
      savingDiaRef.current = false;
      if (!isOfflineError(e)) {
        setDias(prevDias);
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {e.message}</div>);
      }
    }
  };

  const deleteDia = (d) => {
    const meta = parseDiaMetadata(d.dia || "");
    const diaTitulo = meta.titulo
      ? `${meta.dayCode && meta.dayCode !== "S/D" ? `${meta.dayCode} - ` : ""}${meta.titulo}`
      : (d.dia || "").split('|')[0] || "este día";
    setConfirmDelete({
      title: `¿Eliminar "${diaTitulo}"?`,
      description: "Esta acción eliminará el día y todas sus comidas asociadas permanentemente.",
      confirmText: "Eliminar día",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        const prevDias = dias;
        const nextDias = prevDias.filter(x => x.id !== d.id);
        // Eliminación optimista en 0ms
        setConfirmDelete(null);
        setDias(nextDias);
        if (isTemplateMode) {
          syncTemplateSnapshot({ dias: nextDias });
          setMsg(<div className="flex items-center gap-1.5"><Trash2 className="w-4 h-4 text-red-500" /> Día eliminado de la plantilla</div>);
          return;
        }
        updateQueryCache("nutricion_dias", (list) =>
          Array.isArray(list) ? list.filter(x => x.id !== d.id) : list
        );
        setMsg(<div className="flex items-center gap-1.5"><Trash2 className="w-4 h-4 text-red-500" /> Día eliminado</div>);
        notifyPlanUpdate("nutricion_dias");
        if (String(d.id).startsWith("temp_")) return;
        try {
          await dbDel(`nutricion_dias?id=eq.${d.id}`);
        } catch(err) {
          if (!isOfflineError(err)) {
            setDias(prevDias);
            setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> { err.message }</div>);
          }
        }
      }
    });
  };
  const addComida = () => setDiaForm(p => ({
    ...p,
    comidas: [
      ...p.comidas,
      {
        _dndId: Math.random().toString(36).slice(2, 9),
        hora: "08:00 AM",
        nombre: "",
        opciones: [""],
        opcion1: "",
        opcion2: "",
        calorias: "",
        proteina: "",
        carbohidratos: "",
        grasas: "",
        foto_url: "",
        alertaClinica: null
      }
    ]
  }));

  const duplicateComida = (i) => setDiaForm(p => {
    const cs = [...p.comidas];
    const target = cs[i];
    if (!target) return p;
    const duplicated = {
      ...target,
      _dndId: Math.random().toString(36).slice(2, 9),
      id: undefined,
      nombre: target.nombre ? `${target.nombre} (Copia)` : "",
      opciones: [...(target.opciones && target.opciones.length > 0 ? target.opciones : [target.opcion1 || ""])],
      alertaClinica: null
    };
    cs.splice(i + 1, 0, duplicated);
    return { ...p, comidas: cs };
  });

  const updComida = (i, f, v) => setDiaForm(p => {
    const cs = [...p.comidas];
    if (cs[i]) cs[i] = { ...cs[i], [f]: v };
    return { ...p, comidas: cs };
  });

  const updComidaSmaeEq = (mealIdx, groupId, delta) => setDiaForm(p => {
    const cs = [...p.comidas];
    const c = { ...(cs[mealIdx] || {}) };
    const prevMap = { ...(c.smaeMap || {}) };
    const curr = Number(prevMap[groupId] || 0);
    const nextVal = Math.max(0, Math.round((curr + delta) * 2) / 2);
    if (nextVal > 0) prevMap[groupId] = nextVal;
    else delete prevMap[groupId];
    c.smaeMap = prevMap;
    const totals = calculateSmaeTotals(prevMap);
    c.calorias = totals.kcal;
    c.proteina = totals.proteina;
    c.carbohidratos = totals.carbohidratos;
    c.grasas = totals.grasas;
    cs[mealIdx] = c;
    return { ...p, comidas: cs };
  });

  const remComida = (i) => setDiaForm(p => ({
    ...p,
    comidas: p.comidas.filter((_, x) => x !== i)
  }));

  const updMealOption = (mealIdx, optIdx, text) => setDiaForm(p => {
    const cs = [...p.comidas];
    const c = { ...cs[mealIdx] };
    const opts = [...(c.opciones || [""])];
    opts[optIdx] = text;
    c.opciones = opts;
    const { opcion1, opcion2 } = formatMealOptions(opts);
    c.opcion1 = opcion1;
    c.opcion2 = opcion2;
    if (optIdx === 0) {
      c.alertaClinica = null;
    }
    cs[mealIdx] = c;
    return { ...p, comidas: cs };
  });

  const addMealOption = (mealIdx) => setDiaForm(p => {
    const cs = [...p.comidas];
    const c = { ...cs[mealIdx] };
    const opts = [...(c.opciones || [""])];
    opts.push("");
    c.opciones = opts;
    cs[mealIdx] = c;
    return { ...p, comidas: cs };
  });

  const removeMealOption = (mealIdx, optIdx) => setDiaForm(p => {
    const cs = [...p.comidas];
    const c = { ...cs[mealIdx] };
    const opts = (c.opciones || [""]).filter((_, idx) => idx !== optIdx);
    c.opciones = opts.length > 0 ? opts : [""];
    const { opcion1, opcion2 } = formatMealOptions(c.opciones);
    c.opcion1 = opcion1;
    c.opcion2 = opcion2;
    cs[mealIdx] = c;
    return { ...p, comidas: cs };
  });

  const handleAuditDayWithAi = async () => {
    if (isEstandar) {
      openPaywall("ia");
      return;
    }
    if (!diaForm.comidas || diaForm.comidas.length === 0) {
      alert("Agrega al menos una comida al día para auditar.");
      return;
    }
    const hasAnyContent = diaForm.comidas.some(
      (c) =>
        (c.opciones?.[0] || c.opcion1 || "").trim().length > 0 ||
        Number(c.calorias) > 0
    );
    if (!hasAnyContent) {
      alert(
        "Escribe o selecciona alimentos en al menos una comida para poder auditar el día."
      );
      return;
    }

    setIsAuditingDay(true);
    setMsg(
      <div className="flex items-center gap-2 text-purple-700">
        <Sparkles className="w-4 h-4 animate-spin text-purple-600" />
        <span>Auditando menú del día completo con IA Clínica FLUX...</span>
      </div>
    );

    try {
      const res = await auditFullDayWithAi({
        comidas: diaForm.comidas,
        clinicalRec,
        smartPrescription,
        targetMacros: {
          calorias: macros.calorias || smartPrescription?.targetKcal,
          proteina: macros.proteina || smartPrescription?.proteinG,
          carbohidratos: macros.carbohidratos || smartPrescription?.carbsG,
          grasas: macros.grasas || smartPrescription?.fatsG,
        },
        cliente: selected || { nombre: tplMeta.nombre || "Plantilla de nutrición" },
      });

      if (res?.comidasAuditadas && Array.isArray(res.comidasAuditadas)) {
        let totalAutofilled = 0;
        let totalAlerts = 0;

        setDiaForm((p) => {
          const nextComidas = p.comidas.map((meal, idx) => {
            const audited =
              res.comidasAuditadas.find((item) => item.index === idx) ||
              res.comidasAuditadas[idx];
            if (!audited) return meal;

            const updated = { ...meal };
            const currentKcal = Number(updated.calorias) || 0;

            // Rellenar macros si estaban en 0 o vacíos y la IA los calculó
            if (currentKcal === 0 && audited.calorias > 0) {
              updated.calorias = audited.calorias;
              updated.proteina = audited.proteina;
              updated.carbohidratos = audited.carbohidratos;
              updated.grasas = audited.grasas;
              updated.macrosCalculadosPorIa = true;
              totalAutofilled++;
            }

            // Inyectar alertas y evaluación clínica con máxima claridad
            updated.alertaClinica = audited.alertaClinica || null;
            if (audited.alertaClinica) {
              totalAlerts++;
              const isDanger = /al[eé]rg|intoleran|prohibid|peligr|contraindic/i.test(audited.alertaClinica);
              updated.evaluacionClinica = {
                tipo: isDanger ? "peligro" : "advertencia",
                titulo: isDanger ? "Alérgeno / Exclusión Crítica" : "Aviso de Aversión Alimentaria",
                mensaje: audited.alertaClinica,
              };
            } else if (audited.evaluacion) {
              updated.evaluacionClinica = {
                tipo: "exito",
                titulo: "Compatibilidad Clínica",
                mensaje: audited.evaluacion,
              };
            } else {
              updated.evaluacionClinica = null;
            }
            return updated;
          });

          return { ...p, comidas: nextComidas };
        });

        if (res.resumenGlobal) {
          setDayAuditResult(res.resumenGlobal);
        }

        setMsg(
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              Auditoría completada
              {totalAutofilled > 0
                ? ` • ${totalAutofilled} comida(s) calculada(s) con macros bromatológicos`
                : ""}
              {totalAlerts > 0
                ? ` • ${totalAlerts} advertencia(s) detectada(s)`
                : " • 100% compatible"}
            </span>
          </div>
        );
      }
    } catch (err) {
      console.error("Error auditando día con IA:", err);
      setMsg(
        <div className="text-amber-600 text-xs">
           {err.message || "No se pudo auditar el día completo."}
        </div>
      );
    } finally {
      setIsAuditingDay(false);
    }
  };

  const handleOptimizeComidaWithAi = async (mealIdx) => {
    const meal = diaForm.comidas[mealIdx];
    const mainText = meal?.opciones?.[0] || meal?.opcion1 || "";
    if (!mainText.trim()) {
      alert("Escribe primero los ingredientes o preparación de la Opción Principal para optimizar con IA.");
      return;
    }
    setAiOptimizingIndex(mealIdx);
    try {
      const res = await optimizeMealWithAi({
        mealText: mainText,
        clinicalRec,
        cliente: selected,
        targetMacros: {
          calorias: macros.calorias || smartPrescription?.targetKcal,
          proteina: macros.proteina || smartPrescription?.proteinG,
          carbohidratos: macros.carbohidratos || smartPrescription?.carbsG,
          grasas: macros.grasas || smartPrescription?.fatsG,
        }
      });

      let autoPhoto = meal.foto_url;
      if (!autoPhoto && res?.palabrasClaveFoto) {
        try {
          const match = await searchDishPhotoInCatalog(mainText, res.palabrasClaveFoto);
          if (match?.foto_url) {
            autoPhoto = match.foto_url;
          }
        } catch {}
      }

      setDiaForm(p => {
        const cs = [...p.comidas];
        const c = { ...cs[mealIdx] };
        if (res.calorias != null) c.calorias = res.calorias;
        if (res.proteina != null) c.proteina = res.proteina;
        if (res.carbohidratos != null) c.carbohidratos = res.carbohidratos;
        if (res.grasas != null) c.grasas = res.grasas;
        if (autoPhoto) c.foto_url = autoPhoto;
        // No sobreescribir el nombre de la toma con IA, respetar lo que escriba el nutriólogo
        c.alertaClinica = res.alertaClinica || null;
        c.evaluacionClinica = res.evaluacionClinica || null;
        cs[mealIdx] = c;
        return { ...p, comidas: cs };
      });
      if (res?.evaluacionClinica?.tipo === "exito") {
        setMsg(
          <div className="flex items-center gap-1.5 text-emerald-700">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>Macros calculados • ¡Alineado con comida favorita del paciente!</span>
          </div>
        );
      } else if (res?.evaluacionClinica?.tipo === "advertencia" || res?.evaluacionClinica?.tipo === "peligro") {
        setMsg(
          <div className="flex items-center gap-1.5 text-amber-700">
            <AlertCircle className="w-4 h-4 text-amber-600" />
            <span>Macros calculados •  Revisa el aviso clínico del platillo</span>
          </div>
        );
      } else {
        const isLocal = res?.origen === "analitico_local";
        setMsg(
          <div className="flex items-center gap-1.5">
            <Sparkles className={`w-4 h-4 ${isLocal ? "text-emerald-600" : "text-purple-600"}`} />
            <span>{isLocal ? "Macros calculados (Motor Bromatológico FLUX)" : "Macros calculados con IA"}</span>
          </div>
        );
      }
    } catch (err) {
      console.error(err);
      setMsg(<div className="text-amber-600 text-xs"> {err.message || "No se pudo optimizar la comida"}</div>);
    } finally {
      setAiOptimizingIndex(null);
    }
  };

  // Abre el modal de recorte en lugar de subir directo
  const handleFileSelect = (i, e) => {
    const file = e.target.files[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setCropModal({ objectUrl, mealIndex: i });
    setCrop(undefined);
    setCompletedCrop(null);
    // Reset el input para que se pueda volver a seleccionar el mismo archivo
    e.target.value ="";
  };

  // Cuando la imagen carga en el cropper, centrar el recorte cuadrado automáticamente e inicializar completedCrop en px
  const onCropImageLoad = (e) => {
    const { width, height, naturalWidth, naturalHeight } = e.currentTarget;
    const centeredCrop = centerCrop(
      makeAspectCrop({ unit:"%", width: 80 }, 1, naturalWidth, naturalHeight),
      naturalWidth,
      naturalHeight
    );
    setCrop(centeredCrop);
    if (width && height) {
      setCompletedCrop({
        unit: "px",
        x: (centeredCrop.x / 100) * width,
        y: (centeredCrop.y / 100) * height,
        width: (centeredCrop.width / 100) * width,
        height: (centeredCrop.height / 100) * height,
      });
    } else {
      setCompletedCrop(centeredCrop);
    }
  };

  // Confirmar recorte: canvas → blob → preview instantáneo en 0ms + upload en segundo plano
  const confirmCrop = async () => {
    const activeCrop = completedCrop || crop;
    if (!imgCropRef.current || !activeCrop) return;
    const img = imgCropRef.current;
    const canvas = document.createElement("canvas");
    const OUTPUT = 500;
    canvas.width = OUTPUT;
    canvas.height = OUTPUT;
    const ctx = canvas.getContext("2d");

    let sx, sy, sWidth, sHeight;
    if (activeCrop.unit === "%") {
      sx = (activeCrop.x / 100) * img.naturalWidth;
      sy = (activeCrop.y / 100) * img.naturalHeight;
      sWidth = (activeCrop.width / 100) * img.naturalWidth;
      sHeight = (activeCrop.height / 100) * img.naturalHeight;
    } else {
      const scaleX = img.naturalWidth / (img.width || img.naturalWidth);
      const scaleY = img.naturalHeight / (img.height || img.naturalHeight);
      sx = activeCrop.x * scaleX;
      sy = activeCrop.y * scaleY;
      sWidth = activeCrop.width * scaleX;
      sHeight = activeCrop.height * scaleY;
    }

    ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, OUTPUT, OUTPUT);
    const idx = cropModal.mealIndex;
    const objectUrl = cropModal.objectUrl;
    setCropModal(null);

    try {
      const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.82));
      try { URL.revokeObjectURL(objectUrl); } catch {}
      if (!blob) return;

      // Mostrar miniatura de inmediato en 0ms
      const localPreviewUrl = URL.createObjectURL(blob);
      updComida(idx, "foto_url", localPreviewUrl);

      const path = `comida_${Date.now()}_${Math.random().toString(36).substring(7)}.jpg`;
      const uploadPromise = storageUpload("comidas", path, blob)
        .then((remoteUrl) => {
          updComida(idx, "foto_url", remoteUrl);
          try { URL.revokeObjectURL(localPreviewUrl); } catch {}
          delete pendingPhotoUploadsRef.current[idx];
          setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Foto subida</div>);
          return remoteUrl;
        })
        .catch((err) => {
          delete pendingPhotoUploadsRef.current[idx];
          setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {err.message}</div>);
          throw err;
        });

      pendingPhotoUploadsRef.current[idx] = uploadPromise;
    } catch (err) {
      try { URL.revokeObjectURL(objectUrl); } catch {}
      setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {err.message}</div>);
    }
  };

  // ── Operaciones de Rutinas ──
  const openNewRutina  = () => { 
    if (interceptNoPlan()) return; 
    if (isEstandarLimit(rutinas.length, "rutinas")) return;
    loadHistorial({ force: true });
    if (selected?.id) loadPatientExerciseHistory(selected.id, { force: true });
    setEditRutina(null); 
    setActiveAltSlot(null);
    setTrainingDayAuditResult(null);
    setRutinaForm({ diasSeleccionados:[], tituloPersonalizado:"", ejercicios:[] }); 
    setShowRutinaModal(true); 
  };
  const openEditRutina = (r) => { 
    if (selected?.id) loadPatientExerciseHistory(selected.id, { force: true });
    const parts = (r.nombre ||"").split('|');
    let dSel = [];
    let tPers = r.nombre ||"";
    if (parts.length > 1) {
      dSel = [parts[0].trim()];
      tPers = parts.slice(1).join('|').trim();
    } else if (["LUN","MAR","MIE","JUE","VIE","SAB","DOM"].includes(r.nombre?.trim())) {
      dSel = [r.nombre.trim()];
      tPers ="";
    }
    setEditRutina(r); 
    setActiveAltSlot(null);
    setTrainingDayAuditResult(null);
    setRutinaForm({ 
      diasSeleccionados: dSel,
      tituloPersonalizado: tPers,
      ejercicios: (r.ejercicios || []).map(e => exerciseToFormItem(e))
    }); 
    setShowRutinaModal(true); 
  };

  const serializeSeriesAndWeights = (item, itemUnit, numSeries, fallbackReps = 10) => {
    let repsSug = +item?.reps_sugeridas || fallbackReps;
    let pesoSugKg = convertInputWeightToKg(item?.peso_sugerido, itemUnit);
    let seriesDetalle = [];

    if (Array.isArray(item?.seriesForm) && item.seriesForm.length > 0) {
      const converted = seriesFormToDb(item.seriesForm, itemUnit, numSeries);
      const workingRows = converted.filter((s) => normalizeSeriesType(s.tipo) !== "warmup");
      const refRows = workingRows.length > 0 ? workingRows : converted;
      const validWeights = refRows.map((s) => s.peso).filter((p) => p !== null);
      const firstReps = refRows[0]?.reps;
      if (firstReps) repsSug = firstReps;
      if (validWeights.length > 0) pesoSugKg = Math.max(...validWeights);
      if (hasCustomSeriesBreakdown(converted, repsSug, pesoSugKg)) {
        seriesDetalle = converted;
      }
    } else if (Array.isArray(item?.series_detalle) && item.series_detalle.length > 0) {
      seriesDetalle = normalizeSeriesDetalle(item.series_detalle);
    }
    return { repsSug, pesoSugKg, seriesDetalle };
  };

  const serializeExerciseForDb = (e, rid, orden) => {
    const unit = e.unidad || "kg";
    const numSeries = +e.num_series || 4;
    const { repsSug, pesoSugKg, seriesDetalle } = serializeSeriesAndWeights(e, unit, numSeries, 10);

    const resolved = resolveCanonicalExercise(e);
    return {
      rutina_id: rid,
      biblioteca_id: resolved.biblioteca_id || null,
      nombre: resolved.nombre || e.nombre,
      gif_url: resolved.gif_url || e.gif_url || "",
      grupo_muscular: resolved.grupo_muscular || e.grupo_muscular || "",
      tipo_movimiento: e.tipo_movimiento || "",
      num_series: numSeries,
      reps_sugeridas: repsSug,
      peso_sugerido: pesoSugKg,
      unidad: unit,
      series_detalle: seriesDetalle,
      ...extractOptionalExerciseFields(e),
      alternativas: (e.alternativas || []).map((alt) => {
        const altResolved = resolveCanonicalExercise(alt);
        const altUnit = alt.unidad || unit;
        const altSer = serializeSeriesAndWeights(alt, altUnit, numSeries, repsSug);
        const cleanAlt = { ...alt };
        delete cleanAlt.seriesForm;
        delete cleanAlt._showOptions;
        delete cleanAlt._historyApplied;
        delete cleanAlt._evaluacionClinica;
        delete cleanAlt._dndId;
        return {
          ...cleanAlt,
          nombre: altResolved.nombre || alt.nombre,
          grupo_muscular: altResolved.grupo_muscular || alt.grupo_muscular || "",
          biblioteca_id: altResolved.biblioteca_id || null,
          gif_url: altResolved.gif_url || alt.gif_url || "",
          tipo_movimiento: alt.tipo_movimiento || "",
          unidad: altUnit,
          reps_sugeridas: altSer.repsSug,
          peso_sugerido: altSer.pesoSugKg,
          series_detalle: altSer.seriesDetalle,
          ...extractOptionalExerciseFields(alt, { includeBlock: false }),
        };
      }),
      orden,
    };
  };

  const clearTrainingAudit = () => {
    setTrainingDayAuditResult(null);
    setRutinaForm((p) => ({
      ...p,
      ejercicios: (p.ejercicios || []).map((ej) => ({ ...ej, _evaluacionClinica: null })),
    }));
  };

  const dismissExerciseAuditNote = (exIdx) => {
    setRutinaForm((p) => ({
      ...p,
      ejercicios: (p.ejercicios || []).map((ej, idx) =>
        idx === exIdx ? { ...ej, _evaluacionClinica: null } : ej
      ),
    }));
  };

  const renderClinicalEvalCard = (evalData, { onDismiss = null, className = "mt-2.5" } = {}) => {
    if (!evalData) return null;
    const tipo = evalData.tipo;
    const badgeLabel =
      evalData.badge ||
      (tipo === "exito"
        ? "Alimento Favorito"
        : tipo === "advertencia"
        ? "Aversión"
        : tipo === "peligro"
        ? "Alérgeno Crítico"
        : "");
    return (
      <div className={`${className} p-2.5 rounded-xl border text-xs flex items-start gap-2.5 animate-in fade-in transition-all ${
        tipo === "peligro"
          ? "bg-rose-50/90 border-rose-200 text-rose-950"
          : tipo === "advertencia"
          ? "bg-amber-50/90 border-amber-200 text-amber-950"
          : tipo === "exito"
          ? "bg-emerald-50/90 border-emerald-200 text-emerald-950"
          : "bg-blue-50/90 border-blue-200 text-blue-950"
      }`}>
        {tipo === "peligro" ? (
          <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
        ) : tipo === "advertencia" ? (
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        ) : tipo === "exito" ? (
          <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        ) : (
          <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-xs">{evalData.titulo}</span>
              {badgeLabel && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                  tipo === "exito"
                    ? "bg-emerald-100 text-emerald-800"
                    : tipo === "advertencia"
                    ? "bg-amber-100 text-amber-800"
                    : tipo === "peligro"
                    ? "bg-rose-100 text-rose-800"
                    : "bg-blue-100 text-blue-800"
                }`}>
                  {badgeLabel}
                </span>
              )}
            </div>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="p-0.5 rounded text-current/60 hover:text-current cursor-pointer focus:outline-none shrink-0"
                title="Ocultar evaluación"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="text-[11.5px] leading-relaxed mt-1">
            {evalData.mensaje}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[10px] opacity-75">
            <span>Análisis asistido por IA orientativo</span>
            <button
              type="button"
              onClick={() => setMsg && setMsg("✓ Respuesta de IA reportada para revisión.")}
              className="underline hover:opacity-100 cursor-pointer font-semibold"
            >
              Reportar IA
            </button>
          </div>
        </div>
      </div>
    );
  };

  const handleAuditTrainingRoutine = async () => {
    if (isEstandar) {
      openPaywall("ia");
      return;
    }
    const ejList = rutinaForm?.ejercicios || [];
    if (ejList.length === 0) {
      alert("Agrega al menos un ejercicio a esta sesión para poder auditarla.");
      return;
    }
    setIsAuditingTrainingDay(true);
    setMsg?.(
      <div className="flex items-center gap-2 text-purple-700">
        <Sparkles className="w-4 h-4 animate-spin text-purple-600" />
        <span>Auditando sesión de entrenamiento con IA Clínica FLUX...</span>
      </div>
    );
    try {
      const dayTag = (rutinaForm.diasSeleccionados || [])[0] || "";
      const titleTag = (rutinaForm.tituloPersonalizado || "").trim();
      const sessionTitle = dayTag ? `${dayTag} · ${titleTag || "Sesión"}` : (titleTag || "Sesión actual");
      const resolvedList = ejList.map((e) => {
        const canon = resolveCanonicalExercise(e);
        return {
          ...e,
          nombre: canon.nombre || e.nombre,
          grupo_muscular: canon.grupo_muscular || e.grupo_muscular || "",
        };
      });

      const res = await auditTrainingDayWithAi({
        sessionTitle,
        ejercicios: resolvedList,
        smartTraining: smartTrainingPrescription,
        clinicalRec,
        cliente: selected || { nombre: tplMeta.nombre || "Plantilla de entrenamiento" },
      });

      let totalAlerts = 0;
      if (Array.isArray(res?.ejerciciosAuditados)) {
        setRutinaForm((p) => ({
          ...p,
          ejercicios: (p.ejercicios || []).map((ejItem, idx) => {
            const audited =
              res.ejerciciosAuditados.find((a) => Number(a?.index) === idx) ||
              res.ejerciciosAuditados[idx];
            if (!audited) return { ...ejItem, _evaluacionClinica: null };
            const evalTipo =
              audited.estado === "peligro"
                ? "peligro"
                : audited.estado === "advertencia"
                ? "advertencia"
                : "exito";
            if (evalTipo !== "exito") totalAlerts++;
            return {
              ...ejItem,
              _evaluacionClinica: {
                tipo: evalTipo,
                titulo:
                  audited.titulo ||
                  (evalTipo === "peligro"
                    ? "Alerta Biomecánica"
                    : evalTipo === "advertencia"
                    ? "Observación Técnica"
                    : "Compatibilidad Clínica"),
                badge:
                  evalTipo === "peligro"
                    ? "Riesgo Lesión"
                    : evalTipo === "advertencia"
                    ? "Ajuste Sugerido"
                    : "Alineado",
                mensaje:
                  audited.alertaClinica ||
                  audited.evaluacion ||
                  "Ejercicio compatible con el perfil clínico del paciente.",
              },
            };
          }),
        }));
      }

      if (res?.resumenGlobal) {
        setTrainingDayAuditResult(res.resumenGlobal);
      }

      setMsg?.(
        <div className="flex items-center gap-2 text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>
            Auditoría de sesión completada
            {totalAlerts > 0
              ? ` • ${totalAlerts} observación(es) detectada(s)`
              : " • 100% alineada con el perfil clínico"}
          </span>
        </div>
      );
    } catch (err) {
      setMsg?.(
        <div className="flex items-center gap-1.5 text-amber-700 text-xs font-medium">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{err?.message || "No se pudo auditar la sesión con IA."}</span>
        </div>
      );
    } finally {
      setIsAuditingTrainingDay(false);
    }
  };

  const saveRutina = async () => {
    const formSnap = {
      ...rutinaForm,
      diasSeleccionados: [...(rutinaForm.diasSeleccionados || [])],
      ejercicios: normalizeSupersetBlocks(
        (rutinaForm.ejercicios || []).map(e => ({
          ...e,
          seriesForm: Array.isArray(e.seriesForm) ? e.seriesForm.map(s => ({ ...s })) : [],
          alternativas: (e.alternativas || []).map(a => ({ ...a })),
        }))
      ),
    };
    const editRutinaSnap = editRutina;
    const prevRutinas = rutinas;
    const activeCiclo = cicloSel;
    const dSeleccionados = formSnap.diasSeleccionados || [];

    if (!isTemplateMode && !evalCycleStepGoal && activeCiclo?.id) {
      saveCycleRoutineStepGoal(routineStepGoalDraft);
    }

    if (isEstandar && !editRutinaSnap) {
      const diasToCreate = dSeleccionados.length > 0 ? dSeleccionados : ["S/D"];
      const remaining = Math.max(0, 3 - rutinas.length);
      if (diasToCreate.length > remaining) {
        setMsg(
          <div className="flex items-center gap-2">
            <span className="text-xl">⭐</span>
            <div>
              <strong>Límite de Plan Estándar.</strong>
              <div className="text-xs opacity-90 mt-0.5">
                {remaining <= 0
                  ? "Has alcanzado el límite de 3 rutinas en el Plan Estándar. Ve a tu Membresía para adquirir Premium y tener rutinas ilimitadas."
                  : `Solo puedes agregar ${remaining} rutina${remaining > 1 ? "s" : ""} más (máximo 3 en total). Seleccionaste ${diasToCreate.length}.`}
              </div>
            </div>
          </div>
        );
        return;
      }
    }

    // 1. Actualización Optimista Instantánea en 0ms y cierre de modal inmediato
    let nextRutinasList;
    if (editRutinaSnap) {
      const finalName = dSeleccionados.length > 0 ? `${dSeleccionados[0]}|${formSnap.tituloPersonalizado}` : formSnap.tituloPersonalizado;
      const optimisticEjercicios = formSnap.ejercicios.map((e, i) => ({
        ...e,
        ...serializeExerciseForDb(e, editRutinaSnap.id, i),
        id: e.id || `temp_ej_${Date.now()}_${i}`,
      }));
      const optimisticRutina = {
        ...editRutinaSnap,
        nombre: finalName,
        ejercicios: optimisticEjercicios,
      };
      nextRutinasList = prevRutinas.map(r => r.id === editRutinaSnap.id ? optimisticRutina : r);
      setRutinas(nextRutinasList);
      if (!isTemplateMode) {
        updateQueryCache("rutinas", (list) =>
          Array.isArray(list) ? list.map(r => r.id === editRutinaSnap.id ? optimisticRutina : r) : list
        );
      }
    } else {
      const diasToCreate = dSeleccionados.length > 0 ? dSeleccionados : ["S/D"];
      const resolvedWeeks = activeCiclo ? getCycleWeeks(activeCiclo) : (isTemplateMode ? null : (+formSnap.semanas || 4));
      const optimisticNewRutinas = diasToCreate.map((d, idx) => {
        const finalName = d === "S/D" ? formSnap.tituloPersonalizado : `${d}|${formSnap.tituloPersonalizado}`;
        const tempRutId = `temp_rut_${Date.now()}_${idx}`;
        return {
          id: tempRutId,
          cliente_id: selected?.id || null,
          ciclo_id: activeCiclo?.id || null,
          nombre: finalName,
          ...(resolvedWeeks ? { semanas: resolvedWeeks } : {}),
          fecha_inicio: formSnap.fecha_inicio || null,
          orden: prevRutinas.length + idx,
          ejercicios: formSnap.ejercicios.map((e, i) => ({
            ...e,
            ...serializeExerciseForDb(e, tempRutId, i),
            id: `temp_ej_${Date.now()}_${idx}_${i}`,
          })),
        };
      });
      nextRutinasList = [...prevRutinas, ...optimisticNewRutinas];
      setRutinas(nextRutinasList);
      if (!isTemplateMode) {
        updateQueryCache("rutinas", (cachedList) => {
          if (!Array.isArray(cachedList)) return cachedList;
          return [...cachedList, ...optimisticNewRutinas];
        });
      }
    }

    setShowRutinaModal(false);
    setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> {isTemplateMode ? "Rutina guardada en plantilla" : "Rutina guardada"}</div>);

    if (isTemplateMode) {
      syncTemplateSnapshot({ rutinas: nextRutinasList });
      return;
    }

    // 2. Persistencia en segundo plano (con peticiones en paralelo)
    savingRutinaRef.current = true;
    try {
      if (editRutinaSnap && !String(editRutinaSnap.id).startsWith("temp_")) {
        const finalName = dSeleccionados.length > 0 ? `${dSeleccionados[0]}|${formSnap.tituloPersonalizado}` : formSnap.tituloPersonalizado;
        const rid = editRutinaSnap.id;

        const oldIds = (editRutinaSnap.ejercicios || []).map(e => e.id).filter(id => id && !String(id).startsWith("temp_"));
        const newIds = formSnap.ejercicios.filter(e => e.id && !String(e.id).startsWith("temp_")).map(e => e.id);
        const toDelete = oldIds.filter(id => !newIds.includes(id));

        const toUpdate = [];
        const toInsert = [];

        formSnap.ejercicios.forEach((e, i) => {
          const data = serializeExerciseForDb(e, rid, i);
          if (e.id && !String(e.id).startsWith("temp_")) {
            data.id = e.id;
            toUpdate.push(data);
          } else {
            toInsert.push(data);
          }
        });

        const ops = [
          dbPatch(`rutinas?id=eq.${rid}`, { nombre: finalName }),
        ];
        if (toDelete.length > 0) {
          ops.push(dbDel(`ejercicios?id=in.(${toDelete.join(",")})`));
        }
        if (toUpdate.length > 0) {
          ops.push(persistEjerciciosSafe(toUpdate, { upsert: true }));
        }
        if (toInsert.length > 0) {
          ops.push(persistEjerciciosSafe(toInsert));
        }
        await Promise.all(ops);
      } else {
        const diasToCreate = dSeleccionados.length > 0 ? dSeleccionados : ["S/D"];
        const rutinasData = diasToCreate.map((d, idx) => {
          const finalName = d === "S/D" ? formSnap.tituloPersonalizado : `${d}|${formSnap.tituloPersonalizado}`;
          return {
            cliente_id: selected.id,
            ciclo_id: activeCiclo?.id || null,
            nombre: finalName,
            semanas: activeCiclo ? getCycleWeeks(activeCiclo) : (+formSnap.semanas || 4),
            fecha_inicio: formSnap.fecha_inicio || null,
            orden: prevRutinas.length + idx,
          };
        });

        const creadas = await dbPost("rutinas", rutinasData);

        if (Array.isArray(creadas) && creadas.length > 0) {
          setRutinas(prev => prev.map(r => {
            const match = creadas.find(c => c.nombre === r.nombre && String(r.id).startsWith("temp_"));
            return match ? { ...r, id: match.id } : r;
          }));
          updateQueryCache("rutinas", (cachedList) => {
            if (!Array.isArray(cachedList)) return cachedList;
            return cachedList.map(r => {
              const match = creadas.find(c => c.nombre === r.nombre && String(r.id).startsWith("temp_"));
              return match ? { ...r, id: match.id } : r;
            });
          });
        }

        const ejerciciosData = [];
        (creadas || []).forEach(nuevaRutina => {
          formSnap.ejercicios.forEach((e, i) => {
            ejerciciosData.push(serializeExerciseForDb(e, nuevaRutina.id, i));
          });
        });

        if (ejerciciosData.length > 0) {
          await persistEjerciciosSafe(ejerciciosData);
        }
      }

      savingRutinaRef.current = false;
      historialLoadedRef.current = false;
      await loadData(activeCiclo, { silent: true, forceFresh: true });
      notifyPlanUpdate("rutinas");

      if (!isMiPlan && selected?.auth_id) {
        const throttleKey = `flux_notif_rutina_${selected.id}`;
        const lastSent = Number(sessionStorage.getItem(throttleKey) || 0);
        if (Date.now() - lastSent > 120000) {
          sessionStorage.setItem(throttleKey, String(Date.now()));
          dbPost("notificaciones", {
            profile_id: selected.auth_id,
            titulo: "Rutina de Entrenamiento actualizada",
            mensaje: "Tu especialista ha actualizado tu rutina de entrenamiento.",
            tipo: "plan",
            link_url: "deporte",
            entidad_id: activeCiclo?.id || selected.id
          }, { headers: { Prefer: "return=minimal" } }).catch(() => {});
        }
      }
    } catch (e) {
      savingRutinaRef.current = false;
      if (!isOfflineError(e)) {
        setRutinas(prevRutinas);
        setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {e.message}</div>);
      }
    }
  };

  const deleteRutina = (r) => {
    const rutinaTitulo = (r.nombre || "").split('|').filter(Boolean).join(' - ') || "esta rutina";
    setConfirmDelete({
      title: `¿Eliminar "${rutinaTitulo}"?`,
      description: "Esta acción eliminará la rutina y todos sus ejercicios permanentemente.",
      confirmText: "Eliminar rutina",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        const prevRutinas = rutinas;
        const nextRutinas = prevRutinas.filter(x => x.id !== r.id);
        // Eliminación optimista en 0ms
        setConfirmDelete(null);
        setRutinas(nextRutinas);
        if (isTemplateMode) {
          syncTemplateSnapshot({ rutinas: nextRutinas });
          setMsg(<div className="flex items-center gap-1.5"><Trash2 className="w-4 h-4 text-red-500" /> Rutina eliminada de la plantilla</div>);
          return;
        }
        updateQueryCache("rutinas", (list) =>
          Array.isArray(list) ? list.filter(x => x.id !== r.id) : list
        );
        setMsg(<div className="flex items-center gap-1.5"><Trash2 className="w-4 h-4 text-red-500" /> Rutina eliminada</div>);
        notifyPlanUpdate("rutinas");
        if (String(r.id).startsWith("temp_")) return;
        try {
          await dbDel(`rutinas?id=eq.${r.id}`);
        } catch(err) {
          if (!isOfflineError(err)) {
            setRutinas(prevRutinas);
            setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> { err.message }</div>);
          }
        }
      }
    });
  };
  const addEj = (ej) => {
    const targetId = String(ej.id || ej.biblioteca_id || "");
    const targetName = (ej.nombre || "").trim().toLowerCase();

    // Validar si el ejercicio ya forma parte del plan (como principal o alternativa)
    const yaEstaEnRutina = (rutinaForm.ejercicios || []).some(s => {
      const sId = String(s.biblioteca_id || s.id || "");
      const sName = (s.nombre || "").trim().toLowerCase();
      if (targetId && sId && sId === targetId) return true;
      if (targetName && sName && sName === targetName) return true;

      if (Array.isArray(s.alternativas)) {
        return s.alternativas.some(a => {
          const aId = String(a.biblioteca_id || a.id || "");
          const aName = (a.nombre || "").trim().toLowerCase();
          if (targetId && aId && aId === targetId) return true;
          if (targetName && aName && aName === targetName) return true;
          return false;
        });
      }
      return false;
    });

    if (yaEstaEnRutina) {
      setMsg?.(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-amber-500" /> El ejercicio ya forma parte de esta rutina</div>);
      return;
    }

    if (activeAltSlot === null) {
      setRutinaForm(p => ({ ...p, ejercicios:[...p.ejercicios, { 
        _dndId: Math.random().toString(36).slice(2,9), 
        biblioteca_id:ej.id, nombre:ej.nombre, grupo_muscular:ej.grupo_muscular, 
        tipo_movimiento: ej.tipo_movimiento || "",
        gif_url:ej.gif_url||"", num_series:4, reps_sugeridas:10, peso_sugerido:"", unidad:"kg", series_detalle:[], seriesForm:[], alternativas:[],
        descanso_seg: "", rir_objetivo: "", nota_tecnica: "", bloque_grupo: null, _showOptions: false, _historyApplied: false
      }] }));
    } else {
      setRutinaForm(p => {
        const es = [...p.ejercicios];
        const main = es[activeAltSlot];
        if (!main) return p;
        if ((main.alternativas || []).length >= 2) return p;
        const newAlt = {
          biblioteca_id: ej.id,
          nombre: ej.nombre,
          grupo_muscular: ej.grupo_muscular || main.grupo_muscular || "",
          tipo_movimiento: ej.tipo_movimiento || "",
          gif_url: ej.gif_url || "",
          reps_sugeridas: main.reps_sugeridas || 10,
          peso_sugerido: main.peso_sugerido || "",
          unidad: main.unidad || "kg",
          series_detalle: [],
          seriesForm: [],
          descanso_seg: "",
          rir_objetivo: "",
          nota_tecnica: "",
          _showOptions: false,
          _historyApplied: false,
        };
        es[activeAltSlot] = { ...main, alternativas: [...(main.alternativas || []), newAlt] };
        return { ...p, ejercicios: es };
      });
      setActiveAltSlot(null);
    }
  };

  /** Aplica una transformación sobre un ejercicio principal (`altIdx === null`) o una alternativa puntual. */
  const updateTargetItem = (es, i, altIdx, fn) => {
    const main = es[i];
    if (!main) return es;
    const parentSeriesCount = Math.max(1, Math.min(12, parseInt(main.num_series, 10) || 4));
    if (altIdx === null || altIdx === undefined) {
      es[i] = fn(main, parentSeriesCount);
      return es;
    }
    const alts = [...(main.alternativas || [])];
    if (!alts[altIdx]) return es;
    alts[altIdx] = fn(alts[altIdx], parentSeriesCount);
    es[i] = { ...main, alternativas: alts };
    return es;
  };

  const updEj = (i, f, v) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    const clearHist = f !== "unidad" && f !== "descanso_seg" && f !== "rir_objetivo" && f !== "nota_tecnica";
    const cur = { ...es[i], [f]: v, ...(clearHist ? { _historyApplied: false } : {}) };
    if (f === "num_series") {
      cur.seriesForm = resizeSeriesFormRows(cur.seriesForm, v, cur.reps_sugeridas, cur.peso_sugerido);
      cur.alternativas = (cur.alternativas || []).map((alt) => ({
        ...alt,
        seriesForm: resizeSeriesFormRows(alt.seriesForm, v, alt.reps_sugeridas ?? cur.reps_sugeridas, alt.peso_sugerido),
      }));
    }
    es[i] = cur;
    return { ...p, ejercicios: es };
  });

  const togglePerSeries = (i, altIdx = null) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    updateTargetItem(es, i, altIdx, (cur, parentCount) => {
      if (Array.isArray(cur.seriesForm) && cur.seriesForm.length > 0) {
        const firstWorking = cur.seriesForm.find((s) => normalizeSeriesType(s.tipo) !== "warmup") || cur.seriesForm[0] || {};
        const hasWorkingPeso = String(firstWorking.peso ?? "").trim() !== "" && String(firstWorking.peso ?? "").trim() !== "-";
        const hasWorkingReps = String(firstWorking.reps ?? "").trim() !== "" && String(firstWorking.reps ?? "").trim() !== "-";
        return {
          ...cur,
          reps_sugeridas: firstWorking.reps || cur.reps_sugeridas || 10,
          peso_sugerido: firstWorking.peso !== undefined ? firstWorking.peso : (cur.peso_sugerido || ""),
          _historyApplied: hasWorkingPeso && hasWorkingReps ? cur._historyApplied : false,
          series_detalle: [],
          seriesForm: [],
        };
      }
      return {
        ...cur,
        seriesForm: Array.from({ length: parentCount }, () => ({
          reps: String(cur.reps_sugeridas || 10),
          peso: String(cur.peso_sugerido || ""),
          tipo: "normal",
        })),
      };
    });
    return { ...p, ejercicios: es };
  });

  const updSerieField = (i, si, field, val, altIdx = null) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    updateTargetItem(es, i, altIdx, (cur) => {
      const nextSeries = (cur.seriesForm || []).map((s, idx) => (idx === si ? { ...s, [field]: val } : s));
      const updated = { ...cur, _historyApplied: false, seriesForm: nextSeries };
      if (si === 0 && field === "reps" && val !== "") updated.reps_sugeridas = val;
      if (si === 0 && field === "peso") updated.peso_sugerido = val;
      return updated;
    });
    return { ...p, ejercicios: es };
  });

  const toggleSeriesType = (i, si, altIdx = null) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    updateTargetItem(es, i, altIdx, (cur) => {
      if (!Array.isArray(cur.seriesForm)) return cur;
      const nextSeries = cur.seriesForm.map((s, idx) => {
        if (idx !== si) return s;
        const curType = normalizeSeriesType(s.tipo);
        const nextType = SERIES_TYPES[curType]?.next || "normal";
        return { ...s, tipo: nextType };
      });
      return { ...cur, _historyApplied: false, seriesForm: nextSeries };
    });
    return { ...p, ejercicios: es };
  });

  const addSerieRow = (i) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    const cur = es[i];
    if (!cur || !Array.isArray(cur.seriesForm) || cur.seriesForm.length >= 12) return p;
    const nextCount = cur.seriesForm.length + 1;
    const last = cur.seriesForm[cur.seriesForm.length - 1] || { reps: String(cur.reps_sugeridas || 10), peso: "", tipo: "normal" };
    const nextMainRows = [...cur.seriesForm, { reps: last.reps || "", peso: last.peso || "", tipo: "normal" }];
    const nextAlts = (cur.alternativas || []).map((alt) => ({
      ...alt,
      _historyApplied: false,
      seriesForm: resizeSeriesFormRows(alt.seriesForm, nextCount, alt.reps_sugeridas ?? cur.reps_sugeridas, alt.peso_sugerido),
    }));
    es[i] = { ...cur, num_series: nextCount, _historyApplied: false, seriesForm: nextMainRows, alternativas: nextAlts };
    return { ...p, ejercicios: es };
  });

  const removeSerieRow = (i, si) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    const cur = es[i];
    if (!cur || !Array.isArray(cur.seriesForm) || cur.seriesForm.length <= 1) return p;
    const nextMainRows = cur.seriesForm.filter((_, idx) => idx !== si);
    const nextCount = nextMainRows.length;
    const nextFirstMain = nextMainRows.find((s) => normalizeSeriesType(s.tipo) !== "warmup") || nextMainRows[0] || {};
    const nextAlts = (cur.alternativas || []).map((alt) => {
      const hasAltRows = Array.isArray(alt.seriesForm) && alt.seriesForm.length > 1;
      const nextAltRows = hasAltRows
        ? alt.seriesForm.filter((_, idx) => idx !== si).slice(0, nextCount)
        : resizeSeriesFormRows(alt.seriesForm, nextCount, alt.reps_sugeridas ?? cur.reps_sugeridas, alt.peso_sugerido);
      const nextFirstAlt = nextAltRows.find((s) => normalizeSeriesType(s.tipo) !== "warmup") || nextAltRows[0] || {};
      return {
        ...alt,
        peso_sugerido: hasAltRows ? (nextFirstAlt.peso ?? "") : alt.peso_sugerido,
        reps_sugeridas: hasAltRows && nextFirstAlt.reps ? nextFirstAlt.reps : alt.reps_sugeridas,
        _historyApplied: false,
        seriesForm: nextAltRows,
      };
    });
    es[i] = {
      ...cur,
      num_series: nextCount,
      peso_sugerido: nextFirstMain.peso ?? "",
      reps_sugeridas: nextFirstMain.reps || cur.reps_sugeridas,
      _historyApplied: false,
      seriesForm: nextMainRows,
      alternativas: nextAlts,
    };
    return { ...p, ejercicios: es };
  });

  const toggleExerciseOptions = (i, altIdx = null) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    updateTargetItem(es, i, altIdx, (cur) => ({
      ...cur,
      _showOptions: !cur._showOptions,
    }));
    return { ...p, ejercicios: es };
  });

  const toggleSupersetWithNext = (i) => setRutinaForm(p => {
    const es = [...(p.ejercicios || [])].map(item => ({ ...item }));
    const cur = es[i];
    const next = es[i + 1];
    if (!cur) return p;

    if (cur.bloque_grupo && next && cur.bloque_grupo === next.bloque_grupo) {
      const groupId = cur.bloque_grupo;
      const prevSame = i > 0 && es[i - 1]?.bloque_grupo === groupId;
      if (prevSame) {
        es[i + 1].bloque_grupo = null;
      } else {
        es[i].bloque_grupo = null;
      }
    } else if (cur.bloque_grupo && (!next || cur.bloque_grupo !== next.bloque_grupo) && i === es.length - 1) {
      es[i].bloque_grupo = null;
    } else if (next) {
      const targetGroup = cur.bloque_grupo || next.bloque_grupo || `SS_${Date.now()}`;
      es[i].bloque_grupo = targetGroup;
      es[i + 1].bloque_grupo = targetGroup;
    } else if (cur.bloque_grupo) {
      es[i].bloque_grupo = null;
    }

    return { ...p, ejercicios: normalizeSupersetBlocks(es) };
  });

  const ungroupSupersetBlock = (groupCode) => setRutinaForm(p => {
    if (!groupCode) return p;
    const es = (p.ejercicios || []).map(item =>
      String(item?.bloque_grupo || "").trim() === String(groupCode).trim()
        ? { ...item, bloque_grupo: null }
        : item
    );
    return { ...p, ejercicios: normalizeSupersetBlocks(es) };
  });

  const detachFromSuperset = (i) => setRutinaForm(p => {
    const es = [...(p.ejercicios || [])].map((item, idx) =>
      idx === i ? { ...item, bloque_grupo: null } : item
    );
    return { ...p, ejercicios: normalizeSupersetBlocks(es) };
  });

  const getItemFirstWorkingTargets = (item) => {
    if (!item) return { reps: "", peso: "" };
    if (Array.isArray(item.seriesForm) && item.seriesForm.length > 0) {
      const firstWorking = item.seriesForm.find((s) => normalizeSeriesType(s.tipo) !== "warmup") || item.seriesForm[0];
      return {
        reps: String(firstWorking?.reps ?? "").trim(),
        peso: String(firstWorking?.peso ?? "").trim(),
      };
    }
    return {
      reps: String(item.reps_sugeridas ?? "").trim(),
      peso: String(item.peso_sugerido ?? "").trim(),
    };
  };

  /** Devuelve true si tanto las repeticiones como el peso inicial (simple o primera serie efectiva) tienen valor. */
  const hasItemCompleteTargets = (item) => {
    const { reps, peso } = getItemFirstWorkingTargets(item);
    return reps !== "" && reps !== "-" && peso !== "" && peso !== "-";
  };

  const applyMarkToExerciseObject = (exObj, mark, parentNumSeries = null) => {
    if (!mark) return exObj;
    const unit = exObj.unidad || "kg";
    const repsStr = String(mark.bestReps ?? mark.reps_sugeridas ?? exObj.reps_sugeridas ?? 10);
    const pesoKg = mark.bestWeightKg ?? mark.peso_sugerido ?? null;
    const pesoStr = pesoKg != null ? convertWeightToInput(pesoKg, unit) : (exObj.peso_sugerido || "");
    const keepPerSeriesOpen = Array.isArray(exObj.seriesForm) && exObj.seriesForm.length > 0;

    if (keepPerSeriesOpen) {
      const firstWorkingIdx = exObj.seriesForm.findIndex((s) => normalizeSeriesType(s.tipo) !== "warmup");
      const targetIdx = firstWorkingIdx !== -1 ? firstWorkingIdx : 0;
      const nextSeriesForm = exObj.seriesForm.map((row, idx) =>
        idx === targetIdx
          ? { ...row, reps: repsStr, peso: pesoStr }
          : normalizeSeriesType(row.tipo) === "warmup"
          ? row
          : { ...row, reps: "", peso: "" }
      );
      const count = Math.max(1, parseInt(parentNumSeries ?? nextSeriesForm.length, 10) || nextSeriesForm.length);
      return {
        ...exObj,
        reps_sugeridas: repsStr,
        peso_sugerido: pesoStr,
        series_detalle: seriesFormToDb(nextSeriesForm, unit, count),
        seriesForm: nextSeriesForm,
        _historyApplied: true,
      };
    }

    return {
      ...exObj,
      reps_sugeridas: repsStr,
      peso_sugerido: pesoStr,
      series_detalle: [],
      seriesForm: [],
      _historyApplied: true,
    };
  };

  const applyBestMarksWithAlts = (cur, historyMap) => {
    const parentCount = Math.max(1, parseInt(cur.num_series, 10) || 4);
    const shouldApplyMain = !hasItemCompleteTargets(cur);
    const mark = shouldApplyMain ? lookupExerciseHistory(historyMap, cur) : null;
    const nextAlts = (cur.alternativas || []).map((alt) => {
      if (hasItemCompleteTargets(alt)) return alt;
      const altMark = lookupExerciseHistory(historyMap, alt);
      return altMark ? applyMarkToExerciseObject(alt, altMark, parentCount) : alt;
    });
    const updatedMain = mark ? applyMarkToExerciseObject(cur, mark, parentCount) : cur;
    const anyApplied = Boolean(mark) || nextAlts.some((a, idx) => a !== (cur.alternativas || [])[idx]);
    return {
      updated: { ...updatedMain, alternativas: nextAlts },
      applied: anyApplied,
    };
  };

  const applyHistoryMarksToExercise = (i, altIdx = null) => {
    setRutinaForm(p => {
      const es = [...p.ejercicios];
      const cur = es[i];
      if (!cur) return p;
      if (altIdx !== null && altIdx !== undefined) {
        updateTargetItem(es, i, altIdx, (altItem, parentCount) => {
          const altMark = lookupExerciseHistory(patientHistoryMarks, altItem);
          return altMark ? applyMarkToExerciseObject(altItem, altMark, parentCount) : altItem;
        });
      } else {
        es[i] = applyBestMarksWithAlts(cur, patientHistoryMarks).updated;
      }
      return { ...p, ejercicios: es };
    });
  };

  const applyAllHistoryMarksToRoutine = () => {
    let appliedCount = 0;
    setRutinaForm(p => {
      const es = p.ejercicios.map((cur) => {
        const res = applyBestMarksWithAlts(cur, patientHistoryMarks);
        if (res.applied) appliedCount++;
        return res.updated;
      });
      return { ...p, ejercicios: es };
    });
    if (appliedCount > 0) {
      setMsg?.(
        <div className="flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)]" />
          Se importaron mejores marcas en {appliedCount} ejercicio{appliedCount === 1 ? "" : "s"}
        </div>
      );
    }
  };

  const remEj = (i) => setRutinaForm(p => ({ ...p, ejercicios: normalizeSupersetBlocks(p.ejercicios.filter((_,x)=>x!==i)) }));
  
  const toggleUnidad = (i) => setRutinaForm(p => { const es=[...p.ejercicios]; es[i]={...es[i], unidad: es[i].unidad ==="lb" ?"kg" :"lb"}; return { ...p, ejercicios:es }; });
  const toggleUnidadAlt = (i, altIdx) => setRutinaForm(p => { const es=[...p.ejercicios]; const alts=[...es[i].alternativas]; alts[altIdx]={...alts[altIdx], unidad: alts[altIdx].unidad ==="lb" ?"kg" :"lb"}; es[i]={...es[i], alternativas: alts}; return { ...p, ejercicios:es }; });
  const updAlt = (i, altIdx, f, v) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    const alts = [...es[i].alternativas];
    const clearHist = f !== "unidad" && f !== "descanso_seg" && f !== "rir_objetivo" && f !== "nota_tecnica";
    alts[altIdx] = { ...alts[altIdx], [f]: v, ...(clearHist ? { _historyApplied: false } : {}) };
    es[i] = { ...es[i], alternativas: alts };
    return { ...p, ejercicios: es };
  });
  const remAlt = (i, altIdx) => setRutinaForm(p => { const es=[...p.ejercicios]; es[i]={...es[i], alternativas: es[i].alternativas.filter((_,x)=>x!==altIdx)}; return { ...p, ejercicios:es }; });
  const promoteAlt = (i, altIdx) => setRutinaForm(p => {
    const es = [...p.ejercicios];
    const main = es[i];
    const alts = [...(main.alternativas || [])];
    const targetAlt = alts[altIdx];
    if (!targetAlt) return p;

    const mainUnit = main.unidad || "kg";
    const parentCount = +main.num_series || 4;
    const mainSeriesFormCopy = Array.isArray(main.seriesForm) ? main.seriesForm.map((s) => ({ ...s })) : [];
    const mainDetalleDb = mainSeriesFormCopy.length > 0
      ? seriesFormToDb(mainSeriesFormCopy, mainUnit, parentCount)
      : normalizeSeriesDetalle(main.series_detalle);

    const oldMainAsAlt = {
      biblioteca_id: main.biblioteca_id || null,
      nombre: main.nombre,
      grupo_muscular: main.grupo_muscular || "",
      tipo_movimiento: main.tipo_movimiento || "",
      gif_url: main.gif_url || "",
      reps_sugeridas: main.reps_sugeridas || 10,
      peso_sugerido: main.peso_sugerido || "",
      unidad: mainUnit,
      series_detalle: mainDetalleDb,
      seriesForm: mainSeriesFormCopy,
      descanso_seg: main.descanso_seg || "",
      rir_objetivo: main.rir_objetivo || "",
      nota_tecnica: main.nota_tecnica || "",
      _showOptions: false,
      _historyApplied: false,
    };

    const newAlts = alts.map((a, idx) => idx === altIdx ? oldMainAsAlt : a);
    const targetUnit = targetAlt.unidad || mainUnit;
    const targetDetalle = normalizeSeriesDetalle(targetAlt.series_detalle);
    const targetPesoInput = targetAlt.peso_sugerido ?? main.peso_sugerido;
    const targetSeriesForm = Array.isArray(targetAlt.seriesForm) && targetAlt.seriesForm.length > 0
      ? targetAlt.seriesForm.map((s) => ({ ...s }))
      : targetDetalle.length > 0
      ? seriesDetalleToForm(targetDetalle, parentCount, targetAlt.reps_sugeridas ?? main.reps_sugeridas, targetPesoInput, targetUnit)
      : [];

    es[i] = {
      ...main,
      biblioteca_id: targetAlt.biblioteca_id || main.biblioteca_id || null,
      nombre: targetAlt.nombre,
      grupo_muscular: targetAlt.grupo_muscular || main.grupo_muscular || "",
      tipo_movimiento: targetAlt.tipo_movimiento || main.tipo_movimiento || "",
      gif_url: targetAlt.gif_url || "",
      reps_sugeridas: targetAlt.reps_sugeridas ?? main.reps_sugeridas,
      peso_sugerido: targetPesoInput,
      unidad: targetUnit,
      series_detalle: targetDetalle,
      seriesForm: targetSeriesForm,
      descanso_seg: targetAlt.descanso_seg || "",
      rir_objetivo: targetAlt.rir_objetivo || "",
      nota_tecnica: targetAlt.nota_tecnica || "",
      _showOptions: false,
      _historyApplied: false,
      _evaluacionClinica: null,
      alternativas: newAlts,
    };

    return { ...p, ejercicios: es };
  });

  // ── Handlers de Drag & Drop ──
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEndDias = (event) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setDias((items) => {
        const oldIndex = items.findIndex(d => String(d.id) === active.id);
        const newIndex = items.findIndex(d => String(d.id) === over.id);
        const newItems = arrayMove(items, oldIndex, newIndex).map((d, idx) => ({ ...d, orden: idx }));
        if (isTemplateMode) {
          syncTemplateSnapshot({ dias: newItems });
          return newItems;
        }
        // Patch in background
        newItems.forEach((d, idx) => {
          if (items[idx]?.orden !== idx || String(d.id).startsWith("temp_") === false) {
            dbPatch(`nutricion_dias?id=eq.${d.id}`, { orden: idx }).catch(e=>console.error(e));
          }
        });
        notifyPlanUpdate("nutricion_dias");
        return newItems;
      });
    }
  };

  const handleDragEndComidas = (event) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setDiaForm((p) => {
        const oldIndex = p.comidas.findIndex(c => String(c._dndId) === active.id);
        const newIndex = p.comidas.findIndex(c => String(c._dndId) === over.id);
        return { ...p, comidas: arrayMove(p.comidas, oldIndex, newIndex) };
      });
    }
  };

  const handleDragEndRutinas = (event) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setRutinas((items) => {
        const oldIndex = items.findIndex(r => String(r.id) === active.id);
        const newIndex = items.findIndex(r => String(r.id) === over.id);
        const newItems = arrayMove(items, oldIndex, newIndex).map((r, idx) => ({ ...r, orden: idx }));
        if (isTemplateMode) {
          syncTemplateSnapshot({ rutinas: newItems });
          return newItems;
        }
        // Patch in background
        newItems.forEach((r, idx) => {
          if (!String(r.id).startsWith("temp_")) {
            dbPatch(`rutinas?id=eq.${r.id}`, { orden: idx }).catch(e=>console.error(e));
          }
        });
        notifyPlanUpdate("rutinas");
        return newItems;
      });
    }
  };

  const handleDragEndEjercicios = (event) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setRutinaForm((p) => {
        const oldIndex = p.ejercicios.findIndex(e => String(e._dndId) === active.id);
        const newIndex = p.ejercicios.findIndex(e => String(e._dndId) === over.id);
        return { ...p, ejercicios: normalizeSupersetBlocks(arrayMove(p.ejercicios, oldIndex, newIndex)) };
      });
    }
  };

  const fmtFecha = (f) => f ? new Date(f+"T12:00:00").toLocaleDateString("es-MX",{month:"short",year:"numeric"}) :"";

  // ── Sin cliente seleccionado ──
  if (!isTemplateMode && !selected) {
    const filteredClientes = (clientes || []).filter(c =>
      c.objetivo !== 'Mi entrenamiento personal' &&
      ((c.nombre || "").toLowerCase().includes(searchProg.toLowerCase()) ||
       (c.email || "").toLowerCase().includes(searchProg.toLowerCase()))
    );
    return (
      <div className="bg-white rounded-none md:rounded-2xl border-y md:border border-[#E2E8F0] p-4 md:p-6 shadow-none md:shadow-sm max-w-2xl">
        <h3 className="text-base font-bold text-[#0B1929] mb-1">Selecciona un paciente para programar</h3>
        <p className="text-xs text-[#6B7A8D] mb-4">Elige a quién deseas asignarle o editarle su plan de alimentación, rutina o evaluación corporal.</p>
        <div className="relative mb-4">
          <Search className="w-4 h-4 text-[#6B7A8D] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchProg}
            onChange={e => setSearchProg(e.target.value)}
            placeholder="Buscar paciente por nombre o correo..."
            className="w-full pl-10 pr-4 py-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
          />
        </div>
        {filteredClientes.length === 0 ? (
          <div className="text-center py-8 text-sm text-[#6B7A8D]">No se encontraron pacientes.</div>
        ) : (
          <div className="flex flex-col divide-y divide-[#F0F4FA] max-h-80 overflow-y-auto">
            {filteredClientes.map(c => (
              <button
                key={c.id}
                onClick={() => setSelected(c)}
                className="flex items-center justify-between py-3 px-3 hover:bg-[#F8FAFC] rounded-xl transition-colors text-left"
              >
                <div>
                  <div className="font-bold text-sm text-[#0B1929]">{c.nombre}</div>
                  <div className="text-xs text-[#6B7A8D]">{c.email}</div>
                </div>
                <span className="text-xs font-bold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-3 py-1 rounded-lg">
                  Seleccionar
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── Verificación de Expediente Inicial para Pacientes Nuevos y Mi Plan ──
  // Si aún no termina de cargar el expediente remoto desde Supabase Storage, mostrar loader sutil para evitar parpadeos
  if (!isTemplateMode && !clinicalLoaded) {
    return (
      <div className="w-full flex-1 flex flex-col items-center justify-center py-24 gap-3 bg-[#F8FAFC]">
        <div className="w-8 h-8 rounded-full border-2 border-[var(--brand-primary)] border-t-transparent animate-spin" />
        <span className="text-xs font-semibold text-[#6B7A8D]">
          {isMiPlan ? "Verificando tu expediente..." : "Verificando expediente del paciente..."}
        </span>
      </div>
    );
  }

  const hasExistingPlan = rutinas.length > 0 || dias.length > 0 || (ciclos && ciclos.length > 0);
  const isExpedienteCompletado = Boolean(
    clinicalRec?.anamnesis_completada ||
    clinicalRec?.anamnesis?.completado_por ||
    hasExistingPlan ||
    skipExpedienteForNow
  );

  if (!isTemplateMode && !isExpedienteCompletado) {
    return (
      <div className="w-full flex-1 flex flex-col min-h-full bg-white md:bg-transparent">
        <NuevoExpedienteForms
          cliente={selected}
          mode={isMiPlan ? "mi_plan" : "nutriologo"}
          onFinished={(savedRec, updatedClient) => {
            setClinicalRec(savedRec);
            if (updatedClient) {
              setSelected((prev) => ({ ...prev, ...updatedClient }));
            }
          }}
          onBackToList={() => {
            if (isMiPlan) {
              setSkipExpedienteForNow(true);
            } else if (onBackToList) {
              onBackToList();
            } else {
              setSelected(null);
            }
          }}
          setMsg={setMsg}
        />
      </div>
    );
  }

  const birthdate = selected?.fecha_nacimiento || clinicalRec?.anamnesis?.fecha_nacimiento || clinicalRec?.antecedentes?.fecha_nacimiento || null;
  const rawSexo = selected?.genero || selected?.sexo || clinicalRec?.anamnesis?.sexo || clinicalRec?.antecedentes?.sexo || null;
  const edadNum = birthdate ? calcEdadFromBirthdate(birthdate) : null;
  const edadStr = edadNum !== null ? `${edadNum} años` : null;
  const sexoStr = rawSexo ? (normalizeSexo(rawSexo) === "M" ? "Masculino" : "Femenino") : null;
  const pesoStr = latestMetrica?.peso ? `${latestMetrica.peso} kg` : (selected?.peso ? `${selected.peso} kg` : null);

  // Metadatos reales del ciclo seleccionado (Punto 2: fechas, vigencia, enfoque y pasos)
  const selectedCycleMeta = (() => {
    if (!cicloSel) return null;
    const parsed = parseCycleData(cicloSel, serviciosActivos);
    const startStr = cicloSel.fecha_inicio || (cicloSel.created_at ? String(cicloSel.created_at).slice(0, 10) : "");
    const endStr = startStr ? addDaysToDate(startStr, Math.max(1, parsed.dias || parsed.semanas * 7) - 1) : "";
    const weekInfo = startStr ? getCurrentCycleWeekInfo(startStr) : null;
    const totalWeeks = Math.max(1, parsed.semanas || 4);
    let statusLabel = null;
    let statusTone = "neutral";
    if (weekInfo) {
      if (weekInfo.isFuture) {
        statusLabel = "Inicia pronto";
        statusTone = "blue";
      } else if (weekInfo.currentCycleWeek > totalWeeks) {
        statusLabel = "Finalizado";
        statusTone = "amber";
      } else {
        statusLabel = `Semana ${weekInfo.currentCycleWeek} de ${totalWeeks}`;
        statusTone = "emerald";
      }
    }
    const stepGoal = evalCycleStepGoal || cycleRoutineStepGoal || null;
    const nameHasDates = Boolean(
      /\([^)]*[-–]\s*[^)]*\)/.test(parsed.nombreBase) ||
      (startStr && parsed.nombreBase.toLowerCase().includes(fmtDate(startStr).toLowerCase()))
    );
    return {
      nombreBase: parsed.nombreBase,
      enfoque: parsed.enfoque,
      startStr,
      endStr,
      nameHasDates,
      statusLabel,
      statusTone,
      stepGoal,
    };
  })();

  return (
    <div className="w-full flex-1 flex flex-col pb-28 md:pb-8">
      {/* ── Cabecera Taller de Plantilla Personal vs Cabecera Mi Plan Unificada vs Cabecera Paciente ── */}
      {isTemplateMode ? (
        <div className="mb-0 md:mb-4 bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] p-3.5 sm:p-5 shadow-none md:shadow-sm">
          <div className="flex flex-col md:flex-row md:items-end gap-3">
            {templateWorkspace?.onBack && (
              <button
                type="button"
                onClick={() => {
                  flushTemplateSync();
                  templateWorkspace.onBack();
                }}
                className="inline-flex items-center justify-center gap-1.5 h-[40px] px-3.5 rounded-xl bg-[#F0F4FA] hover:bg-[#E2E8F0] text-[#0B1929] text-xs font-bold transition-colors cursor-pointer shrink-0 self-start md:self-auto whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Volver a plantillas</span>
              </button>
            )}

            <div className="flex-1 min-w-0">
              <label className="block text-[10px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1">
                Nombre de la plantilla
              </label>
              <input
                type="text"
                value={tplMeta.nombre}
                onChange={(e) => {
                  const val = e.target.value;
                  const nextMeta = { ...tplMeta, nombre: val };
                  setTplMeta(nextMeta);
                  syncTemplateSnapshot({ meta: nextMeta }, { debounce: true });
                }}
                onBlur={() => flushTemplateSync()}
                placeholder={templateType === "nutri" ? "Ej. Definición 2000 kcal · 4 comidas" : "Ej. Hipertrofia Upper/Lower 4 días"}
                className="w-full h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm font-bold text-[#0B1929] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div className="flex-1 min-w-0">
              <label className="block text-[10px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1">
                Etiquetas / Enfoque
              </label>
              <input
                type="text"
                value={tplMeta.tags}
                onChange={(e) => {
                  const val = e.target.value;
                  const nextMeta = { ...tplMeta, tags: val };
                  setTplMeta(nextMeta);
                  syncTemplateSnapshot({ meta: nextMeta }, { debounce: true });
                }}
                onBlur={() => flushTemplateSync()}
                placeholder={templateType === "nutri" ? "Ej. Déficit, Alta Proteína, Vegetariana" : "Ej. Hipertrofia, Fuerza, Gimnasio"}
                className="w-full h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-xs sm:text-sm font-medium text-[#0B1929] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>
        </div>
      ) : isMiPlan ? (
        /* ── CABECERA BLANCA UNIFICADA PARA MI PLAN (ESTÁNDAR FLUX 42px) ── */
        <div className="px-4 md:px-8 pt-3 pb-3 md:pt-6 md:pb-5 bg-white border-b-0 md:border-b border-[#E2E8F0] space-y-3 md:space-y-3.5">
          {/* Fila 1: Título + Datos demográficos + Botón único Expediente */}
          <div className="flex items-start sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
                {miPlanEyebrow}
              </p>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] leading-tight" style={{ fontFamily: "DM Sans" }}>
                  Mi Plan
                </h1>
                <div className="hidden md:flex items-center gap-1.5 flex-wrap">
                  {edadStr && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                      {edadStr}
                    </span>
                  )}
                  {sexoStr && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                      {sexoStr}
                    </span>
                  )}
                  {pesoStr && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                      {pesoStr}
                    </span>
                  )}
                  {selected?.objetivo && selected.objetivo !== "Mi entrenamiento personal" && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-blue-50/70 text-[var(--brand-primary)] truncate max-w-[220px]" title={selected.objetivo}>
                      {selected.objetivo}
                    </span>
                  )}
                </div>
              </div>
              {/* Pills demográficos compactos en móvil (1 línea) */}
              {(edadStr || sexoStr || pesoStr) && (
                <div className="flex md:hidden items-center gap-1.5 flex-wrap mt-1">
                  {edadStr && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                      {edadStr}
                    </span>
                  )}
                  {sexoStr && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                      {sexoStr}
                    </span>
                  )}
                  {pesoStr && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                      {pesoStr}
                    </span>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowExpediente(true)}
              className="h-[36px] md:h-[42px] px-3 md:px-4 rounded-xl text-xs sm:text-sm font-bold border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0B1929] transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
              title="Abrir Expediente Clínico Integral"
            >
              <ClipboardList className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <span>Expediente</span>
              {clinicalRec?.solicitud_activa && (
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" title="Solicitud activa de llenado" />
              )}
            </button>
          </div>

          {/* Fila 2: Selector de Mis Planes integrado + Metadatos reales (Punto 2) + Botones separados (Punto 4) */}
          <div className="pt-2.5 md:pt-3 border-t border-[#F0F4FA] space-y-2">
            {/* Móvil: fila superior con etiqueta MIS PLANES + Anteriores + Nuevo */}
            <div className="flex md:hidden items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider">
                Mis Planes
              </span>
              <div className="flex items-center gap-1.5">
                {ciclos.filter(c => !c.activo).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowPastCycles(p => !p)}
                    className="h-[34px] px-2.5 flex items-center justify-center gap-1 border border-[#E2E8F0] rounded-xl text-xs font-semibold text-[#6B7A8D] hover:bg-gray-50 transition-colors cursor-pointer"
                    title="Ver planes anteriores"
                  >
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showPastCycles ? "rotate-180" : ""}`} />
                  </button>
                )}
                {/* Punto 4: botón de nuevo plan con etiqueta clara también en móvil */}
                <button
                  type="button"
                  onClick={openCreatePlan}
                  className="h-[34px] px-3 text-xs flex items-center justify-center gap-1 rounded-xl border border-[var(--brand-primary)] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 transition-colors font-bold cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>{ciclos.length === 0 ? "Nuevo" : "Siguiente"}</span>
                </button>
              </div>
            </div>

            {ciclos.length === 0 ? (
              <div className="text-center py-6 px-4 text-[#6B7A8D] text-xs sm:text-[13px] border-2 border-dashed border-[#E2E8F0] rounded-2xl bg-gray-50/50 flex flex-col items-center justify-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-blue-50 text-[var(--brand-primary)] flex items-center justify-center">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-semibold text-[#0B1929] text-sm">Aún no tienes un plan activo</p>
                  <p className="text-[#6B7A8D] mt-0.5">Crea tu primer plan para configurar tus metas, alimentación y rutina.</p>
                </div>
                <button
                  type="button"
                  onClick={openCreatePlan}
                  className="mt-1 h-[38px] px-4 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 shadow-sm transition-opacity flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear Primer Plan</span>
                </button>
              </div>
            ) : (
              <>
                {/* Fila única en Escritorio: [Plan activo + Editar + Eliminar + Metadatos inline]  <-->  [Anteriores + Siguiente Plan] */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    {/* Punto 4 (aislado/reversible): Ciclos activos con botones Editar/Eliminar separados */}
                    {ciclos.filter(c => c.activo).map(c => (
                      <div key={c.id} className="flex items-center gap-1.5 w-full sm:w-auto flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => { setCicloSel(c); setShowPastCycles(false); }}
                          className={`flex-1 sm:flex-initial min-w-0 h-[38px] flex items-center gap-2 px-3.5 rounded-xl text-[13px] transition-colors border cursor-pointer ${
                            cicloSel?.id === c.id
                              ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] font-bold shadow-2xs"
                              : "bg-[#0B1929]/5 border-[#E2E8F0] text-[var(--brand-primary)] hover:bg-[#0B1929]/10 font-medium"
                          }`}
                        >
                          <span className="truncate">{c.nombre.split("|")[0]}</span>
                          <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${cicloSel?.id === c.id ? "bg-white" : "bg-green-400"}`} />
                        </button>
                        {cicloSel?.id === c.id && !isReadOnly && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); openEditPlan(c); }}
                            title="Editar este plan"
                            className="w-[38px] h-[38px] rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#6B7A8D] hover:text-[var(--brand-primary)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {cicloSel?.id === c.id && (
                          <button
                            type="button"
                            onClick={(e) => eliminarCiclo(c, e)}
                            title="Eliminar este plan"
                            className="w-[38px] h-[38px] rounded-xl border border-[#E2E8F0] bg-white hover:bg-rose-50 text-[#6B7A8D] hover:text-rose-600 hover:border-rose-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}

                    {/* Punto 2: Metadatos reales inline (sin repetir fecha si ya está en el nombre del plan) */}
                    {selectedCycleMeta && (
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[#6B7A8D]">
                        {selectedCycleMeta.statusLabel && (
                          <span
                            className={`font-bold px-2 py-0.5 rounded-md border whitespace-nowrap ${
                              selectedCycleMeta.statusTone === "emerald"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                : selectedCycleMeta.statusTone === "amber"
                                ? "bg-amber-50 text-amber-700 border-amber-200/80"
                                : "bg-blue-50 text-[var(--brand-primary)] border-blue-200/80"
                            }`}
                          >
                            {selectedCycleMeta.statusLabel}
                          </span>
                        )}
                        {!selectedCycleMeta.nameHasDates && selectedCycleMeta.startStr && selectedCycleMeta.endStr && (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Calendar className="w-3 h-3 text-[#94A3B8]" />
                            {fmtDate(selectedCycleMeta.startStr)} – {fmtDate(selectedCycleMeta.endStr)}
                          </span>
                        )}
                        {selectedCycleMeta.enfoque && (
                          <span className="inline-flex items-center gap-1 font-medium text-[#0B1929] bg-[#F8FAFC] border border-[#E2E8F0] px-2 py-0.5 rounded-md truncate max-w-[180px]">
                            <Target className="w-3 h-3 text-[var(--brand-primary)] shrink-0" />
                            <span className="truncate">{selectedCycleMeta.enfoque}</span>
                          </span>
                        )}
                        {selectedCycleMeta.stepGoal && (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Footprints className="w-3 h-3 text-[var(--brand-primary)]" />
                            <span>{selectedCycleMeta.stepGoal.toLocaleString()} pasos/día</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Escritorio derecha: Anteriores + Siguiente Plan en la misma fila */}
                  <div className="hidden md:flex items-center gap-2 shrink-0">
                    {ciclos.filter(c => !c.activo).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowPastCycles(p => !p)}
                        className="h-[38px] px-3 flex items-center justify-center gap-1.5 border border-[#E2E8F0] rounded-xl text-xs font-semibold text-[#6B7A8D] hover:bg-gray-50 transition-colors cursor-pointer"
                        title="Ver planes anteriores"
                      >
                        <span>Anteriores ({ciclos.filter(c => !c.activo).length})</span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showPastCycles ? "rotate-180" : ""}`} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openCreatePlan}
                      className="h-[38px] px-3.5 text-xs flex items-center justify-center gap-1.5 rounded-xl border border-[var(--brand-primary)] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 transition-colors font-bold cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>{ciclos.length === 0 ? "Crear Primer Plan" : "Siguiente Plan"}</span>
                    </button>
                  </div>
                </div>

                {/* Ciclos pasados (desplegable debajo cuando está activo) */}
                {ciclos.filter(c => !c.activo).length > 0 && showPastCycles && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 animate-in fade-in">
                    {isEstandar ? (
                      <div
                        onClick={() => openPaywall("historial")}
                        className="flex items-center px-4 h-[38px] text-[13px] border border-[#E2E8F0] rounded-xl bg-gray-50/50 relative overflow-hidden min-w-[200px] cursor-pointer hover:bg-slate-100 transition-all"
                        title="Desbloquear historial de ciclos con FLUX Pro"
                      >
                        <div className="absolute inset-0 backdrop-blur-[2px] bg-white/60 z-10 flex flex-col items-center justify-center p-1.5 text-center">
                          <span className="font-bold text-[#0B1929] text-xs flex items-center gap-1">
                            <Lock className="w-3 h-3 text-amber-600" /> Historial Bloqueado
                          </span>
                        </div>
                        <div className="opacity-30 blur-[1px] flex gap-2">
                          <div className="w-20 h-4 bg-gray-300 rounded"></div>
                          <div className="w-16 h-4 bg-gray-300 rounded"></div>
                        </div>
                      </div>
                    ) : (
                      ciclos.filter(c => !c.activo).map(c => (
                        <div key={c.id} className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => setCicloSel(c)}
                            className={`h-[38px] flex items-center px-3.5 rounded-xl text-[13px] transition-colors border cursor-pointer ${
                              cicloSel?.id === c.id
                                ? "bg-[#6B7A8D] text-white border-[#6B7A8D] font-bold"
                                : "bg-transparent text-[#6B7A8D] border-[#E2E8F0] font-medium hover:bg-gray-50"
                            }`}
                          >
                            {c.nombre.split("|")[0]}
                          </button>
                          {cicloSel?.id === c.id && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); openEditPlan(c); }}
                                title="Editar este plan"
                                className="w-[38px] h-[38px] rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#6B7A8D] hover:text-[#0B1929] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => eliminarCiclo(c, e)}
                                title="Eliminar este plan"
                                className="w-[38px] h-[38px] rounded-xl border border-[#E2E8F0] bg-white hover:bg-rose-50 text-[#6B7A8D] hover:text-rose-600 hover:border-rose-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {cicloSel && !cicloSel.activo && (
                  <div className="mt-1 text-xs text-yellow-700 bg-yellow-50 border border-yellow-200 px-3 py-2 rounded-xl flex items-center gap-2">
                    <Lock className="w-[14px] h-[14px] shrink-0" />
                    <span>
                      Est&aacute;s viendo el historial de <strong className="text-[#0B1929]">{cicloSel.nombre.split("|")[0]}</strong>. Solo lectura — el plan activo es el resaltado.
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Fila 3: Switch principal anclado (Evaluación | Nutrición | Rutina) + Escritorio inline Programar/Tracking + Acceso rápido */}
          {ciclos.length > 0 && (
            <div className="pt-1 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="grid grid-cols-3 sm:inline-flex gap-1 bg-[#F0F4FA] rounded-xl p-1 h-[42px] w-full sm:w-max">
                {[
                  { k: "progreso", ic: <BarChart2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />, lb: "Evaluación" },
                  ...(serviciosActivos.nutricion ? [{ k: "nutri", ic: <Utensils className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />, lb: "Nutrición" }] : []),
                  ...(serviciosActivos.entrenamiento ? [{ k: "deporte", ic: <Dumbbell className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />, lb: "Rutina" }] : []),
                ].map(({ k, ic, lb }) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSubtab(k)}
                    className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-5 rounded-lg text-xs sm:text-sm whitespace-nowrap transition-all cursor-pointer ${
                      subtab === k
                        ? "bg-white shadow-sm text-[var(--brand-primary)] font-bold"
                        : "text-[#6B7A8D] hover:text-[#0B1929] font-medium"
                    }`}
                  >
                    {ic} <span>{lb}</span>
                  </button>
                ))}
              </div>

              {/* Escritorio: Programar | Tracking inline + Acceso rápido a ejecutar (Puntos 3 y 5) */}
              {subtab === "nutri" && (
                <div className="hidden md:flex items-center gap-2 shrink-0">
                  <div className="inline-flex gap-1 bg-[#F0F4FA] rounded-xl p-1 h-[42px]">
                    <button
                      type="button"
                      onClick={() => setNutriView("programar")}
                      className={`flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        nutriView === "programar"
                          ? "bg-white shadow-sm text-[var(--brand-primary)]"
                          : "text-[#6B7A8D] hover:text-[#0B1929]"
                      }`}
                    >
                      <Utensils className="w-3.5 h-3.5" /> Programar
                    </button>
                    <button
                      type="button"
                      onClick={() => setNutriView("tracking")}
                      className={`flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        nutriView === "tracking"
                          ? "bg-white shadow-sm text-[var(--brand-primary)]"
                          : "text-[#6B7A8D] hover:text-[#0B1929]"
                      }`}
                    >
                      <Activity className="w-3.5 h-3.5" /> Tracking
                    </button>
                  </div>
                  {dias.length > 0 && serviciosActivos.nutricion && (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "nutricion" } }))}
                      className="h-[42px] px-3.5 rounded-xl text-xs font-bold border border-[var(--brand-primary)]/25 bg-[var(--brand-primary)]/10 hover:bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] transition-all cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <span>Ir a mi dieta</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {subtab === "deporte" && (
                <div className="hidden md:flex items-center gap-2 shrink-0">
                  <div className="inline-flex gap-1 bg-[#F0F4FA] rounded-xl p-1 h-[42px]">
                    <button
                      type="button"
                      onClick={() => setEntrenoView("programar")}
                      className={`flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        entrenoView === "programar"
                          ? "bg-white shadow-sm text-[var(--brand-primary)]"
                          : "text-[#6B7A8D] hover:text-[#0B1929]"
                      }`}
                    >
                      <Dumbbell className="w-3.5 h-3.5" /> Programar
                    </button>
                    <button
                      type="button"
                      onClick={() => setEntrenoView("tracking")}
                      className={`flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        entrenoView === "tracking"
                          ? "bg-white shadow-sm text-[var(--brand-primary)]"
                          : "text-[#6B7A8D] hover:text-[#0B1929]"
                      }`}
                    >
                      <Activity className="w-3.5 h-3.5" /> Tracking
                    </button>
                  </div>
                  {rutinas.length > 0 && serviciosActivos.entrenamiento && (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "entrenamiento" } }))}
                      className="h-[42px] px-3.5 rounded-xl text-xs font-bold border border-[var(--brand-primary)]/25 bg-[var(--brand-primary)]/10 hover:bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] transition-all cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <span>Ir a entrenar</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
      <>
      <div className="mb-0 md:mb-4 bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] px-3 pt-2.5 pb-1.5 sm:p-5 shadow-none md:shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-3">
          
          {/* Lado izquierdo: Información del paciente (Móvil) */}
          <div className="flex md:hidden flex-col gap-1.5 sm:gap-2 min-w-0 flex-1">
            {/* Fila 1: Botón Volver + (Nombre arriba + Banners demográficos debajo) + Botón Editar */}
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              {!isMiPlan && (
                <button
                  type="button"
                  onClick={() => (onBackToList ? onBackToList() : setSelected(null))}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#F0F4FA] hover:bg-[#E2E8F0] text-[#0B1929] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  title="Volver a la lista de pacientes"
                  aria-label="Volver a la lista de pacientes"
                >
                  <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              )}
              <div className="flex flex-col gap-1 min-w-0 flex-1">
                {!isMiPlan && selected?.telefono ? (
                  <a
                    href={`https://wa.me/${sanitizeWhatsAppPhone(selected.telefono)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-w-0 max-w-full group"
                    title="Abrir chat de WhatsApp con el paciente"
                  >
                    <span className="text-base sm:text-lg font-bold text-[#0B1929] group-hover:text-emerald-700 truncate leading-tight transition-colors">
                      {formatShortName(selected?.nombre, selected?.apellidos) || "Paciente"}
                    </span>
                    <MessageCircle className="w-4 h-4 text-[#25D366] shrink-0" />
                  </a>
                ) : (
                  <h2 className="text-base sm:text-lg font-bold text-[#0B1929] truncate leading-tight" title={selected?.nombre}>
                    {formatShortName(selected?.nombre, selected?.apellidos) || (isMiPlan ? "Mi Plan Personal" : "Paciente")}
                  </h2>
                )}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {edadStr && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                      {edadStr}
                    </span>
                  )}
                  {sexoStr && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                      {sexoStr}
                    </span>
                  )}
                  {pesoStr && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                      {pesoStr}
                    </span>
                  )}
                  {selected?.objetivo && (
                    <span className="hidden sm:inline-block text-[11px] font-medium px-2 py-0.5 rounded-md bg-blue-50/70 text-[var(--brand-primary)] truncate max-w-[200px]" title={selected.objetivo}>
                      {selected.objetivo}
                    </span>
                  )}
                </div>
              </div>
              {!isMiPlan && !isTemplateMode && onEditClient && selected && (
                <button
                  type="button"
                  onClick={() => onEditClient(selected)}
                  className="md:hidden w-9 h-9 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F0F4FA] text-[#6B7A8D] hover:text-[var(--brand-primary)] flex items-center justify-center transition-colors shadow-2xs shrink-0 cursor-pointer"
                  title="Editar datos básicos del paciente"
                  aria-label="Editar datos básicos del paciente"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Lado izquierdo: Información del paciente (Escritorio compacto alineado al botón volver) */}
          <div className="hidden md:flex items-center gap-3.5 min-w-0 flex-1">
            {!isMiPlan && (
              <button
                type="button"
                onClick={() => (onBackToList ? onBackToList() : setSelected(null))}
                className="w-10 h-10 rounded-xl bg-[#F0F4FA] hover:bg-[#E2E8F0] text-[#0B1929] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                title="Volver a la lista de pacientes"
                aria-label="Volver a la lista de pacientes"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="flex flex-col gap-1 min-w-0 flex-1">
              {/* Línea 1: Nombre + Correo y WhatsApp justo a la derecha */}
              <div className="flex items-baseline gap-2.5 flex-wrap min-w-0">
                <h2 className="text-lg font-bold text-[#0B1929] truncate leading-tight" title={selected?.nombre}>
                  {formatShortName(selected?.nombre, selected?.apellidos) || (isMiPlan ? "Mi Plan Personal" : "Paciente")}
                </h2>
                <div className="text-xs text-[#6B7A8D] flex items-center gap-2 flex-wrap min-w-0">
                  {selected?.email && (
                    <span className="truncate text-[#9BA5B0]" title={selected.email}>
                      {selected.email}
                    </span>
                  )}
                  {!isMiPlan && selected?.telefono && (
                    <span className="flex items-center gap-1.5 shrink-0">
                      {selected?.email && <span className="text-slate-300">•</span>}
                      <a
                        href={`https://wa.me/${sanitizeWhatsAppPhone(selected.telefono)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-semibold transition-colors"
                        title="Abrir chat de WhatsApp con el paciente"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>{selected.telefono}</span>
                      </a>
                    </span>
                  )}
                </div>
              </div>

              {/* Línea 2: Banners demográficos justo debajo del nombre */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {edadStr && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                    {edadStr}
                  </span>
                )}
                {sexoStr && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F0F4FA] text-[#6B7A8D] whitespace-nowrap">
                    {sexoStr}
                  </span>
                )}
                {pesoStr && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                    {pesoStr}
                  </span>
                )}
                {selected?.objetivo && (
                  <span className="inline-block text-[11px] font-medium px-2 py-0.5 rounded-md bg-blue-50/70 text-[var(--brand-primary)] truncate max-w-[240px]" title={selected.objetivo}>
                    {selected.objetivo}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Acciones (Histórico y Expediente) */}
          <div className="flex items-center gap-2 pt-1 md:pt-0 shrink-0">
            <button
              type="button"
              onClick={() => setShowHistorico(true)}
              className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-bold border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0B1929] transition-all shadow-2xs cursor-pointer"
              title="Abrir progreso histórico plan a plan en pantalla completa"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span>Histórico</span>
            </button>

            <button
              type="button"
              onClick={() => setShowExpediente(true)}
              className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-bold border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0B1929] transition-all shadow-2xs cursor-pointer"
              title="Abrir Expediente Clínico Integral"
            >
              <ClipboardList className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span>Expediente</span>
              {clinicalRec?.solicitud_activa && (
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" title="Solicitud activa de llenado" />
              )}
            </button>
          </div>

        </div>
      </div>

      {/* ── Resumen Clínico Inteligente IA (Solo vista paciente; en Mi Plan vive dentro de Evaluación) ── */}
      {(clinicalRec?.anamnesis_completada || hasAnamnesisData(clinicalRec?.anamnesis)) && (
        <ClinicalAiSummaryCard
          cliente={selected}
          clinicalRec={clinicalRec}
          onRecordUpdated={(rec) => setClinicalRec(rec)}
        />
      )}

      {/* ── Selector de Ciclos (Vista Paciente) ── */}
      <div className="mb-2.5 md:mb-5 bg-white rounded-none md:rounded-xl border-0 md:border border-[#E2E8F0] px-3 py-1.5 sm:px-4 sm:py-3.5 md:p-4 shadow-none md:shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-3">
          <span className="text-xs sm:text-[13px] font-bold text-[#0B1929] uppercase tracking-[0.8px]">Planes del Paciente</span>
          <div className="flex items-center gap-1.5 sm:gap-2">
            {ciclos.filter(c => !c.activo).length > 0 && (
              <button
                onClick={() => setShowPastCycles(p => !p)}
                className="w-8 h-8 sm:w-auto sm:px-3 sm:py-1.5 flex items-center justify-center border border-[#E2E8F0] rounded-xl text-[#6B7A8D] hover:bg-gray-50 transition-colors cursor-pointer"
                title="Ver planes anteriores"
              >
                <ChevronDown className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform ${showPastCycles ?"rotate-180" :""}`} />
              </button>
            )}
            <button className="w-8 h-8 sm:w-auto sm:px-3 sm:py-1.5 text-xs flex items-center justify-center sm:gap-1 rounded-xl border border-[var(--brand-primary)] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 transition-colors font-semibold cursor-pointer" onClick={openCreatePlan}>
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" /> <span className="hidden sm:inline">{ciclos.length === 0 ?"Crear Primer Plan" :"Siguiente Plan"}</span>
            </button>
          </div>
        </div>

        {ciclos.length === 0 ? (
          <div className="text-center py-8 px-4 text-[#6B7A8D] text-xs sm:text-[13px] border-2 border-dashed border-[#E2E8F0] rounded-2xl bg-gray-50/50 mb-1 flex flex-col items-center justify-center gap-3">
            <div className="w-10 h-10 rounded-full bg-blue-50 text-[var(--brand-primary)] flex items-center justify-center">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <p className="font-semibold text-[#0B1929] text-sm">Aún no hay planes configurados para este paciente</p>
              <p className="text-[#6B7A8D] mt-0.5">Crea el primer plan para comenzar a estructurar la alimentación y la rutina.</p>
            </div>
            <button
              onClick={openCreatePlan}
              className="mt-1 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 shadow-sm transition-opacity flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Crear Primer Plan</span>
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
            {/* Ciclos Activos */}
            {ciclos.filter(c => c.activo).map(c => (
              <div key={c.id} className="flex items-stretch w-full sm:w-auto flex-shrink-0 group">
                <button 
                  onClick={() => { setCicloSel(c); setShowPastCycles(false); }}
                  className={`flex-1 sm:flex-initial min-w-0 flex items-center gap-1.5 px-4 py-2 text-[13px] transition-colors border ${
                    cicloSel?.id === c.id 
                      ?"bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] font-bold" 
                      :"bg-[#0B1929]/5 border-[#E2E8F0] text-[var(--brand-primary)] hover:bg-[#0B1929]/10 font-medium" 
                  } ${cicloSel?.id === c.id ?"rounded-l-xl border-r-0" :"rounded-xl"}`}
                >
                  <span className="truncate">{c.nombre.split("|")[0]}</span>
                  <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${cicloSel?.id===c.id ?"bg-white" :"bg-green-400"}`}/>
                </button>
                {cicloSel?.id === c.id && !isReadOnly && (
                  <button
                    onClick={(e) => { e.stopPropagation(); openEditPlan(c); }}
                    title="Editar este plan"
                    className="flex items-center justify-center px-2.5 bg-[var(--brand-primary)] text-white/90 hover:text-white border-y border-r border-white/20 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                )}
                {cicloSel?.id === c.id && (
                  <button
                    onClick={(e) => eliminarCiclo(c, e)}
                    title="Eliminar este plan"
                    className="flex items-center justify-center px-2.5 bg-[var(--brand-primary)] text-white/80 hover:text-white border-y border-r border-[var(--brand-primary)] rounded-r-xl transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}

            {/* Ciclos Pasados (Acordeón) */}
            {ciclos.filter(c => !c.activo).length > 0 && (
              <>

                {showPastCycles && isEstandar ? (
                  <div 
                    onClick={() => openPaywall("historial")}
                    className="flex items-center px-4 py-2 text-[13px] border border-[#E2E8F0] rounded-xl bg-gray-50/50 relative overflow-hidden group min-w-[200px] cursor-pointer hover:bg-slate-100 transition-all active:scale-98"
                    title="Desbloquear historial de ciclos con FLUX Pro"
                  >
                    <div className="absolute inset-0 backdrop-blur-[2px] bg-white/60 z-10 flex flex-col items-center justify-center p-2 text-center">
                      <span className="font-bold text-[#0B1929] text-xs flex items-center gap-1">
                        <Lock className="w-3 h-3 text-amber-600" />
                        Historial Bloqueado
                      </span>
                      <span className="text-[10px] text-[var(--brand-primary)] font-bold leading-tight underline">
                        Desbloquear con Pro
                      </span>
                    </div>
                    {/* Falsos botones de fondo */}
                    <div className="opacity-30 blur-[1px] flex gap-2">
                      <div className="w-20 h-4 bg-gray-300 rounded"></div>
                      <div className="w-16 h-4 bg-gray-300 rounded"></div>
                    </div>
                  </div>
                ) : showPastCycles && !isEstandar ? (
                  ciclos.filter(c => !c.activo).map(c => (
                    <div key={c.id} className="flex items-stretch flex-shrink-0 group animate-in fade-in slide-in-from-left-2">
                      <button 
                        onClick={() => setCicloSel(c)}
                        className={`flex items-center px-4 py-2 text-[13px] transition-colors border ${
                          cicloSel?.id === c.id 
                            ?"bg-[#6B7A8D] text-white border-[#6B7A8D] font-bold" 
                            :"bg-transparent text-[#6B7A8D] border-[#E2E8F0] font-medium hover:bg-gray-50"
                        } ${cicloSel?.id === c.id ?"rounded-l-xl border-r-0" :"rounded-xl"}`}
                      >
                        {c.nombre.split("|")[0]}
                      </button>
                      {cicloSel?.id === c.id && (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); openEditPlan(c); }}
                            title="Editar este plan"
                            className="flex items-center justify-center px-2.5 bg-[#6B7A8D] text-white/90 hover:text-white border-y border-r border-white/20 transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => eliminarCiclo(c, e)}
                            title="Eliminar este plan"
                            className="flex items-center justify-center px-2.5 bg-[#6B7A8D] text-white/80 hover:text-white border-y border-r border-[#6B7A8D] rounded-r-xl transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  ))
                ) : null}
              </>
            )}
          </div>
          {cicloSel && !cicloSel.activo && (
            <div className="mt-3 text-xs text-yellow-600 bg-yellow-50 border border-yellow-200 px-3 py-2 rounded-lg flex items-center gap-2">
              <Lock className="w-[14px] h-[14px]" /> Estás viendo el historial de <strong className="text-[#0B1929]">{cicloSel.nombre.split("|")[0]}</strong>. Solo lectura — el plan activo es el resaltado.
            </div>
          )}
          </>
        )}
      </div>
      </>
      )}

      {/* ── Solo mostrar herramientas inferiores si existe al menos un plan creado (o estamos en Taller de Plantillas) ── */}
      {(ciclos.length > 0 || isTemplateMode) && (
        <div className={isMiPlan && !isTemplateMode ? "flex-1 w-full min-w-0 p-0 md:p-8" : ""}>
      {/* ── Sub-tabs (Solo vista paciente; en Mi Plan ya vive dentro de la cabecera blanca unificada) ── */}
      {!isTemplateMode && !isMiPlan && (
      <div className="flex gap-1 mb-3.5 md:mb-4 mx-3 md:mx-0 bg-[#F0F4FA] rounded-xl p-1 w-[calc(100%-1.5rem)] sm:w-max overflow-x-auto scroll-hide">
        {[
          { k:"progreso", ic: <BarChart2 className="w-4 h-4 shrink-0"/>, lb:"Evaluación" },
          ...(serviciosActivos.nutricion ? [{ k:"nutri", ic: <Utensils className="w-4 h-4 shrink-0"/>, lb:"Nutrición" }] : []),
          ...(serviciosActivos.entrenamiento ? [{ k:"deporte", ic: <Dumbbell className="w-4 h-4 shrink-0"/>, lb:"Rutina" }] : []),
        ].map(({ k, ic, lb }) => (
          <button 
            key={k} 
            onClick={() => setSubtab(k)} 
            className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 rounded-lg text-xs sm:text-[13px] whitespace-nowrap transition-all flex-1 sm:flex-none shrink-0 ${
              subtab === k 
                ?"bg-white shadow-sm text-[var(--brand-primary)] font-bold border border-transparent" 
                :"text-[#6B7A8D] hover:text-[#0B1929] border border-transparent"
            }`}
          >
            {ic} {lb}
          </button>
        ))}
      </div>
      )}

      {loading ? <ListSkeleton rows={4} /> : <>

        {/* ── NUTRICIÓN ── */}
        {subtab ==="nutri" && (
          <div>
            {/* Sub-pestañas: Programar vs Tracking */}
            {!isTemplateMode && (
              isMiPlan ? (
                /* Móvil Mi Plan: barra contextual compacta (en escritorio vive en la cabecera blanca) */
                <div className="md:hidden flex items-center justify-between gap-2 px-4 py-2 bg-white border-t border-b border-[#E2E8F0] mb-2">
                  <button
                    type="button"
                    onClick={() => setNutriView(v => v === "programar" ? "tracking" : "programar")}
                    className={`h-[32px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                      nutriView === "tracking"
                        ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                        : "bg-[#F0F4FA] text-[#0B1929]"
                    }`}
                  >
                    {nutriView === "tracking" ? (
                      <>
                        <Utensils className="w-3.5 h-3.5" />
                        <span>Volver al editor</span>
                      </>
                    ) : (
                      <>
                        <Activity className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                        <span>Ver adherencia</span>
                      </>
                    )}
                  </button>
                  {dias.length > 0 && serviciosActivos.nutricion && (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "nutricion" } }))}
                      className="h-[32px] px-3 rounded-lg text-xs font-bold border border-[#E2E8F0] bg-white text-[#0B1929] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Ir a dieta</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex gap-1 mb-3.5 md:mb-4 mx-3 md:mx-0 bg-[#F0F4FA] rounded-xl p-1 w-[calc(100%-1.5rem)] sm:w-max">
                  <button
                    type="button"
                    onClick={() => setNutriView("programar")}
                    className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 rounded-lg text-xs sm:text-[13px] whitespace-nowrap transition-all flex-1 sm:flex-none cursor-pointer ${
                      nutriView === "programar"
                        ? "bg-white shadow-sm text-[var(--brand-primary)] font-bold border border-transparent"
                        : "text-[#6B7A8D] hover:text-[#0B1929] border border-transparent"
                    }`}
                  >
                    <Utensils className="w-3.5 h-3.5" />
                    <span>Programar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNutriView("tracking")}
                    className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 rounded-lg text-xs sm:text-[13px] whitespace-nowrap transition-all flex-1 sm:flex-none cursor-pointer ${
                      nutriView === "tracking"
                        ? "bg-white shadow-sm text-[var(--brand-primary)] font-bold border border-transparent"
                        : "text-[#6B7A8D] hover:text-[#0B1929] border border-transparent"
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Tracking</span>
                  </button>
                </div>
              )
            )}

            <div className={isTemplateMode || nutriView === "programar" ? "" : "hidden"}>
              {/* ── Taller Manual de Kcal, Macros y SMAE (Solo en Modo Plantilla) ── */}
              {isTemplateMode && (
                <div className="mb-0 md:mb-4 bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] px-3.5 pt-2 pb-3.5 md:p-5 shadow-none md:shadow-sm space-y-3.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-blue-50 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                      <Calculator className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-[#0B1929]">
                        Metas Manuales (Kcal, Macros &amp; SMAE)
                      </h3>
                      <p className="text-[11px] text-[#6B7A8D]">
                        Ajusta con sliders o escribe directamente Kcal, % o gramos; el cuadro SMAE se sincroniza en vivo.
                      </p>
                    </div>
                  </div>

                  {/* Fila 1: Calorías Meta con ajuste rápido y suma de porcentajes */}
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <label className="text-[11px] font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                        Calorías Meta
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateTplMacroField("calorias", Math.max(800, (tplCurKcal || 2000) - 100))}
                          className="w-7 h-8 rounded-lg bg-white border border-[#E2E8F0] hover:bg-gray-100 text-xs font-bold text-[#0B1929] flex items-center justify-center cursor-pointer"
                          title="Restar 100 kcal"
                        >
                          −
                        </button>
                        <div className="flex items-center bg-white border border-[var(--brand-primary)]/40 rounded-lg px-2.5 h-8">
                          <input
                            type="number"
                            min="0"
                            value={macros.calorias}
                            onChange={(e) => updateTplMacroField("calorias", e.target.value)}
                            onBlur={() => flushTemplateSync()}
                            placeholder="2000"
                            className="w-16 text-center text-sm font-black text-[var(--brand-primary)] bg-transparent outline-none tabular-nums"
                          />
                          <span className="text-[11px] font-semibold text-[#6B7A8D] ml-1">kcal</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateTplMacroField("calorias", (tplCurKcal || 2000) + 100)}
                          className="w-7 h-8 rounded-lg bg-white border border-[#E2E8F0] hover:bg-gray-100 text-xs font-bold text-[#0B1929] flex items-center justify-center cursor-pointer"
                          title="Sumar 100 kcal"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-[#6B7A8D] font-medium">Distribución:</span>
                      <span
                        className={`font-bold px-2 py-0.5 rounded-full ${
                          tplPctSum === 100
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {tplPctSum}%
                      </span>
                    </div>
                  </div>

                  {/* Fila 2: Sliders de Macros estilo Evaluación + inputs editables directos (% y g) */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {[
                      {
                        key: "p",
                        field: "proteina",
                        label: "Proteína",
                        pct: tplPPct,
                        grams: macros.proteina,
                        min: 10,
                        max: 60,
                        colorHex: "#2563EB",
                        trackBg: "#DBEAFE",
                        borderCls: "border-blue-200/90",
                        titleCls: "text-blue-800",
                        btnCls: "bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100",
                        thumbBorder: "[&::-webkit-slider-thumb]:border-blue-600",
                      },
                      {
                        key: "c",
                        field: "carbohidratos",
                        label: "Carbohidratos",
                        pct: tplCPct,
                        grams: macros.carbohidratos,
                        min: 5,
                        max: 75,
                        colorHex: "#059669",
                        trackBg: "#D1FAE5",
                        borderCls: "border-emerald-200/90",
                        titleCls: "text-emerald-800",
                        btnCls: "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100",
                        thumbBorder: "[&::-webkit-slider-thumb]:border-emerald-600",
                      },
                      {
                        key: "g",
                        field: "grasas",
                        label: "Grasas",
                        pct: tplGPct,
                        grams: macros.grasas,
                        min: 10,
                        max: 60,
                        colorHex: "#D97706",
                        trackBg: "#FEF3C7",
                        borderCls: "border-amber-200/90",
                        titleCls: "text-amber-800",
                        btnCls: "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100",
                        thumbBorder: "[&::-webkit-slider-thumb]:border-amber-600",
                      },
                    ].map((m) => {
                      const clampedSlider = Math.min(m.max, Math.max(m.min, Number(m.pct) || m.min));
                      const fillPct = Math.round(((clampedSlider - m.min) / (m.max - m.min)) * 100);
                      return (
                        <div key={m.key} className={`bg-white border ${m.borderCls} rounded-xl p-3 space-y-2 shadow-2xs`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-xs font-bold ${m.titleCls}`}>{m.label}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleAdjustTplPct(m.key, Math.max(m.min, (m.pct || 0) - 1))}
                                className={`w-5 h-5 rounded-md border text-xs font-bold flex items-center justify-center cursor-pointer ${m.btnCls}`}
                              >
                                −
                              </button>
                              <div className="flex items-center bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-1.5 py-0.5">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  value={m.pct}
                                  onChange={(e) => handleAdjustTplPct(m.key, e.target.value)}
                                  onBlur={() => flushTemplateSync()}
                                  className="w-8 text-center text-xs font-black text-[#0B1929] bg-transparent outline-none tabular-nums"
                                />
                                <span className="text-[10px] font-bold text-[#6B7A8D]">%</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAdjustTplPct(m.key, Math.min(m.max, (m.pct || 0) + 1))}
                                className={`w-5 h-5 rounded-md border text-xs font-bold flex items-center justify-center cursor-pointer ${m.btnCls}`}
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <input
                            type="range"
                            min={m.min}
                            max={m.max}
                            step="1"
                            value={clampedSlider}
                            onChange={(e) => handleAdjustTplPct(m.key, Number(e.target.value))}
                            onMouseUp={() => flushTemplateSync()}
                            onTouchEnd={() => flushTemplateSync()}
                            style={{
                              background: `linear-gradient(to right, ${m.colorHex} 0%, ${m.colorHex} ${fillPct}%, ${m.trackBg} ${fillPct}%, ${m.trackBg} 100%)`,
                            }}
                            className={`w-full h-1.5 rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:border-2 ${m.thumbBorder} [&::-webkit-slider-thumb]:shadow-sm`}
                          />

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-[10px] font-semibold text-[#6B7A8D]">Gramos diarios</span>
                            <div className="flex items-center bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2 py-0.5">
                              <input
                                type="number"
                                min="0"
                                value={m.grams}
                                onChange={(e) => updateTplMacroField(m.field, e.target.value)}
                                onBlur={() => flushTemplateSync()}
                                placeholder="0"
                                className="w-12 text-right text-xs font-extrabold text-[#0B1929] bg-transparent outline-none tabular-nums"
                              />
                              <span className="text-[10px] font-bold text-[#6B7A8D] ml-1">g</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Fila 3: Cuadro Dietosintético SMAE estilo Evaluación (Compacto + Personalizar con escritura directa) */}
                  {(() => {
                    const activeSmaeGroups = SMAE_GROUPS.filter((g) => (Number(tplSmaeMap[g.id]) || 0) > 0);
                    const adequacyPct = tplCurKcal > 0 && tplSmaeTotals.kcal > 0
                      ? Math.round((tplSmaeTotals.kcal / tplCurKcal) * 100)
                      : 0;
                    return (
                      <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-2xl p-3 sm:p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className="text-xs font-bold text-emerald-950">Equivalentes SMAE</span>
                            {tplSmaeTotals.totalEquivalentes > 0 && (
                              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                                {tplSmaeTotals.totalEquivalentes} eq · {tplSmaeTotals.kcal} kcal{adequacyPct > 0 ? ` (${adequacyPct}%)` : ""}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            {tplSmaeManual && (
                              <button
                                type="button"
                                onClick={handleAutoDistributeTplSmae}
                                className="text-[10.5px] font-bold px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-100 cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Volver a sincronizar con las Kcal y Macros de arriba"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Reset</span>
                              </button>
                            )}
                            {tplSmaeTotals.kcal > 0 && Math.abs(tplSmaeTotals.kcal - tplCurKcal) > 15 && (
                              <button
                                type="button"
                                onClick={handleSyncMacrosFromSmae}
                                className="text-[10.5px] font-bold px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[var(--brand-primary)] hover:bg-blue-50 cursor-pointer shadow-2xs"
                              >
                                Usar suma SMAE como meta
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setTplSmaeExpanded((v) => !v)}
                              className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                            >
                              <span>{tplSmaeExpanded ? "Compactar" : "Personalizar eq"}</span>
                              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${tplSmaeExpanded ? "rotate-180" : ""}`} />
                            </button>
                          </div>
                        </div>

                        {tplSmaeTotals.totalEquivalentes > 0 && (
                          <div className="text-[10.5px] text-emerald-800/80 font-medium flex items-center gap-1.5 whitespace-nowrap overflow-x-auto no-scrollbar">
                            <span>
                              {tplSmaeManual ? (
                                <strong className="text-emerald-950 font-bold">Ajuste manual</strong>
                              ) : (
                                <>Sincronizado: <strong className="text-emerald-950 font-bold">Automático</strong></>
                              )}
                            </span>
                            <span className="text-emerald-400">•</span>
                            <span className="font-mono text-emerald-950 font-semibold">
                              {tplSmaeTotals.proteina}g P · {tplSmaeTotals.carbohidratos}g C · {tplSmaeTotals.grasas}g G
                            </span>
                          </div>
                        )}

                        {/* Vista Compacta: solo grupos activos con nombre corto */}
                        {!tplSmaeExpanded && (
                          activeSmaeGroups.length > 0 ? (
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
                              {activeSmaeGroups.map((g) => (
                                <div
                                  key={g.id}
                                  className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200/70 shadow-2xs"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-xs shrink-0">{g.icono}</span>
                                    <span className="text-[11px] font-bold text-[#0B1929] truncate" title={g.nombre}>
                                      {g.corto || g.nombre}
                                    </span>
                                  </div>
                                  <span className="text-xs font-mono font-extrabold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100 shrink-0">
                                    {tplSmaeMap[g.id]}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 bg-white/80 border border-emerald-200/70 rounded-xl px-3 py-2">
                              <span className="text-[11px] text-[#6B7A8D]">
                                Aún no hay porciones SMAE calculadas para esta plantilla.
                              </span>
                              <button
                                type="button"
                                onClick={handleAutoDistributeTplSmae}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Auto-distribuir SMAE
                              </button>
                            </div>
                          )
                        )}

                        {/* Vista Expandida: todos los grupos con P/C/G por eq + input numérico directo */}
                        {tplSmaeExpanded && (
                          <div className="space-y-2 pt-1 border-t border-emerald-200/60">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-80 overflow-y-auto pr-1">
                              {SMAE_GROUPS.map((g) => {
                                const val = Number(tplSmaeMap[g.id]) || 0;
                                const displayVal = tplSmaeDrafts[g.id] !== undefined ? tplSmaeDrafts[g.id] : val;
                                return (
                                  <div
                                    key={g.id}
                                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-all ${
                                      val > 0
                                        ? "bg-white border-emerald-300 shadow-2xs"
                                        : "bg-white/60 border-gray-200 opacity-65 hover:opacity-100"
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-sm shrink-0">{g.icono}</span>
                                        <span className="text-xs font-bold text-[#0B1929] truncate" title={g.nombre}>
                                          {g.corto || g.nombre}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-gray-500 font-mono mt-0.5 whitespace-nowrap">
                                        1 eq = {g.kcal} kcal · {g.proteina}P · {g.carbohidratos}C · {g.grasas}G
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => updateTplSmaeQty(g.id, -0.5)}
                                        disabled={val <= 0}
                                        className="w-6 h-6 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs flex items-center justify-center disabled:opacity-30 cursor-pointer"
                                        title="Restar 0.5 eq"
                                      >
                                        −
                                      </button>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.5"
                                        value={displayVal}
                                        onChange={(e) => setTplSmaeDirect(g.id, e.target.value)}
                                        onBlur={() => commitTplSmaeDraft(g.id)}
                                        className="w-11 h-6 text-center text-xs font-extrabold font-mono text-[#0B1929] bg-[#F8FAFC] border border-[#E2E8F0] focus:border-emerald-500 focus:bg-white rounded-md outline-none tabular-nums"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => updateTplSmaeQty(g.id, 0.5)}
                                        className="w-6 h-6 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-bold text-xs flex items-center justify-center cursor-pointer"
                                        title="Sumar 0.5 eq"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="flex items-center justify-between text-[11px] font-mono text-emerald-900 bg-white/90 px-3 py-2 rounded-xl border border-emerald-200/80 shadow-2xs">
                              <span className="font-bold">Aporte SMAE:</span>
                              <strong>
                                {tplSmaeTotals.kcal} kcal · {tplSmaeTotals.proteina}g P · {tplSmaeTotals.carbohidratos}g C · {tplSmaeTotals.grasas}g G
                              </strong>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* ── Tarjeta Inteligente de Prescripción Energética & Macros (IA) ── */}
                {(() => {
                  const hasExpediente = Boolean(
                    clinicalRec?.anamnesis_completada ||
                    clinicalRec?.anamnesis?.completado_por ||
                    hasAnamnesisData(clinicalRec?.anamnesis)
                  );
                  if (
                    !hasExpediente ||
                    !smartPrescription ||
                    !smartPrescription.hasEvaluation ||
                    !cycleMetrica ||
                    !smartPrescription.targetKcal ||
                    smartPrescription.targetKcal <= 0
                  ) {
                    return null;
                  }
                  const targetKcal = smartPrescription.targetKcal;
                  const activeP = smartPrescription.proteinG;
                  const activeC = smartPrescription.carbsG;
                  const activeF = smartPrescription.fatsG;
                  const pPct = targetKcal > 0 ? Math.round((activeP * 4 / targetKcal) * 100) : 0;
                  const cPct = targetKcal > 0 ? Math.round((activeC * 4 / targetKcal) * 100) : 0;
                  const fPct = targetKcal > 0 ? Math.round((activeF * 9 / targetKcal) * 100) : 0;
                  const refWeight = smartPrescription.weight || Number(selected?.peso) || 0;
                  const prescMode = smartPrescription.prescriptionMode || "matematico";
                  const dietaSum = activeDualSummaries?.dieta || {};
                  const dietaSintesis = dietaSum.sintesis || smartPrescription.rationale;
                  const dietaBadge =
                    dietaSum.badge ||
                    (prescMode === "ia" && smartPrescription.badgeMotivo) ||
                    "Estrategia Nutricional";
                  const dietaDirectrices = Array.isArray(dietaSum.directrices) ? dietaSum.directrices : [];
                  const dietaExclusiones = dietaSum.exclusiones || smartPrescription.aversiones || "";
                  const dietaFavoritos = dietaSum.favoritos || smartPrescription.preferencias || "";

                  return (
                    <div className="mb-3.5 md:mb-4 bg-white border-y md:border border-[#E2E8F0] rounded-none md:rounded-2xl shadow-none md:shadow-sm hover:border-[var(--brand-primary)]/40 transition-colors overflow-hidden">
                      {/* Cabecera de la tarjeta (Colapsable) */}
                      <div
                        onClick={() => setMetaPrescritaCollapsed((p) => !p)}
                        className={`p-3.5 sm:p-4 flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 cursor-pointer select-none transition-colors ${
                          metaPrescritaCollapsed ? "hover:bg-[#F8FAFC]" : "pb-3 border-b border-[#F0F4FA] bg-[#F8FAFC]/40"
                        }`}
                      >
                        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border mt-0.5 sm:mt-0 ${
                            prescMode === "ia"
                              ? "bg-indigo-50 text-indigo-600 border-indigo-200/60"
                              : prescMode === "manual"
                              ? "bg-amber-50 text-amber-600 border-amber-200/60"
                              : "bg-blue-50 text-[var(--brand-primary)] border-blue-200/60"
                          }`}>
                            {prescMode === "ia" ? (
                              <Sparkles className="w-4 h-4 text-indigo-600" />
                            ) : prescMode === "manual" ? (
                              <Edit2 className="w-4 h-4 text-amber-600" />
                            ) : (
                              <Calculator className="w-4 h-4 text-[var(--brand-primary)]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-bold text-[#0B1929]">
                                Resumen para dieta
                              </h4>

                              {smartPrescription.goalInfo?.title && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                                  <Target className="w-3 h-3 shrink-0" />
                                  <span>{smartPrescription.goalInfo.title} ({smartPrescription.goalInfo.pct > 0 ? `+${smartPrescription.goalInfo.pct}%` : `${smartPrescription.goalInfo.pct}%`})</span>
                                </span>
                              )}
                              {dietaBadge && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/60">
                                  <Sparkles className="w-3 h-3 shrink-0 text-indigo-600" />
                                  <span>{dietaBadge}</span>
                                </span>
                              )}
                              <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-[#6B7A8D]">
                                {smartPrescription.formulaShort || smartPrescription.formula}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Control de Colapso con Flecha (Alineado arriba a la derecha en móvil) */}
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-semibold text-[#6B7A8D] hidden sm:inline">
                            {metaPrescritaCollapsed ? "Ver desglose" : "Ocultar"}
                          </span>
                          <button
                            type="button"
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6B7A8D] hover:text-[#0B1929] bg-white shadow-2xs border border-[#E2E8F0] transition-transform cursor-pointer"
                            title={metaPrescritaCollapsed ? "Desplegar meta prescrita" : "Colapsar"}
                          >
                            <ChevronDown
                              className={`w-4 h-4 transition-transform duration-200 ${
                                metaPrescritaCollapsed ? "" : "rotate-180"
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      {/* Cuerpo de la Tarjeta (Desplegable) */}
                      {!metaPrescritaCollapsed && (
                        <div className="p-4 pt-1">
                          {/* Cuadrícula de Macronutrientes */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                            <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                              <span className="text-[11px] font-semibold text-[#6B7A8D] block">Energía Diaria</span>
                              <span className="text-base sm:text-lg font-extrabold text-[var(--brand-primary)]">
                                {targetKcal} <span className="text-xs font-medium text-[#6B7A8D]">kcal</span>
                              </span>
                              <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                                TMB {smartPrescription.tmb} • GET {smartPrescription.get}
                              </span>
                            </div>

                            <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                              <span className="text-[11px] font-semibold text-emerald-700 block">Proteínas</span>
                              <span className="text-base sm:text-lg font-extrabold text-[#0B1929]">
                                {activeP} <span className="text-xs font-medium text-[#6B7A8D]">g</span>
                              </span>
                              <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                                {smartPrescription.proteinPct || pPct}% • {smartPrescription.protGKg || (refWeight > 0 ? (activeP / refWeight).toFixed(1) : "-")} g/kg
                              </span>
                            </div>

                            <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                              <span className="text-[11px] font-semibold text-amber-700 block">Carbohidratos</span>
                              <span className="text-base sm:text-lg font-extrabold text-[#0B1929]">
                                {activeC} <span className="text-xs font-medium text-[#6B7A8D]">g</span>
                              </span>
                              <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                                {smartPrescription.carbsPct || cPct}% • {smartPrescription.carbGKg || (refWeight > 0 ? (activeC / refWeight).toFixed(1) : "-")} g/kg
                              </span>
                            </div>

                            <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                              <span className="text-[11px] font-semibold text-rose-700 block">Grasas</span>
                              <span className="text-base sm:text-lg font-extrabold text-[#0B1929]">
                                {activeF} <span className="text-xs font-medium text-[#6B7A8D]">g</span>
                              </span>
                              <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                                {smartPrescription.fatsPct || fPct}% • {smartPrescription.fatGKg || (refWeight > 0 ? (activeF / refWeight).toFixed(1) : "-")} g/kg
                              </span>
                            </div>
                          </div>

                          {/* Equivalentes SMAE del Ciclo (Definidos en el Paso 5 de la Evaluación) */}
                          {(() => {
                            const evalMetricaForSmae = cycleMetrica || latestMetrica || null;
                            const savedEvalSmae =
                              evalMetricaForSmae?.prescribed_macros?.smaeDistribution ||
                              smartPrescription?.smaeDistribution ||
                              null;
                            const hasSavedEvalSmae =
                              savedEvalSmae &&
                              typeof savedEvalSmae === "object" &&
                              Object.values(savedEvalSmae).some((v) => Number(v) > 0);
                            const smaeDist = hasSavedEvalSmae
                              ? savedEvalSmae
                              : autoDistributeSmaeFromMacros({
                                  calorias: targetKcal,
                                  proteina: activeP,
                                  carbohidratos: activeC,
                                  grasas: activeF,
                                });
                            const smaeTotals = calculateSmaeTotals(smaeDist);
                            const activeGrps = SMAE_GROUPS.filter((g) => (Number(smaeDist[g.id]) || 0) > 0);
                            if (activeGrps.length === 0) return null;
                            return (
                              <div className="mt-2.5 p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-200/70 space-y-1.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-[11px] font-bold text-emerald-950 uppercase tracking-wider flex items-center gap-1.5">
                                    <span>Meta de Equivalentes SMAE del Ciclo ({smaeTotals.totalEquivalentes} eq/día):</span>
                                  </span>
                                  <span className="text-[10px] font-mono font-semibold text-emerald-800">
                                    {smaeTotals.kcal} kcal · {smaeTotals.proteina}g P · {smaeTotals.carbohidratos}g C · {smaeTotals.grasas}g G
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {activeGrps.map((g) => (
                                    <span
                                      key={g.id}
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white border border-emerald-200/80 text-[11px] font-semibold text-[#0B1929]"
                                    >
                                      <span>{g.corto}:</span>
                                      <strong className="text-emerald-700 font-mono">{smaeDist[g.id]} eq</strong>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Síntesis Nutricional Breve y Exclusiva de Dieta */}
                          {dietaSintesis && (
                            <div className="mt-2.5 flex items-start gap-2.5 text-xs p-2.5 rounded-xl bg-indigo-50/50 border border-indigo-100/80 text-[#334155]">
                              <Sparkles className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                              <div className="leading-snug flex-1 min-w-0">
                                <p className="text-[#1E293B] font-medium leading-snug">{dietaSintesis}</p>
                                {dietaDirectrices.length > 0 && (
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {dietaDirectrices.map((dir, dIdx) => (
                                      <span
                                        key={dIdx}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/90 border border-indigo-200/60 text-[11px] text-indigo-950 font-medium"
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                                        <span>{dir}</span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Exclusiones y Favoritos Alimentarios (Exclusivos de Nutrición) */}
                          {Boolean(dietaFavoritos || dietaExclusiones) && (
                            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              {dietaFavoritos && (
                                <div className="p-2 rounded-xl bg-emerald-50/60 border border-emerald-200/70 text-emerald-950 flex items-start gap-2">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <span className="font-bold text-emerald-800 text-[10px] uppercase tracking-wider mr-1.5">
                                      Priorizar en menú:
                                    </span>
                                    <span className="leading-snug">{dietaFavoritos}</span>
                                  </div>
                                </div>
                              )}
                              {dietaExclusiones && (
                                <div className="p-2 rounded-xl bg-rose-50/60 border border-rose-200/70 text-rose-950 flex items-start gap-2">
                                  <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <span className="font-bold text-rose-800 text-[10px] uppercase tracking-wider mr-1.5">
                                      Excluir (Alergias / Aversiones):
                                    </span>
                                    <span className="leading-snug">{dietaExclusiones}</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

            <div className="flex items-center justify-between mb-1 md:mb-3 gap-2 px-3.5 md:px-0 flex-nowrap">
              <div className="flex items-center gap-1.5 sm:gap-2 shrink min-w-0">
                <span className="font-bold text-[#0B1929] text-sm sm:text-base whitespace-nowrap">
                  {/* En móvil: Breve y limpio sin saturar la pantalla */}
                  <span className="inline sm:hidden">
                    Días <span className="text-[#6B7A8D] font-normal">({dias.length})</span>
                  </span>
                  {/* En desktop: Título descriptivo completo */}
                  <span className="hidden sm:inline">
                    {parsedActiveCycle.enfoque ? (
                      <>
                        <span>{parsedActiveCycle.enfoque}</span>
                        <span className="text-xs sm:text-sm font-semibold text-[var(--brand-primary)] ml-1.5">
                          · Días del plan
                        </span>
                      </>
                    ) : (
                      <span>Días del plan</span>
                    )}
                    <span className="text-[#6B7A8D] font-normal ml-1.5">({dias.length})</span>
                  </span>
                </span>
                {Boolean(!isTemplateMode && parsedActiveCycle.dias && parsedActiveCycle.semanas) && (
                  <span className="text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2.5 py-0.5 rounded-md sm:rounded-lg bg-blue-50 text-[var(--brand-primary)] border border-blue-200/60 shrink-0 whitespace-nowrap">
                    {parsedActiveCycle.dias}d • {parsedActiveCycle.semanas}sem
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {dias.length > 0 && (
                  <button
                    onClick={() => generateNutriPDF(selected || { nombre: tplMeta.nombre || "Plantilla de Nutrición" }, isTemplateMode ? macros : nutri, dias, brand)}
                    className="w-8 h-8 sm:w-auto sm:px-3 sm:py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-[#0B1929] hover:bg-gray-50 text-xs sm:text-sm font-bold shadow-2xs transition-colors flex items-center justify-center sm:gap-1.5 cursor-pointer"
                    title="Descargar PDF"
                  >
                    <FileText className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span className="hidden sm:inline">Descargar PDF</span>
                  </button>
                )}
                {!isReadOnly && !isTemplateMode && (
                  <button
                    onClick={() => setTemplateModal("nutri")}
                    className="w-8 h-8 sm:w-auto sm:px-3 sm:py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-[#0B1929] hover:bg-gray-50 text-xs sm:text-sm font-bold shadow-2xs transition-colors flex items-center justify-center sm:gap-1.5 cursor-pointer"
                    title="Biblioteca de Plantillas de Nutrición"
                  >
                    <Bookmark className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span className="hidden sm:inline">Plantillas</span>
                  </button>
                )}
                {!isReadOnly && (
                  <button
                    className={`w-8 h-8 sm:w-auto sm:px-3.5 sm:py-1.5 rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all flex items-center justify-center sm:gap-1.5 cursor-pointer ${
                      isEstandar && dias.length >= 3
                        ? "bg-slate-800 hover:bg-slate-900 text-white"
                        : "bg-[var(--brand-primary)] text-white hover:opacity-90"
                    }`}
                    onClick={openNewDia}
                    title={isEstandar && dias.length >= 3 ? "Límite gratuito alcanzado (Máx 3 días) - Desbloquea con FLUX Pro" : "Agregar Día"}
                  >
                    {isEstandar && dias.length >= 3 ? (
                      <Lock className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                    ) : (
                      <Plus className="w-4 h-4 shrink-0" />
                    )}
                    <span className="hidden sm:inline">Día</span>
                  </button>
                )}
              </div>
            </div>

            {/* Monitor homólogo de Equivalentes SMAE Promedio por Día del Plan */}
            {dias.length > 0 && (() => {
              const smaeSumMap = {};
              let smaeDaysCount = 0;
              let totalKcalPlan = 0;
              dias.forEach((d) => {
                totalKcalPlan += (d.comidas || []).reduce((s, c) => s + (Number(c.calorias) || 0), 0);
                const meta = parseDiaMetadata(d.dia || "");
                const usedFromMeals = estimateDaySmaeUsage(d.comidas || []);
                const daySmae = Object.values(usedFromMeals).some((v) => Number(v) > 0)
                  ? usedFromMeals
                  : (meta.smae ? parseSmaeString(meta.smae) : {});
                const dayHasSmae = Object.values(daySmae).some((v) => Number(v) > 0);
                if (dayHasSmae) {
                  smaeDaysCount++;
                  Object.entries(daySmae).forEach(([gId, val]) => {
                    const n = Number(val) || 0;
                    if (n > 0) smaeSumMap[gId] = (smaeSumMap[gId] || 0) + n;
                  });
                }
              });
              if (smaeDaysCount === 0) return null;

              const avgSmaeMap = {};
              Object.entries(smaeSumMap).forEach(([gId, sumVal]) => {
                avgSmaeMap[gId] = Math.round((sumVal / smaeDaysCount) * 10) / 10;
              });
              const activeSmaeGroups = SMAE_GROUPS.filter((g) => (avgSmaeMap[g.id] || 0) > 0);
              if (activeSmaeGroups.length === 0) return null;

              const avgKcal = Math.round(totalKcalPlan / dias.length);

              const evalMetricaForSmae = cycleMetrica || latestMetrica || null;
              const savedEvalSmae = isTemplateMode
                ? (tplMeta.smaeDistribution || null)
                : (evalMetricaForSmae?.prescribed_macros?.smaeDistribution ||
                  smartPrescription?.smaeDistribution ||
                  null);
              const hasSavedSmae =
                savedEvalSmae &&
                typeof savedEvalSmae === "object" &&
                Object.values(savedEvalSmae).some((v) => Number(v) > 0);
              const fallbackKcalTarget = smartPrescription?.targetKcal || Number(macros?.calorias) || 0;
              const targetSmaeMap = hasSavedSmae
                ? savedEvalSmae
                : (fallbackKcalTarget > 0
                    ? autoDistributeSmaeFromMacros({
                        calorias: fallbackKcalTarget,
                        proteina: smartPrescription?.proteinG || Number(macros?.proteina) || 0,
                        carbohidratos: smartPrescription?.carbsG || Number(macros?.carbohidratos) || 0,
                        grasas: smartPrescription?.fatsG || Number(macros?.grasas) || 0,
                      })
                    : null);
              const targetSmaeTotals = targetSmaeMap ? calculateSmaeTotals(targetSmaeMap) : null;

              return (
                <div className="mb-0 md:mb-3 bg-white rounded-none md:rounded-xl border-0 md:border border-[#E2E8F0] px-4 pt-1.5 pb-3 md:py-3">
                  <div className="flex flex-col items-start md:flex-row md:items-center md:justify-between gap-1 md:gap-2 mb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1929] flex-wrap sm:flex-nowrap">
                      <BarChart2 className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                      <span className="whitespace-nowrap">Equivalentes SMAE Promedio</span>
                      {avgKcal > 0 && (
                        <span className="text-[11px] font-semibold text-[#6B7A8D] whitespace-nowrap">
                          (~{avgKcal} kcal/día)
                        </span>
                      )}
                    </div>
                    {targetSmaeTotals && targetSmaeTotals.totalEquivalentes > 0 && (
                      <span className="text-[10px] font-semibold text-[#6B7A8D] bg-[#F8FAFC] border border-[#E2E8F0] px-2 py-0.5 rounded-full">
                        Ref. Meta {targetSmaeTotals.totalEquivalentes} eq/día
                      </span>
                    )}
                  </div>
                  <div className="flex flex-nowrap md:flex-wrap gap-1.5 overflow-x-auto scroll-hide -mx-4 px-4 md:mx-0 md:px-0">
                    {activeSmaeGroups.map((g) => {
                      const avgVal = avgSmaeMap[g.id] || 0;
                      const targetVal = targetSmaeMap ? (Number(targetSmaeMap[g.id]) || 0) : 0;
                      const isAbove = targetVal > 0 && avgVal > targetVal + 0.5;
                      const isOptimal = targetVal > 0 && Math.abs(avgVal - targetVal) <= 0.5;
                      const badgeCls = isAbove
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : isOptimal
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]";
                      return (
                        <span key={g.id} className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] font-semibold shrink-0 whitespace-nowrap ${badgeCls}`}>
                          <span>{g.corto}</span>
                          <span className="font-mono font-bold">{avgVal}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEndDias}>
              <SortableContext items={dias.map(d => String(d.id))} strategy={verticalListSortingStrategy}>
                {dias.map((d, idx) => {
                  const meta = parseDiaMetadata(d.dia || "");
                  const dayCode = meta.dayCode || "S/D";
                  const titulo = meta.titulo || "";
                  const numComidas = (d.comidas || []).length;
                  const totKcal = (d.comidas || []).reduce((s, c) => s + (Number(c.calorias) || 0), 0);
                  const totProt = (d.comidas || []).reduce((s, c) => s + (Number(c.proteina) || 0), 0);
                  const totCarb = (d.comidas || []).reduce((s, c) => s + (Number(c.carbohidratos) || 0), 0);
                  const totGras = (d.comidas || []).reduce((s, c) => s + (Number(c.grasas) || 0), 0);

                  return (
                    <SortableItem key={d.id} id={d.id}>
                      {({ dragHandle, isDragging }) => (
                        <div className={`bg-white rounded-none md:rounded-xl border-y md:border border-[#E2E8F0] ${idx > 0 ? "border-t-0 md:border-t" : ""} px-4 py-3 mb-0 md:mb-2 flex justify-between items-center gap-3 shadow-none md:shadow-2xs hover:border-gray-300 transition-all`}>
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            {!isReadOnly && <div className="shrink-0 text-slate-400 hover:text-slate-600">{dragHandle}</div>}
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-center flex-wrap gap-2 leading-tight">
                                {dayCode !== "S/D" && (
                                  <span className="font-bold px-2 py-0.5 bg-[var(--brand-primary)] text-white text-[11px] rounded-md shrink-0 uppercase tracking-wide shadow-2xs">
                                    {dayCode}
                                  </span>
                                )}
                                <span className="font-bold text-[14px] text-[#0B1929] truncate">
                                  {titulo || (dayCode !== "S/D" ? "Menú diario" : "Sin título")}
                                </span>
                              </div>
                              <div className="text-xs text-[#6B7A8D] mt-1 flex items-center flex-wrap gap-1.5 font-medium">
                                <span>{numComidas} {numComidas === 1 ? "comida" : "comidas"}</span>
                                <span className="text-[#CBD5E1]">•</span>
                                <span className="text-[#0B1929] font-bold">{totKcal} kcal</span>
                                <span className="text-[#6B7A8D]">({totProt}g P · {totCarb}g C · {totGras}g G)</span>
                                {meta.smae && (() => {
                                  const smaeObj = parseSmaeString(meta.smae);
                                  const smaeTot = calculateSmaeTotals(smaeObj);
                                  if (smaeTot.totalEquivalentes <= 0) return null;
                                  return (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[10px] font-bold">
                                      <span>{smaeTot.totalEquivalentes} eq SMAE</span>
                                    </span>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                          {!isReadOnly && (
                            <div className="flex gap-1.5 shrink-0">
                              <button
                                className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 rounded-lg border border-[#E2E8F0] text-[var(--brand-primary)] hover:bg-blue-50 transition-colors cursor-pointer"
                                onClick={() => openEditDia(d)}
                                title="Editar día"
                              >
                                <Edit2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                                <span className="hidden sm:inline text-xs font-semibold">Editar</span>
                              </button>
                              <button
                                className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors cursor-pointer"
                                onClick={() => deleteDia(d)}
                                title="Borrar día"
                              >
                                <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                                <span className="hidden sm:inline text-xs font-semibold">Borrar</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </SortableItem>
                  );
                })}
              </SortableContext>
            </DndContext>
            </div>

            {(nutriView === "tracking" || visitedNutriTracking) && (
              <div className={nutriView === "tracking" ? "" : "hidden"}>
                <Suspense fallback={<ListSkeleton rows={4} />}>
                  <ProgresoCliente
                    key={`track_nutri_${selected?.id || "sel"}_${cicloSel?.id || "act"}`}
                    selected={selected}
                    setMsg={setMsg}
                    isMiPlan={isMiPlan}
                    mode="nutricion"
                    cicloActivo={cicloSel}
                    initialNutriDias={dias}
                    isReadOnly={isReadOnly}
                  />
                </Suspense>
              </div>
            )}
      </div>
    )}

    {/* ── ENTRENAMIENTO ── */}
    {subtab === "deporte" && (
      <div>
        {/* Sub-pestañas: Programar vs Tracking */}
        {!isTemplateMode && (
          isMiPlan ? (
            /* Móvil Mi Plan: barra contextual compacta (en escritorio vive en la cabecera blanca) */
            <div className="md:hidden flex items-center justify-between gap-2 px-4 py-2 bg-white border-t border-b border-[#E2E8F0] mb-2">
              <button
                type="button"
                onClick={() => setEntrenoView(v => v === "programar" ? "tracking" : "programar")}
                className={`h-[32px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  entrenoView === "tracking"
                    ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                    : "bg-[#F0F4FA] text-[#0B1929]"
                }`}
              >
                {entrenoView === "tracking" ? (
                  <>
                    <Dumbbell className="w-3.5 h-3.5" />
                    <span>Volver al editor</span>
                  </>
                ) : (
                  <>
                    <Activity className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    <span>Ver adherencia</span>
                  </>
                )}
              </button>
              {rutinas.length > 0 && serviciosActivos.entrenamiento && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "entrenamiento" } }))}
                  className="h-[32px] px-3 rounded-lg text-xs font-bold border border-[#E2E8F0] bg-white text-[#0B1929] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Entrenar</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex gap-1 mb-3.5 md:mb-4 mx-3 md:mx-0 bg-[#F0F4FA] rounded-xl p-1 w-[calc(100%-1.5rem)] sm:w-max">
              <button
                type="button"
                onClick={() => setEntrenoView("programar")}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 rounded-lg text-xs sm:text-[13px] whitespace-nowrap transition-all flex-1 sm:flex-none cursor-pointer ${
                  entrenoView === "programar"
                    ? "bg-white shadow-sm text-[var(--brand-primary)] font-bold border border-transparent"
                    : "text-[#6B7A8D] hover:text-[#0B1929] border border-transparent"
                }`}
              >
                <Dumbbell className="w-3.5 h-3.5" />
                <span>Programar</span>
              </button>
              <button
                type="button"
                onClick={() => setEntrenoView("tracking")}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 rounded-lg text-xs sm:text-[13px] whitespace-nowrap transition-all flex-1 sm:flex-none cursor-pointer ${
                  entrenoView === "tracking"
                    ? "bg-white shadow-sm text-[var(--brand-primary)] font-bold border border-transparent"
                    : "text-[#6B7A8D] hover:text-[#0B1929] border border-transparent"
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Tracking</span>
              </button>
            </div>
          )
        )}

        <div className={isTemplateMode || entrenoView === "programar" ? "" : "hidden"}>
          {/* ── Tarjeta Inteligente de Prescripción de Entrenamiento (IA & Biomecánica) ── */}
            {(() => {
              const hasExpediente = Boolean(
                clinicalRec?.anamnesis_completada ||
                clinicalRec?.anamnesis?.completado_por ||
                hasAnamnesisData(clinicalRec?.anamnesis)
              );
              if (
                !hasExpediente ||
                !cycleMetrica ||
                !smartTrainingPrescription ||
                !smartTrainingPrescription.hasEvaluation
              ) {
                return null;
              }
              const p = smartTrainingPrescription;
              const rutinaSum = activeDualSummaries?.rutina || {};
              const rutinaSintesis = rutinaSum.sintesis || p.rationaleBiomecanico;
              const rutinaBadge = rutinaSum.badge || p.badgeMotivo || "Programación Física";
              const rutinaDirectrices = Array.isArray(rutinaSum.directrices) ? rutinaSum.directrices : [];
              const rutinaPrecauciones =
                rutinaSum.precauciones ||
                (p.tieneLesiones
                  ? `${p.lesionesRaw}${p.precaucionesLesion ? ` — ${p.precaucionesLesion}` : ""}`
                  : "Sin restricciones ni lesiones articulares reportadas");
              const rutinaDisponibilidad =
                rutinaSum.disponibilidad ||
                [
                  p.deportePref,
                  p.horario ? `Horario: ${p.horario}` : "",
                  p.frecuenciaPrevia && p.frecuenciaPrevia !== "No reportada"
                    ? `Transición: ${p.frecuenciaPrevia} d ➔ ${p.diasSugeridos} d/sem`
                    : "",
                  p.fafNotas || "",
                ]
                  .filter(Boolean)
                  .join(" • ");

              return (
                <div className="mb-3.5 md:mb-4 bg-white border-y md:border border-[#E2E8F0] rounded-none md:rounded-2xl shadow-none md:shadow-sm hover:border-[var(--brand-primary)]/40 transition-colors overflow-hidden">
                  {/* Cabecera de la tarjeta (Colapsable) */}
                  <div
                    onClick={() => setMetaEntrenoCollapsed((prev) => !prev)}
                    className={`p-3.5 sm:p-4 flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 cursor-pointer select-none transition-colors ${
                      metaEntrenoCollapsed ? "hover:bg-[#F8FAFC]" : "pb-3 border-b border-[#F0F4FA] bg-[#F8FAFC]/40"
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border bg-blue-50 text-[var(--brand-primary)] border-blue-200/60 mt-0.5 sm:mt-0">
                        <Dumbbell className="w-4 h-4 text-[var(--brand-primary)]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-[#0B1929]">
                            Resumen para rutina
                          </h4>

                          {/* Badge de Objetivo Físico (sin % calórico) */}
                          {p.goalTitle && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              <Target className="w-3 h-3 shrink-0" />
                              <span>{p.goalTitle}</span>
                            </span>
                          )}

                          {/* Badge de Frecuencia */}
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/60">
                            <Flame className="w-3 h-3 shrink-0" />
                            <span>{p.frecuenciaLabel}</span>
                          </span>

                          {/* Badge de Lesión o Enfoque Biomecánico IA */}
                          {p.tieneLesiones ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200/70">
                              <ShieldAlert className="w-3 h-3 shrink-0 text-rose-600" />
                              <span>{rutinaBadge}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/60">
                              <Sparkles className="w-3 h-3 shrink-0 text-indigo-600" />
                              <span>{rutinaBadge}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Control de Colapso */}
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-semibold text-[#6B7A8D] hidden sm:inline">
                        {metaEntrenoCollapsed ? "Ver directriz" : "Ocultar"}
                      </span>
                      <button
                        type="button"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#6B7A8D] hover:text-[#0B1929] bg-white shadow-2xs border border-[#E2E8F0] transition-transform cursor-pointer"
                        title={metaEntrenoCollapsed ? "Desplegar directriz" : "Colapsar"}
                      >
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-200 ${
                            metaEntrenoCollapsed ? "" : "rotate-180"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Cuerpo de la Tarjeta (Desplegable) */}
                  {!metaEntrenoCollapsed && (
                    <div className="p-4 pt-1">
                      {/* Los 4 Bloques Principales de Programación */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                        {/* 1. Frecuencia Semanal */}
                        <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                          <span className="text-[11px] font-semibold text-[#6B7A8D] block">Frecuencia Semanal</span>
                          <span className="text-base sm:text-lg font-extrabold text-[var(--brand-primary)]">
                            {p.diasSugeridos} <span className="text-xs font-medium text-[#6B7A8D]">días / sem</span>
                          </span>
                          <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                            {p.fafInfo?.label || "Meta de microciclo"}
                          </span>
                        </div>

                        {/* 2. Split Sugerido */}
                        <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                          <span className="text-[11px] font-semibold text-indigo-700 block">División Sugerida</span>
                          <span className="text-xs sm:text-sm font-extrabold text-[#0B1929] block line-clamp-1">
                            {p.splitSugerido}
                          </span>
                          <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                            {p.splitSubtext}
                          </span>
                        </div>

                        {/* 3. Enfoque Fisiológico */}
                        <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                          <span className="text-[11px] font-semibold text-emerald-700 block">Enfoque de Etapa</span>
                          <span className="text-xs sm:text-sm font-extrabold text-[#0B1929] block line-clamp-1">
                            {p.enfoqueFisiologico}
                          </span>
                          <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                            {p.enfoqueSubtext}
                          </span>
                        </div>

                        {/* 4. Volumen & RPE */}
                        <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#F0F4FA]">
                          <span className="text-[11px] font-semibold text-amber-700 block">Volumen & RPE</span>
                          <span className="text-xs sm:text-sm font-extrabold text-[#0B1929] block line-clamp-1">
                            {p.volumenRpe}
                          </span>
                          <span className="text-[10px] text-[#6B7A8D] block truncate mt-0.5">
                            {p.volumenSubtext}
                          </span>
                        </div>
                      </div>

                      {/* Síntesis Biomecánica Breve y Exclusiva de Rutina */}
                      {rutinaSintesis && (
                        <div className="mt-2.5 flex items-start gap-2.5 text-xs p-2.5 rounded-xl bg-indigo-50/50 border border-indigo-100/80 text-[#334155]">
                          <Sparkles className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                          <div className="leading-snug flex-1 min-w-0">
                            <p className="text-[#1E293B] font-medium leading-snug">{rutinaSintesis}</p>
                            {rutinaDirectrices.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {rutinaDirectrices.map((dir, dIdx) => (
                                  <span
                                    key={dIdx}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/90 border border-indigo-200/60 text-[11px] text-indigo-950 font-medium"
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                                    <span>{dir}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Precauciones Articulares y Disponibilidad Físico-Deportiva (Exclusivas de Rutina) */}
                      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div className={`p-2 rounded-xl border flex items-start gap-2 ${
                          p.tieneLesiones
                            ? "bg-rose-50/70 border-rose-200/80 text-rose-950"
                            : "bg-emerald-50/60 border-emerald-200/70 text-emerald-950"
                        }`}>
                          {p.tieneLesiones ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <span className={`font-bold text-[10px] uppercase tracking-wider mr-1.5 ${
                              p.tieneLesiones ? "text-rose-800" : "text-emerald-800"
                            }`}>
                              {p.tieneLesiones ? "Precaución Articular:" : "Estado Articular:"}
                            </span>
                            <span className="leading-snug">{rutinaPrecauciones}</span>
                          </div>
                        </div>

                        <div className="p-2 rounded-xl bg-blue-50/60 border border-blue-200/70 text-blue-950 flex items-start gap-2">
                          <Dumbbell className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="font-bold text-blue-800 text-[10px] uppercase tracking-wider mr-1.5">
                              Modalidad y Disponibilidad:
                            </span>
                            <span className="leading-snug">{rutinaDisponibilidad}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex items-center justify-between mb-1 md:mb-3 gap-2 px-3.5 md:px-0 flex-nowrap">
              <div className="flex items-center gap-1.5 sm:gap-2 shrink min-w-0">
                <span className="font-bold text-[#0B1929] text-sm sm:text-base whitespace-nowrap">
                  {/* En móvil: Breve y limpio sin saturar la pantalla */}
                  <span className="inline sm:hidden">
                    Rutinas <span className="text-[#6B7A8D] font-normal">({rutinas.length})</span>
                  </span>
                  {/* En desktop: Título descriptivo completo */}
                  <span className="hidden sm:inline">
                    {parsedActiveCycle.enfoque ? (
                      <>
                        <span>{parsedActiveCycle.enfoque}</span>
                        <span className="text-xs sm:text-sm font-semibold text-[var(--brand-primary)] ml-1.5">
                          · Rutinas
                        </span>
                      </>
                    ) : (
                      <span>Rutinas</span>
                    )}
                    <span className="text-[#6B7A8D] font-normal ml-1.5">({rutinas.length})</span>
                  </span>
                </span>
                {Boolean(!isTemplateMode && parsedActiveCycle.dias && parsedActiveCycle.semanas) && (
                  <span className="text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2.5 py-0.5 rounded-md sm:rounded-lg bg-blue-50 text-[var(--brand-primary)] border border-blue-200/60 shrink-0 whitespace-nowrap">
                    {parsedActiveCycle.dias}d • {parsedActiveCycle.semanas}sem
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {rutinas.length > 0 && (
                  <button
                    onClick={() => generateRutinaPDF(selected || { nombre: tplMeta.nombre || "Plantilla de Entrenamiento" }, rutinas, parsedActiveCycle, brand, smartTrainingPrescription)}
                    className="w-8 h-8 sm:w-auto sm:px-3 sm:py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-[#0B1929] hover:bg-gray-50 text-xs sm:text-sm font-bold shadow-2xs transition-colors flex items-center justify-center sm:gap-1.5 cursor-pointer"
                    title="Descargar PDF de Rutinas"
                  >
                    <FileText className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span className="hidden sm:inline">Descargar PDF</span>
                  </button>
                )}
                {!isReadOnly && !isTemplateMode && (
                  <button
                    onClick={() => setTemplateModal("rutina")}
                    className="w-8 h-8 sm:w-auto sm:px-3 sm:py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-[#0B1929] hover:bg-gray-50 text-xs sm:text-sm font-bold shadow-2xs transition-colors flex items-center justify-center sm:gap-1.5 cursor-pointer"
                    title="Biblioteca de Plantillas de Rutinas"
                  >
                    <Bookmark className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span className="hidden sm:inline">Plantillas</span>
                  </button>
                )}
                {!isReadOnly && (
                  <button
                    className={`w-8 h-8 sm:w-auto sm:px-3.5 sm:py-1.5 rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all flex items-center justify-center sm:gap-1.5 cursor-pointer ${
                      isEstandar && rutinas.length >= 3
                        ? "bg-slate-800 hover:bg-slate-900 text-white"
                        : "bg-[var(--brand-primary)] text-white hover:opacity-90"
                    }`}
                    onClick={openNewRutina}
                    title={isEstandar && rutinas.length >= 3 ? "Límite gratuito alcanzado (Máx 3 rutinas) - Desbloquea con FLUX Pro" : "Agregar Rutina"}
                  >
                    {isEstandar && rutinas.length >= 3 ? (
                      <Lock className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                    ) : (
                      <Plus className="w-4 h-4 shrink-0" />
                    )}
                    <span className="hidden sm:inline">Rutina</span>
                  </button>
                )}
              </div>
            </div>

            {/* Monitor en vivo de Volumen Semanal por Grupo Muscular (solo series efectivas) */}
            {rutinas.length > 0 && (() => {
              const volSummary = computeWeeklyMuscleVolume(rutinas);
              const recRange = parseRecommendedVolumeRange(smartTrainingPrescription);
              if (volSummary.totalEffectiveSets === 0 && volSummary.totalWarmupSets === 0) return null;
              return (
                <div className="mb-0 md:mb-3 bg-white rounded-none md:rounded-xl border-0 md:border border-[#E2E8F0] px-4 pt-1.5 pb-3 md:py-3">
                  <div className="flex flex-col items-start md:flex-row md:items-center md:justify-between gap-1 md:gap-2 mb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1929] flex-wrap sm:flex-nowrap">
                      <BarChart2 className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                      <span className="whitespace-nowrap">Volumen Semanal Efectivo</span>
                      <span className="text-[11px] font-semibold text-[#6B7A8D] whitespace-nowrap">
                        ({volSummary.totalEffectiveSets} series{volSummary.totalWarmupSets > 0 ? ` + ${volSummary.totalWarmupSets} calent.` : ""})
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-[#6B7A8D] bg-[#F8FAFC] border border-[#E2E8F0] px-2 py-0.5 rounded-full">
                      Ref. {recRange.min}-{recRange.max} series/músculo
                    </span>
                  </div>
                  {volSummary.muscleList.length > 0 && (
                    <div className="flex flex-nowrap md:flex-wrap gap-1.5 overflow-x-auto scroll-hide -mx-4 px-4 md:mx-0 md:px-0">
                      {volSummary.muscleList.map((m) => {
                        const isAbove = m.sets > recRange.max;
                        const isOptimal = m.sets >= recRange.min && m.sets <= recRange.max;
                        const badgeCls = isAbove
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : isOptimal
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]";
                        return (
                          <span key={m.id} className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] font-semibold shrink-0 whitespace-nowrap ${badgeCls}`}>
                            <span>{m.label}</span>
                            <span className="font-mono font-bold">{m.sets}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEndRutinas}>
              <SortableContext items={rutinas.map(r => String(r.id))} strategy={verticalListSortingStrategy}>
                {rutinas.map((r, idx) => {
                  const parts = (r.nombre || "").split('|');
                  const tab = parts.length > 1 ? parts[0] : 'S/D';
                  const title = parts.length > 1 ? parts.slice(1).join('|') : parts[0];
                  const dayVol = computeWeeklyMuscleVolume([r]);
                  return (
                    <SortableItem key={r.id} id={r.id}>
                      {({ dragHandle, isDragging }) => (
                        <div className={`bg-white rounded-none md:rounded-xl border-y md:border border-[#E2E8F0] ${idx > 0 ? "border-t-0 md:border-t" : ""} px-4 py-3 mb-0 md:mb-2 flex justify-between items-center gap-2 ${isReadOnly ? 'opacity-75' : ''}`}>
                          <div className="flex items-center gap-2.5 flex-1 min-w-0">
                            {!isReadOnly && <div className="shrink-0">{dragHandle}</div>}
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-center flex-wrap gap-2 leading-tight">
                                {tab !== 'S/D' && (
                                  <span className="font-bold px-2 py-0.5 bg-[var(--brand-primary)] text-white text-[11px] rounded-md shrink-0 uppercase tracking-wide shadow-2xs">{tab}</span>
                                )}
                                <span className="font-bold text-[14px] text-[#0B1929] break-words line-clamp-2">{title || "Sin título"}</span>
                              </div>
                              <div className="flex items-center flex-wrap gap-1.5 mt-1 text-xs font-medium">
                                <span className="text-[#6B7A8D] shrink-0">
                                  {(r.ejercicios || []).length} ej
                                </span>
                                <span className="text-[#CBD5E1]">•</span>
                                <span className="text-[#0B1929] font-bold shrink-0">
                                  {dayVol.totalEffectiveSets} series ef.
                                </span>
                                {dayVol.totalWarmupSets > 0 && (
                                  <span className="text-[#6B7A8D] shrink-0">(+{dayVol.totalWarmupSets} cal.)</span>
                                )}
                                {dayVol.muscleList.slice(0, 3).map((m) => (
                                  <span key={m.id} className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--brand-secondary)]/80 text-[var(--brand-primary)]">
                                    {m.label} {m.sets}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                          {!isReadOnly && (
                            <div className="flex gap-1.5 shrink-0">
                              <button className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 rounded-lg border border-[#E2E8F0] text-[var(--brand-primary)] hover:bg-blue-50 transition-colors" onClick={() => openEditRutina(r)}>
                                <Edit2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline text-xs font-medium">Editar</span>
                              </button>
                              <button className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors" onClick={() => deleteRutina(r)}>
                                <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline text-xs font-medium">Borrar</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </SortableItem>
                  );
                })}
              </SortableContext>
            </DndContext>
            {rutinas.length === 0 && !isReadOnly && (
              <div className="text-center py-8 text-[#6B7A8D] text-[13px]">Sin rutinas en este ciclo. ¡Agrega la primera!</div>
            )}
        </div>

        {(entrenoView === "tracking" || visitedEntrenoTracking) && (
          <div className={entrenoView === "tracking" ? "" : "hidden"}>
            <Suspense fallback={<ListSkeleton rows={4} />}>
              <ProgresoCliente
                key={`track_rutina_${selected?.id || "sel"}_${cicloSel?.id || "act"}`}
                selected={selected}
                setMsg={setMsg}
                isMiPlan={isMiPlan}
                mode="rutinas"
                cicloActivo={cicloSel}
                initialRutinas={rutinas}
                isReadOnly={isReadOnly}
              />
            </Suspense>
          </div>
        )}
      </div>
    )}

    {subtab === "progreso" && (
      <div className="space-y-0 md:space-y-4">
        {/* Punto 6: Resumen Clínico Inteligente IA dentro de Evaluación en Mi Plan */}
        {isMiPlan && (clinicalRec?.anamnesis_completada || hasAnamnesisData(clinicalRec?.anamnesis)) && (
          <ClinicalAiSummaryCard
            cliente={selected}
            clinicalRec={clinicalRec}
            onRecordUpdated={(rec) => setClinicalRec(rec)}
          />
        )}
        <Suspense fallback={<ListSkeleton rows={4} />}>
          <ProgresoCliente
            key={`eval_${selected?.id || "sel"}`}
            selected={selected}
            setMsg={setMsg}
            isMiPlan={isMiPlan}
            mode="evaluaciones"
            cicloActivo={cicloSel}
            initialRutinas={rutinas}
            initialNutriDias={dias}
            isReadOnly={isReadOnly}
            onOpenCreatePlan={openCreatePlan}
          />
        </Suspense>
      </div>
    )}
      </>}
        </div>
      )}

      {/* ── Modal Inteligente de Plan (Crear y Editar) ── */}
      {showPlanModal && (
        <div className="fixed inset-0 z-[130] bg-[#0B1929]/45 backdrop-blur-sm flex items-center justify-center p-0 md:p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-none md:rounded-2xl w-full md:max-w-lg h-full max-h-full md:h-auto md:max-h-[90vh] shadow-xl border-0 md:border md:border-[#E2E8F0] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex justify-between items-center p-4 sm:p-5 border-b border-[#E2E8F0] bg-white modal-safe-header">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-[#0B1929] truncate">
                  {planModalMode === "edit"
                    ? `Editar Plan · ${editingCycle?.nombre?.split("|")[0] || ""}`
                    : (ciclos.length === 0 ? "Crear Primer Plan" : "Configuración del Siguiente Plan")}
                </h3>
                <p className="text-xs text-[#6B7A8D] mt-0.5">
                  {planModalMode === "edit"
                    ? "Ajusta la duración, servicios o enfoque de este ciclo."
                    : "Establece el rango de tiempo y servicios para este nuevo ciclo de trabajo."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-[#6B7A8D] hover:text-[#0B1929] hover:bg-gray-100 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 min-h-0 space-y-4">
              
              {/* Aviso de protección de datos si el paciente ya tiene registros en este ciclo */}
              {planModalMode === "edit" && hasPatientData && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/80 flex items-start gap-2.5 text-xs text-amber-900 animate-in fade-in duration-200">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed">
                    <span className="font-bold block text-amber-950">
                      Fecha de inicio bloqueada por seguridad
                    </span>
                    <p className="text-amber-800">
                      Este plan ya inició y tu paciente cuenta con registros de cumplimiento o series registradas. Puedes extender la duración del plan o ajustar servicios, pero la fecha de inicio no se modifica para preservar su historial clínico.
                    </p>
                  </div>
                </div>
              )}

              {/* ── Grid de Fechas y Duración Sincronizada ── */}
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-3.5 sm:p-4 space-y-3">
                <div className="flex items-center gap-2 mb-1">
                  <Calendar className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span className="text-xs font-bold text-[#0B1929] uppercase tracking-wider">
                    Temporalidad del Plan
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Fecha de Inicio */}
                  <div>
                    <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1">
                      Fecha de inicio
                    </label>
                    <input
                      type="date"
                      disabled={planModalMode === "edit" && hasPatientData}
                      value={planForm.fecha_inicio}
                      onChange={e => handlePlanStartChange(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl border text-xs sm:text-[13px] bg-white transition-all outline-none ${
                        planModalMode === "edit" && hasPatientData
                          ? "bg-gray-100 text-gray-500 border-gray-200 cursor-not-allowed"
                          : "border-[#E2E8F0] text-[#0B1929] focus:border-[var(--brand-primary)]"
                      }`}
                    />
                  </div>

                  {/* Fecha de Fin */}
                  <div>
                    <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1">
                      Fecha de fin
                    </label>
                    <input
                      type="date"
                      min={planForm.fecha_inicio}
                      value={planForm.fecha_fin}
                      onChange={e => handlePlanEndChange(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs sm:text-[13px] text-[#0B1929] focus:border-[var(--brand-primary)] outline-none"
                    />
                  </div>

                  {/* Semanas */}
                  <div>
                    <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1">
                      Duración (Semanas)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="52"
                      value={planForm.semanas}
                      onChange={e => handlePlanWeeksChange(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs sm:text-[13px] text-[#0B1929] focus:border-[var(--brand-primary)] outline-none font-semibold"
                    />
                  </div>

                  {/* Días */}
                  <div>
                    <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1">
                      Duración (Días totales)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      value={planForm.dias}
                      onChange={e => handlePlanDaysChange(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs sm:text-[13px] text-[#0B1929] focus:border-[var(--brand-primary)] outline-none font-semibold"
                    />
                  </div>
                </div>

                {/* Resumen de días y semanas */}
                <div className="pt-2 border-t border-gray-200/70 text-xs text-[#6B7A8D] flex items-center justify-between flex-wrap gap-1">
                  <span>
                    Total: <strong className="text-[#0B1929]">{planForm.dias} días</strong> ({planForm.semanas} {planForm.semanas === 1 ? "semana" : "semanas"})
                  </span>
                  <span className="text-[var(--brand-primary)] font-semibold text-[11px]">
                    Rango sincronizado
                  </span>
                </div>
              </div>

              {/* ── Servicios Asignados al Plan ── */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-2">
                  Servicios Activos en este Plan
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {/* Nutrición */}
                  <button
                    type="button"
                    onClick={() => {
                      if (planForm.servicios.nutricion && !planForm.servicios.entrenamiento) return;
                      setPlanForm(p => ({
                        ...p,
                        servicios: { ...p.servicios, nutricion: !p.servicios.nutricion }
                      }));
                    }}
                    className={`p-3 rounded-xl border flex items-center justify-between text-left transition-all cursor-pointer ${
                      planForm.servicios.nutricion
                        ? "border-[var(--brand-primary)] bg-blue-50/50 text-[var(--brand-primary)] font-bold shadow-2xs"
                        : "border-[#E2E8F0] bg-white text-[#6B7A8D] hover:bg-gray-50"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Utensils className="w-4 h-4 shrink-0" />
                      <span className="text-xs">Nutrición</span>
                    </div>
                    <div className={`w-4 h-4 rounded-md flex items-center justify-center border shrink-0 ${
                      planForm.servicios.nutricion
                        ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white"
                        : "border-gray-300 bg-white"
                    }`}>
                      {planForm.servicios.nutricion && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </button>

                  {/* Rutina */}
                  <button
                    type="button"
                    onClick={() => {
                      if (planForm.servicios.entrenamiento && !planForm.servicios.nutricion) return;
                      setPlanForm(p => ({
                        ...p,
                        servicios: { ...p.servicios, entrenamiento: !p.servicios.entrenamiento }
                      }));
                    }}
                    className={`p-3 rounded-xl border flex items-center justify-between text-left transition-all cursor-pointer ${
                      planForm.servicios.entrenamiento
                        ? "border-[var(--brand-primary)] bg-blue-50/50 text-[var(--brand-primary)] font-bold shadow-2xs"
                        : "border-[#E2E8F0] bg-white text-[#6B7A8D] hover:bg-gray-50"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Dumbbell className="w-4 h-4 shrink-0" />
                      <span className="text-xs">Rutina</span>
                    </div>
                    <div className={`w-4 h-4 rounded-md flex items-center justify-center border shrink-0 ${
                      planForm.servicios.entrenamiento
                        ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white"
                        : "border-gray-300 bg-white"
                    }`}>
                      {planForm.servicios.entrenamiento && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </button>
                </div>
                <p className="text-[11px] text-[#6B7A8D] mt-1.5">
                  Define si este ciclo incluirá pauta de comidas, plan de ejercicios o ambos.
                </p>
              </div>

              {/* ── Subtítulo / Enfoque del Plan (Opcional) ── */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider">
                    Enfoque o Subtítulo del Plan
                  </label>
                  <span className="text-[10px] text-[#6B7A8D] font-medium lowercase">
                    (opcional)
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={60}
                  placeholder="Ej. Fase 1: Déficit y Adaptación, Recomposición..."
                  value={planForm.enfoque}
                  onChange={e => setPlanForm(p => ({ ...p, enfoque: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs sm:text-[13px] text-[#0B1929] focus:border-[var(--brand-primary)] outline-none placeholder:text-gray-400"
                />
                <p className="text-[11px] text-[#6B7A8D] mt-1">
                  Se mostrará como título destacado de este ciclo arriba de las herramientas.
                </p>
              </div>

              {/* ── Opción de Clonar Plan Anterior (Solo en modo creación si ya existen planes) ── */}
              {planModalMode === "create" && ciclos.length > 0 && (
                <div className="space-y-2">
                  <div
                    onClick={() => setPlanForm(p => ({ ...p, clonarAnterior: !p.clonarAnterior }))}
                    className={`p-3.5 rounded-xl border flex items-start gap-3 cursor-pointer transition-all ${
                      planForm.clonarAnterior
                        ? "bg-[var(--brand-secondary)] border-[var(--brand-primary)]/40 text-[#0B1929] shadow-2xs"
                        : "bg-gray-50/60 border-[#E2E8F0] text-[#6B7A8D]"
                    }`}
                  >
                    <div className={`w-4 h-4 rounded-md mt-0.5 flex items-center justify-center border shrink-0 ${
                      planForm.clonarAnterior
                        ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white"
                        : "border-gray-300 bg-white"
                    }`}>
                      {planForm.clonarAnterior && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold block text-[#0B1929]">
                        Clonar comidas y rutinas del plan anterior
                      </span>
                      <span className="text-[11px] text-[#6B7A8D] leading-tight block mt-0.5">
                        Copia la estructura del ciclo previo como base de trabajo para que no tengas que empezar desde cero. Si lo desmarcas, arranca en blanco.
                      </span>
                    </div>
                  </div>

                  {planForm.clonarAnterior && planForm.servicios?.entrenamiento && (
                    <div
                      onClick={() => setPlanForm(p => ({ ...p, migrarMarcas: !p.migrarMarcas }))}
                      className={`ml-3 p-3 rounded-xl border flex items-start gap-2.5 cursor-pointer transition-all ${
                        planForm.migrarMarcas
                          ? "bg-[var(--brand-secondary)]/70 border-[var(--brand-primary)]/35 text-[#0B1929]"
                          : "bg-white border-[#E2E8F0] text-[#6B7A8D]"
                      }`}
                    >
                      <div className={`w-4 h-4 rounded-md mt-0.5 flex items-center justify-center border shrink-0 ${
                        planForm.migrarMarcas
                          ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white"
                          : "border-gray-300 bg-white"
                      }`}>
                        {planForm.migrarMarcas && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-bold block text-[#0B1929]">
                          Migrar mejores marcas reales alcanzadas (peso y reps por serie)
                        </span>
                        <span className="text-[11px] text-[#6B7A8D] leading-tight block mt-0.5">
                          Toma los mejores pesos y repeticiones reales logrados en el ciclo previo para continuar desde tu nivel actual en vez de volver a las cargas iniciales.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>

            {/* Footer */}
            <div className="p-4 sm:p-5 border-t border-[#E2E8F0] flex justify-end gap-2.5 bg-white modal-safe-footer">
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                className="px-4 py-2 rounded-xl border border-[#E2E8F0] text-[#6B7A8D] hover:bg-gray-50 font-medium transition-colors text-xs sm:text-[13px] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={savePlan}
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90 transition-opacity text-xs sm:text-[13px] shadow-sm disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {saving
                  ? (planModalMode === "edit" ? "Guardando..." : "Creando...")
                  : (planModalMode === "edit" ? "Guardar Cambios" : (ciclos.length === 0 ? "Crear Primer Plan" : "Iniciar Siguiente Plan"))}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Editor de Día a Pantalla Completa (Master-Detail) ── */}
      {showDiaModal && (() => {
        const totKcal = diaForm.comidas.reduce((s, c) => s + (Number(c.calorias) || 0), 0);
        const totProt = diaForm.comidas.reduce((s, c) => s + (Number(c.proteina) || 0), 0);
        const totCarbs = diaForm.comidas.reduce((s, c) => s + (Number(c.carbohidratos) || 0), 0);
        const totFat = diaForm.comidas.reduce((s, c) => s + (Number(c.grasas) || 0), 0);
        const metaKcal = Number(macros.calorias) || smartPrescription?.targetKcal || 0;
        const metaProt = Number(macros.proteina) || smartPrescription?.proteinG || 0;
        const metaCarbs = Number(macros.carbohidratos) || smartPrescription?.carbsG || 0;
        const metaFat = Number(macros.grasas) || smartPrescription?.fatsG || 0;

        const diffKcal = metaKcal > 0 ? metaKcal - totKcal : 0;
        const diffProt = metaProt > 0 ? metaProt - totProt : 0;
        const diffCarbs = metaCarbs > 0 ? metaCarbs - totCarbs : 0;
        const diffFat = metaFat > 0 ? metaFat - totFat : 0;

        const pesoActual = cycleMetrica?.peso || latestMetrica?.peso || selected?.peso || null;
        const recWater = getClinicalSuggestedWater();
        const evalMetricaForFood = cycleMetrica || latestMetrica || null;
        const patientFoodCtx = {
          aversionesText: evalMetricaForFood?.aversiones_alimentos || "",
          preferenciasText: `${evalMetricaForFood?.preferencias_alimentos || ""} ${evalMetricaForFood?.recordatorio_24h || ""}`,
          expediente: selected?.expediente_clinico || null,
          smaeGustos: evalMetricaForFood?.smae_gustos || smartPrescription?.smaeGustos || null,
        };
        const savedEvalSmaeDay = isTemplateMode
          ? (tplMeta.smaeDistribution || null)
          : (evalMetricaForFood?.prescribed_macros?.smaeDistribution ||
            smartPrescription?.smaeDistribution ||
            null);
        const hasSavedEvalSmaeDay =
          savedEvalSmaeDay &&
          typeof savedEvalSmaeDay === "object" &&
          Object.values(savedEvalSmaeDay).some((v) => Number(v) > 0);
        const daySmaeTargetMap =
          hasSavedEvalSmaeDay
            ? savedEvalSmaeDay
            : metaKcal > 0
            ? autoDistributeSmaeFromMacros({
                calorias: metaKcal,
                proteina: metaProt,
                carbohidratos: metaCarbs,
                grasas: metaFat,
              })
            : {};

        return (
          <div className="fixed inset-0 z-[100] bg-white md:bg-[#F8FAFC] flex flex-col overflow-y-auto animate-in fade-in duration-150">
            {/* Top Sticky Bar */}
            <div className="sticky top-0 z-30 bg-white border-b border-[#E2E8F0] px-4 md:px-8 py-3 flex items-center justify-between gap-3 shadow-2xs modal-safe-sticky-top">
              <div className="flex items-center gap-2.5 min-w-0">
                <button 
                  type="button"
                  onClick={() => setShowDiaModal(false)}
                  className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#6B7A8D] hover:text-[#0B1929] transition-colors py-1.5 px-2.5 sm:px-3 rounded-xl hover:bg-gray-100 shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Volver</span>
                </button>
                <span className="text-[#CBD5E1] hidden sm:inline">|</span>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-[#0B1929] truncate">
                    {editDia ? `Editar Día: ${diaForm.diasSeleccionados?.join(', ') || diaForm.dia?.split('|')?.[0] || 'Día'}` : "Nuevo Día de Nutrición"}
                  </h2>
                  <div className="text-[11px] text-[#6B7A8D] hidden sm:block truncate">
                    {isTemplateMode
                      ? `Taller de Plantilla · ${tplMeta.nombre || "Sin nombre"}`
                      : `${selected?.nombre} • ${cicloSel?.nombre?.split('|')?.[0] || 'Plan'}`}
                  </div>
                </div>
              </div>

              {/* Live Macros Comparison / Badge in Sticky Bar */}
              <div className="hidden lg:flex items-center gap-3 bg-[#F0F4FA] border border-[#E2E8F0] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#0B1929]">
                <span className="text-[#6B7A8D] font-normal">Total acumulado:</span>
                <span className="font-extrabold text-[var(--brand-primary)]">
                  {totKcal} {metaKcal > 0 ? `/ ${metaKcal}` : ''} Kcal
                </span>
                <span>•</span>
                <span>{totProt}g P</span>
                <span>{totCarbs}g C</span>
                <span>{totFat}g G</span>
                {metaKcal > 0 && (
                  <span className={`ml-1 text-[11px] font-bold px-2 py-0.5 rounded-lg ${
                    diffKcal === 0 ? 'bg-emerald-100 text-emerald-800' : diffKcal > 0 ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                  }`}>
                    {diffKcal === 0 ? 'Meta exacta' : diffKcal > 0 ? `Faltan ${diffKcal} kcal` : `Excedido +${Math.abs(diffKcal)} kcal`}
                  </span>
                )}
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2 shrink-0">
                <button 
                  type="button"
                  onClick={() => setShowDiaModal(false)}
                  className="hidden sm:inline-flex px-3.5 py-2 rounded-xl border border-[#E2E8F0] text-xs sm:text-sm font-semibold text-[#6B7A8D] hover:bg-gray-50 transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  type="button"
                  onClick={saveDia} 
                  disabled={saving}
                  className="w-9 h-9 sm:w-auto px-0 sm:px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity shadow-sm disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  title={saving ? "Guardando…" : "Guardar día"}
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Save className="w-4 h-4 shrink-0" />
                  )}
                  <span className="hidden sm:inline">{saving ? "Redactando con IA y guardando…" : "Guardar día"}</span>
                </button>
              </div>
            </div>

            {/* Mobile Sticky Macro Summary Strip */}
            <div className="lg:hidden sticky top-[53px] z-20 bg-[#F0F4FA]/95 backdrop-blur-md border-b border-[#E2E8F0] px-4 py-2 flex items-center justify-between gap-2 text-xs shadow-2xs">
              <span className="font-semibold text-[#6B7A8D]">Acumulado:</span>
              <div className="flex items-center gap-2.5 font-bold text-[#0B1929]">
                <span className="text-[var(--brand-primary)]">{totKcal}{metaKcal > 0 ? `/${metaKcal}` : ''} Kcal</span>
                <span>•</span>
                <span>{totProt}g P</span>
                <span>{totCarbs}g C</span>
                <span>{totFat}g G</span>
              </div>
            </div>

            {/* Main Content Area: 2-Column Split on Desktop */}
            <div className="max-w-7xl w-full mx-auto px-0 py-0 md:py-2 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-6 items-start">
              
              {/* Left Column (Sticky on Desktop): Programación + Balance + Hidratación & Suplementos */}
              <div className="lg:col-span-4 lg:sticky lg:top-20 flex flex-col gap-0 lg:gap-5">
                
                {/* Card 1: Configuración del Día */}
                <div className="bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] p-4 sm:p-5 shadow-none md:shadow-sm">
                  <h3 className="text-sm font-bold text-[#0B1929] uppercase tracking-wider mb-4 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[var(--brand-primary)]" />
                    Programación del Día
                  </h3>

                  {!editDia && !isTemplateMode && historialDias.length > 0 && !isEstandar && (
                    <div className="mb-5 pb-5 border-b border-[#F0F4FA]">
                      <div className="text-xs font-semibold text-[#6B7A8D] mb-1.5 uppercase tracking-wider">Importar desde Historial</div>
                      <CustomSelect
                        value=""
                        onChange={onSelectHistorialDia}
                        placeholder="-- Seleccionar día preexistente --"
                        options={historialDiasOptions}
                      />
                    </div>
                  )}

                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-2">Día(s) de la semana asignado(s)</label>
                      <div className="flex flex-wrap gap-1.5">
                        {["LUN","MAR","MIE","JUE","VIE","SAB","DOM"].map(d => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              setDiaForm(p => {
                                if (editDia) return { ...p, diasSeleccionados: [d] };
                                const current = p.diasSeleccionados || [];
                                const isSelected = current.includes(d);
                                if (isSelected) {
                                  return { ...p, diasSeleccionados: current.filter(x => x !== d) };
                                }
                                if (isEstandar) {
                                  const remaining = Math.max(0, 3 - dias.length);
                                  if (current.length >= remaining) {
                                    openPaywall("dias");
                                    return p;
                                  }
                                }
                                return { ...p, diasSeleccionados: [...current, d] };
                              });
                            }}
                            className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                              diaForm.diasSeleccionados?.includes(d) 
                                ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm' 
                                : 'bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-gray-50'
                            }`}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Título o Nota del Día (Opcional)</label>
                      <input 
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)] transition-colors" 
                        value={diaForm.tituloPersonalizado || ""} 
                        onChange={e => setDiaForm(p => ({ ...p, tituloPersonalizado: e.target.value }))} 
                        placeholder="Ej. Día Alto en Carbos, Entreno..." 
                      />
                    </div>
                  </div>
                </div>

                {/* Card 2: Desktop Live Macro Balance Card */}
                <div className="hidden lg:block bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
                      <Calculator className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                      Balance de Macros del Día
                    </h4>
                    <span className="text-[11px] font-semibold text-[#6B7A8D]">{diaForm.comidas.length} tomas</span>
                  </div>
                  <div className="space-y-3">
                    {[
                      { label: "Calorías", val: totKcal, meta: metaKcal, unit: "kcal", color: "bg-[var(--brand-primary)]" },
                      { label: "Proteína", val: totProt, meta: metaProt, unit: "g", color: "bg-blue-500" },
                      { label: "Carbohidratos", val: totCarbs, meta: metaCarbs, unit: "g", color: "bg-emerald-500" },
                      { label: "Grasas", val: totFat, meta: metaFat, unit: "g", color: "bg-amber-500" },
                    ].map((m) => {
                      const pct = m.meta > 0 ? Math.min(100, Math.round((m.val / m.meta) * 100)) : 0;
                      const over = m.meta > 0 && m.val > m.meta * 1.05;
                      return (
                        <div key={m.label}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="font-semibold text-[#6B7A8D]">{m.label}</span>
                            <span className={`font-bold ${over ? 'text-amber-600' : 'text-[#0B1929]'}`}>
                              {m.val}{m.meta > 0 ? ` / ${m.meta}` : ''} {m.unit}
                            </span>
                          </div>
                          {m.meta > 0 && (
                            <div className="w-full h-1.5 bg-[#F0F4FA] rounded-full overflow-hidden">
                              <div className={`h-full rounded-full transition-all ${over ? 'bg-amber-500' : m.color}`} style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Macro Gap Tracking Box (Aviso solo si excede la meta diaria) */}
                  {metaKcal > 0 && diffKcal < 0 && (
                    <div className="mt-4 pt-3.5 border-t border-[#F0F4FA]">
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span className="font-bold">Excedido por +{Math.abs(diffKcal)} kcal sobre la meta diaria</span>
                      </div>
                    </div>
                  )}

                  {/* Avance de Equivalentes SMAE del Día */}
                  {(() => {
                    const targetSmaeMap = daySmaeTargetMap;
                    const usedSmaeMap = estimateDaySmaeUsage(diaForm.comidas);
                    const activeGroups = SMAE_GROUPS.filter(
                      (g) => (Number(targetSmaeMap[g.id]) || 0) > 0 || (Number(usedSmaeMap[g.id]) || 0) > 0
                    );
                    if (activeGroups.length === 0) return null;

                    return (
                      <div className="mt-4 pt-3.5 border-t border-[#F0F4FA] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-extrabold text-[#6B7A8D] uppercase tracking-wider">
                            Equivalentes SMAE
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {activeGroups.map((g) => {
                            const used = Number(usedSmaeMap[g.id]) || 0;
                            const target = Number(targetSmaeMap[g.id]) || 0;
                            const isComplete = target > 0 && Math.abs(used - target) <= 0.5;
                            const isOver = target > 0 && used > target + 0.5;
                            return (
                              <div
                                key={g.id}
                                className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-all ${
                                  isComplete
                                    ? "bg-emerald-50/80 border-emerald-300 text-emerald-900"
                                    : isOver
                                    ? "bg-amber-50/80 border-amber-300 text-amber-900"
                                    : "bg-[#F8FAFC] border-[#E2E8F0] text-[#0B1929]"
                                }`}
                                title={g.nombre}
                              >
                                <span className="flex items-center gap-1.5 truncate">
                                  <span className="truncate">{g.corto}</span>
                                </span>
                                <div className="flex items-center gap-1 shrink-0 font-mono font-bold">
                                  <span>
                                    {used}
                                    {target > 0 ? `/${target}` : ""}
                                  </span>
                                  {isComplete && <Check className="w-3 h-3 text-emerald-600 stroke-[3]" />}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Card 3: Hidratación y Suplementación */}
                <div className="bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] p-4 sm:p-5 shadow-none md:shadow-sm space-y-4">
                  <h4 className="text-xs font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
                    <Droplets className="w-3.5 h-3.5 text-blue-500" />
                    Hidratación y Suplementación
                  </h4>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider">Meta de Agua (Litros/día)</label>
                      {pesoActual && (
                        <button
                          type="button"
                          onClick={() => setDiaForm(p => ({ ...p, aguaLitros: recWater }))}
                          className="text-[10px] font-bold text-blue-600 hover:text-blue-800 transition-colors"
                        >
                          Sugerir ({recWater} L)
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input 
                        type="number" 
                        step="0.1"
                        className="w-full px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-blue-500 transition-colors"
                        value={diaForm.aguaLitros || ""}
                        onChange={e => setDiaForm(p => ({ ...p, aguaLitros: e.target.value }))}
                        placeholder="Ej. 2.5"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#94A3B8]">L / día</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">
                      Suplementación Diaria Prescrita
                    </label>
                    <textarea 
                      className="w-full px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-xs text-[#0B1929] focus:outline-none focus:border-purple-500 transition-colors min-h-[64px]"
                      value={diaForm.suplementos || ""}
                      onChange={e => setDiaForm(p => ({ ...p, suplementos: e.target.value }))}
                      placeholder="Ej. Creatina 5g con el desayuno, Multivitamínico 1 cápsula con almuerzo..."
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {["+ Creatina 5g", "+ Proteína Whey", "+ Multivitamínico", "+ Omega 3", "+ Magnesio"].map(tag => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            const cur = diaForm.suplementos ? diaForm.suplementos.trim() + ", " : "";
                            setDiaForm(p => ({ ...p, suplementos: cur + tag.replace('+ ', '') }));
                          }}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 transition-colors"
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

              </div>

              {/* Right Column: Lista de Comidas (Siempre Desplegadas y Visibles) */}
              <div className="lg:col-span-8 bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] p-4 sm:p-6 shadow-none md:shadow-sm">
                <div className="mb-5 flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-2">
                      <Utensils className="w-4 h-4 text-[var(--brand-primary)]" />
                      Comidas y Distribución ({diaForm.comidas.length})
                    </h3>
                    <p className="text-xs text-[#6B7A8D] mt-0.5">Arrastra desde el icono izquierdo para reordenar las tomas</p>
                  </div>

                  {/* Botón Auditar con IA */}
                  <button
                    type="button"
                    onClick={handleAuditDayWithAi}
                    disabled={isAuditingDay || diaForm.comidas.length === 0}
                    className={`text-xs font-bold flex items-center gap-2 px-3.5 py-1.5 rounded-xl transition-all shadow-xs cursor-pointer ${
                      isEstandar
                        ? "bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200 hover:text-slate-900"
                        : "bg-purple-50 text-purple-700 border border-purple-200/80 hover:bg-purple-100 hover:text-purple-800 disabled:opacity-50"
                    }`}
                    title={isEstandar ? "Función exclusiva de FLUX Pro" : "Auditar menú completo del día con IA Clínica"}
                  >
                    {isAuditingDay ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600" />
                        <span>Auditando día completo...</span>
                      </>
                    ) : (
                      <>
                        {isEstandar ? (
                          <Lock className="w-3.5 h-3.5 text-slate-500" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                        )}
                        <span>Auditar con IA</span>
                        {isEstandar && (
                          <span className="text-[9px] bg-slate-200 text-slate-700 border border-slate-300 px-1.5 py-0.5 rounded-full font-black ml-0.5">
                            PRO
                          </span>
                        )}
                      </>
                    )}
                  </button>
                </div>

                {/* Banner / Dictamen de Auditoría del Día */}
                {dayAuditResult && (
                  <div className={`mb-5 p-3.5 sm:p-4 rounded-2xl border transition-all animate-in fade-in ${
                    dayAuditResult.estado === "critico"
                      ? "bg-rose-50/80 border-rose-200/90 text-rose-950"
                      : dayAuditResult.estado === "advertencia"
                      ? "bg-amber-50/80 border-amber-200/90 text-amber-950"
                      : "bg-indigo-50/70 border-indigo-200/80 text-indigo-950"
                  }`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {dayAuditResult.estado === "aprobado" ? (
                          <div className="p-1.5 rounded-xl bg-indigo-100/80 text-indigo-700 shrink-0 mt-0.5">
                            <Sparkles className="w-4 h-4" />
                          </div>
                        ) : (
                          <div className="p-1.5 rounded-xl bg-amber-100/80 text-amber-700 shrink-0 mt-0.5">
                            <AlertCircle className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black uppercase tracking-wider text-indigo-950">
                              Dictamen de Auditoría del Día (IA FLUX)
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${
                              dayAuditResult.estado === "aprobado"
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200/60"
                                : "bg-amber-100 text-amber-800 border border-amber-200/60"
                            }`}>
                              {dayAuditResult.estado === "aprobado" ? "Alineado" : "Con Advertencias"}
                            </span>
                            {dayAuditResult.caloriasTotales != null && (
                              <span className="text-xs font-semibold text-[#475569]">
                                Total: <strong className="text-[#0B1929]">{dayAuditResult.caloriasTotales} kcal</strong>
                                {macros.calorias ? ` / ${macros.calorias} kcal meta` : ""}
                                {dayAuditResult.desvioKcalPct !== undefined && (
                                  <span className={`ml-1 text-[11px] font-bold ${
                                    Math.abs(dayAuditResult.desvioKcalPct) <= 5 ? "text-emerald-700" : "text-amber-700"
                                  }`}>
                                    ({dayAuditResult.desvioKcalPct > 0 ? `+${dayAuditResult.desvioKcalPct}%` : `${dayAuditResult.desvioKcalPct}%`})
                                  </span>
                                )}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#334155] leading-relaxed">
                            {dayAuditResult.dictamenGeneral}
                          </p>
                          {Array.isArray(dayAuditResult.recomendaciones) && dayAuditResult.recomendaciones.length > 0 && (
                            <ul className="text-[11px] text-[#475569] list-disc list-inside mt-1 space-y-0.5">
                              {dayAuditResult.recomendaciones.map((rec, rIdx) => (
                                <li key={rIdx}>{rec}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDayAuditResult(null)}
                        className="text-[#94A3B8] hover:text-[#0B1929] p-1 rounded-lg hover:bg-white/60 transition-colors shrink-0"
                        title="Cerrar dictamen"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {diaForm.comidas.length === 0 ? (
                  <div className="text-center py-12 border-2 border-dashed border-[#E2E8F0] rounded-2xl bg-gray-50/50">
                    <Utensils className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
                    <p className="text-sm font-semibold text-[#0B1929]">No hay comidas en este día</p>
                    <p className="text-xs text-[#6B7A8D] mb-4">Agrega la primera comida para comenzar a diseñar el menú</p>
                    <button 
                      type="button"
                      onClick={addComida}
                      className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
                    >
                      + Agregar Comida
                    </button>
                  </div>
                ) : (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEndComidas}>
                    <SortableContext items={diaForm.comidas.map(c => String(c._dndId))} strategy={verticalListSortingStrategy}>
                      <div className="space-y-5">
                        {diaForm.comidas.map((c, i) => {
                          const mealKcal = Number(c.calorias) || 0;
                          const mealPct = metaKcal > 0 ? Math.round((mealKcal / metaKcal) * 100) : 0;
                          const otherMealsKcal = diaForm.comidas.reduce((sum, item, idx) => idx !== i ? sum + (Number(item.calorias) || 0) : sum, 0);
                          const remainingKcalAfterThis = metaKcal - otherMealsKcal - mealKcal;
                          const remainingPctAfterThis = metaKcal > 0 ? Math.round((remainingKcalAfterThis / metaKcal) * 100) : 0;
                          const opcionesList = c.opciones && c.opciones.length > 0 ? c.opciones : [c.opcion1 || ""];
                          const mealSmaeDetected = estimateMealSmaeMap(c);
                          const mealSmaeEntries = SMAE_GROUPS.filter((g) => (Number(mealSmaeDetected[g.id]) || 0) > 0);

                          return (
                            <SortableItem key={c._dndId} id={c._dndId}>
                              {({ dragHandle, isDragging }) => (
                                <div className={`bg-[#F8FAFC] rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 transition-all ${isDragging ? 'shadow-lg ring-2 ring-[var(--brand-primary)]/20 bg-white' : ''}`}>
                                  
                                  {/* Meal Card Top Header */}
                                  <div className="flex justify-between items-center mb-3.5 pb-2.5 border-b border-[#E2E8F0]/70">
                                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                      {dragHandle}
                                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-white border border-[#E2E8F0] text-[#0B1929]">
                                        Comida {i + 1}
                                      </span>

                                      {mealKcal > 0 && (
                                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200/80 flex items-center gap-1 animate-in fade-in" title={`${mealPct}% de la meta calórica diaria`}>
                                          <Flame className="w-3.5 h-3.5 text-amber-500" />
                                          <span>{mealKcal} kcal</span>
                                          {metaKcal > 0 && <span className="text-[10px] text-amber-600 font-semibold">({mealPct}%)</span>}
                                        </span>
                                      )}



                                      {c.macrosCalculadosPorIa && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/70 flex items-center gap-1 animate-in fade-in">
                                          <Sparkles className="w-3 h-3 text-purple-600" />
                                          <span>Macros calculados con IA</span>
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button 
                                        type="button"
                                        onClick={() => duplicateComida(i)}
                                        className="text-[#6B7A8D] hover:text-[#0B1929] transition-colors p-1.5 rounded-lg hover:bg-gray-100 flex items-center gap-1 text-xs font-semibold"
                                        title="Duplicar esta comida"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                        <span className="hidden sm:inline">Duplicar</span>
                                      </button>
                                      <button 
                                        type="button"
                                        onClick={() => remComida(i)} 
                                        className="text-red-400 hover:text-red-600 transition-colors p-1.5 rounded-lg hover:bg-red-50"
                                        title="Eliminar comida"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>

                                  {/* Row 1: Hora sugerida y Nombre de la toma */}
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
                                    {/* 1. Hora sugerida */}
                                    <div>
                                      <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5 flex items-center gap-1">
                                        <Clock className="w-3.5 h-3.5 text-blue-500" />
                                        Hora sugerida (AM/PM)
                                      </label>
                                      <CustomSelect
                                        value={c.hora || ""}
                                        onChange={val => updComida(i, "hora", val)}
                                        placeholder="-- Seleccionar hora --"
                                        options={[
                                          { value: "", label: "-- Seleccionar hora --" },
                                          ...(c.hora && !HORAS_ESTANDAR_AM_PM.includes(c.hora)
                                            ? [{ value: c.hora, label: `${c.hora} (Actual)` }]
                                            : []),
                                          ...HORAS_ESTANDAR_AM_PM.map(hora => ({ value: hora, label: hora }))
                                        ]}
                                        icon={<Clock className="w-4 h-4 text-[#94A3B8]" />}
                                      />
                                    </div>

                                    {/* 2. Nombre de la toma */}
                                    <div className="sm:col-span-2">
                                      <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">
                                        Nombre de la toma (opcional)
                                      </label>
                                      <input 
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)] hover:border-[#CBD5E1] transition-colors" 
                                        value={c.nombre || ""} 
                                        onChange={e => updComida(i, "nombre", e.target.value)} 
                                        placeholder="Ej. Desayuno, Pre-entreno, Comida, Cena..." 
                                      />
                                    </div>
                                  </div>

                                  {/* Row 2: Opción Principal (A) con Switch Manual, Platillo e Ingredientes */}
                                  <div className="mb-3.5 p-0 border-0 bg-transparent md:p-3.5 md:rounded-xl md:bg-white md:border md:border-[#E2E8F0]">
                                    <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-md bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/25">
                                          Opción Principal (A)
                                        </span>
                                        {c.opcionesPlatilloBase?.[0]?.nombre && (
                                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-[#F8FAFC] text-[#0B1929] border border-[#E2E8F0] flex items-center gap-1">
                                            <span>Receta base: {c.opcionesPlatilloBase[0].nombre}</span>
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    {c.modoEdicion === "platillo" ? (
                                      /* Modo Platillo: Catálogo de Platillos FLUX */
                                      <div className="mb-3 p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-2.5 animate-in fade-in transition-all">
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-xs font-bold text-[#0B1929] flex items-center gap-1.5">
                                            <Utensils className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                                            <span>Catálogo de Platillos FLUX</span>
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => setMealOptionMode(i, 0, "manual")}
                                            className="text-[#6B7A8D] hover:text-[#0B1929] px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer flex items-center gap-1 text-xs font-semibold transition-colors"
                                            title="Volver al platillo"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                            <span>Cerrar catálogo</span>
                                          </button>
                                        </div>

                                        {/* Barra de búsqueda */}
                                        <div className="relative">
                                          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                          <input
                                            type="text"
                                            value={dishCatalogSearchMap[i] || ""}
                                            onChange={e => setDishCatalogSearchMap(prev => ({ ...prev, [i]: e.target.value }))}
                                            placeholder="Buscar platillo (ej. Huevo, Pollo con arroz, Avena, Salmón, Chilaquiles)..."
                                            className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                                          />
                                          {dishCatalogSearchMap[i] && (
                                            <button
                                              type="button"
                                              onClick={() => setDishCatalogSearchMap(prev => ({ ...prev, [i]: "" }))}
                                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                                            >
                                              <X className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>

                                        {/* Filtros de Categorías */}
                                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                                          {CATEGORIAS_PLATILLOS.map(cat => {
                                            const activeCat = dishCatalogCatMap[i] || "todos";
                                            const isSelected = activeCat === cat.id;
                                            return (
                                              <button
                                                key={cat.id}
                                                type="button"
                                                onClick={() => setDishCatalogCatMap(prev => ({ ...prev, [i]: cat.id }))}
                                                className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg shrink-0 transition-all flex items-center gap-1 border cursor-pointer ${
                                                  isSelected
                                                    ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-2xs"
                                                    : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-gray-50 hover:text-[#0B1929]"
                                                }`}
                                              >
                                                
                                                <span>{cat.nombre}</span>
                                              </button>
                                            );
                                          })}
                                        </div>

                                        {/* Grid de Platillos directo (sin caja gris intermedia) a 2 columnas amplias */}
                                        <div className="max-h-72 overflow-y-auto pr-0.5">
                                          {(() => {
                                            const rawPlatillos = buscarPlatillosCatalogo(
                                              dishCatalogSearchMap[i] || "",
                                              dishCatalogCatMap[i] || "todos"
                                            );
                                            if (rawPlatillos.length === 0) {
                                              return (
                                                <div className="text-center py-6 text-xs text-[#6B7A8D]">
                                                  No se encontraron platillos para esa búsqueda.
                                                </div>
                                              );
                                            }
                                            const platillosEvaluados = rawPlatillos
                                              .map((item) => ({
                                                item,
                                                evalRes: evaluateIngredientForPatient(
                                                  item,
                                                  patientFoodCtx
                                                ),
                                              }))
                                              .sort((a, b) => {
                                                const rank = { favorito: 0, neutral: 1, evitar: 2 };
                                                return (rank[a.evalRes.status] ?? 1) - (rank[b.evalRes.status] ?? 1);
                                              });

                                            return (
                                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                {platillosEvaluados.map(({ item, evalRes }) => (
                                                  <div
                                                    key={item.id}
                                                    onClick={() => handleSelectDishFromCatalog(i, item, 0)}
                                                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border bg-white cursor-pointer select-none transition-all group ${
                                                      evalRes.status === "evitar"
                                                        ? "border-rose-200 bg-rose-50/40 opacity-75 hover:opacity-100"
                                                        : evalRes.status === "favorito"
                                                        ? "border-emerald-300 bg-emerald-50/30 hover:border-emerald-400"
                                                        : "border-[#E2E8F0] hover:border-[var(--brand-primary)]"
                                                    }`}
                                                  >
                                                    <img
                                                      src={item.foto_url}
                                                      alt={item.nombre}
                                                      className="w-12 h-12 object-cover rounded-lg shrink-0 border border-gray-100 group-hover:scale-105 transition-transform"
                                                      loading="lazy"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                      <p className="text-xs font-bold text-[#0B1929] leading-snug line-clamp-2">
                                                        {item.nombre}
                                                      </p>
                                                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                        {item.calorias && (
                                                          <span className="text-[10px] font-extrabold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-1.5 py-0.5 rounded">
                                                            {item.calorias} kcal
                                                          </span>
                                                        )}
                                                        {evalRes.status === "favorito" && (
                                                          <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                                            ⭐ Favorito
                                                          </span>
                                                        )}
                                                        {evalRes.status === "evitar" && (
                                                          <span className="text-[9px] font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded" title={evalRes.reason}>
                                                            Evitar
                                                          </span>
                                                        )}
                                                      </div>
                                                    </div>
                                                  </div>
                                                ))}
                                              </div>
                                            );
                                          })()}
                                        </div>
                                      </div>
                                      ) : c.modoEdicion === "ingredientes" ? (
                                        /* Constructor por Ingredientes + Equivalentes SMAE Integrado */
                                        <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-2.5 animate-in fade-in">
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-bold text-[#0B1929] flex items-center gap-1.5">
                                              <span>Catálogo Oficial de Alimentos Equivalentes SMAE</span>
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => setMealOptionMode(i, 0, "manual")}
                                              className="text-[#6B7A8D] hover:text-[#0B1929] px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer flex items-center gap-1 text-xs font-semibold transition-colors"
                                              title="Volver al platillo"
                                            >
                                              <X className="w-3.5 h-3.5" />
                                              <span>Cerrar catálogo</span>
                                            </button>
                                          </div>
                                          {/* Barra de búsqueda */}
                                        <div className="relative">
                                          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                          <input
                                            type="text"
                                            value={ingredientSearchMap[i] || ""}
                                            onChange={e => setIngredientSearchMap(prev => ({ ...prev, [i]: e.target.value }))}
                                            placeholder="Buscar ingrediente o equivalente SMAE (ej. Tortilla, Pechuga, Aguacate, Huevo)..."
                                            className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                                          />
                                          {ingredientSearchMap[i] && (
                                            <button
                                              type="button"
                                              onClick={() => setIngredientSearchMap(prev => ({ ...prev, [i]: "" }))}
                                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                                            >
                                              <X className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>

                                        {/* Filtros de Categorías */}
                                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                                          {CATEGORIAS_INGREDIENTES.map(cat => {
                                            const activeCat = ingredientCatMap[i] || "todos";
                                            const isSelected = activeCat === cat.id;
                                            return (
                                              <button
                                                key={cat.id}
                                                type="button"
                                                onClick={() => setIngredientCatMap(prev => ({ ...prev, [i]: cat.id }))}
                                                className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg shrink-0 transition-all flex items-center gap-1 border cursor-pointer ${
                                                  isSelected
                                                    ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-2xs"
                                                    : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-gray-50 hover:text-[#0B1929]"
                                                }`}
                                              >
                                                
                                                <span>{cat.nombre}</span>
                                              </button>
                                            );
                                          })}
                                        </div>

                                        {/* Bandeja compacta de etiquetas seleccionadas (sin steppers duplicados) */}
                                        {c.ingredientesSeleccionados?.length > 0 && (
                                          <div className="p-2.5 rounded-xl bg-white border border-[#E2E8F0] space-y-1.5">
                                            <div className="flex items-center justify-between gap-2">
                                              <span className="text-[11px] font-bold text-[#0B1929] flex items-center gap-1">
                                                <Check className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                                                <span>{c.ingredientesSeleccionados.length} alimentos seleccionados:</span>
                                              </span>
                                              <button
                                                type="button"
                                                onClick={() => clearIngredientes(i, 0)}
                                                className="text-[10px] text-[#6B7A8D] hover:text-rose-600 font-semibold underline cursor-pointer"
                                              >
                                                Limpiar selección
                                              </button>
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                              {c.ingredientesSeleccionados.map((ing, ingIdx) => {
                                                const ingName = typeof ing === "string" ? ing : (ing?.nombre || ing?.label || "");
                                                if (!ingName) return null;
                                                return (
                                                  <span
                                                    key={`${ingName}_${ingIdx}`}
                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/25 text-xs font-semibold text-[#0B1929]"
                                                  >
                                                    <span>{ingName}</span>
                                                    <button
                                                      type="button"
                                                      onClick={() => toggleIngrediente(i, ingName)}
                                                      className="text-[#6B7A8D] hover:text-rose-600 transition-colors cursor-pointer"
                                                      title="Quitar alimento"
                                                    >
                                                      <X className="w-3.5 h-3.5" />
                                                    </button>
                                                  </span>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        )}

                                        {/* Grid de Ingredientes directo (sin recuadro gris intermedio) a 2 columnas con nombres completos */}
                                        <div className="max-h-72 overflow-y-auto pr-0.5">
                                          {(() => {
                                            const rawItems = buscarIngredientes(
                                              ingredientSearchMap[i] || "",
                                              ingredientCatMap[i] || "todos"
                                            );
                                            if (rawItems.length === 0) {
                                              return (
                                                <div className="text-center py-6 text-xs text-[#6B7A8D]">
                                                  No se encontraron ingredientes con ese término.
                                                </div>
                                              );
                                            }
                                            const evaluatedItems = rawItems
                                              .map((item) => ({
                                                item,
                                                evalRes: evaluateIngredientForPatient(item, patientFoodCtx),
                                              }))
                                              .sort((a, b) => {
                                                const rank = { favorito: 0, neutral: 1, evitar: 2 };
                                                return (rank[a.evalRes.status] ?? 1) - (rank[b.evalRes.status] ?? 1);
                                              });

                                            return (
                                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                {evaluatedItems.map(({ item, evalRes }) => {
                                                  const isChecked = (c.ingredientesSeleccionados || []).includes(item.nombre);
                                                  const smaeGrp = item.smaeGroup ? SMAE_GROUPS_MAP[item.smaeGroup] : null;
                                                  return (
                                                    <div
                                                      key={item.id}
                                                      onClick={() => toggleIngrediente(i, item.nombre)}
                                                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer select-none transition-all ${
                                                        isChecked
                                                          ? "bg-[var(--brand-primary)]/10 border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]"
                                                          : evalRes.status === "evitar"
                                                          ? "bg-rose-50/40 border-rose-200 opacity-75 hover:opacity-100"
                                                          : evalRes.status === "favorito"
                                                          ? "bg-emerald-50/30 border-emerald-200 hover:border-emerald-300"
                                                          : "bg-white border-[#E2E8F0] hover:border-[var(--brand-primary)]/50"
                                                      }`}
                                                    >
                                                      <input
                                                        type="checkbox"
                                                        checked={isChecked}
                                                        onChange={() => {}}
                                                        className="mt-0.5 rounded accent-[var(--brand-primary)] w-3.5 h-3.5 cursor-pointer shrink-0"
                                                      />
                                                      <img
                                                        src={item.foto}
                                                        alt={item.nombre}
                                                        className="w-8 h-8 object-contain rounded-lg shrink-0 bg-[#F8FAFC] border border-[#E2E8F0]/60"
                                                        loading="lazy"
                                                        onError={e => { e.currentTarget.style.display = 'none'; }}
                                                      />
                                                      <div className="min-w-0 flex-1">
                                                        <div className="flex items-start justify-between gap-1.5">
                                                          <span className="text-xs font-bold text-[#0B1929] leading-snug line-clamp-2">
                                                            {item.nombre}
                                                          </span>
                                                          {evalRes.status === "favorito" && (
                                                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold shrink-0" title={evalRes.reason}>
                                                              ⭐
                                                            </span>
                                                          )}
                                                          {evalRes.status === "evitar" && (
                                                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold shrink-0" title={evalRes.reason}>
                                                              Evitar
                                                            </span>
                                                          )}
                                                        </div>
                                                        <div className="text-[11px] text-[#6B7A8D] leading-snug mt-0.5">
                                                          1 eq: <strong className="text-[var(--brand-primary)]">{item.porcion1Eq || `${item.gramosBase || 100} g`}</strong>
                                                          {smaeGrp ? ` · ${smaeGrp.corto}` : ""}
                                                        </div>
                                                      </div>
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            );
                                          })()}
                                        </div>

                                        {/* Pie del Constructor: Subtotal en vivo de Alimentos SMAE + Confirmar */}
                                        {(() => {
                                          const liveSel = getScaledSelectedIngredients(i, 0);
                                          return (
                                            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-white p-2.5 sm:p-3 rounded-xl border border-[#E2E8F0] shadow-2xs">
                                              <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                                {liveSel.details.length > 0 ? (
                                                  <>
                                                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2.5 py-1 rounded-lg border border-[var(--brand-primary)]/25">
                                                      <Flame className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                                                      <span>Selección: {liveSel.totalEq} eq · {liveSel.totalKcal} kcal</span>
                                                    </span>
                                                    <span className="text-[11px] font-mono font-bold text-[#475569]">
                                                      {liveSel.totalProt}g P · {liveSel.totalCarbs}g C · {liveSel.totalGrasas}g G
                                                    </span>
                                                  </>
                                                ) : (
                                                  <span className="text-[11px] text-[#6B7A8D]">
                                                    Marca los alimentos arriba para agregarlos al platillo y ajustar sus equivalentes.
                                                  </span>
                                                )}
                                              </div>

                                              <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                  type="button"
                                                  onClick={() => handleInsertIngredientsDirectly(i, 0)}
                                                  disabled={liveSel.details.length === 0}
                                                  className="flex-1 sm:flex-none text-xs font-bold flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 disabled:pointer-events-none transition-all shadow-xs cursor-pointer"
                                                  title="Confirmar alimentos seleccionados"
                                                >
                                                  <Check className="w-3.5 h-3.5" />
                                                  <span>Listo · Ver en Platillo {liveSel.details.length > 0 ? `(${liveSel.details.length})` : ""}</span>
                                                </button>
                                              </div>
                                            </div>
                                          );
                                        })()}
                                        </div>
                                      ) : (
                                        /* Vista Principal: Platillo Armado (Alimentos Finitos con - / + arriba y Receta IA Solo Lectura abajo) */
                                        (() => {
                                          const liveMainSel = getScaledSelectedIngredients(i, 0);
                                          const isPendingIa = Boolean(c.opcionesPendienteIa?.[0]) || (!String(opcionesList[0] || "").trim() && liveMainSel.details.length > 0);
                                          return (
                                            <div className="space-y-3">
                                              {/* 1. Arriba: Estado inicial (2 caminos claros sin doble marco) vs Alimentos SMAE seleccionados */}
                                              {liveMainSel.details.length === 0 ? (
                                                <div className="p-4 rounded-xl bg-white border border-[#E2E8F0] text-center space-y-3">
                                                  <p className="text-xs sm:text-sm font-bold text-[#0B1929]">
                                                    ¿Cómo deseas construir el alimento de Comida {i + 1}{c.nombre?.trim() ? ` (${c.nombre.trim()})` : ""}?
                                                  </p>
                                                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                                                    <button
                                                      type="button"
                                                      onClick={() => setMealOptionMode(i, 0, "ingredientes")}
                                                      className="text-xs font-bold px-4 py-2.5 rounded-xl bg-white text-[#0B1929] border border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-2xs"
                                                    >
                                                              <span>Construirlo con equivalentes SMAE</span>
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => setMealOptionMode(i, 0, "platillo")}
                                                      className="text-xs font-bold px-4 py-2.5 rounded-xl bg-white text-[#0B1929] border border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-2xs"
                                                    >
                                                                <span>Cargar receta prescrita de la Biblioteca</span>
                                                    </button>
                                                  </div>
                                                </div>
                                              ) : (
                                                <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
                                                  <div>
                                                    <label className="block text-[10px] font-extrabold text-[#6B7A8D] uppercase tracking-wider mb-1">
                                                      Nombre del platillo
                                                    </label>
                                                    <input
                                                      type="text"
                                                      value={c.opcionesIdea?.[0] || ""}
                                                      onChange={(e) => setMealOptionIdea(i, 0, e.target.value)}
                                                      placeholder="Ej. Omelette de claras con espinaca, Huevos revueltos, Bowl de avena..."
                                                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)] transition-colors"
                                                    />
                                                  </div>
                                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                                      <span className="text-[11px] font-extrabold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
                                                                  <span>Alimentos seleccionados ({liveMainSel.details.length})</span>
                                                      </span>
                                                      <div className="flex items-center gap-2">
                                                        <button
                                                          type="button"
                                                          onClick={() => clearIngredientes(i, 0)}
                                                          className="text-[11px] font-semibold text-[#6B7A8D] hover:text-rose-600 underline cursor-pointer"
                                                        >
                                                          Limpiar todo
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => setMealOptionMode(i, 0, "ingredientes")}
                                                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] hover:opacity-90 text-white flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
                                                        >
                                                          <Plus className="w-3 h-3" />
                                                          <span>Agregar más alimentos SMAE</span>
                                                        </button>
                                                      </div>
                                                    </div>
                                                    <div className="space-y-1.5">
                                                    {liveMainSel.details.map((det, detIdx) => (
                                                      <div
                                                        key={`${det.nombre}_${detIdx}`}
                                                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs"
                                                      >
                                                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                          {det.foto && (
                                                            <img
                                                              src={det.foto}
                                                              alt={det.nombre}
                                                              className="w-8 h-8 rounded-lg object-contain bg-[#F8FAFC] border border-[#E2E8F0] shrink-0"
                                                              onError={(e) => { e.currentTarget.style.display = "none"; }}
                                                            />
                                                          )}
                                                          <div className="min-w-0 flex-1">
                                                            <div className="text-xs font-bold text-[#0B1929] leading-snug">{det.label}</div>
                                                            <div className="text-[10px] text-[#6B7A8D] flex items-center gap-1.5 flex-wrap mt-0.5">
                                                              <span className="font-semibold text-[var(--brand-primary)]">{det.smaeCorto}</span>
                                                              <span>•</span>
                                                              <span>{det.kcal} kcal ({det.proteina}g P · {det.carbohidratos}g C · {det.grasas}g G)</span>
                                                            </div>
                                                          </div>
                                                        </div>

                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                          <div className="inline-flex items-center gap-1 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-1.5 py-0.5">
                                                            <button
                                                              type="button"
                                                              onClick={() => adjustIngredientEq(i, 0, det.nombre, -0.5)}
                                                              className="w-5 h-5 rounded bg-white hover:bg-slate-100 text-[#0B1929] font-bold text-xs flex items-center justify-center border border-[#E2E8F0] cursor-pointer"
                                                              title="Restar 0.5 equivalentes"
                                                            >
                                                              -
                                                            </button>
                                                            <div className="inline-flex items-center">
                                                              <input
                                                                type="number"
                                                                step="0.1"
                                                                min="0.1"
                                                                max="20"
                                                                value={det.rawEq !== undefined ? det.rawEq : det.eq}
                                                                onChange={(e) => setIngredientEqDirect(i, 0, det.nombre, e.target.value)}
                                                                onBlur={(e) => commitIngredientEqDirect(i, 0, det.nombre, e.target.value)}
                                                                className="w-11 px-1 py-0.5 text-xs font-mono font-extrabold text-[#0B1929] text-center bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[var(--brand-primary)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                title="Escribe un equivalente exacto (ej. 0.6, 1.25) o usa - / + en pasos de 0.5"
                                                              />
                                                              <span className="text-[10px] font-mono font-bold text-[#6B7A8D] ml-0.5">eq</span>
                                                            </div>
                                                            <button
                                                              type="button"
                                                              onClick={() => adjustIngredientEq(i, 0, det.nombre, 0.5)}
                                                              className="w-5 h-5 rounded bg-[var(--brand-primary)] hover:opacity-90 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                                                              title="Sumar 0.5 equivalentes"
                                                            >
                                                              +
                                                            </button>
                                                          </div>
                                                          <button
                                                            type="button"
                                                            onClick={() => toggleIngrediente(i, det.nombre, 0)}
                                                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                                            title="Quitar alimento"
                                                          >
                                                            <X className="w-3.5 h-3.5" />
                                                          </button>
                                                        </div>
                                                      </div>
                                                    ))}
                                                    </div>
                                                </div>
                                              )}

                                              {/* 2. Abajo: Fotografía + Receta generada por IA para el Paciente (Solo Lectura) */}
                                              <div className="flex flex-row gap-2.5 sm:gap-3.5 items-stretch">
                                                {c.foto_url ? (
                                                  <div className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-2xl overflow-hidden border border-[#E2E8F0] shadow-2xs bg-white group">
                                                    <CachedImage 
                                                      src={c.foto_url} 
                                                      alt="Platillo" 
                                                      className="w-full h-full object-cover" 
                                                    />
                                                    <label 
                                                      className="absolute inset-x-0 bottom-0 py-1 bg-black/65 hover:bg-black/85 text-white text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors backdrop-blur-xs"
                                                      title="Cambiar foto ilustrativa"
                                                    >
                                                      <Camera className="w-3 h-3" />
                                                      <span className="hidden sm:inline">Cambiar</span>
                                                      <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFileSelect(i, e)} disabled={saving} />
                                                    </label>
                                                    <button 
                                                      type="button" 
                                                      onClick={() => updComida(i, "foto_url", "")} 
                                                      className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 hover:bg-rose-600 text-white transition-colors cursor-pointer shadow-sm"
                                                      title="Quitar foto"
                                                    >
                                                      <X className="w-3 h-3" />
                                                    </button>
                                                  </div>
                                                ) : (
                                                  <label 
                                                    className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-2xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] hover:border-[var(--brand-primary)] flex flex-col items-center justify-center gap-1 text-center cursor-pointer transition-all group"
                                                    title="Subir foto ilustrativa del platillo"
                                                  >
                                                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#94A3B8] group-hover:text-[var(--brand-primary)] shadow-2xs transition-colors">
                                                      <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                                    </div>
                                                    <span className="text-[10px] font-bold text-[#6B7A8D] group-hover:text-[var(--brand-primary)] transition-colors leading-tight">
                                                      Subir foto
                                                    </span>
                                                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFileSelect(i, e)} disabled={saving} />
                                                  </label>
                                                )}

                                                <div className="flex-1 min-w-0 flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 sm:p-3">
                                                  <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B1929] flex items-center gap-1">
                                                      <Sparkles className="w-3 h-3 text-[var(--brand-primary)]" />
                                                      <span>Vista del Paciente (Receta IA · Solo Lectura)</span>
                                                    </span>
                                                  </div>

                                                  {opcionesList[0] && !isPendingIa ? (
                                                    <textarea
                                                      readOnly
                                                      className="w-full flex-1 bg-white rounded-lg border border-[#E2E8F0] p-2 text-xs text-[#0B1929] outline-none resize-none leading-relaxed cursor-default"
                                                      rows={3}
                                                      value={opcionesList[0]}
                                                    />
                                                  ) : (
                                                    <div className="flex-1 flex flex-col justify-center rounded-lg bg-white border border-[#E2E8F0] p-2.5 text-xs text-[#0B1929] leading-relaxed">
                                                      {liveMainSel.details.length > 0 ? (
                                                        <>
                                                          <p className="font-semibold text-[var(--brand-primary)]">
                                                            Al dar clic en «Guardar día», la IA redactará automáticamente la receta para el paciente con estos gramajes exactos.
                                                          </p>
                                                          {opcionesList[0] && (
                                                            <p className="text-[11px] text-[#6B7A8D] mt-1 pt-1 border-t border-[#E2E8F0] line-clamp-2 italic">
                                                              Texto previo: {opcionesList[0]}
                                                            </p>
                                                          )}
                                                        </>
                                                      ) : (
                                                        <p className="text-[#6B7A8D] text-[11px]">
                                                          Agrega los alimentos arriba; al guardar el día se generará aquí la receta descriptiva para el paciente.
                                                        </p>
                                                      )}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            </div>
                                          );
                                        })()
                                      )}

                                    {/* Alerta clínica de alergias o aversiones */}
                                    {c.evaluacionClinica ? (
                                      renderClinicalEvalCard(c.evaluacionClinica)
                                    ) : c.alertaClinica ? (
                                       <div className="mt-2.5 p-2.5 rounded-xl bg-amber-50/90 border border-amber-200 text-xs text-amber-900 flex items-start gap-2 animate-in fade-in">
                                         <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                         <div className="min-w-0">
                                           <div className="font-bold text-amber-950">Aviso clínico del expediente del paciente:</div>
                                           <div className="text-[11px] leading-relaxed mt-0.5">
                                             {typeof c.alertaClinica === 'string' ? c.alertaClinica : c.alertaClinica.mensaje}
                                           </div>
                                         </div>
                                       </div>
                                     ) : null}

                                    </div>

                                  {/* Row 3: Opciones Alternativas Dinámicas (B, C, D...) con Platillos, Ingredientes y Catálogo FLUX */}
                                  {opcionesList.length > 1 && (
                                    <div className="space-y-3.5 mb-3.5">
                                      {opcionesList.slice(1).map((altText, altIdx) => {
                                        const actualIdx = altIdx + 1;
                                        const optionLetter = String.fromCharCode(65 + actualIdx); // B, C, D...
                                        const optKey = `${i}_${actualIdx}`;
                                        const modo = (c.opcionesModoEdicion?.[actualIdx] === "platillo" || c.opcionesModoEdicion?.[actualIdx] === "ingredientes") ? c.opcionesModoEdicion[actualIdx] : "manual";
                                        const selectedIngs = c.opcionesIngredientes?.[actualIdx] || [];
                                        const catSearch = dishCatalogSearchMap[optKey] || "";
                                        const catActive = dishCatalogCatMap[optKey] || "todos";
                                        const ingSearch = ingredientSearchMap[optKey] || "";
                                        const ingActive = ingredientCatMap[optKey] || "todos";
                                        const isGen = Boolean(aiGeneratingDishMap[optKey]);

                                        return (
                                          <div key={actualIdx} className="p-3.5 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs">
                                              {/* Header de la Opción Alternativa */}
                                              <div className="flex items-center justify-between gap-2 mb-3">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-md bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/25">
                                                    Opción Alternativa ({optionLetter})
                                                  </span>
                                                  {c.opcionesPlatilloBase?.[actualIdx]?.nombre && (
                                                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-[#F8FAFC] text-[#0B1929] border border-[#E2E8F0] flex items-center gap-1">
                                                                <span>Receta base: {c.opcionesPlatilloBase[actualIdx].nombre}</span>
                                                    </span>
                                                  )}
                                                </div>

                                              {/* Botón Quitar Opción Colapsable */}
                                              <button
                                                type="button"
                                                onClick={() => removeMealOption(i, actualIdx)}
                                                className="p-1.5 sm:px-2.5 sm:py-1 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors flex items-center gap-1 text-xs font-semibold cursor-pointer shrink-0 self-start"
                                                title={`Eliminar Opción ${optionLetter}`}
                                              >
                                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                                <span className="hidden sm:inline">Quitar opción</span>
                                              </button>
                                            </div>

                                            {/* Modo Platillo vs Modo Ingredientes vs Modo Manual */}
                                            {modo === "platillo" ? (
                                              /* Modo Platillo: Catálogo de Platillos FLUX para esta opción alternativa */
                                              <div className="mb-3 p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-2.5 animate-in fade-in transition-all">
                                                <div className="flex items-center justify-between gap-2">
                                                  <span className="text-xs font-bold text-[#0B1929] flex items-center gap-1.5">
                                                    <Utensils className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                                                    <span>Catálogo de Platillos FLUX (Opción {optionLetter})</span>
                                                  </span>
                                                  <button
                                                    type="button"
                                                    onClick={() => setMealOptionMode(i, actualIdx, "manual")}
                                                    className="text-[#6B7A8D] hover:text-[#0B1929] px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer flex items-center gap-1 text-xs font-semibold"
                                                    title="Volver al platillo"
                                                  >
                                                    <X className="w-3.5 h-3.5" />
                                                    <span>Cerrar catálogo</span>
                                                  </button>
                                                </div>

                                                {/* Barra de búsqueda */}
                                                <div className="relative">
                                                  <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                                  <input
                                                    type="text"
                                                    value={catSearch}
                                                    onChange={e => setDishCatalogSearchMap(prev => ({ ...prev, [optKey]: e.target.value }))}
                                                    placeholder="Buscar platillo (ej. Huevo, Pollo con arroz, Avena, Salmón)..."
                                                    className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                                                  />
                                                  {catSearch && (
                                                    <button
                                                      type="button"
                                                      onClick={() => setDishCatalogSearchMap(prev => ({ ...prev, [optKey]: "" }))}
                                                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                                                    >
                                                      <X className="w-3.5 h-3.5" />
                                                    </button>
                                                  )}
                                                </div>

                                                {/* Filtros de Categorías */}
                                                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                                                  {CATEGORIAS_PLATILLOS.map(cat => {
                                                    const isSelected = catActive === cat.id;
                                                    return (
                                                      <button
                                                        key={cat.id}
                                                        type="button"
                                                        onClick={() => setDishCatalogCatMap(prev => ({ ...prev, [optKey]: cat.id }))}
                                                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg shrink-0 transition-all flex items-center gap-1 border cursor-pointer ${
                                                          isSelected
                                                            ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-2xs"
                                                            : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-gray-50 hover:text-[#0B1929]"
                                                        }`}
                                                      >
                                                        
                                                        <span>{cat.nombre}</span>
                                                      </button>
                                                    );
                                                  })}
                                                </div>

                                                {/* Grid de Platillos directo a 2 columnas */}
                                                <div className="max-h-72 overflow-y-auto pr-0.5">
                                                  {(() => {
                                                    const rawPlatillos = buscarPlatillosCatalogo(catSearch, catActive);
                                                    if (rawPlatillos.length === 0) {
                                                      return (
                                                        <div className="text-center py-6 text-xs text-[#6B7A8D]">
                                                          No se encontraron platillos para esa búsqueda.
                                                        </div>
                                                      );
                                                    }
                                                    const platillosEvaluados = rawPlatillos
                                                      .map((item) => ({
                                                        item,
                                                        evalRes: evaluateIngredientForPatient(
                                                          { nombre: `${item.nombre} ${item.ingredientes || ""} ${item.descripcion || ""}` },
                                                          patientFoodCtx
                                                        ),
                                                      }))
                                                      .sort((a, b) => {
                                                        const rank = { favorito: 0, neutral: 1, evitar: 2 };
                                                        return (rank[a.evalRes.status] ?? 1) - (rank[b.evalRes.status] ?? 1);
                                                      });

                                                    return (
                                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                        {platillosEvaluados.map(({ item, evalRes }) => (
                                                          <div
                                                            key={item.id}
                                                            onClick={() => handleSelectDishFromCatalog(i, item, actualIdx)}
                                                            className={`flex items-start gap-2.5 p-2.5 rounded-xl border bg-white cursor-pointer select-none transition-all group ${
                                                              evalRes.status === "evitar"
                                                                ? "border-rose-200 bg-rose-50/40 opacity-75 hover:opacity-100"
                                                                : evalRes.status === "favorito"
                                                                ? "border-emerald-300 bg-emerald-50/30 hover:border-emerald-400"
                                                                : "border-[#E2E8F0] hover:border-[var(--brand-primary)]"
                                                            }`}
                                                          >
                                                            <img
                                                             src={item.foto_url}
                                                             alt={item.nombre}
                                                             className="w-12 h-12 object-cover rounded-lg shrink-0 border border-gray-100 group-hover:scale-105 transition-transform"
                                                             loading="lazy"
                                                            />
                                                            <div className="min-w-0 flex-1">
                                                              <p className="text-xs font-bold text-[#0B1929] leading-snug line-clamp-2">
                                                                {item.nombre}
                                                              </p>
                                                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                                {item.calorias && (
                                                                  <span className="text-[10px] font-extrabold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-1.5 py-0.5 rounded">
                                                                    {item.calorias} kcal
                                                                  </span>
                                                                )}
                                                                {evalRes.status === "favorito" && (
                                                                  <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                                                    ⭐ Favorito
                                                                  </span>
                                                                )}
                                                                {evalRes.status === "evitar" && (
                                                                  <span className="text-[9px] font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded" title={evalRes.reason}>
                                                                    Evitar
                                                                  </span>
                                                                )}
                                                              </div>
                                                            </div>
                                                          </div>
                                                        ))}
                                                      </div>
                                                    );
                                                  })()}
                                                </div>
                                              </div>
                                              ) : modo === "ingredientes" ? (
                                                /* Constructor por Ingredientes + Equivalentes SMAE */
                                                <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-2.5 animate-in fade-in">
                                                  <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-bold text-[#0B1929] flex items-center gap-1.5">
                                                              <span>Catálogo SMAE (Opción {optionLetter})</span>
                                                    </span>
                                                    <button
                                                      type="button"
                                                      onClick={() => setMealOptionMode(i, actualIdx, "manual")}
                                                      className="text-[#6B7A8D] hover:text-[#0B1929] px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] cursor-pointer flex items-center gap-1 text-xs font-semibold"
                                                    >
                                                      <X className="w-3.5 h-3.5" />
                                                      <span>Cerrar catálogo</span>
                                                    </button>
                                                  </div>
                                                  {/* Barra de búsqueda de ingredientes */}
                                                <div className="relative">
                                                  <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                                  <input
                                                    type="text"
                                                    value={ingSearch}
                                                    onChange={e => setIngredientSearchMap(prev => ({ ...prev, [optKey]: e.target.value }))}
                                                    placeholder="Buscar ingrediente o equivalente SMAE (ej. Pollo, Arroz, Brócoli, Avena)..."
                                                    className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                                                  />
                                                  {ingSearch && (
                                                    <button
                                                      type="button"
                                                      onClick={() => setIngredientSearchMap(prev => ({ ...prev, [optKey]: "" }))}
                                                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                                                    >
                                                      <X className="w-3.5 h-3.5" />
                                                    </button>
                                                  )}
                                                </div>

                                                {/* Filtros de Categorías de Ingredientes */}
                                                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                                                  {CATEGORIAS_INGREDIENTES.map(cat => {
                                                    const isSelected = ingActive === cat.id;
                                                    return (
                                                      <button
                                                        key={cat.id}
                                                        type="button"
                                                        onClick={() => setIngredientCatMap(prev => ({ ...prev, [optKey]: cat.id }))}
                                                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg shrink-0 transition-all flex items-center gap-1 border cursor-pointer ${
                                                          isSelected
                                                            ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-2xs"
                                                            : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-gray-50 hover:text-[#0B1929]"
                                                        }`}
                                                      >
                                                        
                                                        <span>{cat.nombre}</span>
                                                      </button>
                                                    );
                                                  })}
                                                </div>

                                                {/* Bandeja compacta de etiquetas seleccionadas (sin steppers duplicados) */}
                                                {selectedIngs.length > 0 && (
                                                  <div className="p-2.5 rounded-xl bg-white border border-[#E2E8F0] space-y-1.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                      <span className="text-[11px] font-bold text-[#0B1929] flex items-center gap-1">
                                                        <Check className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                                                        <span>{selectedIngs.length} alimentos seleccionados:</span>
                                                      </span>
                                                      <button
                                                        type="button"
                                                        onClick={() => clearIngredientes(i, actualIdx)}
                                                        className="text-[10px] text-[#6B7A8D] hover:text-rose-600 font-semibold underline cursor-pointer"
                                                      >
                                                        Limpiar selección
                                                      </button>
                                                    </div>
                                                    <div className="flex flex-wrap gap-1.5">
                                                      {selectedIngs.map((ing, ingIdx) => {
                                                        const ingName = typeof ing === "string" ? ing : (ing?.nombre || ing?.label || "");
                                                        if (!ingName) return null;
                                                        return (
                                                          <span
                                                            key={`${ingName}_${ingIdx}`}
                                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/25 text-xs font-semibold text-[#0B1929]"
                                                          >
                                                            <span>{ingName}</span>
                                                            <button
                                                              type="button"
                                                              onClick={() => toggleIngrediente(i, ingName, actualIdx)}
                                                              className="text-[#6B7A8D] hover:text-rose-600 transition-colors cursor-pointer"
                                                              title="Quitar alimento"
                                                            >
                                                              <X className="w-3.5 h-3.5" />
                                                            </button>
                                                          </span>
                                                        );
                                                      })}
                                                    </div>
                                                  </div>
                                                )}

                                                {/* Grid de Ingredientes directo (sin recuadro gris intermedio) a 2 columnas con nombres completos */}
                                                <div className="max-h-72 overflow-y-auto pr-0.5">
                                                  {(() => {
                                                    const rawItems = buscarIngredientes(ingSearch, ingActive);
                                                    if (rawItems.length === 0) {
                                                      return (
                                                        <div className="text-center py-6 text-xs text-[#6B7A8D]">
                                                          No se encontraron ingredientes con ese término.
                                                        </div>
                                                      );
                                                    }
                                                    const evaluatedItems = rawItems
                                                      .map((item) => ({
                                                        item,
                                                        evalRes: evaluateIngredientForPatient(item, patientFoodCtx),
                                                      }))
                                                      .sort((a, b) => {
                                                        const rank = { favorito: 0, neutral: 1, evitar: 2 };
                                                        return (rank[a.evalRes.status] ?? 1) - (rank[b.evalRes.status] ?? 1);
                                                      });

                                                    return (
                                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                        {evaluatedItems.map(({ item, evalRes }) => {
                                                          const isChecked = selectedIngs.includes(item.nombre);
                                                          const smaeGrp = item.smaeGroup ? SMAE_GROUPS_MAP[item.smaeGroup] : null;
                                                          return (
                                                            <div
                                                              key={item.id}
                                                              onClick={() => toggleIngrediente(i, item.nombre, actualIdx)}
                                                              className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer select-none transition-all ${
                                                                isChecked
                                                                  ? "bg-[var(--brand-primary)]/10 border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]"
                                                                  : evalRes.status === "evitar"
                                                                  ? "bg-rose-50/40 border-rose-200 opacity-75 hover:opacity-100"
                                                                  : evalRes.status === "favorito"
                                                                  ? "bg-emerald-50/30 border-emerald-200 hover:border-emerald-300"
                                                                  : "bg-white border-[#E2E8F0] hover:border-[var(--brand-primary)]/50"
                                                              }`}
                                                            >
                                                              <input
                                                                type="checkbox"
                                                                checked={isChecked}
                                                                onChange={() => {}}
                                                                className="mt-0.5 rounded accent-[var(--brand-primary)] w-3.5 h-3.5 cursor-pointer shrink-0"
                                                              />
                                                              <img
                                                                src={item.foto}
                                                                alt={item.nombre}
                                                                className="w-8 h-8 object-contain rounded-lg shrink-0 bg-[#F8FAFC] border border-[#E2E8F0]/60"
                                                                loading="lazy"
                                                                onError={e => { e.currentTarget.style.display = 'none'; }}
                                                              />
                                                              <div className="min-w-0 flex-1">
                                                                <div className="flex items-start justify-between gap-1.5">
                                                                  <span className="text-xs font-bold text-[#0B1929] leading-snug line-clamp-2">
                                                                    {item.nombre}
                                                                  </span>
                                                                  {evalRes.status === "favorito" && (
                                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold shrink-0" title={evalRes.reason}>
                                                                      ⭐
                                                                    </span>
                                                                  )}
                                                                  {evalRes.status === "evitar" && (
                                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold shrink-0" title={evalRes.reason}>
                                                                      Evitar
                                                                    </span>
                                                                  )}
                                                                </div>
                                                                <div className="text-[11px] text-[#6B7A8D] leading-snug mt-0.5">
                                                                  1 eq: <strong className="text-[var(--brand-primary)]">{item.porcion1Eq || `${item.gramosBase || 100} g`}</strong>
                                                                  {smaeGrp ? ` · ${smaeGrp.corto}` : ""}
                                                                </div>
                                                              </div>
                                                            </div>
                                                          );
                                                        })}
                                                      </div>
                                                    );
                                                  })()}
                                                </div>

                                                {/* Pie del Constructor: Subtotal en vivo + Confirmar */}
                                                {(() => {
                                                  const liveAltSel = getScaledSelectedIngredients(i, actualIdx);
                                                  return (
                                                    <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-white p-2.5 rounded-xl border border-[#E2E8F0] shadow-2xs">
                                                      <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                                        {liveAltSel.details.length > 0 ? (
                                                          <>
                                                            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2.5 py-1 rounded-lg border border-[var(--brand-primary)]/25">
                                                              <Flame className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                                                              <span>Selección ({optionLetter}): {liveAltSel.totalEq} eq · {liveAltSel.totalKcal} kcal</span>
                                                            </span>
                                                            <span className="text-[11px] font-mono font-bold text-[#475569]">
                                                              {liveAltSel.totalProt}g P · {liveAltSel.totalCarbs}g C · {liveAltSel.totalGrasas}g G
                                                            </span>
                                                          </>
                                                        ) : (
                                                          <span className="text-[11px] text-[#6B7A8D]">
                                                            Marca los alimentos para la Opción {optionLetter} para agregarlos al platillo.
                                                          </span>
                                                        )}
                                                      </div>
                                                      <div className="flex items-center gap-2 shrink-0">
                                                        <button
                                                          type="button"
                                                          onClick={() => handleInsertIngredientsDirectly(i, actualIdx)}
                                                          disabled={selectedIngs.length === 0}
                                                          className="text-xs font-bold flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 disabled:pointer-events-none transition-all shadow-xs cursor-pointer"
                                                        >
                                                          <Check className="w-3.5 h-3.5" />
                                                          <span>Listo · Ver en Platillo {selectedIngs.length > 0 ? `(${selectedIngs.length})` : ""}</span>
                                                        </button>
                                                      </div>
                                                    </div>
                                                  );
                                                })()}
                                                </div>
                                              ) : (
                                                /* Vista Platillo Armado para Opción Alternativa */
                                                (() => {
                                                  const liveAltSel = getScaledSelectedIngredients(i, actualIdx);
                                                  const isAltPendingIa = Boolean(c.opcionesPendienteIa?.[actualIdx]) || (!String(altText || "").trim() && liveAltSel.details.length > 0);
                                                  return (
                                                    <div className="space-y-2.5">
                                                      {liveAltSel.details.length === 0 ? (
                                                        <div className="p-3.5 rounded-xl bg-white border border-[#E2E8F0] text-center space-y-2.5">
                                                          <p className="text-xs font-bold text-[#0B1929]">
                                                            ¿Cómo deseas construir la Opción Alternativa ({optionLetter})?
                                                          </p>
                                                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">
                                                            <button
                                                              type="button"
                                                              onClick={() => setMealOptionMode(i, actualIdx, "ingredientes")}
                                                              className="text-xs font-bold px-3.5 py-2 rounded-xl bg-white text-[#0B1929] border border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                                                            >
                                                                              <span>Construirlo con equivalentes SMAE</span>
                                                            </button>
                                                            <button
                                                              type="button"
                                                              onClick={() => setMealOptionMode(i, actualIdx, "platillo")}
                                                              className="text-xs font-bold px-3.5 py-2 rounded-xl bg-white text-[#0B1929] border border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                                                            >
                                                                                <span>Cargar receta prescrita de la Biblioteca</span>
                                                            </button>
                                                          </div>
                                                        </div>
                                                      ) : (
                                                        <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
                                                          <div>
                                                            <label className="block text-[10px] font-extrabold text-[#6B7A8D] uppercase tracking-wider mb-1">
                                                              Nombre del platillo
                                                            </label>
                                                            <input
                                                              type="text"
                                                              value={c.opcionesIdea?.[actualIdx] || ""}
                                                              onChange={(e) => setMealOptionIdea(i, actualIdx, e.target.value)}
                                                              placeholder="Ej. Omelette de claras con espinaca, Huevos revueltos, Bowl de avena..."
                                                              className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-semibold text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)] transition-colors"
                                                            />
                                                          </div>
                                                          <div className="flex items-center justify-between gap-2 flex-wrap">
                                                              <span className="text-[11px] font-extrabold text-[#0B1929] uppercase tracking-wider">
                                                                Alimentos Opción {optionLetter} ({liveAltSel.details.length})
                                                              </span>
                                                              <div className="flex items-center gap-2">
                                                                <button
                                                                  type="button"
                                                                  onClick={() => clearIngredientes(i, actualIdx)}
                                                                  className="text-[11px] font-semibold text-[#6B7A8D] hover:text-rose-600 underline cursor-pointer"
                                                                >
                                                                  Limpiar todo
                                                                </button>
                                                                <button
                                                                  type="button"
                                                                  onClick={() => setMealOptionMode(i, actualIdx, "ingredientes")}
                                                                  className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[var(--brand-primary)] hover:opacity-90 text-white flex items-center gap-1 cursor-pointer"
                                                                >
                                                                  <Plus className="w-3 h-3" />
                                                                  <span>Agregar más alimentos SMAE</span>
                                                                </button>
                                                              </div>
                                                            </div>
                                                            <div className="space-y-1.5">
                                                            {liveAltSel.details.map((det, detIdx) => (
                                                              <div
                                                                key={`${det.nombre}_${detIdx}`}
                                                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs"
                                                              >
                                                                <div className="min-w-0 flex-1">
                                                                  <div className="text-xs font-bold text-[#0B1929] leading-snug">{det.label}</div>
                                                                  <div className="text-[10px] text-[#6B7A8D] mt-0.5">
                                                                    <span className="font-semibold text-[var(--brand-primary)]">{det.smaeCorto}</span> · {det.kcal} kcal ({det.proteina}g P · {det.carbohidratos}g C · {det.grasas}g G)
                                                                  </div>
                                                                </div>
                                                                <div className="flex items-center gap-1.5 shrink-0">
                                                                  <div className="inline-flex items-center gap-1 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-1.5 py-0.5">
                                                                    <button
                                                                      type="button"
                                                                      onClick={() => adjustIngredientEq(i, actualIdx, det.nombre, -0.5)}
                                                                      className="w-5 h-5 rounded bg-white hover:bg-slate-100 text-[#0B1929] font-bold text-xs flex items-center justify-center border border-[#E2E8F0] cursor-pointer"
                                                                      title="Restar 0.5 equivalentes"
                                                                    >
                                                                      -
                                                                    </button>
                                                                    <div className="inline-flex items-center">
                                                                      <input
                                                                        type="number"
                                                                        step="0.1"
                                                                        min="0.1"
                                                                        max="20"
                                                                        value={det.rawEq !== undefined ? det.rawEq : det.eq}
                                                                        onChange={(e) => setIngredientEqDirect(i, actualIdx, det.nombre, e.target.value)}
                                                                        onBlur={(e) => commitIngredientEqDirect(i, actualIdx, det.nombre, e.target.value)}
                                                                        className="w-11 px-1 py-0.5 text-xs font-mono font-extrabold text-[#0B1929] text-center bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[var(--brand-primary)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                        title="Escribe un equivalente exacto (ej. 0.6, 1.25) o usa - / + en pasos de 0.5"
                                                                      />
                                                                      <span className="text-[10px] font-mono font-bold text-[#6B7A8D] ml-0.5">eq</span>
                                                                    </div>
                                                                    <button
                                                                      type="button"
                                                                      onClick={() => adjustIngredientEq(i, actualIdx, det.nombre, 0.5)}
                                                                      className="w-5 h-5 rounded bg-[var(--brand-primary)] hover:opacity-90 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                                                                      title="Sumar 0.5 equivalentes"
                                                                    >
                                                                      +
                                                                    </button>
                                                                  </div>
                                                                  <button
                                                                    type="button"
                                                                    onClick={() => toggleIngrediente(i, det.nombre, actualIdx)}
                                                                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                                                  >
                                                                    <X className="w-3.5 h-3.5" />
                                                                  </button>
                                                                </div>
                                                              </div>
                                                            ))}
                                                            </div>
                                                        </div>
                                                      )}

                                                      <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                                                        <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                                                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B1929] flex items-center gap-1">
                                                            <Sparkles className="w-3 h-3 text-[var(--brand-primary)]" />
                                                            <span>Vista del Paciente Opción {optionLetter} (Solo Lectura)</span>
                                                          </span>
                                                        </div>
                                                        {altText && !isAltPendingIa ? (
                                                          <textarea
                                                            readOnly
                                                            className="w-full bg-white rounded-lg border border-[#E2E8F0] p-2 text-xs text-[#0B1929] outline-none resize-none leading-relaxed cursor-default"
                                                            rows={2}
                                                            value={altText}
                                                          />
                                                        ) : (
                                                          <div className="rounded-lg bg-white border border-[#E2E8F0] p-2 text-xs text-[var(--brand-primary)] font-semibold">
                                                            La receta de la Opción {optionLetter} se redactará automáticamente con IA al guardar el día.
                                                          </div>
                                                        )}
                                                      </div>
                                                    </div>
                                                  );
                                                })()
                                              )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {/* Botón de Opción Alternativa */}
                                  <div className="flex items-center gap-2 flex-wrap mb-4">
                                    <button
                                      type="button"
                                      onClick={() => addMealOption(i)}
                                      className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-[#CBD5E1] text-[#6B7A8D] hover:text-[#0B1929] hover:border-[#94A3B8] transition-colors font-semibold cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Agregar Opción Alternativa</span>
                                    </button>
                                  </div>

                                  {/* Row 4.5 y 5 Unificados: Equivalentes SMAE y Macros Calculados Automáticamente */}
                                  <div className="p-3 rounded-xl bg-white border border-[#E2E8F0] space-y-2.5">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <span className="text-xs font-extrabold text-[#0B1929] flex items-center gap-1.5">
                                        
                                        <span>Aporte Automático SMAE de esta Comida</span>
                                      </span>
                                      {mealSmaeEntries.length > 0 ? (
                                        <div className="flex items-center gap-1 flex-wrap">
                                          {mealSmaeEntries.map((grp) => (
                                            <span
                                              key={grp.id}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/25 text-[10px] font-bold text-[var(--brand-primary)]"
                                            >
                                              <span>{mealSmaeDetected[grp.id]} eq {grp.corto}</span>
                                            </span>
                                          ))}
                                        </div>
                                      ) : (
                                        <span className="text-[10px] text-[#6B7A8D]">
                                          Sin equivalentes asignados aún
                                        </span>
                                      )}
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                      <div className="bg-slate-50/80 p-2 rounded-xl border border-[#E2E8F0] text-center">
                                        <span className="block text-[10px] font-bold text-[#6B7A8D] uppercase tracking-wider">Calorías</span>
                                        <span className="text-sm font-extrabold text-[#0B1929]">{c.calorias || 0} kcal</span>
                                      </div>
                                      <div className="bg-red-50/50 p-2 rounded-xl border border-red-100 text-center">
                                        <span className="block text-[10px] font-bold text-red-600 uppercase tracking-wider">Proteína</span>
                                        <span className="text-sm font-extrabold text-red-900">{c.proteina || 0} g</span>
                                      </div>
                                      <div className="bg-amber-50/50 p-2 rounded-xl border border-amber-100 text-center">
                                        <span className="block text-[10px] font-bold text-amber-600 uppercase tracking-wider">Carbos</span>
                                        <span className="text-sm font-extrabold text-amber-900">{c.carbohidratos || 0} g</span>
                                      </div>
                                      <div className="bg-emerald-50/50 p-2 rounded-xl border border-emerald-100 text-center">
                                        <span className="block text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Grasas</span>
                                        <span className="text-sm font-extrabold text-emerald-900">{c.grasas || 0} g</span>
                                      </div>
                                    </div>
                                  </div>

                                </div>
                              )}
                            </SortableItem>
                          );
                        })}
                      </div>
                    </SortableContext>
                  </DndContext>
                )}

                {diaForm.comidas.length > 0 && (
                  <div className="mt-5 flex justify-end">
                    <button 
                      type="button"
                      onClick={addComida}
                      className="text-xs flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-white text-[#0B1929] hover:bg-gray-50 transition-colors font-bold shadow-2xs"
                    >
                      <Plus className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span>Agregar otra comida</span>
                    </button>
                  </div>
                )}
              </div>

            </div>
          </div>
        );
      })()}

      {/* ── Modal de Catálogo de Platillos FLUX ── */}
      {photoCatalogModal && (
        <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-0 md:p-4 animate-in fade-in duration-150">
          <div className="bg-white w-full md:max-w-3xl rounded-none md:rounded-2xl shadow-2xl flex flex-col h-full max-h-full md:h-auto md:max-h-[88vh] overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-3 modal-safe-header">
              <div>
                <h3 className="text-base font-bold text-[#0B1929] flex items-center gap-2">
                  <Utensils className="w-4 h-4 text-[var(--brand-primary)]" />
                  Catálogo de Platillos y Recetas FLUX
                </h3>
                <p className="text-xs text-[#6B7A8D] mt-0.5">Selecciona una imagen de alta resolución para la Comida {photoCatalogModal.mealIndex + 1}</p>
              </div>
              <button 
                type="button" 
                onClick={() => setPhotoCatalogModal(null)} 
                className="p-2 text-[#6B7A8D] hover:text-[#0B1929] rounded-xl hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search & Category Filter */}
            <div className="px-6 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input 
                  type="text"
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder="Buscar por platillo o ingrediente (ej. Huevo, Avena, Pollo, Salmón, Ensalada)..."
                  value={catalogSearch}
                  onChange={e => setCatalogSearch(e.target.value)}
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                {["Todos", "Desayuno", "Pollo", "Carne", "Pescado", "Bowls", "Ensalada", "Snack"].map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatalogCategory(cat)}
                    className={`px-3 py-1 rounded-lg font-bold shrink-0 transition-colors ${
                      catalogCategory === cat 
                        ? 'bg-[var(--brand-primary)] text-white' 
                        : 'bg-white border border-[#E2E8F0] text-[#6B7A8D] hover:bg-gray-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Dish Cards Grid */}
            <div className="p-6 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-4">
              {getPlatillosCatalog().filter(item => {
                const matchesCat = catalogCategory === "Todos" || item.categoria?.toLowerCase().includes(catalogCategory.toLowerCase());
                const q = catalogSearch.toLowerCase().trim();
                const itemLabel = item.nombre || item.titulo || "";
                const matchesSearch = !q || itemLabel.toLowerCase().includes(q) || (item.keywords || []).some(k => k.toLowerCase().includes(q));
                return matchesCat && matchesSearch;
              }).map(item => (
                <div 
                  key={item.id}
                  onClick={() => {
                    const idx = photoCatalogModal.mealIndex;
                    updComida(idx, "foto_url", item.foto_url);
                    setPhotoCatalogModal(null);
                    setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Foto asignada del catálogo</div>);
                  }}
                  className="group cursor-pointer rounded-2xl border border-[#E2E8F0] overflow-hidden hover:border-[var(--brand-primary)] hover:shadow-md transition-all flex flex-col bg-white"
                >
                  <div className="aspect-4/3 relative overflow-hidden bg-gray-100">
                    <img 
                      src={item.foto_url} 
                      alt={item.nombre || item.titulo || ""} 
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" 
                      loading="lazy"
                    />
                    <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-bold backdrop-blur-xs">
                      ~{item.calorias || item.caloriasAprox || 0} kcal
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-xs font-bold text-[#0B1929] line-clamp-1 group-hover:text-[var(--brand-primary)] transition-colors">
                      {item.nombre || item.titulo}
                    </div>
                    <div className="text-[10px] text-[#6B7A8D] mt-0.5 uppercase tracking-wider font-semibold">
                      {item.categoria}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className="px-6 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex justify-end modal-safe-footer">
              <button
                type="button"
                onClick={() => setPhotoCatalogModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[#6B7A8D] hover:bg-gray-100 transition-colors"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Editor de Rutina a Pantalla Completa (Master-Detail) ── */}
      {showRutinaModal && (
        <div className="fixed inset-0 z-[100] bg-white md:bg-[#F8FAFC] flex flex-col overflow-y-auto animate-in fade-in duration-150">
          {/* Top Sticky Bar */}
          <div className="sticky top-0 z-30 bg-white border-b border-[#E2E8F0] px-4 md:px-8 py-3 flex items-center justify-between gap-3 shadow-2xs modal-safe-sticky-top">
            <div className="flex items-center gap-2.5 min-w-0">
              <button 
                type="button"
                onClick={() => { setShowRutinaModal(false); setActiveAltSlot(null); }}
                className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#6B7A8D] hover:text-[#0B1929] transition-colors py-1.5 px-2.5 sm:px-3 rounded-xl hover:bg-gray-100 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Volver</span>
              </button>
              <span className="text-[#CBD5E1] hidden sm:inline">|</span>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[#0B1929] truncate">
                  {editRutina ? `Editar: ${editRutina.nombre?.split('|')?.slice(1)?.join('|') || editRutina.nombre}` : "Nueva Rutina de Entrenamiento"}
                </h2>
                <div className="text-[11px] text-[#6B7A8D] hidden sm:block truncate">
                  {isTemplateMode
                    ? `Taller de Plantilla · ${tplMeta.nombre || "Sin nombre"}`
                    : `${selected?.nombre} • ${cicloSel?.nombre?.split('|')?.[0] || 'Plan'}`}
                </div>
              </div>
            </div>

            {/* Quick stats in Sticky Bar */}
            <div className="hidden md:flex items-center gap-2 text-xs font-semibold text-[#6B7A8D]">
              <span className="px-3 py-1 bg-[#F0F4FA] rounded-xl text-[#0B1929] font-bold">
                {rutinaForm.ejercicios.length} ejercicios programados
              </span>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button 
                type="button"
                onClick={() => { setShowRutinaModal(false); setActiveAltSlot(null); }}
                className="hidden sm:inline-flex px-3.5 py-2 rounded-xl border border-[#E2E8F0] text-xs sm:text-sm font-semibold text-[#6B7A8D] hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button 
                type="button"
                onClick={saveRutina} 
                disabled={saving}
                className="w-9 h-9 sm:w-auto px-0 sm:px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity shadow-sm disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                title={saving ? "Guardando…" : "Guardar rutina"}
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Save className="w-4 h-4 shrink-0" />
                )}
                <span className="hidden sm:inline">{saving ? "Guardando…" : "Guardar rutina"}</span>
              </button>
            </div>
          </div>

          {/* Main Content Area: 2-Column Split on Desktop */}
          <div className="max-w-7xl w-full mx-auto px-0 py-0 md:py-2 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-6 items-start">

            {/* Left Column (Sticky on Desktop): Configuración + Catálogo de Ejercicios */}
            <div className="lg:col-span-5 lg:sticky lg:top-20 flex flex-col gap-0 lg:gap-5">
              {/* Card 1: Configuración de la Rutina */}
              <div className="bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] p-4 sm:p-5 shadow-none md:shadow-sm">
                <h3 className="text-sm font-bold text-[#0B1929] uppercase tracking-wider mb-4 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[var(--brand-primary)]" />
                  Programación de la Rutina
                </h3>

                {!editRutina && !isTemplateMode && historialRutinas.length > 0 && !isEstandar && (
                  <div className="mb-5 pb-5 border-b border-[#F0F4FA]">
                    <div className="text-xs font-semibold text-[#6B7A8D] mb-1.5 uppercase tracking-wider">Importar desde Historial</div>
                    <CustomSelect
                      value=""
                      onChange={onSelectHistorialRutina}
                      placeholder="-- Seleccionar rutina preexistente --"
                      options={historialRutinasOptions}
                    />
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-2">Día(s) de la semana asignado(s)</label>
                    <div className="flex flex-wrap gap-1.5">
                      {["LUN","MAR","MIE","JUE","VIE","SAB","DOM"].map(d => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setRutinaForm(p => {
                              if (editRutina) return { ...p, diasSeleccionados: [d] };
                              const current = p.diasSeleccionados || [];
                              const isSelected = current.includes(d);
                              if (isSelected) {
                                return { ...p, diasSeleccionados: current.filter(x => x !== d) };
                              }
                              if (isEstandar) {
                                const remaining = Math.max(0, 3 - rutinas.length);
                                if (current.length >= remaining) {
                                  openPaywall("rutinas");
                                  return p;
                                }
                              }
                              return { ...p, diasSeleccionados: [...current, d] };
                            });
                          }}
                          className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                            rutinaForm.diasSeleccionados?.includes(d) 
                              ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm' 
                              : 'bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-gray-50'
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Título de la Rutina</label>
                    <input 
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)] transition-colors" 
                      value={rutinaForm.tituloPersonalizado || ""} 
                      onChange={e => setRutinaForm(p => ({ ...p, tituloPersonalizado: e.target.value }))} 
                      placeholder="Ej. Torso Pesado, Pierna / Glúteo, Empuje..." 
                    />
                  </div>

                  {!isTemplateMode && (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider flex items-center gap-1.5">
                          <Footprints className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          Meta de pasos diarios
                        </label>
                        {evalCycleStepGoal && (
                          <span className="text-[10px] font-bold text-[#6B7A8D] bg-[#F0F4FA] px-2 py-0.5 rounded-full flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" />
                            Evaluación activa
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min="1000"
                        max="100000"
                        step="500"
                        disabled={Boolean(evalCycleStepGoal) || isReadOnly}
                        value={evalCycleStepGoal ? String(evalCycleStepGoal) : routineStepGoalDraft}
                        onChange={(e) => setRoutineStepGoalDraft(e.target.value)}
                        onBlur={() => saveCycleRoutineStepGoal(routineStepGoalDraft)}
                        placeholder={`Ej. ${DEFAULT_STEP_GOAL}`}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm transition-colors ${
                          evalCycleStepGoal || isReadOnly
                            ? "border-[#E2E8F0] bg-[#F1F5F9] text-[#64748B] font-semibold cursor-not-allowed"
                            : "border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-[#0B1929] font-semibold focus:outline-none focus:border-[var(--brand-primary)]"
                        }`}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Card 2: Selector del Catálogo */}
              <div ref={catalogRef} className={`bg-white rounded-none md:rounded-2xl border-0 md:border p-4 sm:p-5 shadow-none md:shadow-sm transition-all ${activeAltSlot !== null ? 'border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/20' : 'border-[#E2E8F0]'}`}>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="text-sm font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-2">
                    <Dumbbell className="w-4 h-4 text-[var(--brand-primary)]" />
                    Catálogo de Ejercicios
                  </h3>
                  {activeAltSlot !== null && rutinaForm.ejercicios[activeAltSlot] && (
                    <button
                      type="button"
                      onClick={() => setActiveAltSlot(null)}
                      className="text-[11px] font-bold text-red-500 hover:text-red-700 px-2 py-0.5 rounded-lg bg-red-50"
                    >
                      Cancelar alternativa
                    </button>
                  )}
                </div>
                {activeAltSlot !== null && rutinaForm.ejercicios[activeAltSlot] ? (
                  <div className="mb-3 p-2.5 rounded-xl bg-[var(--brand-secondary)] border border-[var(--brand-primary)]/30 text-xs font-semibold text-[#0B1929] flex items-center justify-between gap-2">
                    <span>Elige del catálogo la alternativa para: <strong className="text-[var(--brand-primary)]">{rutinaForm.ejercicios[activeAltSlot].nombre}</strong></span>
                  </div>
                ) : (
                  <p className="text-xs text-[#6B7A8D] mb-3.5">Haz clic en un ejercicio para añadirlo a la rutina</p>
                )}
                <EjercicioSelector biblioteca={biblioteca} onSelect={addEj} selected={rutinaForm.ejercicios}/>
              </div>
            </div>

            {/* Right Column: Ejercicios Programados & Alternativas */}
            <div className="lg:col-span-7 bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] p-4 sm:p-6 shadow-none md:shadow-sm">
              {(() => {
                const needsMarkForItem = (it) =>
                  Boolean(lookupExerciseHistory(patientHistoryMarks, it)) && !it?._historyApplied && !hasItemCompleteTargets(it);
                const matchedHistoryCount = rutinaForm.ejercicios.filter((ejItem) =>
                  needsMarkForItem(ejItem) ||
                  (ejItem.alternativas || []).some((altItem) => needsMarkForItem(altItem))
                ).length;
                const hasIncompleteTargets = rutinaForm.ejercicios.some((ejItem) =>
                  !hasItemCompleteTargets(ejItem) ||
                  (ejItem.alternativas || []).some((altItem) => !hasItemCompleteTargets(altItem))
                );
                const sessionVol = computeWeeklyMuscleVolume([{ ejercicios: rutinaForm.ejercicios }]);
                return (
                  <div className="mb-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <h3 className="text-sm font-bold text-[#0B1929] uppercase tracking-wider">
                          Ejercicios Asignados ({rutinaForm.ejercicios.length})
                        </h3>
                        <p className="text-xs text-[#6B7A8D] mt-0.5">Arrastra para reordenar, abre &ldquo;Por serie&rdquo; si varía cada serie o pulsa (+) para alternativas</p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap justify-end">
                        {loadingPatientHistory && hasIncompleteTargets && matchedHistoryCount === 0 && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--brand-secondary)]/70 border border-[var(--brand-primary)]/20 text-[var(--brand-primary)] text-[11px] font-semibold">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Buscando mejores marcas...</span>
                          </span>
                        )}
                        {matchedHistoryCount > 0 && (
                          <button
                            type="button"
                            onClick={applyAllHistoryMarksToRoutine}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-secondary)] hover:bg-[var(--brand-primary)] border border-[var(--brand-primary)]/40 text-[var(--brand-primary)] hover:text-white text-xs font-bold transition-colors cursor-pointer shrink-0 shadow-2xs"
                            title="Rellenar peso y repeticiones con las mejores marcas históricas registradas por este paciente"
                          >
                            <Trophy className="w-3.5 h-3.5 shrink-0" />
                            <span>Importar mejores marcas ({matchedHistoryCount})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleAuditTrainingRoutine}
                          disabled={isAuditingTrainingDay || rutinaForm.ejercicios.length === 0}
                          className={`text-xs font-bold flex items-center gap-2 px-3.5 py-1.5 rounded-xl transition-all shadow-xs cursor-pointer shrink-0 ${
                            isEstandar
                              ? "bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200 hover:text-slate-900"
                              : "bg-purple-50 text-purple-700 border border-purple-200/80 hover:bg-purple-100 hover:text-purple-800 disabled:opacity-50"
                          }`}
                          title={isEstandar ? "Función exclusiva de FLUX Pro" : "Auditar únicamente esta sesión del día con IA Clínica"}
                        >
                          {isAuditingTrainingDay ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600" />
                              <span>Auditando sesión...</span>
                            </>
                          ) : (
                            <>
                              {isEstandar ? (
                                <Lock className="w-3.5 h-3.5 text-slate-500" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                              )}
                              <span>Auditar con IA</span>
                              {isEstandar && (
                                <span className="text-[9px] bg-slate-200 text-slate-700 border border-slate-300 px-1.5 py-0.5 rounded-full font-black ml-0.5">
                                  PRO
                                </span>
                              )}
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    {rutinaForm.ejercicios.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1.5 px-2.5 py-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                        <span className="text-[11px] font-bold text-[#0B1929] mr-1">
                          Sesión: {sessionVol.totalEffectiveSets} series efectivas
                          {sessionVol.totalWarmupSets > 0 ? ` (+${sessionVol.totalWarmupSets} calent.)` : ""}
                        </span>
                        {sessionVol.muscleList.map((m) => (
                          <span key={m.id} className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0] text-[#475569]">
                            {m.label} <strong className="text-[var(--brand-primary)]">{m.sets}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                    {trainingDayAuditResult && (
                      <div className={`p-3.5 sm:p-4 rounded-2xl border transition-all animate-in fade-in ${
                        trainingDayAuditResult.estado === "critico"
                          ? "bg-rose-50/80 border-rose-200/90 text-rose-950"
                          : trainingDayAuditResult.estado === "advertencia"
                          ? "bg-amber-50/80 border-amber-200/90 text-amber-950"
                          : "bg-indigo-50/70 border-indigo-200/80 text-indigo-950"
                      }`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {trainingDayAuditResult.estado === "aprobado" ? (
                              <div className="p-1.5 rounded-xl bg-indigo-100/80 text-indigo-700 shrink-0 mt-0.5">
                                <Sparkles className="w-4 h-4" />
                              </div>
                            ) : (
                              <div className={`p-1.5 rounded-xl shrink-0 mt-0.5 ${
                                trainingDayAuditResult.estado === "critico"
                                  ? "bg-rose-100/80 text-rose-700"
                                  : "bg-amber-100/80 text-amber-700"
                              }`}>
                                <AlertCircle className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-black uppercase tracking-wider text-indigo-950">
                                  Dictamen de Auditoría de la Sesión (IA FLUX)
                                </span>
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${
                                  trainingDayAuditResult.estado === "aprobado"
                                    ? "bg-emerald-100 text-emerald-800 border border-emerald-200/60"
                                    : trainingDayAuditResult.estado === "critico"
                                    ? "bg-rose-100 text-rose-800 border border-rose-200/60"
                                    : "bg-amber-100 text-amber-800 border border-amber-200/60"
                                }`}>
                                  {trainingDayAuditResult.estado === "aprobado"
                                    ? "Alineado"
                                    : trainingDayAuditResult.estado === "critico"
                                    ? "Alerta Biomecánica"
                                    : "Con Observaciones"}
                                </span>
                                {trainingDayAuditResult.seriesEfectivasTotal != null && (
                                  <span className="text-xs font-semibold text-[#475569]">
                                    Total: <strong className="text-[#0B1929]">{trainingDayAuditResult.seriesEfectivasTotal} ser. ef.</strong>
                                    {trainingDayAuditResult.seriesCalentamientoTotal > 0 ? ` (+${trainingDayAuditResult.seriesCalentamientoTotal} cal.)` : ""}
                                    {trainingDayAuditResult.patronResumen ? ` · ${trainingDayAuditResult.patronResumen}` : ""}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#334155] leading-relaxed">
                                {trainingDayAuditResult.dictamenGeneral}
                              </p>
                              {Array.isArray(trainingDayAuditResult.recomendaciones) && trainingDayAuditResult.recomendaciones.length > 0 && (
                                <ul className="text-[11px] text-[#475569] list-disc list-inside mt-1 space-y-0.5">
                                  {trainingDayAuditResult.recomendaciones.map((rec, rIdx) => (
                                    <li key={rIdx}>{rec}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={clearTrainingAudit}
                            className="text-[#94A3B8] hover:text-[#0B1929] p-1 rounded-lg hover:bg-white/60 transition-colors cursor-pointer shrink-0 focus:outline-none"
                            title="Cerrar dictamen"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {rutinaForm.ejercicios.length === 0 ? (
                <div className="text-center py-12 border-2 border-dashed border-[#E2E8F0] rounded-2xl bg-gray-50/50">
                  <Dumbbell className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
                  <p className="text-sm font-semibold text-[#0B1929]">No hay ejercicios seleccionados</p>
                  <p className="text-xs text-[#6B7A8D]">Utiliza el catálogo de ejercicios para armar la sesión</p>
                </div>
              ) : (
                <div className="mt-3">
                  <div className="hidden sm:grid grid-cols-[24px_40px_1fr_60px_64px_88px_100px] gap-1.5 mb-2 items-center border border-transparent px-2.5 sm:px-2">
                    <span/><span/><span className="text-[11px] text-[#6B7A8D] font-bold uppercase tracking-wider">EJERCICIO</span>
                    <span className="text-[11px] text-[#6B7A8D] font-bold uppercase tracking-wider text-center">SERIES</span>
                    <span className="text-[11px] text-[#6B7A8D] font-bold uppercase tracking-wider text-center">REPS</span>
                    <span className="text-[11px] text-[#6B7A8D] font-bold uppercase tracking-wider text-center">PESO</span>
                    <span/>
                  </div>
                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEndEjercicios}>
                      <SortableContext items={rutinaForm.ejercicios.map(e => String(e._dndId))} strategy={verticalListSortingStrategy}>
                        {(() => {
                          const supersetMeta = computeSupersetMetadata(rutinaForm.ejercicios);

                          const renderExerciseToolPanels = ({
                            item,
                            exIdx,
                            altIdx = null,
                            ssMeta = null,
                            showLeftPad = true,
                            parentFallback = null,
                          }) => {
                            const isAlt = altIdx !== null && altIdx !== undefined;
                            const hMark = lookupExerciseHistory(patientHistoryMarks, item);
                            const u = item.unidad || parentFallback?.unidad || "kg";
                            const wLbl = hMark?.bestWeightKg != null && hMark.bestWeightKg > 0 ? `${convertWeightToInput(hMark.bestWeightKg, u)} ${u}` : null;
                            const rLbl = hMark?.bestReps != null ? `${hMark.bestReps} reps` : null;
                            const markSummaryLabel = [wLbl, rLbl].filter(Boolean).join(" × ");
                            const isPerSeriesOpen = Array.isArray(item.seriesForm) && item.seriesForm.length > 0;
                            const visualLabels = isPerSeriesOpen ? getSeriesVisualLabels(item, item.seriesForm.length) : [];
                            const hasOptValues = Boolean(
                              (item.descanso_seg && parseInt(item.descanso_seg, 10) > 0) ||
                              (item.rir_objetivo && String(item.rir_objetivo).trim()) ||
                              (item.nota_tecnica && String(item.nota_tecnica).trim())
                            );
                            const indentPanelCls = showLeftPad ? "sm:ml-[76px]" : "sm:ml-[34px]";
                            const indentSubbarCls = showLeftPad
                              ? (isPerSeriesOpen
                                ? "mt-2 pt-2 border-t border-[#F1F5F9] sm:ml-[76px]"
                                : "mt-2 pt-1.5 border-t border-[#F1F5F9] sm:border-t-0 sm:pt-0 sm:ml-[76px]")
                              : "mt-1.5 pt-1.5 border-t border-[#E2E8F0]/70 sm:ml-[34px]";
                            const updateField = (field, val) =>
                              isAlt ? updAlt(exIdx, altIdx, field, val) : updEj(exIdx, field, val);
                            const handleToggleUnit = () =>
                              isAlt ? toggleUnidadAlt(exIdx, altIdx) : toggleUnidad(exIdx);
                            const rowInputDensityCls = isAlt ? "py-1 text-[12px]" : "py-1.5 text-[13px]";

                            return (
                              <>
                                {/* DESGLOSE POR SERIE INTEGRADO EN LA MISMA CUADRÍCULA QUE EL MODO SIMPLE */}
                                {isPerSeriesOpen && (
                                  <div className="mt-2 space-y-1.5">
                                    <div className={`${indentPanelCls} border-t ${isAlt ? "border-[#E2E8F0]/70" : "border-[#F1F5F9]"} pt-0.5`} />
                                    <div
                                      className={`grid gap-1.5 sm:hidden text-[10px] font-semibold text-[#6B7A8D] uppercase ${
                                        isAlt ? "grid-cols-[28px_minmax(0,1fr)_52px_76px]" : "grid-cols-[28px_minmax(0,1fr)_52px_76px_24px]"
                                      }`}
                                    >
                                      <span className="text-center">#</span>
                                      <span>Tipo</span>
                                      <span className="text-center">Reps</span>
                                      <span className="text-center">Peso</span>
                                      {!isAlt && <span />}
                                    </div>

                                    {item.seriesForm.map((sf, si) => {
                                      const curType = normalizeSeriesType(sf.tipo);
                                      const typeCfg = SERIES_TYPES[curType] || SERIES_TYPES.normal;
                                      const vLbl = visualLabels[si] || { label: String(si + 1) };
                                      const tagCls =
                                        curType === "warmup"
                                          ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                                          : curType === "dropset"
                                          ? "bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100"
                                          : curType === "failure"
                                          ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100"
                                          : "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]";
                                      const numBadgeCls =
                                        curType === "warmup"
                                          ? "text-amber-700 bg-amber-100/70"
                                          : curType === "dropset"
                                          ? "text-purple-700 bg-purple-100/70"
                                          : curType === "failure"
                                          ? "text-rose-700 bg-rose-100/70"
                                          : "text-[#475569] bg-[#F1F5F9]";
                                      const rowGridCls = isAlt
                                        ? "grid-cols-[28px_minmax(0,1fr)_52px_76px] sm:grid-cols-[28px_1fr_64px_88px_100px]"
                                        : "grid-cols-[28px_minmax(0,1fr)_52px_76px_24px] sm:grid-cols-[24px_40px_1fr_60px_64px_88px_100px]";
                                      const numBadgeEl = (
                                        <span className={`inline-flex items-center justify-center min-w-[28px] px-1.5 py-1 rounded-lg text-[11px] font-mono font-extrabold shrink-0 ${numBadgeCls}`}>
                                          #{vLbl.label}
                                        </span>
                                      );
                                      const typeBtnEl = (
                                        <button
                                          type="button"
                                          onClick={() => toggleSeriesType(exIdx, si, altIdx)}
                                          className={`px-2.5 ${rowInputDensityCls} rounded-lg border text-[11px] font-semibold inline-flex items-center justify-between gap-1 cursor-pointer transition-colors w-full sm:max-w-[200px] focus:outline-none ${tagCls}`}
                                          title="Pulsa para cambiar tipo (Normal → Calentamiento → Drop Set → Al fallo)"
                                        >
                                          <span className="truncate sm:hidden">{typeCfg.badge || "Normal"}</span>
                                          <span className="hidden sm:inline truncate">{curType === "normal" ? "Serie normal" : typeCfg.badge}</span>
                                          <ChevronDown className="w-3 h-3 opacity-55 shrink-0" />
                                        </button>
                                      );
                                      return (
                                        <div key={si} className={`grid ${rowGridCls} gap-1.5 items-center`}>
                                          {isAlt ? (
                                            <>
                                              <span className="hidden sm:block" />
                                              <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 min-w-0">
                                                {numBadgeEl}
                                                {typeBtnEl}
                                              </div>
                                            </>
                                          ) : (
                                            <>
                                              <span className="hidden sm:block" />
                                              <span className="hidden sm:block" />
                                              <div className="order-2 sm:order-none min-w-0">
                                                {typeBtnEl}
                                              </div>
                                              <div className="order-1 sm:order-none flex justify-center">
                                                {numBadgeEl}
                                              </div>
                                            </>
                                          )}
                                          <input
                                            type="number"
                                            min="1"
                                            value={sf.reps}
                                            onChange={(ev) => updSerieField(exIdx, si, "reps", ev.target.value, altIdx)}
                                            placeholder="-"
                                            title={`Reps Serie ${si + 1}`}
                                            className={`order-3 sm:order-none w-full px-1.5 ${rowInputDensityCls} rounded-lg border border-[#E2E8F0] bg-white font-semibold text-center focus:outline-none focus:border-[var(--brand-primary)]`}
                                          />
                                          <div className="order-4 sm:order-none relative w-full">
                                            <input
                                              type="text"
                                              inputMode="decimal"
                                              value={sf.peso}
                                              onChange={(ev) => updSerieField(exIdx, si, "peso", ev.target.value, altIdx)}
                                              placeholder="-"
                                              title={`Peso Serie ${si + 1} (${u})`}
                                              className={`w-full pl-1.5 pr-6 ${rowInputDensityCls} rounded-lg border border-[#E2E8F0] bg-white font-semibold text-center focus:outline-none focus:border-[var(--brand-primary)]`}
                                            />
                                            <button
                                              type="button"
                                              onClick={handleToggleUnit}
                                              className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-bold text-[#6B7A8D] uppercase hover:text-[var(--brand-primary)] cursor-pointer focus:outline-none"
                                              title="Cambiar unidad KG / LB"
                                            >
                                              {u}
                                            </button>
                                          </div>
                                          {isAlt ? (
                                            <span className="hidden sm:block" />
                                          ) : (
                                            <div className="order-5 sm:order-none flex items-center justify-center">
                                              {item.seriesForm.length > 1 ? (
                                                <button
                                                  type="button"
                                                  onClick={() => removeSerieRow(exIdx, si)}
                                                  className="p-1 rounded-md text-[#94A3B8] hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer focus:outline-none"
                                                  title={`Quitar serie #${vLbl.label}`}
                                                >
                                                  <X className="w-3.5 h-3.5" />
                                                </button>
                                              ) : null}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* SUB-BARRA COMPACTA (+ SERIE EN LA MISMA LÍNEA CUANDO ESTÁ DESPLEGADO) */}
                                <div className={`${indentSubbarCls} flex items-center justify-between flex-wrap gap-1.5`}>
                                  <div className="flex items-center flex-wrap gap-1.5">
                                    {hMark ? (
                                      !item._historyApplied && !hasItemCompleteTargets(item) && (
                                        <button
                                          type="button"
                                          onClick={() => applyHistoryMarksToExercise(exIdx, altIdx)}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer bg-[var(--brand-secondary)] text-[var(--brand-primary)] border-[var(--brand-primary)]/35 hover:bg-[var(--brand-primary)] hover:text-white focus:outline-none"
                                          title="Importar la mejor marca histórica registrada por este paciente en este ejercicio"
                                        >
                                          <Trophy className="w-3 h-3 shrink-0" />
                                          <span>
                                            {markSummaryLabel
                                              ? `Marca: ${markSummaryLabel}`
                                              : "Importar mejor marca"}
                                          </span>
                                        </button>
                                      )
                                    ) : !isAlt && !loadingPatientHistory && !hasItemCompleteTargets(item) ? (
                                      <span className="text-[10px] text-[#94A3B8] font-normal">Sin marcas previas</span>
                                    ) : null}
                                  </div>
                                  <div className="flex items-center flex-wrap gap-1.5 justify-end ml-auto">
                                    <button
                                      type="button"
                                      onClick={() => toggleExerciseOptions(exIdx, altIdx)}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer focus:outline-none ${
                                        item._showOptions || hasOptValues
                                          ? "bg-[var(--brand-secondary)] text-[var(--brand-primary)] border-[var(--brand-primary)]/30"
                                          : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:text-[var(--brand-primary)]"
                                      }`}
                                      title={
                                        isAlt
                                          ? "Descanso, RIR o nota técnica específica para esta alternativa (si se deja vacío hereda del principal)"
                                          : "Opcional: Descanso, RIR objetivo o nota técnica"
                                      }
                                    >
                                      <SlidersHorizontal className="w-2.5 h-2.5 shrink-0" />
                                      <span>
                                        {hasOptValues
                                          ? [
                                              item.descanso_seg ? formatRestLabel(item.descanso_seg) : "",
                                              item.rir_objetivo ? `RIR ${item.rir_objetivo}` : "",
                                              item.nota_tecnica ? "Nota" : "",
                                            ].filter(Boolean).join(" · ")
                                          : "+ Descanso / RIR / Nota"}
                                      </span>
                                    </button>
                                    {!isAlt && ssMeta?.isMember && ssMeta.blockSize >= 3 && (
                                      <button
                                        type="button"
                                        onClick={() => detachFromSuperset(exIdx)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-white text-[#64748B] border-[#E2E8F0] hover:text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer focus:outline-none"
                                        title={`Sacar ${ssMeta.codeLabel} de ${ssMeta.blockTitle}`}
                                      >
                                        <Unlink2 className="w-2.5 h-2.5 shrink-0" />
                                        <span>Salir del bloque</span>
                                      </button>
                                    )}
                                    {isPerSeriesOpen && !isAlt && (
                                      item.seriesForm.length < 12 ? (
                                        <button
                                          type="button"
                                          onClick={() => addSerieRow(exIdx)}
                                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F8FAFC] hover:bg-[var(--brand-secondary)] border border-[#E2E8F0] hover:border-[var(--brand-primary)]/40 text-[10px] font-bold text-[#0B1929] hover:text-[var(--brand-primary)] cursor-pointer transition-colors focus:outline-none"
                                          title="Añadir otra serie al ejercicio"
                                        >
                                          <Plus className="w-3 h-3 text-[var(--brand-primary)] shrink-0" />
                                          <span>Serie</span>
                                        </button>
                                      ) : (
                                        <span className="text-[10px] text-[#94A3B8]">Máx. 12</span>
                                      )
                                    )}
                                  </div>
                                </div>

                                {/* OPCIONALES: DESCANSO, RIR Y NOTA TÉCNICA */}
                                {item._showOptions && (
                                  <div className={`mt-2 ${indentPanelCls} p-2.5 rounded-xl bg-white border border-[#E2E8F0] grid grid-cols-2 sm:grid-cols-12 gap-2 items-end`}>
                                    <div className="col-span-1 sm:col-span-3">
                                      <label className="text-[10px] font-bold text-[#6B7A8D] uppercase flex items-center gap-1 mb-1">
                                        <Timer className="w-3 h-3 text-[var(--brand-primary)]" /> Descanso (seg)
                                      </label>
                                      <input
                                        type="number"
                                        min="10"
                                        max="600"
                                        value={item.descanso_seg || ""}
                                        onChange={(ev) => updateField("descanso_seg", ev.target.value)}
                                        placeholder={isAlt && parentFallback?.descanso_seg ? `Hereda: ${parentFallback.descanso_seg}s` : "Ej. 90"}
                                        className="w-full px-2 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold focus:outline-none focus:border-[var(--brand-primary)]"
                                      />
                                    </div>
                                    <div className="col-span-1 sm:col-span-3">
                                      <label className="text-[10px] font-bold text-[#6B7A8D] uppercase block mb-1">RIR Objetivo</label>
                                      <input
                                        type="text"
                                        maxLength={12}
                                        value={item.rir_objetivo || ""}
                                        onChange={(ev) => updateField("rir_objetivo", ev.target.value)}
                                        placeholder={isAlt && parentFallback?.rir_objetivo ? `Hereda: ${parentFallback.rir_objetivo}` : "Ej. 1-2"}
                                        className="w-full px-2 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold focus:outline-none focus:border-[var(--brand-primary)]"
                                      />
                                    </div>
                                    <div className="col-span-2 sm:col-span-6">
                                      <label className="text-[10px] font-bold text-[#6B7A8D] uppercase block mb-1">Nota técnica / Cue</label>
                                      <input
                                        type="text"
                                        maxLength={140}
                                        value={item.nota_tecnica || ""}
                                        onChange={(ev) => updateField("nota_tecnica", ev.target.value)}
                                        placeholder={isAlt && parentFallback?.nota_tecnica ? "Opcional (hereda nota del principal)" : "Ej. Pausa 1s abajo, control excéntrico"}
                                        className="w-full px-2 py-1 rounded-lg border border-[#E2E8F0] text-xs font-medium focus:outline-none focus:border-[var(--brand-primary)]"
                                      />
                                    </div>
                                  </div>
                                )}

                                {/* EVALUACIÓN CLÍNICA / BIOMECÁNICA IA DEL EJERCICIO (ESPEJO DE NUTRICIÓN) */}
                                {!isAlt && item._evaluacionClinica && renderClinicalEvalCard(item._evaluacionClinica, {
                                  onDismiss: () => dismissExerciseAuditNote(exIdx),
                                  className: `mt-2 ${indentPanelCls}`,
                                })}
                              </>
                            );
                          };

                          return rutinaForm.ejercicios.map((e, i) => {
                            const isPerSeriesOpen = Array.isArray(e.seriesForm) && e.seriesForm.length > 0;
                            const ssMeta = supersetMeta[i] || {};
                            const nextSsMeta = supersetMeta[i + 1] || null;
                            const isSameBlockAsNext = Boolean(ssMeta.isMember && nextSsMeta?.isMember && ssMeta.groupCode === nextSsMeta.groupCode);
                            const isGapBetweenDistinctBlocks = Boolean(ssMeta.isMember && ssMeta.isEnd && nextSsMeta?.isMember && !isSameBlockAsNext);
                            const effSetsCount = countEffectiveSeries(e);
                            const totalSetsCount = parseInt(e.num_series, 10) || 4;
                            const warmSetsCount = Math.max(0, totalSetsCount - effSetsCount);

                            const cardShellCls = ssMeta.isMember
                              ? `bg-white border-x border-[var(--brand-primary)]/40 border-l-4 border-l-[var(--brand-primary)] sm:pl-2.5 ${
                                  ssMeta.isStart
                                    ? "border-t border-[var(--brand-primary)]/20 rounded-t-none"
                                    : "border-t border-dashed border-[#CBD5E1]/90 rounded-t-none"
                                } ${
                                  ssMeta.isEnd
                                    ? "border-b border-[var(--brand-primary)]/40 rounded-b-xl mb-0"
                                    : "border-b-0 rounded-b-none mb-0"
                                }`
                              : `bg-[#F8FAFC] sm:bg-white rounded-xl border border-[#E2E8F0] mb-0`;

                            return (
                            <SortableItem key={e._dndId} id={e._dndId}>
                              {({ dragHandle, isDragging }) => (
                                <div>
                                  {ssMeta.isStart && (
                                    <div className="mt-1 px-3 py-1.5 rounded-t-xl border border-b-0 border-[var(--brand-primary)]/40 border-l-4 border-l-[var(--brand-primary)] bg-[var(--brand-secondary)]/85 flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <Link2 className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--brand-primary)]">
                                          {ssMeta.blockTitle}
                                        </span>
                                        <span className="text-[10px] font-medium text-[#475569] hidden sm:inline truncate">
                                          · Alterna serie por serie ({ssMeta.blockCodesJoined})
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => ungroupSupersetBlock(ssMeta.groupCode)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/95 hover:bg-red-50 text-[#475569] hover:text-red-600 border border-[#E2E8F0] hover:border-red-200 text-[10px] font-bold transition-colors cursor-pointer shrink-0"
                                        title={`Desagrupar ${ssMeta.blockTitle}`}
                                      >
                                        <Unlink2 className="w-2.5 h-2.5 shrink-0" />
                                        <span>Desagrupar</span>
                                      </button>
                                    </div>
                                  )}
                                  <div className={`p-2.5 sm:p-2 ${cardShellCls} ${isDragging ? 'bg-white shadow-md z-10' : ''}`}>
                                  {/* MAIN EXERCISE */}
                                  <div className="grid grid-cols-[24px_40px_1fr_auto] sm:grid-cols-[24px_40px_1fr_60px_64px_88px_100px] gap-2 sm:gap-1.5 items-center">
                                    <div className="flex items-center justify-center">{dragHandle}</div>
                                    <div className="w-9 h-9 rounded-md overflow-hidden bg-white sm:bg-gray-50 border border-[#E2E8F0] flex items-center justify-center shrink-0">
                                      {e.gif_url ? (
                                        /\.(mp4|webm|mov)($|\?)/i.test(e.gif_url) ? (
                                          <video src={e.gif_url} autoPlay loop muted playsInline className="w-full h-full object-cover" />
                                        ) : (
                                          <img src={e.gif_url} alt="" className="w-full h-full object-cover"/>
                                        )
                                      ) : <Dumbbell className="w-[18px] h-[18px] text-[#6B7A8D]" />}
                                    </div>
                                    <div className={`text-[13px] font-semibold text-[#0B1929] leading-tight min-w-0 pr-1 ${isPerSeriesOpen ? "sm:col-span-4" : ""}`}>
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        {ssMeta.isMember && (
                                          <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-[var(--brand-secondary)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/30 text-[10px] font-mono font-extrabold shrink-0">
                                            {ssMeta.codeLabel}
                                          </span>
                                        )}
                                        <span className="truncate">{e.nombre}</span>
                                      </div>
                                      <div className="text-[10px] text-[#6B7A8D] font-normal mt-0.5 truncate">
                                        {GRUPO_LABELS[normalizeMuscleGroup(resolveCanonicalExercise(e).grupo_muscular)] || resolveCanonicalExercise(e).grupo_muscular || e.grupo_muscular}
                                        {warmSetsCount > 0 ? ` · ${effSetsCount} ef. / ${warmSetsCount} cal.` : ""}
                                      </div>
                                    </div>
                                  
                                  {!isPerSeriesOpen && (
                                    <div className="col-span-4 sm:col-span-3 sm:col-start-4 sm:row-start-1 grid grid-cols-3 gap-2 sm:grid-cols-[60px_64px_88px] sm:gap-1.5 mt-1.5 sm:mt-0 pt-2 sm:pt-0 border-t border-[#E2E8F0] sm:border-none">
                                      <div className="flex flex-col gap-0.5 sm:block">
                                        <span className="text-[10px] font-semibold text-[#6B7A8D] sm:hidden text-center w-full">SERIES</span>
                                        <input type="number" className="w-full px-1.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[13px] font-semibold text-center focus:outline-none focus:border-[var(--brand-primary)]" value={e.num_series} onChange={ev=>updEj(i,"num_series",ev.target.value)} placeholder="4" />
                                      </div>
                                      <div className="flex flex-col gap-0.5 sm:block">
                                        <span className="text-[10px] font-semibold text-[#6B7A8D] sm:hidden text-center w-full">REPS</span>
                                        <input
                                          type="number"
                                          className="w-full px-1.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[13px] font-semibold text-center focus:outline-none focus:border-[var(--brand-primary)]"
                                          value={e.reps_sugeridas}
                                          onChange={ev=>updEj(i,"reps_sugeridas",ev.target.value)}
                                          placeholder="10"
                                        />
                                      </div>
                                      <div className="flex flex-col gap-0.5 sm:block">
                                        <span className="text-[10px] font-semibold text-[#6B7A8D] sm:hidden text-center w-full">PESO</span>
                                        <div className="relative w-full">
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            className="w-full pl-1.5 pr-6 py-1.5 rounded-lg border border-[#E2E8F0] bg-white text-[13px] font-semibold text-center focus:outline-none focus:border-[var(--brand-primary)]"
                                            value={e.peso_sugerido||""}
                                            onChange={ev=>updEj(i,"peso_sugerido",ev.target.value)}
                                            placeholder="-"
                                          />
                                          <button type="button" onClick={() => toggleUnidad(i)} className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-bold text-[#6B7A8D] uppercase hover:text-[var(--brand-primary)] cursor-pointer focus:outline-none">{e.unidad || 'KG'}</button>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                            
                                  <div className="col-start-4 row-start-1 sm:col-start-7 sm:row-start-1 flex items-center justify-end gap-1 self-center">
                                    <button
                                      type="button"
                                      onClick={() => togglePerSeries(i)}
                                      className={`p-1.5 rounded-lg flex items-center justify-center transition-colors border-none cursor-pointer shrink-0 focus:outline-none ${
                                        isPerSeriesOpen
                                          ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                          : "bg-gray-100 text-[#6B7A8D] hover:bg-[var(--brand-secondary)] hover:text-[var(--brand-primary)]"
                                      }`}
                                      title={isPerSeriesOpen ? "Volver a peso/reps uniforme" : "Configurar reps y peso por serie (híbrido)"}
                                    >
                                      <ListOrdered className="w-[14px] h-[14px]" />
                                    </button>
                                    {(e.alternativas || []).length < 2 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextSlot = activeAltSlot === i ? null : i;
                                          setActiveAltSlot(nextSlot);
                                          if (nextSlot !== null && typeof window !== "undefined" && window.innerWidth < 1024) {
                                            catalogRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                                          }
                                        }}
                                        className={`p-1.5 rounded-lg flex items-center justify-center transition-colors border-none cursor-pointer shrink-0 focus:outline-none ${activeAltSlot === i ? 'bg-[var(--brand-primary)] text-white shadow-2xs' : 'bg-gray-100 text-[#6B7A8D] hover:bg-[var(--brand-secondary)] hover:text-[var(--brand-primary)]'}`}
                                        title="Añadir ejercicio alternativo"
                                      >
                                        <Plus className="w-[14px] h-[14px]" />
                                      </button>
                                    )}
                                    <button type="button" onClick={() => remEj(i)} className="bg-red-50 text-red-500 rounded-lg p-1.5 hover:bg-red-100 flex items-center justify-center transition-colors border-none cursor-pointer shrink-0 focus:outline-none" title="Eliminar ejercicio">
                                      <Trash2 className="w-[14px] h-[14px]" />
                                    </button>
                                  </div>
                                </div>

                                {renderExerciseToolPanels({ item: e, exIdx: i, altIdx: null, ssMeta, showLeftPad: true })}
                            
                                {/* ACTIVE ALT SLOT INDICATOR */}
                                {activeAltSlot === i && (
                                  <div className="mt-2 sm:ml-[76px] p-2.5 border-2 border-dashed border-[var(--brand-primary)] rounded-xl bg-[var(--brand-secondary)]/70 flex items-center justify-between gap-2">
                                    <div className="text-xs font-semibold text-[#0B1929]">
                                      Selecciona un ejercicio del catálogo para añadirlo como alternativa de <span className="text-[var(--brand-primary)]">{e.nombre}</span>
                                    </div>
                                    <button type="button" onClick={() => setActiveAltSlot(null)} className="text-[11px] font-bold text-[#6B7A8D] hover:text-[#0B1929] px-2 py-1 rounded bg-white border border-[#E2E8F0] shrink-0 focus:outline-none">
                                      Cancelar
                                    </button>
                                  </div>
                                )}
                            
                                {/* ALTERNATIVES (CON 100% PARIDAD: POR SERIE, MARCAS, %1RM, DESCANSO/RIR/NOTA) */}
                                {(e.alternativas || []).map((alt, altIdx) => {
                                  const isAltPerSeriesOpen = Array.isArray(alt.seriesForm) && alt.seriesForm.length > 0;
                                  const altResolved = resolveCanonicalExercise(alt);
                                  const altEffSets = countEffectiveSeries({ ...alt, num_series: totalSetsCount });
                                  const altWarmSets = Math.max(0, totalSetsCount - altEffSets);
                                  return (
                                    <div key={`alt-${altIdx}`} className="mt-2 ml-3 sm:ml-[76px] p-2 sm:p-2 bg-white sm:bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
                                      <div className="grid grid-cols-[28px_1fr_auto] sm:grid-cols-[28px_1fr_64px_88px_100px] gap-2 sm:gap-1.5 items-center">
                                        <div className="w-7 h-7 rounded-md overflow-hidden bg-gray-50 border border-[#E2E8F0] flex items-center justify-center shrink-0">
                                          {alt.gif_url ? (
                                            /\.(mp4|webm|mov)($|\?)/i.test(alt.gif_url) ? (
                                              <video src={alt.gif_url} autoPlay loop muted playsInline className="w-full h-full object-cover" />
                                            ) : (
                                              <img src={alt.gif_url} alt="" className="w-full h-full object-cover"/>
                                            )
                                          ) : <Dumbbell className="w-[14px] h-[14px] text-[#6B7A8D]" />}
                                        </div>
                                        <div className={`min-w-0 pr-1 ${isAltPerSeriesOpen ? "sm:col-span-3" : ""}`}>
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="px-1.5 py-0.5 bg-[var(--brand-secondary)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/30 rounded text-[9px] font-bold shrink-0">ALT {altIdx + 1}</span>
                                            <span className="text-[12px] font-semibold text-[#0B1929] leading-tight truncate">{alt.nombre}</span>
                                          </div>
                                          <div className="text-[10px] text-[#6B7A8D] font-normal mt-0.5 truncate">
                                            {GRUPO_LABELS[normalizeMuscleGroup(altResolved.grupo_muscular)] || altResolved.grupo_muscular || alt.grupo_muscular || ""}
                                            {altWarmSets > 0 ? ` · ${altEffSets} ef. / ${altWarmSets} cal.` : ""}
                                          </div>
                                        </div>
                                        
                                        {!isAltPerSeriesOpen && (
                                          <div className="col-span-3 sm:col-span-2 sm:col-start-3 sm:row-start-1 grid grid-cols-2 gap-2 sm:grid-cols-[64px_88px] sm:gap-1.5 mt-1 sm:mt-0 pt-1.5 sm:pt-0 border-t border-[#E2E8F0] sm:border-none">
                                            <div className="flex flex-col gap-0.5 sm:block">
                                              <span className="text-[10px] font-semibold text-[#6B7A8D] sm:hidden text-center w-full">REPS</span>
                                              <input
                                                type="number"
                                                className="w-full px-1.5 py-1 rounded-lg border border-[#E2E8F0] bg-white text-[12px] font-semibold text-center focus:outline-none focus:border-[var(--brand-primary)]"
                                                value={alt.reps_sugeridas}
                                                onChange={ev=>updAlt(i,altIdx,"reps_sugeridas",ev.target.value)}
                                                placeholder="10"
                                              />
                                            </div>
                                            <div className="flex flex-col gap-0.5 sm:block">
                                              <span className="text-[10px] font-semibold text-[#6B7A8D] sm:hidden text-center w-full">PESO</span>
                                              <div className="relative w-full">
                                                <input
                                                  type="text"
                                                  inputMode="decimal"
                                                  className="w-full pl-1.5 pr-6 py-1 rounded-lg border border-[#E2E8F0] bg-white text-[12px] font-semibold text-center focus:outline-none focus:border-[var(--brand-primary)]"
                                                  value={alt.peso_sugerido||""}
                                                  onChange={ev=>updAlt(i,altIdx,"peso_sugerido",ev.target.value)}
                                                  placeholder="-"
                                                />
                                                <button type="button" onClick={() => toggleUnidadAlt(i, altIdx)} className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-bold text-[#6B7A8D] uppercase hover:text-[var(--brand-primary)] cursor-pointer focus:outline-none">{alt.unidad || 'KG'}</button>
                                              </div>
                                            </div>
                                          </div>
                                        )}
                                
                                        <div className="col-start-3 row-start-1 sm:col-start-5 sm:row-start-1 flex items-center justify-end self-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => togglePerSeries(i, altIdx)}
                                            className={`p-1.5 rounded-lg flex items-center justify-center transition-colors border-none cursor-pointer shrink-0 focus:outline-none ${
                                              isAltPerSeriesOpen
                                                ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                                : "bg-gray-100 text-[#6B7A8D] hover:bg-[var(--brand-secondary)] hover:text-[var(--brand-primary)]"
                                            }`}
                                            title={isAltPerSeriesOpen ? "Volver a peso/reps uniforme" : "Configurar reps y peso por serie"}
                                          >
                                            <ListOrdered className="w-[14px] h-[14px]" />
                                          </button>
                                          <button type="button" onClick={() => promoteAlt(i, altIdx)} className="bg-amber-50 text-amber-600 rounded-lg p-1.5 hover:bg-amber-100 flex items-center justify-center transition-colors border-none cursor-pointer shrink-0 focus:outline-none" title="Promover a ejercicio principal">
                                            <ArrowUp className="w-[14px] h-[14px]" />
                                          </button>
                                          <button type="button" onClick={() => remAlt(i, altIdx)} className="bg-red-50 text-red-500 rounded-lg p-1.5 hover:bg-red-100 flex items-center justify-center transition-colors border-none cursor-pointer shrink-0 focus:outline-none" title="Quitar alternativa">
                                            <X className="w-[14px] h-[14px]" />
                                          </button>
                                        </div>
                                      </div>

                                      {renderExerciseToolPanels({ item: alt, exIdx: i, altIdx, showLeftPad: false, parentFallback: e })}
                                    </div>
                                  );
                                })}
                                  </div>
                                  {i < rutinaForm.ejercicios.length - 1 && !isSameBlockAsNext && (
                                    isGapBetweenDistinctBlocks ? (
                                      <div className="h-2.5" />
                                    ) : (
                                      <div className="relative flex items-center justify-center py-1.5">
                                        <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 border-t border-dashed border-[#E2E8F0]" />
                                        <button
                                          type="button"
                                          onClick={() => toggleSupersetWithNext(i)}
                                          className="relative z-10 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-[#E2E8F0] hover:border-[var(--brand-primary)]/50 text-[10px] font-bold text-[#64748B] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-secondary)]/55 transition-colors cursor-pointer shadow-2xs"
                                          title="Unir este ejercicio con el siguiente en una biserie"
                                        >
                                          <Link2 className="w-2.5 h-2.5 shrink-0" />
                                          <span>
                                            {ssMeta.isMember
                                              ? `Sumar siguiente a ${ssMeta.blockTitle}`
                                              : nextSsMeta?.isMember
                                              ? `Unir a ${nextSsMeta.blockTitle}`
                                              : "Unir en biserie"}
                                          </span>
                                        </button>
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                            </SortableItem>
                            );
                          });
                        })()}
                      </SortableContext>
                    </DndContext>
                </div>
              )}

            </div>

          </div>
        </div>
      )}

      {/* ── Se removió el FAB para PDF y se integró en la cabecera ── */}

      {/* ── Modal de recorte de foto ── */}
      {cropModal && (
        <div className="fixed inset-0 z-[200] bg-[#0B1929]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex justify-between items-center px-5 py-4 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-base font-bold text-[#0B1929]">Recortar foto de referencia</h3>
                <p className="text-xs text-[#6B7A8D] mt-0.5">Arrastra el cuadro para elegir qué parte verá el paciente</p>
              </div>
              <button onClick={() => { URL.revokeObjectURL(cropModal.objectUrl); setCropModal(null); }} className="text-[#6B7A8D] hover:text-[#0B1929] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cropper */}
            <div className="p-5 flex justify-center bg-[#F0F4FA]">
              <ReactCrop
                crop={crop}
                onChange={(c) => setCrop(c)}
                onComplete={(c) => setCompletedCrop(c)}
                aspect={1}
                minWidth={60}
                circularCrop={false}
              >
                <img
                  ref={imgCropRef}
                  src={cropModal.objectUrl}
                  alt="Recortar"
                  onLoad={onCropImageLoad}
                  className="max-h-[50vh] max-w-full object-contain rounded-lg"
                />
              </ReactCrop>
            </div>

            {/* Footer */}
            <div className="px-5 py-4 border-t border-[#E2E8F0] flex justify-end gap-3">
              <button
                onClick={() => { URL.revokeObjectURL(cropModal.objectUrl); setCropModal(null); }}
                className="px-4 py-2 rounded-xl border border-[#E2E8F0] text-[#6B7A8D] hover:bg-gray-50 font-medium text-sm transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={confirmCrop}
                disabled={!completedCrop || saving}
                className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold text-sm hover:opacity-90 transition-opacity disabled:opacity-40 flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirmar recorte
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal de Plantillas Maestro (Nutrición y Rutinas) ── */}
      {templateModal && !isTemplateMode && (
        <Suspense fallback={null}>
          <TemplatesManagerModal
            type={templateModal}
            currentData={
              templateModal === "nutri"
                ? {
                    macros: (macros?.calorias || Number(macros?.calorias) > 0)
                      ? macros
                      : (nutri?.calorias
                          ? nutri
                          : {
                              calorias: smartPrescription?.targetKcal || 0,
                              proteina: smartPrescription?.proteinG || 0,
                              carbohidratos: smartPrescription?.carbsG || 0,
                              grasas: smartPrescription?.fatsG || 0,
                            }),
                    dias
                  }
                : { rutinas }
            }
            hasExistingPlan={
              templateModal === "nutri"
                ? dias.length > 0
                : rutinas.filter((r) => (r.ejercicios || []).length > 0).length > 0
            }
            hasPatientMacros={Number(macros?.calorias || nutri?.calorias || 0) > 0}
            patientMacros={macros}
            cycleWeeks={parsedActiveCycle?.semanas || (cicloSel ? getCycleWeeks(cicloSel) : (planForm?.semanas || 4))}
            profileId={profileId || (typeof window !== "undefined" && localStorage.getItem("flux_profileId")) || selected?.nutriologo_id || selected?.auth_id}
            onApplyTemplate={
              templateModal === "nutri"
                ? handleApplyNutriTemplate
                : handleApplyRutinaTemplate
            }
            onOpenTemplateBuilder={(tplObj) => {
              if (!tplObj) return;
              setActiveTemplateEditor({ type: templateModal, template: tplObj });
            }}
            onClose={() => setTemplateModal(null)}
            setMsg={setMsg}
          />
        </Suspense>
      )}

      {/* ── Constructor Independiente de Plantilla (sin paciente asignado) ── */}
      {activeTemplateEditor && !isTemplateMode && (
        <div className="fixed inset-0 z-[120] bg-[#F8FAFC] overflow-y-auto animate-in fade-in duration-150">
          <div className="max-w-7xl mx-auto md:px-4 md:py-4">
            <ProgramarCliente
              key={activeTemplateEditor.template?.id || activeTemplateEditor.type}
              templateWorkspace={{
                type: activeTemplateEditor.type,
                template: activeTemplateEditor.template,
                onChangeTemplate: (updatedTpl) => {
                  const cid = resolvePlantillasCreatorId(
                    profileId || (typeof window !== "undefined" && localStorage.getItem("flux_profileId")) || selected?.nutriologo_id || selected?.auth_id
                  );
                  upsertUserTemplate({
                    type: activeTemplateEditor.type,
                    creatorId: cid,
                    profileId: cid,
                    template: updatedTpl,
                  });
                  setActiveTemplateEditor((prev) =>
                    prev && prev.template?.id === updatedTpl.id
                      ? { ...prev, template: updatedTpl }
                      : prev
                  );
                },
                onBack: () => setActiveTemplateEditor(null),
              }}
              biblioteca={biblioteca}
              setMsg={setMsg}
              profileId={profileId || (typeof window !== "undefined" && localStorage.getItem("flux_profileId")) || selected?.nutriologo_id || selected?.auth_id}
            />
          </div>
        </div>
      )}

      {/* ── Calculadora Metabólica y de Macronutrientes ── */}
      <MacroCalculatorModal
        isOpen={showMacroCalc}
        onClose={() => setShowMacroCalc(false)}
        cliente={selected}
        latestMetrica={cycleMetrica || latestMetrica}
        clinicalRec={clinicalRec}
        cicloNombre={cicloSel?.nombre || ""}
        onApplyMacros={handleApplyPrescribedMacros}
      />

      {/* ── Expediente Clínico Integral ── */}
      {showExpediente && selected && (
        <ExpedienteClinicoModal
          cliente={selected}
          isOpen={showExpediente}
          onClose={() => setShowExpediente(false)}
          onSaved={(savedRec, updatedClient) => {
            setClinicalRec(savedRec);
            if (updatedClient) {
              setSelected((prev) => ({ ...prev, ...updatedClient }));
            }
            setMsg(<div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-green-500" /> Expediente clínico guardado</div>);
          }}
        />
      )}

      {/* ── Progreso Histórico Plan a Plan a Pantalla Completa ── */}
      {showHistorico && selected && (
        <ProgresoHistoricoModal
          isOpen={showHistorico}
          onClose={() => setShowHistorico(false)}
          cliente={selected}
          ciclos={ciclos}
          brand={brand}
        />
      )}

      {/* ── Modal de Confirmación Estilizado ── */}
      <ConfirmModal
        isOpen={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={confirmDelete?.onConfirm}
        title={confirmDelete?.title}
        description={confirmDelete?.description}
        confirmText={confirmDelete?.confirmText || "Eliminar"}
        cancelText={confirmDelete?.cancelText || "Cancelar"}
        danger={confirmDelete?.danger ?? true}
        icon={confirmDelete?.icon || "trash"}
      />

      {/* ── Modal de Upgrade / Paywall FLUX Pro ── */}
      <UpgradeModal
        isOpen={paywallOpen}
        onClose={() => setPaywallOpen(false)}
        feature={paywallFeature}
        clienteData={selected}
        onNavigateMembresia={() => {
          setPaywallOpen(false);
          if (onBackToList) onBackToList();
          window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "membresia" } }));
        }}
        onSuccessPurchase={() => {
          setPaywallOpen(false);
          if (selected) {
            setSelected(prev => ({ ...prev, plan_tipo: "premium" }));
          }
        }}
      />
    </div>
  );
}

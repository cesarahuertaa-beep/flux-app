import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from "react";
import Model from "@phelian/react-body-highlighter";
import {
  dbPeek,
  dbGet,
  dbGetFresh,
  storageUpload,
  storageListFolder,
  storageDelete,
  extractStorageBucketAndPath,
  getValidToken,
} from "../../lib/supabase";
import {
  Activity, Scale, Ruler, BicepsFlexed, TrendingUp, TrendingDown,
  Minus, Lock, Camera, Image as ImageIcon, UploadCloud, Trash2, X,
  ChevronDown, ChevronLeft, ChevronRight, Layers, Sparkles, Filter,
  Stethoscope, Download, ArrowLeftRight, Check, Eye, Calendar,
  FileText, ArrowUp, ArrowDown, Flame, Target, Zap, CheckCircle2, HelpCircle, Award,
  Utensils, Moon, AlertCircle
} from "lucide-react";
import { parseFotos, compressImageIfNeeded, getCurrentCycleWeekInfo, downloadOrShareMedia } from "../../utils/helpers";
import { useBrand } from "../BrandContext";
import { EvolutionCharts } from "../ui/EvolutionCharts";
import { BeforeAfterComparator } from "../ui/BeforeAfterComparator";
import { MetricsSkeleton } from "../ui/Skeleton";
import { useBackButton } from "../../lib/backButtonHandler";
import { CachedImage, precacheMediaList } from "../../lib/mediaCache";
import { ConfirmModal, showFluxAlert } from "../ui/ConfirmModal";
import { ActionMenu } from "../ui/ActionMenu";
import UpgradeModal from "../ui/UpgradeModal";
import {
  enrichMetrica,
  linkMetricasToCiclos,
  getMetodoLabel,
  getGoalPresetInfo,
  getActivityFactorInfo
} from "../../lib/bodyComposition";
import { peekClinicalRecord } from "../../lib/clinicalRecord";
import { GRUPOS, normalizeMuscleGroup } from "../../lib/constants";
import { normalizeSeriesDetalle } from "../../utils/routineHelpers";
import { generateProgresoPDF } from "../../utils/pdf";

const Pasos = lazy(() => import("./Pasos"));

const EXACT_GROUPS = GRUPOS;

// ── Helpers ──
const fmtDate = (d) => {
  if (!d) return "";
  const raw = String(d).trim();
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? new Date(datePart + "T12:00:00") : new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("es-MX", { year: "numeric", month: "short", day: "numeric" });
};

const delta = (curr, prev, key) => {
  if (curr[key] == null || prev[key] == null || curr[key] === "" || prev[key] === "") return null;
  const d = parseFloat(curr[key]) - parseFloat(prev[key]);
  return d === 0 ? 0 : d;
};

const calcular1RM = (peso, reps) => {
  const p = parseFloat(peso), r = parseFloat(reps);
  if (!p || !r || p <= 0 || r <= 0) return null;
  if (r === 1) return p;
  return p * (1 + r / 30);
};

const normalizeGroup = (g) => {
  if (!g) return "otro";
  const norm = normalizeMuscleGroup(g);
  return EXACT_GROUPS.includes(norm) ? norm : "otro";
};

const RANKS = [
  { name: "Clase G", min: 0, color: "#94A3B8", level: 0 }, // Gris claro (Base)
  { name: "Clase F", min: 100, color: "#64748B", level: 1 }, // Gris oscuro
  { name: "Clase E", min: 300, color: "#4ADE80", level: 2 }, // Verde claro
  { name: "Clase D", min: 600, color: "#16A34A", level: 3 }, // Verde oscuro
  { name: "Clase C", min: 1000, color: "#60A5FA", level: 4 }, // Azul claro
  { name: "Clase B", min: 1500, color: "#2563EB", level: 5 }, // Azul oscuro
  { name: "Clase A", min: 2100, color: "#A855F7", level: 6 }, // Morado
  { name: "Clase S", min: 2800, color: "#FBBF24", level: 7 }, // Amarillo
  { name: "Clase SS", min: 3600, color: "#F97316", level: 8 }, // Naranja
  { name: "Clase SSS", min: 4500, color: "#EF4444", level: 9 } // Rojo
];

const MODEL_BODY_COLOR = "#94A3B8";
const MODEL_HIGHLIGHT_COLORS = RANKS.slice(1).map(r => r.color);

const MUSCLE_SVG_TO_GROUP = {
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

const parseLocalDayMs = (input) => {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return new Date(input.getFullYear(), input.getMonth(), input.getDate(), 12, 0, 0).getTime();
  }
  const raw = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const [y, m, d] = raw.slice(0, 10).split("-").map(Number);
    if (y && m && d) return new Date(y, m - 1, d, 12, 0, 0).getTime();
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0).getTime();
};

// Índice entero de semana calendario (lunes a domingo) continuo en el tiempo
const getCalendarWeekIndex = (input) => {
  const dayMs = parseLocalDayMs(input);
  if (dayMs == null) return null;
  const d = new Date(dayMs);
  const mondayOffset = (d.getDay() + 6) % 7; // lunes = 0 ... domingo = 6
  const mondayUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - mondayOffset);
  return Math.floor(mondayUtc / (7 * 86400000));
};

const isFemaleGender = (raw) => {
  if (!raw) return false;
  const s = String(raw).trim().toLowerCase();
  return s === "f" || s.startsWith("fem") || s.startsWith("muj");
};

const getRank = (xp) => {
  return [...RANKS].reverse().find(r => xp >= r.min) || RANKS[0];
};

const getNextRank = (xp) => {
  return RANKS.find(r => r.min > xp) || null;
};

const PHOTOS_PER_PAGE = 24;
const MAX_UPLOAD_BATCH = 12;
const UPLOAD_CONCURRENCY = 3;
const ALL_PROGRESO_VIEWS = ["metricas", "actividad", "muscular", "galeria"];

const readLocalPersonalPhotos = (cId) => {
  if (!cId || typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(`flux_personal_photos_${cId}`);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((u) => typeof u === "string" && u.trim() && !u.startsWith("blob:")))
    );
  } catch {
    return [];
  }
};

const formatLocalDateISO = (ts) => {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const makeRandomPhotoToken = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  }
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
};

export default function Progreso({
  cliente,
  isSelfManaged,
  isActive = true,
  requestedView = null,
  allowedViews = null,
  ultimoPeso = null,
  ultimaEstatura = null,
  sexoFallback = null,
  metaPasos = null,
}) {
  const permittedViews = useMemo(() => {
    if (Array.isArray(allowedViews) && allowedViews.length > 0) {
      const filtered = ALL_PROGRESO_VIEWS.filter((v) => allowedViews.includes(v));
      return filtered.length > 0 ? filtered : ALL_PROGRESO_VIEWS;
    }
    return ALL_PROGRESO_VIEWS;
  }, [allowedViews]);
  const defaultView = permittedViews[0] || "metricas";

  const _peekMetricas = cliente?.id ? dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc`) : null;
  const [metricas, setMetricas] = useState(() => Array.isArray(_peekMetricas) ? _peekMetricas.map(enrichMetrica) : []);
  const _peekCiclos = cliente?.id ? dbPeek(`ciclos?cliente_id=eq.${cliente.id}&order=created_at.desc`) : null;
  const [ciclos, setCiclos] = useState(() => Array.isArray(_peekCiclos) ? _peekCiclos : []);
  const [groupAvg, setGroupAvg] = useState({});
  const [loading, setLoading] = useState(() => _peekMetricas === null);
  const hasLoadedRef = useRef(_peekMetricas !== null);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const pendingRefreshRef = useRef(false);
  const brand = useBrand();
  const isEstandar = cliente && !cliente.nutriologo_id && cliente.plan_tipo !== 'premium' && cliente.objetivo !== 'Mi entrenamiento personal';
  const rawGender = cliente?.genero || (cliente?.id ? peekClinicalRecord(cliente.id)?.anamnesis?.genero : "");
  const currentBodyType = isFemaleGender(rawGender) ? 'female' : 'male';

  const [paywallOpen, setPaywallOpen] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState("metricas");
  const openPaywall = (feature = "metricas") => {
    setPaywallFeature(feature);
    setPaywallOpen(true);
  };
  
  const [viewState, setViewState] = useState(() => {
    const req = requestedView?.view;
    const initial =
      (req === "actividad" || req === "muscular" || req === "galeria" || req === "metricas") &&
      permittedViews.includes(req)
        ? req
        : defaultView;
    return { view: initial, nonce: requestedView?.nonce || 0 };
  }); // 'metricas' | 'actividad' | 'muscular' | 'galeria'

  const reqView = requestedView?.view;
  const isValidReqView =
    (reqView === "actividad" || reqView === "muscular" || reqView === "galeria" || reqView === "metricas") &&
    permittedViews.includes(reqView);
  const rawView =
    isValidReqView && requestedView?.nonce && requestedView.nonce > viewState.nonce
      ? reqView
      : viewState.view;
  const view = permittedViews.includes(rawView) ? rawView : defaultView;
  const setView = (nextView) => {
    if (!permittedViews.includes(nextView)) return;
    setViewState({ view: nextView, nonce: requestedView?.nonce || viewState.nonce });
  };
  const [kpiCompareMode, setKpiCompareMode] = useState('prev'); // 'prev' | 'initial'
  const [expandedPlans, setExpandedPlans] = useState({});
  const [showXpHelp, setShowXpHelp] = useState(false);
  const [selectedMuscle, setSelectedMuscle] = useState(null);
  const [galleryPage, setGalleryPage] = useState(1);
  const [personalPhotos, setPersonalPhotos] = useState(() => readLocalPersonalPhotos(cliente?.id));
  const [loadingPersonalPhotos, setLoadingPersonalPhotos] = useState(
    () => Boolean(cliente?.id) && readLocalPersonalPhotos(cliente?.id).length === 0
  );
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [uploadingPersonal, setUploadingPersonal] = useState(false);
  const [showAllMetrics, setShowAllMetrics] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState('todas'); // 'todas' | 'evaluaciones' | 'personales'
  const [showComparator, setShowComparator] = useState(false);
  const [comparatorBeforeIdx, setComparatorBeforeIdx] = useState(null);
  const [comparatorAfterIdx, setComparatorAfterIdx] = useState(null);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const fileInputRef = useRef(null);
  const touchStartXRef = useRef(null);
  const activeClientIdRef = useRef(cliente?.id || null);
  activeClientIdRef.current = cliente?.id || null;
  const prevClientIdRef = useRef(cliente?.id || null);
  const personalPhotosRef = useRef(personalPhotos);
  personalPhotosRef.current = personalPhotos;
  const indexWriteChainRef = useRef(Promise.resolve());

  const saveIndex = useCallback((urls, targetClientId) => {
    const cId = targetClientId || activeClientIdRef.current;
    if (!cId) return Promise.resolve([]);
    const cleanUrls = Array.from(
      new Set((urls || []).filter((u) => typeof u === "string" && u.trim() && !u.startsWith("blob:")))
    );
    const cacheKey = `flux_personal_photos_${cId}`;
    try {
      localStorage.setItem(cacheKey, JSON.stringify(cleanUrls));
    } catch {}
    precacheMediaList(cleanUrls).catch(() => {});

    const writeTask = indexWriteChainRef.current
      .catch(() => {})
      .then(async () => {
        const blob = new Blob([JSON.stringify(cleanUrls)], { type: "application/json" });
        const uploadedIndexUrl = await storageUpload(
          "progress-photos",
          `${cId}/personal/index.json`,
          blob,
          { upsert: true }
        );
        // Si se guardó en progress-photos, retirar cualquier índice público legado en logos
        if (uploadedIndexUrl && uploadedIndexUrl.includes("/progress-photos/")) {
          storageDelete("logos", `personal_photos_${cId}.json`).catch(() => {});
        }
        return cleanUrls;
      });

    indexWriteChainRef.current = writeTask;
    return writeTask;
  }, []);

  // Limpiar estado de galería inmediatamente al cambiar de rol/cuenta para evitar fugas entre perfiles
  useEffect(() => {
    const nextId = cliente?.id || null;
    if (prevClientIdRef.current !== nextId) {
      prevClientIdRef.current = nextId;
      const localNext = readLocalPersonalPhotos(nextId);
      personalPhotosRef.current = localNext;
      setPersonalPhotos(localNext);
      setLoadingPersonalPhotos(Boolean(nextId) && localNext.length === 0);
      setGalleryPage(1);
      setGalleryFilter("todas");
      setLightboxIndex(null);
      setShowComparator(false);
      setComparatorBeforeIdx(null);
      setComparatorAfterIdx(null);
      setConfirmDelete(null);
    }
  }, [cliente?.id]);

  const loadPersonalPhotos = useCallback(async () => {
    const targetClientId = cliente?.id;
    if (!targetClientId) {
      personalPhotosRef.current = [];
      setPersonalPhotos([]);
      setLoadingPersonalPhotos(false);
      return;
    }
    const cacheKey = `flux_personal_photos_${targetClientId}`;
    // 1. Cargar versión local del cliente actual al instante (0ms)
    const localSaved = readLocalPersonalPhotos(targetClientId);
    const activeBlobs = personalPhotosRef.current.filter((u) => typeof u === "string" && u.startsWith("blob:"));
    const initialList = [...localSaved, ...activeBlobs];
    personalPhotosRef.current = initialList;
    setPersonalPhotos(initialList);
    if (localSaved.length > 0) {
      setLoadingPersonalPhotos(false);
    } else {
      setLoadingPersonalPhotos(true);
    }

    try {
      const SUPA_URL = import.meta.env.VITE_SUPABASE_URL;
      const SUPA_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
      const token = getValidToken();
      const authHeaders = SUPA_KEY
        ? { apikey: SUPA_KEY, Authorization: `Bearer ${token || SUPA_KEY}` }
        : {};

      const ts = Date.now();
      const primaryIndexUrl = `${SUPA_URL}/storage/v1/object/public/progress-photos/${targetClientId}/personal/index.json?t=${ts}`;
      const fallbackLogoIndexUrl = `${SUPA_URL}/storage/v1/object/public/logos/progress-photos_${targetClientId}_personal_index.json?t=${ts}`;
      const legacyLogoIndexUrl = `${SUPA_URL}/storage/v1/object/public/logos/personal_photos_${targetClientId}.json?t=${ts}`;

      // Consultar las 3 rutas en paralelo para eliminar demoras de 1-2s por 404 secuenciales
      const [resPrimary, resFallback, resLegacy] = await Promise.all([
        fetch(primaryIndexUrl, { headers: authHeaders }).catch(() => null),
        fetch(fallbackLogoIndexUrl, { headers: authHeaders }).catch(() => null),
        fetch(legacyLogoIndexUrl, { headers: authHeaders }).catch(() => null),
      ]);

      if (activeClientIdRef.current !== targetClientId) return;

      const winnerRes =
        resPrimary?.ok
          ? { res: resPrimary, isLegacy: false }
          : resFallback?.ok
          ? { res: resFallback, isLegacy: false }
          : resLegacy?.ok
          ? { res: resLegacy, isLegacy: true }
          : null;

      if (winnerRes) {
        const urls = await winnerRes.res.json();
        const validUrls = Array.isArray(urls)
          ? Array.from(new Set(urls.filter((u) => typeof u === "string" && u.trim() && !u.startsWith("blob:"))))
          : [];
        if (activeClientIdRef.current !== targetClientId) return;
        const blobsNow = personalPhotosRef.current.filter((u) => typeof u === "string" && u.startsWith("blob:"));
        const merged = [...validUrls, ...blobsNow];
        personalPhotosRef.current = merged;
        setPersonalPhotos(merged);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(validUrls));
        } catch {}
        precacheMediaList(validUrls).catch(() => {});

        // Migrar índice legado público de logos hacia la carpeta personal del usuario
        if (winnerRes.isLegacy) {
          saveIndex(validUrls, targetClientId).catch(() => {});
        }
        return;
      }

      // Si ningún índice existió (400/404), recuperar posibles fotos huérfanas de la carpeta personal
      const folderFiles = await storageListFolder("progress-photos", `${targetClientId}/personal`).catch(() => []);
      if (activeClientIdRef.current !== targetClientId) return;
      const recoveredUrls = (Array.isArray(folderFiles) ? folderFiles : [])
        .filter(
          (f) =>
            f?.name &&
            f.name !== "index.json" &&
            f.name !== ".emptyFolderPlaceholder" &&
            /\.(jpe?g|png|webp|gif|heic|avif)$/i.test(f.name)
        )
        .map((f) => `${SUPA_URL}/storage/v1/object/public/progress-photos/${targetClientId}/personal/${encodeURIComponent(f.name)}`);

      if (recoveredUrls.length > 0) {
        const blobsNow = personalPhotosRef.current.filter((u) => typeof u === "string" && u.startsWith("blob:"));
        const merged = [...recoveredUrls, ...blobsNow];
        personalPhotosRef.current = merged;
        setPersonalPhotos(merged);
        saveIndex(recoveredUrls, targetClientId).catch(() => {});
      } else {
        const blobsNow = personalPhotosRef.current.filter((u) => typeof u === "string" && u.startsWith("blob:"));
        personalPhotosRef.current = blobsNow;
        setPersonalPhotos(blobsNow);
        try {
          localStorage.removeItem(cacheKey);
        } catch {}
      }
    } catch {
      console.warn("Sin conexión o error cargando fotos personales, usando versión local.");
    } finally {
      if (activeClientIdRef.current === targetClientId) {
        setLoadingPersonalPhotos(false);
      }
    }
  }, [cliente?.id, saveIndex]);

  // Precargar fotos personales desde que monta Progreso (no esperar a abrir la pestaña Galería)
  useEffect(() => {
    loadPersonalPhotos();
  }, [loadPersonalPhotos]);

  const handlePersonalUpload = async (e) => {
    const targetClientId = cliente?.id;
    const rawFiles = e.target.files ? Array.from(e.target.files) : [];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!targetClientId || rawFiles.length === 0) return;

    const imageFiles = rawFiles.filter((f) => f?.type?.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|avif)$/i.test(f?.name || ""));
    if (imageFiles.length === 0) {
      showFluxAlert("Archivo no válido", "Selecciona únicamente archivos de imagen (JPG, PNG, WEBP).");
      return;
    }

    const wasCapped = imageFiles.length > MAX_UPLOAD_BATCH;
    const fileList = imageFiles.slice(0, MAX_UPLOAD_BATCH);

    // Si estaba filtrando "evaluaciones", cambiar a "todas" para que vea de inmediato sus fotos subidas
    setGalleryFilter((prev) => (prev === "evaluaciones" ? "todas" : prev));

    // 1. Mostrar vista previa en 0ms de forma optimista sin capturar un snapshot obsoleto
    const batchTs = Date.now();
    const tempEntries = fileList.map((file, idx) => ({
      file,
      idx,
      tempUrl: URL.createObjectURL(file),
    }));
    const tempUrls = tempEntries.map((x) => x.tempUrl);
    const withTemps = [...personalPhotosRef.current, ...tempUrls];
    personalPhotosRef.current = withTemps;
    setPersonalPhotos(withTemps);
    setUploadingPersonal(true);

    const tempToUploaded = new Map();
    const failedMessages = [];

    try {
      for (let offset = 0; offset < tempEntries.length; offset += UPLOAD_CONCURRENCY) {
        const chunk = tempEntries.slice(offset, offset + UPLOAD_CONCURRENCY);
        const results = await Promise.allSettled(
          chunk.map(async ({ file, idx, tempUrl }) => {
            const rand = makeRandomPhotoToken();
            const path = `${targetClientId}/personal/${batchTs + idx}_${idx}_${rand}.jpg`;
            const compressedFile = await compressImageIfNeeded(file);
            const url = await storageUpload("progress-photos", path, compressedFile);
            return { tempUrl, url };
          })
        );
        results.forEach((res) => {
          if (res.status === "fulfilled" && res.value?.url) {
            tempToUploaded.set(res.value.tempUrl, res.value.url);
          } else if (res.status === "rejected") {
            failedMessages.push(res.reason?.message || "No se pudo subir una imagen.");
          }
        });
      }

      if (activeClientIdRef.current !== targetClientId) return;

      const merged = [];
      personalPhotosRef.current.forEach((u) => {
        if (tempUrls.includes(u)) {
          const realUrl = tempToUploaded.get(u);
          if (realUrl) merged.push(realUrl);
        } else {
          merged.push(u);
        }
      });
      const nextUrlsToPersist = merged.filter((u) => typeof u === "string" && !u.startsWith("blob:"));
      personalPhotosRef.current = merged;
      setPersonalPhotos(merged);

      if (tempToUploaded.size > 0) {
        try {
          await saveIndex(nextUrlsToPersist, targetClientId);
        } catch (idxErr) {
          console.error("Error sincronizando índice de galería:", idxErr);
          showFluxAlert(
            "Sincronización pendiente",
            "Tus fotos se subieron, pero no pudimos confirmar el índice en la nube. Revisa tu conexión antes de cerrar sesión."
          );
        }
      }

      if (failedMessages.length > 0) {
        showFluxAlert(
          failedMessages.length === tempEntries.length ? "Error subiendo fotos" : "Algunas fotos no se subieron",
          failedMessages[0]
        );
      } else if (wasCapped) {
        showFluxAlert(
          "Lote máximo aplicado",
          `Se subieron las primeras ${MAX_UPLOAD_BATCH} fotos para proteger la memoria de tu dispositivo. Puedes seleccionar el resto en seguida.`
        );
      }
    } finally {
      tempUrls.forEach((u) => {
        try { URL.revokeObjectURL(u); } catch {}
      });
      setUploadingPersonal(false);
    }
  };

  const handlePersonalDelete = (url) => {
    const targetClientId = cliente?.id;
    if (!url || !targetClientId || String(url).startsWith("blob:")) return;
    setConfirmDelete({
      title: "¿Eliminar foto personal?",
      description: "Esta foto se eliminará permanentemente de tu galería privada.",
      confirmText: "Eliminar foto",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        setConfirmDelete(null);
        const nextList = personalPhotosRef.current.filter((u) => u !== url);
        const updatedForIndex = nextList.filter((u) => typeof u === "string" && !u.startsWith("blob:"));
        personalPhotosRef.current = nextList;
        setPersonalPhotos(nextList);

        let indexError = null;
        let storageError = null;

        try {
          await saveIndex(updatedForIndex, targetClientId);
        } catch (e) {
          indexError = e;
          console.error("Error actualizando índice al eliminar:", e);
        }

        try {
          const loc = extractStorageBucketAndPath(url);
          if (loc) {
            await storageDelete(loc.bucket, loc.path);
          }
        } catch (e) {
          storageError = e;
          console.warn("Error eliminando objeto físico en Storage:", e);
        }

        if (indexError || storageError) {
          showFluxAlert(
            "Aviso de sincronización",
            indexError
              ? "La foto se quitó de este dispositivo, pero no se pudo actualizar la lista en la nube. Verifica tu conexión."
              : "La foto se quitó de tu galería, pero el archivo físico en el servidor no pudo eliminarse (verifica permisos SQL en Supabase)."
          );
        }
      }
    });
  };

  const extractDateFromUrl = (url) => {
    if (!url || typeof url !== "string") return { fecha: null, timestamp: 0 };
    try {
      const match = url.match(/personal[/_](\d{10,13})(?=[_/.]|$)/);
      if (match && match[1]) {
        const rawTs = parseInt(match[1], 10);
        const ts = match[1].length === 10 ? rawTs * 1000 : rawTs;
        if (!Number.isNaN(ts) && ts > 1500000000000 && ts < 2500000000000) {
          return {
            fecha: formatLocalDateISO(ts),
            timestamp: ts,
          };
        }
      }
    } catch {}
    return { fecha: null, timestamp: 0 };
  };

  const unifiedPhotos = useMemo(() => {
    const list = [];
    // 1. Fotos registradas por el nutriólogo / evaluaciones
    metricas.forEach((m) => {
      const urls = parseFotos(m.fotos).filter(Boolean);
      urls.forEach((url, fIdx) => {
        list.push({
          id: `eval-${m.id || m.fecha}-${fIdx}`,
          url,
          type: "evaluacion",
          isUploading: false,
          sourceLabel: isSelfManaged ? "Evaluación Física" : "Nutriólogo",
          fecha: m.fecha,
          label: m.fecha ? fmtDate(m.fecha) : "Evaluación",
          peso: m.peso,
          grasa_pct: m.grasa_pct,
          musculo_pct: m.inbody_smm || m.calc_masa_muscular || m.musculo_pct || null,
          imc: m.imc || null,
          notas: m.notas || null,
          timestamp: m.fecha ? new Date(m.fecha + "T12:00:00").getTime() : 0,
        });
      });
    });

    // 2. Fotos personales subidas por el usuario
    personalPhotos.forEach((url, pIdx) => {
      if (!url) return;
      const isBlob = typeof url === "string" && url.startsWith("blob:");
      const { fecha, timestamp } = extractDateFromUrl(url);
      const resolvedTimestamp = isBlob
        ? Number.MAX_SAFE_INTEGER - pIdx
        : timestamp || (1000000 - pIdx);
      list.push({
        id: `pers-${pIdx}-${url.slice(-20)}`,
        url,
        type: "personal",
        isUploading: isBlob,
        sourceLabel: "Foto Personal Privada",
        fecha: isBlob ? formatLocalDateISO(Date.now()) : fecha,
        label: isBlob
          ? "Subiendo..."
          : fecha
          ? fmtDate(fecha)
          : `Foto #${personalPhotos.length - pIdx}`,
        peso: null,
        grasa_pct: null,
        musculo_pct: null,
        imc: null,
        notas: null,
        timestamp: resolvedTimestamp,
      });
    });

    // Ordenar de más reciente a más antigua (Instagram style)
    return list.sort((a, b) => b.timestamp - a.timestamp);
  }, [metricas, personalPhotos, isSelfManaged]);

  const comparablePhotos = useMemo(
    () => unifiedPhotos.filter((p) => !p.isUploading),
    [unifiedPhotos]
  );

  useBackButton(isActive && lightboxIndex !== null, () => setLightboxIndex(null), 100);
  useBackButton(
    isActive && showComparator && comparablePhotos.length >= 2 && lightboxIndex === null && !confirmDelete,
    () => setShowComparator(false),
    90
  );

  const evalCount = useMemo(() => unifiedPhotos.filter((p) => p.type === "evaluacion").length, [unifiedPhotos]);
  const personalCount = useMemo(() => unifiedPhotos.filter((p) => p.type === "personal").length, [unifiedPhotos]);

  // Si se elimina la última foto de evaluación mientras ese filtro estaba activo, volver a "todas"
  useEffect(() => {
    if (galleryFilter === "evaluaciones" && evalCount === 0 && unifiedPhotos.length > 0) {
      setGalleryFilter("todas");
    }
  }, [galleryFilter, evalCount, unifiedPhotos.length]);

  const filteredPhotos = useMemo(() => {
    if (galleryFilter === "evaluaciones") return unifiedPhotos.filter((p) => p.type === "evaluacion");
    if (galleryFilter === "personales") return unifiedPhotos.filter((p) => p.type === "personal");
    return unifiedPhotos;
  }, [unifiedPhotos, galleryFilter]);

  useEffect(() => {
    setGalleryPage(1);
  }, [galleryFilter]);

  // Ajustar o cerrar el visor si la lista filtrada cambia por borrado o actualización remota
  useEffect(() => {
    if (lightboxIndex === null) return;
    if (filteredPhotos.length === 0) {
      setLightboxIndex(null);
    } else if (lightboxIndex >= filteredPhotos.length) {
      setLightboxIndex(filteredPhotos.length - 1);
    }
  }, [lightboxIndex, filteredPhotos.length]);

  // Cerrar el comparador automáticamente si quedan menos de 2 fotos comparables
  useEffect(() => {
    if (showComparator && comparablePhotos.length < 2) {
      setShowComparator(false);
    }
  }, [showComparator, comparablePhotos.length]);

  const galleryTotalPages = Math.max(1, Math.ceil(filteredPhotos.length / PHOTOS_PER_PAGE));
  const safeGalleryPage = Math.min(galleryPage, galleryTotalPages);
  const paginatedPhotos = useMemo(() => {
    const start = (safeGalleryPage - 1) * PHOTOS_PER_PAGE;
    return filteredPhotos.slice(start, start + PHOTOS_PER_PAGE);
  }, [filteredPhotos, safeGalleryPage]);

  const muscleSummary = useMemo(() => {
    const entries = Object.entries(groupAvg);
    if (entries.length === 0) return { avgXp: 0, activeCount: 0, totalCount: 0, rank: RANKS[0] };
    const totalXp = entries.reduce((acc, [, v]) => acc + (Number(v) || 0), 0);
    const activeCount = entries.filter(([, v]) => (Number(v) || 0) > 0).length;
    const avgXp = Math.round(totalXp / entries.length);
    return { avgXp, activeCount, totalCount: entries.length, rank: getRank(avgXp) };
  }, [groupAvg]);

  const handleStartComparisonWithPhoto = (photoItem) => {
    if (!photoItem || photoItem.isUploading || comparablePhotos.length < 2) return;
    const idx = comparablePhotos.findIndex((p) => p.url === photoItem.url);
    if (idx !== -1) {
      if (idx === 0) {
        setComparatorAfterIdx(0);
        setComparatorBeforeIdx(comparablePhotos.length - 1);
      } else {
        setComparatorBeforeIdx(idx);
        setComparatorAfterIdx(0);
      }
    }
    setShowComparator(true);
    setLightboxIndex(null);
  };

  const loadData = useCallback(async () => {
    if (!cliente?.id) return;
    if (!hasLoadedRef.current) {
      setLoading(true);
    }
    try {
      // 1. Cargar métricas de composición desde la caché inteligente Local-First (0 ms y 0 egress si no fue invalidada)
      const ms = await dbGet(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc`).catch(() => []);
      setMetricas(Array.isArray(ms) ? ms.map(enrichMetrica) : []);

      // 2. Calcular progreso muscular con datos de rutinas y progreso desde la caché inteligente
      const [allCiclos, rutinas, progs] = await Promise.all([
        dbGet(`ciclos?cliente_id=eq.${cliente.id}&order=created_at.desc`).catch(() => []),
        dbGet(`rutinas?cliente_id=eq.${cliente.id}&select=id,ciclo_id,ejercicios(*)`).catch(() => []),
        dbGet(`progreso?cliente_id=eq.${cliente.id}&order=updated_at.asc&limit=5000`).catch(() => [])
      ]);

      const validCiclos = Array.isArray(allCiclos) ? allCiclos : [];
      setCiclos(validCiclos);
      const ciclosActivos = validCiclos.filter(c => c.activo);

      const cycleStartMap = {};
      validCiclos.forEach((c) => {
        if (!c?.id) return;
        const startMs = parseLocalDayMs(c.fecha_inicio || c.created_at);
        if (startMs != null) cycleStartMap[String(c.id)] = startMs;
      });

      const ejMap = {};
      const ejCycleStartMap = {};
      const warmupMap = {};
      const registerWarmups = (ejKey, detalleRaw) => {
        const det = normalizeSeriesDetalle(detalleRaw);
        const wSet = new Set();
        det.forEach((s, idx) => {
          if (s?.tipo === "warmup") wSet.add(idx);
        });
        if (wSet.size > 0) warmupMap[ejKey] = wSet;
      };
      const pendingEjIds = [];
      (rutinas || []).forEach(r => {
        const rCycleStart = r?.ciclo_id ? cycleStartMap[String(r.ciclo_id)] : null;
        (r.ejercicios || []).forEach(e => {
          if (e.id && e.grupo_muscular) {
            ejMap[e.id] = e.grupo_muscular;
          }
          if (e.id && rCycleStart != null) {
            ejCycleStartMap[String(e.id)] = rCycleStart;
          }
          if (e.id) registerWarmups(String(e.id), e.series_detalle);
          if (e.id && Array.isArray(e.alternativas)) {
            e.alternativas.forEach((alt, altIdx) => {
              const altGroup = alt?.grupo_muscular || e.grupo_muscular;
              if (altGroup) ejMap[`${e.id}__alt_${altIdx}`] = altGroup;
              registerWarmups(`${e.id}__alt_${altIdx}`, alt?.series_detalle);
            });
          }
        });
      });

      // Si hay ejercicios en progreso cuyo grupo_muscular aún no está en ejMap, buscarlos por lote
      (progs || []).forEach(p => {
        if (p.ejercicio_id && !ejMap[p.ejercicio_id] && !pendingEjIds.includes(p.ejercicio_id)) {
          pendingEjIds.push(p.ejercicio_id);
        }
      });

      if (pendingEjIds.length > 0) {
        try {
          const directEjs = await dbGet(`ejercicios?id=in.(${pendingEjIds.join(",")})&select=*`).catch(() => []);
          (directEjs || []).forEach(e => {
            if (e.id && e.grupo_muscular) ejMap[e.id] = e.grupo_muscular;
            if (e.id) registerWarmups(String(e.id), e.series_detalle);
            if (e.id && Array.isArray(e.alternativas)) {
              e.alternativas.forEach((alt, altIdx) => {
                const altGroup = alt?.grupo_muscular || e.grupo_muscular;
                if (altGroup) ejMap[`${e.id}__alt_${altIdx}`] = altGroup;
                registerWarmups(`${e.id}__alt_${altIdx}`, alt?.series_detalle);
              });
            }
          });
        } catch {}
      }

      // Identificar qué grupos musculares existen realmente en la rutina semanal activa del usuario
      const cicloActivoId = ciclosActivos?.[0]?.id || null;
      const activeRutinas = cicloActivoId
        ? rutinas.filter(r => r.ciclo_id === cicloActivoId)
        : rutinas;
      const sourceRutinas = activeRutinas.length > 0 ? activeRutinas : rutinas;

      const routineMuscleGroups = new Set();
      sourceRutinas.forEach(r => {
        (r.ejercicios || []).forEach(e => {
          const norm = normalizeGroup(e.grupo_muscular);
          if (EXACT_GROUPS.includes(norm)) {
            routineMuscleGroups.add(norm);
          }
        });
      });

      if (routineMuscleGroups.size === 0) {
        Object.values(ejMap).forEach(g => {
          const norm = normalizeGroup(g);
          if (EXACT_GROUPS.includes(norm)) routineMuscleGroups.add(norm);
        });
      }

      const byEj = {};
      const cicloFallback = validCiclos.find(c => c.activo) || validCiclos[0];
      const fallbackStartMs = parseLocalDayMs(cicloFallback?.fecha_inicio || cicloFallback?.created_at);

      (progs || []).forEach(p => {
        if (!p.ejercicio_id || p.semana == null) return;
        const varId = p.variante_id || "original";
        const ejVarKey = varId === "original" ? String(p.ejercicio_id) : `${p.ejercicio_id}__${varId}`;
        const baseStartMs = ejCycleStartMap[String(p.ejercicio_id)] ?? fallbackStartMs;
        let absWeek = null;
        if (baseStartMs != null && Number.isFinite(Number(p.semana))) {
          absWeek = getCalendarWeekIndex(new Date(baseStartMs + Number(p.semana) * 7 * 86400000));
        }
        if (absWeek == null) {
          absWeek = getCalendarWeekIndex(p.updated_at || p.created_at);
        }
        if (absWeek == null) return;

        if (!byEj[ejVarKey]) byEj[ejVarKey] = {};
        if (!byEj[ejVarKey][absWeek]) byEj[ejVarKey][absWeek] = {};
        const serieKey = p.serie != null ? p.serie : 0;
        if (!byEj[ejVarKey][absWeek][serieKey]) byEj[ejVarKey][absWeek][serieKey] = {};
        byEj[ejVarKey][absWeek][serieKey][p.tipo] = p.valor;
      });

      const muscleXP = {};
      EXACT_GROUPS.forEach(g => { muscleXP[g] = 0; });

      const allWeeks = new Set();
      for (const ejVarKey in byEj) {
         Object.keys(byEj[ejVarKey]).forEach(w => allWeeks.add(Number(w)));
      }
      const sortedWeeks = Array.from(allWeeks).sort((a,b)=>a-b);

      if (sortedWeeks.length > 0) {
        // Línea de tiempo universal continua por semana calendario real hasta hoy
        const currentAbsWeek = getCalendarWeekIndex(new Date());
        const minWeek = sortedWeeks[0];
        const maxWeek = Math.max(sortedWeeks[sortedWeeks.length - 1], currentAbsWeek ?? sortedWeeks[sortedWeeks.length - 1]);
        const currentWeekIdx = currentAbsWeek ?? maxWeek;

        const muscleStarted = {};
        EXACT_GROUPS.forEach(g => { muscleStarted[g] = false; });
        const last1RM = {}; 

        for (let w = minWeek; w <= maxWeek; w++) {
           const musclesTrainedThisWeek = new Set();
           
           for (const ejVarKey in byEj) {
              const baseEjId = ejVarKey.split("__")[0];
              const rawG = ejMap[ejVarKey] || ejMap[baseEjId];
              if (!rawG) continue;
              const g = normalizeGroup(rawG);
              if (!muscleXP.hasOwnProperty(g)) continue;

              const weekData = byEj[ejVarKey][w];
              if (weekData) {
                 const warmSet = warmupMap[ejVarKey];
                 const effectiveEntries = Object.entries(weekData).filter(
                   ([sKey]) => !(warmSet && warmSet.has(Number(sKey)))
                 );
                 const entriesForCheck = effectiveEntries.length > 0 ? effectiveEntries : Object.entries(weekData);
                 // Validar si al menos una serie efectiva tiene repeticiones completadas
                 const hasValidSet = entriesForCheck.some(
                   ([, s]) => s && s.reps && s.reps !== "Falta" && s.reps !== "-" && s.reps !== "0"
                 );

                 if (hasValidSet) {
                    muscleStarted[g] = true;
                    musclesTrainedThisWeek.add(g);
                    
                    // Evaluar la mejor serie efectiva de la semana para el 1RM (excluyendo calentamiento)
                    let bestCurrent1RM = 0;
                    effectiveEntries.forEach(([, s]) => {
                      if (s && s.peso && s.reps && s.reps !== "Falta" && s.reps !== "-" && s.reps !== "0") {
                        const e1rm = calcular1RM(s.peso, s.reps);
                        if (e1rm && e1rm > bestCurrent1RM) {
                          bestCurrent1RM = e1rm;
                        }
                      }
                    });

                    if (bestCurrent1RM > 0) {
                      if (last1RM[ejVarKey]) {
                        const pctGrowth = ((bestCurrent1RM - last1RM[ejVarKey]) / last1RM[ejVarKey]) * 100;
                        if (pctGrowth > 0) {
                          muscleXP[g] += Math.round(pctGrowth);
                        }
                      }
                      last1RM[ejVarKey] = bestCurrent1RM;
                    }
                 }
              }
           }

           // Puntos por consistencia y penalizaciones
           for (const g of EXACT_GROUPS) {
              if (!muscleStarted[g]) continue;
              if (musclesTrainedThisWeek.has(g)) {
                 // Opción B (Gamificación Inmediata): +10 XP al entrenar el músculo en la semana
                 muscleXP[g] += 10;
              } else if (w < currentWeekIdx) {
                 // Solo penaliza si la semana ya concluyó y no entrenó el músculo
                 muscleXP[g] -= 15;
              }
              if (muscleXP[g] < 0) muscleXP[g] = 0;
           }
        }
      }

      // Filtrar inteligentemente: solo mostrar grupos que estén en la rutina semanal (o que ya tengan XP > 0)
      const filteredMuscleXP = {};
      EXACT_GROUPS.forEach(g => {
        if (routineMuscleGroups.has(g) || muscleXP[g] > 0) {
          filteredMuscleXP[g] = muscleXP[g];
        }
      });

      setGroupAvg(filteredMuscleXP);

    } catch (e) {
      console.error(e);
    }
    hasLoadedRef.current = true;
    setLoading(false);
  }, [cliente?.id]);

  useEffect(() => {
    if (isActive && pendingRefreshRef.current) {
      pendingRefreshRef.current = false;
      loadData();
    }
  }, [isActive, loadData]);

  useEffect(() => {
    loadData();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["metricas_progreso", "progreso", "rutinas", "ejercicios", "ciclos", "*"].includes(table)) return;
      if (!isActiveRef.current) {
        pendingRefreshRef.current = true;
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadData(), 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    window.addEventListener("flux:metricas-updated", onCacheUpdated);
    window.addEventListener("flux:plan-updated", onCacheUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
      window.removeEventListener("flux:metricas-updated", onCacheUpdated);
      window.removeEventListener("flux:plan-updated", onCacheUpdated);
    };
  }, [loadData]);

  const handlePrevLightbox = useCallback(() => {
    setLightboxIndex((prev) => {
      if (prev === null) return null;
      return prev > 0 ? prev - 1 : filteredPhotos.length - 1;
    });
  }, [filteredPhotos.length]);

  const handleNextLightbox = useCallback(() => {
    setLightboxIndex((prev) => {
      if (prev === null) return null;
      return prev < filteredPhotos.length - 1 ? prev + 1 : 0;
    });
  }, [filteredPhotos.length]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setLightboxIndex(null);
      if (e.key === "ArrowLeft") handlePrevLightbox();
      if (e.key === "ArrowRight") handleNextLightbox();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxIndex, handlePrevLightbox, handleNextLightbox]);

  // Vincular cada métrica con su plan correspondiente
  const allLinkedMetricas = useMemo(() => {
    return linkMetricasToCiclos(metricas, ciclos);
  }, [metricas, ciclos]);

  // Orden cronológico para calcular deltas acumulados
  const chronologicalEvals = useMemo(() => {
    return [...allLinkedMetricas]
      .filter((m) => m && m.fecha)
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
  }, [allLinkedMetricas]);

  // KPIs de cambio total acumulado
  const kpiStats = useMemo(() => {
    if (chronologicalEvals.length === 0) return null;
    const initial = chronologicalEvals[0];
    const currentEval = chronologicalEvals[chronologicalEvals.length - 1];

    const weightDelta =
      initial.peso && currentEval.peso && initial.id !== currentEval.id
        ? Number((Number(currentEval.peso) - Number(initial.peso)).toFixed(1))
        : null;

    const fatDelta =
      initial.grasa_pct && currentEval.grasa_pct && initial.id !== currentEval.id
        ? Number((Number(currentEval.grasa_pct) - Number(initial.grasa_pct)).toFixed(1))
        : null;

    const lbmDelta =
      initial.masa_libre_grasa && currentEval.masa_libre_grasa && initial.id !== currentEval.id
        ? Number((Number(currentEval.masa_libre_grasa) - Number(initial.masa_libre_grasa)).toFixed(1))
        : null;

    return {
      initial,
      current: currentEval,
      weightDelta,
      fatDelta,
      lbmDelta,
      totalEvals: allLinkedMetricas.length,
      totalPlanes: ciclos.length,
    };
  }, [chronologicalEvals, allLinkedMetricas, ciclos]);

  if (loading) {
    return (
      <div className="flex-1 flex flex-col bg-[#F7F9FC]">
        <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-8 md:pb-6 bg-white border-b border-[#E2E8F0]">
          <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">Mi Seguimiento</p>
          <h1 className="text-lg md:text-2xl font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>Mis Resultados</h1>
          <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">Cargando tu historial de evolución...</p>
        </div>
        <div className="px-4 md:px-8 py-6 md:py-8 max-w-5xl w-full mx-auto">
          <MetricsSkeleton />
        </div>
      </div>
    );
  }

  const current = metricas[0] || {};
  const prev = metricas[1] || {};
  const initialEval = chronologicalEvals[0] || current;

  const COMP_KEYS = [
    { key:"inbody_score", label:"SCORE INBODY", unit:"pts" },
    { key:"peso", label:"PESO", unit:"kg" },
    { key:"grasa_pct", label:"GRASA CORPORAL", unit:"%" },
    { key:"calc_masa_grasa", label:"MASA GRASA", unit:"kg" },
    { key:"masa_libre_grasa", label:"MASA MAGRA (MLG)", unit:"kg" },
    { key:"musculo_pct", label:"MASA MUSCULAR", unit:"%" },
    { key:"calc_masa_muscular", label:"MASA MUSCULAR", unit:"kg" },
    { key:"inbody_smm", label:"MASA MUSCULAR (SMM)", unit:"kg" },
    { key:"imc", label:"IMC", unit:"" },
    { key:"agua_pct", label:"AGUA CORPORAL", unit:"%" },
    { key:"inbody_tbw", label:"AGUA CORPORAL", unit:"L" },
    { key:"masa_osea", label:"MASA ÓSEA", unit:"kg" },
    { key:"calc_masa_osea", label:"MASA ÓSEA", unit:"kg" },
    { key:"calc_masa_residual", label:"MASA RESIDUAL", unit:"kg" },
    { key:"inbody_grasa_visceral", label:"GRASA VISCERAL", unit:"lvl" },
    { key:"inbody_bmr", label:"METABOLISMO BASAL", unit:"kcal" },
    { key:"cintura", label:"CINTURA", unit:"cm" },
    { key:"cadera", label:"CADERA", unit:"cm" },
    { key:"icc", label:"ICC", unit:"" },
    { key:"ice", label:"ICE", unit:"" },
    { key:"pecho", label:"PECHO", unit:"cm" },
    { key:"brazo", label:"BRAZO", unit:"cm" },
    { key:"brazo_relajado", label:"BRAZO", unit:"cm" },
    { key:"muslo", label:"MUSLO", unit:"cm" },
    { key:"pantorrilla", label:"PANTORRILLA", unit:"cm" },
  ].filter(k => current[k.key] != null && current[k.key] !==""); // Solo mostrar los que tienen datos

  // ── KPI principal de masa magra / muscular (elige el mejor campo disponible) ──
  const leanKpiDef =
    current.masa_libre_grasa != null && current.masa_libre_grasa !== ""
      ? { key: "masa_libre_grasa", label: "Masa Magra", unit: "kg" }
      : current.inbody_smm != null && current.inbody_smm !== ""
      ? { key: "inbody_smm", label: "Masa Muscular", unit: "kg" }
      : current.calc_masa_muscular != null && current.calc_masa_muscular !== ""
      ? { key: "calc_masa_muscular", label: "Masa Muscular", unit: "kg" }
      : { key: "musculo_pct", label: "Masa Muscular", unit: "%" };

  // Todas las métricas complementarias que no están en las 3 tarjetas corporales principales
  const featuredKpiKeys = new Set(["peso", "grasa_pct", leanKpiDef.key]);
  const secondaryKeys = COMP_KEYS.filter(k => !featuredKpiKeys.has(k.key));

  // Referencia activa para los deltas del bloque KPI (vs Anterior o vs Inicial)
  const hasPrevEval = metricas.length > 1;
  const kpiRefEval = kpiCompareMode === "initial" ? initialEval : prev;
  const kpiRefLabel = kpiCompareMode === "initial" ? "Inicial" : "Anterior";
  const kpiCanCompare = hasPrevEval && kpiRefEval && kpiRefEval.id !== current.id;
  const kpiLockedDelta = isEstandar && kpiCompareMode === "prev" && hasPrevEval;

  const isPlanExpanded = (ciclo, idx) => {
    if (Object.prototype.hasOwnProperty.call(expandedPlans, ciclo.id)) {
      return expandedPlans[ciclo.id];
    }
    const hasAnyActive = ciclos.some((x) => x.activo);
    return hasAnyActive ? Boolean(ciclo.activo) : idx === 0;
  };

  const togglePlanExpanded = (ciclo, idx) => {
    const currentlyOpen = isPlanExpanded(ciclo, idx);
    setExpandedPlans((prevMap) => ({ ...prevMap, [ciclo.id]: !currentlyOpen }));
  };

  const GROUP_LABELS = {
    pecho: "Pecho",
    abdomen: "Abdomen",
    oblicuos: "Oblicuos",
    deltoide_anterior: "Deltoide Ant.",
    deltoide_posterior: "Deltoide Post.",
    trapecio: "Trapecio",
    dorsal: "Dorsal",
    lumbar: "Lumbar",
    biceps: "Bíceps",
    triceps: "Tríceps",
    antebrazo: "Antebrazo",
    gluteo: "Glúteo",
    cuadriceps: "Cuádriceps",
    isquiotibial: "Isquiotibial",
    pantorrilla: "Pantorrilla",
    aductor: "Aductor",
    abductor: "Abductor",
    soleo: "Sóleo",
    cuello: "Cuello"
  };

  const getBodyData = (groups) => {
    const data = [];
    
    const getFrequency = (val) => {
      if (!val || val < 100) return 0;
      const r = getRank(val);
      return r.level;
    };

    const addMuscle = (key, name, muscles) => {
      const freq = getFrequency(groups[key]);
      if (freq > 0) {
        data.push({ name, muscles, frequency: freq });
      }
    };

    addMuscle('pecho', 'Pecho', ['chest']);
    addMuscle('abdomen', 'Abdomen', ['abs']);
    addMuscle('oblicuos', 'Oblicuos', ['obliques']);
    addMuscle('deltoide_anterior', 'Deltoide Ant.', ['front-deltoids']);
    addMuscle('deltoide_posterior', 'Deltoide Post.', ['back-deltoids']);
    addMuscle('trapecio', 'Trapecio', ['trapezius']);
    addMuscle('dorsal', 'Dorsal', ['upper-back']);
    addMuscle('lumbar', 'Lumbar', ['lower-back']);
    addMuscle('biceps', 'Bíceps', ['biceps']);
    addMuscle('triceps', 'Tríceps', ['triceps']);
    addMuscle('antebrazo', 'Antebrazo', ['forearm']);
    addMuscle('gluteo', 'Glúteo', ['gluteal']);
    addMuscle('cuadriceps', 'Cuádriceps', ['quadriceps']);
    addMuscle('isquiotibial', 'Isquiotibial', ['hamstring']);
    addMuscle('pantorrilla', 'Pantorrilla', ['calves']);
    addMuscle('aductor', 'Aductor', ['adductor']);
    addMuscle('abductor', 'Abductor', ['abductors']);
    addMuscle('soleo', 'Sóleo', ['left-soleus', 'right-soleus']);
    addMuscle('cuello', 'Cuello', ['neck']);

    return data;
  };

  return (
    <div className="flex-1 flex flex-col bg-white md:bg-[#F7F9FC] min-h-full">
      {/* HEADER BLANCO UNIFICADO MINIMAL-EDITORIAL (Regla 1 + ⋮) */}
      <div className="px-4 md:px-8 pt-3 pb-1.5 md:pt-7 md:pb-5 bg-white md:border-b md:border-[#E2E8F0]">
        <div className="max-w-5xl mx-auto">
          {/* Fila 1: Título + 1 CTA Principal + Menú ⋮ contextual */}
          <div className="flex items-center sm:items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
                Mi Seguimiento
              </p>
              <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                Mis Resultados
              </h1>
              <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                {current.fecha ? `Última evaluación: ${fmtDate(current.fecha)}` : "Aún no hay evaluaciones registradas"}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {view === "galeria" ? (
                <>
                  {comparablePhotos.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        setComparatorBeforeIdx(null);
                        setComparatorAfterIdx(null);
                        setShowComparator(true);
                      }}
                      className="h-[40px] md:h-[42px] px-3 md:px-4 rounded-xl text-xs sm:text-sm font-bold bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
                      title="Comparar fotos (Antes / Después)"
                    >
                      <ArrowLeftRight className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span>Comparar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingPersonal}
                    className="h-[40px] md:h-[42px] flex items-center justify-center gap-1.5 px-3.5 md:px-4 rounded-xl text-xs sm:text-sm font-bold bg-[var(--brand-primary)] text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                  >
                    <Camera size={15} />
                    <span>{uploadingPersonal ? "Subiendo..." : "Subir Foto"}</span>
                  </button>
                </>
              ) : view === "metricas" && metricas.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    if (isEstandar) {
                      openPaywall("metricas");
                      return;
                    }
                    generateProgresoPDF(cliente, metricas, brand);
                  }}
                  className="h-[40px] md:h-[42px] px-3.5 md:px-4 rounded-xl text-xs sm:text-sm font-bold bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
                  title="Descargar reporte PDF completo de evaluaciones"
                >
                  <FileText className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span className="hidden sm:inline">Descargar PDF</span>
                  <span className="sm:hidden">PDF</span>
                  {isEstandar && (
                    <span className="text-[9px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-bold ml-0.5">
                      PRO
                    </span>
                  )}
                </button>
              ) : null}
            </div>
          </div>

          {/* Fila 2: Switch pestañas permitidas */}
          {permittedViews.length > 1 && (
            <div className="mt-3 md:mt-4 flex items-center justify-between gap-3">
              <div
                className={`grid ${
                  permittedViews.length === 4
                    ? "grid-cols-4"
                    : permittedViews.length === 3
                    ? "grid-cols-3"
                    : "grid-cols-2"
                } sm:inline-flex bg-[#F3F6FA] p-1 rounded-xl h-[42px] w-full sm:w-max`}
              >
                {permittedViews.includes('metricas') && (
                  <button
                    type="button"
                    onClick={() => setView('metricas')}
                    className={`px-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition-all cursor-pointer flex items-center justify-center truncate ${
                      view === 'metricas' ? 'bg-white text-[var(--brand-primary)] shadow-xs' : 'text-[#6B7A8D] hover:text-[#0B1929]'
                    }`}
                  >
                    Métricas
                  </button>
                )}
                {permittedViews.includes('actividad') && (
                  <button
                    type="button"
                    onClick={() => setView('actividad')}
                    className={`px-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition-all cursor-pointer flex items-center justify-center truncate ${
                      view === 'actividad' ? 'bg-white text-[var(--brand-primary)] shadow-xs' : 'text-[#6B7A8D] hover:text-[#0B1929]'
                    }`}
                  >
                    Actividad
                  </button>
                )}
                {permittedViews.includes('muscular') && (
                  <button
                    type="button"
                    onClick={() => setView('muscular')}
                    className={`px-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition-all cursor-pointer flex items-center justify-center gap-1 truncate ${
                      view === 'muscular' ? 'bg-white text-[var(--brand-primary)] shadow-xs' : 'text-[#6B7A8D] hover:text-[#0B1929]'
                    }`}
                  >
                    <span className="truncate">Muscular</span>
                    {isEstandar && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
                  </button>
                )}
                {permittedViews.includes('galeria') && (
                  <button
                    type="button"
                    onClick={() => setView('galeria')}
                    className={`px-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition-all cursor-pointer flex items-center justify-center truncate ${
                      view === 'galeria' ? 'bg-white text-[var(--brand-primary)] shadow-xs' : 'text-[#6B7A8D] hover:text-[#0B1929]'
                    }`}
                  >
                    Galería
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="px-0 md:px-8 py-0 md:py-8 pb-28 md:pb-8 max-w-5xl w-full mx-auto space-y-0 md:space-y-6">
        {view === 'metricas' && (
          <>
            {COMP_KEYS.length > 0 && kpiStats ? (
              <>
                {/* ── BLOQUE UNIFICADO DE 4 KPIs INTELIGENTES ── */}
                <div className="bg-white md:bg-transparent border-t md:border-t-0 border-b md:border-b-0 border-[#E2E8F0]">
                  {/* Barra compacta de comparación (vs Anterior / vs Inicial) */}
                  {hasPrevEval && (
                    <div className="px-4 md:px-0 py-2.5 md:pt-0 md:pb-3 flex items-center justify-between gap-2 border-b md:border-b-0 border-[#F0F4FA]">
                      <span className="text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider">
                        Resumen corporal
                      </span>
                      <div className="inline-flex bg-[#F0F4FA] p-0.5 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setKpiCompareMode('prev')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                            kpiCompareMode === 'prev'
                              ? 'bg-white text-[var(--brand-primary)] shadow-2xs'
                              : 'text-[#6B7A8D] hover:text-[#0B1929]'
                          }`}
                        >
                          vs Anterior
                        </button>
                        <button
                          type="button"
                          onClick={() => setKpiCompareMode('initial')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                            kpiCompareMode === 'initial'
                              ? 'bg-white text-[var(--brand-primary)] shadow-2xs'
                              : 'text-[#6B7A8D] hover:text-[#0B1929]'
                          }`}
                        >
                          vs Inicial
                        </button>
                      </div>
                    </div>
                  )}

                  {(() => {
                    const pesoDelta = !kpiLockedDelta && kpiCanCompare ? delta(current, kpiRefEval, "peso") : null;
                    const grasaDelta = !kpiLockedDelta && kpiCanCompare ? delta(current, kpiRefEval, "grasa_pct") : null;
                    const leanDelta = !kpiLockedDelta && kpiCanCompare ? delta(current, kpiRefEval, leanKpiDef.key) : null;

                    return (
                      <div className="grid grid-cols-2 lg:grid-cols-4 md:gap-3">
                        {/* 1. Peso Corporal (semántica neutra/informativa) */}
                        <div className="bg-white md:rounded-2xl border-r border-b lg:border-b md:border border-[#E2E8F0] p-3.5 md:p-4 shadow-none md:shadow-sm flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-[10px] md:text-xs font-bold text-[#6B7A8D] uppercase tracking-wider flex items-center gap-1.5 truncate">
                              <Scale className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" /> Peso
                            </span>
                            {pesoDelta !== null ? (
                              <span
                                className={`text-[10px] md:text-xs font-bold px-1.5 md:px-2 py-0.5 rounded-full flex items-center gap-0.5 shrink-0 ${
                                  pesoDelta === 0
                                    ? "bg-slate-100 text-[#6B7A8D]"
                                    : "bg-blue-50 text-[var(--brand-primary)]"
                                }`}
                              >
                                {pesoDelta > 0 ? <ArrowUp className="w-3 h-3" /> : pesoDelta < 0 ? <ArrowDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                                {Math.abs(pesoDelta).toFixed(1)} kg
                              </span>
                            ) : kpiLockedDelta ? (
                              <button
                                type="button"
                                onClick={() => openPaywall("metricas")}
                                className="text-[10px] text-amber-600 font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" /> Pro
                              </button>
                            ) : null}
                          </div>
                          <div className="text-2xl md:text-3xl font-bold text-[#0B1929] font-mono flux-num leading-tight my-0.5">
                            {current.peso ?? "—"}{" "}
                            <span className="text-xs text-[#6B7A8D] font-sans font-semibold">kg</span>
                          </div>
                          <div className="text-[11px] text-[#6B7A8D] truncate">
                            {kpiCanCompare && kpiRefEval?.peso != null
                              ? `${kpiRefLabel}: ${kpiRefEval.peso} kg (${fmtDate(kpiRefEval.fecha)})`
                              : "Registro base"}
                          </div>
                        </div>

                        {/* 2. % Grasa Corporal */}
                        <div className="bg-white md:rounded-2xl border-b lg:border-b md:border border-[#E2E8F0] p-3.5 md:p-4 shadow-none md:shadow-sm flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-[10px] md:text-xs font-bold text-[#6B7A8D] uppercase tracking-wider flex items-center gap-1.5 truncate">
                              <Activity className="w-3.5 h-3.5 text-amber-500 shrink-0" /> % Grasa
                            </span>
                            {grasaDelta !== null ? (
                              <span
                                className={`text-[10px] md:text-xs font-bold px-1.5 md:px-2 py-0.5 rounded-full flex items-center gap-0.5 shrink-0 ${
                                  grasaDelta < 0
                                    ? "bg-emerald-50 text-emerald-700"
                                    : grasaDelta > 0
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-slate-100 text-[#6B7A8D]"
                                }`}
                              >
                                {grasaDelta > 0 ? <ArrowUp className="w-3 h-3" /> : grasaDelta < 0 ? <ArrowDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                                {Math.abs(grasaDelta).toFixed(1)}%
                              </span>
                            ) : kpiLockedDelta ? (
                              <button
                                type="button"
                                onClick={() => openPaywall("metricas")}
                                className="text-[10px] text-amber-600 font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" /> Pro
                              </button>
                            ) : null}
                          </div>
                          <div className="text-2xl md:text-3xl font-bold text-[#0B1929] font-mono flux-num leading-tight my-0.5">
                            {current.grasa_pct != null && current.grasa_pct !== "" ? `${current.grasa_pct}` : "—"}
                            {current.grasa_pct != null && current.grasa_pct !== "" && (
                              <span className="text-xs text-[#6B7A8D] font-sans font-semibold ml-0.5">%</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#6B7A8D] truncate">
                            {kpiCanCompare && kpiRefEval?.grasa_pct != null
                              ? `${kpiRefLabel}: ${kpiRefEval.grasa_pct}%`
                              : "Registro base"}
                          </div>
                        </div>

                        {/* 3. Masa Magra / Masa Muscular */}
                        <div className="bg-white md:rounded-2xl border-r md:border border-[#E2E8F0] p-3.5 md:p-4 shadow-none md:shadow-sm flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-[10px] md:text-xs font-bold text-[#6B7A8D] uppercase tracking-wider flex items-center gap-1.5 truncate">
                              <BicepsFlexed className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> {leanKpiDef.label}
                            </span>
                            {leanDelta !== null ? (
                              <span
                                className={`text-[10px] md:text-xs font-bold px-1.5 md:px-2 py-0.5 rounded-full flex items-center gap-0.5 shrink-0 ${
                                  leanDelta > 0
                                    ? "bg-emerald-50 text-emerald-700"
                                    : leanDelta < 0
                                    ? "bg-rose-50 text-rose-600"
                                    : "bg-slate-100 text-[#6B7A8D]"
                                }`}
                              >
                                {leanDelta > 0 ? <ArrowUp className="w-3 h-3" /> : leanDelta < 0 ? <ArrowDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                                {Math.abs(leanDelta).toFixed(1)} {leanKpiDef.unit}
                              </span>
                            ) : kpiLockedDelta ? (
                              <button
                                type="button"
                                onClick={() => openPaywall("metricas")}
                                className="text-[10px] text-amber-600 font-bold flex items-center gap-0.5 cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" /> Pro
                              </button>
                            ) : null}
                          </div>
                          <div className="text-2xl md:text-3xl font-bold text-[#0B1929] font-mono flux-num leading-tight my-0.5">
                            {current[leanKpiDef.key] != null && current[leanKpiDef.key] !== "" ? current[leanKpiDef.key] : "—"}
                            {current[leanKpiDef.key] != null && current[leanKpiDef.key] !== "" && (
                              <span className="text-xs text-[#6B7A8D] font-sans font-semibold ml-1">{leanKpiDef.unit}</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#6B7A8D] truncate">
                            {kpiCanCompare && kpiRefEval?.[leanKpiDef.key] != null
                              ? `${kpiRefLabel}: ${kpiRefEval[leanKpiDef.key]} ${leanKpiDef.unit}`
                              : "Registro base"}
                          </div>
                        </div>

                        {/* 4. Etapas y Evaluaciones */}
                        <div className="bg-white md:rounded-2xl border-0 md:border border-[#E2E8F0] p-3.5 md:p-4 shadow-none md:shadow-sm flex flex-col justify-between">
                          <span className="text-[10px] md:text-xs font-bold text-[#6B7A8D] uppercase tracking-wider flex items-center gap-1.5 mb-1">
                            <Layers className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" /> Etapas
                          </span>
                          <div className="text-2xl md:text-3xl font-bold text-[#0B1929] font-mono flux-num leading-tight my-0.5">
                            {kpiStats.totalPlanes}{" "}
                            <span className="text-xs text-[#6B7A8D] font-sans font-semibold">
                              {kpiStats.totalPlanes === 1 ? "plan" : "planes"}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#6B7A8D] truncate">
                            {kpiStats.totalEvals} evaluación{kpiStats.totalEvals !== 1 ? "es" : ""} completada{kpiStats.totalEvals !== 1 ? "s" : ""}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* ── ACORDEÓN DESPLEGABLE: MEDIDAS ADICIONALES ── */}
                {secondaryKeys.length > 0 && (
                  <div className="bg-white rounded-none md:rounded-2xl border-b md:border border-[#E2E8F0] shadow-none md:shadow-sm overflow-hidden transition-all">
                    <button
                      type="button"
                      onClick={() => setShowAllMetrics(prev => !prev)}
                      className="w-full px-4 md:px-5 py-3.5 flex items-center justify-between text-left hover:bg-gray-50/80 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3">
                        <div className="hidden sm:flex w-7 h-7 rounded-lg bg-[#F0F4FA] items-center justify-center text-[var(--brand-primary)]">
                          <Ruler className="w-4 h-4" />
                        </div>
                        <div>
                          <span className="text-xs md:text-sm font-bold text-[#0B1929]">
                            {showAllMetrics ? "Ocultar medidas complementarias" : "Ver más medidas y composición"}
                          </span>
                          <span className="text-[11px] text-[#6B7A8D] ml-2 font-normal">
                            ({secondaryKeys.length} {secondaryKeys.length === 1 ? "métrica" : "métricas"})
                          </span>
                        </div>
                      </div>
                      <div className={`w-7 h-7 rounded-lg bg-[#F0F4FA] flex items-center justify-center text-[#6B7A8D] transition-transform duration-200 ${showAllMetrics ? "rotate-180" : ""}`}>
                        <ChevronDown className="w-4 h-4" />
                      </div>
                    </button>

                    {showAllMetrics && (
                      <div className="px-4 py-3 md:p-4 md:pt-2 flux-hairline-t bg-[#F7F9FC]/70 md:bg-[#F7F9FC]">
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 md:gap-2.5 pt-1 md:pt-2">
                          {secondaryKeys.map(k => {
                            const val = current[k.key];
                            const d = (!kpiLockedDelta && kpiCanCompare) ? delta(current, kpiRefEval, k.key) : null;
                            let colorClass = "text-[#6B7A8D]";
                            let Icon = Minus;
                            let sign = "";

                            if (d !== null && d !== 0) {
                              const isNeutral = k.key === "peso" || k.key === "imc" || k.key.includes("agua") || k.key.includes("tbw") || k.key.includes("residual") || k.key.includes("osea");
                              if (isNeutral) {
                                colorClass = "text-[var(--brand-primary)]";
                              } else {
                                const isLowerBetter = k.key.includes("grasa") || k.key.includes("cintura") || k.key.includes("cadera") || k.key.includes("icc") || k.key.includes("ice");
                                const isImprovement = isLowerBetter ? d < 0 : d > 0;
                                colorClass = isImprovement ? "text-emerald-600" : "text-rose-600";
                              }
                              Icon = d > 0 ? TrendingUp : TrendingDown;
                              sign = d > 0 ? "+" : "";
                            }

                            return (
                              <div
                                key={k.key}
                                className="bg-white rounded-xl p-2.5 md:p-3 border border-[rgba(15,23,42,0.06)] text-center flex flex-col justify-between"
                              >
                                <p className="text-[10px] font-bold text-[#6B7A8D] tracking-wide uppercase truncate mb-1">
                                  {k.label}
                                </p>
                                <div className="text-base md:text-lg font-bold text-[#0B1929] flux-num">
                                  {val} {k.unit && <span className="text-[10px] font-normal text-[#9BA5B0]">{k.unit}</span>}
                                </div>
                                {d !== null ? (
                                  <div className={`flex items-center justify-center gap-0.5 text-[10px] font-bold mt-1 ${colorClass}`}>
                                    <Icon size={11} />
                                    <span>{sign}{d.toFixed(1)}{k.unit}</span>
                                  </div>
                                ) : (
                                  <div className="text-[10px] text-transparent select-none mt-1">—</div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* GRÁFICAS DE EVOLUCIÓN Y SOMATOCARTA */}
                <EvolutionCharts
                  metricas={allLinkedMetricas}
                  isLocked={isEstandar}
                  brandColor={brand?.color_primario}
                  onUnlock={() => openPaywall("metricas")}
                />

                {/* ── DESGLOSE HISTÓRICO PLAN A PLAN (ACORDEÓN POR PLAN) ── */}
                {ciclos.length > 0 && (
                  <div className="bg-white rounded-none md:rounded-3xl px-4 py-4 md:p-7 flux-hairline-b md:border md:border-[rgba(15,23,42,0.08)] space-y-3 md:space-y-4">
                    <div className="flex items-center justify-between gap-3 md:flux-hairline-b md:pb-3.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="hidden sm:flex w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 items-center justify-center shrink-0">
                          <Layers className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-bold text-[#0B1929]">
                            Evolución Plan a Plan
                          </h3>
                          <p className="hidden md:block text-xs text-[#6B7A8D]">
                            Toca cualquier plan anterior para ver sus evaluaciones y check-ins
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] md:text-xs font-bold text-[#6B7A8D] bg-[#F3F6FA] px-2.5 md:px-3 py-1 rounded-lg shrink-0 flux-num">
                        {ciclos.length} {ciclos.length === 1 ? "plan" : "planes"}
                      </span>
                    </div>

                    <div className="divide-y divide-[rgba(15,23,42,0.06)] md:divide-y-0 md:space-y-3">
                      {ciclos.map((c, cIdx) => {
                        const planEvals = allLinkedMetricas.filter(
                          (m) => String(m.ciclo_id) === String(c.id)
                        );
                        const isCurrent = c.activo;
                        const expanded = isPlanExpanded(c, cIdx);
                        const firstEval = planEvals[planEvals.length - 1];
                        const lastEval = planEvals[0];
                        const weightDelta =
                          firstEval?.peso && lastEval?.peso && firstEval.id !== lastEval.id
                            ? Number((Number(lastEval.peso) - Number(firstEval.peso)).toFixed(1))
                            : null;
                        const fatDelta =
                          firstEval?.grasa_pct && lastEval?.grasa_pct && firstEval.id !== lastEval.id
                            ? Number((Number(lastEval.grasa_pct) - Number(firstEval.grasa_pct)).toFixed(1))
                            : null;

                        return (
                          <div
                            key={c.id}
                            className={`py-3 first:pt-1 last:pb-0 md:rounded-2xl md:border md:p-4 md:first:pt-4 md:last:pb-4 transition-all ${
                              isCurrent
                                ? "md:border-[var(--brand-primary)]/40 md:bg-blue-50/20 md:shadow-xs"
                                : "md:border-[#E2E8F0] md:bg-white md:hover:border-gray-300"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => togglePlanExpanded(c, cIdx)}
                              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap min-w-0">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] md:text-xs font-bold shrink-0 ${
                                      isCurrent
                                        ? "bg-[var(--brand-primary)] text-white shadow-2xs"
                                        : "bg-[#F0F4FA] text-[#6B7A8D]"
                                    }`}
                                  >
                                    {isCurrent ? "Plan Activo" : `Plan #${ciclos.length - cIdx}`}
                                  </span>
                                  <h4 className="text-xs sm:text-base font-bold text-[#0B1929] truncate">
                                    {c.nombre?.split("|")[0]}
                                  </h4>
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[#6B7A8D]">
                                  <span className="font-medium">
                                    {planEvals.length} eval{planEvals.length !== 1 ? "s" : ""}
                                  </span>
                                  {weightDelta !== null && (
                                    <span className="font-bold text-[var(--brand-primary)] font-mono flux-num">
                                      · {weightDelta > 0 ? `+${weightDelta}` : weightDelta} kg
                                    </span>
                                  )}
                                  {fatDelta !== null && (
                                    <span
                                      className={`font-bold font-mono flux-num ${
                                        fatDelta < 0 ? "text-emerald-600" : "text-amber-600"
                                      }`}
                                    >
                                      · {fatDelta > 0 ? `+${fatDelta}` : fatDelta}% grasa
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className={`w-7 h-7 rounded-lg bg-[#F0F4FA] flex items-center justify-center text-[#6B7A8D] shrink-0 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}>
                                <ChevronDown className="w-4 h-4" />
                              </div>
                            </button>

                            {/* Evaluaciones de este plan (desplegable) */}
                            {expanded && (
                              <div className="mt-3 pt-2.5 border-t border-[#F0F4FA]">
                                {planEvals.length === 0 ? (
                                  <div className="text-xs text-[#94A3B8] italic py-2 md:py-3 md:bg-white/60 md:rounded-xl md:px-4 md:border md:border-dashed md:border-[#E2E8F0]">
                                    Sin evaluaciones corporales registradas durante este plan.
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y divide-[#F0F4FA] md:divide-y-0 md:gap-3">
                                    {planEvals.map((ev) => {
                                      const evGoal = ev.eval_objetivo ? getGoalPresetInfo(ev.eval_objetivo)?.title : null;
                                      const evMetodo = ev.metodo_evaluacion ? getMetodoLabel(ev.metodo_evaluacion) : null;
                                      return (
                                      <div
                                        key={ev.id}
                                        className="py-2.5 first:pt-1 last:pb-0 md:bg-white md:border md:border-[#E2E8F0] md:rounded-xl md:p-3.5 md:first:pt-3.5 md:last:pb-3.5 flex flex-col justify-between gap-2 md:gap-2.5 md:hover:shadow-xs transition-shadow"
                                      >
                                        <div className="flex items-baseline justify-between gap-2 flex-wrap">
                                          <span className="text-xs font-bold text-[#0B1929] flex items-center gap-1.5 whitespace-nowrap">
                                            <Calendar className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                                            {fmtDate(ev.fecha)}
                                          </span>
                                          {(evGoal || evMetodo) && (
                                            <span className="text-[11px] font-medium text-[#6B7A8D] truncate">
                                              {[evGoal, evMetodo].filter(Boolean).join(" · ")}
                                            </span>
                                          )}
                                        </div>

                                        <div className="grid grid-cols-3 gap-2 text-center py-1.5 bg-[#F8FAFC] rounded-lg border-0 md:border md:border-[#E2E8F0]/60">
                                          <div>
                                            <span className="text-[10px] text-[#6B7A8D] block">Peso</span>
                                            <span className="text-xs font-bold text-[#0B1929] font-mono flux-num">
                                              {ev.peso ? `${ev.peso} kg` : "—"}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] text-[#6B7A8D] block">Grasa</span>
                                            <span className="text-xs font-bold text-[#0B1929] font-mono flux-num">
                                              {ev.grasa_pct ? `${ev.grasa_pct}%` : "—"}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] text-[#6B7A8D] block">M. Magra</span>
                                            <span className="text-xs font-bold text-[#0B1929] font-mono flux-num">
                                              {ev.masa_libre_grasa ? `${ev.masa_libre_grasa} kg` : "—"}
                                            </span>
                                          </div>
                                        </div>

                                        {/* Check-in de Sensaciones (las 5 métricas completas) */}
                                        {Boolean(
                                          ev.checkin_energia ||
                                            ev.checkin_saciedad ||
                                            ev.checkin_digestion ||
                                            ev.checkin_descanso ||
                                            ev.nivel_estres ||
                                            ev.checkin_observaciones
                                        ) && (
                                          <div className="text-[11px] text-[#6B7A8D] pt-1 space-y-1.5">
                                            <div className="font-semibold text-[#0B1929]">Check-in</div>
                                            <div className="flex items-center gap-1.5 flex-wrap font-mono flux-num text-[#0B1929]">
                                              {ev.checkin_energia && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F7F9FC] font-semibold">
                                                  <Zap className="w-3 h-3 text-amber-500" />
                                                  <span>Energía {ev.checkin_energia}/5</span>
                                                </span>
                                              )}
                                              {ev.checkin_saciedad && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F7F9FC] font-semibold">
                                                  <Utensils className="w-3 h-3 text-emerald-600" />
                                                  <span>Saciedad {ev.checkin_saciedad}/5</span>
                                                </span>
                                              )}
                                              {ev.checkin_digestion && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F7F9FC] font-semibold">
                                                  <Stethoscope className="w-3 h-3 text-purple-600" />
                                                  <span>Digestión {ev.checkin_digestion}/5</span>
                                                </span>
                                              )}
                                              {ev.checkin_descanso && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F7F9FC] font-semibold">
                                                  <Moon className="w-3 h-3 text-indigo-500" />
                                                  <span>Sueño {ev.checkin_descanso}/5</span>
                                                </span>
                                              )}
                                              {ev.nivel_estres && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F7F9FC] font-semibold">
                                                  <AlertCircle className="w-3 h-3 text-[var(--brand-primary)]" />
                                                  <span>Estrés {ev.nivel_estres}/5</span>
                                                </span>
                                              )}
                                            </div>
                                            {ev.checkin_observaciones && (
                                              <p className="line-clamp-2 italic text-[#475569]">
                                                "{ev.checkin_observaciones}"
                                              </p>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-white rounded-none md:rounded-3xl p-8 text-center shadow-none md:shadow-sm border-t md:border border-[#E2E8F0]">
                <Scale className="w-12 h-12 text-[#9BA5B0] mx-auto mb-4" />
                <h3 className="text-lg font-bold text-[#0B1929] mb-2">Sin métricas de composición</h3>
                <p className="text-sm text-[#6B7A8D]">
                  {isSelfManaged ? "Aún no has registrado ninguna evaluación física." : "Tu nutriólogo aún no ha registrado evaluaciones físicas."}
                </p>
              </div>
            )}
          </>
        )}

        {/* ── PESTAÑA DEDICADA: DESARROLLO MUSCULAR ── */}
        {view === 'muscular' && (
          <div className="relative">
            {isEstandar && (
              <div
                onClick={() => openPaywall("metricas")}
                className="absolute inset-0 z-50 backdrop-blur-md bg-white/85 rounded-none md:rounded-3xl flex flex-col items-center justify-center p-6 text-center border-t md:border border-[#E2E8F0] shadow-none md:shadow-sm animate-in fade-in cursor-pointer hover:bg-white/95 transition-all active:scale-[0.99]"
              >
                <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200/80 flex items-center justify-center mb-3 shadow-xs">
                  <Lock size={28} className="text-amber-600" />
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-[#0B1929] mb-1.5">Desarrollo Muscular Premium</h3>
                <p className="text-[#6B7A8D] text-xs sm:text-sm max-w-sm mb-4 leading-relaxed">
                  Descubre qué músculos han crecido más, obtén tu rango de atleta y visualiza tu mapa de calor según tu entrenamiento real.
                </p>
                <span className="text-xs uppercase tracking-wider font-bold text-amber-800 bg-amber-50 border border-amber-200/90 px-4 py-2 rounded-xl shadow-2xs flex items-center gap-1.5 hover:bg-amber-100 transition-colors">
                  <Sparkles className="w-4 h-4 text-amber-600" /> Toca para desbloquear con FLUX Pro
                </span>
              </div>
            )}

            <div className={`bg-white rounded-none md:rounded-3xl px-4 pt-2.5 pb-5 md:p-8 shadow-none md:shadow-sm border-t-0 md:border border-[#E2E8F0] overflow-hidden relative ${isEstandar ? 'pointer-events-none select-none opacity-40 blur-sm' : ''}`}>
              {/* Resumen superior compacto */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 mb-3 md:mb-7 pb-0 md:pb-4 md:border-b md:border-[#F0F4FA] relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base md:text-lg font-bold text-[#0B1929]">Desarrollo Muscular</h2>
                    <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                      Progreso de fuerza y consistencia según tu historial de entrenamiento.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowXpHelp(prev => !prev)}
                    aria-label="¿Cómo ganar XP?"
                    title="¿Cómo ganar XP?"
                    className={`sm:hidden w-8 h-8 rounded-xl border transition-all cursor-pointer inline-flex items-center justify-center shrink-0 ${
                      showXpHelp
                        ? "bg-[var(--brand-primary-light)] border-[var(--brand-primary)]/30 text-[var(--brand-primary)]"
                        : "bg-[#F8FAFC] border-[#E2E8F0] text-[#6B7A8D] hover:text-[#0B1929]"
                    }`}
                  >
                    <HelpCircle className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {muscleSummary.totalCount > 0 && (
                    <div className="inline-flex items-center gap-1.5 bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1.5 rounded-xl">
                      <Award className="w-3.5 h-3.5 shrink-0" style={{ color: muscleSummary.rank.color }} />
                      <span className="text-xs font-bold font-mono flux-num" style={{ color: muscleSummary.rank.color }}>
                        {muscleSummary.rank.name} · {muscleSummary.avgXp} XP
                      </span>
                    </div>
                  )}

                  {muscleSummary.totalCount > 0 && (
                    <div className="inline-flex items-center gap-1.5 bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1.5 rounded-xl text-xs font-bold text-[#0B1929]">
                      <span className="font-mono flux-num">{muscleSummary.activeCount}/{muscleSummary.totalCount}</span>
                      <span className="text-[11px] font-normal text-[#6B7A8D]">activos</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowXpHelp(prev => !prev)}
                    className={`hidden sm:inline-flex h-[34px] px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer items-center gap-1.5 ${
                      showXpHelp
                        ? "bg-[var(--brand-primary-light)] border-[var(--brand-primary)]/30 text-[var(--brand-primary)]"
                        : "bg-white border-[#E2E8F0] text-[#6B7A8D] hover:text-[#0B1929]"
                    }`}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>¿Cómo ganar XP?</span>
                  </button>
                </div>
              </div>

              {/* Explicación colapsable de XP */}
              {showXpHelp && (
                <div className="mb-6 bg-[var(--brand-primary-light)]/50 border border-[var(--brand-primary)]/20 rounded-2xl p-4 flex gap-3 text-left relative z-10 animate-in fade-in">
                  <div className="hidden sm:block text-[var(--brand-primary)] shrink-0 mt-0.5">
                    <TrendingUp size={18} />
                  </div>
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs md:text-sm font-bold text-[#0B1929]">¿Cómo ganar puntos de experiencia (XP)?</h4>
                      <button
                        type="button"
                        onClick={() => setShowXpHelp(false)}
                        className="text-[#6B7A8D] hover:text-[#0B1929] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-[#6B7A8D] leading-relaxed">
                      <strong className="text-[#0B1929]">1. Consistencia:</strong> Ganas <strong>+10 XP</strong> por cada semana que entrenes un músculo.<br />
                      <strong className="text-[#0B1929]">2. Sobrecarga Progresiva:</strong> Ganas XP extra equivalente al <strong>% de fuerza estimada (1RM)</strong> que mejores respecto a tu marca anterior.<br />
                      <span className="text-amber-600 font-bold mt-1 block">Si dejas de entrenar un músculo durante una semana completa, perderás -15 XP en esa zona.</span>
                    </p>
                  </div>
                </div>
              )}

              {(() => {
                const bodyData = getBodyData(groupAvg);
                const handleMuscleClick = ({ muscle }) => {
                  const mappedGroup = MUSCLE_SVG_TO_GROUP[muscle];
                  if (!mappedGroup) return;
                  setSelectedMuscle((prev) => (prev === mappedGroup ? null : mappedGroup));
                };
                const selectedXp = selectedMuscle ? (groupAvg[selectedMuscle] || 0) : 0;
                const selectedRank = selectedMuscle ? getRank(selectedXp) : null;
                const selectedLabel = selectedMuscle ? (GROUP_LABELS[selectedMuscle] || selectedMuscle.replace(/_/g, " ")) : "";

                return (
                  <div className="flex flex-col lg:flex-row items-center lg:items-start justify-between gap-6 lg:gap-10 relative z-10">
                    <div className="flex flex-col items-center w-full lg:w-[370px] shrink-0">
                      <div
                        className="flex justify-center gap-2 sm:gap-4 w-full max-w-[360px] mx-auto pb-3"
                        style={{ filter: "drop-shadow(0 0 14px color-mix(in srgb, var(--brand-primary) 22%, transparent))" }}
                      >
                        <div className="w-1/2 flex justify-center">
                          <Model
                            bodyType={currentBodyType}
                            data={bodyData}
                            bodyColor={MODEL_BODY_COLOR}
                            highlightedColors={MODEL_HIGHLIGHT_COLORS}
                            onClick={handleMuscleClick}
                            svgStyle={{ overflow: "visible" }}
                            style={{ width: '100%', maxWidth: '11rem', padding: '0.25rem' }}
                            type="anterior"
                          />
                        </div>
                        <div className="w-1/2 flex justify-center">
                          <Model
                            bodyType={currentBodyType}
                            data={bodyData}
                            bodyColor={MODEL_BODY_COLOR}
                            highlightedColors={MODEL_HIGHLIGHT_COLORS}
                            onClick={handleMuscleClick}
                            svgStyle={{ overflow: "visible" }}
                            style={{ width: '100%', maxWidth: '11rem', padding: '0.25rem' }}
                            type="posterior"
                          />
                        </div>
                      </div>

                      {selectedMuscle && selectedRank && (
                        <div className="mt-2 inline-flex items-center gap-2 bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-1.5 rounded-xl text-xs animate-in fade-in">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: selectedRank.color }} />
                          <span className="font-bold text-[#0B1929] capitalize">{selectedLabel}</span>
                          <span className="text-[#9BA5B0]">·</span>
                          <span className="font-bold" style={{ color: selectedRank.color }}>{selectedRank.name}</span>
                          <span className="font-mono flux-num text-[#6B7A8D]">{selectedXp} XP</span>
                          <button
                            type="button"
                            onClick={() => setSelectedMuscle(null)}
                            className="text-[#9BA5B0] hover:text-[#0B1929] ml-0.5 cursor-pointer"
                            aria-label="Cerrar selección"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="md:bg-[#F8FAFC] md:border md:border-[#E2E8F0] md:rounded-2xl p-0 md:p-5 w-full flex-1">
                      <div className="flex items-center justify-between mb-3">
                        <p className="text-[11px] font-bold text-[#6B7A8D] tracking-widest uppercase">RANGOS POR GRUPO</p>
                        <span className="hidden sm:inline text-[10px] font-semibold text-[#9BA5B0]">Toca un músculo para inspeccionar</span>
                      </div>
                      {Object.keys(groupAvg).length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {Object.entries(groupAvg).sort((a, b) => b[1] - a[1]).map(([g, xp]) => {
                            const rank = getRank(xp);
                            const nextRank = getNextRank(xp);
                            const pctToNext = nextRank
                              ? Math.min(100, Math.max(0, Math.round(((xp - rank.min) / (nextRank.min - rank.min)) * 100)))
                              : 100;
                            const remaining = nextRank ? Math.max(0, nextRank.min - xp) : 0;
                            const label = GROUP_LABELS[g] || g.replace(/_/g, " ");
                            const isSelected = selectedMuscle === g;
                            return (
                              <div
                                key={g}
                                onClick={() => setSelectedMuscle((prev) => (prev === g ? null : g))}
                                className={`bg-[#F8FAFC] md:bg-white rounded-xl px-3.5 py-2.5 shadow-none md:shadow-[0_1px_2px_rgba(11,25,41,0.02)] space-y-2 transition-all cursor-pointer border ${
                                  isSelected
                                    ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/20"
                                    : "border-[#E2E8F0]/70 md:border-[#E2E8F0] hover:border-[var(--brand-primary)]/40"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: rank.color }} />
                                    <span className="text-xs md:text-sm font-semibold text-[#0B1929] truncate capitalize">{label}</span>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <span className="text-xs font-bold whitespace-nowrap" style={{ color: rank.color }}>{rank.name}</span>
                                    <span className="text-[10px] font-mono flux-num text-[#6B7A8D] ml-1.5">{xp} XP</span>
                                  </div>
                                </div>

                                {/* Barra de progreso al siguiente rango */}
                                <div>
                                  <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                                    <div
                                      className="h-full rounded-full transition-all duration-500"
                                      style={{ width: `${pctToNext}%`, background: rank.color }}
                                    />
                                  </div>
                                  <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mt-1">
                                    <span>{nextRank ? `Faltan ${remaining} XP` : "Rango máximo"}</span>
                                    {nextRank && <span className="font-semibold text-[#6B7A8D]">{nextRank.name}</span>}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-sm text-[#6B7A8D] text-center py-6">Aún no hay suficiente historial de entrenamiento para calcular avances.</p>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Leyenda compacta de rangos */}
              <div className="mt-6 md:mt-8 pt-5 border-t border-[#E2E8F0]">
                <p className="text-[10px] font-bold text-[#6B7A8D] tracking-widest text-center mb-3">ESCALA DE EVOLUCIÓN</p>
                <div className="flex flex-wrap justify-center gap-1.5 md:gap-2.5">
                  {[...RANKS].slice(1).reverse().map(r => (
                    <div key={r.name} className="flex items-center gap-1.5 bg-[#F8FAFC] px-2.5 py-1 rounded-full border border-[#E2E8F0]/80">
                      <div className="w-2 h-2 rounded-full" style={{ background: r.color }} />
                      <span className="text-[10px] font-bold text-[#0B1929] uppercase">{r.name}</span>
                      <span className="text-[10px] font-semibold text-[#9BA5B0]">{r.min} XP</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── PESTAÑA GALERÍA ── */}
        {view === 'galeria' && (
          <div className="space-y-3 md:space-y-5 pt-0">
            <input
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              ref={fileInputRef}
              onChange={handlePersonalUpload}
            />

            {/* ── BARRA COMPACTA DE FILTROS DE GALERÍA (solo cuando hay fotos) ── */}
            {unifiedPhotos.length > 0 && (
              <div className="px-3 md:px-0">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-1.5 overflow-x-auto scroll-hide pb-0.5">
                    <button
                      type="button"
                      onClick={() => setGalleryFilter('todas')}
                      className={`h-[36px] px-3.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                        galleryFilter === 'todas'
                          ? 'bg-[var(--brand-primary)] text-white'
                          : 'bg-white text-[#6B7A8D] hover:text-[#0B1929]'
                      }`}
                    >
                      Todas ({unifiedPhotos.length})
                    </button>

                    {evalCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setGalleryFilter('evaluaciones')}
                        className={`h-[36px] px-3.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                          galleryFilter === 'evaluaciones'
                            ? 'bg-[var(--brand-primary)] text-white'
                            : 'bg-white text-[#6B7A8D] hover:text-[#0B1929]'
                        }`}
                      >
                        <Stethoscope size={13} />
                        <span>{isSelfManaged ? 'Evaluaciones' : 'Nutriólogo'} ({evalCount})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setGalleryFilter('personales')}
                      className={`h-[36px] px-3.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                        galleryFilter === 'personales'
                          ? 'bg-[var(--brand-primary)] text-white'
                          : 'bg-white text-[#6B7A8D] hover:text-[#0B1929]'
                      }`}
                    >
                      <Lock size={13} />
                      <span>Mis Fotos ({personalCount})</span>
                    </button>
                  </div>

                  <p className="hidden md:block text-xs text-[#6B7A8D] font-mono flux-num">
                    {filteredPhotos.length} foto{filteredPhotos.length === 1 ? '' : 's'}
                  </p>
                </div>
              </div>
            )}

            {/* ── BANNER DE SUBIDA OPTIMISTA ── */}
            {uploadingPersonal && (
              <div className="mx-3 md:mx-0 flex items-center gap-2.5 bg-blue-50 border border-blue-200 text-blue-700 px-4 py-2.5 rounded-2xl text-xs font-bold animate-pulse">
                <UploadCloud size={17} className="animate-bounce shrink-0" />
                <span>Subiendo y comprimiendo tus fotos de forma segura en tu galería privada...</span>
              </div>
            )}

            {/* ── GRID DE FOTOS LIMPIO ── */}
            {loadingPersonalPhotos && paginatedPhotos.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 md:gap-4 px-3 md:px-0">
                {Array.from({ length: 8 }, (_, idx) => (
                  <div
                    key={idx}
                    className="aspect-[4/5] rounded-2xl bg-[#E9EEF5] animate-pulse border border-[#E2E8F0]"
                  />
                ))}
              </div>
            ) : paginatedPhotos.length > 0 ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 md:gap-4 px-3 md:px-0">
                  {paginatedPhotos.map((p, localIdx) => {
                    const globalIdx = (safeGalleryPage - 1) * PHOTOS_PER_PAGE + localIdx;
                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          if (!p.isUploading) setLightboxIndex(globalIdx);
                        }}
                        className={`relative aspect-[4/5] rounded-2xl overflow-hidden border border-[#E2E8F0] shadow-2xs transition-all duration-300 group bg-gray-100 ${
                          p.isUploading ? "cursor-wait opacity-80" : "cursor-pointer hover:shadow-lg"
                        }`}
                      >
                        <CachedImage
                          src={p.url}
                          alt={p.label}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          fallback={
                            p.type === 'evaluacion' ? (
                              <ImageIcon size={32} className="text-[#9BA5B0] m-auto" />
                            ) : (
                              <Camera size={32} className="text-[#9BA5B0] m-auto" />
                            )
                          }
                        />

                        {p.isUploading && (
                          <div className="absolute inset-0 bg-black/45 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 z-20 text-white">
                            <UploadCloud size={22} className="animate-bounce" />
                            <span className="text-[11px] font-bold">Subiendo...</span>
                          </div>
                        )}

                        {/* Gradiente inferior para legibilidad */}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent opacity-85 group-hover:opacity-95 transition-opacity pointer-events-none" />

                        {/* Insignia superior + acciones hover solo en escritorio */}
                        <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-1.5 z-10">
                          {p.type === 'evaluacion' ? (
                            <span className="bg-blue-600/90 backdrop-blur-xs text-white text-[9px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 shadow-sm">
                              <Stethoscope size={10} />
                              <span>{isSelfManaged ? 'Evaluación' : 'Nutriólogo'}</span>
                            </span>
                          ) : (
                            <span className="bg-emerald-600/90 backdrop-blur-xs text-white text-[9px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 shadow-sm">
                              <Lock size={10} />
                              <span>Privada</span>
                            </span>
                          )}

                          {/* Acciones flotantes solo en hover de escritorio (en móvil se abren desde el visor fullscreen) */}
                          {!p.isUploading && (
                            <div className="hidden sm:flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              {comparablePhotos.length >= 2 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleStartComparisonWithPhoto(p);
                                  }}
                                  title="Comparar esta foto"
                                  className="w-7 h-7 rounded-full bg-white/95 hover:bg-white text-[#0B1929] flex items-center justify-center shadow-md transition-all cursor-pointer"
                                >
                                  <Sparkles size={12} className="text-[var(--brand-primary)]" />
                                </button>
                              )}
                              {p.type === 'personal' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handlePersonalDelete(p.url);
                                  }}
                                  title="Eliminar foto"
                                  className="w-7 h-7 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center shadow-md transition-all cursor-pointer"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Información inferior */}
                        <div className="absolute bottom-2.5 inset-x-2.5 z-10 text-white">
                          <p className="text-xs font-bold truncate drop-shadow-xs">
                            {p.fecha ? fmtDate(p.fecha) : p.label}
                          </p>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            {p.peso && (
                              <span className="text-[10px] font-bold bg-white/20 backdrop-blur-xs px-1.5 py-0.5 rounded text-slate-100">
                                {p.peso} kg
                              </span>
                            )}
                            {p.grasa_pct && (
                              <span className="text-[10px] font-semibold text-slate-200">
                                {p.grasa_pct}% grasa
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Paginación numerada (24 fotos por página) */}
                {galleryTotalPages > 1 && (
                  <div className="flex items-center justify-center gap-1.5 pt-2 pb-4 px-3 md:px-0">
                    <button
                      type="button"
                      onClick={() => setGalleryPage((p) => Math.max(1, p - 1))}
                      disabled={safeGalleryPage <= 1}
                      className="h-9 px-3 rounded-xl text-xs font-bold border border-[#E2E8F0] bg-white text-[#0B1929] hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Anterior</span>
                    </button>

                    <div className="flex items-center gap-1">
                      {Array.from({ length: galleryTotalPages }, (_, i) => i + 1).map((pageNum) => (
                        <button
                          key={pageNum}
                          type="button"
                          onClick={() => setGalleryPage(pageNum)}
                          className={`w-9 h-9 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            pageNum === safeGalleryPage
                              ? "bg-[var(--brand-primary)] text-white shadow-xs"
                              : "bg-white border border-[#E2E8F0] text-[#6B7A8D] hover:text-[#0B1929]"
                          }`}
                        >
                          {pageNum}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setGalleryPage((p) => Math.min(galleryTotalPages, p + 1))}
                      disabled={safeGalleryPage >= galleryTotalPages}
                      className="h-9 px-3 rounded-xl text-xs font-bold border border-[#E2E8F0] bg-white text-[#0B1929] hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1"
                    >
                      <span className="hidden sm:inline">Siguiente</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </>
            ) : (
              /* Estado vacío elegante (continuo en móvil, tarjeta en escritorio) */
              <div className="bg-white md:border md:border-[#E2E8F0] rounded-none md:rounded-3xl p-8 md:p-10 text-center md:max-w-md md:mx-auto shadow-none md:shadow-sm">
                <div className="w-14 h-14 bg-[#F0F4FA] rounded-2xl flex items-center justify-center mx-auto mb-3.5 text-[#6B7A8D]">
                  {galleryFilter === 'personales' ? <Lock size={26} /> : <Camera size={26} />}
                </div>
                <h4 className="text-sm font-bold text-[#0B1929] mb-1">
                  {galleryFilter === 'personales'
                    ? 'No tienes fotos personales'
                    : galleryFilter === 'evaluaciones'
                    ? 'Sin fotos de evaluaciones'
                    : 'Galería sin fotos registradas'}
                </h4>
                <p className="text-xs text-[#6B7A8D] mb-5">
                  {galleryFilter === 'personales'
                    ? 'Registra fotos privadas para monitorear tu propio cambio físico con total privacidad.'
                    : galleryFilter === 'evaluaciones'
                    ? (isSelfManaged
                        ? 'Agrega fotos en tus evaluaciones físicas desde Mi Plan para visualizarlas aquí.'
                        : 'Tu nutriólogo o entrenador agregará fotos en tus consultas físicas.')
                    : 'Comienza subiendo tus fotos para ver tu evolución en el comparador.'}
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[var(--brand-primary)] text-white hover:opacity-90 shadow-sm cursor-pointer inline-flex items-center gap-2"
                >
                  <Camera size={14} />
                  <span>{galleryFilter === 'evaluaciones' ? 'Subir foto personal' : 'Subir mi primera foto'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {view === 'actividad' && (
          <Suspense fallback={<div className="p-4 md:p-0"><MetricsSkeleton /></div>}>
            <Pasos
              cliente={cliente}
              isActive={isActive && view === 'actividad'}
              ultimoPeso={ultimoPeso ?? (parseFloat(current?.peso) || null)}
              ultimaEstatura={ultimaEstatura ?? (parseFloat(current?.estatura) || null)}
              sexoFallback={sexoFallback}
              metaPasos={metaPasos}
              isSelfManaged={isSelfManaged}
              embedded={true}
            />
          </Suspense>
        )}
      </div>

      {/* ── MODAL LIGHTBOX FULLSCREEN ESTILO INSTAGRAM ── */}
      {lightboxIndex !== null && filteredPhotos[lightboxIndex] && (() => {
        const currentPhoto = filteredPhotos[lightboxIndex];
        return (
          <div
            className="fixed inset-0 z-[120] bg-black/95 backdrop-blur-md flex flex-col justify-between animate-fadeIn select-none"
            onClick={() => setLightboxIndex(null)}
          >
            {/* Barra superior del visor */}
            <div
              className="px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between text-white border-b border-white/10 z-20 bg-black/40"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 sm:gap-3">
                {currentPhoto.type === 'evaluacion' ? (
                  <span className="bg-blue-600 text-white text-[10px] sm:text-xs font-bold px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-sm">
                    <Stethoscope size={13} />
                    <span>{isSelfManaged ? 'Evaluación Física' : 'Evaluación Nutricional'}</span>
                  </span>
                ) : (
                  <span className="bg-emerald-600 text-white text-[10px] sm:text-xs font-bold px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-sm">
                    <Lock size={13} />
                    <span>Foto Personal Privada</span>
                  </span>
                )}
                <span className="text-xs text-slate-300 font-semibold hidden sm:inline">
                  {currentPhoto.fecha ? fmtDate(currentPhoto.fecha) : currentPhoto.label}
                </span>
              </div>

              <div className="flex items-center gap-2 sm:gap-3">
                <span className="text-xs text-slate-300 font-bold bg-white/10 px-2 py-0.5 rounded-md">
                  {lightboxIndex + 1} / {filteredPhotos.length}
                </span>
                <button
                  onClick={() => setLightboxIndex(null)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Viewport Central con botones Anterior / Siguiente y Swipe táctil */}
            <div
              className="flex-1 relative flex items-center justify-center p-2 sm:p-6 overflow-hidden"
              onTouchStart={(e) => {
                touchStartXRef.current = e.touches[0].clientX;
              }}
              onTouchEnd={(e) => {
                if (touchStartXRef.current === null) return;
                const diff = touchStartXRef.current - e.changedTouches[0].clientX;
                if (diff > 50) handleNextLightbox();
                else if (diff < -50) handlePrevLightbox();
                touchStartXRef.current = null;
              }}
            >
              {/* Botón Anterior */}
              {filteredPhotos.length > 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrevLightbox();
                  }}
                  className="absolute left-3 sm:left-6 z-20 w-11 h-11 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 flex items-center justify-center transition-all cursor-pointer shadow-lg"
                  title="Foto anterior"
                >
                  <ChevronLeft size={24} />
                </button>
              )}

              {/* Botón Siguiente */}
              {filteredPhotos.length > 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNextLightbox();
                  }}
                  className="absolute right-3 sm:right-6 z-20 w-11 h-11 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 flex items-center justify-center transition-all cursor-pointer shadow-lg"
                  title="Foto siguiente"
                >
                  <ChevronRight size={24} />
                </button>
              )}

              {/* Imagen activa */}
              <CachedImage
                src={currentPhoto.url}
                alt="Foto ampliada"
                className="max-h-[70vh] sm:max-h-[75vh] w-auto max-w-[95vw] object-contain rounded-2xl shadow-2xl transition-all"
                onClick={(e) => e.stopPropagation()}
              />
            </div>

            {/* Barra inferior de detalles y acciones rápidas */}
            <div
              className="px-4 py-3 sm:px-8 sm:py-4 bg-[#0B1929]/90 border-t border-white/10 text-white flex flex-col sm:flex-row items-center justify-between gap-3 z-20"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 flex-wrap justify-center sm:justify-start">
                <div>
                  <p className="text-xs sm:text-sm font-bold text-white">
                    {currentPhoto.fecha ? fmtDate(currentPhoto.fecha) : currentPhoto.label}
                  </p>
                  {currentPhoto.notas && (
                    <p className="text-[11px] text-slate-300 max-w-md truncate">
                      {currentPhoto.notas}
                    </p>
                  )}
                </div>

                {(currentPhoto.peso || currentPhoto.grasa_pct || currentPhoto.musculo_pct) && (
                  <div className="flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-xl border border-white/15 text-xs font-semibold">
                    {currentPhoto.peso && <span>{currentPhoto.peso} kg</span>}
                    {currentPhoto.grasa_pct && <span>• {currentPhoto.grasa_pct}% grasa</span>}
                    {currentPhoto.musculo_pct && <span>• {currentPhoto.musculo_pct} kg músculo</span>}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {comparablePhotos.length >= 2 && !currentPhoto.isUploading && (
                  <button
                    type="button"
                    onClick={() => handleStartComparisonWithPhoto(currentPhoto)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[var(--brand-primary)] text-white hover:opacity-90 transition-opacity cursor-pointer shadow-sm"
                  >
                    <Sparkles size={14} />
                    <span>Comparar esta foto</span>
                  </button>
                )}

                {!currentPhoto.isUploading && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadOrShareMedia({
                        url: currentPhoto.url,
                        fileName: `FLUX_Foto_${currentPhoto.fecha || "Progreso"}.jpg`,
                        title: `Progreso ${cliente?.nombre || "FLUX"}`,
                      })
                    }
                    className="p-2 rounded-xl text-slate-300 hover:text-white bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
                    title="Guardar o compartir imagen"
                  >
                    <Download size={16} />
                  </button>
                )}

                {currentPhoto.type === 'personal' && !currentPhoto.isUploading && (
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxIndex(null);
                      handlePersonalDelete(currentPhoto.url);
                    }}
                    className="p-2 rounded-xl text-rose-300 hover:text-rose-100 bg-rose-500/20 hover:bg-rose-500/30 transition-colors cursor-pointer"
                    title="Eliminar foto personal"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── MODAL COMPARADOR ANTES VS DESPUÉS ── */}
      {showComparator && comparablePhotos.length >= 2 && (
        <div
          onClick={() => setShowComparator(false)}
          className="fixed inset-0 z-[110] bg-[#0B1929]/65 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-4xl bg-white rounded-t-3xl md:rounded-3xl max-h-[94dvh] md:max-h-[90vh] overflow-y-auto shadow-2xl border-t md:border border-[#E2E8F0] modal-safe-footer"
          >
            <BeforeAfterComparator
              photos={comparablePhotos}
              brand={brand}
              clienteNombre={cliente?.nombre}
              initialBeforeIdx={comparatorBeforeIdx}
              initialAfterIdx={comparatorAfterIdx}
              onClose={() => setShowComparator(false)}
              isActive={isActive && showComparator && comparablePhotos.length >= 2 && lightboxIndex === null && !confirmDelete}
              embedded
            />
          </div>
        </div>
      )}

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

      <UpgradeModal
        isOpen={paywallOpen}
        onClose={() => setPaywallOpen(false)}
        feature={paywallFeature}
        clienteData={cliente}
        onNavigateMembresia={() => {
          setPaywallOpen(false);
          window.dispatchEvent(new CustomEvent("flux:navigate-tab", { detail: { tab: "membresia" } }));
        }}
      />
    </div>
  );
}

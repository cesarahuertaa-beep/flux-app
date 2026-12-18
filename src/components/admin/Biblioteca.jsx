import { useState, useEffect, useMemo, useRef } from "react";
import { GRUPOS_MUSCULARES, GRUPO_LABELS, matchMuscleGroup, normalizeMuscleGroup } from "../../lib/constants";
import { dbGet, dbPost, dbPatch, dbDel, invalidateCache, storageUpload, storageDelete, extractStorageBucketAndPath } from "../../lib/supabase";
import {
  Plus,
  Search,
  Trash2,
  Edit2,
  Image as ImageIcon,
  Dumbbell,
  Play,
  Video,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  Utensils,
  Apple,
  Flame,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  FileText,
  Upload,
  Loader2,
  Sparkles,
  Eye,
  Archive,
  ArchiveRestore,
  GitMerge
} from "lucide-react";
import { useBackButton } from "../../lib/backButtonHandler";
import { CustomSelect } from "../ui/CustomSelect";
import { ConfirmModal } from "../ui/ConfirmModal";
import { ActionMenu } from "../ui/ActionMenu";
import { CachedImage } from "../../lib/mediaCache";
import {
  peekCustomPlatillos,
  peekCustomIngredientes,
  fetchCustomPlatillos,
  fetchCustomIngredientes,
  upsertCustomPlatilloItem,
  deleteCustomPlatilloItem,
  upsertCustomIngredienteItem,
  deleteCustomIngredienteItem,
  CATEGORIAS_PLATILLOS,
  CATEGORIAS_INGREDIENTES
} from "../../lib/customCatalogs";
import {
  SMAE_GROUPS,
  SMAE_GROUPS_MAP,
  calculateSmaeTotals,
  estimateMealSmaeMap
} from "../../lib/smaeData";
import { DISH_RESTRICTION_OPTIONS } from "../../lib/foodPhotoCatalog";
import {
  buscarIngredientes,
  resolveDishStructuredIngredients,
  computeSmaeFromIngredientItems,
  formatIngredientSmaePortion,
  getIngredientesCatalog,
} from "../../lib/ingredientsCatalog";
import { generateDishFromIngredientsWithAi } from "../../lib/clinicalAi";

export function Biblioteca({ biblioteca, onUpdate, onOptimisticChange, setMsg, isSuperadmin, onBack }) {
  // ── Sub-pestaña activa ("ejercicios" | "platillos" | "ingredientes") ──
  const [subtab, setSubtab] = useState("ejercicios");
  const [deletingItem, setDeletingItem] = useState(false);

  const deleteStorageUrlQuietly = (url) => {
    const loc = extractStorageBucketAndPath(url);
    if (loc) {
      storageDelete(loc.bucket, loc.path).catch(() => {});
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. ESTADOS DE EJERCICIOS
  // ─────────────────────────────────────────────────────────────────────────────
  const [showEjModal, setShowEjModal]     = useState(false);
  const [editEj, setEditEj]               = useState(null);
  const [deleteEjModal, setDeleteEjModal] = useState(null);
  const [formEj, setFormEj]               = useState({ nombre: "", grupo_muscular: "pecho", gif_url: "" });
  const [savingEj, setSavingEj]           = useState(false);
  const [uploadingEj, setUploadingEj]     = useState(false);
  const [filtroGrupoEj, setFiltroGrupoEj] = useState("Todos");
  const [busquedaEj, setBusquedaEj]       = useState("");
  const [previewEj, setPreviewEj]         = useState(null);
  const [estadoFiltroEj, setEstadoFiltroEj] = useState("activos"); // "activos" | "archivados" | "todos"
  const [archivingIds, setArchivingIds]     = useState(() => new Set());
  const [mergeMode, setMergeMode]           = useState(false);
  const [mergeSelectedIds, setMergeSelectedIds] = useState([]);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergeSurvivorId, setMergeSurvivorId] = useState("");
  const [mergingEj, setMergingEj]           = useState(false);

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. ESTADOS DE PLATILLOS
  // ─────────────────────────────────────────────────────────────────────────────
  const [platillos, setPlatillos]                     = useState(() => peekCustomPlatillos());
  const [showPlatilloModal, setShowPlatilloModal]     = useState(false);
  const [editPlatillo, setEditPlatillo]               = useState(null);
  const [deletePlatilloModal, setDeletePlatilloModal] = useState(null);
  const [recipePreviewModal, setRecipePreviewModal]   = useState(null);
  const [savingPlatillo, setSavingPlatillo]           = useState(false);
  const [uploadingPlatillo, setUploadingPlatillo]     = useState(false);
  const [filtroCatPlatillo, setFiltroCatPlatillo]     = useState("todos");
  const [busquedaPlatillo, setBusquedaPlatillo]       = useState("");
  const [platilloIngSearch, setPlatilloIngSearch]     = useState("");
  const [platilloIngCat, setPlatilloIngCat]           = useState("todos");
  const [showPlatilloIngCatalog, setShowPlatilloIngCatalog] = useState(true);
  const [formPlatillo, setFormPlatillo]               = useState({
    nombre: "",
    categoria: "desayuno",
    calorias: 0,
    proteina: 0,
    carbohidratos: 0,
    grasas: 0,
    foto_url: "",
    texto: "",
    keywordsStr: "",
    ingredientes_smae: [],
    pendienteIa: true,
    smae_equivalentes: {},
    tags_restriccion: []
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. ESTADOS DE ALIMENTOS EQUIVALENTES SMAE
  // ─────────────────────────────────────────────────────────────────────────────
  const [ingredientes, setIngredientes]                   = useState(() => peekCustomIngredientes());
  const [showIngModal, setShowIngModal]                   = useState(false);
  const [editIng, setEditIng]                             = useState(null);
  const [deleteIngModal, setDeleteIngModal]               = useState(null);
  const [savingIng, setSavingIng]                         = useState(false);
  const [uploadingIng, setUploadingIng]                   = useState(false);
  const [filtroCatIng, setFiltroCatIng]                   = useState("todos");
  const [busquedaIng, setBusquedaIng]                     = useState("");
  const [formIng, setFormIng]                             = useState({
    nombre: "",
    categoria: "verduras",
    smaeGroup: "verduras",
    cantidadBase: 1,
    unidadBase: "taza",
    gramosBase: 100,
    dietTags: [],
    foto: ""
  });

  // Sincronización en segundo plano de catálogos en Supabase Storage
  useEffect(() => {
    fetchCustomPlatillos().then(data => {
      if (Array.isArray(data) && data.length > 0) setPlatillos(data);
    });
    fetchCustomIngredientes().then(data => {
      if (Array.isArray(data) && data.length > 0) setIngredientes(data);
    });

    const onPlatillosUpdated = (e) => {
      if (Array.isArray(e.detail)) setPlatillos(e.detail);
    };
    const onIngredientesUpdated = (e) => {
      if (Array.isArray(e.detail)) setIngredientes(e.detail);
    };

    window.addEventListener("flux:platillos-updated", onPlatillosUpdated);
    window.addEventListener("flux:ingredientes-updated", onIngredientesUpdated);
    return () => {
      window.removeEventListener("flux:platillos-updated", onPlatillosUpdated);
      window.removeEventListener("flux:ingredientes-updated", onIngredientesUpdated);
    };
  }, []);

  useEffect(() => {
    if (subtab !== "ejercicios" && mergeMode) {
      setMergeMode(false);
      setMergeSelectedIds([]);
      setShowMergeModal(false);
    }
  }, [subtab, mergeMode]);

  useBackButton(!!previewEj || !!recipePreviewModal, () => {
    setPreviewEj(null);
    setRecipePreviewModal(null);
  }, 50);

  useBackButton(showMergeModal && !mergingEj, () => setShowMergeModal(false), 60);

  useBackButton(showEjModal || showPlatilloModal || showIngModal, () => {
    setShowEjModal(false);
    setShowPlatilloModal(false);
    setShowIngModal(false);
  }, 20);

  const formatBibliotecaError = (err, fallback = "Error de conexión") => {
    let raw = typeof err === "string" ? err : err?.message || "";
    try {
      if (raw.trim().startsWith("{")) {
        const parsed = JSON.parse(raw);
        if (parsed?.code === "23503" || String(parsed?.message || "").includes("ejercicios_biblioteca_id_fkey")) {
          return "Este ejercicio forma parte de rutinas activas y no puede eliminarse. Puedes archivarlo para ocultarlo en nuevas rutinas o fusionarlo si es un duplicado.";
        }
        if (parsed?.code === "42501") {
          return "No tienes permisos suficientes para realizar esta acción.";
        }
        if (parsed?.code === "42703" || parsed?.code === "PGRST204" || parsed?.code === "42883" || parsed?.code === "PGRST202") {
          return "Falta ejecutar el script SQL 'biblioteca_archivar_y_fusionar.sql' en Supabase.";
        }
        if (parsed?.message) raw = parsed.message;
      }
    } catch {}
    const low = raw.toLowerCase();
    if (low.includes("23503") || low.includes("ejercicios_biblioteca_id_fkey") || low.includes("foreign key")) {
      return "Este ejercicio forma parte de rutinas activas y no puede eliminarse. Puedes archivarlo para ocultarlo en nuevas rutinas o fusionarlo si es un duplicado.";
    }
    if (low.includes("42703") || low.includes("pgrst204") || low.includes("42883") || low.includes("pgrst202")) {
      return "Falta ejecutar el script SQL 'biblioteca_archivar_y_fusionar.sql' en Supabase.";
    }
    if (low.includes("42501") || low.includes("row-level security")) {
      return "No tienes permisos suficientes para realizar esta acción.";
    }
    return raw || fallback;
  };

  // ── Subida de Multimedia para Ejercicios ──
  const uploadGif = async (file) => {
    setUploadingEj(true);
    try {
      const ext = file.name.split(".").pop();
      const fname = `ej_${Date.now()}.${ext}`;
      const url = await storageUpload("ejercicios", fname, file);
      setFormEj(p => ({ ...p, gif_url: url }));
      setMsg(<div className="flex gap-2 items-center"><CheckCircle2 className="w-4 h-4 text-green-500" /> Archivo subido</div>);
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setUploadingEj(false);
  };

  // ── Subida de Foto para Platillos ──
  const uploadPlatilloFoto = async (file) => {
    setUploadingPlatillo(true);
    try {
      const ext = file.name.split(".").pop();
      const fname = `platillo_${Date.now()}.${ext}`;
      const url = await storageUpload("ejercicios", fname, file);
      setFormPlatillo(p => ({ ...p, foto_url: url }));
      setMsg(<div className="flex gap-2 items-center"><CheckCircle2 className="w-4 h-4 text-green-500" /> Fotografía subida</div>);
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setUploadingPlatillo(false);
  };

  // ── Subida de Foto para Ingredientes ──
  const uploadIngredienteFoto = async (file) => {
    setUploadingIng(true);
    try {
      const ext = file.name.split(".").pop();
      const fname = `ingrediente_${Date.now()}.${ext}`;
      const url = await storageUpload("ejercicios", fname, file);
      setFormIng(p => ({ ...p, foto: url }));
      setMsg(<div className="flex gap-2 items-center"><CheckCircle2 className="w-4 h-4 text-green-500" /> Imagen de ingrediente subida</div>);
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setUploadingIng(false);
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // ACCIONES DE EJERCICIOS
  // ─────────────────────────────────────────────────────────────────────────────
  const openNewEj = () => {
    setEditEj(null);
    setFormEj({ nombre: "", grupo_muscular: "pecho", gif_url: "" });
    setShowEjModal(true);
  };

  const openEditEj = (e) => {
    setEditEj(e);
    setFormEj({
      nombre: e.nombre,
      grupo_muscular: e.grupo_muscular || "pecho",
      gif_url: e.gif_url || ""
    });
    setShowEjModal(true);
  };

  const saveEj = async () => {
    if (!formEj.nombre.trim()) {
      setMsg(<div className="flex gap-2 items-center"><AlertCircle className="w-4 h-4 text-yellow-500" /> Escribe el nombre del ejercicio</div>);
      return;
    }
    setSavingEj(true);
    try {
      const payload = {
        nombre: formEj.nombre.trim(),
        grupo_muscular: formEj.grupo_muscular || "pecho",
        gif_url: formEj.gif_url || ""
      };
      const prevGifUrl = editEj?.gif_url || "";
      if (editEj) {
        await dbPatch(`biblioteca_ejercicios?id=eq.${editEj.id}`, payload);
        await dbPatch(`ejercicios?biblioteca_id=eq.${editEj.id}`, payload).catch(() => {});
        if (prevGifUrl && prevGifUrl !== payload.gif_url) {
          deleteStorageUrlQuietly(prevGifUrl);
        }
        if (typeof onOptimisticChange === "function") {
          onOptimisticChange((prev) =>
            Array.isArray(prev)
              ? prev.map((item) => (item.id === editEj.id ? { ...item, ...payload } : item))
              : prev
          );
        }
      } else {
        const created = await dbPost("biblioteca_ejercicios", payload);
        const createdRow = Array.isArray(created) ? created[0] : created;
        if (createdRow && typeof onOptimisticChange === "function") {
          onOptimisticChange((prev) =>
            Array.isArray(prev)
              ? [...prev, createdRow].sort((a, b) =>
                  String(a?.nombre || "").localeCompare(String(b?.nombre || ""), "es", { sensitivity: "base" })
                )
              : [createdRow]
          );
        } else {
          onUpdate();
        }
      }
      setShowEjModal(false);
      setMsg(<div className="flex gap-2 items-center"><CheckCircle2 className="w-4 h-4 text-green-500" /> Ejercicio guardado</div>);
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setSavingEj(false);
  };

  const executeDeleteEj = async () => {
    if (!deleteEjModal || deletingItem) return;
    const target = deleteEjModal;
    const prevSnapshot = Array.isArray(biblioteca) ? biblioteca : null;

    setDeletingItem(true);
    setDeleteEjModal(null);
    if (typeof onOptimisticChange === "function") {
      onOptimisticChange((prev) => (Array.isArray(prev) ? prev.filter((item) => item.id !== target.id) : prev));
    }

    try {
      await dbDel(`biblioteca_ejercicios?id=eq.${target.id}`);
      if (target.gif_url) {
        deleteStorageUrlQuietly(target.gif_url);
      }
      setMsg(<div className="flex gap-2 items-center"><Trash2 className="w-4 h-4 text-red-500" /> Ejercicio eliminado</div>);
      if (typeof onOptimisticChange !== "function") {
        onUpdate();
      }
    } catch (e) {
      if (prevSnapshot && typeof onOptimisticChange === "function") {
        onOptimisticChange(prevSnapshot);
      }
      setMsg("❌ " + formatBibliotecaError(e, "No se pudo eliminar el ejercicio"));
    } finally {
      setDeletingItem(false);
    }
  };

  const handleToggleArchiveEj = async (ej) => {
    if (!ej?.id || archivingIds.has(ej.id)) return;
    const prevActivo = ej.activo !== false;
    const nextActivo = !prevActivo;

    setArchivingIds((prev) => {
      const next = new Set(prev);
      next.add(ej.id);
      return next;
    });
    if (typeof onOptimisticChange === "function") {
      onOptimisticChange((prev) =>
        Array.isArray(prev)
          ? prev.map((item) => (item.id === ej.id ? { ...item, activo: nextActivo } : item))
          : prev
      );
    }

    try {
      await dbPatch(`biblioteca_ejercicios?id=eq.${ej.id}`, { activo: nextActivo });
      invalidateCache("biblioteca_ejercicios");
      setMsg(
        <div className="flex gap-2 items-center">
          {nextActivo ? (
            <ArchiveRestore className="w-4 h-4 text-emerald-600" />
          ) : (
            <Archive className="w-4 h-4 text-amber-600" />
          )}
          <span>
            {nextActivo
              ? `"${ej.nombre}" reactivado en el catálogo`
              : `"${ej.nombre}" archivado (oculto en nuevas rutinas)`}
          </span>
        </div>
      );
    } catch (e) {
      if (typeof onOptimisticChange === "function") {
        onOptimisticChange((prev) =>
          Array.isArray(prev)
            ? prev.map((item) => (item.id === ej.id ? { ...item, activo: prevActivo } : item))
            : prev
        );
      }
      setMsg("❌ " + formatBibliotecaError(e, "No se pudo actualizar el estado del ejercicio"));
    } finally {
      setArchivingIds((prev) => {
        const next = new Set(prev);
        next.delete(ej.id);
        return next;
      });
    }
  };

  const startMergeMode = (initialEj = null) => {
    setMergeMode(true);
    setShowMergeModal(false);
    if (initialEj?.id) {
      setMergeSelectedIds([initialEj.id]);
      setMergeSurvivorId(initialEj.id);
    } else {
      setMergeSelectedIds([]);
      setMergeSurvivorId("");
    }
  };

  const cancelMergeMode = () => {
    setMergeMode(false);
    setMergeSelectedIds([]);
    setShowMergeModal(false);
    setMergeSurvivorId("");
  };

  const toggleMergeSelect = (ej) => {
    if (!ej?.id) return;
    setMergeSelectedIds((prev) => {
      const exists = prev.includes(ej.id);
      const next = exists ? prev.filter((id) => id !== ej.id) : [...prev, ej.id];
      if (!next.includes(mergeSurvivorId)) {
        setMergeSurvivorId(next[0] || "");
      }
      return next;
    });
  };

  const mergeSelectedItems = useMemo(
    () => (biblioteca || []).filter((e) => mergeSelectedIds.includes(e.id)),
    [biblioteca, mergeSelectedIds]
  );

  const openMergeConfirm = () => {
    if (mergeSelectedItems.length < 2) {
      setMsg(<div className="flex gap-2 items-center"><AlertCircle className="w-4 h-4 text-amber-500" /> Selecciona al menos 2 ejercicios para fusionar</div>);
      return;
    }
    const preferred =
      mergeSelectedItems.find((e) => e.id === mergeSurvivorId) ||
      mergeSelectedItems.find((e) => e.activo !== false && e.gif_url) ||
      mergeSelectedItems.find((e) => e.activo !== false) ||
      mergeSelectedItems[0];
    setMergeSurvivorId(preferred?.id || "");
    setShowMergeModal(true);
  };

  const executeMergeEj = async () => {
    if (!mergeSurvivorId || mergingEj) return;
    const duplicateIds = mergeSelectedIds.filter((id) => id !== mergeSurvivorId);
    if (duplicateIds.length === 0) {
      setMsg("Selecciona un ejercicio sobreviviente y al menos un duplicado.");
      return;
    }
    const survivorObj = (biblioteca || []).find((e) => e.id === mergeSurvivorId);
    setMergingEj(true);
    try {
      const res = await dbPost("rpc/fusionar_ejercicios_biblioteca", {
        p_survivor_id: mergeSurvivorId,
        p_duplicate_ids: duplicateIds,
      });

      const dupSet = new Set(duplicateIds.map(String));
      if (typeof onOptimisticChange === "function") {
        onOptimisticChange((prev) =>
          Array.isArray(prev)
            ? prev
                .filter((item) => !dupSet.has(String(item.id)))
                .map((item) => (String(item.id) === String(mergeSurvivorId) ? { ...item, activo: true } : item))
            : prev
        );
      }

      const removedGifs = Array.isArray(res?.removed_gifs) ? res.removed_gifs : [];
      removedGifs.forEach((url) => {
        if (url && url !== survivorObj?.gif_url) {
          deleteStorageUrlQuietly(url);
        }
      });

      invalidateCache("biblioteca_ejercicios");
      invalidateCache("ejercicios");
      invalidateCache("plantillas");

      setShowMergeModal(false);
      setMergeMode(false);
      setMergeSelectedIds([]);
      setMergeSurvivorId("");
      setMsg(
        <div className="flex gap-2 items-center">
          <CheckCircle2 className="w-4 h-4 text-green-500" />
          <span>
            {duplicateIds.length} {duplicateIds.length === 1 ? "duplicado fusionado" : "duplicados fusionados"} en &ldquo;{survivorObj?.nombre || "ejercicio"}&rdquo;
          </span>
        </div>
      );
    } catch (e) {
      setMsg("❌ " + formatBibliotecaError(e, "No se pudieron fusionar los ejercicios"));
    } finally {
      setMergingEj(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // ACCIONES DE PLATILLOS ESTRUCTURADOS CON ALIMENTOS SMAE
  // ─────────────────────────────────────────────────────────────────────────────
  const syncPlatilloFromIngredients = (prev, nextItems) => {
    const computed = computeSmaeFromIngredientItems(nextItems);
    const mergedTags = Array.from(
      new Set([...(prev.tags_restriccion || []), ...computed.tagsRestriccion])
    );
    return {
      ...prev,
      ingredientes_smae: nextItems,
      pendienteIa: true,
      smae_equivalentes: computed.smaeMap,
      calorias: computed.totalKcal,
      proteina: computed.totalProt,
      carbohidratos: computed.totalCarbs,
      grasas: computed.totalGrasas,
      tags_restriccion: mergedTags,
    };
  };

  const togglePlatilloIngrediente = (ingNombre) => {
    setFormPlatillo((prev) => {
      const curr = Array.isArray(prev.ingredientes_smae) ? prev.ingredientes_smae : [];
      const exists = curr.some((it) => it.nombre === ingNombre);
      const nextItems = exists
        ? curr.filter((it) => it.nombre !== ingNombre)
        : [...curr, { nombre: ingNombre, eq: 1 }];
      return syncPlatilloFromIngredients(prev, nextItems);
    });
  };

  const adjustPlatilloIngredienteEq = (ingNombre, delta) => {
    setFormPlatillo((prev) => {
      const curr = Array.isArray(prev.ingredientes_smae) ? prev.ingredientes_smae : [];
      const nextItems = curr.map((it) => {
        if (it.nombre !== ingNombre) return it;
        const curVal = parseFloat(it.eq);
        const base = !isNaN(curVal) && curVal > 0 ? curVal : 1;
        const nextEq = Math.max(0.1, Math.min(20, Math.round((base + delta) * 100) / 100));
        return { ...it, eq: nextEq };
      });
      return syncPlatilloFromIngredients(prev, nextItems);
    });
  };

  const setPlatilloIngredienteEqDirect = (ingNombre, rawVal) => {
    setFormPlatillo((prev) => {
      const curr = Array.isArray(prev.ingredientes_smae) ? prev.ingredientes_smae : [];
      const nextItems = curr.map((it) => {
        if (it.nombre !== ingNombre) return it;
        return { ...it, eq: rawVal };
      });
      return syncPlatilloFromIngredients(prev, nextItems);
    });
  };

  const commitPlatilloIngredienteEqDirect = (ingNombre, rawVal) => {
    const parsed = parseFloat(rawVal);
    const normalized = !isNaN(parsed) && parsed > 0
      ? Math.max(0.1, Math.min(20, Math.round(parsed * 100) / 100))
      : 0.5;
    setFormPlatillo((prev) => {
      const curr = Array.isArray(prev.ingredientes_smae) ? prev.ingredientes_smae : [];
      const nextItems = curr.map((it) => {
        if (it.nombre !== ingNombre) return it;
        return { ...it, eq: normalized };
      });
      return syncPlatilloFromIngredients(prev, nextItems);
    });
  };

  const togglePlatilloRestrictionTag = (tagId) => {
    setFormPlatillo((prev) => {
      const curr = Array.isArray(prev.tags_restriccion) ? prev.tags_restriccion : [];
      const next = curr.includes(tagId)
        ? curr.filter((t) => t !== tagId)
        : [...curr, tagId];
      return { ...prev, tags_restriccion: next };
    });
  };

  const openNewPlatillo = () => {
    setEditPlatillo(null);
    setPlatilloIngSearch("");
    setPlatilloIngCat("todos");
    setShowPlatilloIngCatalog(true);
    setFormPlatillo({
      nombre: "",
      categoria: "comida",
      calorias: 0,
      proteina: 0,
      carbohidratos: 0,
      grasas: 0,
      foto_url: "",
      texto: "",
      keywordsStr: "",
      ingredientes_smae: [],
      pendienteIa: true,
      smae_equivalentes: {},
      tags_restriccion: []
    });
    setShowPlatilloModal(true);
  };

  const openEditPlatillo = (p) => {
    setEditPlatillo(p);
    setPlatilloIngSearch("");
    setPlatilloIngCat("todos");
    const resolvedIngs = resolveDishStructuredIngredients(p);
    const computed = computeSmaeFromIngredientItems(resolvedIngs);
    setShowPlatilloIngCatalog(resolvedIngs.length === 0);
    setFormPlatillo({
      nombre: p.nombre || "",
      categoria: p.categoria || "comida",
      calorias: computed.totalKcal > 0 ? computed.totalKcal : Number(p.calorias || 0),
      proteina: computed.totalKcal > 0 ? computed.totalProt : Number(p.proteina || 0),
      carbohidratos: computed.totalKcal > 0 ? computed.totalCarbs : Number(p.carbohidratos || 0),
      grasas: computed.totalKcal > 0 ? computed.totalGrasas : Number(p.grasas || 0),
      foto_url: p.foto_url || "",
      texto: p.texto || "",
      keywordsStr: Array.isArray(p.keywords) ? p.keywords.join(", ") : (p.keywords || ""),
      ingredientes_smae: resolvedIngs,
      pendienteIa: !p.texto || !p.texto.trim(),
      smae_equivalentes: computed.smaeMap,
      tags_restriccion: Array.from(
        new Set([...(Array.isArray(p.tags_restriccion) ? p.tags_restriccion : []), ...computed.tagsRestriccion])
      ),
    });
    setShowPlatilloModal(true);
  };

  const savePlatillo = async () => {
    if (!formPlatillo.nombre.trim()) {
      setMsg(<div className="flex gap-2 items-center"><AlertCircle className="w-4 h-4 text-yellow-500" /> Escribe el nombre del platillo</div>);
      return;
    }
    const itemsList = Array.isArray(formPlatillo.ingredientes_smae) ? formPlatillo.ingredientes_smae : [];
    if (itemsList.length === 0) {
      setMsg(<div className="flex gap-2 items-center"><AlertCircle className="w-4 h-4 text-yellow-500" /> Selecciona al menos un alimento del catálogo SMAE para este platillo</div>);
      return;
    }
    setSavingPlatillo(true);
    try {
      const computed = computeSmaeFromIngredientItems(itemsList);
      const ingredientStrings = computed.details.map((d) => d.label || d.nombre);

      let finalTexto = (formPlatillo.texto || "").trim();
      if (formPlatillo.pendienteIa || !finalTexto) {
        const aiRes = await generateDishFromIngredientsWithAi({
          ingredientes: ingredientStrings,
          dishIdea: formPlatillo.nombre.trim(),
          targetMacros: {
            calorias: computed.totalKcal,
            proteina: computed.totalProt,
            carbohidratos: computed.totalCarbs,
            grasas: computed.totalGrasas,
          },
        });
        if (aiRes?.texto) {
          finalTexto = aiRes.texto.trim();
        }
      }

      const kws = formPlatillo.keywordsStr
        ? formPlatillo.keywordsStr.split(",").map(s => s.trim().toLowerCase()).filter(Boolean)
        : [
            ...formPlatillo.nombre.toLowerCase().split(/\s+/).filter(w => w.length > 2),
            ...itemsList.map(it => it.nombre.toLowerCase().split(/\s+/)[0]).filter(Boolean)
          ];

      const cleanSmae = {
        ...computed.smaeMap,
        _ingredientes: itemsList.map((it) => ({ nombre: it.nombre, eq: it.eq })),
      };

      const itemPayload = {
        id: editPlatillo ? editPlatillo.id : `dish_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        nombre: formPlatillo.nombre.trim(),
        categoria: formPlatillo.categoria,
        smae_equivalentes: cleanSmae,
        ingredientes_smae: itemsList.map((it) => ({ nombre: it.nombre, eq: it.eq })),
        tags_restriccion: Array.isArray(formPlatillo.tags_restriccion) ? formPlatillo.tags_restriccion : computed.tagsRestriccion,
        calorias: computed.totalKcal,
        proteina: computed.totalProt,
        carbohidratos: computed.totalCarbs,
        grasas: computed.totalGrasas,
        foto_url: formPlatillo.foto_url.trim(),
        texto: finalTexto,
        keywords: Array.from(new Set(kws)),
        updated_at: new Date().toISOString()
      };

      let updatedList = [];
      if (editPlatillo) {
        updatedList = platillos.map(p => p.id === editPlatillo.id ? { ...p, ...itemPayload } : p);
      } else {
        updatedList = [itemPayload, ...platillos];
      }

      const prevFotoUrl = editPlatillo?.foto_url || "";
      const prevPlatillos = platillos;
      setPlatillos(updatedList);
      try {
        await upsertCustomPlatilloItem(itemPayload, updatedList);
      } catch (persistErr) {
        setPlatillos(prevPlatillos);
        throw persistErr;
      }
      if (prevFotoUrl && prevFotoUrl !== itemPayload.foto_url) {
        deleteStorageUrlQuietly(prevFotoUrl);
      }
      setShowPlatilloModal(false);
      setMsg(<div className="flex gap-2 items-center"><CheckCircle2 className="w-4 h-4 text-green-500" /> Platillo SMAE guardado y redactado con IA</div>);
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setSavingPlatillo(false);
  };

  const executeDeletePlatillo = async () => {
    if (!deletePlatilloModal || deletingItem) return;
    const target = deletePlatilloModal;
    const prevPlatillos = platillos;
    const updatedList = platillos.filter(p => p.id !== target.id);

    setDeletingItem(true);
    setDeletePlatilloModal(null);
    setPlatillos(updatedList);

    try {
      await deleteCustomPlatilloItem(target.id, updatedList);
      if (target.foto_url) {
        deleteStorageUrlQuietly(target.foto_url);
      }
      setMsg(<div className="flex gap-2 items-center"><Trash2 className="w-4 h-4 text-red-500" /> Platillo eliminado del catálogo</div>);
    } catch (e) {
      setPlatillos(prevPlatillos);
      setMsg("❌ No se pudo eliminar el platillo: " + (e?.message || "Error de conexión"));
    } finally {
      setDeletingItem(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // ACCIONES DE ALIMENTOS EQUIVALENTES SMAE
  // ─────────────────────────────────────────────────────────────────────────────
  const toggleIngDietTag = (tagId) => {
    setFormIng((prev) => {
      const curr = Array.isArray(prev.dietTags) ? prev.dietTags : [];
      const next = curr.includes(tagId)
        ? curr.filter((t) => t !== tagId)
        : [...curr, tagId];
      return { ...prev, dietTags: next };
    });
  };

  const openNewIng = () => {
    setEditIng(null);
    setFormIng({
      nombre: "",
      categoria: "verduras",
      smaeGroup: "verduras",
      cantidadBase: 1,
      unidadBase: "taza",
      gramosBase: 100,
      dietTags: [],
      foto: ""
    });
    setShowIngModal(true);
  };

  const openEditIng = (ing) => {
    setEditIng(ing);
    const grp = ing.smaeGroup || ing.categoria || "verduras";
    setFormIng({
      nombre: ing.nombre || "",
      categoria: grp,
      smaeGroup: grp,
      cantidadBase: ing.cantidadBase != null ? Number(ing.cantidadBase) : 1,
      unidadBase: ing.unidadBase || "g",
      gramosBase: ing.gramosBase != null ? Number(ing.gramosBase) : 30,
      dietTags: Array.isArray(ing.dietTags) ? [...ing.dietTags] : [],
      foto: ing.foto && !String(ing.foto).startsWith("data:image/svg+xml") ? ing.foto : ""
    });
    setShowIngModal(true);
  };

  const saveIng = async () => {
    if (!formIng.nombre.trim()) {
      setMsg(<div className="flex gap-2 items-center"><AlertCircle className="w-4 h-4 text-yellow-500" /> Escribe el nombre del alimento SMAE</div>);
      return;
    }
    setSavingIng(true);
    try {
      const grp = formIng.smaeGroup || formIng.categoria || "verduras";
      const cant = Math.max(0.1, Number(formIng.cantidadBase) || 1);
      const unid = (formIng.unidadBase || "g").trim();
      const gBase = Math.max(1, Math.round(Number(formIng.gramosBase) || 30));

      const itemPayload = {
        id: editIng ? editIng.id : `smae_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        nombre: formIng.nombre.trim(),
        categoria: grp,
        smaeGroup: grp,
        cantidadBase: cant,
        unidadBase: unid,
        gramosBase: gBase,
        dietTags: Array.isArray(formIng.dietTags) ? formIng.dietTags : [],
        foto: formIng.foto.trim() || "",
        updated_at: new Date().toISOString()
      };

      let updatedList = [];
      if (editIng) {
        updatedList = ingredientes.map(item => item.id === editIng.id ? { ...item, ...itemPayload } : item);
      } else {
        updatedList = [itemPayload, ...ingredientes];
      }

      const prevFoto = editIng?.foto || "";
      const saved = await upsertCustomIngredienteItem(itemPayload, updatedList);
      setIngredientes(saved);
      if (prevFoto && prevFoto !== itemPayload.foto) {
        deleteStorageUrlQuietly(prevFoto);
      }
      setShowIngModal(false);
      setMsg(<div className="flex gap-2 items-center"><CheckCircle2 className="w-4 h-4 text-green-500" /> Alimento SMAE guardado en la nube</div>);
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setSavingIng(false);
  };

  const executeDeleteIng = async () => {
    if (!deleteIngModal || deletingItem) return;
    const target = deleteIngModal;
    const prevIngredientes = ingredientes;
    const updatedList = ingredientes.filter(item => item.id !== target.id);

    setDeletingItem(true);
    setDeleteIngModal(null);
    setIngredientes(updatedList);

    try {
      await deleteCustomIngredienteItem(target.id, updatedList);
      if (target.foto) {
        deleteStorageUrlQuietly(target.foto);
      }
      setMsg(<div className="flex gap-2 items-center"><Trash2 className="w-4 h-4 text-red-500" /> Alimento SMAE eliminado del catálogo</div>);
    } catch (e) {
      setIngredientes(prevIngredientes);
      setMsg("❌ No se pudo eliminar el alimento SMAE: " + (e?.message || "Error de conexión"));
    } finally {
      setDeletingItem(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // FILTRADO DE DATOS
  // ─────────────────────────────────────────────────────────────────────────────
  const opcionesGrupos = useMemo(() => [
    { value: "Todos", label: "Todos los grupos" },
    ...GRUPOS_MUSCULARES.map(g => ({ value: g.id, label: g.nombre }))
  ], []);

  const normBusquedaEj = normalizeMuscleGroup(busquedaEj);

  const activeBibCount = useMemo(
    () => (biblioteca || []).filter((e) => e.activo !== false).length,
    [biblioteca]
  );
  const archivedBibCount = useMemo(
    () => (biblioteca || []).filter((e) => e.activo === false).length,
    [biblioteca]
  );

  const bibliotecaPorEstado = useMemo(() => {
    const list = biblioteca || [];
    if (estadoFiltroEj === "activos") return list.filter((e) => e.activo !== false);
    if (estadoFiltroEj === "archivados") return list.filter((e) => e.activo === false);
    return list;
  }, [biblioteca, estadoFiltroEj]);

  const ejerciciosFiltrados = bibliotecaPorEstado.filter(e => {
    const matchG = matchMuscleGroup(e.grupo_muscular, filtroGrupoEj);
    const matchB = !normBusquedaEj || normalizeMuscleGroup(e.nombre).includes(normBusquedaEj);
    return matchG && matchB;
  });

  const platillosFiltrados = platillos.filter(p => {
    const matchCat = filtroCatPlatillo === "todos" || p.categoria === filtroCatPlatillo;
    const matchSearch =
      (p.nombre || "").toLowerCase().includes(busquedaPlatillo.toLowerCase()) ||
      (p.texto || "").toLowerCase().includes(busquedaPlatillo.toLowerCase()) ||
      (Array.isArray(p.keywords) && p.keywords.some(k => k.toLowerCase().includes(busquedaPlatillo.toLowerCase())));
    return matchCat && matchSearch;
  });

  const ingredientesFiltrados = ingredientes.filter(ing => {
    const matchCat = filtroCatIng === "todos" || ing.categoria === filtroCatIng;
    const matchSearch = (ing.nombre || "").toLowerCase().includes(busquedaIng.toLowerCase());
    return matchCat && matchSearch;
  });

  // Colores por grupo muscular
  const groupColors = {
    pecho: "#38bdf8",
    dorsal: "#818cf8",
    lumbar: "#6366f1",
    trapecio: "#a855f7",
    cuadriceps: "#34d399",
    isquiotibial: "#10b981",
    gluteo: "#059669",
    pantorrilla: "#14b8a6",
    soleo: "#0d9488",
    deltoide_anterior: "#f472b6",
    deltoide_posterior: "#ec4899",
    biceps: "#fb923c",
    triceps: "#a78bfa",
    antebrazo: "#f97316",
    abdomen: "#fbbf24",
    oblicuos: "#f59e0b",
    aductor: "#06b6d4",
    abductor: "#0284c7",
    cuello: "#94a3b8",
    Pecho: "#38bdf8",
    Espalda: "#818cf8",
    Piernas: "#34d399",
    Hombros: "#f472b6",
    Bíceps: "#fb923c",
    Tríceps: "#a78bfa",
    Core: "#fbbf24",
    Cardio: "#ef4444"
  };

  // Colores por categoría de platillos
  const platilloCatColors = {
    desayuno: { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200" },
    comida: { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
    cena: { bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200" },
    colacion: { bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200" }
  };

  // ── Píldoras de Filtros Homologadas con Conteo en Vivo ──
  const grupoPills = useMemo(() => {
    return opcionesGrupos.map(og => {
      const count = og.value === "Todos"
        ? bibliotecaPorEstado.length
        : bibliotecaPorEstado.filter(e => matchMuscleGroup(e.grupo_muscular, og.value)).length;
      return {
        key: og.value,
        label: `${og.label} (${count})`
      };
    });
  }, [bibliotecaPorEstado, opcionesGrupos]);

  const platilloPills = useMemo(() => {
    return CATEGORIAS_PLATILLOS.map(c => {
      const count = c.id === "todos"
        ? platillos.length
        : platillos.filter(p => p.categoria === c.id).length;
      return {
        key: c.id,
        label: `${c.icono} ${c.nombre} (${count})`
      };
    });
  }, [platillos]);

  const ingredientePills = useMemo(() => {
    return CATEGORIAS_INGREDIENTES.map(c => {
      const count = c.id === "todos"
        ? ingredientes.length
        : ingredientes.filter(i => i.categoria === c.id).length;
      return {
        key: c.id,
        label: `${c.icono} ${c.nombre} (${count})`
      };
    });
  }, [ingredientes]);

  // ── Control Centralizado de Búsqueda y Paginación ──
  const ITEMS_PER_PAGE = 24;
  const topRef = useRef(null);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [subtab, estadoFiltroEj, filtroGrupoEj, busquedaEj, filtroCatPlatillo, busquedaPlatillo, filtroCatIng, busquedaIng]);

  const activeTotalItems =
    subtab === "ejercicios" ? ejerciciosFiltrados.length :
    subtab === "platillos" ? platillosFiltrados.length :
    ingredientesFiltrados.length;
  const totalPages = Math.max(1, Math.ceil(activeTotalItems / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageStartIdx = (safePage - 1) * ITEMS_PER_PAGE;
  const pageEndIdx = Math.min(activeTotalItems, pageStartIdx + ITEMS_PER_PAGE);

  const ejerciciosPaginados = useMemo(
    () => ejerciciosFiltrados.slice(pageStartIdx, pageStartIdx + ITEMS_PER_PAGE),
    [ejerciciosFiltrados, pageStartIdx]
  );
  const platillosPaginados = useMemo(
    () => platillosFiltrados.slice(pageStartIdx, pageStartIdx + ITEMS_PER_PAGE),
    [platillosFiltrados, pageStartIdx]
  );
  const ingredientesPaginados = useMemo(
    () => ingredientesFiltrados.slice(pageStartIdx, pageStartIdx + ITEMS_PER_PAGE),
    [ingredientesFiltrados, pageStartIdx]
  );

  const goToPage = (nextPage) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setPage(clamped);
    try {
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = [1];
    const left = Math.max(2, safePage - 1);
    const right = Math.min(totalPages - 1, safePage + 1);
    if (left > 2) pages.push("...");
    for (let i = left; i <= right; i++) pages.push(i);
    if (right < totalPages - 1) pages.push("...");
    pages.push(totalPages);
    return pages;
  }, [totalPages, safePage]);

  const searchVal = subtab === "ejercicios" ? busquedaEj : subtab === "platillos" ? busquedaPlatillo : busquedaIng;
  const handleSearchChange = (val) => {
    if (subtab === "ejercicios") setBusquedaEj(val);
    else if (subtab === "platillos") setBusquedaPlatillo(val);
    else setBusquedaIng(val);
  };
  const searchPlaceholder =
    subtab === "ejercicios" ? "Buscar ejercicio…" :
    subtab === "platillos" ? "Buscar platillo por nombre o ingredientes…" :
    "Buscar alimento SMAE…";

  return (
    <div ref={topRef} className="w-full max-w-full min-w-0 flex-1 min-h-full flex flex-col overflow-x-hidden bg-white md:bg-[#F7F9FC]">
      {/* ── Cabecera Blanca Unificada (estándar Directorio, Agenda, Plantillas, Mi Equipo, Aprobaciones) ── */}
      <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-8 md:pb-6 bg-white border-b-0 md:border-b border-[#E2E8F0] flex flex-col gap-2.5 md:gap-4 shrink-0">
        <div className="min-w-0">
          {typeof onBack === "function" && (
            <button
              type="button"
              onClick={onBack}
              className="md:hidden inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-primary)] mb-1 -ml-1 px-1.5 py-1 rounded-lg hover:bg-[#F0F4FA] cursor-pointer"
            >
              <ArrowLeft size={15} />
              <span>Inicio</span>
            </button>
          )}
          <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
            Panel de Administración
          </p>
          <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
            <span className="md:hidden">Biblioteca</span>
            <span className="hidden md:inline">Biblioteca de Ejercicios y Nutrición</span>
          </h1>
          <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
            Colección global de ejercicios con demostración visual, platillos con SMAE y catálogo oficial de alimentos equivalentes
          </p>
        </div>

        {/* Fila 1: Búsqueda (42px) + Botón de Acción (42x42px en móvil) */}
        <div className="flex items-center gap-2 sm:gap-3 w-full">
          <div className="relative flex-1 min-w-0">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={searchVal}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="w-full h-[42px] pl-10 pr-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm text-[#0B1929] outline-none focus:border-[var(--brand-primary)] focus:bg-white focus:ring-2 focus:ring-[var(--brand-primary)]/15 placeholder:text-[#9BA5B0] transition-all font-['Inter',sans-serif]"
            />
            {searchVal && (
              <button
                type="button"
                onClick={() => handleSearchChange("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BA5B0] hover:text-[#0B1929] p-0.5 rounded transition-colors cursor-pointer"
                title="Limpiar búsqueda"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {isSuperadmin && (
            <button
              type="button"
              onClick={
                subtab === "ejercicios" ? openNewEj :
                subtab === "platillos" ? openNewPlatillo :
                openNewIng
              }
              className="inline-flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white w-[42px] sm:w-auto h-[42px] sm:px-4 rounded-xl text-sm font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0 cursor-pointer"
              title={
                subtab === "ejercicios" ? "Nuevo ejercicio" :
                subtab === "platillos" ? "Nuevo platillo" :
                "Nuevo alimento SMAE"
              }
              aria-label={
                subtab === "ejercicios" ? "Nuevo ejercicio" :
                subtab === "platillos" ? "Nuevo platillo" :
                "Nuevo alimento SMAE"
              }
            >
              <Plus size={18} strokeWidth={2.5} className="shrink-0" />
              <span className="hidden sm:inline whitespace-nowrap">
                {subtab === "ejercicios" ? "Nuevo ejercicio" : subtab === "platillos" ? "Nuevo platillo" : "Nuevo alimento SMAE"}
              </span>
            </button>
          )}

          {subtab === "ejercicios" && isSuperadmin && ((biblioteca || []).length >= 2 || archivedBibCount > 0 || estadoFiltroEj !== "activos") && (
            <div className="sm:hidden shrink-0">
              <ActionMenu
                title="Opciones de ejercicios"
                size="md"
                variant="subtle"
                buttonLabel="Más opciones de ejercicios"
                items={[
                  ...((biblioteca || []).length >= 2
                    ? [
                        {
                          id: "merge_mode",
                          label: mergeMode ? "Salir de modo fusión" : "Fusionar duplicados",
                          icon: <GitMerge size={15} />,
                          onClick: () => (mergeMode ? cancelMergeMode() : startMergeMode(null)),
                        },
                      ]
                    : []),
                  ...(archivedBibCount > 0 || estadoFiltroEj !== "activos"
                    ? [
                        {
                          id: "filter_activos",
                          label: `Ver activos (${activeBibCount})`,
                          icon: <CheckCircle2 size={15} />,
                          onClick: () => setEstadoFiltroEj("activos"),
                        },
                        {
                          id: "filter_archivados",
                          label: `Ver archivados (${archivedBibCount})`,
                          icon: <Archive size={15} />,
                          onClick: () => setEstadoFiltroEj("archivados"),
                        },
                        {
                          id: "filter_todos",
                          label: `Ver todos (${(biblioteca || []).length})`,
                          icon: <Dumbbell size={15} />,
                          onClick: () => setEstadoFiltroEj("todos"),
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          )}
        </div>

        {/* Fila 2: Switch Principal + Acciones de contexto alineadas (sin barra extra abajo) */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex gap-1 bg-[#F0F4FA] p-1 rounded-xl h-[42px] items-stretch w-full sm:w-max">
            <button
              type="button"
              onClick={() => setSubtab("ejercicios")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-2 sm:px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                subtab === "ejercicios"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <Dumbbell className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 hidden sm:block" />
              <span>Ejercicios</span>
              <span className={`hidden sm:inline text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                subtab === "ejercicios" ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "bg-white/60 text-[#6B7A8D]"
              }`}>
                {activeBibCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSubtab("platillos")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-2 sm:px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                subtab === "platillos"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <Utensils className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 hidden sm:block" />
              <span>Platillos</span>
              <span className={`hidden sm:inline text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                subtab === "platillos" ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "bg-white/60 text-[#6B7A8D]"
              }`}>
                {platillos.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSubtab("ingredientes")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-2 sm:px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                subtab === "ingredientes"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <Apple className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 hidden sm:block" />
              <span className="sm:hidden">SMAE</span>
              <span className="hidden sm:inline">Alimentos SMAE</span>
              <span className={`hidden sm:inline text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                subtab === "ingredientes" ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "bg-white/60 text-[#6B7A8D]"
              }`}>
                {ingredientes.length}
              </span>
            </button>
          </div>

          {subtab === "ejercicios" && (archivedBibCount > 0 || estadoFiltroEj !== "activos" || (isSuperadmin && (biblioteca || []).length >= 2)) && (
            <div className="hidden sm:flex items-center gap-2">
              {(archivedBibCount > 0 || estadoFiltroEj !== "activos") && (
                <div className="inline-flex h-[42px] items-stretch bg-[#F0F4FA] p-1 rounded-xl">
                  {[
                    { key: "activos", label: `Activos (${activeBibCount})` },
                    { key: "archivados", label: `Archivados (${archivedBibCount})` },
                    { key: "todos", label: `Todos (${(biblioteca || []).length})` },
                  ].map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setEstadoFiltroEj(st.key)}
                      className={`px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center whitespace-nowrap ${
                        estadoFiltroEj === st.key
                          ? "bg-white text-[#0B1929] shadow-sm font-bold"
                          : "text-[#6B7A8D] hover:text-[#0B1929]"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              )}

              {isSuperadmin && (biblioteca || []).length >= 2 && !mergeMode && (
                <button
                  type="button"
                  onClick={() => startMergeMode(null)}
                  className="h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs font-bold bg-[#F8FAFC] border border-[#E2E8F0] text-[#0B1929] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <GitMerge size={14} />
                  <span>Fusionar duplicados</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Fila 3: Filtros en Píldoras Horizontales dentro de la cabecera blanca */}
        <div className="-mx-4 md:mx-0">
          <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
            {(subtab === "ejercicios" ? grupoPills : subtab === "platillos" ? platilloPills : ingredientePills).map(p => {
              const isActive = (
                subtab === "ejercicios" ? filtroGrupoEj === p.key :
                subtab === "platillos" ? filtroCatPlatillo === p.key :
                filtroCatIng === p.key
              );
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    if (subtab === "ejercicios") setFiltroGrupoEj(p.key);
                    else if (subtab === "platillos") setFiltroCatPlatillo(p.key);
                    else setFiltroCatIng(p.key);
                  }}
                  className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                    isActive
                      ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                      : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#E8F1FB]"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Grilla de Contenido ── */}
      <div className="px-4 md:px-8 pt-3 md:pt-5 pb-28 md:pb-8 flex-1 flex flex-col">
        {/* ═════════════════════════════════════════════════════════════════════════ */}
        {/* VISTA 1: EJERCICIOS */}
        {/* ═════════════════════════════════════════════════════════════════════════ */}
        {subtab === "ejercicios" && (
          <div className="space-y-4">
            {/* Barra contextual solo cuando el Modo Fusión está activo */}
            {isSuperadmin && mergeMode && (
              <div className="flex flex-wrap items-center gap-2 bg-[var(--brand-secondary)] border border-[var(--brand-primary)]/30 px-3.5 py-2 rounded-xl justify-between">
                <span className="text-xs font-bold text-[#0B1929]">
                  Fusión: {mergeSelectedIds.length} seleccionado{mergeSelectedIds.length === 1 ? "" : "s"}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={openMergeConfirm}
                    disabled={mergeSelectedIds.length < 2}
                    className="h-[32px] px-3 rounded-lg text-xs font-bold bg-[var(--brand-primary)] text-white disabled:opacity-45 hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Elegir sobreviviente →
                  </button>
                  <button
                    type="button"
                    onClick={cancelMergeMode}
                    className="h-[32px] px-2.5 rounded-lg text-xs font-semibold bg-white border border-[#E2E8F0] text-[#6B7A8D] hover:text-[#0B1929] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {/* Grid de Ejercicios */}
            {ejerciciosFiltrados.length === 0 ? (
              <div className="text-center py-12 md:py-16 text-[#6B7A8D] md:bg-white md:rounded-2xl md:border md:border-[#E2E8F0] md:shadow-sm px-6">
                <Dumbbell size={44} className="mx-auto mb-3 text-[#CBD5E1]" />
                <div className="text-[16px] font-bold mb-1 text-[#0B1929]">
                  {biblioteca.length === 0
                    ? "La biblioteca de ejercicios está vacía"
                    : estadoFiltroEj === "archivados" && archivedBibCount === 0
                    ? "No hay ejercicios archivados"
                    : "No hay ejercicios que coincidan"}
                </div>
                <div className="text-[13px] text-[#6B7A8D] max-w-sm mx-auto">
                  {biblioteca.length === 0 && isSuperadmin
                    ? "Agrega el primer ejercicio con video o GIF para usarlo en tus rutinas."
                    : estadoFiltroEj === "archivados" && archivedBibCount === 0
                    ? "Los ejercicios que archives aparecerán aquí sin afectar rutinas previas"
                    : "Intenta con otros filtros o términos de búsqueda."}
                </div>
                {biblioteca.length === 0 && isSuperadmin && (
                  <button
                    type="button"
                    onClick={openNewEj}
                    className="mt-4 inline-flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white h-[40px] px-4 rounded-xl text-xs font-bold shadow-xs hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <Plus size={15} /> Nuevo ejercicio
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3 md:gap-4">
                {ejerciciosPaginados.map((e) => {
                  const accentColor = groupColors[e.grupo_muscular] || "var(--brand-primary)";
                  const isArchived = e.activo === false;
                  const isMergeSelected = mergeMode && mergeSelectedIds.includes(e.id);
                  const muscleLabel = GRUPO_LABELS[normalizeMuscleGroup(e.grupo_muscular)] || e.grupo_muscular;
                  const isVideoFile = /\.(mp4|webm|mov)($|\?)/i.test(e.gif_url || "");
                  const isGifFile = /\.gif($|\?)/i.test(e.gif_url || "");
                  const mediaLabel = !e.gif_url
                    ? "Sin video"
                    : isVideoFile
                      ? "Video MP4"
                      : isGifFile
                        ? "GIF animado"
                        : "Demostración";
                  return (
                    <div
                      key={e.id}
                      onClick={
                        mergeMode
                          ? () => toggleMergeSelect(e)
                          : e.gif_url
                            ? () => setPreviewEj(e)
                            : isSuperadmin
                              ? () => openEditEj(e)
                              : undefined
                      }
                      className={`group flux-card rounded-2xl overflow-hidden relative transition-all flex flex-col justify-between ${
                        mergeMode
                          ? isMergeSelected
                            ? "ring-2 ring-[var(--brand-primary)] border-[var(--brand-primary)] shadow-md cursor-pointer"
                            : "hover:border-[var(--brand-primary)]/50 cursor-pointer"
                          : (e.gif_url || isSuperadmin)
                            ? "hover:border-[var(--brand-primary)]/40 cursor-pointer"
                            : ""
                      } ${isArchived && !isMergeSelected ? "opacity-85" : ""}`}
                    >
                      {/* Media Area */}
                      <div className="h-[145px] bg-[#F4F7FB] relative overflow-hidden border-b border-[#E2E8F0]/70">
                        {e.gif_url ? (
                          <>
                            <CachedImage
                              src={e.gif_url}
                              alt={e.nombre}
                              loading="lazy"
                              className={`w-full h-full object-contain p-2 transition-transform duration-500 group-hover:scale-105 ${isVideoFile ? "" : "mix-blend-multiply"}`}
                              fallback={
                                <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1 bg-[#F4F7FB]">
                                  <Dumbbell size={36} />
                                </div>
                              }
                            />
                            <div className="absolute inset-0 bg-[#0B1929]/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                              <div className="w-10 h-10 rounded-full bg-white/95 flex items-center justify-center text-[#0B1929] shadow-lg">
                                <Play size={20} className="ml-0.5 fill-current" />
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1 bg-[#F4F7FB]">
                            <Dumbbell size={34} />
                            <span className="text-[11px] font-semibold">Sin demostración</span>
                          </div>
                        )}

                        {/* Grupo muscular arriba a la izquierda + Archivado si aplica */}
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border shadow-2xs bg-white/95 text-[#0B1929] border-[#E2E8F0] backdrop-blur-xs flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: accentColor }} />
                            <span className="truncate max-w-[130px]">{muscleLabel}</span>
                          </span>
                          {isArchived && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100/95 text-amber-800 border border-amber-200 backdrop-blur-xs">
                              Archivado
                            </span>
                          )}
                        </div>

                        {/* Indicador circular de Play o Check de fusión arriba a la derecha */}
                        {(mergeMode || e.gif_url) && (
                          <div className="absolute top-2.5 right-2.5">
                            {mergeMode ? (
                              <span
                                className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shadow-sm transition-colors ${
                                  isMergeSelected
                                    ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white"
                                    : "bg-white/95 border-slate-300 text-transparent"
                                }`}
                              >
                                <Check size={14} strokeWidth={3} />
                              </span>
                            ) : (
                              <span
                                className="w-7 h-7 rounded-full bg-[#0B1929]/75 text-white backdrop-blur-xs flex items-center justify-center shadow-xs"
                                aria-hidden="true"
                              >
                                <Play size={11} className="ml-0.5 fill-current" />
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Content */}
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                        <h4 className="font-bold text-[14px] text-[#0B1929] leading-snug line-clamp-2 min-h-[38px]">
                          {e.nombre}
                        </h4>

                        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#F0F4FA] min-w-0">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border truncate ${
                              e.gif_url
                                ? "bg-[#F8FAFC] border-[#E2E8F0] text-[#0B1929]"
                                : "bg-[#F8FAFC] border-[#E2E8F0]/70 text-[#9BA5B0]"
                            }`}
                          >
                            {e.gif_url ? (
                              <Video size={12} className="text-[var(--brand-primary)] shrink-0" />
                            ) : (
                              <Dumbbell size={12} className="text-[#9BA5B0] shrink-0" />
                            )}
                            <span className="truncate">{mediaLabel}</span>
                          </span>

                          {!mergeMode && isSuperadmin && (
                            <div className="shrink-0" onClick={(ev) => ev.stopPropagation()}>
                              <ActionMenu
                                title={e.nombre}
                                size="sm"
                                variant="subtle"
                                buttonLabel={`Más opciones para ${e.nombre}`}
                                items={[
                                  {
                                    id: "edit",
                                    label: "Editar ejercicio",
                                    icon: <Edit2 size={15} />,
                                    onClick: () => openEditEj(e),
                                  },
                                  {
                                    id: "archive",
                                    label: isArchived ? "Reactivar en catálogo" : "Archivar (ocultar en rutinas)",
                                    icon: isArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />,
                                    onClick: () => handleToggleArchiveEj(e),
                                  },
                                  ...((biblioteca || []).length >= 2
                                    ? [
                                        {
                                          id: "merge",
                                          label: "Fusionar con duplicados",
                                          icon: <GitMerge size={15} />,
                                          onClick: () => startMergeMode(e),
                                        },
                                      ]
                                    : []),
                                  {
                                    id: "delete",
                                    label: "Eliminar ejercicio",
                                    icon: <Trash2 size={15} />,
                                    danger: true,
                                    onClick: () => setDeleteEjModal(e),
                                  },
                                ]}
                              />
                            </div>
                          )}
                        </div>

                        {mergeMode && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              toggleMergeSelect(e);
                            }}
                            className={`w-full h-8 mt-1 flex justify-center items-center rounded-xl px-3 text-xs font-bold transition-colors cursor-pointer ${
                              isMergeSelected
                                ? "bg-[var(--brand-primary)] text-white"
                                : "bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929]"
                            }`}
                          >
                            {isMergeSelected ? "Seleccionado" : "Seleccionar duplicado"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════════════════════ */}
        {/* VISTA 2: PLATILLOS Y RECETAS */}
        {/* ═════════════════════════════════════════════════════════════════════════ */}
        {subtab === "platillos" && (
          <div className="space-y-4">
            {/* Grid de Platillos */}
            {platillosFiltrados.length === 0 ? (
              <div className="text-center py-20 text-[#6B7A8D] bg-white rounded-2xl border border-[#E2E8F0] shadow-sm">
                <Utensils size={48} className="mx-auto mb-4 opacity-20" />
                <div className="text-[16px] font-semibold mb-1.5 text-[#0B1929]">
                  {platillos.length === 0 ? "El catálogo de platillos está vacío" : "No hay platillos que coincidan"}
                </div>
                <div className="text-[13px] text-[#6B7A8D]">
                  {platillos.length === 0 && isSuperadmin ? "Agrega el primer platillo con el botón de arriba" : "Intenta con otros filtros"}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
                {platillosPaginados.map((p) => {
                  const badge = platilloCatColors[p.categoria] || { bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-200" };
                  const catLabel = CATEGORIAS_PLATILLOS.find(c => c.id === p.categoria)?.nombre || p.categoria;

                  return (
                    <div
                      key={p.id}
                      className="group bg-white border border-[#E2E8F0] shadow-sm rounded-2xl overflow-hidden relative transition-all hover:shadow-md flex flex-col justify-between"
                    >
                      {/* Media Area */}
                      <div
                        onClick={() => setRecipePreviewModal(p)}
                        className="h-[145px] bg-slate-100 relative overflow-hidden cursor-pointer"
                      >
                        {p.foto_url ? (
                          <CachedImage
                            src={p.foto_url}
                            alt={p.nombre}
                            loading="lazy"
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                            fallback={
                              <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1">
                                <Utensils size={36} />
                              </div>
                            }
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1">
                            <Utensils size={36} />
                            <span className="text-[11px] font-semibold">Sin imagen</span>
                          </div>
                        )}
                        <div className="absolute top-2.5 left-2.5">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border shadow-2xs ${badge.bg} ${badge.text} ${badge.border}`}>
                            {catLabel}
                          </span>
                        </div>
                        <div className="absolute top-2.5 right-2.5">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-[#0B1929]/80 text-white backdrop-blur-xs flex items-center gap-1 shadow-2xs">
                            <Flame className="w-3 h-3 text-amber-400" />
                            <span>{p.calorias || 0} kcal</span>
                          </span>
                        </div>
                      </div>

                      {/* Content */}
                      <div className="p-3.5 flex-1 flex flex-col justify-between">
                        <div>
                          <h4 className="font-bold text-[14px] text-[#0B1929] leading-snug line-clamp-2 mb-2">
                            {p.nombre}
                          </h4>

                          {/* Macros Pills */}
                          <div className="grid grid-cols-3 gap-1.5 mb-2.5 text-center">
                            <div className="bg-red-50/70 border border-red-100 rounded-lg p-1">
                              <span className="text-[10px] text-red-600 block font-semibold">Proteína</span>
                              <span className="text-xs font-bold text-red-900">{p.proteina || 0}g</span>
                            </div>
                            <div className="bg-amber-50/70 border border-amber-100 rounded-lg p-1">
                              <span className="text-[10px] text-amber-600 block font-semibold">Carbos</span>
                              <span className="text-xs font-bold text-amber-900">{p.carbohidratos || 0}g</span>
                            </div>
                            <div className="bg-emerald-50/70 border border-emerald-100 rounded-lg p-1">
                              <span className="text-[10px] text-emerald-600 block font-semibold">Grasas</span>
                              <span className="text-xs font-bold text-emerald-900">{p.grasas || 0}g</span>
                            </div>
                          </div>

                          {/* Equivalentes SMAE Estructurados del Platillo */}
                          {p.smae_equivalentes && Object.keys(p.smae_equivalentes).length > 0 && (
                            <div className="flex flex-wrap gap-1 mb-2">
                              {Object.entries(p.smae_equivalentes)
                                .filter(([, val]) => Number(val) > 0)
                                .map(([gId, val]) => {
                                  const grp = SMAE_GROUPS_MAP[gId];
                                  if (!grp) return null;
                                  return (
                                    <span
                                      key={gId}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50/90 border border-emerald-200/80 text-[10px] font-bold text-emerald-900"
                                      title={`${val} eq de ${grp.nombre}`}
                                    >
                                      <span>{grp.icono}</span>
                                      <span>{val} {grp.corto}</span>
                                    </span>
                                  );
                                })}
                            </div>
                          )}

                          {/* Recipe preview */}
                          {p.texto && (
                            <p className="text-[11px] text-[#6B7A8D] line-clamp-2 leading-relaxed mb-2">
                              {p.texto}
                            </p>
                          )}
                        </div>

                        {/* Regla 1 + ⋮ */}
                        <div className="flex items-center gap-1.5 pt-2.5 flux-hairline-t">
                          {isSuperadmin ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditPlatillo(p)}
                                className="flex-1 h-9 flex justify-center items-center gap-1.5 bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] rounded-xl px-3 text-xs font-semibold transition-colors cursor-pointer"
                              >
                                <Edit2 size={13} className="text-[var(--brand-primary)]" /> Editar
                              </button>
                              <ActionMenu
                                title={p.nombre}
                                size="md"
                                variant="subtle"
                                buttonLabel={`Más opciones para ${p.nombre}`}
                                items={[
                                  {
                                    id: "preview",
                                    label: "Ver receta completa",
                                    icon: <Eye size={15} />,
                                    onClick: () => setRecipePreviewModal(p),
                                  },
                                  {
                                    id: "delete",
                                    label: "Eliminar platillo",
                                    icon: <Trash2 size={15} />,
                                    danger: true,
                                    onClick: () => setDeletePlatilloModal(p),
                                  },
                                ]}
                              />
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setRecipePreviewModal(p)}
                              className="flex-1 h-9 flex items-center justify-center gap-1.5 text-[#0B1929] bg-[#F3F6FA] hover:bg-[#E8EEF6] rounded-xl px-3 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <Eye size={13} className="text-[var(--brand-primary)]" />
                              <span>Ver receta</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════════════════════ */}
        {/* VISTA 3: ALIMENTOS EQUIVALENTES SMAE */}
        {/* ═════════════════════════════════════════════════════════════════════════ */}
        {subtab === "ingredientes" && (
          <div className="space-y-4">
            {/* Grid de Alimentos SMAE */}
            {ingredientesFiltrados.length === 0 ? (
              <div className="text-center py-20 text-[#6B7A8D] bg-white rounded-2xl border border-[#E2E8F0] shadow-sm">
                <Apple size={48} className="mx-auto mb-4 opacity-20" />
                <div className="text-[16px] font-semibold mb-1.5 text-[#0B1929]">
                  {ingredientes.length === 0 ? "El catálogo de alimentos SMAE está vacío" : "No hay alimentos SMAE que coincidan"}
                </div>
                <div className="text-[13px] text-[#6B7A8D]">
                  {ingredientes.length === 0 && isSuperadmin ? "Agrega el primer alimento SMAE con el botón de arriba" : "Intenta con otros filtros"}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
                {ingredientesPaginados.map((ing) => {
                  const catInfo = CATEGORIAS_INGREDIENTES.find(c => c.id === ing.categoria);

                  return (
                    <div
                      key={ing.id}
                      className="group bg-white border border-[#E2E8F0] shadow-sm rounded-2xl overflow-hidden relative transition-all hover:shadow-md flex flex-col justify-between"
                    >
                      {/* Media Area */}
                      <div className="h-[145px] bg-[#F8FAFC] relative overflow-hidden flex items-center justify-center p-4 border-b border-[#F0F4FA]">
                        {ing.foto ? (
                          <img
                            src={ing.foto}
                            alt={ing.nombre}
                            loading="lazy"
                            decoding="async"
                            className="max-h-[105px] max-w-[105px] object-contain drop-shadow-md group-hover:scale-105 transition-transform duration-300"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = "https://images.unsplash.com/photo-1498837167922-ddd27525d352?w=150&auto=format&fit=crop&q=60";
                            }}
                          />
                        ) : (
                          <Apple className="w-10 h-10 text-slate-300" />
                        )}

                        {/* Badges superiores sobre el media */}
                        <div className="absolute top-2.5 left-2.5">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border shadow-2xs bg-white/95 text-[#0B1929] border-slate-200 backdrop-blur-xs flex items-center gap-1.5">
                            <span>{catInfo?.icono || "🍽️"}</span>
                            <span>{catInfo?.corto || catInfo?.nombre || ing.categoria}</span>
                          </span>
                        </div>
                        <div className="absolute top-2.5 right-2.5">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-[#0B1929]/80 text-white backdrop-blur-xs flex items-center gap-1 shadow-2xs">
                            <Flame className="w-3 h-3 text-emerald-400" />
                            <span>{ing.smaeMeta?.kcal ?? catInfo?.kcal ?? 0} kcal / 1 eq</span>
                          </span>
                        </div>
                      </div>

                      {/* Content */}
                      <div className="p-3.5 flex-1 flex flex-col justify-between">
                        <div>
                          <h4 className="font-bold text-[14px] text-[#0B1929] leading-snug line-clamp-2 mb-2 text-left">
                            {ing.nombre}
                          </h4>

                          {/* Especificaciones oficiales de 1 Equivalente SMAE */}
                          <div className="grid grid-cols-2 gap-1.5 mb-2 text-center">
                            <div className="bg-emerald-50/70 border border-emerald-100 rounded-lg p-1.5">
                              <span className="text-[10px] text-emerald-700 block font-semibold">Porción (1 Eq)</span>
                              <span className="text-xs font-bold text-emerald-950 truncate block">{ing.porcion1Eq || `${ing.gramosBase || 30} g`}</span>
                            </div>
                            <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-1.5">
                              <span className="text-[10px] text-slate-500 block font-semibold">Macros (1 Eq)</span>
                              <span className="text-[11px] font-bold text-slate-800 block truncate">
                                {ing.smaeMeta?.proteina ?? 0}P · {ing.smaeMeta?.carbohidratos ?? 0}C · {ing.smaeMeta?.grasas ?? 0}G
                              </span>
                            </div>
                          </div>
                          {Array.isArray(ing.dietTags) && ing.dietTags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mb-2">
                              {ing.dietTags.map((tg) => {
                                const meta = DISH_RESTRICTION_OPTIONS.find((d) => d.id === tg);
                                return (
                                  <span key={tg} className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                    {meta ? `${meta.icono} ${meta.label}` : tg}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Regla 1 + ⋮ */}
                        {isSuperadmin && (
                          <div className="flex items-center gap-1.5 pt-2.5 flux-hairline-t">
                            <button
                              type="button"
                              onClick={() => openEditIng(ing)}
                              className="flex-1 h-9 flex justify-center items-center gap-1.5 bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] rounded-xl px-3 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <Edit2 size={13} className="text-[var(--brand-primary)]" /> Editar
                            </button>
                            <ActionMenu
                              title={ing.nombre}
                              size="md"
                              variant="subtle"
                              buttonLabel={`Más opciones para ${ing.nombre}`}
                              items={[
                                {
                                  id: "delete",
                                  label: "Eliminar alimento SMAE",
                                  icon: <Trash2 size={15} />,
                                  danger: true,
                                  onClick: () => setDeleteIngModal(ing),
                                },
                              ]}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── Barra de Paginación Numerada (24 por página) ── */}
        {totalPages > 1 && (
          <div className="mt-6 pt-4 border-t border-[#E2E8F0]/80 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#6B7A8D]">
              Mostrando <strong className="text-[#0B1929]">{pageStartIdx + 1}–{pageEndIdx}</strong> de{" "}
              <strong className="text-[#0B1929]">{activeTotalItems}</strong>
            </span>
            <div className="flex items-center gap-1 flex-wrap justify-center">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => goToPage(safePage - 1)}
                className="w-9 h-9 rounded-xl bg-white border border-[#E2E8F0] text-[#0B1929] hover:bg-[#F0F4FA] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                title="Página anterior"
                aria-label="Página anterior"
              >
                <ChevronLeft size={16} />
              </button>
              {pageNumbers.map((num, idx) =>
                num === "..." ? (
                  <span key={`dots-${idx}`} className="px-1.5 text-xs font-bold text-[#94A3B8]">
                    …
                  </span>
                ) : (
                  <button
                    key={num}
                    type="button"
                    onClick={() => goToPage(num)}
                    className={`min-w-9 h-9 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      num === safePage
                        ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                        : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#F0F4FA] hover:text-[#0B1929]"
                    }`}
                  >
                    {num}
                  </button>
                )
              )}
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => goToPage(safePage + 1)}
                className="w-9 h-9 rounded-xl bg-white border border-[#E2E8F0] text-[#0B1929] hover:bg-[#F0F4FA] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                title="Página siguiente"
                aria-label="Página siguiente"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODALES DE CREACIÓN Y EDICIÓN */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}

      {/* Modal Ejercicio */}
      {showEjModal && (
        <div className="fixed inset-0 z-[100] bg-[#0B1929]/40 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
          <div className="bg-white rounded-none md:rounded-2xl w-full md:max-w-md h-full max-h-full md:h-auto md:max-h-[90vh] shadow-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex justify-between items-center modal-safe-header">
              <h3 className="font-bold text-lg text-[#0B1929] flex items-center gap-2">
                {editEj ? <><Edit2 size={20} className="text-[var(--brand-primary)]" /> Editar ejercicio</> : <><Plus size={20} className="text-[var(--brand-primary)]" /> Nuevo ejercicio</>}
              </h3>
              <button onClick={() => setShowEjModal(false)} className="text-[#6B7A8D] hover:text-[#0B1929] transition-colors"><X size={20} /></button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 min-h-0 flex flex-col gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#0B1929] mb-1.5">Nombre del ejercicio</label>
                <input value={formEj.nombre} onChange={e => setFormEj(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej. Press de banca inclinado" className="w-full h-[40px] bg-white border border-[#E2E8F0] rounded-xl px-3.5 text-sm text-[#0B1929] outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] transition-all" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0B1929] mb-1.5">Grupo muscular</label>
                <CustomSelect
                  value={formEj.grupo_muscular}
                  onChange={v => setFormEj(p => ({ ...p, grupo_muscular: v }))}
                  options={GRUPOS_MUSCULARES.map(g => ({ value: g.id, label: g.nombre }))}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0B1929] mb-1.5">GIF / Video del ejercicio</label>
                <div className="border border-dashed border-gray-300 rounded-xl p-5 text-center bg-gray-50">
                  {formEj.gif_url ? (
                    <div>
                      {/\.(mp4|webm|mov)($|\?)/i.test(formEj.gif_url) ? (
                        <video src={formEj.gif_url} autoPlay loop muted playsInline className="max-h-[140px] rounded-lg mx-auto mb-3 shadow-sm object-cover" />
                      ) : (
                        <img src={formEj.gif_url} alt="preview" className="max-h-[140px] rounded-lg mx-auto mb-3 shadow-sm object-cover" />
                      )}
                      <div>
                        <button onClick={() => setFormEj(p => ({ ...p, gif_url: "" }))} className="text-sm px-3 py-1.5 border border-[#E2E8F0] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 bg-white rounded-lg font-semibold transition-colors">
                          Cambiar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <Video size={36} className="mx-auto mb-2 text-gray-300" />
                      <div className="text-[13px] text-[#6B7A8D] mb-3">Sube un GIF o video MP4</div>
                      <input
                        id="gif-upload"
                        type="file"
                        accept="image/gif,video/mp4,image/png,image/jpg,image/jpeg"
                        className="hidden"
                        onChange={e => e.target.files[0] && uploadGif(e.target.files[0])}
                      />
                      <label
                        htmlFor="gif-upload"
                        className="inline-block px-4 py-2 bg-[var(--brand-primary)]/10 hover:bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] border border-[var(--brand-primary)]/20 rounded-lg font-semibold text-[12px] cursor-pointer transition-colors shadow-sm"
                      >
                        {uploadingEj ? "Subiendo..." : "Seleccionar archivo"}
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="p-5 border-t border-[#E2E8F0] flex gap-2.5 justify-end bg-gray-50 modal-safe-footer">
              <button onClick={() => setShowEjModal(false)} className="h-[40px] px-4 border border-[#E2E8F0] bg-white hover:bg-gray-50 text-[#6B7A8D] rounded-xl font-semibold text-sm transition-colors cursor-pointer">
                Cancelar
              </button>
              <button onClick={saveEj} disabled={savingEj || uploadingEj} className="h-[40px] px-4 bg-[var(--brand-primary)] hover:opacity-90 text-white rounded-xl font-semibold text-sm shadow-sm transition-opacity disabled:opacity-50 flex items-center gap-2 cursor-pointer">
                {savingEj ? "Guardando..." : "Guardar ejercicio"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Platillo */}
      {showPlatilloModal && (
        <div className="fixed inset-0 z-[100] bg-[#0B1929]/40 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
          <div className="bg-white rounded-none md:rounded-2xl w-full md:max-w-2xl h-full max-h-full md:h-auto md:max-h-[92vh] shadow-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex justify-between items-center modal-safe-header">
              <h3 className="font-bold text-lg text-[#0B1929] flex items-center gap-2">
                {editPlatillo ? <><Edit2 size={20} className="text-[var(--brand-primary)]" /> Editar platillo SMAE</> : <><Plus size={20} className="text-[var(--brand-primary)]" /> Nuevo platillo SMAE</>}
              </h3>
              <button onClick={() => setShowPlatilloModal(false)} className="text-[#6B7A8D] hover:text-[#0B1929] transition-colors"><X size={20} /></button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 min-h-0 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">Nombre del platillo</label>
                  <input
                    value={formPlatillo.nombre}
                    onChange={e => setFormPlatillo(p => ({ ...p, nombre: e.target.value }))}
                    placeholder="Ej. Salmón a la plancha con espárragos y arroz integral"
                    className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3 py-2 text-sm text-[#0B1929] outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] transition-all font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">Tiempo de comida</label>
                  <CustomSelect
                    value={formPlatillo.categoria}
                    onChange={v => setFormPlatillo(p => ({ ...p, categoria: v }))}
                    options={CATEGORIAS_PLATILLOS.filter(c => c.id !== "todos").map(c => ({ value: c.id, label: `${c.icono} ${c.nombre}` }))}
                  />
                </div>
              </div>

              {/* 1. Alimentos Seleccionados en el Platillo (Bloques Variables como en Rutinas) */}
              <div className="p-3.5 bg-[#F8FAFC] rounded-2xl border border-[#E2E8F0] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
                      <span>🥑</span>
                      <span>Alimentos SMAE del Platillo ({(formPlatillo.ingredientes_smae || []).length})</span>
                    </span>
                    <span className="text-[11px] text-[#6B7A8D]">
                      Ajusta los equivalentes con - / + y todo el platillo recalculará gramos, calorías y macros en vivo.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPlatilloIngCatalog((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] hover:opacity-90 text-white text-xs font-bold transition-all cursor-pointer shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showPlatilloIngCatalog ? "Ocultar catálogo SMAE" : "Agregar alimentos SMAE"}</span>
                  </button>
                </div>

                {/* Lista de Alimentos Agregados */}
                {(formPlatillo.ingredientes_smae || []).length === 0 ? (
                  <div className="p-4 rounded-xl bg-white border border-dashed border-[#CBD5E1] text-center text-xs text-[#6B7A8D]">
                    Aún no has agregado alimentos a este platillo. Selecciona los ingredientes abajo del catálogo oficial SMAE.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {computeSmaeFromIngredientItems(formPlatillo.ingredientes_smae).details.map((det, idx) => (
                      <div
                        key={`${det.nombre}_${idx}`}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {det.foto && (
                            <img
                              src={det.foto}
                              alt={det.nombre}
                              className="w-8 h-8 rounded-lg object-contain bg-[#F8FAFC] border border-[#E2E8F0] shrink-0"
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
                              onClick={() => adjustPlatilloIngredienteEq(det.nombre, -0.5)}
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
                                onChange={(e) => setPlatilloIngredienteEqDirect(det.nombre, e.target.value)}
                                onBlur={(e) => commitPlatilloIngredienteEqDirect(det.nombre, e.target.value)}
                                className="w-11 px-1 py-0.5 text-xs font-mono font-extrabold text-[#0B1929] text-center bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[var(--brand-primary)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                title="Escribe un equivalente exacto (ej. 0.6, 1.25) o usa - / + en pasos de 0.5"
                              />
                              <span className="text-[10px] font-mono font-bold text-[#6B7A8D] ml-0.5">eq</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => adjustPlatilloIngredienteEq(det.nombre, 0.5)}
                              className="w-5 h-5 rounded bg-[var(--brand-primary)] hover:opacity-90 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                              title="Sumar 0.5 equivalentes"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => togglePlatilloIngrediente(det.nombre)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Quitar alimento del platillo"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Buscador desplegable del Catálogo Oficial SMAE */}
                {showPlatilloIngCatalog && (
                  <div className="p-3 rounded-xl bg-white border border-[#E2E8F0] space-y-2.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={platilloIngSearch}
                        onChange={(e) => setPlatilloIngSearch(e.target.value)}
                        placeholder="Buscar alimento SMAE para agregar (ej. Salmón, Arroz, Pechuga, Huevo, Aguacate)..."
                        className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-xs text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                      />
                      {platilloIngSearch && (
                        <button
                          type="button"
                          onClick={() => setPlatilloIngSearch("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {CATEGORIAS_INGREDIENTES.map((cat) => {
                        const active = platilloIngCat === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setPlatilloIngCat(cat.id)}
                            className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg shrink-0 transition-all flex items-center gap-1 border cursor-pointer ${
                              active
                                ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-2xs"
                                : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-gray-50"
                            }`}
                          >
                            <span>{cat.icono}</span>
                            <span>{cat.corto || cat.nombre}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-0.5">
                      {buscarIngredientes(platilloIngSearch, platilloIngCat)
                        .slice(0, 60)
                        .map((item) => {
                          const isChecked = (formPlatillo.ingredientes_smae || []).some(
                            (it) => it.nombre === item.nombre
                          );
                          const smaeGrp = item.smaeGroup ? SMAE_GROUPS_MAP[item.smaeGroup] : null;
                          return (
                            <div
                              key={item.id}
                              onClick={() => togglePlatilloIngrediente(item.nombre)}
                              className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer select-none transition-all ${
                                isChecked
                                  ? "bg-[var(--brand-primary)]/10 border-[var(--brand-primary)] ring-1 ring-[var(--brand-primary)]"
                                  : "bg-[#F8FAFC] border-[#E2E8F0] hover:bg-white hover:border-[var(--brand-primary)]/50"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {}}
                                className="mt-0.5 rounded accent-[var(--brand-primary)] w-3.5 h-3.5 pointer-events-none shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-[#0B1929] leading-snug line-clamp-2">{item.nombre}</div>
                                <div className="text-[11px] text-[#6B7A8D] leading-snug mt-0.5">
                                  1 eq: <strong className="text-[var(--brand-primary)]">{item.porcion1Eq}</strong>
                                  {smaeGrp ? ` · ${smaeGrp.corto}` : ""}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Receta / Vista del Paciente (Solo lectura - Generada con IA al Guardar) */}
              <div className="p-3.5 bg-[#F8FAFC] rounded-2xl border border-[#E2E8F0] space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    <span>Receta para el Paciente (Generada con IA · Solo Lectura)</span>
                  </label>
                </div>
                {formPlatillo.texto && !formPlatillo.pendienteIa ? (
                  <textarea
                    rows={3}
                    readOnly
                    value={formPlatillo.texto}
                    className="w-full bg-white border border-[#E2E8F0] rounded-xl p-3 text-xs text-[#0B1929] outline-none leading-relaxed cursor-default select-text"
                  />
                ) : (
                  <div className="p-3 rounded-xl bg-white border border-[#E2E8F0] text-xs text-[#0B1929] leading-relaxed space-y-1">
                    <p className="font-semibold flex items-center gap-1.5 text-[var(--brand-primary)]">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                      <span>
                        Al dar clic en «Guardar platillo SMAE», la IA redactará automáticamente la descripción culinaria respetando las porciones exactas de arriba.
                      </span>
                    </p>
                    {formPlatillo.texto && (
                      <p className="text-[11px] text-[#6B7A8D] pt-1 border-t border-[#E2E8F0] italic">
                        Versión anterior: {formPlatillo.texto}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Resumen Automático de Equivalentes SMAE y Macros Oficiales */}
              <div className="p-3.5 bg-[#F8FAFC] rounded-2xl border border-[#E2E8F0] space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold text-[#0B1929] uppercase tracking-wider">
                    Equivalentes y Macros Oficiales (Calculados por Literatura SMAE)
                  </span>
                  <span className="text-[10px] font-semibold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2 py-0.5 rounded-full border border-[var(--brand-primary)]/25">
                    100% Automático
                  </span>
                </div>

                {Object.keys(formPlatillo.smae_equivalentes || {}).filter((k) => !k.startsWith("_") && Number(formPlatillo.smae_equivalentes[k]) > 0).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(formPlatillo.smae_equivalentes || {})
                      .filter(([k, val]) => !k.startsWith("_") && Number(val) > 0)
                      .map(([gId, val]) => {
                        const grp = SMAE_GROUPS_MAP[gId];
                        if (!grp) return null;
                        return (
                          <span
                            key={gId}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[var(--brand-primary)]/30 text-[11px] font-bold text-[var(--brand-primary)] shadow-2xs"
                          >
                            <span>{grp.icono}</span>
                            <span>{val} eq {grp.corto}</span>
                          </span>
                        );
                      })}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-white border border-[#E2E8F0] rounded-xl p-2 text-center">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Calorías</span>
                    <span className="text-sm font-extrabold text-[#0B1929]">{formPlatillo.calorias || 0} kcal</span>
                  </div>
                  <div className="bg-red-50/60 border border-red-100 rounded-xl p-2 text-center">
                    <span className="block text-[10px] font-bold text-red-600 uppercase">Proteína</span>
                    <span className="text-sm font-extrabold text-red-900">{formPlatillo.proteina || 0} g</span>
                  </div>
                  <div className="bg-amber-50/60 border border-amber-100 rounded-xl p-2 text-center">
                    <span className="block text-[10px] font-bold text-amber-600 uppercase">Carbos</span>
                    <span className="text-sm font-extrabold text-amber-900">{formPlatillo.carbohidratos || 0} g</span>
                  </div>
                  <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-2 text-center">
                    <span className="block text-[10px] font-bold text-emerald-600 uppercase">Grasas</span>
                    <span className="text-sm font-extrabold text-emerald-900">{formPlatillo.grasas || 0} g</span>
                  </div>
                </div>
              </div>

              {/* Etiquetas Clínicas de Alérgenos / Restricciones */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">
                  Etiquetas Clínicas de Alérgenos (Para cruce con Evaluación del Paciente)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DISH_RESTRICTION_OPTIONS.map((opt) => {
                    const active = (formPlatillo.tags_restriccion || []).includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => togglePlatilloRestrictionTag(opt.id)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                          active
                            ? "bg-amber-50 text-amber-900 border-amber-300 shadow-2xs"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <span>{opt.icono}</span>
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Imagen / Fotografía */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">Fotografía del Platillo</label>
                <div className="border border-dashed border-gray-300 rounded-xl p-4 text-center bg-gray-50 flex flex-col items-center gap-3">
                  {formPlatillo.foto_url ? (
                    <div className="w-full flex flex-col items-center">
                      <img src={formPlatillo.foto_url} alt="preview" className="h-28 w-auto max-w-full rounded-xl object-cover shadow-sm mb-2" />
                      <button
                        type="button"
                        onClick={() => setFormPlatillo(p => ({ ...p, foto_url: "" }))}
                        className="text-xs px-3 py-1 border border-[#E2E8F0] text-red-600 bg-white hover:bg-red-50 rounded-lg font-semibold transition-colors"
                      >
                        Quitar fotografía
                      </button>
                    </div>
                  ) : (
                    <div className="w-full space-y-2">
                      <ImageIcon size={32} className="mx-auto text-gray-300" />
                      <div className="text-[12px] text-[#6B7A8D]">Sube una foto o pega un enlace web directo</div>
                      <div className="flex gap-2 justify-center flex-wrap">
                        <input
                          id="platillo-foto-upload"
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={e => e.target.files[0] && uploadPlatilloFoto(e.target.files[0])}
                        />
                        <label
                          htmlFor="platillo-foto-upload"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--brand-primary)]/10 hover:bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] border border-[var(--brand-primary)]/20 rounded-lg font-semibold text-xs cursor-pointer transition-colors shadow-2xs"
                        >
                          <Upload size={13} /> {uploadingPlatillo ? "Subiendo..." : "Subir archivo"}
                        </label>
                      </div>
                    </div>
                  )}
                  <input
                    type="url"
                    value={formPlatillo.foto_url}
                    onChange={e => setFormPlatillo(p => ({ ...p, foto_url: e.target.value }))}
                    placeholder="O pega URL de imagen (https://...)"
                    className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3 py-1.5 text-xs text-[#0B1929] outline-none focus:border-[var(--brand-primary)] transition-all"
                  />
                </div>
              </div>

              {/* Palabras clave */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">Palabras clave de búsqueda (opcional)</label>
                <input
                  value={formPlatillo.keywordsStr}
                  onChange={e => setFormPlatillo(p => ({ ...p, keywordsStr: e.target.value }))}
                  placeholder="Ej. salmon, pescado, arroz, espárragos, omega 3"
                  className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3 py-2 text-xs text-[#0B1929] outline-none focus:border-[var(--brand-primary)] transition-all"
                />
              </div>
            </div>

            <div className="p-4 sm:p-5 border-t border-[#E2E8F0] flex gap-2.5 justify-end bg-gray-50 modal-safe-footer">
              <button
                type="button"
                onClick={() => setShowPlatilloModal(false)}
                className="px-4 py-2 border border-[#E2E8F0] bg-white hover:bg-gray-50 text-[#6B7A8D] rounded-xl font-semibold text-sm transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={savePlatillo}
                disabled={savingPlatillo || uploadingPlatillo}
                className="px-4 py-2 bg-[var(--brand-primary)] hover:opacity-90 text-white rounded-xl font-semibold text-sm shadow-sm transition-opacity disabled:opacity-50 flex items-center gap-2 cursor-pointer"
              >
                {savingPlatillo ? "Redactando con IA y guardando..." : "Guardar platillo SMAE"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Alimento Equivalente SMAE */}
      {showIngModal && (
        <div className="fixed inset-0 z-[100] bg-[#0B1929]/40 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
          <div className="bg-white rounded-none md:rounded-2xl w-full md:max-w-lg h-full max-h-full md:h-auto md:max-h-[90vh] shadow-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex justify-between items-center modal-safe-header">
              <h3 className="font-bold text-lg text-[#0B1929] flex items-center gap-2">
                {editIng ? <><Edit2 size={20} className="text-[var(--brand-primary)]" /> Editar Alimento SMAE</> : <><Plus size={20} className="text-[var(--brand-primary)]" /> Nuevo Alimento SMAE</>}
              </h3>
              <button onClick={() => setShowIngModal(false)} className="text-[#6B7A8D] hover:text-[#0B1929] transition-colors"><X size={20} /></button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 min-h-0 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">Nombre del Alimento (SMAE)</label>
                <input
                  value={formIng.nombre}
                  onChange={e => setFormIng(p => ({ ...p, nombre: e.target.value }))}
                  placeholder="Ej. Pechuga de pollo sin piel cocida"
                  className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3 py-2 text-sm text-[#0B1929] outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] transition-all font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">Grupo Oficial SMAE (5ª Edición)</label>
                <CustomSelect
                  value={formIng.smaeGroup || formIng.categoria}
                  onChange={v => setFormIng(p => ({ ...p, categoria: v, smaeGroup: v }))}
                  options={CATEGORIAS_INGREDIENTES.filter(c => c.id !== "todos").map(c => ({
                    value: c.id,
                    label: `${c.icono} ${c.nombre} (${c.kcal ?? 0} kcal · ${c.proteina ?? 0}P/${c.carbohidratos ?? 0}C/${c.grasas ?? 0}G)`
                  }))}
                />
              </div>

              {/* Porción Oficial de 1 Equivalente SMAE */}
              <div className="p-3.5 bg-emerald-50/40 rounded-2xl border border-emerald-200/80">
                <span className="text-xs font-bold text-emerald-950 uppercase tracking-wider block mb-2">
                  Porción Oficial para 1 Equivalente SMAE
                </span>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Cantidad (1 Eq)</label>
                    <input
                      type="number"
                      step="0.25"
                      value={formIng.cantidadBase}
                      onChange={e => setFormIng(p => ({ ...p, cantidadBase: e.target.value }))}
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-1.5 text-sm font-bold text-[#0B1929] outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Unidad Casera</label>
                    <input
                      value={formIng.unidadBase}
                      onChange={e => setFormIng(p => ({ ...p, unidadBase: e.target.value }))}
                      placeholder="taza, pieza, cda, g"
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-1.5 text-sm font-bold text-[#0B1929] outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-emerald-700 mb-1">Peso Neto (g/ml)</label>
                    <input
                      type="number"
                      value={formIng.gramosBase}
                      onChange={e => setFormIng(p => ({ ...p, gramosBase: e.target.value }))}
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-1.5 text-sm font-bold text-[#0B1929] outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>
                </div>
              </div>

              {/* Etiquetas Clínicas de Alérgenos */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">
                  Alérgenos / Restricciones Alimentarias
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DISH_RESTRICTION_OPTIONS.map((opt) => {
                    const active = (formIng.dietTags || []).includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleIngDietTag(opt.id)}
                        className={`px-2.5 py-1 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                          active
                            ? "bg-amber-50 text-amber-900 border-amber-300"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <span>{opt.icono}</span>
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-1.5">Fotografía personalizada (opcional)</label>
                <div className="border border-dashed border-gray-300 rounded-xl p-4 text-center bg-gray-50 flex flex-col items-center gap-3">
                  {formIng.foto ? (
                    <div className="flex flex-col items-center">
                      <div className="w-20 h-20 bg-white rounded-2xl p-2 border border-[#E2E8F0] flex items-center justify-center mb-2 shadow-2xs">
                        <img src={formIng.foto} alt="preview" className="max-h-full max-w-full object-contain" />
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormIng(p => ({ ...p, foto: "" }))}
                        className="text-xs px-2.5 py-1 border border-[#E2E8F0] text-red-600 bg-white hover:bg-red-50 rounded-lg font-semibold transition-colors"
                      >
                        Usar icono oficial SMAE
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Apple size={28} className="mx-auto text-emerald-500" />
                      <div className="text-[12px] text-[#6B7A8D]">Por defecto se muestra el badge oficial de su grupo SMAE. Puedes subir una imagen propia si lo deseas:</div>
                      <input
                        id="ing-foto-upload"
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={e => e.target.files[0] && uploadIngredienteFoto(e.target.files[0])}
                      />
                      <label
                        htmlFor="ing-foto-upload"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--brand-primary)]/10 hover:bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] border border-[var(--brand-primary)]/20 rounded-lg font-semibold text-xs cursor-pointer transition-colors shadow-2xs"
                      >
                        <Upload size={13} /> {uploadingIng ? "Subiendo..." : "Subir archivo"}
                      </label>
                    </div>
                  )}
                  <input
                    type="url"
                    value={formIng.foto}
                    onChange={e => setFormIng(p => ({ ...p, foto: e.target.value }))}
                    placeholder="O pega URL (https://...)"
                    className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3 py-1.5 text-xs text-[#0B1929] outline-none focus:border-[var(--brand-primary)] transition-all"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 sm:p-5 border-t border-[#E2E8F0] flex gap-2.5 justify-end bg-gray-50 modal-safe-footer">
              <button
                type="button"
                onClick={() => setShowIngModal(false)}
                className="px-4 py-2 border border-[#E2E8F0] bg-white hover:bg-gray-50 text-[#6B7A8D] rounded-xl font-semibold text-sm transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={saveIng}
                disabled={savingIng || uploadingIng}
                className="px-4 py-2 bg-[var(--brand-primary)] hover:opacity-90 text-white rounded-xl font-semibold text-sm shadow-sm transition-opacity disabled:opacity-50 flex items-center gap-2 cursor-pointer"
              >
                {savingIng ? "Guardando..." : "Guardar Alimento SMAE"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL PREVIEW DE RECETA / DETALLE DE PLATILLO */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {recipePreviewModal && (
        <div
          onClick={() => setRecipePreviewModal(null)}
          className="fixed inset-0 bg-[#0B1929]/50 backdrop-blur-sm z-[200] flex items-center justify-center p-0 md:p-4 animate-in fade-in"
        >
          <div
            className="bg-white rounded-none md:rounded-3xl md:max-w-lg w-full h-full max-h-full md:h-auto md:max-h-[90vh] overflow-hidden border-0 md:border border-[#E2E8F0] shadow-2xl relative flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Header con Imagen */}
            <div className="h-52 bg-slate-100 relative overflow-hidden shrink-0">
              {recipePreviewModal.foto_url ? (
                <img
                  src={recipePreviewModal.foto_url}
                  alt={recipePreviewModal.nombre}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-300">
                  <Utensils size={48} />
                </div>
              )}
              <button
                onClick={() => setRecipePreviewModal(null)}
                className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[#0B1929]/60 hover:bg-[#0B1929] text-white flex items-center justify-center transition-colors cursor-pointer shadow-lg"
              >
                <X size={18} />
              </button>
              <div className="absolute bottom-3 left-3">
                <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-[#0B1929]/80 text-white backdrop-blur-xs shadow-md flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  <span>{recipePreviewModal.calorias || 0} kcal</span>
                </span>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-primary)] block mb-1">
                  {CATEGORIAS_PLATILLOS.find(c => c.id === recipePreviewModal.categoria)?.nombre || recipePreviewModal.categoria}
                </span>
                <h3 className="text-lg sm:text-xl font-bold text-[#0B1929] leading-snug">
                  {recipePreviewModal.nombre}
                </h3>
              </div>

              {/* Macro breakdown */}
              <div className="grid grid-cols-3 gap-2 p-3 bg-gray-50 rounded-2xl border border-[#E2E8F0] text-center">
                <div>
                  <span className="text-[10px] text-red-600 block font-semibold uppercase">Proteína</span>
                  <span className="text-base font-extrabold text-red-950">{recipePreviewModal.proteina || 0}g</span>
                </div>
                <div>
                  <span className="text-[10px] text-amber-600 block font-semibold uppercase">Carbos</span>
                  <span className="text-base font-extrabold text-amber-950">{recipePreviewModal.carbohidratos || 0}g</span>
                </div>
                <div>
                  <span className="text-[10px] text-emerald-600 block font-semibold uppercase">Grasas</span>
                  <span className="text-base font-extrabold text-emerald-950">{recipePreviewModal.grasas || 0}g</span>
                </div>
              </div>

              {/* Desglose de Equivalentes SMAE en Preview */}
              {recipePreviewModal.smae_equivalentes && Object.keys(recipePreviewModal.smae_equivalentes).length > 0 && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200/80">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-950 block mb-2">
                    ⚖️ Equivalentes SMAE del Platillo
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(recipePreviewModal.smae_equivalentes)
                      .filter(([, val]) => Number(val) > 0)
                      .map(([gId, val]) => {
                        const grp = SMAE_GROUPS_MAP[gId];
                        if (!grp) return null;
                        return (
                          <span
                            key={gId}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-emerald-900 shadow-2xs"
                          >
                            <span>{grp.icono}</span>
                            <span>{val} eq {grp.nombre}</span>
                          </span>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Recipe instructions */}
              <div>
                <h4 className="text-xs font-bold text-[#0B1929] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>Instrucciones y Gramajes</span>
                </h4>
                <div className="p-4 rounded-2xl bg-blue-50/40 border border-blue-100/70 text-xs sm:text-[13px] text-[#334155] leading-relaxed whitespace-pre-line">
                  {recipePreviewModal.texto || "No se han especificado instrucciones de preparación para este platillo."}
                </div>
              </div>

              {/* Keywords */}
              {Array.isArray(recipePreviewModal.keywords) && recipePreviewModal.keywords.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {recipePreviewModal.keywords.map((kw, i) => (
                    <span key={i} className="text-[10px] px-2 py-0.5 rounded-md bg-gray-100 text-[#64748B] font-medium">
                      #{kw}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#E2E8F0] bg-gray-50 flex justify-end">
              <button
                type="button"
                onClick={() => setRecipePreviewModal(null)}
                className="px-5 py-2 bg-white hover:bg-gray-100 border border-[#E2E8F0] text-[#0B1929] rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Preview Ejercicio (GIF / Video) */}
      {previewEj && (
        <div
          onClick={() => setPreviewEj(null)}
          className="fixed inset-0 bg-[#0B1929]/40 backdrop-blur-sm z-[200] flex items-center justify-center p-5"
        >
          <div
            className="animate-in bg-white rounded-2xl p-6 max-w-[440px] w-full text-center border border-[#E2E8F0] shadow-2xl relative"
            onClick={e => e.stopPropagation()}
          >
            <button onClick={() => setPreviewEj(null)} className="absolute top-4 right-4 text-[#6B7A8D] hover:text-[#0B1929] transition-colors"><X size={20} /></button>
            {/\.(mp4|webm|mov)($|\?)/i.test(previewEj.gif_url) ? (
              <video
                src={previewEj.gif_url}
                autoPlay
                loop
                muted
                playsInline
                controls
                className="w-full rounded-xl mb-4 shadow-sm"
              />
            ) : (
              <img
                src={previewEj.gif_url}
                alt={previewEj.nombre}
                className="w-full rounded-xl mb-4 shadow-sm"
              />
            )}
            <div className="font-bold text-[18px] text-[#0B1929] mb-2 font-['Space_Grotesk',sans-serif]">
              {previewEj.nombre}
            </div>
            <div className="flex gap-1.5 justify-center mb-4">
              <span className="px-2.5 py-1 rounded-md text-xs font-medium" style={{ backgroundColor: `${groupColors[normalizeMuscleGroup(previewEj.grupo_muscular)] || "#38bdf8"}20`, color: groupColors[normalizeMuscleGroup(previewEj.grupo_muscular)] || "#38bdf8" }}>
                {GRUPO_LABELS[normalizeMuscleGroup(previewEj.grupo_muscular)] || previewEj.grupo_muscular}
              </span>
            </div>
            <button
              onClick={() => setPreviewEj(null)}
              className="px-5 py-2 bg-gray-100 hover:bg-gray-200 text-[#0B1929] rounded-xl text-[13px] font-semibold font-['Inter',sans-serif] transition-colors border border-gray-200 cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL DE FUSIÓN DE EJERCICIOS DUPLICADOS */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {showMergeModal && (
        <div
          onClick={() => { if (!mergingEj) setShowMergeModal(false); }}
          className="fixed inset-0 bg-[#0B1929]/45 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-[#E2E8F0] overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="px-5 py-4 flux-hairline-b flex items-center justify-between modal-safe-header">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[var(--brand-secondary)] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                  <GitMerge size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                    Fusionar ejercicios duplicados
                  </h3>
                  <p className="text-xs text-[#6B7A8D]">
                    Elige qué ejercicio sobrevivirá como único en la biblioteca
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={mergingEj}
                onClick={() => setShowMergeModal(false)}
                className="w-8 h-8 rounded-lg bg-[#F3F6FA] text-[#6B7A8D] hover:text-[#0B1929] flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1 min-h-0">
              <div className="p-3 rounded-xl bg-[#F7F9FC] border border-[#E2E8F0] text-xs text-[#6B7A8D] leading-relaxed">
                Todas las rutinas activas, alternativas y plantillas que usaban los duplicados se moverán automáticamente al ejercicio sobreviviente sin perder historiales ni cargas.
              </div>

              <div className="space-y-2">
                {mergeSelectedItems.map((item) => {
                  const isSurvivor = item.id === mergeSurvivorId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={mergingEj}
                      onClick={() => setMergeSurvivorId(item.id)}
                      className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        isSurvivor
                          ? "border-[var(--brand-primary)] bg-[var(--brand-secondary)]/50 shadow-2xs"
                          : "border-[#E2E8F0] bg-white hover:bg-[#F7F9FC]"
                      }`}
                    >
                      <div className="w-11 h-11 rounded-lg bg-slate-100 border border-[#E2E8F0] overflow-hidden shrink-0 flex items-center justify-center">
                        {item.gif_url ? (
                          <CachedImage src={item.gif_url} alt={item.nombre} className="w-full h-full object-cover" />
                        ) : (
                          <Dumbbell size={18} className="text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-[#0B1929] truncate">{item.nombre}</span>
                          {item.activo === false && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">
                              Archivado
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6B7A8D] mt-0.5">
                          {GRUPO_LABELS[normalizeMuscleGroup(item.grupo_muscular)] || item.grupo_muscular}
                          {" · "}
                          {item.gif_url ? "Con video/GIF" : "Sin multimedia"}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                          isSurvivor
                            ? "bg-[var(--brand-primary)] text-white"
                            : "bg-slate-100 text-[#6B7A8D]"
                        }`}
                      >
                        {isSurvivor ? "Sobrevive" : "Se fusionará"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-4 flux-hairline-t bg-[#F7F9FC] flex justify-end gap-2.5 modal-safe-footer">
              <button
                type="button"
                disabled={mergingEj}
                onClick={() => setShowMergeModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#6B7A8D] border border-[#E2E8F0] bg-white hover:bg-gray-50 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={mergingEj || !mergeSurvivorId || mergeSelectedIds.length < 2}
                onClick={executeMergeEj}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                {mergingEj && <Loader2 size={14} className="animate-spin" />}
                <span>{mergingEj ? "Fusionando..." : "Fusionar en el seleccionado"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────────────────────── */}
      {/* MODALES DE CONFIRMACIÓN DE ELIMINACIÓN */}
      {/* ───────────────────────────────────────────────────────────────────────────── */}
      <ConfirmModal
        isOpen={Boolean(deleteEjModal)}
        onClose={() => { if (!deletingItem) setDeleteEjModal(null); }}
        onConfirm={executeDeleteEj}
        loading={deletingItem}
        title={`¿Eliminar "${deleteEjModal?.nombre}"?`}
        description="Esta acción eliminará el ejercicio de la biblioteca global permanentemente."
        confirmText="Eliminar"
        cancelText="Cancelar"
      />

      <ConfirmModal
        isOpen={Boolean(deletePlatilloModal)}
        onClose={() => { if (!deletingItem) setDeletePlatilloModal(null); }}
        onConfirm={executeDeletePlatillo}
        loading={deletingItem}
        title={`¿Eliminar "${deletePlatilloModal?.nombre}"?`}
        description="Esta acción eliminará el platillo y su receta del catálogo global permanentemente."
        confirmText="Eliminar"
        cancelText="Cancelar"
      />

      <ConfirmModal
        isOpen={Boolean(deleteIngModal)}
        onClose={() => { if (!deletingItem) setDeleteIngModal(null); }}
        onConfirm={executeDeleteIng}
        loading={deletingItem}
        title={`¿Eliminar "${deleteIngModal?.nombre}"?`}
        description="Esta acción eliminará el ingrediente del catálogo culinario global permanentemente."
        confirmText="Eliminar"
        cancelText="Cancelar"
      />
    </div>
  );
}

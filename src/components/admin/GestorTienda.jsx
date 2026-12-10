import { useState, useEffect, useRef, useMemo } from "react";
import { dbPeek, dbGet, dbPost, dbPatch, dbDel, invalidateCache, storageUpload, storageDelete, extractStorageBucketAndPath } from "../../lib/supabase";
import {
  Plus, Search, Trash2, Edit2, Image as ImageIcon, Filter, Tag, X,
  ShoppingBag, Settings, MessageCircle, Globe, Video, ExternalLink,
  Smartphone, CheckCircle2, Save, Upload, Link2, Share2, Mail,
  ChevronLeft, ChevronRight, ChevronDown, ArrowLeft, AlertTriangle, Eye, EyeOff,
  Download, Copy
} from "lucide-react";
import { useBackButton } from "../../lib/backButtonHandler";
import { ConfirmModal } from "../ui/ConfirmModal";
import { CustomSelect } from "../ui/CustomSelect";
import { ActionMenu } from "../ui/ActionMenu";
import { ListSkeleton } from "../ui/Skeleton";
import { CachedImage } from "../../lib/mediaCache";
import PhotoUploadBox from "../ui/PhotoUploadBox";
import { compressImageIfNeeded } from "../../utils/helpers";
import {
  peekLandingConfig,
  fetchLandingConfig,
  saveLandingConfig,
  normalizeExternalUrl,
  normalizeWhatsAppDigits,
  formatPhoneDisplay,
  formatWhatsAppUrl,
} from "../../lib/landingConfig";

const safeFileExt = (file, fallback = "jpg") => {
  const name = String(file?.name || "");
  if (name.includes(".")) {
    const ext = name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "");
    if (ext && ext.length <= 5) return ext;
  }
  if (file?.type?.includes("png")) return "png";
  if (file?.type?.includes("webp")) return "webp";
  if (file?.type?.includes("mp4")) return "mp4";
  if (file?.type?.includes("webm")) return "webm";
  return fallback;
};

export default function GestorTienda({ setMsg, onBack, isActive = true }) {
  // ── PESTAÑA PRINCIPAL (Catálogo vs Ajustes) ──
  const [activeTab, setActiveTab] = useState("catalogo"); // "catalogo" | "ajustes"
  const [openMobileSection, setOpenMobileSection] = useState("whatsapp");
  const toggleMobileSection = (id) => setOpenMobileSection((prev) => (prev === id ? null : id));

  // ── CATÁLOGO DE PRODUCTOS ──
  const _peekProds = dbPeek("productos?order=created_at.desc");
  const [productos, setProductos] = useState(() => Array.isArray(_peekProds) ? _peekProds : []);
  const [loading, setLoading] = useState(() => _peekProds === null);
  const hasLoadedRef = useRef(_peekProds !== null);
  const [showModal, setShowModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  useBackButton(isActive && showModal && !confirmDelete, () => handleCloseProductModal(), 20);

  const [editProd, setEditProd] = useState(null);
  const [form, setForm] = useState({
    nombre: "",
    subtitulo: "",
    precio: "",
    categoria: "suplemento",
    variantes: "",
    badge: "",
    imagen_url: "",
    enlace_externo: "",
    activo: true
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [togglingProdIds, setTogglingProdIds] = useState(() => new Set());
  const sessionUploadedImgsRef = useRef([]);

  const [filtroCat, setFiltroCat] = useState("Todas");
  const [busqueda, setBusqueda] = useState("");

  // ── AJUSTES DE TIENDA Y LANDING ──
  const [config, setConfig] = useState(() => peekLandingConfig());
  const persistedConfigRef = useRef(config);
  const selfUpdatingRef = useRef(false);
  const [savedConfigSnapshot, setSavedConfigSnapshot] = useState(() => JSON.stringify(peekLandingConfig()));
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingScreen, setUploadingScreen] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoUrlDraft, setVideoUrlDraft] = useState("");
  const [newScreenTitle, setNewScreenTitle] = useState("");
  const [newAdvisorName, setNewAdvisorName] = useState("");
  const [newAdvisorPhone, setNewAdvisorPhone] = useState("");
  const [uploadingQr, setUploadingQr] = useState(false);

  const hasUnsavedConfig = useMemo(() => {
    try {
      return JSON.stringify(config) !== savedConfigSnapshot;
    } catch {
      return false;
    }
  }, [config, savedConfigSnapshot]);

  const activeAdvisorsCount = useMemo(() => {
    const list = Array.isArray(config.whatsapp_ventas_numeros) ? config.whatsapp_ventas_numeros : [];
    return list.filter((a) => a && a.activo !== false && normalizeWhatsAppDigits(a.numero || "").length >= 10).length;
  }, [config.whatsapp_ventas_numeros]);

  const loadProductos = async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const rows = await dbGet('productos?order=created_at.desc');
      if (Array.isArray(rows)) setProductos(rows);
    } catch (e) {
      console.error(e);
      setMsg("Error al cargar productos. ¿Ejecutaste el script de tienda en Supabase?");
    }
    hasLoadedRef.current = true;
    setLoading(false);
  };

  useEffect(() => {
    loadProductos();
    fetchLandingConfig({ force: true }).then(cfg => {
      if (cfg) {
        persistedConfigRef.current = cfg;
        setConfig(cfg);
        try { setSavedConfigSnapshot(JSON.stringify(cfg)); } catch {}
      }
    });

    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["productos", "*"].includes(table)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadProductos(), 250);
    };

    const onConfigUpdated = (ev) => {
      if (selfUpdatingRef.current) return;
      if (ev?.detail) {
        persistedConfigRef.current = ev.detail;
        setConfig(ev.detail);
        try { setSavedConfigSnapshot(JSON.stringify(ev.detail)); } catch {}
      }
    };

    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    window.addEventListener("flux:landing-config-updated", onConfigUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
      window.removeEventListener("flux:landing-config-updated", onConfigUpdated);
    };
  }, []);

  const deleteStorageUrlQuietly = (url) => {
    const loc = extractStorageBucketAndPath(url);
    if (loc) {
      storageDelete(loc.bucket, loc.path).catch(() => {});
    }
  };

  const cleanupSessionUploadedImgs = (keepUrl = "") => {
    const origUrl = editProd?.imagen_url || "";
    const list = sessionUploadedImgsRef.current;
    if (!Array.isArray(list) || list.length === 0) return;
    list.forEach((url) => {
      if (url && url !== keepUrl && url !== origUrl) {
        deleteStorageUrlQuietly(url);
      }
    });
    sessionUploadedImgsRef.current = keepUrl && list.includes(keepUrl) ? [keepUrl] : [];
  };

  const handleCloseProductModal = () => {
    cleanupSessionUploadedImgs("");
    setShowModal(false);
    setEditProd(null);
  };

  const uploadImg = async (file) => {
    if (!file) return;
    if (!file.type?.startsWith("image/") && !/\.(jpe?g|png|webp|gif|heic|avif)$/i.test(file.name || "")) {
      setMsg("Selecciona un archivo de imagen válido (JPG, PNG, WEBP).");
      return;
    }
    setUploading(true);
    try {
      const compressed = await compressImageIfNeeded(file);
      const ext = safeFileExt(compressed, "jpg");
      const fname = `producto_${Date.now()}.${ext}`;
      const url = await storageUpload("ejercicios", fname, compressed);
      sessionUploadedImgsRef.current.push(url);
      cleanupSessionUploadedImgs(url);
      setForm(prev => ({ ...prev, imagen_url: url }));
      setMsg("Imagen subida correctamente");
    } catch (e) {
      setMsg("Error subiendo imagen: " + e.message);
    }
    setUploading(false);
  };

  const saveProducto = async () => {
    const cleanName = String(form.nombre || "").trim();
    const rawPrice = String(form.precio ?? "").trim();
    const parsedPrice = parseFloat(rawPrice);
    if (!cleanName || rawPrice === "" || Number.isNaN(parsedPrice) || parsedPrice < 0) {
      setMsg("El nombre y un precio válido (mayor o igual a 0) son obligatorios");
      return;
    }

    const normalizedLink = normalizeExternalUrl(form.enlace_externo);
    if (String(form.enlace_externo || "").trim() && !normalizedLink) {
      setMsg("El enlace externo ingresado no es una URL válida.");
      return;
    }

    setSaving(true);
    try {
      const varsArr = form.variantes ? form.variantes.split(",").map(s => s.trim()).filter(Boolean) : [];

      const payload = {
        nombre: cleanName,
        subtitulo: String(form.subtitulo || "").trim(),
        precio: parsedPrice,
        categoria: form.categoria,
        badge: String(form.badge || "").trim(),
        imagen_url: form.imagen_url,
        variantes: varsArr,
        activo: form.activo !== false
      };

      const prevImgUrl = editProd?.imagen_url || "";
      let prodId = editProd?.id;
      if (editProd) {
        await dbPatch(`productos?id=eq.${editProd.id}`, payload);
        if (prevImgUrl && prevImgUrl !== form.imagen_url) {
          deleteStorageUrlQuietly(prevImgUrl);
        }
        setProductos(prev => prev.map(item => (item.id === editProd.id ? { ...item, ...payload } : item)));
        setMsg("Producto actualizado");
      } else {
        const created = await dbPost('productos', payload);
        let createdRecord = null;
        if (Array.isArray(created) && created[0]) {
          prodId = created[0].id;
          createdRecord = created[0];
        } else if (created?.id) {
          prodId = created.id;
          createdRecord = created;
        }
        if (createdRecord) {
          setProductos(prev => [createdRecord, ...prev]);
        }
        setMsg("Producto creado");
      }

      // Limpiar cualquier imagen temporal subida durante la sesión que no quedó elegida
      cleanupSessionUploadedImgs(form.imagen_url || "");
      sessionUploadedImgsRef.current = [];

      // Solo actualizar external_links si realmente cambió el enlace para ese producto (parche parcial para no publicar borradores)
      if (prodId) {
        const basePersisted = persistedConfigRef.current || config;
        const prevLink = basePersisted.external_links?.[prodId] || "";
        if (normalizedLink !== prevLink) {
          const currentLinks = { ...(basePersisted.external_links || {}) };
          if (normalizedLink) {
            currentLinks[prodId] = normalizedLink;
          } else {
            delete currentLinks[prodId];
          }
          await persistConfigPatch({ external_links: currentLinks }, null);
        }
      } else if (normalizedLink) {
        setMsg("Producto encolado offline. Abre para editar cuando tengas conexión y vincula el enlace externo.");
      }

      invalidateCache("productos");
      setShowModal(false);
      setEditProd(null);
    } catch (e) {
      setMsg("Error al guardar: " + e.message);
    }
    setSaving(false);
  };

  const handleToggleProductoActivo = async (p) => {
    if (!p?.id || togglingProdIds.has(p.id)) return;
    const prevActivo = p.activo !== false;
    const nextActivo = !prevActivo;

    setTogglingProdIds(prev => {
      const next = new Set(prev);
      next.add(p.id);
      return next;
    });
    setProductos(prev => prev.map(item => (item.id === p.id ? { ...item, activo: nextActivo } : item)));

    try {
      await dbPatch(`productos?id=eq.${p.id}`, { activo: nextActivo });
      invalidateCache("productos");
      setMsg(nextActivo ? `"${p.nombre}" activado en la tienda` : `"${p.nombre}" pausado en la tienda`);
    } catch (e) {
      setProductos(prev => prev.map(item => (item.id === p.id ? { ...item, activo: prevActivo } : item)));
      setMsg("Error actualizando estado: " + e.message);
    } finally {
      setTogglingProdIds(prev => {
        const next = new Set(prev);
        next.delete(p.id);
        return next;
      });
    }
  };

  const deleteProd = (p) => {
    setConfirmDelete({
      title: `¿Eliminar "${p.nombre}"?`,
      description: "Este producto se eliminará del catálogo de la tienda.",
      confirmText: "Eliminar producto",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        setConfirmLoading(true);
        try {
          await dbDel(`productos?id=eq.${p.id}`);
          setProductos(prev => prev.filter(item => item.id !== p.id));
          if (p.imagen_url) {
            deleteStorageUrlQuietly(p.imagen_url);
          }
          const baseLinks = persistedConfigRef.current?.external_links || config.external_links;
          if (baseLinks && baseLinks[p.id]) {
            const nextLinks = { ...baseLinks };
            delete nextLinks[p.id];
            await persistConfigPatch({ external_links: nextLinks }, null);
          }
          invalidateCache("productos");
          setMsg("Producto eliminado");
          setConfirmDelete(null);
        } catch (e) {
          setConfirmDelete(null);
          setMsg("Error al eliminar: " + e.message);
        } finally {
          setConfirmLoading(false);
        }
      }
    });
  };

  // ── GESTIÓN DE AJUSTES GLOBALES ──
  const persistConfigPatch = async (patch, successMessage, { prevValues = null } = {}) => {
    const patchKeys = Object.keys(patch || {});
    if (patchKeys.length === 0) return true;

    setSavingConfig(true);
    selfUpdatingRef.current = true;
    try {
      const saved = await saveLandingConfig(patch, { partial: true });
      persistedConfigRef.current = saved;
      setConfig(prev => {
        const next = { ...prev };
        patchKeys.forEach((k) => {
          if (saved[k] !== undefined) next[k] = saved[k];
        });
        return next;
      });
      try { setSavedConfigSnapshot(JSON.stringify(saved)); } catch {}
      if (successMessage) setMsg(successMessage);
      return true;
    } catch (e) {
      if (prevValues) {
        setConfig(prev => ({ ...prev, ...prevValues }));
      }
      setMsg("Error guardando ajustes: " + (e?.message || "Verifica permisos o conexión."));
      return false;
    } finally {
      selfUpdatingRef.current = false;
      setSavingConfig(false);
    }
  };

  const handleSaveConfig = async () => {
    const emailTrimmed = String(config.email_contacto || "").trim();
    if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setMsg("Ingresa un correo electrónico válido en Correo Oficial de Contacto.");
      return;
    }

    const normalizedConfig = {
      ...config,
      playstore_url: normalizeExternalUrl(config.playstore_url) || "https://play.google.com/store/apps/details?id=com.fluxsport.app",
      appstore_url: normalizeExternalUrl(config.appstore_url),
      qr_destino_url: normalizeExternalUrl(config.qr_destino_url) || "https://www.flux-sport.com/app",
      instagram_url: normalizeExternalUrl(config.instagram_url),
      tiktok_url: normalizeExternalUrl(config.tiktok_url),
      youtube_url: normalizeExternalUrl(config.youtube_url),
      facebook_url: normalizeExternalUrl(config.facebook_url),
      app_video_url: normalizeExternalUrl(config.app_video_url),
      whatsapp_soporte: normalizeWhatsAppDigits(config.whatsapp_soporte),
      email_contacto: emailTrimmed,
    };

    setSavingConfig(true);
    selfUpdatingRef.current = true;
    try {
      const saved = await saveLandingConfig(normalizedConfig);
      persistedConfigRef.current = saved;
      setConfig(saved);
      try { setSavedConfigSnapshot(JSON.stringify(saved)); } catch {}
      setMsg("✓ Ajustes de Tienda y Redes guardados y publicados");
    } catch (e) {
      setMsg("Error guardando ajustes: " + (e?.message || "Verifica permisos o conexión."));
    } finally {
      selfUpdatingRef.current = false;
      setSavingConfig(false);
    }
  };

  const toggleBooleanConfig = async (key, activeMsg, inactiveMsg) => {
    const prevVal = Boolean(config[key]);
    const nextVal = !prevVal;
    setConfig(prev => ({ ...prev, [key]: nextVal }));
    await persistConfigPatch(
      { [key]: nextVal },
      nextVal ? activeMsg : inactiveMsg,
      { prevValues: { [key]: prevVal } }
    );
  };

  const handleToggleTiendaPublica = () =>
    toggleBooleanConfig("tienda_activa", "✓ Tienda pública activada", "Tienda pública pausada (Próximamente)");

  const handleTogglePlayStore = () =>
    toggleBooleanConfig("playstore_activo", "✓ Enlace de Play Store publicado", "Play Store marcado como Próximamente / Testers");

  const handleToggleAppStore = () =>
    toggleBooleanConfig("appstore_activo", "✓ Enlace de App Store publicado", "App Store marcado como Próximamente / Oculto");

  const handleUploadScreenshot = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type?.startsWith("image/") && !/\.(jpe?g|png|webp|gif|heic|avif)$/i.test(file.name || "")) {
      setMsg("Selecciona un archivo de imagen válido para la captura.");
      return;
    }
    setUploadingScreen(true);
    try {
      const compressed = await compressImageIfNeeded(file);
      const ext = safeFileExt(compressed, "jpg");
      const fname = `app_screenshot_${Date.now()}.${ext}`;
      const url = await storageUpload("ejercicios", fname, compressed);

      const newItem = {
        id: `screen_${Date.now()}`,
        url,
        title: newScreenTitle.trim() || `Captura ${((config.app_screenshots || []).length + 1)}`
      };

      const updatedScreens = [...(config.app_screenshots || []), newItem];
      const ok = await persistConfigPatch({ app_screenshots: updatedScreens }, "✓ Captura añadida a la previsualización de la app");
      if (ok) setNewScreenTitle("");
    } catch (err) {
      setMsg("Error al subir captura: " + err.message);
    }
    setUploadingScreen(false);
  };

  const handleRemoveScreenshot = (screen) => {
    setConfirmDelete({
      title: "¿Eliminar captura de pantalla?",
      description: `Se quitará "${screen.title || "Captura"}" del showcase de la Landing.`,
      confirmText: "Eliminar captura",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        setConfirmLoading(true);
        const prevScreens = config.app_screenshots || [];
        const updatedScreens = prevScreens.filter(s => s.id !== screen.id);
        setConfig(prev => ({ ...prev, app_screenshots: updatedScreens }));
        const ok = await persistConfigPatch(
          { app_screenshots: updatedScreens },
          "Captura eliminada",
          { prevValues: { app_screenshots: prevScreens } }
        );
        if (ok && screen?.url) {
          deleteStorageUrlQuietly(screen.url);
        }
        setConfirmLoading(false);
        setConfirmDelete(null);
      }
    });
  };

  const handleUploadVideo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 80 * 1024 * 1024) {
      setMsg("El video supera los 80MB. Te sugerimos optimizar o comprimir el video para una carga web ultra rápida.");
      return;
    }
    setUploadingVideo(true);
    const oldVideoUrl = config.app_video_url || "";
    try {
      const ext = safeFileExt(file, "mp4");
      const fname = `landing_showcase_video_${Date.now()}.${ext}`;
      const url = await storageUpload("ejercicios", fname, file, { timeout: 120000 });
      const ok = await persistConfigPatch({ app_video_url: url }, "✓ Video de la aplicación subido y vinculado correctamente");
      if (ok && oldVideoUrl && oldVideoUrl !== url) {
        deleteStorageUrlQuietly(oldVideoUrl);
      }
    } catch (err) {
      setMsg("Error al subir video: " + err.message);
    }
    setUploadingVideo(false);
  };

  const handleLinkVideoUrl = async () => {
    const raw = String(videoUrlDraft || "").trim();
    if (!raw) {
      setMsg("Pega una URL de video válida (por ejemplo https://.../video.mp4).");
      return;
    }
    const cleanUrl = normalizeExternalUrl(raw);
    if (!cleanUrl) {
      setMsg("Ingresa una URL de video válida (por ejemplo https://.../video.mp4).");
      return;
    }
    const ok = await persistConfigPatch(
      { app_video_url: cleanUrl },
      "✓ URL del video vinculada correctamente"
    );
    if (ok) {
      setVideoUrlDraft("");
    }
  };

  const handleRemoveVideo = () => {
    setConfirmDelete({
      title: "¿Eliminar video del showcase?",
      description: "El smartphone del landing volverá a mostrar las capturas o la interfaz simulada.",
      confirmText: "Eliminar video",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        setConfirmLoading(true);
        const prevVideo = config.app_video_url;
        const ok = await persistConfigPatch({ app_video_url: "" }, "Video del showcase eliminado");
        if (ok && prevVideo) {
          deleteStorageUrlQuietly(prevVideo);
        }
        setConfirmLoading(false);
        setConfirmDelete(null);
      }
    });
  };

  // ── GESTIÓN DE MÚLTIPLES NÚMEROS DE WHATSAPP ──
  const handleAddAdvisor = async () => {
    const cleanPhone = normalizeWhatsAppDigits(newAdvisorPhone);
    if (!cleanPhone || cleanPhone.length < 10) {
      setMsg("Ingresa un número de WhatsApp válido (mínimo 10 dígitos)");
      return;
    }
    const currentList = Array.isArray(config.whatsapp_ventas_numeros) ? config.whatsapp_ventas_numeros : [];
    if (currentList.some((a) => normalizeWhatsAppDigits(a.numero) === cleanPhone)) {
      setMsg("Ese número ya está registrado en la lista de asesores.");
      return;
    }
    const label = newAdvisorName.trim() || `Línea ${currentList.length + 1}`;
    const newAdv = {
      id: `adv_${Date.now()}`,
      nombre: label,
      numero: cleanPhone,
      activo: true
    };
    const prevVentas = config.whatsapp_ventas;
    const updatedList = [...currentList, newAdv];
    const firstActive = updatedList.find((a) => a.activo !== false);
    const nextVentas = firstActive ? firstActive.numero : cleanPhone;
    setConfig(prev => ({ ...prev, whatsapp_ventas_numeros: updatedList, whatsapp_ventas: nextVentas }));
    const ok = await persistConfigPatch(
      { whatsapp_ventas_numeros: updatedList, whatsapp_ventas: nextVentas },
      `✓ Asesor guardado y activado: ${label}`,
      { prevValues: { whatsapp_ventas_numeros: currentList, whatsapp_ventas: prevVentas } }
    );
    if (ok) {
      setNewAdvisorName("");
      setNewAdvisorPhone("");
    }
  };

  const handleToggleAdvisor = async (id) => {
    const currentList = Array.isArray(config.whatsapp_ventas_numeros) ? config.whatsapp_ventas_numeros : [];
    const prevVentas = config.whatsapp_ventas;
    const updatedList = currentList.map(a => a.id === id ? { ...a, activo: !a.activo } : a);
    const activeFirst = updatedList.find(a => a.activo);
    const nextVentas = activeFirst ? activeFirst.numero : "";
    setConfig(prev => ({ ...prev, whatsapp_ventas_numeros: updatedList, whatsapp_ventas: nextVentas }));
    await persistConfigPatch(
      { whatsapp_ventas_numeros: updatedList, whatsapp_ventas: nextVentas },
      activeFirst ? "✓ Estado de asesor actualizado" : "Asesores pausados: los pedidos usarán WhatsApp de Soporte",
      { prevValues: { whatsapp_ventas_numeros: currentList, whatsapp_ventas: prevVentas } }
    );
  };

  const handleRemoveAdvisor = async (id) => {
    const currentList = Array.isArray(config.whatsapp_ventas_numeros) ? config.whatsapp_ventas_numeros : [];
    if (currentList.length <= 1) {
      setMsg("Debe haber al menos un número de ventas configurado.");
      return;
    }
    const prevVentas = config.whatsapp_ventas;
    const updatedList = currentList.filter(a => a.id !== id);
    const activeFirst = updatedList.find(a => a.activo);
    const nextVentas = activeFirst ? activeFirst.numero : "";
    setConfig(prev => ({ ...prev, whatsapp_ventas_numeros: updatedList, whatsapp_ventas: nextVentas }));
    await persistConfigPatch(
      { whatsapp_ventas_numeros: updatedList, whatsapp_ventas: nextVentas },
      "Número de asesor eliminado",
      { prevValues: { whatsapp_ventas_numeros: currentList, whatsapp_ventas: prevVentas } }
    );
  };

  // ── SUBIDA DE QR PERSONALIZADO ──
  const handleUploadCustomQr = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type?.startsWith("image/") && !/\.(jpe?g|png|webp|svg)$/i.test(file.name || "")) {
      setMsg("Selecciona un archivo de imagen válido para el código QR.");
      return;
    }
    setUploadingQr(true);
    const oldQrUrl = config.qr_imagen_url || "";
    try {
      const compressed = await compressImageIfNeeded(file, 1024, 0.9);
      const ext = safeFileExt(compressed, "png");
      const fname = `custom_qr_${Date.now()}.${ext}`;
      const url = await storageUpload("logos", fname, compressed);
      const ok = await persistConfigPatch({ qr_imagen_url: url }, "✓ Imagen personalizada del Código QR subida");
      if (ok && oldQrUrl && oldQrUrl !== url) {
        deleteStorageUrlQuietly(oldQrUrl);
      }
    } catch (err) {
      setMsg("Error al subir QR: " + err.message);
    }
    setUploadingQr(false);
  };

  const handleRemoveCustomQr = async () => {
    const prevQr = config.qr_imagen_url;
    const ok = await persistConfigPatch(
      { qr_imagen_url: "" },
      "Imagen personalizada eliminada. Se usará el QR dinámico."
    );
    if (ok && prevQr) {
      deleteStorageUrlQuietly(prevQr);
    }
  };

  const prodPills = useMemo(() => {
    const equipoCount = productos.filter(p => p.categoria === "equipo").length;
    const base = [
      { key: "Todas", label: `Todas (${productos.length})` },
      { key: "suplemento", label: `Suplementos (${productos.filter(p => p.categoria === "suplemento").length})` },
      { key: "ropa", label: `Ropa (${productos.filter(p => p.categoria === "ropa").length})` }
    ];
    if (equipoCount > 0) {
      base.push({ key: "equipo", label: `Equipo (${equipoCount})` });
    }
    return base;
  }, [productos]);

  const filtered = productos.filter(p => {
    if (filtroCat !== "Todas" && p.categoria !== filtroCat) return false;
    const q = busqueda.trim().toLowerCase();
    if (q) {
      const hayMatch =
        String(p.nombre || "").toLowerCase().includes(q) ||
        String(p.subtitulo || "").toLowerCase().includes(q) ||
        String(p.categoria || "").toLowerCase().includes(q) ||
        String(p.badge || "").toLowerCase().includes(q);
      if (!hayMatch) return false;
    }
    return true;
  });

  const ITEMS_PER_PAGE = 24;
  const topRef = useRef(null);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [filtroCat, busqueda]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageStartIdx = (safePage - 1) * ITEMS_PER_PAGE;
  const pageEndIdx = Math.min(filtered.length, pageStartIdx + ITEMS_PER_PAGE);

  const paginatedProducts = useMemo(
    () => filtered.slice(pageStartIdx, pageStartIdx + ITEMS_PER_PAGE),
    [filtered, pageStartIdx]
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

  return (
    <div ref={topRef} className="w-full max-w-full min-w-0 flex-1 min-h-full flex flex-col overflow-x-hidden bg-white md:bg-[#F7F9FC]">
      {/* ── Cabecera Blanca Unificada (estándar Directorio, Agenda, Plantillas, Mi Equipo, Aprobaciones, Biblioteca) ── */}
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
            Gestor de Tienda
          </h1>
          <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
            Administra el catálogo de productos, suplementos y ajustes de la tienda
          </p>
        </div>

        {/* Switch Principal fijo justo debajo del título (sin saltar al cambiar de pestaña) */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex gap-1 bg-[#F0F4FA] p-1 rounded-xl h-[42px] items-stretch w-full sm:w-max">
            <button
              type="button"
              onClick={() => setActiveTab("catalogo")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap focus:outline-none ${
                activeTab === "catalogo"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <ShoppingBag size={15} className="shrink-0" />
              <span>Catálogo</span>
              <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold font-mono flux-num ${
                activeTab === "catalogo" ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "bg-white/60 text-[#6B7A8D]"
              }`}>
                {productos.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("ajustes")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap focus:outline-none ${
                activeTab === "ajustes"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <Settings size={15} className="shrink-0" />
              <span>Ajustes & Redes</span>
              {hasUnsavedConfig && (
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" title="Cambios sin publicar" />
              )}
            </button>
          </div>
        </div>

        {/* Fila 1 (Catálogo): Búsqueda (42px) + Botón de Acción (42x42px en móvil) */}
        {activeTab === "catalogo" && (
          <div className="flex items-center gap-2 sm:gap-3 w-full">
            <div className="relative flex-1 min-w-0">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
              <input
                type="text"
                placeholder="Buscar por nombre, subtítulo o etiqueta..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="w-full h-[42px] pl-10 pr-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm text-[#0B1929] outline-none focus:border-[var(--brand-primary)] focus:bg-white focus:ring-2 focus:ring-[var(--brand-primary)]/15 placeholder:text-[#9BA5B0] transition-all font-['Inter',sans-serif]"
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => setBusqueda("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BA5B0] hover:text-[#0B1929] p-0.5 rounded transition-colors cursor-pointer"
                  title="Limpiar búsqueda"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                sessionUploadedImgsRef.current = [];
                setEditProd(null);
                setForm({
                  nombre: "", subtitulo: "", precio: "", categoria: "suplemento",
                  variantes: "", badge: "", imagen_url: "", enlace_externo: "", activo: true
                });
                setShowModal(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white w-[42px] sm:w-auto h-[42px] sm:px-4 rounded-xl text-sm font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0 cursor-pointer"
              title="Nuevo Producto"
              aria-label="Nuevo Producto"
            >
              <Plus size={18} strokeWidth={2.5} className="shrink-0" />
              <span className="hidden sm:inline whitespace-nowrap">Nuevo Producto</span>
            </button>
          </div>
        )}

        {/* Fila 3 (Catálogo): Filtros de categoría dentro de la cabecera blanca */}
        {activeTab === "catalogo" && (
          <div className="-mx-4 md:mx-0">
            <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
              {prodPills.map(p => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setFiltroCat(p.key)}
                  className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                    filtroCat === p.key
                      ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                      : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#E8F1FB]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════ */}
      {/* ── SUB-PESTAÑA 1: CATÁLOGO DE PRODUCTOS ── */}
      {/* ═══════════════════════════════════════════════════════════ */}
      {activeTab === "catalogo" && (
        <div className="flex-1 flex flex-col min-h-0 px-4 md:px-8 pt-3 md:pt-8 pb-28 md:pb-8">
          <div className="flex-1">
            {loading ? (
              <ListSkeleton rows={4} />
            ) : filtered.length === 0 ? (
              <div className="text-center py-12 md:py-16 md:bg-white md:rounded-2xl md:border md:border-[#E2E8F0] md:shadow-sm p-6 md:p-8">
                <ShoppingBag className="w-12 h-12 text-[#CBD5E1] mx-auto mb-3" />
                <h3 className="text-[#0B1929] font-bold text-base">
                  {productos.length === 0 ? "Aún no hay productos en tu tienda" : "Sin resultados"}
                </h3>
                <p className="text-[#6B7A8D] text-xs sm:text-sm mt-1 max-w-sm mx-auto">
                  {productos.length === 0
                    ? "Agrega tu primer suplemento o prenda deportiva para mostrarlo en el catálogo."
                    : "No se encontraron productos que coincidan con tu búsqueda o categoría."}
                </p>
                {productos.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      sessionUploadedImgsRef.current = [];
                      setEditProd(null);
                      setForm({
                        nombre: "", subtitulo: "", precio: "", categoria: "suplemento",
                        variantes: "", badge: "", imagen_url: "", enlace_externo: "", activo: true
                      });
                      setShowModal(true);
                    }}
                    className="mt-4 inline-flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white h-[40px] px-4 rounded-xl text-xs font-bold shadow-xs hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <Plus size={15} /> Nuevo Producto
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3 md:gap-4">
                {paginatedProducts.map(p => {
                  const extLink = config.external_links?.[p.id];
                  return (
                    <div
                      key={p.id}
                      className="group flux-card rounded-2xl overflow-hidden relative transition-all hover:border-[var(--brand-primary)]/35 flex flex-col justify-between"
                    >
                      {/* Media Area */}
                      <div className="h-[145px] bg-[#F8FAFC] relative overflow-hidden flex items-center justify-center border-b border-[#F0F4FA]">
                        {p.imagen_url ? (
                          <CachedImage
                            src={p.imagen_url}
                            alt={p.nombre}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            fallback={
                              <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1 bg-[#F8FAFC]">
                                <ShoppingBag size={36} />
                              </div>
                            }
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1 bg-[#F8FAFC]">
                            <ShoppingBag size={36} />
                            <span className="text-[11px] font-semibold">Sin imagen</span>
                          </div>
                        )}

                        {/* Badges superiores sobre el media */}
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1 flex-wrap">
                          {p.badge ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border shadow-2xs bg-[#0B1929] text-white border-transparent">
                              {p.badge}
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border shadow-2xs bg-white/95 text-[#0B1929] border-slate-200 backdrop-blur-xs flex items-center gap-1.5 capitalize">
                              <Tag size={10} className="text-[var(--brand-primary)]" />
                              <span>{p.categoria}</span>
                            </span>
                          )}
                          {p.activo === false && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs">
                              Pausado
                            </span>
                          )}
                        </div>
                        <div className="absolute top-2.5 right-2.5">
                          {extLink ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-[#0B1929]/80 text-white backdrop-blur-xs flex items-center gap-1 shadow-2xs">
                              <ExternalLink size={11} className="text-blue-400" />
                              <span>Link</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-[#0B1929]/80 text-white backdrop-blur-xs flex items-center gap-1 shadow-2xs">
                              <MessageCircle size={11} className="text-emerald-400" />
                              <span>WhatsApp</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Content */}
                      <div className="p-3.5 flex-1 flex flex-col justify-between">
                        <div>
                          <h4 className="font-bold text-[14px] text-[#0B1929] leading-snug line-clamp-2 mb-1">
                            {p.nombre}
                          </h4>
                          <p className="text-xs text-[#6B7A8D] line-clamp-2 leading-relaxed mb-3">
                            {p.subtitulo || "Producto de alta calidad disponible en la tienda FLUX."}
                          </p>

                          {/* Precio y variantes en línea editorial limpia */}
                          <div className="flex items-center justify-between gap-2 mb-3 text-xs">
                            <span className="font-bold text-[#0B1929] flux-num text-sm">
                              ${p.precio} <span className="text-[11px] font-medium text-[#6B7A8D]">MXN</span>
                            </span>
                            <span className="text-[11px] text-[#6B7A8D] font-medium">
                              {p.variantes && p.variantes.length > 0 ? `${p.variantes.length} variantes` : "Estándar"}
                            </span>
                          </div>
                        </div>

                        {/* Regla 1 + ⋮ */}
                        <div className="flex items-center gap-1.5 pt-2.5 flux-hairline-t">
                          <button
                            type="button"
                            onClick={() => {
                              sessionUploadedImgsRef.current = [];
                              setEditProd(p);
                              setForm({
                                nombre: p.nombre,
                                subtitulo: p.subtitulo || "",
                                precio: p.precio ?? "",
                                categoria: p.categoria,
                                variantes: (p.variantes || []).join(", "),
                                badge: p.badge || "",
                                imagen_url: p.imagen_url || "",
                                enlace_externo: (persistedConfigRef.current?.external_links?.[p.id] ?? config.external_links?.[p.id]) || "",
                                activo: p.activo !== false
                              });
                              setShowModal(true);
                            }}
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
                                id: "toggle_active",
                                label: p.activo === false ? "Activar en tienda" : "Pausar en tienda",
                                icon: p.activo === false ? <Eye size={15} /> : <EyeOff size={15} />,
                                onClick: () => handleToggleProductoActivo(p),
                              },
                              {
                                id: "delete",
                                label: "Eliminar producto",
                                icon: <Trash2 size={15} />,
                                danger: true,
                                onClick: () => deleteProd(p),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ── Barra de Paginación Numerada (24 por página) ── */}
            {totalPages > 1 && (
              <div className="mt-6 pt-4 border-t border-[#E2E8F0]/80 flex flex-col sm:flex-row items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#6B7A8D]">
                  Mostrando <strong className="text-[#0B1929]">{pageStartIdx + 1}–{pageEndIdx}</strong> de{" "}
                  <strong className="text-[#0B1929]">{filtered.length}</strong>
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
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════ */}
      {/* ── SUB-PESTAÑA 2: AJUSTES DE TIENDA Y REDES ── */}
      {/* ═══════════════════════════════════════════════════════════ */}
      {activeTab === "ajustes" && (
        <div className="flex-1 w-full max-w-5xl mx-auto space-y-4 md:space-y-6 px-4 md:px-8 pb-28 md:pb-8 pt-2 md:pt-8">
          {/* Tarjeta 1: Canal de Ventas WhatsApp (Múltiples Números y Rotación) */}
          <div className="border-b border-[#F0F4FA] pb-4 md:bg-white md:rounded-3xl md:p-7 md:border md:border-[#E2E8F0] md:shadow-xs">
            <div className="flex items-center justify-between gap-3 md:pb-5 md:border-b md:border-[#F0F4FA]">
              <button
                type="button"
                onClick={() => toggleMobileSection("whatsapp")}
                className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer md:cursor-default md:pointer-events-none"
              >
                <div className="w-9 h-9 rounded-xl bg-[#F0F4FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                  <MessageCircle size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm sm:text-base font-bold text-[#0B1929] truncate">Líneas de Ventas por WhatsApp</h3>
                  <p className="md:hidden text-[11px] text-[#6B7A8D] mt-0.5 truncate">
                    {activeAdvisorsCount}/{(config.whatsapp_ventas_numeros || []).length} activas · Tienda {config.tienda_activa ? "Activa" : "Pausada"}
                  </p>
                  <p className="hidden md:block text-xs text-[#6B7A8D] mt-0.5">
                    Configura varios asesores. FLUX rotará automáticamente las solicitudes de compra de forma equitativa.
                  </p>
                </div>
                <ChevronDown
                  size={18}
                  className={`md:hidden text-[#6B7A8D] shrink-0 transition-transform duration-200 ${openMobileSection === "whatsapp" ? "rotate-180" : ""}`}
                />
              </button>

              {/* Interruptor Tienda Activa (Desktop header) */}
              <div className="hidden md:flex items-center gap-3 bg-[#F7F9FC] px-4 py-2 rounded-xl border border-[#E2E8F0] shrink-0">
                <span className="text-xs font-bold text-[#0B1929] whitespace-nowrap">Tienda Pública:</span>
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={handleToggleTiendaPublica}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${
                    config.tienda_activa ? 'bg-emerald-500' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      config.tienda_activa ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
                <span className="text-xs font-semibold text-[#6B7A8D] whitespace-nowrap">
                  {config.tienda_activa ? "Activa" : "Pausada"}
                </span>
              </div>
            </div>

            <div className={openMobileSection === "whatsapp" ? "block pt-3 md:pt-0" : "hidden md:block"}>
              {/* Interruptor Tienda Activa (Mobile inline) */}
              <div className="flex md:hidden items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 rounded-xl mb-3">
                <span className="text-xs font-bold text-[#0B1929]">Tienda Pública: <span className="font-semibold text-[#6B7A8D]">{config.tienda_activa ? "Activa" : "Pausada"}</span></span>
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={handleToggleTiendaPublica}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${
                    config.tienda_activa ? 'bg-emerald-500' : 'bg-gray-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      config.tienda_activa ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

            {activeAdvisorsCount === 0 && (
              <div className="mt-4 flex items-start gap-2.5 bg-amber-50 border border-amber-200 text-amber-900 px-3.5 py-2.5 rounded-xl text-xs">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Todos los asesores de ventas están pausados. Mientras no haya alguno activo, los botones de compra por WhatsApp usarán el <strong>WhatsApp de Soporte</strong>.
                </span>
              </div>
            )}

            {/* Lista de Números Registrados */}
            <div className="mt-5 space-y-3">
              <label className="block text-xs font-bold text-[#6B7A8D] uppercase tracking-wider">
                Números Activos de Ventas ({activeAdvisorsCount}/{(config.whatsapp_ventas_numeros || []).length})
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(config.whatsapp_ventas_numeros || []).map((adv, idx) => {
                  const previewMsg = (config.whatsapp_mensaje || "¡Hola FLUX! Me interesa adquirir [producto] por $[precio].")
                    .replace(/\[producto\]/gi, "Proteína Whey")
                    .replace(/\[precio\]/gi, "899");
                  const testUrl = formatWhatsAppUrl(adv.numero, previewMsg);
                  return (
                  <div key={adv.id || idx} className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-2.5 min-w-0 ${
                    adv.activo ? 'bg-[#F8FAFC] border-[#E2E8F0]' : 'bg-gray-50 border-[#E2E8F0] opacity-60'
                  }`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${adv.activo ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                        <p className="text-xs font-bold text-[#0B1929] truncate">{adv.nombre || `Asesor ${idx + 1}`}</p>
                        {!adv.activo && (
                          <span className="text-[10px] font-semibold text-[#6B7A8D] shrink-0">· Pausado</span>
                        )}
                      </div>
                      <p className="text-xs font-mono flux-num font-bold text-[#0B1929] mt-0.5 truncate">{formatPhoneDisplay(adv.numero)}</p>
                    </div>

                    <ActionMenu
                      title={adv.nombre || `Asesor ${idx + 1}`}
                      size="sm"
                      variant="subtle"
                      buttonLabel="Opciones de línea WhatsApp"
                      items={[
                        {
                          id: "test_wa",
                          label: "Probar WhatsApp",
                          subtitle: "Abrir chat de prueba",
                          icon: <ExternalLink size={14} />,
                          onClick: () => { if (testUrl !== "#") window.open(testUrl, "_blank", "noopener,noreferrer"); },
                        },
                        {
                          id: "toggle_wa",
                          label: adv.activo ? "Pausar línea" : "Activar línea",
                          subtitle: adv.activo ? "Dejará de recibir leads" : "Volverá a rotar pedidos",
                          icon: <CheckCircle2 size={14} />,
                          disabled: savingConfig,
                          onClick: () => handleToggleAdvisor(adv.id),
                        },
                        {
                          id: "del_wa",
                          label: "Eliminar número",
                          icon: <Trash2 size={14} />,
                          danger: true,
                          disabled: savingConfig,
                          onClick: () => handleRemoveAdvisor(adv.id),
                        },
                      ]}
                    />
                  </div>
                  );
                })}
              </div>

              {/* Formulario para Agregar Nuevo Asesor */}
              <div className="bg-[#F7F9FC] p-4 rounded-2xl border border-[#E2E8F0] mt-4 flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="w-full sm:flex-1">
                  <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase mb-1">Nombre o Etiqueta</label>
                  <input
                    type="text"
                    value={newAdvisorName}
                    onChange={e => setNewAdvisorName(e.target.value)}
                    placeholder="Ej: Ventas Sucursal 2"
                    className="w-full h-[40px] bg-white border border-[#E2E8F0] focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-3 text-xs font-medium outline-none"
                  />
                </div>
                <div className="w-full sm:w-52">
                  <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase mb-1">Teléfono (10 dígitos)</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-[#9BA5B0]">+52</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={newAdvisorPhone}
                      onChange={e => {
                        const digits = normalizeWhatsAppDigits(e.target.value);
                        const cleaned = digits.length > 10 && digits.startsWith("52") ? digits.slice(2, 12) : digits.slice(0, 10);
                        setNewAdvisorPhone(cleaned);
                      }}
                      placeholder="7751234567"
                      className="w-full h-[40px] bg-white border border-[#E2E8F0] focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-11 pr-3 text-xs font-mono flux-num font-bold outline-none"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleAddAdvisor}
                  className="w-full sm:w-auto h-[40px] bg-[var(--brand-primary)] hover:opacity-90 text-white px-4 rounded-xl text-xs font-bold transition-opacity shrink-0 cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} /> Agregar Número
                </button>
              </div>

              {/* Mensaje Automático */}
              <div className="pt-3 border-t border-[#F0F4FA] mt-4">
                <label className="block text-xs font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5">
                  Plantilla de Mensaje Automático para Pedidos
                </label>
                <input
                  type="text"
                  value={config.whatsapp_mensaje || ""}
                  onChange={e => setConfig(prev => ({ ...prev, whatsapp_mensaje: e.target.value }))}
                  placeholder="¡Hola FLUX! Me interesa adquirir [producto] por $[precio]."
                  className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-sm outline-none font-medium"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#6B7A8D]">
                    <span>Insertar variable:</span>
                    {["[producto]", "[precio]"].map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            whatsapp_mensaje: `${(prev.whatsapp_mensaje || "").trimEnd()}${prev.whatsapp_mensaje ? " " : ""}${token}`,
                          }))
                        }
                        className="px-2 py-0.5 rounded-md bg-[#F0F4FA] hover:bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] font-mono text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        {token}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-[#6B7A8D] truncate">
                    Vista previa:{" "}
                    <span className="italic text-[#0B1929]">
                      "{(config.whatsapp_mensaje || "¡Hola FLUX! Me interesa adquirir [producto] por $[precio].")
                        .replace(/\[producto\]/gi, "Proteína Whey")
                        .replace(/\[precio\]/gi, "899")}"
                    </span>
                  </p>
                </div>
              </div>
            </div>
            </div>
          </div>

          {/* Tarjeta 2: Distribución de la App (Tiendas y Código QR) */}
          {(() => {
            const playStoreHref = normalizeExternalUrl(config.playstore_url);
            const appStoreHref = normalizeExternalUrl(config.appstore_url);
            const qrTargetUrl = normalizeExternalUrl(config.qr_destino_url) || "https://www.flux-sport.com/app";
            const qrImageUrl = config.qr_imagen_url || `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(qrTargetUrl)}`;

            const storePlatforms = [
              {
                key: "playstore",
                label: "Google Play Store (Android)",
                urlKey: "playstore_url",
                activeKey: "playstore_activo",
                href: playStoreHref,
                placeholder: "https://play.google.com/store/apps/details?id=com.fluxsport.app",
                onToggle: handleTogglePlayStore,
                activeText: "Los botones del Hero y Descargas dirigirán a Google Play Store.",
                inactiveText: "En fase beta: la Landing mostrará «Próximamente / Versión de prueba».",
                missingUrlText: "Play Store está marcado como Público, pero falta una URL válida.",
              },
              {
                key: "appstore",
                label: "Apple App Store (iOS)",
                urlKey: "appstore_url",
                activeKey: "appstore_activo",
                href: appStoreHref,
                placeholder: "https://apps.apple.com/app/id0000000000",
                onToggle: handleToggleAppStore,
                activeText: "El botón e insignia de App Store serán visibles en la Landing.",
                inactiveText: "Pendiente de publicación: oculto en la Landing hasta que lo actives.",
                missingUrlText: "App Store está marcado como Público, pero falta la URL de Apple.",
              },
            ];

            const handleDownloadQr = async () => {
              try {
                const res = await fetch(qrImageUrl);
                if (!res.ok) throw new Error("fetch_failed");
                const blob = await res.blob();
                const objUrl = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = objUrl;
                a.download = "flux-qr-descarga.png";
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(objUrl);
                setMsg?.("QR descargado", "success");
              } catch {
                window.open(qrImageUrl, "_blank", "noopener,noreferrer");
              }
            };

            const handleCopyQrUrl = async () => {
              try {
                await navigator.clipboard.writeText(qrTargetUrl);
                setMsg?.("URL del QR copiada al portapapeles", "success");
              } catch {
                setMsg?.("No se pudo copiar la URL automáticamente", "info");
              }
            };

            return (
              <div className="border-b border-[#F0F4FA] pb-4 md:bg-white md:rounded-3xl md:p-7 md:border md:border-[#E2E8F0] md:shadow-xs">
                <div className="flex items-center justify-between gap-3 md:pb-5 md:border-b md:border-[#F0F4FA] md:mb-5">
                  <button
                    type="button"
                    onClick={() => toggleMobileSection("distribucion")}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer md:cursor-default md:pointer-events-none"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#F0F4FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                      <Smartphone size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#0B1929] truncate">Distribución de la App (Tiendas y QR)</h3>
                      <p className="md:hidden text-[11px] text-[#6B7A8D] mt-0.5 truncate">
                        Play: {config.playstore_activo ? "Público" : "Beta"} · iOS: {config.appstore_activo ? "Público" : "Pendiente"}
                      </p>
                      <p className="hidden md:block text-xs text-[#6B7A8D] mt-0.5">
                        Configura los enlaces oficiales de Play Store / App Store y el código QR de descarga para la Landing Page.
                      </p>
                    </div>
                    <ChevronDown
                      size={18}
                      className={`md:hidden text-[#6B7A8D] shrink-0 transition-transform duration-200 ${openMobileSection === "distribucion" ? "rotate-180" : ""}`}
                    />
                  </button>

                  <div className="hidden md:flex items-center gap-2 bg-[#F8FAFC] px-3.5 py-2 rounded-2xl border border-[#E2E8F0] shrink-0">
                    <span className={`w-2 h-2 rounded-full ${(config.playstore_activo || config.appstore_activo) ? 'bg-emerald-500' : 'bg-gray-300'}`} />
                    <span className="text-xs font-bold text-[#0B1929] flux-num">
                      {(config.playstore_activo ? 1 : 0) + (config.appstore_activo ? 1 : 0)}/2 tiendas públicas
                    </span>
                  </div>
                </div>

                <div className={openMobileSection === "distribucion" ? "block pt-3 md:pt-0" : "hidden md:block"}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Sección Tiendas Oficiales (Play Store + App Store) */}
                  <div className="space-y-4 md:border-r md:border-[#F0F4FA] md:pr-6">
                    {storePlatforms.map((store, idx) => {
                      const isActive = Boolean(config[store.activeKey]);
                      return (
                        <div key={store.key} className={idx > 0 ? "pt-4 border-t border-[#F0F4FA] space-y-2.5" : "space-y-2.5"}>
                          <div className="flex items-center justify-between gap-2">
                            <label className="block text-xs font-bold text-[#6B7A8D] uppercase tracking-wider">
                              {store.label}
                            </label>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`text-[11px] font-bold ${isActive ? 'text-emerald-700' : 'text-[#6B7A8D]'}`}>
                                {isActive ? "Público" : "Fase Beta"}
                              </span>
                              <button
                                type="button"
                                disabled={savingConfig}
                                onClick={store.onToggle}
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                                  isActive ? 'bg-emerald-500' : 'bg-gray-300'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow-sm ${
                                    isActive ? 'translate-x-4.5' : 'translate-x-0.5'
                                  }`}
                                />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="url"
                              value={config[store.urlKey] || ""}
                              onChange={e => setConfig(prev => ({ ...prev, [store.urlKey]: e.target.value }))}
                              placeholder={store.placeholder}
                              className="flex-1 min-w-0 h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-xs font-mono outline-none"
                            />
                            <button
                              type="button"
                              disabled={!store.href}
                              onClick={() => store.href && window.open(store.href, "_blank", "noopener,noreferrer")}
                              title={`Probar enlace de ${store.label}`}
                              className="h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F0F4FA] text-[#0B1929] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <ExternalLink size={13} />
                              <span className="hidden sm:inline">Probar</span>
                            </button>
                          </div>

                          {isActive && !store.href ? (
                            <p className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
                              <AlertTriangle size={13} className="shrink-0" />
                              {store.missingUrlText}
                            </p>
                          ) : (
                            <p className="text-[11px] text-[#6B7A8D]">
                              {isActive ? store.activeText : store.inactiveText}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Sección Código QR */}
                  <div className="space-y-3">
                    <label className="block text-xs font-bold text-[#6B7A8D] uppercase tracking-wider">
                      URL de Destino del Código QR
                    </label>

                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={config.qr_destino_url || ""}
                        onChange={e => setConfig(prev => ({ ...prev, qr_destino_url: e.target.value }))}
                        placeholder="https://www.flux-sport.com/app"
                        className="flex-1 min-w-0 h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-xs font-mono outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleCopyQrUrl}
                        title="Copiar URL del QR"
                        className="h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F0F4FA] text-[#0B1929] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                      >
                        <Copy size={13} />
                        <span className="hidden sm:inline">Copiar</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-4 pt-1">
                      {/* Vista Previa del QR */}
                      <div className="w-20 h-20 bg-white border border-[#E2E8F0] rounded-2xl p-1.5 flex items-center justify-center shrink-0 shadow-xs">
                        <img
                          src={qrImageUrl}
                          alt="QR Preview"
                          className="w-full h-full object-contain rounded-lg"
                        />
                      </div>

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className={`h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-bold bg-[#F0F4FA] text-[#0B1929] hover:bg-[#E2E8F0] transition-colors cursor-pointer border border-[#E2E8F0] ${uploadingQr ? 'opacity-50 pointer-events-none' : ''}`}>
                            <Upload size={13} />
                            <span>{uploadingQr ? "Subiendo..." : "Subir QR"}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleUploadCustomQr}
                              className="hidden"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={handleDownloadQr}
                            className="h-[36px] inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-bold bg-white text-[#0B1929] hover:bg-[#F8FAFC] transition-colors cursor-pointer border border-[#E2E8F0]"
                          >
                            <Download size={13} />
                            <span>Descargar</span>
                          </button>

                          <ActionMenu
                            title="Código QR"
                            size="sm"
                            variant="subtle"
                            buttonLabel="Más opciones del QR"
                            items={[
                              ...(playStoreHref ? [{
                                id: "use_playstore_url",
                                label: "Usar URL de Play Store",
                                subtitle: "Apuntar el QR a Android",
                                icon: <Link2 size={14} />,
                                onClick: () => setConfig(prev => ({ ...prev, qr_destino_url: playStoreHref })),
                              }] : []),
                              ...(appStoreHref ? [{
                                id: "use_appstore_url",
                                label: "Usar URL de App Store",
                                subtitle: "Apuntar el QR a iOS",
                                icon: <Link2 size={14} />,
                                onClick: () => setConfig(prev => ({ ...prev, qr_destino_url: appStoreHref })),
                              }] : []),
                              ...(config.qr_imagen_url ? [{
                                id: "reset_qr",
                                label: "Usar QR automático",
                                subtitle: "Quitar imagen personalizada",
                                icon: <Trash2 size={14} />,
                                danger: true,
                                onClick: handleRemoveCustomQr,
                              }] : []),
                              {
                                id: "open_qr_target",
                                label: "Abrir URL destino",
                                icon: <ExternalLink size={14} />,
                                onClick: () => window.open(qrTargetUrl, "_blank", "noopener,noreferrer"),
                              },
                            ]}
                          />
                        </div>

                        <p className="text-[11px] text-[#6B7A8D] truncate">
                          {config.qr_imagen_url
                            ? "Usando imagen QR personalizada."
                            : !config.qr_destino_url?.trim()
                              ? "QR dinámico hacia https://www.flux-sport.com/app (predeterminado)."
                              : `QR dinámico apuntando a ${qrTargetUrl}`}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                </div>
              </div>
            );
          })()}

          {/* Tarjeta 3: Redes Sociales y Soporte */}
          {(() => {
            const socialFields = [
              { key: "instagram_url", label: "Instagram URL", placeholder: "https://instagram.com/flux.sport" },
              { key: "tiktok_url", label: "TikTok URL", placeholder: "https://tiktok.com/@flux.sport" },
              { key: "youtube_url", label: "YouTube URL", placeholder: "https://youtube.com/@fluxsport" },
              { key: "facebook_url", label: "Facebook URL", placeholder: "https://facebook.com/fluxsport" },
            ];
            const configuredCount = [
              ...socialFields.map(f => normalizeExternalUrl(config[f.key])),
              normalizeWhatsAppDigits(config.whatsapp_soporte || "").length >= 10 ? "wa" : "",
              (config.email_contacto || "").trim(),
            ].filter(Boolean).length;

            const supportWaUrl = formatWhatsAppUrl(config.whatsapp_soporte, "Hola, necesito soporte técnico con FLUX.");

            return (
              <div className="border-b border-[#F0F4FA] pb-4 md:bg-white md:rounded-3xl md:p-7 md:border md:border-[#E2E8F0] md:shadow-xs">
                <div className="flex items-center justify-between gap-3 md:pb-5 md:border-b md:border-[#F0F4FA] md:mb-5">
                  <button
                    type="button"
                    onClick={() => toggleMobileSection("redes")}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer md:cursor-default md:pointer-events-none"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#F0F4FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                      <Share2 size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-bold text-[#0B1929] truncate">Redes Sociales y Enlaces Oficiales</h3>
                      <p className="md:hidden text-[11px] text-[#6B7A8D] mt-0.5 truncate font-mono flux-num">
                        {configuredCount}/6 configurados
                      </p>
                      <p className="hidden md:block text-xs text-[#6B7A8D] mt-0.5">
                        Estos enlaces se mostrarán en la Landing Page, en el pie de página y en los botones de contacto.
                      </p>
                    </div>
                    <ChevronDown
                      size={18}
                      className={`md:hidden text-[#6B7A8D] shrink-0 transition-transform duration-200 ${openMobileSection === "redes" ? "rotate-180" : ""}`}
                    />
                  </button>

                  <div className="hidden md:flex items-center gap-2 bg-[#F8FAFC] px-3.5 py-2 rounded-2xl border border-[#E2E8F0] shrink-0">
                    <span className={`w-2 h-2 rounded-full ${configuredCount > 0 ? 'bg-emerald-500' : 'bg-gray-300'}`} />
                    <span className="text-xs font-bold text-[#0B1929] flux-num">{configuredCount}/6 configurados</span>
                  </div>
                </div>

                <div className={openMobileSection === "redes" ? "block pt-3 md:pt-0" : "hidden md:block"}>
                {/* Subgrupo 1: Redes Sociales */}
                <div>
                  <p className="text-[11px] font-bold text-[#9BA5B0] uppercase tracking-wider mb-3">Redes Sociales</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {socialFields.map((field) => {
                      const validHref = normalizeExternalUrl(config[field.key]);
                      return (
                        <div key={field.key}>
                          <label className="text-xs font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                            <Globe size={13} className="text-[var(--brand-primary)]" /> {field.label}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="url"
                              value={config[field.key] || ""}
                              onChange={e => setConfig(prev => ({ ...prev, [field.key]: e.target.value }))}
                              placeholder={field.placeholder}
                              className="flex-1 min-w-0 h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-xs font-mono outline-none"
                            />
                            <button
                              type="button"
                              disabled={!validHref}
                              onClick={() => validHref && window.open(validHref, "_blank", "noopener,noreferrer")}
                              title={`Probar ${field.label}`}
                              className="h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F0F4FA] text-[#0B1929] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <ExternalLink size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Subgrupo 2: Soporte y Contacto Directo */}
                <div className="border-t border-[#F0F4FA] pt-5 mt-5">
                  <p className="text-[11px] font-bold text-[#9BA5B0] uppercase tracking-wider mb-3">Soporte y Contacto Directo</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* WhatsApp Soporte */}
                    <div>
                      <label className="text-xs font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                        <MessageCircle size={13} className="text-[var(--brand-primary)]" /> WhatsApp de Soporte / Atención
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-[#9BA5B0]">+52</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={config.whatsapp_soporte || ""}
                            onChange={e => {
                              const digits = normalizeWhatsAppDigits(e.target.value);
                              const cleaned = digits.length > 10 && digits.startsWith("52") ? digits.slice(2, 12) : digits.slice(0, 10);
                              setConfig(prev => ({ ...prev, whatsapp_soporte: cleaned }));
                            }}
                            placeholder="7751016733"
                            className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl pl-11 pr-4 text-xs font-mono flux-num font-bold outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={supportWaUrl === "#"}
                          onClick={() => supportWaUrl !== "#" && window.open(supportWaUrl, "_blank", "noopener,noreferrer")}
                          title="Probar chat de soporte"
                          className="h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F0F4FA] text-[#0B1929] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <ExternalLink size={13} />
                        </button>
                      </div>
                    </div>

                    {/* Correo Contacto */}
                    <div>
                      <label className="text-xs font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                        <Mail size={13} className="text-[var(--brand-primary)]" /> Correo Oficial de Contacto
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="email"
                          value={config.email_contacto || ""}
                          onChange={e => setConfig(prev => ({ ...prev, email_contacto: e.target.value }))}
                          placeholder="Flux.Sport.C@gmail.com"
                          className="flex-1 min-w-0 h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-xs font-medium outline-none"
                        />
                        <button
                          type="button"
                          disabled={!(config.email_contacto || "").trim()}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(config.email_contacto.trim());
                              setMsg?.("Correo copiado al portapapeles", "success");
                            } catch {
                              setMsg?.("No se pudo copiar el correo automáticamente", "info");
                            }
                          }}
                          title="Copiar correo oficial"
                          className="h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F0F4FA] text-[#0B1929] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Copy size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                </div>
              </div>
            );
          })()}

          {/* Showcase del Landing emparejado en 2 columnas simétricas */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 md:gap-6 items-stretch">
          {/* Tarjeta 4: Video Vertical de la App (Showcase en Hero del Landing) */}
          <div className="border-b border-[#F0F4FA] pb-4 md:bg-white md:rounded-3xl md:p-7 md:border md:border-[#E2E8F0] md:shadow-xs flex flex-col">
            <div className="flex items-center justify-between gap-3 md:pb-5 md:border-b md:border-[#F0F4FA] md:mb-5">
              <button
                type="button"
                onClick={() => toggleMobileSection("video")}
                className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer md:cursor-default md:pointer-events-none"
              >
                <div className="w-9 h-9 rounded-xl bg-[#F0F4FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                  <Video size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm sm:text-base font-bold text-[#0B1929] truncate">Video de la App (Showcase)</h3>
                  <p className="md:hidden text-[11px] text-[#6B7A8D] mt-0.5 truncate">
                    {config.app_video_url ? "Video activo" : "Sin video"}
                  </p>
                  <p className="hidden md:block text-xs text-[#6B7A8D] mt-0.5">
                    Video vertical 9:16 en bucle para el Hero (el marco se adapta a las medidas del video).
                  </p>
                </div>
                <ChevronDown
                  size={18}
                  className={`md:hidden text-[#6B7A8D] shrink-0 transition-transform duration-200 ${openMobileSection === "video" ? "rotate-180" : ""}`}
                />
              </button>

              <label className={`hidden md:inline-flex h-[40px] items-center justify-center gap-2 bg-[var(--brand-primary)] text-white px-4 rounded-xl text-xs font-bold shadow-xs hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0 ${uploadingVideo ? 'opacity-50 pointer-events-none' : ''}`}>
                <Upload size={14} />
                <span>{uploadingVideo ? "Subiendo..." : "Subir Video"}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/mov"
                  onChange={handleUploadVideo}
                  className="hidden"
                />
              </label>
            </div>

            <div className={openMobileSection === "video" ? "flex-1 flex flex-col pt-3 md:pt-0" : "hidden md:flex md:flex-1 md:flex-col"}>
              {/* Botón Subir Video en móvil dentro del acordeón */}
              <label className={`md:hidden w-full h-[40px] mb-3 inline-flex items-center justify-center gap-2 bg-[var(--brand-primary)] text-white px-4 rounded-xl text-xs font-bold shadow-xs hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0 ${uploadingVideo ? 'opacity-50 pointer-events-none' : ''}`}>
                <Upload size={14} />
                <span>{uploadingVideo ? "Subiendo..." : "Subir Video"}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/mov"
                  onChange={handleUploadVideo}
                  className="hidden"
                />
              </label>

            {config.app_video_url ? (
              <div className="flex-1 flex flex-col sm:flex-row items-start sm:items-center gap-5 bg-[#F8FAFC] p-4 rounded-2xl border border-[#E2E8F0]">
                {/* Mini preview del video */}
                <div className="relative w-24 sm:w-28 aspect-[9/19.5] bg-black rounded-2xl overflow-hidden shrink-0 shadow-md border-2 border-slate-800">
                  <video
                    src={config.app_video_url}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="w-full h-full object-contain"
                  />
                  <div className="absolute top-1.5 left-1/2 -translate-x-1/2 w-6 h-1 bg-white/40 rounded-full" />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <h4 className="text-xs sm:text-sm font-bold text-[#0B1929]">Video Activo en el Landing</h4>
                  </div>
                  <p className="text-[11px] font-mono text-[#6B7A8D] break-all line-clamp-2 mb-3 bg-white px-3 py-1.5 rounded-lg border border-[#E2E8F0]">
                    {config.app_video_url}
                  </p>
                  <div className="flex items-center gap-2">
                    <label className={`h-[36px] inline-flex items-center gap-1.5 text-xs font-bold px-3.5 rounded-xl bg-white border border-[#E2E8F0] text-[#0B1929] hover:bg-[#F0F4FA] cursor-pointer transition-colors whitespace-nowrap ${uploadingVideo ? 'opacity-50 pointer-events-none' : ''}`}>
                      <Upload size={13} />
                      <span>{uploadingVideo ? "Subiendo..." : "Reemplazar video"}</span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime,video/mov"
                        onChange={handleUploadVideo}
                        className="hidden"
                      />
                    </label>
                    <ActionMenu
                      title="Video Showcase"
                      size="sm"
                      variant="subtle"
                      buttonLabel="Opciones del video"
                      items={[
                        {
                          id: "open_video",
                          label: "Abrir video en nueva pestaña",
                          icon: <ExternalLink size={14} />,
                          onClick: () => window.open(config.app_video_url, "_blank", "noopener,noreferrer"),
                        },
                        {
                          id: "remove_video",
                          label: "Quitar video",
                          icon: <Trash2 size={14} />,
                          danger: true,
                          onClick: handleRemoveVideo,
                        },
                      ]}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between gap-3">
                <div className="flex-1 flex flex-col items-center justify-center text-center py-7 px-4 bg-[#F8FAFC] rounded-2xl border border-dashed border-[#E2E8F0]">
                  <Video className="w-10 h-10 text-[#CBD5E1] mx-auto mb-2" />
                  <p className="text-xs font-bold text-[#0B1929]">Aún no has subido un video para el smartphone</p>
                  <p className="text-[11px] text-[#6B7A8D] max-w-sm mx-auto mt-1">
                    Sube un video en proporción vertical 9:16 de tu app para que los visitantes lo vean correr en tiempo real en el Hero.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2">
                  <input
                    type="url"
                    value={videoUrlDraft}
                    onChange={e => setVideoUrlDraft(e.target.value)}
                    placeholder="O pega directamente una URL de video (https://.../video.mp4)"
                    className="w-full sm:flex-1 h-[40px] shrink-0 bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleLinkVideoUrl}
                    disabled={savingConfig}
                    className="w-full sm:w-auto h-[40px] px-4 bg-[#F8FAFC] hover:bg-[#F0F4FA] border border-[#E2E8F0] disabled:opacity-50 text-[#0B1929] rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Vincular URL
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Tarjeta 5: Capturas de la App (Showcase para el Landing) */}
          <div className="border-b border-[#F0F4FA] pb-4 md:bg-white md:rounded-3xl md:p-7 md:border md:border-[#E2E8F0] md:shadow-xs flex flex-col">
            <div className="flex items-center justify-between gap-3 md:pb-5 md:border-b md:border-[#F0F4FA] md:mb-5">
              <button
                type="button"
                onClick={() => toggleMobileSection("capturas")}
                className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer md:cursor-default md:pointer-events-none"
              >
                <div className="w-9 h-9 rounded-xl bg-[#F0F4FA] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                  <Smartphone size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm sm:text-base font-bold text-[#0B1929] truncate">Capturas de la App (Showcase)</h3>
                  <p className="md:hidden text-[11px] text-[#6B7A8D] mt-0.5 truncate font-mono flux-num">
                    {(config.app_screenshots || []).length} {(config.app_screenshots || []).length === 1 ? "captura" : "capturas"}
                  </p>
                  <p className="hidden md:block text-xs text-[#6B7A8D] mt-0.5">
                    Sube capturas de pantalla para mostrarlas dentro del teléfono interactivo en el Hero.
                  </p>
                </div>
                <ChevronDown
                  size={18}
                  className={`md:hidden text-[#6B7A8D] shrink-0 transition-transform duration-200 ${openMobileSection === "capturas" ? "rotate-180" : ""}`}
                />
              </button>

              <div className="hidden md:flex items-center gap-2 bg-[#F8FAFC] px-3.5 py-2 rounded-2xl border border-[#E2E8F0] shrink-0">
                <span className={`w-2 h-2 rounded-full ${(config.app_screenshots || []).length > 0 ? 'bg-emerald-500' : 'bg-gray-300'}`} />
                <span className="text-xs font-bold text-[#0B1929] flux-num whitespace-nowrap">
                  {(config.app_screenshots || []).length} {(config.app_screenshots || []).length === 1 ? "captura" : "capturas"}
                </span>
              </div>
            </div>

            <div className={openMobileSection === "capturas" ? "flex-1 flex flex-col pt-3 md:pt-0" : "hidden md:flex md:flex-1 md:flex-col"}>

            {config.app_video_url && (
              <div className="mb-4 flex items-start gap-2.5 bg-[#F0F4FA] border border-[#E2E8F0] text-[#0B1929] px-3.5 py-2.5 rounded-xl text-xs">
                <Video size={15} className="text-[var(--brand-primary)] shrink-0 mt-0.5" />
                <span>
                  Hay un <strong>video activo</strong> en el showcase del Landing. Mientras esté vinculado, el Hero mostrará el video con prioridad sobre estas capturas.
                </span>
              </div>
            )}

            <div className="flex-1 flex flex-col justify-between gap-3">
              {/* Lista de capturas subidas */}
              {(!config.app_screenshots || config.app_screenshots.length === 0) ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-7 px-4 bg-[#F8FAFC] rounded-2xl border border-dashed border-[#E2E8F0]">
                  <Smartphone className="w-10 h-10 text-[#CBD5E1] mx-auto mb-2" />
                  <p className="text-xs font-bold text-[#0B1929]">Aún no has subido capturas reales</p>
                  <p className="text-[11px] text-[#6B7A8D] max-w-sm mx-auto mt-1">
                    Mientras no subas capturas, la landing mostrará automáticamente la previsualización interactiva simulada en CSS (con temporizador y macros).
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {config.app_screenshots.map((s, idx) => (
                    <div key={s.id || idx} className="bg-[#F8FAFC] rounded-2xl p-2 border border-[#E2E8F0] flex flex-col">
                      <div className="aspect-[9/16] bg-black rounded-xl overflow-hidden mb-2">
                        <img src={s.url} alt={s.title || "Captura"} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex items-center justify-between gap-1 px-0.5">
                        <span className="text-[11px] font-bold text-[#0B1929] truncate">{s.title || `Captura ${idx + 1}`}</span>
                        <ActionMenu
                          title={s.title || `Captura ${idx + 1}`}
                          size="sm"
                          variant="subtle"
                          buttonLabel="Opciones de captura"
                          items={[
                            {
                              id: "open_screen",
                              label: "Ver imagen completa",
                              icon: <ExternalLink size={14} />,
                              onClick: () => window.open(s.url, "_blank", "noopener,noreferrer"),
                            },
                            {
                              id: "del_screen",
                              label: "Eliminar captura",
                              icon: <Trash2 size={14} />,
                              danger: true,
                              onClick: () => handleRemoveScreenshot(s),
                            },
                          ]}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Barra inferior alineada con la tarjeta de Video */}
              <div className="flex flex-col sm:flex-row items-center gap-2">
                <input
                  type="text"
                  value={newScreenTitle}
                  onChange={e => setNewScreenTitle(e.target.value)}
                  placeholder="Título opcional (ej. Dieta, Rutina)"
                  className="w-full sm:flex-1 h-[40px] shrink-0 bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-xs font-medium outline-none"
                />
                <label className={`w-full sm:w-auto h-[40px] inline-flex items-center justify-center gap-2 bg-[var(--brand-primary)] text-white px-4 rounded-xl text-xs font-bold shadow-xs hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0 ${uploadingScreen ? 'opacity-50 pointer-events-none' : ''}`}>
                  <Upload size={14} />
                  <span>{uploadingScreen ? "Subiendo..." : "Subir Captura"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadScreenshot}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            </div>
          </div>
          </div>

          {/* Barra final limpia para Guardar Ajustes (con indicador de cambios pendientes) */}
          <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors md:rounded-2xl md:border md:p-4 md:shadow-xs ${
            hasUnsavedConfig
              ? "bg-amber-50/70 rounded-xl p-3 border border-amber-200 md:border-amber-300"
              : "pt-1 md:bg-white md:border-[#E2E8F0]"
          }`}>
            <p className={`text-xs font-medium ${hasUnsavedConfig ? "text-amber-900" : "text-[#6B7A8D]"}`}>
              {hasUnsavedConfig
                ? "Tienes cambios pendientes en enlaces, plantilla o redes sin publicar."
                : "Publica tus ajustes de WhatsApp, Google Play, redes sociales y showcase del Landing."}
            </p>
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={savingConfig}
              className="flex items-center justify-center gap-2 bg-[var(--brand-primary)] hover:opacity-90 text-white px-6 py-3 rounded-xl text-sm font-bold shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Save size={16} />
              <span>{savingConfig ? "Guardando en la nube..." : "Guardar y Publicar Ajustes"}</span>
            </button>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════ */}
      {/* ── MODAL: NUEVO / EDITAR PRODUCTO ── */}
      {/* ═══════════════════════════════════════════════════════════ */}
      {showModal && (
        <div className="fixed inset-0 z-[100] bg-[#0B1929]/40 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
          <div className="bg-white rounded-none md:rounded-3xl w-full md:max-w-lg h-full max-h-full md:h-auto md:max-h-[90vh] shadow-xl overflow-hidden animate-in zoom-in-95 flex flex-col">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between shrink-0 modal-safe-header">
              <h2 className="text-base font-bold text-[#0B1929]">{editProd ? 'Editar Producto' : 'Nuevo Producto'}</h2>
              <button onClick={handleCloseProductModal} className="text-[#6B7A8D] hover:text-[#0B1929] cursor-pointer">
                <X size={20} />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-4">
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
                <div className="w-full sm:flex-1">
                  <label className="block text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5">Nombre *</label>
                  <input
                    value={form.nombre}
                    onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))}
                    placeholder="Ej: Proteína Whey Flux"
                    className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-sm outline-none"
                  />
                </div>
                <div className="w-full sm:w-36">
                  <label className="block text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5">Precio ($) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.precio}
                    onChange={e => setForm(p => ({ ...p, precio: e.target.value }))}
                    placeholder="899"
                    className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-sm font-mono flux-num outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5">Subtítulo / Breve descripción</label>
                <input
                  value={form.subtitulo}
                  onChange={e => setForm(p => ({ ...p, subtitulo: e.target.value }))}
                  placeholder="Ej: Aislada + Concentrada | 25g Proteína"
                  className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-sm outline-none"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
                <div className="w-full sm:flex-1">
                  <label className="block text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5">Categoría</label>
                  <CustomSelect
                    value={form.categoria}
                    onChange={val => setForm(p => ({ ...p, categoria: val }))}
                    options={[
                      { value: "suplemento", label: "Suplemento" },
                      { value: "ropa", label: "Ropa Deportiva" },
                      ...(form.categoria === "equipo" ? [{ value: "equipo", label: "Equipamiento (Legacy)" }] : [])
                    ]}
                  />
                </div>
                <div className="w-full sm:flex-1">
                  <label className="block text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5">Etiqueta (Badge)</label>
                  <input
                    value={form.badge}
                    onChange={e => setForm(p => ({ ...p, badge: e.target.value }))}
                    placeholder="Ej: Bestseller, Nuevo..."
                    className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-sm outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5">Variantes (Separadas por coma)</label>
                <input
                  value={form.variantes}
                  onChange={e => setForm(p => ({ ...p, variantes: e.target.value }))}
                  placeholder="Ej: Chocolate, Vainilla o S, M, L, XL"
                  className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-sm outline-none"
                />
              </div>

              {/* Enlace externo opcional */}
              <div>
                <label className="text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5 flex items-center gap-1.5">
                  <Link2 size={13} className="text-[var(--brand-primary)]" /> Enlace de compra externo (Opcional)
                </label>
                <input
                  value={form.enlace_externo}
                  onChange={e => setForm(p => ({ ...p, enlace_externo: e.target.value }))}
                  placeholder="https://mercadolibre.com/... (Si se deja vacío, pedirá por WhatsApp)"
                  className="w-full h-[40px] bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 text-sm outline-none"
                />
                <p className="text-[11px] text-[#9BA5B0] mt-1">
                  Si se deja en blanco, el botón en la web dirá automáticamente &quot;Pedir por WhatsApp&quot;.
                </p>
              </div>

              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <label className="block text-xs font-semibold text-[#6B7A8D] uppercase mb-1.5">Imagen del producto</label>
                  <PhotoUploadBox
                    value={form.imagen_url}
                    onChange={(e) => {
                      if (e.target.files?.[0]) uploadImg(e.target.files[0]);
                    }}
                    onRemove={() => {
                      cleanupSessionUploadedImgs("");
                      setForm(p => ({ ...p, imagen_url: "" }));
                    }}
                    uploading={uploading}
                    label="Subir foto de producto"
                    size="md"
                    shape="square"
                  />
                </div>

                <div className="flex items-center gap-3 bg-[#F7F9FC] px-4 py-3 rounded-2xl border border-[#E2E8F0]">
                  <span className="text-xs font-bold text-[#0B1929]">Visible en Tienda:</span>
                  <button
                    type="button"
                    onClick={() => setForm(p => ({ ...p, activo: p.activo === false }))}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                      form.activo !== false ? 'bg-emerald-500' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        form.activo !== false ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E2E8F0] bg-[#F7F9FC] flex justify-end gap-3 shrink-0 modal-safe-footer">
              <button
                onClick={handleCloseProductModal}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-[#6B7A8D] hover:bg-[#E2E8F0] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={saveProducto}
                disabled={saving || uploading}
                className="px-5 py-2 rounded-xl text-sm font-bold bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer shadow-xs"
              >
                {saving ? "Guardando..." : "Guardar Producto"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmación de Borrado */}
      <ConfirmModal
        isOpen={Boolean(confirmDelete)}
        onClose={() => !confirmLoading && setConfirmDelete(null)}
        onConfirm={confirmDelete?.onConfirm}
        loading={confirmLoading}
        title={confirmDelete?.title}
        description={confirmDelete?.description}
        confirmText={confirmDelete?.confirmText || "Eliminar"}
        cancelText={confirmDelete?.cancelText || "Cancelar"}
        danger={confirmDelete?.danger ?? true}
        icon={confirmDelete?.icon || "trash"}
      />
    </div>
  );
}

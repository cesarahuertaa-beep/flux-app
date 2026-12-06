import React, { useState, useEffect, useMemo, useRef } from "react";
import { dbPeek, dbGet, dbPatch, dbPost, invalidateCache } from "../../lib/supabase";
import { 
  CheckCircle2, XCircle, Eye, Banknote, X, Clock, Calendar, 
  Dumbbell, Settings, Save, Zap, Search, ChevronRight, ChevronLeft, UserCheck, ShieldCheck, CreditCard
} from "lucide-react";
import {
  DEFAULT_RATES,
  parseTarifasHistory,
  getLatestConfiguredRates,
  getNextCutoffDateStr,
  getAnnualPrice,
  getFreeMonthsCount,
  getAnnualDiscountPct,
  inferReceiptPeriod,
  getReceiptChargeMonthKey
} from "../../utils/tarifas";
import { ListSkeleton } from "../ui/Skeleton";
import { CustomSelect } from "../ui/CustomSelect";
import { ConfirmModal } from "../ui/ConfirmModal";
import { ActionMenu } from "../ui/ActionMenu";
import { useBackButton } from "../../lib/backButtonHandler";
import { isNativePlayApp } from "../../lib/playBilling";

// ── Shared StatusBadge ──────────────────────────────────────────────────────
const StatusBadge = ({ s }) => {
  if (s === "pendiente") {
    return (
      <span className="px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200/60 rounded-lg text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 w-max">
        <Clock size={12} className="text-amber-600" /> Pendiente
      </span>
    );
  }
  if (s === "aprobado") {
    return (
      <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200/60 rounded-lg text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 w-max">
        <CheckCircle2 size={12} className="text-emerald-600" /> Aprobado
      </span>
    );
  }
  if (s === "rechazado") {
    return (
      <span className="px-2.5 py-1 bg-red-50 text-red-700 border border-red-200/60 rounded-lg text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 w-max">
        <XCircle size={12} className="text-red-600" /> Rechazado
      </span>
    );
  }
  return null;
};

export default function ControlPagos({ setMsg, onOpenSpeiSettings = null }) {
  const isPlayApp = isNativePlayApp();
  // ── Switch principal: 'nutriologos' | 'atletas' | 'tarifas' ────────────────
  const [activeTab, setActiveTab] = useState("nutriologos");
  const [selectedReceiptKey, setSelectedReceiptKey] = useState(null);

  const _peekRecibos = dbPeek("recibos_pago?order=created_at.desc");
  const _peekCfg = dbPeek("configuracion_plataforma?id=eq.1");
  const _peekRecibosCivil = dbPeek("recibos_pago_civil?order=created_at.desc");

  // ── Estado nutriólogos ──────────────────────────────────────────────────
  const [recibos, setRecibos] = useState(() => Array.isArray(_peekRecibos) ? _peekRecibos : []);
  const [nutriologos, setNutriologos] = useState({});
  const [loading, setLoading] = useState(() => _peekRecibos === null);
  const hasLoadedRef = useRef(_peekRecibos !== null);
  const [modalImg, setModalImg] = useState(null);

  useBackButton(!!modalImg, () => setModalImg(null), 50);

  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [filtroMes, setFiltroMes] = useState("todos");
  const [busquedaNutri, setBusquedaNutri] = useState("");

  // ── Estado atletas independientes ───────────────────────────────────────
  const [recibosCivil, setRecibosCivil] = useState(() => Array.isArray(_peekRecibosCivil) ? _peekRecibosCivil : []);
  const [clientesCivil, setClientesCivil] = useState({});
  const [loadingCivil, setLoadingCivil] = useState(() => _peekRecibosCivil === null);
  const hasLoadedCivilRef = useRef(_peekRecibosCivil !== null);
  const [filtroEstadoCivil, setFiltroEstadoCivil] = useState("todos");
  const [filtroMesCivil, setFiltroMesCivil] = useState("todos");
  const [busquedaCivil, setBusquedaCivil] = useState("");
  const [confirmAction, setConfirmAction] = useState(null);
  const [page, setPage] = useState(1);
  const topRef = useRef(null);
  const ITEMS_PER_PAGE = 24;

  // ── Estado Configuración de Tarifas y Planes ────────────────────────────
  const [rawCfg, setRawCfg] = useState(() => Array.isArray(_peekCfg) && _peekCfg.length > 0 ? _peekCfg[0] : null);
  const [savingRates, setSavingRates] = useState(false);
  const [ratesForm, setRatesForm] = useState({
    nutri_tier1: DEFAULT_RATES.nutri_tier1,
    nutri_tier2: DEFAULT_RATES.nutri_tier2,
    nutri_tier3: DEFAULT_RATES.nutri_tier3,
    tier1_max: DEFAULT_RATES.tier1_max,
    tier2_max: DEFAULT_RATES.tier2_max,
    estudiante_max: DEFAULT_RATES.estudiante_max,
    nutri_estudiante: DEFAULT_RATES.nutri_estudiante,
    civil_premium: DEFAULT_RATES.civil_premium,
    comision_pct: DEFAULT_RATES.comision_pct,
    anual_activo: DEFAULT_RATES.anual_activo,
    meses_anual: DEFAULT_RATES.meses_anual,
    domiciliacion_activa: DEFAULT_RATES.domiciliacion_activa,
    stripe_link_tier1: DEFAULT_RATES.stripe_link_tier1,
    stripe_link_tier2: DEFAULT_RATES.stripe_link_tier2,
    stripe_link_tier3: DEFAULT_RATES.stripe_link_tier3,
    stripe_link_estudiante: DEFAULT_RATES.stripe_link_estudiante,
    stripe_link_civil: DEFAULT_RATES.stripe_link_civil,
    stripe_portal_url: DEFAULT_RATES.stripe_portal_url
  });

  const loadData = async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const [dataRecibos, profiles, cfg] = await Promise.all([
        dbGet("recibos_pago?order=created_at.desc"),
        dbGet("profiles?role=in.(nutriologo,nutriologo_estudiante)&select=id,nombre,role,creado_por_nombre,email"),
        dbGet("configuracion_plataforma?id=eq.1")
      ]);
      if (cfg && cfg.length > 0) {
        setRawCfg(cfg[0]);
        const latest = getLatestConfiguredRates(cfg[0]);
        setRatesForm({
          nutri_tier1: latest.nutri_tier1,
          nutri_tier2: latest.nutri_tier2,
          nutri_tier3: latest.nutri_tier3,
          tier1_max: latest.tier1_max ?? DEFAULT_RATES.tier1_max,
          tier2_max: latest.tier2_max ?? DEFAULT_RATES.tier2_max,
          estudiante_max: latest.estudiante_max ?? DEFAULT_RATES.estudiante_max,
          nutri_estudiante: latest.nutri_estudiante,
          civil_premium: latest.civil_premium,
          comision_pct: latest.comision_pct,
          anual_activo: latest.anual_activo ?? true,
          meses_anual: latest.meses_anual ?? DEFAULT_RATES.meses_anual,
          domiciliacion_activa: latest.domiciliacion_activa ?? true,
          stripe_link_tier1: latest.stripe_link_tier1 || "",
          stripe_link_tier2: latest.stripe_link_tier2 || "",
          stripe_link_tier3: latest.stripe_link_tier3 || "",
          stripe_link_estudiante: latest.stripe_link_estudiante || "",
          stripe_link_civil: latest.stripe_link_civil || "",
          stripe_portal_url: latest.stripe_portal_url || ""
        });
      }
      const map = {};
      (profiles || []).forEach(p => { 
        map[p.id] = { nombre: p.nombre, role: p.role, creado_por: p.creado_por_nombre || null, email: p.email || "" }; 
      });
      setNutriologos(map);
      setRecibos(dataRecibos || []);
    } catch (e) {
      console.error(e);
      setMsg("❌ Error cargando pagos: " + e.message);
    }
    hasLoadedRef.current = true;
    setLoading(false);
  };

  const handleSaveRates = async (applyNow = false) => {
    setSavingRates(true);
    try {
      const history = parseTarifasHistory(rawCfg);
      const nextCutoffStr = getNextCutoffDateStr(new Date());
      const t1Max = Math.max(1, Number(ratesForm.tier1_max) || DEFAULT_RATES.tier1_max);
      const t2Max = Math.max(t1Max + 1, Number(ratesForm.tier2_max) || DEFAULT_RATES.tier2_max);
      const estMax = Math.max(1, Number(ratesForm.estudiante_max) || DEFAULT_RATES.estudiante_max);
      const mesesAnualClean = Math.min(12, Math.max(1, Number(ratesForm.meses_anual) || DEFAULT_RATES.meses_anual));
      const newEntry = {
        nutri_tier1: Number(ratesForm.nutri_tier1) || 0,
        nutri_tier2: Number(ratesForm.nutri_tier2) || 0,
        nutri_tier3: Number(ratesForm.nutri_tier3) || 0,
        tier1_max: t1Max,
        tier2_max: t2Max,
        estudiante_max: estMax,
        nutri_estudiante: Number(ratesForm.nutri_estudiante) || 0,
        civil_premium: Number(ratesForm.civil_premium) || 0,
        comision_pct: Number(ratesForm.comision_pct) || 0,
        anual_activo: Boolean(ratesForm.anual_activo),
        meses_anual: mesesAnualClean,
        domiciliacion_activa: Boolean(ratesForm.domiciliacion_activa),
        stripe_link_tier1: String(ratesForm.stripe_link_tier1 || "").trim(),
        stripe_link_tier2: String(ratesForm.stripe_link_tier2 || "").trim(),
        stripe_link_tier3: String(ratesForm.stripe_link_tier3 || "").trim(),
        stripe_link_estudiante: String(ratesForm.stripe_link_estudiante || "").trim(),
        stripe_link_civil: String(ratesForm.stripe_link_civil || "").trim(),
        stripe_portal_url: String(ratesForm.stripe_portal_url || "").trim(),
        modelo_bloques: true,
        effective_from: applyNow ? "2020-01-01" : nextCutoffStr,
        updated_at: new Date().toISOString()
      };

      let updatedHistory;
      if (applyNow) {
        updatedHistory = [newEntry];
      } else {
        const filteredHistory = history.filter(h => h.effective_from !== nextCutoffStr);
        updatedHistory = [...filteredHistory, newEntry].sort((a, b) =>
          (a.effective_from || "").localeCompare(b.effective_from || "")
        );
      }

      const updatedRows = await dbPatch("configuracion_plataforma?id=eq.1", {
        tarifas_config: updatedHistory
      });
      invalidateCache("configuracion_plataforma");
      if (updatedRows && updatedRows.length > 0) {
        setRawCfg(updatedRows[0]);
      } else {
        setRawCfg(prev => ({ ...(prev || {}), tarifas_config: updatedHistory }));
      }
      setMsg(applyNow
        ? "✓ Tarifas aplicadas de inmediato como tarifa base vigente hoy."
        : `✓ Tarifas guardadas. Entrarán en vigor en el próximo corte (${nextCutoffStr}) respetando adeudos anteriores.`
      );
    } catch (e) {
      setMsg("❌ Error guardando tarifas: " + e.message);
    }
    setSavingRates(false);
  };

  const loadDataCivil = async () => {
    if (!hasLoadedCivilRef.current) setLoadingCivil(true);
    try {
      const [dataRec, clientes] = await Promise.all([
        dbGet("recibos_pago_civil?order=created_at.desc"),
        dbGet("clientes?nutriologo_id=is.null&select=id,nombre,email,telefono")
      ]);
      const map = {};
      (clientes || []).forEach(c => { 
        map[c.id] = { nombre: c.nombre || "Atleta Independiente", email: c.email || "", telefono: c.telefono || "" }; 
      });
      setClientesCivil(map);
      setRecibosCivil(dataRec || []);
    } catch (e) {
      console.error("Error cargando pagos civil:", e);
    }
    hasLoadedCivilRef.current = true;
    setLoadingCivil(false);
  };

  useEffect(() => {
    loadData();
    loadDataCivil();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["recibos_pago", "recibos_pago_civil", "profiles", "clientes", "configuracion_plataforma", "*"].includes(table)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { loadData(); loadDataCivil(); }, 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, []);

  // ── Filtros Nutriólogos (agrupado por mes real de cobro) ──────────────────
  const mesesDisponibles = useMemo(() => {
    const setMeses = new Set();
    recibos.forEach(r => {
      const mKey = getReceiptChargeMonthKey(r);
      if (mKey) setMeses.add(mKey);
    });
    return Array.from(setMeses).sort().reverse();
  }, [recibos]);

  const isInitialLoad = useRef(true);

  useEffect(() => {
    if (isInitialLoad.current && mesesDisponibles.length > 0) {
      setFiltroMes(mesesDisponibles[0]);
      isInitialLoad.current = false;
    }
  }, [mesesDisponibles]);

  const formatMes = (yyyyMm) => {
    if (yyyyMm === 'todos') return 'Todos los meses';
    const [y, m] = yyyyMm.split('-');
    return new Date(y, m - 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  };

  const filtradosNutri = useMemo(() => {
    return recibos.filter(r => {
      const matchEstado = filtroEstado === "todos" ? true : r.estado === filtroEstado;
      const matchMes = filtroMes === "todos" ? true : getReceiptChargeMonthKey(r) === filtroMes;
      const nutri = nutriologos[r.nutriologo_id];
      const matchQuery = !busquedaNutri.trim() ? true : (
        (nutri?.nombre || "").toLowerCase().includes(busquedaNutri.toLowerCase()) ||
        (nutri?.email || "").toLowerCase().includes(busquedaNutri.toLowerCase()) ||
        (nutri?.creado_por || "").toLowerCase().includes(busquedaNutri.toLowerCase())
      );
      return matchEstado && matchMes && matchQuery;
    });
  }, [recibos, filtroEstado, filtroMes, busquedaNutri, nutriologos]);

  // Contadores Nutriólogos
  const nutriCounts = useMemo(() => {
    const base = recibos.filter(r => filtroMes === "todos" ? true : getReceiptChargeMonthKey(r) === filtroMes);
    return {
      todos: base.length,
      pendiente: base.filter(r => r.estado === "pendiente").length,
      aprobado: base.filter(r => r.estado === "aprobado").length,
      rechazado: base.filter(r => r.estado === "rechazado").length
    };
  }, [recibos, filtroMes]);

  // ── Meses disponibles Civil ─────────────────────────────────────────────
  const mesesDisponiblesCivil = useMemo(() => {
    const set = new Set();
    recibosCivil.forEach(r => {
      const m = getReceiptChargeMonthKey(r);
      if (m) set.add(m);
    });
    return Array.from(set).sort().reverse();
  }, [recibosCivil]);

  // ── Filtros Civil ───────────────────────────────────────────────────────
  const filtradosCivil = useMemo(() => {
    return recibosCivil.filter(r => {
      const matchEstado = filtroEstadoCivil === "todos" ? true : r.estado === filtroEstadoCivil;
      const matchMes = filtroMesCivil === "todos" ? true : getReceiptChargeMonthKey(r) === filtroMesCivil;
      const cliente = clientesCivil[r.cliente_id];
      const matchQuery = !busquedaCivil.trim() ? true : (
        (cliente?.nombre || "").toLowerCase().includes(busquedaCivil.toLowerCase()) ||
        (cliente?.email || "").toLowerCase().includes(busquedaCivil.toLowerCase())
      );
      return matchEstado && matchMes && matchQuery;
    });
  }, [recibosCivil, filtroEstadoCivil, filtroMesCivil, busquedaCivil, clientesCivil]);

  // Contadores Atletas
  const civilCounts = useMemo(() => {
    const base = recibosCivil.filter(r => filtroMesCivil === "todos" ? true : getReceiptChargeMonthKey(r) === filtroMesCivil);
    return {
      todos: base.length,
      pendiente: base.filter(r => r.estado === "pendiente").length,
      aprobado: base.filter(r => r.estado === "aprobado").length,
      rechazado: base.filter(r => r.estado === "rechazado").length
    };
  }, [recibosCivil, filtroMesCivil]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, filtroEstado, filtroMes, busquedaNutri, filtroEstadoCivil, filtroMesCivil, busquedaCivil]);

  const activeListLen = activeTab === "nutriologos" ? filtradosNutri.length : activeTab === "atletas" ? filtradosCivil.length : 0;
  const totalPages = Math.max(1, Math.ceil(activeListLen / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageStartIdx = (safePage - 1) * ITEMS_PER_PAGE;
  const pageEndIdx = Math.min(activeListLen, pageStartIdx + ITEMS_PER_PAGE);

  const paginatedNutri = useMemo(
    () => filtradosNutri.slice(pageStartIdx, pageStartIdx + ITEMS_PER_PAGE),
    [filtradosNutri, pageStartIdx]
  );
  const paginatedCivil = useMemo(
    () => filtradosCivil.slice(pageStartIdx, pageStartIdx + ITEMS_PER_PAGE),
    [filtradosCivil, pageStartIdx]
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
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages = [1];
    const left = Math.max(2, safePage - 1);
    const right = Math.min(totalPages - 1, safePage + 1);
    if (left > 2) pages.push("...");
    for (let i = left; i <= right; i++) pages.push(i);
    if (right < totalPages - 1) pages.push("...");
    pages.push(totalPages);
    return pages;
  }, [totalPages, safePage]);

  const requestEstadoConfirm = (r, nuevoEstado) => {
    const nutri = nutriologos[r.nutriologo_id];
    const monto = Number(r.monto ?? r.monto_pagado ?? 0).toFixed(2);
    const isApprove = nuevoEstado === "aprobado";
    setConfirmAction({
      title: isApprove ? `¿Aprobar pago de ${nutri?.nombre || "Nutriólogo"}?` : `¿Rechazar pago de ${nutri?.nombre || "Nutriólogo"}?`,
      description: isApprove
        ? `Se validará el comprobante por $${monto} MXN y se garantizará acceso activo al especialista.`
        : `El comprobante por $${monto} MXN se marcará como rechazado y se notificará al especialista.`,
      confirmText: isApprove ? "Aprobar pago" : "Rechazar pago",
      danger: !isApprove,
      icon: "alert",
      onConfirm: async () => {
        setConfirmAction(null);
        await updateEstado(r.id, nuevoEstado, r.nutriologo_id);
      },
    });
  };

  const requestEstadoCivilConfirm = (r, nuevoEstado) => {
    const cli = clientesCivil[r.cliente_id];
    const monto = Number(r.monto ?? r.monto_pagado ?? 0).toFixed(2);
    const isApprove = nuevoEstado === "aprobado";
    setConfirmAction({
      title: isApprove ? `¿Aprobar pago de ${cli?.nombre || "Atleta"}?` : `¿Rechazar pago de ${cli?.nombre || "Atleta"}?`,
      description: isApprove
        ? `Se validará el comprobante por $${monto} MXN y se activará su suscripción Premium.`
        : `El comprobante por $${monto} MXN se marcará como rechazado y se notificará al atleta.`,
      confirmText: isApprove ? "Aprobar pago" : "Rechazar pago",
      danger: !isApprove,
      icon: "alert",
      onConfirm: async () => {
        setConfirmAction(null);
        await updateEstadoCivil(r.id, nuevoEstado, r.cliente_id);
      },
    });
  };

  // ── Acciones de validación ──────────────────────────────────────────────
  const updateEstado = async (id, nuevoEstado, nutriologoId) => {
    try {
      await dbPatch(`recibos_pago?id=eq.${id}`, { estado: nuevoEstado });
      if (nuevoEstado === "aprobado" && nutriologoId) {
        await dbPatch(`profiles?id=eq.${nutriologoId}`, { bloqueado: false });
      }

      if (nutriologoId) {
        try {
          await dbPost("notificaciones", {
            profile_id: nutriologoId,
            titulo: nuevoEstado === "aprobado" ? "Pago Aprobado" : "Pago Rechazado",
            mensaje: nuevoEstado === "aprobado" ? "Tu pago ha sido validado exitosamente. Ya tienes acceso total." : "Hubo un problema validando tu pago. Por favor revisa y vuelve a subirlo.",
            tipo: nuevoEstado === "aprobado" ? "pago" : "alerta",
            link_url: "membresia",
            entidad_id: id
          }, { headers: { Prefer: "return=minimal" } });
        } catch (notifErr) {
          console.warn("No se pudo enviar notificación de pago:", notifErr);
        }
      }

      setMsg("✓ Recibo de nutriólogo " + nuevoEstado);
      loadData();
    } catch (e) { 
      setMsg("❌ Error al actualizar: " + e.message); 
    }
  };

  const updateEstadoCivil = async (id, nuevoEstado, clienteId) => {
    try {
      await dbPatch(`recibos_pago_civil?id=eq.${id}`, { estado: nuevoEstado });
      if (nuevoEstado === "aprobado" && clienteId) {
        await dbPatch(`clientes?id=eq.${clienteId}`, { 
          activo: true, 
          deactivated_at: null, 
          plan_tipo: 'premium' 
        });
      } else if (nuevoEstado === "rechazado" && clienteId) {
        const recibos = await dbGet(`recibos_pago_civil?cliente_id=eq.${clienteId}&order=created_at.desc`);
        const lastAprobado = recibos?.find(r => r.estado === 'aprobado');
        let downgrade = false;
        if (!lastAprobado) {
          downgrade = true;
        } else {
          const today = new Date();
          const expirationDate = new Date(lastAprobado.fecha_corte_mes + "T23:59:59");
          const blockDate = new Date(expirationDate);
          blockDate.setDate(blockDate.getDate() + 2);
          if (today > blockDate) downgrade = true;
        }
        
        if (downgrade) {
          await dbPatch(`clientes?id=eq.${clienteId}`, { plan_tipo: 'estandar' });
        }
      }

      if (clienteId) {
        try {
          const cliente = await dbGet(`clientes?id=eq.${clienteId}`);
          if (cliente && cliente.length > 0 && cliente[0].auth_id) {
            await dbPost("notificaciones", {
              profile_id: cliente[0].auth_id,
              titulo: nuevoEstado === "aprobado" ? "Membresía Activada" : "Comprobante Rechazado",
              mensaje: nuevoEstado === "aprobado" ? "Tu suscripción Premium ha sido activada exitosamente." : "Hubo un problema validando tu pago. Revísalo en tu membresía.",
              tipo: nuevoEstado === "aprobado" ? "pago" : "alerta",
              link_url: "membresia",
              entidad_id: id
            }, { headers: { Prefer: "return=minimal" } });
          }
        } catch (err) {
          console.error("No se pudo notificar al atleta", err);
        }
      }

      setMsg("✓ Pago de atleta " + nuevoEstado);
      loadDataCivil();
    } catch (e) { 
      setMsg("❌ Error al actualizar: " + e.message); 
    }
  };

  // Totales
  const totalNutriCobrado = useMemo(() => {
    return filtradosNutri
      .filter(r => r.estado === "aprobado")
      .reduce((sum, r) => sum + (Number(r.monto ?? r.monto_pagado) || 0), 0);
  }, [filtradosNutri]);

  const totalCivilCobrado = useMemo(() => {
    return filtradosCivil
      .filter(r => r.estado === "aprobado")
      .reduce((sum, r) => sum + (Number(r.monto ?? r.monto_pagado) || 0), 0);
  }, [filtradosCivil]);

  return (
    <div ref={topRef} className="w-full max-w-full min-w-0 flex-1 min-h-full flex flex-col overflow-x-hidden bg-white md:bg-[#F7F9FC]">
      {/* ── Cabecera Blanca Unificada (estándar 42px) ── */}
      <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-8 md:pb-6 bg-white border-b-0 md:border-b border-[#E2E8F0] flex flex-col gap-2.5 md:gap-4 shrink-0">
        <div className="min-w-0 flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
          <div className="min-w-0">
            <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
              Panel de Administración
            </p>
            <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
              Control de Ingresos
            </h1>
            <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
              Auditoría financiera y conciliación de suscripciones de nutriólogos y atletas independientes
            </p>
          </div>
          {!isPlayApp && typeof onOpenSpeiSettings === "function" && (
            <button
              type="button"
              onClick={onOpenSpeiSettings}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 h-[36px] md:h-[38px] px-3.5 rounded-xl bg-[#F8FAFC] hover:bg-[#F0F4FA] border border-[#E2E8F0] text-xs font-bold text-[#0B1929] transition-colors shrink-0 cursor-pointer"
            >
              <CreditCard size={14} className="text-[var(--brand-primary)]" />
              <span>Configuración SPEI</span>
            </button>
          )}
        </div>

        {/* Fila 1: Buscador (42px) + Selector de Mes (42px) para Nutriólogos y Atletas */}
        {activeTab !== "tarifas" && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 w-full">
            <div className="relative flex-1 min-w-0">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
              <input
                type="text"
                placeholder={activeTab === "nutriologos" ? "Buscar por nutriólogo o staff que invitó..." : "Buscar por atleta o email..."}
                value={activeTab === "nutriologos" ? busquedaNutri : busquedaCivil}
                onChange={(e) => activeTab === "nutriologos" ? setBusquedaNutri(e.target.value) : setBusquedaCivil(e.target.value)}
                className="w-full h-[42px] pl-10 pr-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm text-[#0B1929] outline-none focus:border-[var(--brand-primary)] focus:bg-white focus:ring-2 focus:ring-[var(--brand-primary)]/15 placeholder:text-[#9BA5B0] transition-all font-['Inter',sans-serif]"
              />
              {(activeTab === "nutriologos" ? busquedaNutri : busquedaCivil) && (
                <button
                  type="button"
                  onClick={() => activeTab === "nutriologos" ? setBusquedaNutri("") : setBusquedaCivil("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BA5B0] hover:text-[#0B1929] p-0.5 rounded transition-colors cursor-pointer"
                  title="Limpiar búsqueda"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 h-[42px] shrink-0 shadow-2xs">
              <Calendar size={15} className="text-[#6B7A8D] shrink-0" />
              <CustomSelect
                title="Filtrar por mes de corte"
                value={activeTab === "nutriologos" ? filtroMes : filtroMesCivil}
                onChange={(v) => activeTab === "nutriologos" ? setFiltroMes(v) : setFiltroMesCivil(v)}
                className="bg-transparent text-xs sm:text-[13px] font-bold text-[#0B1929] focus:outline-none cursor-pointer capitalize border-none p-0 shadow-none"
                options={[
                  { value: "todos", label: "Todos los meses" },
                  ...(activeTab === "nutriologos" ? mesesDisponibles : mesesDisponiblesCivil).map((m) => ({ value: m, label: formatMes(m) })),
                ]}
              />
            </div>
          </div>
        )}

        {/* Fila 2: Switch Principal integrado en la cabecera blanca (3 pestañas visibles sin scroll oculto en móvil) */}
        <div className="flex items-center">
          <div className="inline-flex gap-1 bg-[#F0F4FA] p-1 rounded-xl h-[42px] items-stretch w-full sm:w-max">
            <button
              type="button"
              onClick={() => setActiveTab("nutriologos")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-2 sm:px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === "nutriologos"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <Banknote size={15} className="hidden sm:block shrink-0" />
              <span>Nutriólogos</span>
              <span className={`hidden sm:inline text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                activeTab === "nutriologos" ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "bg-white/60 text-[#6B7A8D]"
              }`}>
                {recibos.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("atletas")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-2 sm:px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === "atletas"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <Dumbbell size={15} className="hidden sm:block shrink-0" />
              <span className="sm:hidden">Atletas</span>
              <span className="hidden sm:inline">Atletas Independientes</span>
              <span className={`hidden sm:inline text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                activeTab === "atletas" ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "bg-white/60 text-[#6B7A8D]"
              }`}>
                {recibosCivil.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("tarifas")}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-2 sm:px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === "tarifas"
                  ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                  : "text-[#6B7A8D] hover:text-[#0B1929]"
              }`}
            >
              <Settings size={15} className="hidden sm:block shrink-0" />
              <span className="sm:hidden">Tarifas</span>
              <span className="hidden sm:inline">Tarifas y Planes</span>
            </button>
          </div>
        </div>

        {/* Fila 3: Pills de Filtro por Estado dentro de la cabecera blanca */}
        {activeTab === "nutriologos" && (
          <div className="-mx-4 md:mx-0">
            <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
              {[
                { key: "todos", label: `Todos (${nutriCounts.todos})` },
                { key: "pendiente", label: `Pendientes (${nutriCounts.pendiente})` },
                { key: "aprobado", label: `Aprobados (${nutriCounts.aprobado})` },
                { key: "rechazado", label: `Rechazados (${nutriCounts.rechazado})` },
              ].map(p => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setFiltroEstado(p.key)}
                  className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                    filtroEstado === p.key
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

        {activeTab === "atletas" && (
          <div className="-mx-4 md:mx-0">
            <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
              {[
                { key: "todos", label: `Todos (${civilCounts.todos})` },
                { key: "pendiente", label: `Pendientes (${civilCounts.pendiente})` },
                { key: "aprobado", label: `Aprobados (${civilCounts.aprobado})` },
                { key: "rechazado", label: `Rechazados (${civilCounts.rechazado})` },
              ].map(p => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setFiltroEstadoCivil(p.key)}
                  className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                    filtroEstadoCivil === p.key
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

      {/* ── CUERPO PRINCIPAL SEGÚN PESTAÑA ACTIVA ── */}
      <div className="px-4 md:px-8 pb-28 md:pb-12 pt-3 md:pt-8 flex-1">

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* PESTAÑA 1: NUTRIÓLOGOS                                                 */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === "nutriologos" && (
          <div className="space-y-4">
            {/* Banner de Total Conciliado del Mes (compacto en móvil) */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] px-4 py-3 md:p-5 flex items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100">
                  <Banknote size={18} className="md:w-5 md:h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] md:text-xs font-bold text-[#6B7A8D] uppercase tracking-wider truncate">
                    Facturado {filtroMes !== "todos" ? `(${formatMes(filtroMes)})` : "(Histórico)"}
                  </div>
                  <div className="text-lg md:text-2xl font-black text-[#0B1929] leading-tight">
                    ${totalNutriCobrado.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-[#6B7A8D]">MXN</span>
                  </div>
                </div>
              </div>

              <div className="text-[11px] md:text-xs text-[#6B7A8D] font-semibold shrink-0">
                {filtradosNutri.length} recibo{filtradosNutri.length !== 1 ? 's' : ''}
              </div>
            </div>

            {/* Tabla Desktop + Inspector SPEI Lateral / Tarjetas Móviles */}
            <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
              <div className="lg:col-span-8 min-w-0 bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
                {loading ? (
                  <div className="p-6"><ListSkeleton rows={4} /></div>
                ) : (
                  <>
                    {/* Vista Desktop (Tabla) */}
                    <div className="overflow-x-auto hidden md:block">
                      <table className="w-full text-left border-collapse min-w-[660px]">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider">Fecha / Hora</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider">Especialista</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-center">Vigencia Hasta</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-right">Monto</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-center">Estado</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-center">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {filtradosNutri.length === 0 ? (
                            <tr>
                              <td colSpan="6" className="py-12 text-center text-[#6B7A8D] text-sm">
                                No se encontraron recibos de nutriólogos en esta vista.
                              </td>
                            </tr>
                          ) : paginatedNutri.map((r) => {
                            const nutri = nutriologos[r.nutriologo_id];
                            const inspectedNutri = (selectedReceiptKey?.startsWith("nutri:")
                              ? paginatedNutri.find(x => `nutri:${x.id}` === selectedReceiptKey)
                              : null) || paginatedNutri[0];
                            const isInspected = inspectedNutri?.id === r.id;
                            return (
                              <tr
                                key={r.id}
                                onClick={() => setSelectedReceiptKey(`nutri:${r.id}`)}
                                className={`transition-colors lg:cursor-pointer ${
                                  isInspected ? "bg-[var(--brand-primary)]/5" : "hover:bg-[#F8FAFC]/70"
                                }`}
                              >
                                <td className="py-3.5 px-5 text-sm text-[#0B1929]">
                                  <span className="font-semibold block">{new Date(r.created_at).toLocaleDateString('es-MX')}</span>
                                  <span className="text-xs text-[#6B7A8D]">{new Date(r.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
                                </td>
                                <td className="py-3.5 px-5">
                                  <div className="font-bold text-[#0B1929]">{nutri?.nombre || "Nutriólogo"}</div>
                                  <div className="text-xs text-[#6B7A8D] flex items-center gap-1.5 flex-wrap">
                                    {nutri?.email && <span>{nutri.email}</span>}
                                    {nutri?.creado_por && (
                                      <span className="text-[11px] text-indigo-600 bg-indigo-50 px-1.5 py-0.2 rounded font-medium">
                                        Por: {nutri.creado_por}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3.5 px-5 text-sm text-center font-medium text-[#475569]">
                                  <div>
                                    {r.fecha_corte_mes ? new Date(r.fecha_corte_mes.includes("T") ? r.fecha_corte_mes : `${r.fecha_corte_mes}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
                                  </div>
                                  <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    inferReceiptPeriod(r) === "anual"
                                      ? "bg-indigo-50 text-indigo-700 border border-indigo-200/80"
                                      : "bg-slate-100 text-slate-600"
                                  }`}>
                                    {inferReceiptPeriod(r) === "anual" ? "Anual" : "Mensual"}
                                  </span>
                                </td>
                                <td className="py-3.5 px-5 font-black text-emerald-600 text-right text-base">
                                  ${Number(r.monto ?? r.monto_pagado ?? 0).toFixed(2)}
                                </td>
                                <td className="py-3.5 px-5 text-center">
                                  <div className="flex justify-center">
                                    <StatusBadge s={r.estado} />
                                  </div>
                                </td>
                                <td className="py-3.5 px-5 text-center">
                                  <div className="flex items-center justify-center">
                                    <ActionMenu
                                      title={nutri?.nombre || "Recibo SPEI"}
                                      size="sm"
                                      variant="ghost"
                                      buttonLabel="Acciones del recibo"
                                      items={[
                                        {
                                          id: "view",
                                          label: "Ampliar comprobante",
                                          icon: <Eye size={15} />,
                                          hidden: !r.comprobante_url,
                                          onClick: () => setModalImg(r.comprobante_url),
                                        },
                                        {
                                          id: "approve",
                                          label: "Aprobar pago",
                                          icon: <CheckCircle2 size={15} />,
                                          hidden: r.estado !== "pendiente",
                                          onClick: () => requestEstadoConfirm(r, "aprobado"),
                                        },
                                        {
                                          id: "reject",
                                          label: "Rechazar pago",
                                          icon: <XCircle size={15} />,
                                          danger: true,
                                          hidden: r.estado !== "pendiente",
                                          onClick: () => requestEstadoConfirm(r, "rechazado"),
                                        },
                                      ]}
                                    />
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Vista Móvil (Tarjetas Homologadas) */}
                  <div className="md:hidden flex flex-col divide-y divide-gray-100">
                    {filtradosNutri.length === 0 ? (
                      <div className="py-10 text-center text-[#6B7A8D] text-sm">
                        No se encontraron recibos de nutriólogos.
                      </div>
                    ) : paginatedNutri.map((r) => {
                      const nutri = nutriologos[r.nutriologo_id];
                      return (
                        <div key={r.id} className="p-4 flex flex-col gap-2.5 hover:bg-[#F8FAFC]/50 transition-colors">
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <div className="font-bold text-[#0B1929] text-sm">
                                {nutri?.nombre || "Nutriólogo"}
                              </div>
                              {nutri?.creado_por && (
                                <div className="text-[11px] text-indigo-600 font-medium">
                                  Invitado por: {nutri.creado_por}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              <span className="font-black text-emerald-600 text-sm">
                                ${Number(r.monto ?? r.monto_pagado ?? 0).toFixed(2)}
                              </span>
                              <StatusBadge s={r.estado} />
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-xs text-[#6B7A8D] pt-1">
                            <div>
                              <span>{new Date(r.created_at).toLocaleDateString('es-MX')}</span> · <span>{new Date(r.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                            <div className="font-medium text-[#475569] flex items-center gap-1.5">
                              <span>
                                {r.fecha_corte_mes ? new Date(r.fecha_corte_mes.includes("T") ? r.fecha_corte_mes : `${r.fecha_corte_mes}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                inferReceiptPeriod(r) === "anual" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"
                              }`}>
                                {inferReceiptPeriod(r) === "anual" ? "Anual" : "Mensual"}
                              </span>
                            </div>
                          </div>

                          {(r.comprobante_url || r.estado === "pendiente") && (
                            <div className="flex items-center justify-end gap-2 pt-2 flux-hairline-t mt-1">
                              {r.comprobante_url && (
                                <button
                                  type="button"
                                  onClick={() => setModalImg(r.comprobante_url)}
                                  className="flex-1 h-9 px-3 text-xs font-semibold text-[#0B1929] bg-[#F3F6FA] hover:bg-[#E8EEF6] rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Eye size={14} className="text-[var(--brand-primary)]" /> Ver Comprobante
                                </button>
                              )}
                              {r.estado === "pendiente" && (
                                <ActionMenu
                                  title={nutri?.nombre || "Recibo SPEI"}
                                  size="md"
                                  variant="subtle"
                                  buttonLabel="Validar recibo"
                                  items={[
                                    {
                                      id: "approve",
                                      label: "Aprobar pago",
                                      icon: <CheckCircle2 size={15} />,
                                      onClick: () => requestEstadoConfirm(r, "aprobado"),
                                    },
                                    {
                                      id: "reject",
                                      label: "Rechazar pago",
                                      icon: <XCircle size={15} />,
                                      danger: true,
                                      onClick: () => requestEstadoConfirm(r, "rechazado"),
                                    },
                                  ]}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              </div>

              {/* Inspector SPEI Desktop (Nutriólogos) */}
              {(() => {
                const inspected = (selectedReceiptKey?.startsWith("nutri:")
                  ? paginatedNutri.find(x => `nutri:${x.id}` === selectedReceiptKey)
                  : null) || paginatedNutri[0];
                if (!inspected) {
                  return (
                    <div className="hidden lg:flex lg:col-span-4 bg-white rounded-2xl border border-dashed border-[#CBD5E1] p-6 flex-col items-center justify-center text-center text-xs text-[#6B7A8D] min-h-[260px]">
                      Selecciona o filtra un recibo para inspeccionar su comprobante SPEI.
                    </div>
                  );
                }
                const nutri = nutriologos[inspected.nutriologo_id];
                const isPdf = inspected.comprobante_url && /\.pdf($|\?)/i.test(inspected.comprobante_url);
                return (
                  <div className="hidden lg:flex lg:col-span-4 lg:sticky lg:top-6 flex-col bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
                    <div className="px-4 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase tracking-widest text-[#6B7A8D]">Inspector SPEI</p>
                        <h3 className="text-sm font-bold text-[#0B1929] truncate">{nutri?.nombre || "Nutriólogo"}</h3>
                      </div>
                      <StatusBadge s={inspected.estado} />
                    </div>
                    <div className="p-4 space-y-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-emerald-600">
                          ${Number(inspected.monto ?? inspected.monto_pagado ?? 0).toFixed(2)}
                        </span>
                        <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {inferReceiptPeriod(inspected) === "anual" ? "Plan Anual" : "Plan Mensual"}
                        </span>
                      </div>
                      {nutri?.creado_por && (
                        <div className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-3 py-1.5 rounded-xl font-semibold">
                          Invitado por: {nutri.creado_por}
                        </div>
                      )}
                      {inspected.comprobante_url ? (
                        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
                          {isPdf ? (
                            <iframe
                              src={inspected.comprobante_url}
                              title="Comprobante SPEI PDF"
                              className="w-full h-[260px] bg-white"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => setModalImg(inspected.comprobante_url)}
                              className="w-full block cursor-zoom-in group relative bg-white"
                              title="Clic para ampliar"
                            >
                              <img
                                src={inspected.comprobante_url}
                                alt="Comprobante SPEI"
                                className="w-full max-h-[260px] object-contain mx-auto"
                              />
                              <span className="absolute bottom-2 right-2 px-2 py-1 rounded-lg bg-[#0B1929]/75 text-white text-[10px] font-bold opacity-0 group-hover:opacity-100 transition-opacity">
                                Ampliar
                              </span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#6B7A8D]">
                          Sin archivo de comprobante adjunto.
                        </div>
                      )}
                      {inspected.estado === "pendiente" && (
                        <div className="flex items-center gap-2 pt-2 border-t border-[#F0F4FA]">
                          <button
                            type="button"
                            onClick={() => requestEstadoConfirm(inspected, "aprobado")}
                            className="flex-1 h-10 bg-[#10B981] hover:bg-[#059669] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <CheckCircle2 size={15} /> Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => requestEstadoConfirm(inspected, "rechazado")}
                            className="h-10 px-4 bg-white border border-[#E2E8F0] hover:bg-red-50 hover:text-red-600 text-[#6B7A8D] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <XCircle size={15} /> Rechazar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* PESTAÑA 2: ATLETAS INDEPENDIENTES                                     */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === "atletas" && (
          <div className="space-y-4">
            {/* Banner de Total Conciliado Atletas (compacto en móvil) */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] px-4 py-3 md:p-5 flex items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-blue-50 text-[var(--brand-primary)] flex items-center justify-center shrink-0 border border-blue-100">
                  <Dumbbell size={18} className="md:w-5 md:h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] md:text-xs font-bold text-[#6B7A8D] uppercase tracking-wider truncate">
                    Cobrado Atletas {filtroMesCivil !== "todos" ? `(${formatMes(filtroMesCivil)})` : "(Histórico)"}
                  </div>
                  <div className="text-lg md:text-2xl font-black text-[#0B1929] leading-tight">
                    ${totalCivilCobrado.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-[#6B7A8D]">MXN</span>
                  </div>
                </div>
              </div>

              <div className="text-[11px] md:text-xs text-[#6B7A8D] font-semibold shrink-0">
                {filtradosCivil.length} recibo{filtradosCivil.length !== 1 ? 's' : ''}
              </div>
            </div>

            {/* Tabla Desktop + Inspector Lateral / Tarjetas Móviles */}
            <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
              <div className="lg:col-span-8 min-w-0 bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
                {loadingCivil ? (
                  <div className="p-6"><ListSkeleton rows={4} /></div>
                ) : (
                  <>
                    {/* Vista Desktop (Tabla) */}
                    <div className="overflow-x-auto hidden md:block">
                      <table className="w-full text-left border-collapse min-w-[660px]">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider">Fecha / Hora</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider">Atleta</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-center">Vigencia Hasta</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-right">Monto</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-center">Estado</th>
                            <th className="py-3 px-5 text-xs font-bold text-[#6B7A8D] uppercase tracking-wider text-center">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {filtradosCivil.length === 0 ? (
                            <tr>
                              <td colSpan="6" className="py-12 text-center text-[#6B7A8D] text-sm">
                                {recibosCivil.length === 0 ? "Aún no hay comprobantes de atletas independientes." : "No hay recibos en esta categoría."}
                              </td>
                            </tr>
                          ) : paginatedCivil.map((r) => {
                            const cli = clientesCivil[r.cliente_id];
                            const inspectedCivil = (selectedReceiptKey?.startsWith("civil:")
                              ? paginatedCivil.find(x => `civil:${x.id}` === selectedReceiptKey)
                              : null) || paginatedCivil[0];
                            const isInspected = inspectedCivil?.id === r.id;
                            return (
                              <tr
                                key={r.id}
                                onClick={() => setSelectedReceiptKey(`civil:${r.id}`)}
                                className={`transition-colors lg:cursor-pointer ${
                                  isInspected ? "bg-[var(--brand-primary)]/5" : "hover:bg-[#F8FAFC]/70"
                                }`}
                              >
                                <td className="py-3.5 px-5 text-sm text-[#0B1929]">
                                  <span className="font-semibold block">{new Date(r.created_at).toLocaleDateString('es-MX')}</span>
                                  <span className="text-xs text-[#6B7A8D]">{new Date(r.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
                                </td>
                                <td className="py-3.5 px-5">
                                  <div className="font-bold text-[#0B1929]">{cli?.nombre || "Atleta Independiente"}</div>
                                  <div className="text-xs text-[#6B7A8D]">{cli?.email || "Sin email"}</div>
                                </td>
                                <td className="py-3.5 px-5 text-sm text-center font-medium text-[#475569]">
                                  <div>
                                    {r.fecha_corte_mes ? new Date(r.fecha_corte_mes.includes("T") ? r.fecha_corte_mes : `${r.fecha_corte_mes}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
                                  </div>
                                  <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    inferReceiptPeriod(r) === "anual"
                                      ? "bg-indigo-50 text-indigo-700 border border-indigo-200/80"
                                      : "bg-slate-100 text-slate-600"
                                  }`}>
                                    {inferReceiptPeriod(r) === "anual" ? "Anual" : "Mensual"}
                                  </span>
                                </td>
                                <td className="py-3.5 px-5 font-black text-emerald-600 text-right text-base">
                                  ${Number(r.monto ?? r.monto_pagado ?? 0).toFixed(2)}
                                </td>
                                <td className="py-3.5 px-5 text-center">
                                  <div className="flex justify-center">
                                    <StatusBadge s={r.estado} />
                                  </div>
                                </td>
                                <td className="py-3.5 px-5 text-center">
                                  <div className="flex items-center justify-center">
                                    <ActionMenu
                                      title={cli?.nombre || "Recibo Atleta"}
                                      size="sm"
                                      variant="ghost"
                                      buttonLabel="Acciones del recibo"
                                      items={[
                                        {
                                          id: "view",
                                          label: "Ampliar comprobante",
                                          icon: <Eye size={15} />,
                                          hidden: !r.comprobante_url,
                                          onClick: () => setModalImg(r.comprobante_url),
                                        },
                                        {
                                          id: "approve",
                                          label: "Aprobar pago",
                                          icon: <CheckCircle2 size={15} />,
                                          hidden: r.estado !== "pendiente",
                                          onClick: () => requestEstadoCivilConfirm(r, "aprobado"),
                                        },
                                        {
                                          id: "reject",
                                          label: "Rechazar pago",
                                          icon: <XCircle size={15} />,
                                          danger: true,
                                          hidden: r.estado !== "pendiente",
                                          onClick: () => requestEstadoCivilConfirm(r, "rechazado"),
                                        },
                                      ]}
                                    />
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Vista Móvil (Tarjetas Homologadas) */}
                  <div className="md:hidden flex flex-col divide-y divide-gray-100">
                    {filtradosCivil.length === 0 ? (
                      <div className="py-10 text-center text-[#6B7A8D] text-sm">
                        {recibosCivil.length === 0 ? "Aún no hay comprobantes de atletas independientes." : "No hay recibos en esta categoría."}
                      </div>
                    ) : paginatedCivil.map((r) => {
                      const cli = clientesCivil[r.cliente_id];
                      return (
                        <div key={r.id} className="p-4 flex flex-col gap-2.5 hover:bg-[#F8FAFC]/50 transition-colors">
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <div className="font-bold text-[#0B1929] text-sm">
                                {cli?.nombre || "Atleta Independiente"}
                              </div>
                              <div className="text-[11px] text-[var(--brand-primary)] font-medium">
                                Plan Premium Independiente
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              <span className="font-black text-emerald-600 text-sm">
                                ${Number(r.monto ?? r.monto_pagado ?? 0).toFixed(2)}
                              </span>
                              <StatusBadge s={r.estado} />
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-xs text-[#6B7A8D] pt-1">
                            <div>
                              <span>{new Date(r.created_at).toLocaleDateString('es-MX')}</span> · <span>{new Date(r.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                            <div className="font-medium text-[#475569] flex items-center gap-1.5">
                              <span>
                                {r.fecha_corte_mes ? new Date(r.fecha_corte_mes.includes("T") ? r.fecha_corte_mes : `${r.fecha_corte_mes}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                inferReceiptPeriod(r) === "anual" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"
                              }`}>
                                {inferReceiptPeriod(r) === "anual" ? "Anual" : "Mensual"}
                              </span>
                            </div>
                          </div>

                          {(r.comprobante_url || r.estado === "pendiente") && (
                            <div className="flex items-center justify-end gap-2 pt-2 flux-hairline-t mt-1">
                              {r.comprobante_url && (
                                <button
                                  type="button"
                                  onClick={() => setModalImg(r.comprobante_url)}
                                  className="flex-1 h-9 px-3 text-xs font-semibold text-[#0B1929] bg-[#F3F6FA] hover:bg-[#E8EEF6] rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Eye size={14} className="text-[var(--brand-primary)]" /> Ver Comprobante
                                </button>
                              )}
                              {r.estado === "pendiente" && (
                                <ActionMenu
                                  title={cli?.nombre || "Recibo Atleta"}
                                  size="md"
                                  variant="subtle"
                                  buttonLabel="Validar recibo"
                                  items={[
                                    {
                                      id: "approve",
                                      label: "Aprobar pago",
                                      icon: <CheckCircle2 size={15} />,
                                      onClick: () => requestEstadoCivilConfirm(r, "aprobado"),
                                    },
                                    {
                                      id: "reject",
                                      label: "Rechazar pago",
                                      icon: <XCircle size={15} />,
                                      danger: true,
                                      onClick: () => requestEstadoCivilConfirm(r, "rechazado"),
                                    },
                                  ]}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              </div>

              {/* Inspector SPEI Desktop (Atletas Independientes) */}
              {(() => {
                const inspected = (selectedReceiptKey?.startsWith("civil:")
                  ? paginatedCivil.find(x => `civil:${x.id}` === selectedReceiptKey)
                  : null) || paginatedCivil[0];
                if (!inspected) {
                  return (
                    <div className="hidden lg:flex lg:col-span-4 bg-white rounded-2xl border border-dashed border-[#CBD5E1] p-6 flex-col items-center justify-center text-center text-xs text-[#6B7A8D] min-h-[260px]">
                      Selecciona un recibo para inspeccionar su comprobante.
                    </div>
                  );
                }
                const cli = clientesCivil[inspected.cliente_id];
                const isPdf = inspected.comprobante_url && /\.pdf($|\?)/i.test(inspected.comprobante_url);
                return (
                  <div className="hidden lg:flex lg:col-span-4 lg:sticky lg:top-6 flex-col bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
                    <div className="px-4 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase tracking-widest text-[#6B7A8D]">Inspector Atleta</p>
                        <h3 className="text-sm font-bold text-[#0B1929] truncate">{cli?.nombre || "Atleta Independiente"}</h3>
                      </div>
                      <StatusBadge s={inspected.estado} />
                    </div>
                    <div className="p-4 space-y-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-emerald-600">
                          ${Number(inspected.monto ?? inspected.monto_pagado ?? 0).toFixed(2)}
                        </span>
                        <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {inferReceiptPeriod(inspected) === "anual" ? "Plan Anual" : "Plan Mensual"}
                        </span>
                      </div>
                      {inspected.comprobante_url ? (
                        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
                          {isPdf ? (
                            <iframe
                              src={inspected.comprobante_url}
                              title="Comprobante PDF"
                              className="w-full h-[260px] bg-white"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => setModalImg(inspected.comprobante_url)}
                              className="w-full block cursor-zoom-in group relative bg-white"
                              title="Clic para ampliar"
                            >
                              <img
                                src={inspected.comprobante_url}
                                alt="Comprobante"
                                className="w-full max-h-[260px] object-contain mx-auto"
                              />
                              <span className="absolute bottom-2 right-2 px-2 py-1 rounded-lg bg-[#0B1929]/75 text-white text-[10px] font-bold opacity-0 group-hover:opacity-100 transition-opacity">
                                Ampliar
                              </span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#6B7A8D]">
                          Pago registrado sin comprobante adjunto.
                        </div>
                      )}
                      {inspected.estado === "pendiente" && (
                        <div className="flex items-center gap-2 pt-2 border-t border-[#F0F4FA]">
                          <button
                            type="button"
                            onClick={() => requestEstadoCivilConfirm(inspected, "aprobado")}
                            className="flex-1 h-10 bg-[#10B981] hover:bg-[#059669] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <CheckCircle2 size={15} /> Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => requestEstadoCivilConfirm(inspected, "rechazado")}
                            className="h-10 px-4 bg-white border border-[#E2E8F0] hover:bg-red-50 hover:text-red-600 text-[#6B7A8D] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <XCircle size={15} /> Rechazar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* ── Barra de Paginación Numerada (24 recibos por página) ── */}
        {activeTab !== "tarifas" && totalPages > 1 && (
          <div className="mt-5 pt-4 border-t border-[#E2E8F0]/80 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#6B7A8D]">
              Mostrando <strong className="text-[#0B1929]">{pageStartIdx + 1}–{pageEndIdx}</strong> de{" "}
              <strong className="text-[#0B1929]">{activeListLen}</strong>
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

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* PESTAÑA 3: CONFIGURACIÓN DE TARIFAS Y PLANES                          */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {activeTab === "tarifas" && (
          <div className="space-y-4 animate-in fade-in">
            <div className="flux-card rounded-2xl p-4 md:p-6 space-y-5">
              <div>
                <h2 className="text-base md:text-lg font-bold text-[#0B1929] flex items-center gap-2" style={{ fontFamily: "DM Sans" }}>
                  <Settings size={18} className="text-[var(--brand-primary)] shrink-0" />
                  Costos por Perfil y Tarifas
                </h2>
                <p className="text-xs md:text-sm text-[#6B7A8D] mt-1">
                  Define los precios oficiales para Nutriólogos por nivel de pacientes, estudiantes y atletas independientes.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. Perfil Nutriólogo */}
                <div className="bg-[#F7F9FC] p-4 rounded-xl border border-[rgba(15,23,42,0.06)] space-y-3">
                  <div className="flex items-center justify-between gap-2 flux-hairline-b pb-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#0B1929]">1. Nutriólogos (30 días)</span>
                    <span className="text-[11px] font-semibold text-emerald-700">Por nivel</span>
                  </div>
                  <div className="space-y-3">
                    {/* Nivel 1 */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <label className="text-xs font-bold text-[#0B1929]">Nivel 1 (1 a</label>
                        <input
                          type="number"
                          min="1"
                          value={ratesForm.tier1_max}
                          onChange={e => setRatesForm(p => ({ ...p, tier1_max: e.target.value }))}
                          className="w-14 bg-white border border-[#E2E8F0] rounded-lg px-2 py-1 text-xs font-bold text-[#0B1929] text-center outline-none focus:border-[var(--brand-primary)]"
                          title="Máximo de pacientes activos para Nivel 1"
                        />
                        <span className="text-xs font-semibold text-[#475569]">pac.)</span>
                      </div>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-xs font-bold text-[#6B7A8D]">$</span>
                        <input
                          type="number"
                          min="0"
                          value={ratesForm.nutri_tier1}
                          onChange={e => setRatesForm(p => ({ ...p, nutri_tier1: e.target.value }))}
                          className="w-24 bg-white border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-sm font-bold text-[#0B1929] text-right outline-none focus:border-[var(--brand-primary)]"
                        />
                        <span className="text-[11px] text-[#6B7A8D]">MXN</span>
                      </div>
                    </div>

                    {/* Nivel 2 */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <label className="text-xs font-bold text-[#0B1929]">
                          Nivel 2 ({(Number(ratesForm.tier1_max) || 20) + 1} a
                        </label>
                        <input
                          type="number"
                          min={(Number(ratesForm.tier1_max) || 20) + 1}
                          value={ratesForm.tier2_max}
                          onChange={e => setRatesForm(p => ({ ...p, tier2_max: e.target.value }))}
                          className="w-14 bg-white border border-[#E2E8F0] rounded-lg px-2 py-1 text-xs font-bold text-[#0B1929] text-center outline-none focus:border-[var(--brand-primary)]"
                          title="Máximo de pacientes activos para Nivel 2"
                        />
                        <span className="text-xs font-semibold text-[#475569]">pac.)</span>
                      </div>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-xs font-bold text-[#6B7A8D]">$</span>
                        <input
                          type="number"
                          min="0"
                          value={ratesForm.nutri_tier2}
                          onChange={e => setRatesForm(p => ({ ...p, nutri_tier2: e.target.value }))}
                          className="w-24 bg-white border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-sm font-bold text-[#0B1929] text-right outline-none focus:border-[var(--brand-primary)]"
                        />
                        <span className="text-[11px] text-[#6B7A8D]">MXN</span>
                      </div>
                    </div>

                    {/* Nivel 3 */}
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-xs font-bold text-[#0B1929]">
                        Nivel 3 ({(Number(ratesForm.tier2_max) || 40) + 1}+ pac. Ilimitado)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[#6B7A8D]">$</span>
                        <input
                          type="number"
                          min="0"
                          value={ratesForm.nutri_tier3}
                          onChange={e => setRatesForm(p => ({ ...p, nutri_tier3: e.target.value }))}
                          className="w-24 bg-white border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-sm font-bold text-[#0B1929] text-right outline-none focus:border-[var(--brand-primary)]"
                        />
                        <span className="text-[11px] text-[#6B7A8D]">MXN</span>
                      </div>
                    </div>

                    {/* Nutriólogo Estudiante */}
                    <div className="pt-3 border-t border-gray-200/70 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="block text-xs font-bold text-amber-700">Nutriólogo Estudiante</label>
                        <div className="flex items-center gap-1 mt-1">
                          <span className="text-[10px] text-[#6B7A8D]">Hasta</span>
                          <input
                            type="number"
                            min="1"
                            value={ratesForm.estudiante_max}
                            onChange={e => setRatesForm(p => ({ ...p, estudiante_max: e.target.value }))}
                            className="w-12 bg-white border border-[#E2E8F0] rounded-md px-1.5 py-0.5 text-[11px] font-bold text-[#0B1929] text-center outline-none focus:border-[var(--brand-primary)]"
                          />
                          <span className="text-[10px] text-[#6B7A8D]">pac. activos (30 días)</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-xs font-bold text-[#6B7A8D]">$</span>
                        <input
                          type="number"
                          min="0"
                          value={ratesForm.nutri_estudiante}
                          onChange={e => setRatesForm(p => ({ ...p, nutri_estudiante: e.target.value }))}
                          className="w-24 bg-white border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-sm font-bold text-[#0B1929] text-right outline-none focus:border-[var(--brand-primary)]"
                        />
                        <span className="text-[11px] text-[#6B7A8D]">MXN</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Perfil Atleta Independiente */}
                <div className="bg-[#F8FAFC] p-4.5 rounded-xl border border-[#E2E8F0] space-y-3.5 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-gray-200/70 pb-2.5">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B1929]">2. Atleta Independiente</span>
                      <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">Planes</span>
                    </div>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <label className="text-xs font-semibold text-[#475569]">Plan Estándar (Freemium)</label>
                        <span className="text-xs font-bold text-[#475569] bg-white border border-[#E2E8F0] px-3 py-1.5 rounded-lg">$0 MXN (Gratis)</span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <label className="text-xs font-semibold text-[#475569]">Plan Premium (30 días)</label>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-[#6B7A8D]">$</span>
                          <input
                            type="number"
                            min="0"
                            value={ratesForm.civil_premium}
                            onChange={e => setRatesForm(p => ({ ...p, civil_premium: e.target.value }))}
                            className="w-24 bg-white border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-sm font-bold text-[#0B1929] text-right outline-none focus:border-[var(--brand-primary)]"
                          />
                          <span className="text-[11px] text-[#6B7A8D]">MXN</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-[#6B7A8D] bg-white p-3 rounded-lg border border-[#E2E8F0] leading-relaxed">
                    Los atletas independientes pagan su suscripción mensual directamente a la cuenta del Superadmin.
                  </p>
                </div>
              </div>

              {/* 3. Suscripción Anual (Meses de Regalo) */}
              <div className="bg-[#F8FAFC] p-4.5 rounded-xl border border-[#E2E8F0] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-200/70 pb-3">
                  <div>
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B1929] flex items-center gap-1.5">
                      <Calendar size={15} className="text-indigo-600" />
                      <span>3. Plan Anual (365 días · Meses de Regalo)</span>
                    </span>
                    <p className="text-[11px] text-[#6B7A8D] mt-0.5">
                      Permite pagar 12 meses continuos en una sola exhibición o domiciliación anual con descuento automático (por defecto: paga 10 meses y recibe 2 gratis).
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setRatesForm(p => ({ ...p, anual_activo: !p.anual_activo }))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 flex items-center gap-1.5 ${
                      ratesForm.anual_activo
                        ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                        : "bg-white text-[#6B7A8D] border-[#E2E8F0]"
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${ratesForm.anual_activo ? "bg-indigo-600" : "bg-gray-300"}`} />
                    <span>{ratesForm.anual_activo ? "Pago Anual Activo" : "Pago Anual Oculto"}</span>
                  </button>
                </div>

                {ratesForm.anual_activo && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-[#E2E8F0]">
                      <div>
                        <span className="text-xs font-bold text-[#0B1929] block">Meses cobrados por cada año (12 meses)</span>
                        <span className="text-[11px] text-[#6B7A8D]">
                          Equivale a{" "}
                          <strong className="text-indigo-700">
                            {getFreeMonthsCount(ratesForm)} {getFreeMonthsCount(ratesForm) === 1 ? "mes gratis" : "meses gratis"} ({getAnnualDiscountPct(ratesForm)}% dto.)
                          </strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max="12"
                          step="1"
                          value={ratesForm.meses_anual}
                          onChange={e => setRatesForm(p => ({ ...p, meses_anual: e.target.value }))}
                          className="w-20 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg px-2.5 py-1.5 text-sm font-black text-[#0B1929] text-center outline-none focus:border-indigo-500"
                        />
                        <span className="text-xs font-semibold text-[#6B7A8D]">meses / año</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                      {[
                        { label: "Nivel 1", monthly: ratesForm.nutri_tier1 },
                        { label: "Nivel 2", monthly: ratesForm.nutri_tier2 },
                        { label: "Nivel 3", monthly: ratesForm.nutri_tier3 },
                        { label: "Estudiante", monthly: ratesForm.nutri_estudiante },
                        { label: "Atleta Civil", monthly: ratesForm.civil_premium },
                      ].map(item => (
                        <div key={item.label} className="bg-white rounded-xl border border-[#E2E8F0] p-2.5">
                          <span className="text-[10px] font-bold text-[#6B7A8D] uppercase block">{item.label}</span>
                          <span className="text-sm font-black text-indigo-700 block mt-0.5">
                            ${getAnnualPrice(item.monthly, ratesForm).toLocaleString("es-MX")}
                          </span>
                          <span className="text-[10px] text-[#6B7A8D]">MXN / año</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Pasarela de Tarjeta Domiciliada en Portal Web (Estilo Netflix) */}
              <div className="bg-[#F8FAFC] p-4.5 rounded-xl border border-[#E2E8F0] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-200/70 pb-3">
                  <div>
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B1929] flex items-center gap-1.5">
                      <CreditCard size={15} className="text-[var(--brand-primary)]" />
                      <span>4. Tarjeta Domiciliada en Portal Web (Estilo Netflix / Stripe)</span>
                    </span>
                    <p className="text-[11px] text-[#6B7A8D] mt-0.5">
                      Configura los enlaces de suscripción recurrente automática para que los usuarios puedan domiciliar su tarjeta en el portal web además de SPEI.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setRatesForm(p => ({ ...p, domiciliacion_activa: !p.domiciliacion_activa }))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 flex items-center gap-1.5 ${
                      ratesForm.domiciliacion_activa
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-white text-[#6B7A8D] border-[#E2E8F0]"
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${ratesForm.domiciliacion_activa ? "bg-emerald-500" : "bg-gray-300"}`} />
                    <span>{ratesForm.domiciliacion_activa ? "Domiciliación Visible en Web" : "Solo SPEI en Web"}</span>
                  </button>
                </div>

                {ratesForm.domiciliacion_activa && (
                  <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                    <div className="flex items-center gap-2 text-emerald-800 font-bold text-xs">
                      <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                      <span>Pasarela Stripe Conectada por API (Modo Dinámico Activo)</span>
                    </div>
                    <p className="text-[11px] text-emerald-900/80 leading-relaxed">
                      Los cobros con tarjeta domiciliada (Estilo Netflix), upgrades a mitad de mes y atletas independientes se calculan y cobran en tiempo real leyendo directamente las tarifas y límites de las secciones 1 y 2 superiores. No requieres crear ni pegar enlaces manuales.
                    </p>
                    <div className="flex items-center gap-3 pt-1 text-[10px] text-emerald-700 font-semibold">
                      <span>• Domiciliación mensual (30d) o anual (365d)</span>
                      <span>• Upgrades prorrateados en línea</span>
                      <span>• Conciliación y desbloqueo inmediato</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Acciones de Guardado */}
              <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4 pt-4 border-t border-[#E2E8F0]">
                <div className="text-xs text-[#6B7A8D] space-y-1">
                  <p>
                    🔒 <strong>Programar ({getNextCutoffDateStr()}):</strong> Entrará en vigor el próximo día de corte, protegiendo adeudos en proceso.
                  </p>
                  <p>
                    ⚡ <strong>Aplicar Inmediatamente Hoy:</strong> Actualiza la tarifa base desde hoy mismo para nuevos cobros y validaciones.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => handleSaveRates(false)}
                    disabled={savingRates}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-white border border-[#CBD5E1] hover:bg-gray-50 text-[#0B1929] transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>{savingRates ? "Guardando..." : `Programar (${getNextCutoffDateStr()})`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveRates(true)}
                    disabled={savingRates}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 transition-opacity shadow-sm cursor-pointer"
                  >
                    <Zap size={14} />
                    <span>{savingRates ? "Aplicando..." : "Aplicar Inmediatamente Hoy"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* ── MODAL COMPROBANTE DE PAGO ── */}
      {modalImg && (
        <div className="fixed inset-0 z-[100] bg-[#0B1929]/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-[#E2E8F0] flex justify-between items-center bg-[#F8FAFC]">
              <h3 className="font-bold text-[#0B1929] text-sm md:text-base flex items-center gap-2">
                <Eye size={18} className="text-[var(--brand-primary)]" />
                Comprobante de Pago
              </h3>
              <button 
                onClick={() => setModalImg(null)} 
                className="text-[#6B7A8D] hover:bg-gray-200 p-1 rounded-lg transition-colors cursor-pointer"
                title="Cerrar"
              >
                <X size={20} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto bg-gray-100 flex-1 flex flex-col justify-center items-center min-h-[300px] gap-3">
              {/\.pdf($|\?)/i.test(modalImg) ? (
                <>
                  <iframe
                    src={modalImg}
                    title="Comprobante PDF"
                    className="w-full h-[65vh] rounded-xl shadow-sm border border-gray-200 bg-white"
                  />
                  <a
                    href={modalImg}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 bg-[#0B1929] hover:bg-[#1E2D3D] text-white text-xs font-bold rounded-xl transition-colors"
                  >
                    Abrir PDF en pestaña nueva
                  </a>
                </>
              ) : (
                <img 
                  src={modalImg} 
                  alt="Comprobante" 
                  className="max-w-full max-h-[70vh] rounded-xl shadow-sm border border-gray-200 object-contain" 
                />
              )}
            </div>
          </div>
        </div>
      )}
      <ConfirmModal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={confirmAction?.onConfirm}
        title={confirmAction?.title}
        description={confirmAction?.description}
        confirmText={confirmAction?.confirmText || "Confirmar"}
        cancelText="Cancelar"
        danger={confirmAction?.danger ?? false}
        icon={confirmAction?.icon || "alert"}
      />
    </div>
  );
}

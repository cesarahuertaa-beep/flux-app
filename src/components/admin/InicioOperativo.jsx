import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  Users,
  CalendarDays,
  UserCheck,
  Banknote,
  Folder,
  ShoppingBag,
  UsersRound,
  Bookmark,
  Activity,
  UtensilsCrossed,
  Dumbbell,
  Camera,
  Settings,
  ArrowLeftRight,
  Plus,
  MessageCircle,
  Clock,
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Footprints,
  Check,
  X,
  CreditCard,
} from "lucide-react";
import { dbPeek, dbGet, dbPatch, dbPost } from "../../lib/supabase";
import { CachedImage } from "../../lib/mediaCache";
import { peekClinicalRecord } from "../../lib/clinicalRecord";
import { useStepsTracker } from "../../lib/useStepsTracker";
import { extractCycleStepGoal } from "../../lib/steps";
import { useBackButton } from "../../lib/backButtonHandler";
import { isNativePlayApp } from "../../lib/playBilling";
import RoleSwitcher from "../RoleSwitcher";
import { ActionMenu } from "../ui/ActionMenu";
import { useBrand } from "../BrandContext";
import { formatShortName, getInitials } from "../../utils/helpers";

const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString("es-MX");

const toLocalDateStr = (dateObj = new Date()) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const fmtCitaHora = (iso) => {
  if (!iso) return "--:--";
  try {
    return new Date(iso).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "--:--";
  }
};

const fmtCitaDiaCorto = (iso) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
  } catch {
    return "";
  }
};

export default function InicioOperativo({
  profileId,
  clinicOwnerId,
  myProfile,
  session,
  role,
  isSuperadmin = false,
  staffModules = [],
  staffHasPasos = true,
  mobilePrimaryTabIds = [],
  clientes = [],
  getPatientRetention,
  buildWhatsAppMessage,
  getWhatsAppUrl,
  onOpenWaSheet,
  onNewClient,
  onNavigateTab,
  onOpenAjustes,
  hasMultipleRoles = false,
  multiRoles = [],
  onChangeRole = null,
  personalActiveCycle = null,
  personalServices = { nutricion: true, entrenamiento: true },
  myShadowClient = null,
  setMsg = null,
  isActive = true,
}) {
  const brand = useBrand();
  const isPlayApp = isNativePlayApp();
  const isAdminStaff = role === "staff";
  const isRecepcion = role === "administrativo";

  const canAprobaciones = isSuperadmin || (isAdminStaff && staffModules.includes("aprobaciones"));
  const canPagos = isSuperadmin || (isAdminStaff && staffModules.includes("pagos"));
  const canClientes = isSuperadmin || isRecepcion || (isAdminStaff && staffModules.includes("clientes"));
  const canAgenda = isSuperadmin || isRecepcion || (isAdminStaff && staffModules.includes("agenda"));
  const canPlantillas = isSuperadmin || (isAdminStaff && (staffModules.includes("plantillas") || staffModules.includes("clientes")));
  const canEquipo = isSuperadmin || (isAdminStaff && staffModules.includes("equipo"));
  const canBiblioteca = isSuperadmin || (isAdminStaff && staffModules.includes("biblioteca"));
  const canTienda = isSuperadmin || (isAdminStaff && staffModules.includes("tienda"));
  const canMiPlan = isSuperadmin || (isAdminStaff && staffModules.includes("mi_entrenamiento"));
  const allowNutriRole = !isRecepcion && (isSuperadmin || staffModules.includes("nutricion"));
  const allowEntrenoRole = !isRecepcion && (isSuperadmin || staffModules.includes("entrenamiento"));
  const canNutriPersonal = allowNutriRole && personalServices?.nutricion;
  const canEntrenoPersonal = allowEntrenoRole && personalServices?.entrenamiento;
  const canProgresoPersonal = !isRecepcion && (isSuperadmin || staffModules.includes("progreso_atleta"));

  const openPersonalPlanWith = (subtab, planAction = null) => {
    const actionPayload = planAction
      ? { ...planAction, ...(myShadowClient?.id ? { clienteId: myShadowClient.id } : {}) }
      : null;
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
    onNavigateTab?.("mi_entrenamiento");
  };

  const [showRoleModal, setShowRoleModal] = useState(false);
  useBackButton(isActive && showRoleModal, () => setShowRoleModal(false), 50);

  // ── Datos Operativos: Solicitudes & Recibos (Superadmin / Staff autorizado) ──
  const solsQuery = canAprobaciones ? "solicitudes_profesionales?estado=eq.pendiente&order=created_at.desc" : null;
  const recNutriQuery = canPagos ? "recibos_pago?estado=eq.pendiente&order=created_at.desc" : null;
  const recCivilQuery = canPagos ? "recibos_pago_civil?estado=eq.pendiente&order=created_at.desc" : null;

  const [pendingSols, setPendingSols] = useState(() => {
    if (!solsQuery) return [];
    const p = dbPeek(solsQuery);
    return Array.isArray(p) ? p : [];
  });
  const [pendingRecNutri, setPendingRecNutri] = useState(() => {
    if (!recNutriQuery) return [];
    const p = dbPeek(recNutriQuery);
    return Array.isArray(p) ? p : [];
  });
  const [pendingRecCivil, setPendingRecCivil] = useState(() => {
    if (!recCivilQuery) return [];
    const p = dbPeek(recCivilQuery);
    return Array.isArray(p) ? p : [];
  });

  useEffect(() => {
    if (!canAprobaciones && !canPagos) return undefined;
    let cancelled = false;
    const fetchOps = () => {
      if (solsQuery) {
        dbGet(solsQuery)
          .then((r) => { if (!cancelled && Array.isArray(r)) setPendingSols(r); })
          .catch(() => {});
      }
      if (recNutriQuery) {
        dbGet(recNutriQuery)
          .then((r) => { if (!cancelled && Array.isArray(r)) setPendingRecNutri(r); })
          .catch(() => {});
      }
      if (recCivilQuery) {
        dbGet(recCivilQuery)
          .then((r) => { if (!cancelled && Array.isArray(r)) setPendingRecCivil(r); })
          .catch(() => {});
      }
    };
    fetchOps();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const t = ev?.detail?.table;
      if (t && !["solicitudes_profesionales", "recibos_pago", "recibos_pago_civil", "*"].includes(t)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (!cancelled) fetchOps(); }, 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, [canAprobaciones, canPagos, solsQuery, recNutriQuery, recCivilQuery]);

  // ── Datos Recepción: Citas del Consultorio (Administrativo) ──
  const ownerId = clinicOwnerId || profileId;
  const citasQuery = isRecepcion && ownerId
    ? `citas?nutriologo_id=eq.${ownerId}&order=fecha_hora.asc&select=id,cliente_id,fecha_hora,modalidad,estado,duracion_minutos`
    : null;

  const [citas, setCitas] = useState(() => {
    if (!citasQuery) return [];
    const p = dbPeek(citasQuery);
    return Array.isArray(p) ? p : [];
  });
  const [confirmingId, setConfirmingId] = useState(null);

  useEffect(() => {
    if (!citasQuery) return undefined;
    let cancelled = false;
    const fetchCitas = () => {
      dbGet(citasQuery)
        .then((rows) => { if (!cancelled && Array.isArray(rows)) setCitas(rows); })
        .catch(() => {});
    };
    fetchCitas();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const t = ev?.detail?.table;
      if (t && t !== "citas" && t !== "*") return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (!cancelled) fetchCitas(); }, 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, [citasQuery]);

  const personalGoal = useMemo(() => extractCycleStepGoal(personalActiveCycle), [personalActiveCycle]);
  const stepsState = useStepsTracker({
    cliente: !isRecepcion && staffHasPasos ? myShadowClient : null,
    isActive: isActive && !isRecepcion && staffHasPasos,
    pollActive: false,
    autoRequestPermission: false,
    metaPasos: personalGoal,
    isSelfManaged: true,
  });

  const avatarUrl =
    myProfile?.avatar_url || session?.data?.avatar_url || session?.avatar_url || myProfile?.foto_url || null;
  const fullName = myProfile?.nombre || session?.data?.nombre || "Equipo";
  const firstName = String(fullName).trim().split(/\s+/)[0] || "Equipo";
  const roleSubtitle = isSuperadmin
    ? "Superadmin • Plataforma FLUX"
    : isAdminStaff
    ? "Staff FLUX • Operaciones"
    : `${brand?.nombre_marca || myProfile?.nombre_marca || "Consultorio"} • Recepción`;

  const todayFormatted = useMemo(() => {
    const d = new Date();
    const txt = d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" });
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  }, []);

  const todayKey = useMemo(() => toLocalDateStr(new Date()), []);

  const clientsById = useMemo(() => {
    const map = new Map();
    (clientes || []).forEach((c) => {
      if (c?.id) map.set(c.id, c);
    });
    return map;
  }, [clientes]);

  const { citasHoy, citasPendientes } = useMemo(() => {
    if (!isRecepcion) return { citasHoy: [], citasPendientes: [] };
    const hoy = [];
    const pendientes = [];
    const nowStart = new Date();
    nowStart.setHours(0, 0, 0, 0);

    (citas || []).forEach((cita) => {
      if (!cita?.fecha_hora || cita.estado === "cancelada" || cita.estado === "rechazada") return;
      const cDate = new Date(cita.fecha_hora);
      if (Number.isNaN(cDate.getTime())) return;
      if (toLocalDateStr(cDate) === todayKey) hoy.push(cita);
      if (cita.estado === "pendiente" && cDate >= nowStart) pendientes.push(cita);
    });
    hoy.sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));
    pendientes.sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));
    return { citasHoy: hoy, citasPendientes: pendientes };
  }, [isRecepcion, citas, todayKey]);

  const retentionSummary = useMemo(() => {
    let activeCount = 0;
    let alDiaCount = 0;
    let inactivosCount = 0;
    let venciendoCount = 0;
    const queue = [];

    (clientes || []).forEach((c) => {
      if (!c?.activo) return;
      activeCount += 1;
      const ret = typeof getPatientRetention === "function" ? getPatientRetention(c) : {};
      const clinRec = peekClinicalRecord(c.id);
      const isIntakePending = clinRec?.solicitud_activa === "historia_inicial" && !clinRec?.anamnesis_completada;

      if (ret.isAlDia) alDiaCount += 1;
      if (ret.isInactivo) inactivosCount += 1;
      if (ret.isVenciendo) venciendoCount += 1;

      if (ret.isVenciendo || ret.isInactivo || isIntakePending) {
        const score =
          (ret.isVencido ? 400 : 0) +
          (ret.isVenciendo ? 300 - (ret.daysToExpire ?? 0) : 0) +
          (ret.isInactivo ? 200 + (ret.daysInactive ?? 0) : 0) +
          (isIntakePending ? 100 : 0);
        queue.push({ cliente: c, ret, isIntakePending, score });
      }
    });
    queue.sort((a, b) => b.score - a.score);
    return { activeCount, alDiaCount, inactivosCount, venciendoCount, queue: queue.slice(0, 5) };
  }, [clientes, getPatientRetention]);

  const handleConfirmarCita = async (cita) => {
    if (!cita?.id || confirmingId) return;
    setConfirmingId(cita.id);
    try {
      await dbPatch(`citas?id=eq.${cita.id}`, { estado: "confirmada" });
      setCitas((prev) => prev.map((item) => (item.id === cita.id ? { ...item, estado: "confirmada" } : item)));
      const cInfo = clientsById.get(cita.cliente_id);
      if (cInfo?.auth_id) {
        await dbPost(
          "notificaciones",
          {
            profile_id: cInfo.auth_id,
            titulo: "Cita Confirmada",
            mensaje: `Tu especialista ha confirmado tu cita para el ${new Date(cita.fecha_hora).toLocaleDateString("es-ES")}.`,
            tipo: "plan",
            link_url: "agenda",
            entidad_id: cita.id,
          },
          { headers: { Prefer: "return=minimal" } }
        ).catch(() => {});
      }
      if (typeof setMsg === "function") setMsg("✓ Cita confirmada.");
      window.dispatchEvent(new CustomEvent("flux:cache-updated", { detail: { table: "citas" } }));
    } catch (err) {
      if (typeof setMsg === "function") setMsg("❌ " + (err?.message || "No se pudo confirmar"));
    } finally {
      setConfirmingId(null);
    }
  };

  // Accesos directos adaptados estrictamente a los permisos del rol
  const quickTiles = [
    canClientes && {
      id: "clientes",
      label: isRecepcion ? "Pacientes" : "Directorio",
      sub: `${clientes.length} registros`,
      icon: <Users size={18} className="text-[var(--brand-primary)]" />,
      tint: "bg-[var(--brand-primary)]/10",
      onClick: () => onNavigateTab?.("clientes"),
    },
    canAprobaciones && {
      id: "aprobaciones",
      label: "Aprobaciones",
      sub: `${pendingSols.length} pendientes`,
      icon: <UserCheck size={18} className="text-emerald-600" />,
      tint: "bg-emerald-50",
      onClick: () => onNavigateTab?.("aprobaciones"),
    },
    canPagos && {
      id: "pagos",
      label: "Ingresos y Tarifas",
      sub: `${pendingRecNutri.length + pendingRecCivil.length} por validar`,
      icon: <Banknote size={18} className="text-indigo-600" />,
      tint: "bg-indigo-50",
      onClick: () => onNavigateTab?.("pagos"),
    },
    canAgenda && {
      id: "agenda",
      label: "Agenda",
      sub: isRecepcion ? `${citasHoy.length} citas hoy` : "Horarios y citas",
      icon: <CalendarDays size={18} className="text-sky-600" />,
      tint: "bg-sky-50",
      onClick: () => onNavigateTab?.("agenda"),
    },
    canEquipo && {
      id: "equipo",
      label: isSuperadmin ? "Staff y Nómina" : "Mi Equipo",
      sub: "Roles y pagos",
      icon: <UsersRound size={18} className="text-purple-600" />,
      tint: "bg-purple-50",
      onClick: () => onNavigateTab?.("equipo"),
    },
    canTienda && {
      id: "tienda",
      label: "Tienda y Web",
      mobileLabel: "Tienda",
      sub: "Catálogo y web",
      icon: <ShoppingBag size={18} className="text-amber-600" />,
      tint: "bg-amber-50",
      onClick: () => onNavigateTab?.("tienda"),
    },
    canBiblioteca && {
      id: "biblioteca",
      label: "Biblioteca",
      sub: "Ejercicios y SMAE",
      icon: <Folder size={18} className="text-slate-700" />,
      tint: "bg-slate-100",
      onClick: () => onNavigateTab?.("biblioteca"),
    },
    canPlantillas && {
      id: "plantillas",
      label: "Mis Plantillas",
      sub: "Dietas y rutinas",
      icon: <Bookmark size={18} className="text-cyan-600" />,
      tint: "bg-cyan-50",
      onClick: () => onNavigateTab?.("plantillas"),
    },
    {
      id: "ajustes",
      label: "Ajustes",
      sub: !isPlayApp && isSuperadmin ? "Cuenta y SPEI" : "Perfil y rol",
      icon: <Settings size={18} className="text-[#0B1929]" />,
      tint: "bg-slate-100",
      onClick: () => onOpenAjustes?.("cuenta"),
    },
  ].filter(Boolean);

  const mobilePrimarySet = useMemo(() => new Set(mobilePrimaryTabIds || []), [mobilePrimaryTabIds]);
  // En móvil: mostrar SOLO los módulos permitidos que NO están ya fijos en la barra inferior (sin recortar con slice)
  const mobileQuickTiles = quickTiles.filter(
    (tile) => tile.id !== "ajustes" && !mobilePrimarySet.has(tile.id)
  );
  // En escritorio: mantener accesos rápidos sin saturar (máx 6)
  const desktopQuickTiles = quickTiles.slice(0, 6);
  const totalPendingReceipts = pendingRecNutri.length + pendingRecCivil.length;
  const todayStepPct = Math.min(100, Math.round((stepsState.todaySteps / Math.max(1, stepsState.stepGoal || 8000)) * 100));

  return (
    <div className="flex-1 flex flex-col bg-[#F7F9FC]">
      {/* ── CABECERA OPERATIVA (Avatar -> Ajustes + Switcher + CTA) ── */}
      <div className="px-4 md:px-8 pt-3.5 pb-4 md:pt-7 md:pb-5 bg-white flux-hairline-b">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onOpenAjustes?.("cuenta")}
              className="relative shrink-0 group cursor-pointer"
              title="Abrir Ajustes y Cambiar Perfil"
              aria-label="Abrir Ajustes y Cambiar Perfil"
            >
              {avatarUrl ? (
                <CachedImage
                  src={avatarUrl}
                  alt={fullName}
                  className="w-11 h-11 md:w-12 md:h-12 rounded-2xl object-cover border border-[rgba(15,23,42,0.08)] group-hover:border-[var(--brand-primary)] transition-colors"
                  fallback={
                    <div
                      className="w-11 h-11 md:w-12 md:h-12 rounded-2xl flex items-center justify-center text-white font-bold text-sm"
                      style={{ background: "var(--brand-primary)" }}
                    >
                      {getInitials(fullName)}
                    </div>
                  }
                />
              ) : (
                <div
                  className="w-11 h-11 md:w-12 md:h-12 rounded-2xl flex items-center justify-center text-white font-bold text-sm"
                  style={{ background: "var(--brand-primary)" }}
                >
                  {getInitials(fullName)}
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white border border-[rgba(15,23,42,0.1)] shadow-xs flex items-center justify-center text-[#0B1929] group-hover:text-[var(--brand-primary)]">
                <Settings size={10} />
              </span>
            </button>

            <div className="min-w-0">
              <p className="text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase truncate">
                {todayFormatted}
              </p>
              <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate leading-tight" style={{ fontFamily: "DM Sans" }}>
                Hola, {firstName}
              </h1>
              <p className="text-xs text-[#6B7A8D] truncate">{roleSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasMultipleRoles && (
              <button
                type="button"
                onClick={() => setShowRoleModal(true)}
                className="h-[38px] md:h-[42px] px-3 rounded-xl bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Cambiar de perfil"
              >
                <ArrowLeftRight size={14} className="text-[var(--brand-primary)]" />
                <span className="hidden sm:inline">Perfil</span>
              </button>
            )}

            {isRecepcion && (
              <button
                type="button"
                onClick={() => onNewClient?.()}
                className="h-[38px] md:h-[42px] px-3.5 sm:px-4 rounded-xl bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={16} strokeWidth={2.5} />
                <span className="hidden sm:inline">Nuevo Paciente</span>
                <span className="sm:hidden">Nuevo</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── CUERPO PRINCIPAL ── */}
      <div className="px-4 md:px-8 py-4 md:py-7 pb-28 md:pb-10 max-w-6xl mx-auto w-full space-y-5 md:space-y-6">
        {/* Tira de Accesos Rápidos — Móvil: SOLO módulos secundarios no presentes en barra inferior (sin truncar) */}
        {mobileQuickTiles.length > 0 && (
          <div className="md:hidden space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D] px-0.5">
              Más módulos
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {mobileQuickTiles.map((tile, idx) => {
                const spanFull = mobileQuickTiles.length % 2 === 1 && idx === mobileQuickTiles.length - 1;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={tile.onClick}
                    className={`${spanFull ? "col-span-2" : ""} flux-card hover:border-[var(--brand-primary)]/35 rounded-2xl p-3 text-left flex items-center gap-2.5 transition-all cursor-pointer group min-h-[62px]`}
                  >
                    <div className={`w-9 h-9 rounded-xl ${tile.tint} flex items-center justify-center shrink-0`}>
                      {tile.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#0B1929] leading-tight truncate group-hover:text-[var(--brand-primary)] transition-colors">
                        {tile.mobileLabel || tile.label}
                      </p>
                      <p className="text-[10.5px] text-[#6B7A8D] leading-tight truncate mt-0.5">{tile.sub}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Tira de Accesos Rápidos — Escritorio */}
        {desktopQuickTiles.length > 0 && (
          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {desktopQuickTiles.map((tile) => (
              <button
                key={tile.id}
                type="button"
                onClick={tile.onClick}
                className="flux-card hover:border-[var(--brand-primary)]/35 rounded-2xl p-4 text-left flex items-center gap-3 transition-all cursor-pointer group min-h-[64px]"
              >
                <div className={`w-10 h-10 rounded-xl ${tile.tint} flex items-center justify-center shrink-0`}>
                  {tile.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#0B1929] truncate group-hover:text-[var(--brand-primary)] transition-colors">
                    {tile.label}
                  </p>
                  <p className="text-[11px] text-[#6B7A8D] truncate">{tile.sub}</p>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Grid Bento Dual-Viewport */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6 items-start">
          {/* Columna Izquierda: Operación Principal según Rol */}
          <div className="lg:col-span-7 space-y-4 md:space-y-6">
            {/* VISTA SUPERADMIN / STAFF: Recibos SPEI y Solicitudes Profesionales */}
            {!isRecepcion && canPagos && (
              <section className="flux-card rounded-2xl overflow-hidden">
                <div className="px-4 md:px-5 py-3.5 flux-hairline-b flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <Banknote size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm md:text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                      Recibos por Validar
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("pagos")}
                      className="text-[11px] font-medium text-[var(--brand-primary)] hover:underline inline-flex items-center gap-0.5 cursor-pointer text-left"
                    >
                      <span>
                        {pendingRecNutri.length} especialistas • {pendingRecCivil.length} atletas
                      </span>
                      <ChevronRight size={12} className="shrink-0" />
                    </button>
                  </div>
                </div>

                {totalPendingReceipts === 0 ? (
                  <div className="px-5 py-6 text-center">
                    <CheckCircle2 size={26} className="text-emerald-500 mx-auto mb-1.5" />
                    <p className="text-sm font-semibold text-[#0B1929]">Sin recibos pendientes por conciliar</p>
                    <p className="text-xs text-[#6B7A8D] mt-0.5">Todos los comprobantes SPEI recibidos están revisados.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0F4FA]">
                    {[
                      ...pendingRecNutri.slice(0, 3).map((r) => ({ ...r, _kind: "Especialista" })),
                      ...pendingRecCivil.slice(0, 2).map((r) => ({ ...r, _kind: "Atleta" })),
                    ].map((r) => (
                      <div
                        key={`${r._kind}_${r.id}`}
                        onClick={() => onNavigateTab?.("pagos")}
                        className="px-4 md:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              {r._kind}
                            </span>
                            <span className="text-xs font-mono text-[#6B7A8D]">
                              {r.created_at ? new Date(r.created_at).toLocaleDateString("es-MX") : "Reciente"}
                            </span>
                          </div>
                          <p className="text-xs text-[#6B7A8D] truncate mt-1">
                            Vigencia: {r.fecha_corte_mes || "Por asignar"}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-sm font-black font-mono text-emerald-700">
                            ${Number(r.monto ?? r.monto_pagado ?? 0).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {!isRecepcion && canAprobaciones && (
              <section className="flux-card rounded-2xl overflow-hidden">
                <div className="px-4 md:px-5 py-3.5 flux-hairline-b flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <UserCheck size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm md:text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                      Solicitudes de Acceso Profesional
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("aprobaciones")}
                      className="text-[11px] font-medium text-[var(--brand-primary)] hover:underline inline-flex items-center gap-0.5 cursor-pointer text-left"
                    >
                      <span>{pendingSols.length} por aprobar · Revisar</span>
                      <ChevronRight size={12} className="shrink-0" />
                    </button>
                  </div>
                </div>

                {pendingSols.length === 0 ? (
                  <div className="px-5 py-6 text-center">
                    <p className="text-sm font-semibold text-[#0B1929]">Sin solicitudes pendientes</p>
                    <p className="text-xs text-[#6B7A8D] mt-0.5">Las nuevas postulaciones aparecerán aquí al registrarse.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0F4FA]">
                    {pendingSols.slice(0, 4).map((sol) => (
                      <div
                        key={sol.id}
                        onClick={() => onNavigateTab?.("aprobaciones")}
                        className="px-4 md:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[#F0F4FA] text-[var(--brand-primary)] font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(sol.nombre || "S")}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">{sol.nombre}</p>
                            <p className="text-[11px] text-[#6B7A8D] truncate">{sol.email}</p>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 uppercase shrink-0">
                          {sol.tipo === "nutriologo_estudiante" ? "Estudiante" : "Titular"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* VISTA ADMINISTRATIVO: Recepción (Citas de hoy + WhatsApp de Seguimiento) */}
            {isRecepcion && (
              <>
                <section className="flux-card rounded-2xl overflow-hidden">
                  <div className="px-4 md:px-5 py-3.5 flux-hairline-b flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                        <CalendarDays size={16} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-sm md:text-base font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                          Citas de Recepción
                        </h2>
                        <p className="text-[11px] text-[#6B7A8D] truncate">
                          {citasHoy.length} hoy • {citasPendientes.length} por confirmar
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("agenda")}
                      className="text-xs font-bold text-[var(--brand-primary)] hover:underline flex items-center gap-1 shrink-0 cursor-pointer py-1 px-2 rounded-lg hover:bg-[#F8FAFC]"
                    >
                      <span>Ver Agenda</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>

                  {citasHoy.length === 0 && citasPendientes.length === 0 ? (
                    <div className="px-5 py-7 text-center">
                      <p className="text-sm font-semibold text-[#0B1929]">Sin citas programadas para hoy</p>
                      <p className="text-xs text-[#6B7A8D] mt-1">Consulta la agenda para programar nuevas citas.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F0F4FA]">
                      {citasPendientes.slice(0, 3).map((cita) => {
                        const cli = clientsById.get(cita.cliente_id);
                        const cName = cli ? formatShortName(cli.nombre, cli.apellidos) : "Paciente";
                        const isSavingConfirm = confirmingId === cita.id;
                        return (
                          <div key={`p_${cita.id}`} className="px-4 md:px-5 py-3 bg-amber-50/40 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">{cName}</p>
                              <p className="text-[11px] text-[#6B7A8D] capitalize">
                                {fmtCitaDiaCorto(cita.fecha_hora)} • <span className="font-mono font-bold text-[#0B1929]">{fmtCitaHora(cita.fecha_hora)}</span>
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isSavingConfirm}
                              onClick={() => handleConfirmarCita(cita)}
                              className="h-[36px] px-3 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1 shadow-2xs hover:opacity-90 cursor-pointer disabled:opacity-50 shrink-0"
                            >
                              <Check size={14} />
                              <span>{isSavingConfirm ? "..." : "Confirmar"}</span>
                            </button>
                          </div>
                        );
                      })}
                      {citasHoy.filter((c) => c.estado !== "pendiente").slice(0, 4).map((cita) => {
                        const cli = clientsById.get(cita.cliente_id);
                        const cName = cli ? formatShortName(cli.nombre, cli.apellidos) : "Paciente";
                        return (
                          <div key={`h_${cita.id}`} className="px-4 md:px-5 py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="px-2.5 py-1 rounded-lg bg-[#F0F4FA] text-xs font-mono font-bold text-[#0B1929]">
                                {fmtCitaHora(cita.fecha_hora)}
                              </span>
                              <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">{cName}</p>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {cita.estado === "completada" ? "Completada" : "Confirmada"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="flux-card rounded-2xl overflow-hidden">
                  <div className="px-4 md:px-5 py-3.5 flux-hairline-b flex items-center justify-between gap-2">
                    <h2 className="text-sm md:text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                      Seguimiento de Pacientes
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("clientes", { filtro: "todos" })}
                      className="text-xs font-bold text-[var(--brand-primary)] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>Ver todos ({clientes.length})</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>

                  {retentionSummary.queue.length === 0 ? (
                    <div className="px-5 py-6 text-center text-xs text-[#6B7A8D]">
                      Sin alertas pendientes de seguimiento por WhatsApp.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F0F4FA]">
                      {retentionSummary.queue.map(({ cliente: c, ret, isIntakePending }) => {
                        const shortName = formatShortName(c.nombre, c.apellidos);
                        const tplKey = isIntakePending ? "cuestionario" : ret.isVenciendo ? "renovacion" : "inactividad";
                        const waUrl = c.telefono && getWhatsAppUrl && buildWhatsAppMessage
                          ? getWhatsAppUrl(c.telefono, buildWhatsAppMessage(c, tplKey))
                          : "";
                        return (
                          <div key={c.id} className="px-4 md:px-5 py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">{shortName}</p>
                              <p className="text-[11px] text-[#6B7A8D] truncate">
                                {ret.isVenciendo
                                  ? (ret.isVencido || (ret.daysToExpire ?? 0) < 0)
                                    ? `Plan vencido (hace ${Math.abs(ret.daysToExpire || 0)}d)`
                                    : ret.daysToExpire === 0
                                    ? "Plan vence hoy"
                                    : `Plan por vencer (${ret.daysToExpire}d)`
                                  : ret.isInactivo
                                  ? `Inactivo (${ret.daysInactive || ""}d)`
                                  : "Cuestionario pendiente"}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="h-[36px] px-3 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold flex items-center gap-1"
                                >
                                  <MessageCircle size={12} className="fill-white" />
                                  <span className="hidden sm:inline">WhatsApp</span>
                                </a>
                              )}
                              {c.telefono && onOpenWaSheet && (
                                <ActionMenu
                                  title={shortName}
                                  size="md"
                                  variant="subtle"
                                  isActive={isActive}
                                  buttonLabel={`Opciones de WhatsApp para ${shortName}`}
                                  items={[
                                    {
                                      id: "wa_templates",
                                      label: "Ver plantillas WhatsApp",
                                      icon: <MessageCircle size={15} />,
                                      onClick: () => onOpenWaSheet(c),
                                    },
                                    {
                                      id: "dir",
                                      label: "Ver en Pacientes",
                                      icon: <Users size={15} />,
                                      onClick: () => onNavigateTab?.("clientes", { filtro: "todos" }),
                                    },
                                  ]}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}

            {/* STAFF SIN PAGOS/APROBACIONES: Resumen Directorio */}
            {isAdminStaff && !canPagos && !canAprobaciones && canClientes && (
              <section className="flux-card rounded-2xl p-5 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm md:text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                    Directorio General
                  </h2>
                  <p className="text-xs text-[#6B7A8D] mt-1">
                    Tienes acceso a {clientes.length} registros de pacientes en la plataforma.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.("clientes")}
                  className="h-[40px] px-4 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Abrir Directorio
                </button>
              </section>
            )}
          </div>

          {/* Columna Derecha: Tarjeta Focal de Plataforma (Von Restorff), Comisiones y Personal */}
          <div className="lg:col-span-5 space-y-4 md:space-y-6">
            {/* Tarjeta Focal Única: Pulso de Plataforma / Pacientes */}
            {canClientes && (
              <section className="flux-focal-card rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-widest text-white/55">
                      {isRecepcion ? "Recepción hoy" : "Centro de mando"}
                    </p>
                    <h2 className="text-base font-bold text-white" style={{ fontFamily: "DM Sans" }}>
                      Resumen de {isRecepcion ? "Pacientes" : "Plataforma"}
                    </h2>
                  </div>
                  <span className="text-xs flux-num text-white/70">{clientes.length} total</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("clientes", { filtro: "todos" })}
                    className="bg-white/[0.07] hover:bg-white/[0.12] rounded-xl p-3 text-left transition-colors cursor-pointer"
                  >
                    <p className="text-[11px] font-medium text-white/65">Activos</p>
                    <p className="text-2xl font-bold flux-num text-white mt-0.5">{retentionSummary.activeCount}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("clientes", { filtro: "al_dia" })}
                    className="bg-white/[0.07] hover:bg-white/[0.12] rounded-xl p-3 text-left transition-colors cursor-pointer"
                  >
                    <p className="text-[11px] font-medium text-emerald-300">Al día</p>
                    <p className="text-2xl font-bold flux-num text-emerald-300 mt-0.5">{retentionSummary.alDiaCount}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("clientes", { filtro: "inactivos" })}
                    className="bg-white/[0.07] hover:bg-white/[0.12] rounded-xl p-3 text-left transition-colors cursor-pointer"
                  >
                    <p className="text-[11px] font-medium text-rose-300 flex items-center gap-1">
                      <AlertCircle size={12} /> Inactivos ≥5d
                    </p>
                    <p className="text-2xl font-bold flux-num text-rose-300 mt-0.5">{retentionSummary.inactivosCount}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("clientes", { filtro: "venciendo" })}
                    className="bg-white/[0.07] hover:bg-white/[0.12] rounded-xl p-3 text-left transition-colors cursor-pointer"
                  >
                    <p className="text-[11px] font-medium text-amber-300 flex items-center gap-1">
                      <Clock size={12} /> Por vencer ≤3d
                    </p>
                    <p className="text-2xl font-bold flux-num text-amber-300 mt-0.5">{retentionSummary.venciendoCount}</p>
                  </button>
                </div>

                {!isPlayApp && isSuperadmin && (
                  <button
                    type="button"
                    onClick={() => onOpenAjustes?.("cuenta")}
                    className="w-full h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span>Configuración SPEI y Datos de Plataforma</span>
                    <ChevronRight size={14} className="text-white/70" />
                  </button>
                )}
              </section>
            )}

            {/* Tarjeta Comisiones (Staff FLUX) */}
            {isAdminStaff && (
              <section
                onClick={() => onOpenAjustes?.("comisiones")}
                className="flux-card hover:border-[var(--brand-primary)]/35 rounded-2xl p-4 md:p-5 cursor-pointer transition-all flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <Banknote size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#0B1929]">Mis Comisiones y Esquema</h3>
                    <p className="text-xs text-[#6B7A8D] truncate">
                      Consulta tus ingresos, nómina mensual y desglose de afiliados
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-[#6B7A8D] shrink-0" />
              </section>
            )}

            {/* Bloque Personal (Superadmin & Staff autorizado) */}
            {!isRecepcion && (canMiPlan || canNutriPersonal || canEntrenoPersonal || canProgresoPersonal) && (
              <section className="flux-card rounded-2xl p-4 md:p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                      <Activity size={18} />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm md:text-base font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                        Mi Entreno Personal
                      </h2>
                      <p className="text-xs text-[#6B7A8D] truncate">
                        {personalActiveCycle?.nombre ? personalActiveCycle.nombre.split("|")[0].trim() : "Tu seguimiento activo"}
                      </p>
                    </div>
                  </div>
                  {canMiPlan && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("mi_entrenamiento")}
                      className={`${mobilePrimarySet.has("mi_entrenamiento") ? "hidden md:inline-flex" : "inline-flex"} items-center justify-center h-[34px] px-3 rounded-xl bg-[#F0F4FA] hover:bg-[#E2E8F0] text-xs font-bold text-[#0B1929] cursor-pointer shrink-0`}
                    >
                      Mi Plan
                    </button>
                  )}
                </div>

                {staffHasPasos && canProgresoPersonal && (
                  <div
                    onClick={() => onNavigateTab?.("pasos")}
                    className="bg-[#F8FAFC] hover:bg-[#F0F4FA] border border-[#E2E8F0] rounded-xl p-3 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-bold text-[#0B1929] flex items-center gap-1.5">
                        <Footprints size={14} className="text-[var(--brand-primary)]" />
                        Pasos hoy
                      </span>
                      <span className="text-xs font-mono font-bold text-[#0B1929]">
                        {fmtInt(stepsState.todaySteps)}{" "}
                        <span className="text-[#6B7A8D] font-normal">/ {fmtInt(stepsState.stepGoal || 8000)}</span>
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${todayStepPct}%`, background: "var(--brand-primary)" }}
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {personalActiveCycle && canNutriPersonal ? (
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("nutricion")}
                      className="h-[38px] px-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[var(--brand-primary)] text-xs font-bold text-[#0B1929] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <UtensilsCrossed size={14} className="text-[var(--brand-primary)]" />
                      <span>Nutrición</span>
                    </button>
                  ) : allowNutriRole && canMiPlan ? (
                    <button
                      type="button"
                      onClick={() =>
                        openPersonalPlanWith("nutri", {
                          mode: personalActiveCycle ? "edit" : "create",
                          enableService: "nutricion",
                          subtab: "nutri",
                        })
                      }
                      className="h-[38px] px-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] hover:border-[var(--brand-primary)] hover:bg-white text-xs font-bold text-[#475569] hover:text-[var(--brand-primary)] flex items-center justify-center gap-1.5 cursor-pointer"
                      title="Abrir Mi Plan para activar nutrición"
                    >
                      <Plus size={13} className="text-[var(--brand-primary)] shrink-0" />
                      <span className="truncate">{personalActiveCycle ? "Activar Dieta" : "Crear Dieta"}</span>
                    </button>
                  ) : null}

                  {personalActiveCycle && canEntrenoPersonal ? (
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("entrenamiento")}
                      className="h-[38px] px-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[var(--brand-primary)] text-xs font-bold text-[#0B1929] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Dumbbell size={14} className="text-[var(--brand-primary)]" />
                      <span>Entreno</span>
                    </button>
                  ) : allowEntrenoRole && canMiPlan ? (
                    <button
                      type="button"
                      onClick={() =>
                        openPersonalPlanWith("deporte", {
                          mode: personalActiveCycle ? "edit" : "create",
                          enableService: "entrenamiento",
                          subtab: "deporte",
                        })
                      }
                      className="h-[38px] px-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] hover:border-[var(--brand-primary)] hover:bg-white text-xs font-bold text-[#475569] hover:text-[var(--brand-primary)] flex items-center justify-center gap-1.5 cursor-pointer"
                      title="Abrir Mi Plan para activar rutina"
                    >
                      <Plus size={13} className="text-[var(--brand-primary)] shrink-0" />
                      <span className="truncate">{personalActiveCycle ? "Activar Rutina" : "Crear Rutina"}</span>
                    </button>
                  ) : null}
                  {canProgresoPersonal && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.("progreso_atleta")}
                      className="col-span-2 h-[38px] px-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[var(--brand-primary)] text-xs font-bold text-[#0B1929] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Camera size={14} className="text-[var(--brand-primary)]" />
                      <span>Mi Progreso y Pasos</span>
                    </button>
                  )}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* ── MODAL CAMBIAR PERFIL RÁPIDO ── */}
      {showRoleModal && typeof document !== "undefined" && createPortal(
        <div
          onClick={() => setShowRoleModal(false)}
          className="fixed inset-0 z-[130] bg-[#0B1929]/50 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-2xl shadow-2xl border border-[rgba(15,23,42,0.08)] overflow-hidden max-h-[85vh] flex flex-col"
          >
            <div className="px-5 py-4 flux-hairline-b flex items-center justify-between modal-safe-header">
              <h3 className="text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                Cambiar Perfil
              </h3>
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
                currentRole={role}
                currentData={myProfile || { id: profileId }}
                multiRoles={multiRoles}
                onChangeRole={(target, all) => {
                  setShowRoleModal(false);
                  onChangeRole?.(target, all);
                }}
              />
            </div>
            <div className="px-5 py-3 flux-hairline-t bg-[#F7F9FC] modal-safe-footer flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowRoleModal(false);
                  onOpenAjustes?.("cuenta");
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

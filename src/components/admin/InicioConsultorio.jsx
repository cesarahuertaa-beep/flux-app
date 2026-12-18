import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  Users,
  Bookmark,
  UsersRound,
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
} from "lucide-react";
import { dbPeek, dbGet, dbPatch, dbPost } from "../../lib/supabase";
import { CachedImage } from "../../lib/mediaCache";
import { peekClinicalRecord } from "../../lib/clinicalRecord";
import { useStepsTracker } from "../../lib/useStepsTracker";
import { extractCycleStepGoal } from "../../lib/steps";
import { useBackButton } from "../../lib/backButtonHandler";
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

export default function InicioConsultorio({
  profileId,
  clinicOwnerId,
  myProfile,
  session,
  role,
  clientes = [],
  getPatientRetention,
  buildWhatsAppMessage,
  getWhatsAppUrl,
  onSelectClient,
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
  diasGracia = false,
  setMsg = null,
  isActive = true,
}) {
  const brand = useBrand();
  const ownerId = clinicOwnerId || profileId;

  const [showRoleModal, setShowRoleModal] = useState(false);
  useBackButton(isActive && showRoleModal, () => setShowRoleModal(false), 50);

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

  const citasQuery = ownerId
    ? `citas?nutriologo_id=eq.${ownerId}&order=fecha_hora.asc&select=id,cliente_id,fecha_hora,modalidad,estado,duracion_minutos`
    : null;

  const [citas, setCitas] = useState(() => {
    if (!citasQuery) return [];
    const peeked = dbPeek(citasQuery);
    return Array.isArray(peeked) ? peeked : [];
  });
  const [confirmingId, setConfirmingId] = useState(null);

  useEffect(() => {
    if (!citasQuery) return undefined;
    let cancelled = false;
    const fetchCitas = () => {
      dbGet(citasQuery, (fresh) => {
        if (!cancelled && Array.isArray(fresh)) setCitas(fresh);
      })
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) setCitas(rows);
        })
        .catch(() => {});
    };

    fetchCitas();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const t = ev?.detail?.table;
      if (t && t !== "citas" && t !== "*") return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!cancelled) fetchCitas();
      }, 250);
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
    cliente: myShadowClient,
    isActive,
    pollActive: false,
    autoRequestPermission: false,
    metaPasos: personalGoal,
    isSelfManaged: true,
  });

  const avatarUrl =
    myProfile?.avatar_url || session?.data?.avatar_url || session?.avatar_url || myProfile?.foto_url || null;
  const fullName = myProfile?.nombre || session?.data?.nombre || "Especialista";
  const firstName = String(fullName).trim().split(/\s+/)[0] || "Especialista";
  const clinicTitle = brand?.nombre_marca || myProfile?.nombre_marca || "Consultorio FLUX";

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
    const hoy = [];
    const pendientes = [];
    const nowStart = new Date();
    nowStart.setHours(0, 0, 0, 0);

    (citas || []).forEach((cita) => {
      if (!cita?.fecha_hora || cita.estado === "cancelada" || cita.estado === "rechazada") return;
      const cDate = new Date(cita.fecha_hora);
      if (Number.isNaN(cDate.getTime())) return;
      const cKey = toLocalDateStr(cDate);
      if (cKey === todayKey) {
        hoy.push(cita);
      }
      if (cita.estado === "pendiente" && cDate >= nowStart) {
        pendientes.push(cita);
      }
    });

    hoy.sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));
    pendientes.sort((a, b) => new Date(a.fecha_hora) - new Date(b.fecha_hora));
    return { citasHoy: hoy, citasPendientes: pendientes };
  }, [citas, todayKey]);

  const metricsAndQueue = useMemo(() => {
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
    return {
      activeCount,
      alDiaCount,
      inactivosCount,
      venciendoCount,
      attentionQueue: queue.slice(0, 5),
      totalAttention: queue.length,
    };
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

      if (typeof setMsg === "function") {
        setMsg("✓ Cita confirmada.");
      }
      window.dispatchEvent(new CustomEvent("flux:cache-updated", { detail: { table: "citas" } }));
    } catch (err) {
      if (typeof setMsg === "function") {
        setMsg("❌ No se pudo confirmar la cita: " + (err?.message || "Intenta de nuevo"));
      }
    } finally {
      setConfirmingId(null);
    }
  };

  const quickTiles = [
    {
      id: "plantillas",
      label: "Mis Plantillas",
      sub: "Dietas y rutinas",
      icon: <Bookmark size={18} className="text-[var(--brand-primary)]" />,
      tint: "bg-[var(--brand-primary)]/10",
      onClick: () => onNavigateTab?.("plantillas"),
    },
    {
      id: "equipo",
      label: "Mi Equipo",
      sub: "Recepción y accesos",
      icon: <UsersRound size={18} className="text-indigo-600" />,
      tint: "bg-indigo-50",
      onClick: () => onNavigateTab?.("equipo"),
    },
    {
      id: "mi_entrenamiento",
      label: "Mi Plan",
      sub: "Tu seguimiento personal",
      icon: <Activity size={18} className="text-emerald-600" />,
      tint: "bg-emerald-50",
      onClick: () => onNavigateTab?.("mi_entrenamiento"),
    },
    {
      id: "ajustes",
      label: "Ajustes",
      sub: "Marca, perfil y plan",
      icon: <Settings size={18} className="text-[#0B1929]" />,
      tint: "bg-slate-100",
      onClick: () => onOpenAjustes?.("cuenta"),
    },
  ];

  const todayStepPct = Math.min(100, Math.round((stepsState.todaySteps / Math.max(1, stepsState.stepGoal || 8000)) * 100));

  return (
    <div className="flex-1 flex flex-col bg-[#F7F9FC]">
      {/* ── CABECERA CONSULTORIO (Móvil con Avatar -> Ajustes + Desktop Workspace) ── */}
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
                {hasMultipleRoles ? <ArrowLeftRight size={10} /> : <Settings size={10} />}
              </span>
            </button>

            <div className="min-w-0">
              <p className="text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase truncate">
                {todayFormatted}
              </p>
              <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate leading-tight" style={{ fontFamily: "DM Sans" }}>
                Hola, {firstName}
              </h1>
              <p className="text-xs text-[#6B7A8D] truncate">
                {clinicTitle} · {role === "nutriologo_estudiante" ? "Plan Estudiante" : "Consultorio"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasMultipleRoles && (
              <button
                type="button"
                onClick={() => setShowRoleModal(true)}
                className="h-[38px] md:h-[42px] px-3 rounded-xl bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#0B1929] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Cambiar entre tus perfiles"
              >
                <ArrowLeftRight size={14} className="text-[var(--brand-primary)]" />
                <span className="hidden sm:inline">Perfil</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNewClient?.()}
              className="h-[38px] md:h-[42px] px-3.5 sm:px-4 rounded-xl bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={16} strokeWidth={2.5} />
              <span className="hidden sm:inline">Nuevo Paciente</span>
              <span className="sm:hidden">Nuevo</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── BANNER DE RENOVACIÓN / GRACIA (Compatible Play Store: abre Mi Membresía en Ajustes) ── */}
      {diasGracia && (
        <div className="px-4 md:px-8 pt-3 max-w-6xl mx-auto w-full">
          <button
            type="button"
            onClick={() => onOpenAjustes?.("membresia")}
            className="w-full text-left bg-amber-50 hover:bg-amber-100/70 border border-amber-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle size={18} className="text-amber-600 shrink-0" />
              <p className="text-xs font-semibold text-amber-900 leading-snug">
                Tu suscripción del consultorio requiere atención en las próximas 48 h. Revisa el estado en Ajustes.
              </p>
            </div>
            <ChevronRight size={16} className="text-amber-700 shrink-0" />
          </button>
        </div>
      )}

      {/* ── CUERPO PRINCIPAL ── */}
      <div className="px-4 md:px-8 py-4 md:py-7 pb-28 md:pb-10 max-w-6xl mx-auto w-full space-y-5 md:space-y-6">
        {/* Acceso móvil exclusivo a Mi Equipo (el único módulo fuera de la barra inferior y del avatar) */}
        <button
          type="button"
          onClick={() => onNavigateTab?.("equipo")}
          className="md:hidden w-full flux-card hover:border-[var(--brand-primary)]/35 rounded-2xl p-3.5 text-left flex items-center justify-between gap-3 transition-all cursor-pointer group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0">
              <UsersRound size={18} className="text-indigo-600" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0B1929] truncate group-hover:text-[var(--brand-primary)] transition-colors">
                Mi Equipo
              </p>
              <p className="text-[11px] text-[#6B7A8D] truncate">Recepción y accesos del consultorio</p>
            </div>
          </div>
          <ChevronRight size={16} className="text-[#94A3B8] shrink-0" />
        </button>

        {/* Tira / Grid 2x2 de Accesos Directos del Consultorio (solo escritorio) */}
        <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          {quickTiles.map((tile) => (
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

        {/* Grid Bento Dual-Viewport (Desktop 7/5 | Mobile apilado limpio) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6 items-start">
          {/* Columna Izquierda: Citas de Hoy / Pendientes + Pacientes en Atención */}
          <div className="lg:col-span-7 space-y-4 md:space-y-6">
            {/* Bloque Agenda de Hoy y Solicitudes */}
            <section className="flux-card rounded-2xl overflow-hidden">
              <div className="px-4 md:px-5 py-3.5 flux-hairline-b flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                    <CalendarDays size={16} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm md:text-base font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
                      Agenda del Día
                    </h2>
                    <p className="text-[11px] text-[#6B7A8D] truncate">
                      {citasHoy.length} cita{citasHoy.length === 1 ? "" : "s"} hoy
                      {citasPendientes.length > 0 ? ` • ${citasPendientes.length} por confirmar` : ""}
                    </p>
                  </div>
                </div>

                {(citasHoy.length > 0 || citasPendientes.length > 0) && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("agenda")}
                    className="text-xs font-bold text-[var(--brand-primary)] hover:underline flex items-center gap-1 shrink-0 cursor-pointer py-1 px-2 rounded-lg hover:bg-[#F8FAFC]"
                  >
                    <span>Ver Agenda</span>
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>

              {citasHoy.length === 0 && citasPendientes.length === 0 ? (
                <div className="px-5 py-7 text-center">
                  <p className="text-sm font-semibold text-[#0B1929]">Sin citas programadas para hoy</p>
                  <p className="text-xs text-[#6B7A8D] mt-1">
                    No tienes solicitudes pendientes ni consultas agendadas en el día de hoy.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("agenda")}
                    className="mt-3 h-[38px] px-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white text-xs font-bold text-[#0B1929] transition-colors cursor-pointer"
                  >
                    Abrir Agenda y Horarios
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#F0F4FA]">
                  {/* Primero solicitudes pendientes que requieren confirmación */}
                  {citasPendientes.slice(0, 3).map((cita) => {
                    const cli = clientsById.get(cita.cliente_id);
                    const cName = cli ? formatShortName(cli.nombre, cli.apellidos) : "Paciente";
                    const isSavingConfirm = confirmingId === cita.id;
                    return (
                      <div key={`pend_${cita.id}`} className="px-4 md:px-5 py-3 bg-amber-50/40 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(cName)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">{cName}</p>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                                Por confirmar
                              </span>
                            </div>
                            <p className="text-[11px] text-[#6B7A8D] capitalize mt-0.5">
                              {fmtCitaDiaCorto(cita.fecha_hora)} • <span className="font-mono font-semibold text-[#0B1929]">{fmtCitaHora(cita.fecha_hora)}</span> • {cita.modalidad === "virtual" ? "Virtual" : "Presencial"}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isSavingConfirm}
                          onClick={() => handleConfirmarCita(cita)}
                          className="h-[36px] px-3 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1 shadow-2xs hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          <Check size={14} />
                          <span>{isSavingConfirm ? "..." : "Confirmar"}</span>
                        </button>
                      </div>
                    );
                  })}

                  {/* Luego citas confirmadas/del día */}
                  {citasHoy
                    .filter((c) => c.estado !== "pendiente")
                    .slice(0, 4)
                    .map((cita) => {
                      const cli = clientsById.get(cita.cliente_id);
                      const cName = cli ? formatShortName(cli.nombre, cli.apellidos) : "Paciente";
                      const isDone = cita.estado === "completada";
                      return (
                        <div
                          key={`hoy_${cita.id}`}
                          onClick={() => (cli ? onSelectClient?.(cli) : onNavigateTab?.("agenda"))}
                          className="px-4 md:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="px-2.5 py-1.5 rounded-xl bg-[#F0F4FA] text-[#0B1929] font-mono text-xs font-bold shrink-0">
                              {fmtCitaHora(cita.fecha_hora)}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">{cName}</p>
                              <p className="text-[11px] text-[#6B7A8D]">
                                {cita.modalidad === "virtual" ? "Consulta Virtual" : "Consulta Presencial"}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                              isDone
                                ? "bg-blue-50 text-blue-700 border-blue-200"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                            }`}
                          >
                            {isDone ? "Completada" : "Confirmada"}
                          </span>
                        </div>
                      );
                    })}
                </div>
              )}
            </section>

            {/* Bloque Retención y Pacientes en Atención */}
            <section className="flux-card rounded-2xl overflow-hidden">
              <div className="px-4 md:px-5 py-3.5 flux-hairline-b flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <Users size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm md:text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                    Seguimiento Prioritario
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("clientes", { filtro: "todos" })}
                    className="text-[11px] font-medium text-[var(--brand-primary)] hover:underline inline-flex items-center gap-0.5 cursor-pointer text-left"
                  >
                    <span>
                      {metricsAndQueue.totalAttention > 0
                        ? `${metricsAndQueue.totalAttention} paciente${metricsAndQueue.totalAttention === 1 ? "" : "s"} por contactar o renovar`
                        : "Todos tus pacientes activos van al día"}
                    </span>
                    <ChevronRight size={12} className="shrink-0" />
                  </button>
                </div>
              </div>

              {metricsAndQueue.attentionQueue.length === 0 ? (
                <div className="px-5 py-7 text-center">
                  <CheckCircle2 size={28} className="text-emerald-500 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-[#0B1929]">Cartera al día</p>
                  <p className="text-xs text-[#6B7A8D] mt-1">
                    {clientes.length === 0
                      ? "Agrega tu primer paciente con el botón Nuevo para comenzar a programar planes."
                      : "Sin alertas de inactividad, vencimientos cercanos ni cuestionarios pendientes."}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#F0F4FA]">
                  {metricsAndQueue.attentionQueue.map(({ cliente: c, ret, isIntakePending }) => {
                    const shortName = formatShortName(c.nombre, c.apellidos);
                    const dotColor = ret.isInactivo
                      ? "bg-rose-500"
                      : ret.isVenciendo
                      ? "bg-amber-400"
                      : "bg-blue-500";
                    const reasonLabel = ret.isVenciendo
                      ? ret.isVencido
                        ? `Ciclo vencido (${Math.abs(ret.daysToExpire)}d)`
                        : ret.daysToExpire === 0
                        ? "Ciclo vence hoy"
                        : `Vence en ${ret.daysToExpire}d`
                      : ret.isInactivo
                      ? `Inactivo ${ret.daysInactive || ""}d`
                      : "Cuestionario pendiente";
                    const templateKey = isIntakePending
                      ? "cuestionario"
                      : ret.isVenciendo
                      ? "renovacion"
                      : "inactividad";
                    const waUrl = c.telefono && getWhatsAppUrl && buildWhatsAppMessage
                      ? getWhatsAppUrl(c.telefono, buildWhatsAppMessage(c, templateKey))
                      : "";

                    return (
                      <div
                        key={c.id}
                        onClick={() => onSelectClient?.(c)}
                        className="px-4 md:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            {c.avatar_url || c.foto_url ? (
                              <CachedImage
                                src={c.avatar_url || c.foto_url}
                                alt={c.nombre}
                                className="w-10 h-10 rounded-xl object-cover border border-[#E2E8F0]"
                                fallback={
                                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-[var(--brand-primary)] font-bold text-xs flex items-center justify-center border border-blue-200/60">
                                    {getInitials(c.nombre)}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[var(--brand-primary)] font-bold text-xs flex items-center justify-center border border-blue-200/60">
                                {getInitials(c.nombre)}
                              </div>
                            )}
                            <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${dotColor}`} />
                          </div>

                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">{shortName}</p>
                            <p className="text-[11px] font-medium text-[#6B7A8D] truncate">{reasonLabel}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="h-[36px] px-3 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                              title="Enviar mensaje por WhatsApp"
                            >
                              <MessageCircle size={13} className="fill-white shrink-0" />
                              <span className="hidden sm:inline">WhatsApp</span>
                            </a>
                          )}

                          <ActionMenu
                            title={shortName}
                            size="md"
                            variant="subtle"
                            isActive={isActive}
                            buttonLabel={`Acciones para ${shortName}`}
                            items={[
                              {
                                id: "open",
                                label: "Abrir expediente y plan",
                                icon: <Users size={15} />,
                                onClick: () => onSelectClient?.(c),
                              },
                              {
                                id: "templates",
                                label: "Ver plantillas WhatsApp",
                                icon: <MessageCircle size={15} />,
                                hidden: !c.telefono || !onOpenWaSheet,
                                onClick: () => onOpenWaSheet?.(c),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Columna Derecha: Tarjeta Focal de Cartera (Von Restorff) + Puente Mi Entreno Personal */}
          <div className="lg:col-span-5 space-y-4 md:space-y-6">
            {/* Tarjeta Focal Única: Pulso del Consultorio */}
            <section className="flux-focal-card rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-white/55">Consultorio hoy</p>
                  <h2 className="text-base font-bold text-white" style={{ fontFamily: "DM Sans" }}>
                    Resumen de Cartera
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
                  <p className="text-2xl font-bold flux-num text-white mt-0.5">{metricsAndQueue.activeCount}</p>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateTab?.("clientes", { filtro: "al_dia" })}
                  className="bg-white/[0.07] hover:bg-white/[0.12] rounded-xl p-3 text-left transition-colors cursor-pointer"
                >
                  <p className="text-[11px] font-medium text-emerald-300">Al día</p>
                  <p className="text-2xl font-bold flux-num text-emerald-300 mt-0.5">{metricsAndQueue.alDiaCount}</p>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateTab?.("clientes", { filtro: "inactivos" })}
                  className="bg-white/[0.07] hover:bg-white/[0.12] rounded-xl p-3 text-left transition-colors cursor-pointer"
                >
                  <p className="text-[11px] font-medium text-rose-300 flex items-center gap-1">
                    <AlertCircle size={12} /> Inactivos ≥5d
                  </p>
                  <p className="text-2xl font-bold flux-num text-rose-300 mt-0.5">{metricsAndQueue.inactivosCount}</p>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateTab?.("clientes", { filtro: "venciendo" })}
                  className="bg-white/[0.07] hover:bg-white/[0.12] rounded-xl p-3 text-left transition-colors cursor-pointer"
                >
                  <p className="text-[11px] font-medium text-amber-300 flex items-center gap-1">
                    <Clock size={12} /> Por vencer ≤3d
                  </p>
                  <p className="text-2xl font-bold flux-num text-amber-300 mt-0.5">{metricsAndQueue.venciendoCount}</p>
                </button>
              </div>
            </section>

            {/* Bloque Mi Entreno Personal (Puente a autocuidado) */}
            <section className="flux-card rounded-2xl p-4 md:p-5 space-y-4">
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
                      {personalActiveCycle?.nombre ? personalActiveCycle.nombre.split("|")[0].trim() : "Sin ciclo personal activo"}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigateTab?.("mi_entrenamiento")}
                  className="inline-flex items-center justify-center h-[34px] px-3 rounded-xl bg-[#F0F4FA] hover:bg-[#E2E8F0] text-xs font-bold text-[#0B1929] transition-colors cursor-pointer shrink-0"
                >
                  Gestionar
                </button>
              </div>

              {/* Resumen NEAT de Pasos */}
              <div
                onClick={() => onNavigateTab?.("pasos")}
                className="bg-[#F8FAFC] hover:bg-[#F0F4FA] border border-[#E2E8F0] rounded-xl p-3.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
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

              {/* Accesos directos Mi Espacio */}
              <div className="grid grid-cols-2 gap-2">
                {personalActiveCycle && personalServices?.nutricion ? (
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("nutricion")}
                    className="h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[var(--brand-primary)] text-xs font-bold text-[#0B1929] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <UtensilsCrossed size={14} className="text-[var(--brand-primary)]" />
                    <span>Nutrición</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      openPersonalPlanWith("nutri", {
                        mode: personalActiveCycle ? "edit" : "create",
                        enableService: "nutricion",
                        subtab: "nutri",
                      })
                    }
                    className="h-[40px] px-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] hover:border-[var(--brand-primary)] hover:bg-white text-xs font-bold text-[#475569] hover:text-[var(--brand-primary)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    title="Abrir editor de Mi Plan para activar nutrición"
                  >
                    <Plus size={13} className="text-[var(--brand-primary)] shrink-0" />
                    <span className="truncate">{personalActiveCycle ? "Activar Dieta" : "Crear Dieta"}</span>
                  </button>
                )}

                {personalActiveCycle && personalServices?.entrenamiento ? (
                  <button
                    type="button"
                    onClick={() => onNavigateTab?.("entrenamiento")}
                    className="h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[var(--brand-primary)] text-xs font-bold text-[#0B1929] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Dumbbell size={14} className="text-[var(--brand-primary)]" />
                    <span>Entrenamiento</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      openPersonalPlanWith("deporte", {
                        mode: personalActiveCycle ? "edit" : "create",
                        enableService: "entrenamiento",
                        subtab: "deporte",
                      })
                    }
                    className="h-[40px] px-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] hover:border-[var(--brand-primary)] hover:bg-white text-xs font-bold text-[#475569] hover:text-[var(--brand-primary)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    title="Abrir editor de Mi Plan para activar rutina"
                  >
                    <Plus size={13} className="text-[var(--brand-primary)] shrink-0" />
                    <span className="truncate">{personalActiveCycle ? "Activar Rutina" : "Crear Rutina"}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onNavigateTab?.("progreso_atleta")}
                  className="col-span-2 h-[40px] px-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[var(--brand-primary)] text-xs font-bold text-[#0B1929] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Camera size={14} className="text-[var(--brand-primary)]" />
                  <span>Mi Progreso y Pasos</span>
                </button>
              </div>
            </section>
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

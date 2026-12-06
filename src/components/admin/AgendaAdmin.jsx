import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { dbPeek, dbGet, dbGetFresh, dbPost, dbPatch, dbDel, getProfileId } from"../../lib/supabase";
import { useBrand } from"../BrandContext";
import { ListSkeleton } from "../ui/Skeleton";
import { useBackButton } from"../../lib/backButtonHandler";
import { ConfirmModal } from "../ui/ConfirmModal";
import { CustomSelect } from "../ui/CustomSelect";
import { ActionMenu } from "../ui/ActionMenu";
import { CachedImage } from "../../lib/mediaCache";
import { formatShortName, getInitials } from "../../utils/helpers";
import {
  Calendar,
  Clock,
  Clock3,
  CheckCircle2,
  XCircle,
  Trash2,
  Ban,
  ClipboardList,
  Monitor,
  Building,
  MessageCircle,
  Plus,
  ChevronDown,
  MapPin,
  Edit2,
  X,
  Check,
  Lock,
  AlertCircle,
  Search,
  ArrowLeft
} from"lucide-react";

// ── UI Components (Tailwind Light Theme) ──────────────────────────────────────
const Tag = ({ children, className ="" }) => (
  <span className={`inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 text-[11px] sm:text-xs font-semibold rounded-md border ${className}`}>
    {children}
  </span>
);

const Btn = ({ children, onClick, disabled, small, outline, color, danger, grad, className = "" }) => {
  const displayCls = /\bhidden\b/.test(className) ? "" : "inline-flex";
  let base = `${displayCls} items-center gap-1.5 justify-center font-semibold rounded-xl transition-all focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed`;
  let size = small ?"px-3 py-1.5 text-xs" :"px-4 py-2 text-sm";
  
  let variant ="bg-[var(--brand-primary)] text-white hover:opacity-90 shadow-sm"; // default
  if (outline) {
    if (color ==="#ef4444" || danger) {
      variant ="border border-red-200 text-red-600 hover:bg-red-50 bg-white";
    } else {
      variant ="border border-slate-200 text-slate-600 hover:bg-slate-50 bg-white";
    }
  } else if (danger) {
    variant ="bg-red-600 text-white hover:bg-red-700 shadow-sm";
  } else if (grad) {
    variant ="bg-[var(--brand-primary)] text-white shadow-sm hover:opacity-90";
  }

  return (
    <button className={`${base} ${size} ${variant} ${className}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
};

const Modal = ({ title, onClose, children }) => {
  useBackButton(true, onClose, 20);
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-[#0B1929]/40 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
      <div className="bg-white rounded-none md:rounded-2xl w-full md:max-w-md h-full max-h-full md:h-auto md:max-h-[90vh] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex justify-between items-center bg-white rounded-none md:rounded-t-2xl shrink-0 modal-safe-header">
          <h3 className="font-bold text-lg text-[#0B1929]">{title}</h3>
          <button onClick={onClose} className="text-[#6B7A8D] hover:text-[#0B1929] transition-colors p-1 rounded-lg hover:bg-[#F0F4FA]">
            <XCircle className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto rounded-none md:rounded-b-2xl bg-white modal-safe-footer">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

const Field = ({ label, children }) => (
  <div className="flex flex-col gap-1.5">
    <label className="text-sm font-semibold text-[#0B1929]">{label}</label>
    {children}
  </div>
);

// ── Helpers ──────────────────────────────────────────────────────────────────
const DIAS_CONFIG = [
  { id: 1, label: "Lunes", short: "LUN" },
  { id: 2, label: "Martes", short: "MAR" },
  { id: 3, label: "Miércoles", short: "MIE" },
  { id: 4, label: "Jueves", short: "JUE" },
  { id: 5, label: "Viernes", short: "VIE" },
  { id: 6, label: "Sábado", short: "SAB" },
  { id: 0, label: "Domingo", short: "DOM" },
];
const DIAS_FULL = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];

const formatSelectedDays = (dias) => {
  if (!dias || dias.length === 0) return "Seleccionar días de atención...";
  if (dias.length === 7) return "Todos los días (7 días)";
  const order = [1, 2, 3, 4, 5, 6, 0];
  const sorted = [...dias].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const names = sorted.map(d => DIAS_CONFIG.find(c => c.id === d)?.label || DIAS_FULL[d]);
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} (+${names.length - 2} más)`;
};

function MultiSelectDays({ selected = [], onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
      document.addEventListener("touchstart", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
    };
  }, [isOpen]);

  const toggleDay = (id) => {
    const next = selected.includes(id)
      ? selected.filter(x => x !== id)
      : [...selected, id];
    onChange(next);
  };

  const displayText = formatSelectedDays(selected);
  const hasSelection = selected && selected.length > 0;

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className={`w-full flex items-center justify-between gap-2 bg-white text-[#0B1929] border rounded-xl px-3.5 py-2.5 text-sm outline-none transition-all cursor-pointer font-['Inter',sans-serif] ${
          isOpen
            ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/10"
            : "border-[#E2E8F0] hover:border-[var(--brand-primary)]"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Calendar className="w-4 h-4 text-[#94A3B8] shrink-0" />
          <span className={`truncate text-left font-medium ${hasSelection ? "text-[#0B1929]" : "text-[#94A3B8]"}`}>
            {displayText}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {hasSelection && (
            <span className="text-[10px] font-bold bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] px-1.5 py-0.5 rounded-md">
              {selected.length}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-[#6B7A8D] transition-transform duration-200 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </div>
      </button>

      {isOpen && (
        <div className="absolute z-[250] left-0 right-0 top-full mt-1.5 bg-white border border-[#E2E8F0] rounded-xl shadow-2xl py-1 max-h-60 overflow-y-auto scroll-hide overscroll-contain animate-in fade-in zoom-in-95 duration-100">
          {DIAS_CONFIG.map(({ id, label }) => {
            const isChecked = selected.includes(id);
            return (
              <button
                key={id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleDay(id);
                }}
                className={`w-full px-3.5 py-2 text-left text-xs font-medium flex items-center justify-between transition-colors cursor-pointer select-none ${
                  isChecked
                    ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] font-bold"
                    : "text-[#0B1929] hover:bg-gray-50"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className={`w-4 h-4 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                    isChecked
                      ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white"
                      : "border-[#CBD5E1] bg-white"
                  }`}>
                    {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                  <span className="text-xs font-medium">{label}</span>
                </div>
                {isChecked && (
                  <Check className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
const HORAS = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = (i % 2) * 30;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
});

const DURACIONES_CONSULTA = [
  { value: 15, label: "15 min (Express / Pesaje)" },
  { value: 20, label: "20 min" },
  { value: 30, label: "30 min (Seguimiento)" },
  { value: 40, label: "40 min" },
  { value: 45, label: "45 min (Estándar consulta)" },
  { value: 50, label: "50 min" },
  { value: 60, label: "60 min (1 hora - Completa)" },
  { value: 75, label: "75 min (1h 15m)" },
  { value: 90, label: "90 min (1 hora y media)" },
  { value: 120, label: "120 min (2 horas)" },
];

const fmtFechaHora = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("es-MX", { weekday:"short", day:"numeric", month:"short" })
    + " • " + d.toLocaleTimeString("es-MX", { hour:"2-digit", minute:"2-digit" });
};

const sanitizeWhatsAppPhone = (phone) => {
  if (!phone) return "";
  let clean = String(phone).replace(/\D/g, "");
  if (clean.length === 10) clean = "52" + clean;
  return clean;
};

const fmtCitaDia = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
};

const fmtCitaHora = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
};

const ESTADO_COLOR = {
  pendiente:  { bg:"bg-yellow-50",  border:"border-yellow-200",  text:"text-yellow-700", bar:"bg-yellow-400", label:"Pendiente", Icon: Clock },
  confirmada: { bg:"bg-green-50",   border:"border-green-200",   text:"text-green-700", bar:"bg-green-400", label:"Confirmada", Icon: CheckCircle2 },
  completada: { bg:"bg-slate-50",    border:"border-slate-200",    text:"text-[var(--brand-primary)]", bar:"bg-[var(--brand-primary)]", label:"Completada", Icon: CheckCircle2 },
  rechazada:  { bg:"bg-red-50",     border:"border-red-200",     text:"text-red-700", bar:"bg-red-400", label:"Rechazada", Icon: XCircle },
  cancelada:  { bg:"bg-slate-50",   border:"border-slate-200",   text:"text-slate-700", bar:"bg-slate-400", label:"Cancelada", Icon: Ban },
};

const getJwtEmail = () => {
  try {
    const tok = localStorage.getItem("flux_token");
    if (!tok) return "";
    const payload = JSON.parse(atob(tok.split(".")[1]));
    return (payload.email || "").trim();
  } catch {
    return "";
  }
};

// ── Componente principal ─────────────────────────────────────────────────────
export function AgendaAdmin({ setMsg, profileId, clientes: clientesProp, onBack }) {
  const myId = profileId || getProfileId();
  const _peekCitas = myId
    ? (dbPeek(`citas?nutriologo_id=eq.${myId}&order=fecha_hora.desc&select=id,cliente_id,fecha_hora,modalidad,estado,motivo_rechazo,duracion_minutos,created_at`) ||
       dbPeek(`citas?nutriologo_id=eq.${myId}&order=fecha_hora.desc&select=id,cliente_id,fecha_hora,modalidad,estado,motivo_rechazo,created_at`))
    : null;
  const _peekDisp = myId ? dbPeek(`disponibilidad?nutriologo_id=eq.${myId}&order=dia_semana.asc,hora_inicio.asc`) : null;
  const _peekClis = myId ? dbPeek(`clientes?nutriologo_id=eq.${myId}&order=created_at.asc`) : null;

  const [citas, setCitas]                   = useState(() => {
    if (!Array.isArray(_peekCitas)) return [];
    const now = new Date();
    return _peekCitas.map(cita => {
      const citaTime = new Date(cita.fecha_hora);
      if (cita.estado === 'pendiente' && citaTime < now) {
        return { ...cita, estado: 'cancelada' };
      }
      return cita;
    });
  });
  const [disponibilidad, setDisponibilidad] = useState(() => Array.isArray(_peekDisp) ? _peekDisp : []);
  const [clientes, setClientes]             = useState(() => {
    if (Array.isArray(clientesProp) && clientesProp.length > 0) return clientesProp;
    return Array.isArray(_peekClis) ? _peekClis : [];
  });

  useEffect(() => {
    if (Array.isArray(clientesProp)) {
      setClientes(clientesProp);
    }
  }, [clientesProp]);
  const [loading, setLoading]               = useState(() => _peekCitas === null);
  const hasLoadedRef                        = useRef(_peekCitas !== null);
  const autoCompletedIdsRef                 = useRef(new Set());
  const autoCanceledIdsRef                  = useRef(new Set());
  const [subTab, setSubTab]                 = useState("citas");   // "citas" | "horarios"
  const [filtro, setFiltro]                 = useState("todos");   // "todos" | "pendiente" | "confirmada" | "completada" | "cancelada" | "rechazada"
  const [searchCitas, setSearchCitas]       = useState("");
  const [filtroDiaHorario, setFiltroDiaHorario] = useState("todos");
  const [modalRechazo, setModalRechazo]     = useState(null);      // cita a rechazar
  const [motivoRechazo, setMotivoRechazo]   = useState("");
  const [saving, setSaving]                 = useState(false);
  const [confirmDelete, setConfirmDelete]   = useState(null);
  const brand = useBrand();
  const [showHorario, setShowHorario]       = useState(false);
  const [editingHorarioId, setEditingHorarioId] = useState(null);
  const [duracionGlobal, setDuracionGlobal] = useState(60);
  const [savingDuracion, setSavingDuracion] = useState(false);
  const [showNuevaCita, setShowNuevaCita]   = useState(false);
  const [allowOutsideHours, setAllowOutsideHours] = useState(false);
  const [nuevaCitaError, setNuevaCitaError] = useState("");
  const [horarioError, setHorarioError]     = useState("");
  const [nuevaCitaForm, setNuevaCitaForm]   = useState({
    cliente_id: "",
    fecha: "",
    hora: "",
    modalidad: "presencial",
    duracion_minutos: 60,
  });
  const [horarioForm, setHorarioForm]       = useState({
    dia_semana: 1,
    dias_semana: [1, 2, 3, 4, 5],
    hora_inicio: "09:00",
    hora_fin: "17:00",
    duracion_minutos: 60,
  });
  const [myProfile, setMyProfile]           = useState(null);
  const [selectedWaCita, setSelectedWaCita] = useState(null);
  const [expandedCitaId, setExpandedCitaId] = useState(null);

  useBackButton(!!modalRechazo, () => setModalRechazo(null), 25);
  useBackButton(showHorario, () => {
    setShowHorario(false);
    setEditingHorarioId(null);
  }, 20);
  useBackButton(showNuevaCita, () => setShowNuevaCita(false), 20);
  useBackButton(!!selectedWaCita, () => setSelectedWaCita(null), 25);

  // ── Carga de datos ──
  const loadProfile = useCallback(async () => {
    try {
      const rows = await dbGet(
        `profiles?id=eq.${myId}&select=id,nombre,email,nombre_marca,telefono,ubicacion_texto,mapa_url,duracion_cita`
      );
      if (rows && rows.length > 0) {
        setMyProfile(rows[0]);
        if (rows[0].duracion_cita) {
          setDuracionGlobal(Number(rows[0].duracion_cita));
        }
      }
    } catch {
      try {
        const rows = await dbGet(
          `profiles?id=eq.${myId}&select=id,nombre,email,nombre_marca,telefono,ubicacion_texto,mapa_url`
        );
        if (rows && rows.length > 0) setMyProfile(rows[0]);
      } catch {}
    }
  }, [myId]);

  const loadCitas = useCallback(async ({ forceFresh = false } = {}) => {
    try {
      const fetcher = forceFresh ? dbGetFresh : dbGet;
      const rows = await fetcher(
        `citas?nutriologo_id=eq.${myId}&order=fecha_hora.desc&select=id,cliente_id,fecha_hora,modalidad,estado,motivo_rechazo,duracion_minutos,created_at`
      ).catch(() =>
        fetcher(
          `citas?nutriologo_id=eq.${myId}&order=fecha_hora.desc&select=id,cliente_id,fecha_hora,modalidad,estado,motivo_rechazo,created_at`
        )
      );
      
      const now = new Date();
      if (Array.isArray(rows)) {
        for (const cita of rows) {
          const citaTime = new Date(cita.fecha_hora);
          // Si la cita estaba pendiente y ya pasó su fecha y hora, se autocancela
          if (cita.estado === 'pendiente' && citaTime < now) {
            cita.estado = 'cancelada';
            if (!autoCanceledIdsRef.current.has(cita.id)) {
              autoCanceledIdsRef.current.add(cita.id);
              dbPatch(`citas?id=eq.${cita.id}`, { estado: 'cancelada' }).catch(console.error);
            }
          }
          // Si la cita estaba confirmada y ya transcurrió su duración desde el inicio, pasa a completada
          else if (cita.estado === 'confirmada') {
            const diffMinutes = (now - citaTime) / (1000 * 60);
            const dur = Number(cita.duracion_minutos) || duracionGlobal || 60;
            if (diffMinutes >= dur) {
              cita.estado = 'completada';
              if (!autoCompletedIdsRef.current.has(cita.id)) {
                autoCompletedIdsRef.current.add(cita.id);
                dbPatch(`citas?id=eq.${cita.id}`, { estado: 'completada' }).catch(console.error);
              }
            }
          }
        }
      }
      
      setCitas(rows);
    } catch { }
  }, [myId, duracionGlobal]);

  const loadDisponibilidad = useCallback(async () => {
    try {
      const rows = await dbGet(`disponibilidad?nutriologo_id=eq.${myId}&order=dia_semana.asc,hora_inicio.asc`);
      setDisponibilidad(rows);
    } catch { }
  }, [myId]);

  const loadClientes = useCallback(async ({ forceFresh = false } = {}) => {
    if (!myId) return;
    if (!forceFresh && Array.isArray(clientesProp) && clientesProp.length > 0) return;
    try {
      const fetcher = forceFresh ? dbGetFresh : dbGet;
      const rows = await fetcher(`clientes?nutriologo_id=eq.${myId}&order=nombre.asc`);
      if (Array.isArray(rows)) {
        setClientes((prev) => {
          if (!Array.isArray(clientesProp) || clientesProp.length === 0) return rows;
          const byId = new Map(rows.map((r) => [r.id, r]));
          const merged = prev
            .filter((p) => p.nutriologo_id !== myId || byId.has(p.id))
            .map((p) => (byId.has(p.id) ? { ...p, ...byId.get(p.id) } : p));
          const existingIds = new Set(merged.map((p) => p.id));
          rows.forEach((r) => {
            if (!existingIds.has(r.id)) merged.push(r);
          });
          return merged;
        });
      }
    } catch { }
  }, [myId, clientesProp]);

  const load = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    await Promise.all([loadCitas(), loadDisponibilidad(), loadClientes(), loadProfile()]);
    hasLoadedRef.current = true;
    setLoading(false);
  }, [loadCitas, loadDisponibilidad, loadClientes, loadProfile]);

  useEffect(() => {
    if (showNuevaCita) {
      loadClientes({ forceFresh: true });
      loadCitas({ forceFresh: true });
    }
  }, [showNuevaCita, loadClientes, loadCitas]);

  useEffect(() => {
    load();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["citas", "disponibilidad", "clientes", "profiles", "*"].includes(table)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!table || table === "*") {
          loadCitas();
          loadDisponibilidad();
          loadClientes({ forceFresh: true });
          loadProfile();
        } else if (table === "citas") loadCitas();
        else if (table === "disponibilidad") loadDisponibilidad();
        else if (table === "clientes") loadClientes({ forceFresh: true });
        else if (table === "profiles") loadProfile();
      }, 250);
    };
    const onExpedienteUpdated = () => loadClientes({ forceFresh: true });
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    window.addEventListener("flux:expediente-updated", onExpedienteUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
      window.removeEventListener("flux:expediente-updated", onExpedienteUpdated);
    };
  }, [load, loadCitas, loadDisponibilidad, loadClientes, loadProfile]);

  // ── Acciones ──
  const confirmar = async (cita) => {
    setSaving(true);
    try {
      await dbPatch(`citas?id=eq.${cita.id}`, { estado:"confirmada" });
      
      // Notify patient (non-blocking)
      const cInfo = clientes.find(c => c.id === cita.cliente_id);
      if (cInfo && cInfo.auth_id) {
        try {
          await dbPost("notificaciones", {
            profile_id: cInfo.auth_id,
            titulo:"Cita Confirmada",
            mensaje: `Tu nutriólogo ha confirmado tu cita para el ${new Date(cita.fecha_hora).toLocaleDateString('es-ES')}.`,
            tipo:"plan",
            link_url:"agenda",
            entidad_id: cita.id
          }, { headers: { Prefer: "return=minimal" } });
        } catch (notifErr) {
          console.warn("No se pudo enviar notificación de cita:", notifErr);
        }
      }

      setMsg("✓ Cita confirmada. Puedes enviar la confirmación con ubicación por WhatsApp.");
      loadCitas();
    } catch (e) { setMsg(e.message); }
    setSaving(false);
  };

  const marcarCompletada = async (cita) => {
    setSaving(true);
    try {
      await dbPatch(`citas?id=eq.${cita.id}`, { estado:"completada" });
      setMsg("Cita marcada como completada. El paciente ahora puede calificarla.");
      loadCitas();
    } catch (e) { setMsg(e.message); }
    setSaving(false);
  };

  const rechazar = async () => {
    if (!motivoRechazo.trim()) { setMsg("Escribe el motivo del rechazo"); return; }
    setSaving(true);
    try {
      await dbPatch(`citas?id=eq.${modalRechazo.id}`, { estado:"rechazada", motivo_rechazo: motivoRechazo });
      
      // Notify patient (non-blocking)
      const cInfo = clientes.find(c => c.id === modalRechazo.cliente_id);
      if (cInfo && cInfo.auth_id) {
        try {
          await dbPost("notificaciones", {
            profile_id: cInfo.auth_id,
            titulo:"Cita Rechazada",
            mensaje: `Tu cita ha sido rechazada: ${motivoRechazo}`,
            tipo:"alerta",
            link_url:"agenda",
            entidad_id: modalRechazo.id
          }, { headers: { Prefer: "return=minimal" } });
        } catch (notifErr) {
          console.warn("No se pudo enviar notificación de rechazo:", notifErr);
        }
      }

      setMsg("Cita rechazada");
      setModalRechazo(null); setMotivoRechazo("");
      loadCitas();
    } catch (e) { setMsg(e.message); }
    setSaving(false);
  };

  const cancelar = async (cita) => {
    setSaving(true);
    try {
      await dbPatch(`citas?id=eq.${cita.id}`, { estado:"cancelada" });
      setMsg("Cita cancelada");
      loadCitas();
    } catch (e) { setMsg(e.message); }
    setSaving(false);
  };

  const guardarDuracionGlobal = async (nuevaDuracion) => {
    const val = Number(nuevaDuracion);
    setDuracionGlobal(val);
    setSavingDuracion(true);
    try {
      await dbPatch(`profiles?id=eq.${myId}`, { duracion_cita: val });
      setMsg("Duración de consultas actualizada a " + val + " min");
    } catch {
      setMsg("Duración guardada");
    } finally {
      setSavingDuracion(false);
    }
  };

  const abrirNuevoHorario = () => {
    setEditingHorarioId(null);
    setHorarioError("");
    setHorarioForm({
      dia_semana: 1,
      dias_semana: [1, 2, 3, 4, 5],
      hora_inicio: "09:00",
      hora_fin: "17:00",
      duracion_minutos: duracionGlobal || 60,
    });
    setShowHorario(true);
  };

  const abrirEditarHorario = (h) => {
    setEditingHorarioId(h.id);
    setHorarioError("");
    setHorarioForm({
      dia_semana: h.dia_semana,
      dias_semana: [h.dia_semana],
      hora_inicio: h.hora_inicio?.slice(0, 5) || "09:00",
      hora_fin: h.hora_fin?.slice(0, 5) || "17:00",
      duracion_minutos: h.duracion_minutos || duracionGlobal || 60,
    });
    setShowHorario(true);
  };

  const abrirNuevaCita = () => {
    setNuevaCitaError("");
    setAllowOutsideHours(false);
    setNuevaCitaForm({
      cliente_id: "",
      fecha: "",
      hora: "",
      modalidad: "presencial",
      duracion_minutos: duracionGlobal || 60,
    });
    setShowNuevaCita(true);
  };

  const guardarHorario = async () => {
    setHorarioError("");
    if (horarioForm.hora_inicio >= horarioForm.hora_fin) {
      const errText = "La hora de fin debe ser posterior a la hora de inicio.";
      setHorarioError(errText);
      setMsg("❌ " + errText);
      return;
    }

    const dias = editingHorarioId ? [Number(horarioForm.dia_semana)] : (horarioForm.dias_semana || []);
    if (!dias || dias.length === 0) {
      const errText = "Selecciona al menos un día de la semana.";
      setHorarioError(errText);
      setMsg("⚠️ " + errText);
      return;
    }

    // Validar que no se traslape con bloques existentes en los mismos días
    for (const d of dias) {
      const overlap = (disponibilidad || []).find((h) => {
        if (editingHorarioId && String(h.id) === String(editingHorarioId)) return false;
        if (Number(h.dia_semana) !== Number(d)) return false;
        const existIni = (h.hora_inicio || "").slice(0, 5);
        const existFin = (h.hora_fin || "").slice(0, 5);
        return horarioForm.hora_inicio < existFin && horarioForm.hora_fin > existIni;
      });
      if (overlap) {
        const existIni = (overlap.hora_inicio || "").slice(0, 5);
        const existFin = (overlap.hora_fin || "").slice(0, 5);
        const errText = `Este horario se traslapa con el bloque existente de ${DIAS_FULL[Number(d)]} (${existIni} – ${existFin}).`;
        setHorarioError(errText);
        setMsg("⚠️ " + errText);
        return;
      }
    }

    setSaving(true);
    const durMin = Number(horarioForm.duracion_minutos) || duracionGlobal || 60;

    // Sincronizar también la duración elegida en el perfil del especialista
    if (durMin && myId) {
      setDuracionGlobal(durMin);
      dbPatch(`profiles?id=eq.${myId}`, { duracion_cita: durMin }).catch(() => {});
    }

    try {
      if (editingHorarioId) {
        const payload = {
          dia_semana: Number(horarioForm.dia_semana),
          hora_inicio: horarioForm.hora_inicio,
          hora_fin: horarioForm.hora_fin,
          duracion_minutos: durMin,
        };
        await dbPatch(`disponibilidad?id=eq.${editingHorarioId}`, payload);
        setMsg("Horario actualizado");
      } else {
        const inserts = dias.map(d => ({
          nutriologo_id: myId,
          dia_semana: Number(d),
          hora_inicio: horarioForm.hora_inicio,
          hora_fin: horarioForm.hora_fin,
          duracion_minutos: durMin,
        }));
        await dbPost("disponibilidad", inserts);
        setMsg(dias.length === 1 ? "Horario guardado" : `Disponibilidad agregada para ${dias.length} días`);
      }
      setShowHorario(false);
      setEditingHorarioId(null);
      await loadDisponibilidad();
    } catch (e) {
      // Fallback si la columna duracion_minutos aún no está en Supabase
      try {
        if (editingHorarioId) {
          const payload = {
            dia_semana: Number(horarioForm.dia_semana),
            hora_inicio: horarioForm.hora_inicio,
            hora_fin: horarioForm.hora_fin,
          };
          await dbPatch(`disponibilidad?id=eq.${editingHorarioId}`, payload);
        } else {
          const inserts = dias.map(d => ({
            nutriologo_id: myId,
            dia_semana: Number(d),
            hora_inicio: horarioForm.hora_inicio,
            hora_fin: horarioForm.hora_fin,
          }));
          await dbPost("disponibilidad", inserts);
        }
        setMsg("Horario guardado");
        setShowHorario(false);
        setEditingHorarioId(null);
        await loadDisponibilidad();
      } catch (err2) {
        setMsg(err2.message || "Error al guardar horario");
      }
    }
    setSaving(false);
  };

  const crearCitaManual = async () => {
    setNuevaCitaError("");
    if (!nuevaCitaForm.cliente_id || !nuevaCitaForm.fecha || !nuevaCitaForm.hora) {
      const errText = "Selecciona paciente, fecha y horario disponible.";
      setNuevaCitaError(errText);
      setMsg("⚠️ " + errText);
      return;
    }
    const [y, mo, dDay] = nuevaCitaForm.fecha.split("-").map(Number);
    const [h, m] = nuevaCitaForm.hora.split(":").map(Number);
    const startObj = new Date(y, mo - 1, dDay, h, m, 0);
    const fechaHora = startObj.toISOString();
    const durMin = Number(nuevaCitaForm.duracion_minutos) || duracionGlobal || 60;
    const newStartMs = startObj.getTime();
    const newEndMs = newStartMs + durMin * 60000;

    setSaving(true);

    // Revalidar en vivo contra BD para evitar condiciones de carrera o citas recién solicitadas
    let citasParaValidar = citas || [];
    try {
      const freshActive = await dbGetFresh(
        `citas?nutriologo_id=eq.${myId}&estado=in.(pendiente,confirmada)&select=id,cliente_id,fecha_hora,estado,duracion_minutos`
      ).catch(() =>
        dbGetFresh(
          `citas?nutriologo_id=eq.${myId}&estado=in.(pendiente,confirmada)&select=id,cliente_id,fecha_hora,estado`
        )
      );
      if (Array.isArray(freshActive)) citasParaValidar = freshActive;
    } catch {}

    const citaEnConflicto = citasParaValidar.find(c => {
      if (c.estado !== "confirmada" && c.estado !== "pendiente") return false;
      const cStartMs = new Date(c.fecha_hora).getTime();
      const cDur = Number(c.duracion_minutos) || duracionGlobal || 60;
      const cEndMs = cStartMs + cDur * 60000;
      return newStartMs < cEndMs && newEndMs > cStartMs;
    });

    if (citaEnConflicto) {
      const pacConflict = clienteNombreCorto(citaEnConflicto.cliente_id);
      const errText = `Ya existe una cita ${citaEnConflicto.estado} con ${pacConflict} en ese horario.`;
      setNuevaCitaError(errText);
      setMsg("⚠️ " + errText);
      setSaving(false);
      loadCitas({ forceFresh: true });
      return;
    }

    const payload = {
      cliente_id: nuevaCitaForm.cliente_id,
      nutriologo_id: myId,
      fecha_hora: fechaHora,
      modalidad: nuevaCitaForm.modalidad || "presencial",
      estado: "confirmada",
      duracion_minutos: durMin,
    };

    try {
      try {
        await dbPost("citas", payload);
      } catch {
        delete payload.duracion_minutos;
        await dbPost("citas", payload);
      }

      // Notificar al paciente (non-blocking)
      const cInfo = clientes.find((c) => c.id === nuevaCitaForm.cliente_id);
      if (cInfo && cInfo.auth_id) {
        try {
          await dbPost("notificaciones", {
            profile_id: cInfo.auth_id,
            titulo: "Cita Agendada",
            mensaje: `Tu especialista ha programado una cita para el ${new Date(fechaHora).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })} a las ${nuevaCitaForm.hora}.`,
            tipo: "plan",
            link_url: "agenda",
          }, { headers: { Prefer: "return=minimal" } });
        } catch {}
      }

      setMsg("Cita agendada con éxito");
      setShowNuevaCita(false);
      setNuevaCitaError("");
      setNuevaCitaForm({
        cliente_id: "",
        fecha: "",
        hora: "",
        modalidad: "presencial",
        duracion_minutos: duracionGlobal || 60,
      });
      loadCitas({ forceFresh: true });
    } catch (e) {
      const errText = e.message || "Error al agendar cita";
      setNuevaCitaError(errText);
      setMsg(errText);
    } finally {
      setSaving(false);
    }
  };

  const eliminarHorario = (id) => {
    setConfirmDelete({
      title: "¿Eliminar horario?",
      description: "Este bloque de disponibilidad se eliminará.",
      confirmText: "Eliminar horario",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        try {
          await dbDel(`disponibilidad?id=eq.${id}`);
          setMsg("Horario eliminado");
          setConfirmDelete(null);
          loadDisponibilidad();
        } catch (e) { setMsg(e.message); }
      }
    });
  };

  // ── Helpers de render ──
  const clienteInfo = (id) => clientes.find(c => c.id === id) || null;
  const clienteNombre = (id) => clienteInfo(id)?.nombre || "Cliente";
  const clienteNombreCorto = (id) => {
    const c = clienteInfo(id);
    if (!c) return "Cliente";
    return formatShortName(c.nombre, c.apellidos) || c.nombre || "Cliente";
  };
  const clienteTelefono = (id) => clienteInfo(id)?.telefono;

  const getCitaWhatsAppMeta = (cita) => {
    if (cita.estado === "pendiente") {
      return { tipo: "confirmacion", label: "Confirmar WhatsApp", mobileLabel: "Confirmar", isActive: true };
    }
    if (cita.estado === "confirmada") {
      return { tipo: "recordatorio", label: "Recordatorio WhatsApp", mobileLabel: "Recordar", isActive: true };
    }
    return { tipo: "seguimiento", label: "Contactar WhatsApp", mobileLabel: "WhatsApp", isActive: false };
  };

  const renderClienteAvatar = (cli, displayName, sizeCls = "w-11 h-11 rounded-2xl") => {
    const avatarSrc = cli?.avatar_url || cli?.foto_url;
    const initials = getInitials(cli?.nombre || displayName);
    if (avatarSrc) {
      return (
        <CachedImage
          src={avatarSrc}
          alt={displayName}
          className={`${sizeCls} object-cover border border-slate-200/80 shadow-2xs bg-[#F7F9FC] shrink-0`}
          fallback={
            <div className={`${sizeCls} bg-gradient-to-br from-blue-50 to-indigo-100/80 border border-blue-200/60 flex items-center justify-center text-[var(--brand-primary)] font-black text-xs tracking-wide shadow-2xs shrink-0`}>
              {initials}
            </div>
          }
        />
      );
    }
    return (
      <div className={`${sizeCls} bg-gradient-to-br from-blue-50 to-indigo-100/80 border border-blue-200/60 flex items-center justify-center text-[var(--brand-primary)] font-black text-xs tracking-wide shadow-2xs shrink-0`}>
        {initials}
      </div>
    );
  };

  const pacientesList = useMemo(() => {
    const list = Array.isArray(clientes) ? clientes : [];
    const myEmailNorm = (myProfile?.email || getJwtEmail()).trim().toLowerCase();
    return list
      .filter(c => {
        if (!c) return false;
        // Mostrar estrictamente solo pacientes asignados a este especialista / clínica
        if (myId && c.nutriologo_id !== myId) return false;
        // Excluir al propio especialista / nutriólogo (atleta sombra o cuenta personal)
        if (c.auth_id && c.auth_id === myId) return false;
        if (c.id === myId) return false;
        if (c.objetivo === "Mi entrenamiento personal") return false;
        if (myEmailNorm && (c.email || "").trim().toLowerCase() === myEmailNorm) return false;
        return true;
      })
      .sort((a, b) =>
        formatShortName(a.nombre, a.apellidos).localeCompare(
          formatShortName(b.nombre, b.apellidos),
          "es"
        )
      );
  }, [clientes, myId, myProfile?.email]);

  const buildCitaWhatsAppMessage = useCallback((cita, tipo = "confirmacion") => {
    const cName = clienteNombre(cita.cliente_id);
    const primerNombre = (cName || "campeón").trim().split(" ")[0];
    const remitente = myProfile?.nombre_marca || myProfile?.nombre || "tu especialista";
    const dia = fmtCitaDia(cita.fecha_hora);
    const hora = fmtCitaHora(cita.fecha_hora);
    const isVirtual = cita.modalidad === "virtual";

    if (tipo === "confirmacion") {
      if (isVirtual) {
        return `¡Hola ${primerNombre}! 👋 Te confirmo tu cita virtual con ${remitente} para el ${dia} a las ${hora}.\n💻 La sesión será por videollamada; te compartiré el enlace previo a la consulta.\nPor favor ten a la mano tus dudas o notas. ¡Nos vemos pronto!`;
      } else {
        const ubicacion = myProfile?.ubicacion_texto || "Consultorio";
        const mapaUrl = myProfile?.mapa_url;
        return `¡Hola ${primerNombre}! 👋 Te confirmo tu cita presencial con ${remitente} para el ${dia} a las ${hora}.\n📍 Ubicación: ${ubicacion}\n${mapaUrl ? `🗺️ Ver en Google Maps: ${mapaUrl}\n` : ''}Por favor llega 5 minutos antes. Si necesitas reprogramar, avísame con anticipación. ¡Te esperamos con gusto!`;
      }
    }

    if (tipo === "recordatorio") {
      const d = new Date(cita.fecha_hora);
      const now = new Date();
      const esHoy = d.toDateString() === now.toDateString();
      const diaTexto = esHoy ? "HOY" : `el ${dia}`;
      const modTexto = isVirtual ? "Virtual" : "Presencial";
      const mapaUrl = !isVirtual ? myProfile?.mapa_url : null;

      return `¡Hola ${primerNombre}! 👋 Te recordamos tu cita ${diaTexto} a las ${hora} (${modTexto}).\n${mapaUrl ? `📍 Ubicación: ${mapaUrl}\n` : ''}Por favor confírmanos respondiendo a este mensaje si todo sigue en pie. ¡Saludos!`;
    }

    return `¡Hola ${primerNombre}! 👋 Te saluda ${remitente}. Respecto a tu cita del ${dia} a las ${hora}, quedo atento por si gustas reagendar o revisar cualquier detalle.`;
  }, [clientes, myProfile]);

  const citasFiltradas = useMemo(() => {
    const q = searchCitas.trim().toLowerCase();
    return citas.filter((c) => {
      if (filtro !== "todos" && c.estado !== filtro) return false;
      if (!q) return true;
      const cli = clientes.find((x) => x.id === c.cliente_id);
      const fullName = (cli?.nombre || "").toLowerCase();
      const shortName = cli ? formatShortName(cli.nombre, cli.apellidos).toLowerCase() : "";
      const tel = (cli?.telefono || "").toLowerCase();
      const email = (cli?.email || "").toLowerCase();
      return fullName.includes(q) || shortName.includes(q) || tel.includes(q) || email.includes(q);
    });
  }, [citas, filtro, searchCitas, clientes]);

  const disponibilidadFiltrada = useMemo(() => {
    if (filtroDiaHorario === "todos") return disponibilidad;
    return disponibilidad.filter((h) => Number(h.dia_semana) === Number(filtroDiaHorario));
  }, [disponibilidad, filtroDiaHorario]);

  // Slots reactivos para "Agendar Cita" (respetan duración elegida, disponibilidad y bloqueos en vivo)
  const adminSlotsInfo = useMemo(() => {
    const fecha = nuevaCitaForm.fecha;
    if (!fecha) return { slots: [], hasScheduleForDay: false, usingOutsideHours: false };

    const [y, mo, dDay] = fecha.split("-").map(Number);
    if (!y || !mo || !dDay) return { slots: [], hasScheduleForDay: false, usingOutsideHours: false };

    const diaSemana = new Date(y, mo - 1, dDay, 12, 0, 0).getDay();
    const reglas = (disponibilidad || [])
      .filter((d) => Number(d.dia_semana) === diaSemana)
      .sort((a, b) => (a.hora_inicio || "").localeCompare(b.hora_inicio || ""));
    const hasScheduleForDay = reglas.length > 0;
    const usingOutsideHours = !hasScheduleForDay || allowOutsideHours;
    const windows = usingOutsideHours
      ? [{ hora_inicio: "06:00", hora_fin: "22:00" }]
      : reglas;

    const stepMin = Math.max(15, Number(nuevaCitaForm.duracion_minutos) || Number(duracionGlobal) || 60);
    const nowMs = Date.now();
    const slotMap = new Map();

    for (const win of windows) {
      const [hIni, mIni] = (win.hora_inicio || "09:00").split(":").map(Number);
      const [hFin, mFin] = (win.hora_fin || "17:00").split(":").map(Number);
      let mins = hIni * 60 + mIni;
      const fin = hFin * 60 + mFin;
      while (mins + stepMin <= fin) {
        const hh = Math.floor(mins / 60);
        const mm = mins % 60;
        const hStr = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
        const slotStartMs = new Date(y, mo - 1, dDay, hh, mm, 0).getTime();
        const slotEndMs = slotStartMs + stepMin * 60000;
        const pasado = slotStartMs < nowMs;

        const conflict = (citas || []).find((c) => {
          if (c.estado !== "confirmada" && c.estado !== "pendiente") return false;
          if (!c.fecha_hora) return false;
          const cStartMs = new Date(c.fecha_hora).getTime();
          const cDur = Number(c.duracion_minutos) || Number(duracionGlobal) || 60;
          const cEndMs = cStartMs + cDur * 60000;
          return slotStartMs < cEndMs && slotEndMs > cStartMs;
        });

        const ocupado = Boolean(conflict);
        const conflictNombre = conflict ? clienteNombreCorto(conflict.cliente_id) : "";
        const prev = slotMap.get(hStr);
        if (!prev || (!prev.ocupado && ocupado)) {
          slotMap.set(hStr, {
            hora: hStr,
            ocupado,
            pasado,
            disabled: ocupado || pasado,
            conflictNombre,
            conflictEstado: conflict?.estado || "",
          });
        }
        mins += stepMin;
      }
    }

    const slots = Array.from(slotMap.values()).sort((a, b) => a.hora.localeCompare(b.hora));
    return { slots, hasScheduleForDay, usingOutsideHours };
  }, [nuevaCitaForm.fecha, nuevaCitaForm.duracion_minutos, disponibilidad, citas, duracionGlobal, allowOutsideHours, clientes]);

  // Limpiar hora seleccionada si dejó de estar disponible al cambiar fecha o duración
  useEffect(() => {
    if (!showNuevaCita || !nuevaCitaForm.fecha || !nuevaCitaForm.hora) return;
    const stillValid = adminSlotsInfo.slots.some(
      (s) => s.hora === nuevaCitaForm.hora && !s.disabled
    );
    if (!stillValid) {
      setNuevaCitaForm((p) => (p.hora ? { ...p, hora: "" } : p));
    }
  }, [showNuevaCita, nuevaCitaForm.fecha, nuevaCitaForm.hora, adminSlotsInfo.slots]);

  // ── Render ──
  return (
    <div className="w-full max-w-full min-w-0 flex-1 min-h-full flex flex-col overflow-x-hidden bg-white md:bg-[#F7F9FC]">
      {/* ── CABECERA BLANCA UNIFICADA (estándar Directorio y Mis Plantillas) ── */}
      <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-8 md:pb-6 bg-white flux-hairline-b flex flex-col gap-2.5 md:gap-4 shrink-0">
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
            Agenda y Disponibilidad
          </h1>
          <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
            Gestiona tus citas programadas y horarios de atención
          </p>
        </div>

        {subTab === "citas" ? (
          <>
            {/* Fila 1: Buscador ancho + Botón primario */}
            <div className="flex items-center gap-2 sm:gap-3 w-full">
              <div className="relative flex-1 min-w-0">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
                <input
                  type="text"
                  placeholder="Buscar por paciente..."
                  value={searchCitas}
                  onChange={(e) => setSearchCitas(e.target.value)}
                  className="w-full h-[42px] bg-[#F8FAFC] border border-[#E2E8F0] text-[#0B1929] text-sm rounded-xl pl-10 pr-8 outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15 transition-all placeholder:text-[#9BA5B0]"
                />
                {searchCitas && (
                  <button
                    type="button"
                    onClick={() => setSearchCitas("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BA5B0] hover:text-[#0B1929] p-0.5 cursor-pointer"
                    title="Limpiar búsqueda"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={abrirNuevaCita}
                className="flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white w-[42px] sm:w-auto h-[42px] sm:px-4 rounded-xl text-sm font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0 cursor-pointer"
                title="Agendar cita"
                aria-label="Agendar cita"
              >
                <Plus size={18} strokeWidth={2.5} className="shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">Agendar cita</span>
              </button>
            </div>

            {/* Fila 2: Switch principal */}
            <div className="flex items-center">
              <div className="inline-flex gap-1 bg-[#F0F4FA] p-1 rounded-xl h-[42px] items-stretch w-full sm:w-max">
                {[["citas","Citas"], ["horarios","Horarios"]].map(([k, lb]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSubTab(k)}
                    className={`flex-1 sm:flex-none px-4 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center justify-center ${
                      subTab === k
                        ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                        : "text-[#6B7A8D] hover:text-[#0B1929]"
                    }`}
                  >
                    {lb}
                  </button>
                ))}
              </div>
            </div>

            {/* Fila 3: Filtros de estado dentro de la cabecera blanca */}
            {!loading && (
              <div className="-mx-4 md:mx-0">
                <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
                  {[
                    ["todos", `Todas (${citas.length})`],
                    ["pendiente", `Pendientes (${citas.filter(c => c.estado === "pendiente").length})`],
                    ["confirmada", `Confirmadas (${citas.filter(c => c.estado === "confirmada").length})`],
                    ["completada", `Completadas (${citas.filter(c => c.estado === "completada").length})`],
                    ["cancelada", `Canceladas (${citas.filter(c => c.estado === "cancelada").length})`],
                    ["rechazada", `Rechazadas (${citas.filter(c => c.estado === "rechazada").length})`],
                  ].map(([k, lb]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setFiltro(k)}
                      className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                        filtro === k
                          ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                          : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#E8F1FB]"
                      }`}
                    >
                      {lb}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Fila 1 (Horarios): Switch + Botón primario (sin buscador) */}
            <div className="flex items-center justify-between gap-2 sm:gap-3 w-full">
              <div className="flex gap-1 bg-[#F0F4FA] p-1 rounded-xl flex-1 sm:flex-none h-[42px] items-stretch">
                {[["citas","Citas"], ["horarios","Horarios"]].map(([k, lb]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSubTab(k)}
                    className={`flex-1 sm:flex-none px-4 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center justify-center ${
                      subTab === k
                        ? "bg-white text-[var(--brand-primary)] shadow-sm font-bold"
                        : "text-[#6B7A8D] hover:text-[#0B1929]"
                    }`}
                  >
                    {lb}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={abrirNuevoHorario}
                className="flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white w-[42px] sm:w-auto h-[42px] sm:px-4 rounded-xl text-sm font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0 cursor-pointer"
                title="Agregar horario"
                aria-label="Agregar horario"
              >
                <Plus size={18} strokeWidth={2.5} className="shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">Agregar horario</span>
              </button>
            </div>

            {/* Fila 2 (Horarios): Filtros por día dentro de la cabecera blanca */}
            {!loading && disponibilidad.length > 0 && (
              <div className="-mx-4 md:mx-0">
                <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
                  <button
                    type="button"
                    onClick={() => setFiltroDiaHorario("todos")}
                    className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                      filtroDiaHorario === "todos"
                        ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                        : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#E8F1FB]"
                    }`}
                  >
                    Todos ({disponibilidad.length})
                  </button>
                  {DIAS_CONFIG.map((d) => {
                    const count = disponibilidad.filter((h) => Number(h.dia_semana) === d.id).length;
                    const active = Number(filtroDiaHorario) === d.id && filtroDiaHorario !== "todos";
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setFiltroDiaHorario(d.id)}
                        className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                          active
                            ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                            : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#E8F1FB]"
                        }`}
                      >
                        {d.label} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── CUERPO DE CONTENIDO ── */}
      <div className="flex-1 w-full min-w-0 max-w-full p-0 md:p-8 pb-28 md:pb-8 flex flex-col">
      {loading ? (
        <div className="px-4 md:px-0">
          <ListSkeleton rows={4} />
        </div>
      ) : subTab === "citas" ? (
        // ── Vista de Citas ──────────────────────────────────────────────────
        <div>
          {citasFiltradas.length === 0 ? (
            <div className="mx-4 md:mx-0 text-center py-16 bg-slate-50 rounded-2xl border border-slate-200">
              <div className="text-[15px] font-semibold text-[#6B7A8D]">No hay citas en esta categoría</div>
            </div>
          ) : (
            <div className="flex flex-col gap-0 md:gap-3">
              {citasFiltradas.map((cita, i) => {
                const estado = ESTADO_COLOR[cita.estado] || ESTADO_COLOR.cancelada;
                const StateIcon = estado.Icon;
                const cli = clienteInfo(cita.cliente_id);
                const fullName = cli?.nombre || "Cliente";
                const shortName = clienteNombreCorto(cita.cliente_id);
                const tel = cli?.telefono;
                const waMeta = getCitaWhatsAppMeta(cita);

                const renderWaButton = (isMobile = false) => {
                  if (!tel) return null;
                  const waHref = `https://wa.me/${sanitizeWhatsAppPhone(tel)}?text=${encodeURIComponent(
                    buildCitaWhatsAppMessage(cita, waMeta.tipo)
                  )}`;
                  const primaryTone =
                    cita.estado === "pendiente"
                      ? "bg-[#25D366] hover:bg-[#20bd5a] text-white border-transparent"
                      : "bg-emerald-600 hover:bg-emerald-700 text-white border-transparent";
                  const chevronTone =
                    cita.estado === "pendiente"
                      ? "bg-[#20bd5a] hover:bg-[#1caa50] text-white border-l border-white/20"
                      : "bg-emerald-700 hover:bg-emerald-800 text-white border-l border-white/20";

                  return (
                    <div
                      className={`inline-flex items-stretch overflow-hidden shrink-0 ${
                        isMobile ? "h-6 rounded-lg shadow-2xs" : "h-7 rounded-lg shadow-2xs"
                      } ${waMeta.isActive ? "" : "border border-emerald-200 bg-emerald-50/80"}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-flex items-center gap-1 font-bold transition-colors whitespace-nowrap ${
                          isMobile ? "text-[11px] px-2" : "text-xs px-2.5 gap-1.5"
                        } ${
                          waMeta.isActive
                            ? primaryTone
                            : "text-emerald-700 hover:bg-emerald-100/80"
                        }`}
                        title="Enviar mensaje por WhatsApp"
                      >
                        <MessageCircle className={isMobile ? "w-3 h-3 shrink-0" : "w-3.5 h-3.5 shrink-0"} />
                        <span>{isMobile ? waMeta.mobileLabel : waMeta.label}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setSelectedWaCita(cita)}
                        className={`flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                          isMobile ? "w-5" : "w-7"
                        } ${
                          waMeta.isActive
                            ? chevronTone
                            : "text-emerald-700 hover:bg-emerald-100/80 border-l border-emerald-200"
                        }`}
                        title="Opciones de plantilla WhatsApp"
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                    </div>
                  );
                };

                const actionButtons =
                  cita.estado === "pendiente" ? (
                    <>
                      <Btn small grad onClick={() => confirmar(cita)} disabled={saving}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Confirmar
                      </Btn>
                      <Btn small outline danger onClick={() => { setModalRechazo(cita); setMotivoRechazo(""); }}>
                        <XCircle className="w-3.5 h-3.5" /> Rechazar
                      </Btn>
                    </>
                  ) : cita.estado === "confirmada" ? (
                    <>
                      <button onClick={() => marcarCompletada(cita)} disabled={saving} className="text-[11px] font-bold bg-slate-50 text-[var(--brand-primary)] border border-slate-200 hover:bg-slate-100 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer">
                        <CheckCircle2 size={12} /> Completada
                      </button>
                      <button onClick={() => cancelar(cita)} disabled={saving} className="text-[11px] font-bold bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer">
                        <Ban size={12} /> Cancelar
                      </button>
                    </>
                  ) : null;

                const isExpanded = expandedCitaId === cita.id;
                const citaDur = Number(cita.duracion_minutos) || duracionGlobal || 60;
                const mobileWaHref = tel
                  ? `https://wa.me/${sanitizeWhatsAppPhone(tel)}?text=${encodeURIComponent(buildCitaWhatsAppMessage(cita, waMeta.tipo))}`
                  : null;
                const mobileCitaMenuItems = [
                  ...(cita.estado === "pendiente"
                    ? [
                        {
                          id: "reject",
                          label: "Rechazar solicitud",
                          icon: <XCircle size={15} />,
                          danger: true,
                          onClick: () => { setModalRechazo(cita); setMotivoRechazo(""); },
                        },
                      ]
                    : []),
                  ...(cita.estado === "confirmada"
                    ? [
                        {
                          id: "complete",
                          label: "Marcar completada",
                          icon: <CheckCircle2 size={15} />,
                          onClick: () => marcarCompletada(cita),
                        },
                        {
                          id: "cancel",
                          label: "Cancelar cita",
                          icon: <Ban size={15} />,
                          danger: true,
                          onClick: () => cancelar(cita),
                        },
                      ]
                    : []),
                  ...(mobileWaHref
                    ? [
                        {
                          id: "wa_quick",
                          label: `WhatsApp (${waMeta.mobileLabel})`,
                          icon: <MessageCircle size={15} />,
                          onClick: () => window.open(mobileWaHref, "_blank", "noopener,noreferrer"),
                        },
                        {
                          id: "wa_templates",
                          label: "Plantillas WhatsApp",
                          icon: <ClipboardList size={15} />,
                          onClick: () => setSelectedWaCita(cita),
                        },
                      ]
                    : []),
                ];

                return (
                  <div key={cita.id} className="animate-in bg-white rounded-none md:rounded-2xl border-b border-[rgba(15,23,42,0.06)] last:border-b-0 md:border md:border-[rgba(15,23,42,0.08)] px-4 py-3 md:p-4 relative overflow-hidden shadow-none md:shadow-xs hover:border-[var(--brand-primary)]/40 hover:shadow-sm transition-all" style={{ animationDelay: `${i * 0.04}s` }}>
                    {/* ── VISTA MÓVIL (Minimal-Editorial + Regla 1 + ⋮) ── */}
                    <div
                      className="md:hidden cursor-pointer select-none"
                      onClick={() => setExpandedCitaId((prev) => (prev === cita.id ? null : cita.id))}
                    >
                      <div className="flex items-center gap-3">
                        {renderClienteAvatar(cli, shortName, "w-11 h-11 rounded-2xl")}

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-[15px] text-[#0B1929] leading-tight truncate" title={fullName}>
                              {shortName}
                            </span>
                            <span className={`text-[11px] font-semibold shrink-0 ${estado.text}`}>
                              · {estado.label}
                            </span>
                          </div>
                          <p className="text-xs text-[#6B7A8D] truncate mt-0.5 flex items-center gap-1">
                            <Clock3 className="w-3 h-3 shrink-0" />
                            <span>{fmtFechaHora(cita.fecha_hora)}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {cita.estado === "pendiente" ? (
                            <button
                              type="button"
                              onClick={() => confirmar(cita)}
                              disabled={saving}
                              className="h-9 px-3 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer shrink-0"
                            >
                              Confirmar
                            </button>
                          ) : mobileWaHref ? (
                            <a
                              href={mobileWaHref}
                              target="_blank"
                              rel="noreferrer"
                              className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-[#25D366] text-[#16A34A] hover:text-white flex items-center justify-center transition-colors shrink-0"
                              title="Enviar WhatsApp"
                              aria-label="Enviar WhatsApp"
                            >
                              <MessageCircle size={16} />
                            </a>
                          ) : null}
                          {mobileCitaMenuItems.length > 0 && (
                            <ActionMenu
                              title={shortName}
                              size="md"
                              variant="subtle"
                              buttonLabel={`Acciones para cita de ${shortName}`}
                              items={mobileCitaMenuItems}
                            />
                          )}
                        </div>
                      </div>

                      {/* Detalle desplegable inline (solo móvil, limpio sin pared de pills) */}
                      {isExpanded && (
                        <div
                          className="mt-2.5 pt-2.5 pl-14 flux-hairline-t space-y-1.5 animate-in fade-in duration-150"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <p className="text-xs text-[#6B7A8D] font-medium">
                            <span className={`font-semibold ${estado.text}`}>{estado.label}</span>
                            {" · "}
                            {cita.modalidad === "virtual" ? "Virtual" : "Presencial"}
                            {" · "}
                            <span className="flux-num">{citaDur} min</span>
                          </p>

                          <div className="text-xs text-[#6B7A8D] flex items-center gap-1.5">
                            {cita.modalidad === "virtual" ? (
                              <>
                                <Monitor className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                                <span>Consulta en línea (videollamada)</span>
                              </>
                            ) : (
                              <>
                                <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                                <span className="truncate">{myProfile?.ubicacion_texto || "Consultorio presencial"}</span>
                              </>
                            )}
                          </div>

                          {cita.motivo_rechazo && (
                            <div className="text-[11px] text-red-700 bg-red-50/80 rounded-lg px-2.5 py-1.5 font-medium">
                              Motivo: {cita.motivo_rechazo}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* ── VISTA ESCRITORIO ── */}
                    <div className="hidden md:flex items-center justify-between gap-4">
                      <div className="flex items-stretch gap-4 min-w-0 flex-1">
                        <div className="flex items-center gap-3.5 min-w-0">
                          {renderClienteAvatar(cli, shortName, "w-12 h-12 rounded-2xl")}
                          <div className="flex flex-col gap-1.5 min-w-0">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              <span className="font-bold text-[15px] text-[#0B1929] leading-tight truncate" title={fullName}>
                                {shortName}
                              </span>
                              {renderWaButton(false)}
                              <Tag className={`${estado.bg} ${estado.border} ${estado.text}`}>
                                <StateIcon className="w-3.5 h-3.5" />
                                {estado.label}
                              </Tag>
                            </div>
                            <div className="flex items-center gap-2.5 flex-wrap text-sm text-[#6B7A8D]">
                              <span className="inline-flex items-center gap-1.5">
                                <Clock3 className="w-4 h-4 shrink-0" /> {fmtFechaHora(cita.fecha_hora)}
                              </span>
                              <Tag className="bg-slate-100 border-slate-200 text-slate-700">
                                {cita.modalidad === "virtual" ? <><Monitor className="w-3.5 h-3.5" /> Virtual</> : <><Building className="w-3.5 h-3.5" /> Presencial</>}
                              </Tag>
                            </div>
                          </div>
                        </div>

                        {cita.motivo_rechazo && (
                          <div className="self-stretch flex items-center text-xs text-red-700 bg-red-50 rounded-xl px-3.5 py-2 border border-red-100 font-medium max-w-xs">
                            <span className="line-clamp-2" title={`Motivo: ${cita.motivo_rechazo}`}>
                              Motivo: {cita.motivo_rechazo}
                            </span>
                          </div>
                        )}
                      </div>

                      {actionButtons && (
                        <div className="flex gap-2 flex-wrap shrink-0 items-center">
                          {actionButtons}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        // ── Vista de Horarios ───────────────────────────────────────────────
        <div>
          <div className="hidden md:block mb-5 px-4 md:px-0">
            <h4 className="font-bold text-base text-[#0B1929]">Días y Bloques de Atención</h4>
            <div className="text-xs text-[#6B7A8D]">
              Define los días y horas en que los clientes pueden solicitar una cita.
            </div>
          </div>

          {disponibilidad.length === 0 ? (
            <div className="mx-4 md:mx-0 text-center py-16 bg-slate-50 rounded-2xl border border-slate-200">
              <div className="text-[15px] font-semibold text-[#0B1929] mb-2">Sin horarios configurados</div>
              <div className="text-sm text-[#6B7A8D] mb-5">Agrega tu disponibilidad para que los clientes puedan solicitar citas</div>
              <Btn small grad onClick={abrirNuevoHorario}>
                <Plus className="w-4 h-4" /> Agregar primer horario
              </Btn>
            </div>
          ) : disponibilidadFiltrada.length === 0 ? (
            <div className="mx-4 md:mx-0 text-center py-12 bg-slate-50 rounded-2xl border border-slate-200">
              <div className="text-sm font-semibold text-[#6B7A8D]">Sin horarios configurados para este día</div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-0 md:gap-3">
              {disponibilidadFiltrada.map(h => (
                <div key={h.id} className="bg-white rounded-none md:rounded-xl border-b border-[#F1F5F9] last:border-b-0 md:border md:border-[#E2E8F0] px-4 py-3 md:p-4 flex items-center justify-between gap-3 shadow-none md:shadow-sm hover:shadow-md transition-shadow">
                  <div>
                    <div className="font-bold text-sm text-[#0B1929] mb-1 flex items-center gap-2">
                      <span>{DIAS_FULL[h.dia_semana]}</span>
                      <span className="text-[11px] font-bold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2 py-0.5 rounded-full">
                        {h.duracion_minutos || duracionGlobal || 60} min / cita
                      </span>
                    </div>
                    <div className="text-sm text-[#6B7A8D] flex items-center gap-1.5">
                      <Clock3 className="w-4 h-4" /> {h.hora_inicio?.slice(0, 5)} – {h.hora_fin?.slice(0, 5)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Btn small outline onClick={() => abrirEditarHorario(h)} title="Editar horario">
                      <Edit2 className="w-3.5 h-3.5 text-[#6B7A8D]" />
                    </Btn>
                    <Btn small outline danger onClick={() => eliminarHorario(h.id)} title="Eliminar horario">
                      <Trash2 className="w-3.5 h-3.5" />
                    </Btn>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>

      {/* Modal Rechazar */}
      {modalRechazo && (
        <Modal title="Rechazar cita" onClose={() => setModalRechazo(null)}>
          <div className="text-sm text-[#6B7A8D] leading-relaxed">
            Rechazando la cita de <strong className="text-[#0B1929]">{clienteNombreCorto(modalRechazo.cliente_id)}</strong> el{" "}
            <strong className="text-[#0B1929]">{fmtFechaHora(modalRechazo.fecha_hora)}</strong>.
            <br/>El cliente verá el motivo en su aplicación.
          </div>
          <Field label="Motivo del rechazo">
            <textarea
              className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm text-[#0B1929] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] bg-white resize-y"
              value={motivoRechazo}
              onChange={e => setMotivoRechazo(e.target.value)}
              placeholder="Ej. El horario ya fue ocupado..."
              rows={4}
            />
          </Field>
          <div className="flex gap-2 justify-end mt-2">
            <Btn outline onClick={() => setModalRechazo(null)}>Cancelar</Btn>
            <Btn danger onClick={rechazar} disabled={saving || !motivoRechazo.trim()}>
              {saving ?"Rechazando…" :"Confirmar rechazo"}
            </Btn>
          </div>
        </Modal>
      )}

      {/* Modal Agregar / Editar Horario */}
      {showHorario && (
        <Modal 
          title={editingHorarioId ? "Editar disponibilidad" : "Agregar disponibilidad"} 
          onClose={() => { setShowHorario(false); setEditingHorarioId(null); }}
        >
          {editingHorarioId ? (
            <Field label="Día de la semana">
              <CustomSelect 
                value={horarioForm.dia_semana} 
                onChange={val => setHorarioForm(p => ({ ...p, dia_semana: Number(val) }))}
                options={DIAS_FULL.map((d, i) => ({ value: i, label: d }))}
              />
            </Field>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-[#0B1929]">
                  Días de atención
                </label>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setHorarioForm(p => ({ ...p, dias_semana: [1, 2, 3, 4, 5, 6, 0] }))}
                    className="text-[var(--brand-primary)] hover:underline font-bold text-xs cursor-pointer"
                  >
                    Todos
                  </button>
                  <span className="text-gray-300">•</span>
                  <button
                    type="button"
                    onClick={() => setHorarioForm(p => ({ ...p, dias_semana: [] }))}
                    className="text-[#6B7A8D] hover:text-[#0B1929] text-xs cursor-pointer"
                  >
                    Limpiar
                  </button>
                </div>
              </div>

              <MultiSelectDays 
                selected={horarioForm.dias_semana || []}
                onChange={next => setHorarioForm(p => ({ ...p, dias_semana: next }))}
              />

              {(!horarioForm.dias_semana || horarioForm.dias_semana.length === 0) && (
                <p className="text-[11px] text-amber-600 font-medium">
                  * Selecciona al menos un día para aplicar este horario.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Hora inicio">
              <CustomSelect 
                value={horarioForm.hora_inicio} 
                onChange={val => setHorarioForm(p => ({ ...p, hora_inicio: val }))}
                options={HORAS}
              />
            </Field>
            <Field label="Hora fin">
              <CustomSelect 
                value={horarioForm.hora_fin} 
                onChange={val => setHorarioForm(p => ({ ...p, hora_fin: val }))}
                options={HORAS}
              />
            </Field>
          </div>

          <Field label="Duración habitual por cita en este horario">
            <CustomSelect 
              value={horarioForm.duracion_minutos || duracionGlobal || 60} 
              onChange={val => {
                const num = Number(val);
                setHorarioForm(p => ({ ...p, duracion_minutos: num }));
                setDuracionGlobal(num);
              }}
              options={DURACIONES_CONSULTA}
              icon={<Clock className="w-4 h-4 text-[#94A3B8]" />}
            />
          </Field>

          {horarioError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-xs text-red-700 font-medium">
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <span>{horarioError}</span>
            </div>
          )}

          <div className="flex gap-2 justify-end mt-4">
            <Btn outline onClick={() => { setShowHorario(false); setEditingHorarioId(null); setHorarioError(""); }}>Cancelar</Btn>
            <Btn grad onClick={guardarHorario} disabled={saving}>
              {saving ? "Guardando…" : (editingHorarioId ? "Guardar cambios" : "Guardar horario")}
            </Btn>
          </div>
        </Modal>
      )}

      {/* Modal Agendar Cita Manualmente (Nutriólogo) */}
      {showNuevaCita && (
        <Modal 
          title="Agendar Cita para Paciente" 
          onClose={() => { setShowNuevaCita(false); setNuevaCitaError(""); }}
        >
          <Field label="Paciente">
            <CustomSelect
              value={nuevaCitaForm.cliente_id}
              onChange={val => { setNuevaCitaForm(p => ({ ...p, cliente_id: val })); setNuevaCitaError(""); }}
              options={pacientesList.map(c => ({
                value: c.id,
                label: `${formatShortName(c.nombre, c.apellidos)} (${c.telefono || c.email || "Sin contacto"})`
              }))}
              placeholder="Seleccionar paciente..."
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Fecha">
              <input
                type="date"
                value={nuevaCitaForm.fecha}
                min={new Date().toLocaleDateString("en-CA")}
                onChange={e => { setNuevaCitaForm(p => ({ ...p, fecha: e.target.value })); setNuevaCitaError(""); }}
                className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-[13px] font-medium text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
              />
            </Field>
            <Field label="Duración">
              <CustomSelect
                value={nuevaCitaForm.duracion_minutos || duracionGlobal || 60}
                onChange={val => { setNuevaCitaForm(p => ({ ...p, duracion_minutos: Number(val) })); setNuevaCitaError(""); }}
                options={DURACIONES_CONSULTA}
              />
            </Field>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider">
                Horario ({nuevaCitaForm.duracion_minutos || duracionGlobal || 60} min)
              </label>
              {nuevaCitaForm.fecha && adminSlotsInfo.hasScheduleForDay && (
                <button
                  type="button"
                  onClick={() => setAllowOutsideHours((prev) => !prev)}
                  className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline cursor-pointer"
                >
                  {allowOutsideHours ? "Solo mi horario" : "Ver fuera de horario"}
                </button>
              )}
            </div>

            {!nuevaCitaForm.fecha ? (
              <div className="text-xs text-[#6B7A8D] bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-xl px-3 py-3 text-center">
                Selecciona una fecha para ver horarios disponibles.
              </div>
            ) : (
              <>
                {!adminSlotsInfo.hasScheduleForDay && (
                  <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 font-medium">
                    No tienes horario configurado para este día · Mostrando horas libres (06:00 – 22:00).
                  </div>
                )}
                {adminSlotsInfo.slots.length === 0 ? (
                  <div className="text-xs text-[#6B7A8D] bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-xl px-3 py-3 text-center">
                    No hay bloques que quepan con esa duración en tu horario. Usa “Ver fuera de horario” o reduce la duración.
                  </div>
                ) : (
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 max-h-40 overflow-y-auto scroll-hide p-0.5">
                    {adminSlotsInfo.slots.map((slot) => {
                      const isSelected = nuevaCitaForm.hora === slot.hora && !slot.disabled;
                      return (
                        <button
                          key={slot.hora}
                          type="button"
                          disabled={slot.disabled}
                          onClick={() => { setNuevaCitaForm((p) => ({ ...p, hora: slot.hora })); setNuevaCitaError(""); }}
                          title={
                            slot.ocupado
                              ? `Ocupado (${slot.conflictEstado}): ${slot.conflictNombre}`
                              : slot.pasado
                              ? "Horario pasado"
                              : `Seleccionar ${slot.hora}`
                          }
                          className={`py-1.5 px-1 rounded-lg text-xs font-mono font-semibold border transition-all flex items-center justify-center gap-1 ${
                            slot.disabled
                              ? "bg-[#F7F9FC] border-[#E2E8F0] text-[#CBD5E1] opacity-65 cursor-not-allowed"
                              : isSelected
                              ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white shadow-sm cursor-pointer"
                              : "bg-white border-[#E2E8F0] text-[#0B1929] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] cursor-pointer"
                          }`}
                        >
                          <span>{slot.hora}</span>
                          {slot.ocupado && <Lock className="w-2.5 h-2.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          <Field label="Modalidad">
            <CustomSelect
              value={nuevaCitaForm.modalidad}
              onChange={val => setNuevaCitaForm(p => ({ ...p, modalidad: val }))}
              options={[
                { value: "presencial", label: "Presencial" },
                { value: "virtual", label: "Virtual" },
              ]}
            />
          </Field>

          {nuevaCitaError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-xs text-red-700 font-medium">
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <span>{nuevaCitaError}</span>
            </div>
          )}

          <div className="flex gap-2 justify-end mt-3">
            <Btn outline onClick={() => { setShowNuevaCita(false); setNuevaCitaError(""); }}>Cancelar</Btn>
            <Btn grad onClick={crearCitaManual} disabled={saving || !nuevaCitaForm.cliente_id || !nuevaCitaForm.fecha || !nuevaCitaForm.hora}>
              {saving ? "Agendando..." : "Confirmar Cita"}
            </Btn>
          </div>
        </Modal>
      )}

      {/* Modal / Action Sheet de Plantillas WhatsApp para Citas */}
      {selectedWaCita && createPortal(
        <div 
          className="fixed inset-0 bg-[#0B1929]/50 backdrop-blur-sm z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
          onClick={() => setSelectedWaCita(null)}
        >
          <div 
            className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#F0F4FA] flex items-center justify-between bg-white shrink-0">
              <div>
                <h3 className="font-bold text-lg text-[#0B1929] flex items-center gap-2" style={{ fontFamily: "DM Sans" }}>
                  <MessageCircle className="w-5 h-5 text-[#25D366] fill-[#25D366]" />
                  Mensajes de Cita — {clienteNombreCorto(selectedWaCita.cliente_id)}
                </h3>
                <p className="text-xs text-[#6B7A8D] mt-0.5">
                  {fmtFechaHora(selectedWaCita.fecha_hora)} • {selectedWaCita.modalidad === "virtual" ? "Virtual" : "Presencial"} • {clienteTelefono(selectedWaCita.cliente_id) ? `WhatsApp: ${clienteTelefono(selectedWaCita.cliente_id)}` : "Sin teléfono"}
                </p>
              </div>
              <button 
                onClick={() => setSelectedWaCita(null)} 
                className="w-8 h-8 rounded-full bg-[#F0F4FA] text-[#6B7A8D] hover:text-[#0B1929] flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body con plantillas interactivas */}
            <div className="p-5 overflow-y-auto space-y-3 bg-[#F8FAFC]">
              {/* Template 1: Confirmación Oficial */}
              {(() => {
                const tel = clienteTelefono(selectedWaCita.cliente_id);
                const isRec = selectedWaCita.estado === "pendiente";
                const msg = buildCitaWhatsAppMessage(selectedWaCita, "confirmacion");
                return (
                  <a
                    href={`https://wa.me/${sanitizeWhatsAppPhone(tel)}?text=${encodeURIComponent(msg)}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setSelectedWaCita(null)}
                    className={`block p-4 rounded-xl border transition-all text-left group bg-white ${
                      isRec 
                        ? 'border-[#25D366] ring-2 ring-[#25D366]/20 shadow-sm' 
                        : 'border-[#E2E8F0] hover:border-[#25D366] hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-sm text-[#0B1929] flex items-center gap-1.5 group-hover:text-emerald-600 transition-colors">
                        <CheckCircle2 size={16} className="text-[#25D366]" />
                        Confirmación Oficial de Cita
                      </span>
                      {isRec && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Sugerido ahora
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7A8D] leading-relaxed whitespace-pre-line">
                      "{msg}"
                    </p>
                    <div className="mt-2.5 flex items-center gap-1 text-[11px] font-bold text-emerald-600">
                      <span>Enviar por WhatsApp</span>
                      <span className="group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </a>
                );
              })()}

              {/* Template 2: Recordatorio de Cita */}
              {(() => {
                const tel = clienteTelefono(selectedWaCita.cliente_id);
                const isRec = selectedWaCita.estado === "confirmada";
                const msg = buildCitaWhatsAppMessage(selectedWaCita, "recordatorio");
                return (
                  <a
                    href={`https://wa.me/${sanitizeWhatsAppPhone(tel)}?text=${encodeURIComponent(msg)}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setSelectedWaCita(null)}
                    className={`block p-4 rounded-xl border transition-all text-left group bg-white ${
                      isRec 
                        ? 'border-amber-300 ring-2 ring-amber-500/20 shadow-sm' 
                        : 'border-[#E2E8F0] hover:border-[#25D366] hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-sm text-[#0B1929] flex items-center gap-1.5 group-hover:text-amber-600 transition-colors">
                        <Clock size={16} className="text-amber-500" />
                        Recordatorio de Cita
                      </span>
                      {isRec && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                          Sugerido previo a cita
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7A8D] leading-relaxed whitespace-pre-line">
                      "{msg}"
                    </p>
                    <div className="mt-2.5 flex items-center gap-1 text-[11px] font-bold text-amber-600">
                      <span>Enviar por WhatsApp</span>
                      <span className="group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </a>
                );
              })()}

              {/* Template 3: Chat Libre */}
              {(() => {
                const tel = clienteTelefono(selectedWaCita.cliente_id);
                return (
                  <a
                    href={`https://wa.me/${sanitizeWhatsAppPhone(tel)}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setSelectedWaCita(null)}
                    className="flex items-center justify-between p-3.5 rounded-xl border border-dashed border-[#CBD5E1] hover:border-[#25D366] hover:bg-emerald-50/50 transition-colors text-slate-600 hover:text-emerald-700 font-medium text-xs bg-white"
                  >
                    <span className="flex items-center gap-2">
                      <MessageCircle size={15} />
                      Abrir conversación en blanco (sin texto previo)
                    </span>
                    <span className="font-bold">Abrir chat →</span>
                  </a>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="p-4 bg-white border-t border-[#F0F4FA] flex justify-end shrink-0">
              <button
                onClick={() => setSelectedWaCita(null)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold text-[#6B7A8D] hover:bg-[#F0F4FA] transition-colors"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>,
        document.body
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
    </div>
  );
}

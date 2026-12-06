import { useState, useEffect, useCallback, useRef, useMemo } from"react";
import { dbPeek, dbGet, dbGetFresh, dbPost, dbPatch } from"../lib/supabase";
import {
  CalendarDays, Clock, Video, MapPin, Check, X,
  AlertCircle, Plus, CheckCircle2, Star, Lock, RefreshCw
} from"lucide-react";
import { useBackButton } from"../lib/backButtonHandler";
import { ConfirmModal, showFluxAlert } from"./ui/ConfirmModal";
import { ActionMenu } from"./ui/ActionMenu";

// ── Helpers ──────────────────────────────────────────────────────────────────
const DIAS_FULL = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];

const fmtFechaHora = (iso) => {
  if (!iso) return"—";
  const d = new Date(iso);
  const dia = d.toLocaleDateString("es-MX", { weekday:"long", day:"numeric", month:"long" });
  const hora = d.toLocaleTimeString("es-MX", { hour:"2-digit", minute:"2-digit" });
  return { dia, hora };
};

const fmtFechaCorta = (iso) => {
  if (!iso) return"—";
  const d = new Date(iso);
  return d.toLocaleDateString("es-MX", { weekday:"short", day:"numeric", month:"short" })
    +" •" + d.toLocaleTimeString("es-MX", { hour:"2-digit", minute:"2-digit" });
};

const ESTADOS = {
  pendiente:  { text:"text-amber-600", bg:"bg-amber-50", border:"border-amber-200", icon: <Clock size={14}/>, label:"Pendiente" },
  confirmada: { text:"text-emerald-700", bg:"bg-emerald-50", border:"border-emerald-200", icon: <Check size={14}/>, label:"Confirmada" },
  completada: { text:"text-blue-700", bg:"bg-blue-50", border:"border-blue-200", icon: <CheckCircle2 size={14}/>, label:"Completada" },
  rechazada:  { text:"text-red-600", bg:"bg-red-50", border:"border-red-200", icon: <X size={14}/>, label:"Rechazada" },
  cancelada:  { text:"text-slate-600", bg:"bg-slate-100", border:"border-slate-200", icon: <AlertCircle size={14}/>, label:"Cancelada" },
};

// ── Genera horarios disponibles dado un rango de disponibilidad y citas ya tomadas ──
const generarSlots = (disponibilidad, citasOcupadas, selectedDate, nutriologoDuracion = 60) => {
  if (!selectedDate || !disponibilidad.length) return [];
  const date = new Date(selectedDate + "T12:00:00");
  const diaSemana = date.getDay();
  const reglas = disponibilidad.filter(d => d.dia_semana === diaSemana);
  if (!reglas.length) return [];

  const slotMap = new Map();
  for (const regla of reglas) {
    const duracion = Number(regla.duracion_minutos) || Number(nutriologoDuracion) || 60;
    const [hIni, mIni] = regla.hora_inicio.split(":").map(Number);
    const [hFin, mFin] = regla.hora_fin.split(":").map(Number);
    let hora = hIni * 60 + mIni;
    const fin = hFin * 60 + mFin;
    while (hora + duracion <= fin) {
      const h = Math.floor(hora / 60);
      const m = hora % 60;
      const hStr = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      
      const [y, mo, dDay] = selectedDate.split("-").map(Number);
      const slotStart = new Date(y, mo - 1, dDay, h, m, 0);
      const slotEnd = new Date(slotStart.getTime() + duracion * 60000);
      const isoSlot = slotStart.toISOString();

      const ocupado = citasOcupadas.some(c => {
        if (c.estado === "rechazada" || c.estado === "cancelada") return false;
        if (!c.fecha_hora) return false;
        const citaStart = new Date(c.fecha_hora).getTime();
        const citaDur = (Number(c.duracion_minutos) || duracion) * 60000;
        const citaEnd = citaStart + citaDur;
        // Comprobación de solapamiento de intervalos
        return slotStart.getTime() < citaEnd && slotEnd.getTime() > citaStart;
      });

      const prev = slotMap.get(hStr);
      if (!prev || (!prev.ocupado && ocupado)) {
        slotMap.set(hStr, { hora: hStr, iso: isoSlot, duracion, ocupado });
      }
      hora += duracion;
    }
  }
  return Array.from(slotMap.values()).sort((a, b) => a.hora.localeCompare(b.hora));
};

// ── Componente ───────────────────────────────────────────────────────────────
export function CitasCliente({ cliente }) {
  // Manejo de props corregido
  const clienteId = cliente?.id;
  const nutriologoId = cliente?.nutriologo_id;

  const _peekCitas = clienteId
    ? (dbPeek(`citas?cliente_id=eq.${clienteId}&order=fecha_hora.desc&select=id,fecha_hora,modalidad,estado,motivo_rechazo,duracion_minutos`) ||
       dbPeek(`citas?cliente_id=eq.${clienteId}&order=fecha_hora.desc&select=id,fecha_hora,modalidad,estado,motivo_rechazo`))
    : null;
  const _peekDisp = nutriologoId ? dbPeek(`disponibilidad?nutriologo_id=eq.${nutriologoId}&order=dia_semana.asc`) : null;

  const [citas, setCitas] = useState(() => {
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
  const [citasNutriologo, setCitasNutriologo] = useState([]);
  const [ratedCitas, setRatedCitas] = useState({});
  const [loading, setLoading] = useState(() => _peekCitas === null);
  const hasLoadedRef = useRef(_peekCitas !== null);
  const autoCompletedIdsRef = useRef(new Set());
  const autoCanceledIdsRef = useRef(new Set());
  
  // Estados del Modal de Agendar
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorReq, setErrorReq] = useState("");
  const [exito, setExito] = useState(false);
  const [cancelingId, setCancelingId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

  // Estados del Modal de Calificar
  const [ratingModal, setRatingModal] = useState({ open: false, citaId: null, puntuacion: 5, comentario:"" });

  // Formulario
  const [selectedDate, setSelectedDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [modalidad, setModalidad] = useState("presencial");
  const [nutriologoDuracion, setNutriologoDuracion] = useState(60);

  useBackButton(ratingModal.open && !confirmAction, () => setRatingModal(prev => ({ ...prev, open: false })), 30);
  useBackButton(showModal && !confirmAction, () => {
    setShowModal(false);
    setSelectedDate("");
    setSelectedSlot(null);
  }, 20);

  const loadData = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const [c, d, r, nProf, cNutri] = await Promise.all([
        dbGet(`citas?cliente_id=eq.${clienteId}&order=fecha_hora.desc&select=id,fecha_hora,modalidad,estado,motivo_rechazo,duracion_minutos`).catch(() => 
          dbGet(`citas?cliente_id=eq.${clienteId}&order=fecha_hora.desc&select=id,fecha_hora,modalidad,estado,motivo_rechazo`)
        ),
        dbGet(`disponibilidad?nutriologo_id=eq.${nutriologoId}&order=dia_semana.asc`),
        dbGet(`citas_ratings?cliente_id=eq.${clienteId}&select=cita_id,puntuacion`),
        dbGet(`profiles?id=eq.${nutriologoId}&select=id,nombre,duracion_cita`).catch(() => []),
        dbGet(`citas?nutriologo_id=eq.${nutriologoId}&estado=in.(pendiente,confirmada)&select=id,fecha_hora,estado,duracion_minutos`).catch(() =>
          dbGet(`citas?nutriologo_id=eq.${nutriologoId}&estado=in.(pendiente,confirmada)&select=id,fecha_hora,estado`).catch(() => [])
        ),
      ]);

      if (Array.isArray(cNutri)) {
        setCitasNutriologo(cNutri);
      }

      if (Array.isArray(nProf) && nProf.length > 0 && nProf[0].duracion_cita) {
        setNutriologoDuracion(Number(nProf[0].duracion_cita));
      }
      
      const now = new Date();
      if (Array.isArray(c)) {
        for (const cita of c) {
          const citaTime = new Date(cita.fecha_hora);
          // Si la cita estaba pendiente y ya pasó su fecha y hora, se autocancela
          if (cita.estado === 'pendiente' && citaTime < now) {
            cita.estado = 'cancelada';
            if (!autoCanceledIdsRef.current.has(cita.id)) {
              autoCanceledIdsRef.current.add(cita.id);
              dbPatch(`citas?id=eq.${cita.id}`, { estado: 'cancelada' }).catch(console.error);
            }
          } else if (cita.estado === 'confirmada') {
            const diffMinutes = (now - citaTime) / (1000 * 60);
            const dur = Number(cita.duracion_minutos) || nutriologoDuracion || 60;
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
      
      setCitas(c);
      setDisponibilidad(d);
      
      const ratingMap = {};
      if (Array.isArray(r)) {
        r.forEach(rating => {
          ratingMap[rating.cita_id] = rating.puntuacion;
        });
      }
      setRatedCitas(ratingMap);
    } catch (e) {
      console.error("Error al cargar citas o ratings", e);
    }
    hasLoadedRef.current = true;
    setLoading(false);
  }, [clienteId, nutriologoId, nutriologoDuracion]);

  useEffect(() => {
    if (!clienteId || !nutriologoId) return;
    loadData();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["citas", "disponibilidad", "citas_ratings", "profiles", "*"].includes(table)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadData();
      }, 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, [clienteId, nutriologoId, loadData]);

  // Actualizar slots cuando cambia la fecha o la disponibilidad
  useEffect(() => {
    if (!selectedDate) { setSlots([]); setSelectedSlot(null); return; }
    const occupiedMap = new Map();
    (citas || []).forEach(c => { if (c?.id) occupiedMap.set(c.id, c); });
    (citasNutriologo || []).forEach(c => { if (c?.id && !occupiedMap.has(c.id)) occupiedMap.set(c.id, c); });
    const s = generarSlots(disponibilidad, Array.from(occupiedMap.values()), selectedDate, nutriologoDuracion);
    setSlots(s);
    setSelectedSlot(prev => (prev && s.some(slot => slot.iso === prev.iso && !slot.ocupado)) ? prev : null);
  }, [selectedDate, disponibilidad, citas, citasNutriologo, nutriologoDuracion]);

  const submitRating = async () => {
    if (!ratingModal.citaId || !ratingModal.puntuacion) return;
    setSaving(true);
    try {
      await dbPost('citas_ratings', {
        cita_id: ratingModal.citaId,
        cliente_id: clienteId,
        nutriologo_id: nutriologoId,
        puntuacion: ratingModal.puntuacion,
        comentario: ratingModal.comentario
      });
      setRatedCitas(prev => ({ ...prev, [ratingModal.citaId]: ratingModal.puntuacion }));
      setRatingModal({ open: false, citaId: null, puntuacion: 5, comentario:"" });
    } catch (e) {
      console.error("Error al calificar cita", e);
      showFluxAlert("Error al guardar", e.message || "Error desconocido");
    }
    setSaving(false);
  };

  const solicitarCita = async () => {
    if (!selectedSlot) return;
    setSaving(true);
    setErrorReq("");
    const durMin = Number(selectedSlot.duracion) || nutriologoDuracion || 60;
    const slotStartMs = new Date(selectedSlot.iso).getTime();
    const slotEndMs = slotStartMs + durMin * 60000;

    try {
      // Revalidar en vivo que el horario no haya sido ocupado mientras el modal estaba abierto
      const freshCitas = await dbGetFresh(
        `citas?nutriologo_id=eq.${nutriologoId}&estado=in.(pendiente,confirmada)&select=id,fecha_hora,estado,duracion_minutos`
      ).catch(() =>
        dbGetFresh(
          `citas?nutriologo_id=eq.${nutriologoId}&estado=in.(pendiente,confirmada)&select=id,fecha_hora,estado`
        ).catch(() => [])
      );

      if (Array.isArray(freshCitas)) {
        const conflicto = freshCitas.some((c) => {
          if (!c.fecha_hora || c.estado === "rechazada" || c.estado === "cancelada") return false;
          const cStart = new Date(c.fecha_hora).getTime();
          const cDur = (Number(c.duracion_minutos) || nutriologoDuracion || 60) * 60000;
          return slotStartMs < (cStart + cDur) && slotEndMs > cStart;
        });
        if (conflicto) {
          setErrorReq("Este horario acaba de ser ocupado. Por favor selecciona otro disponible.");
          setSelectedSlot(null);
          await loadData();
          setSaving(false);
          return;
        }
      }

      const payload = {
        cliente_id: clienteId,
        nutriologo_id: nutriologoId,
        fecha_hora: selectedSlot.iso,
        modalidad,
        estado: "pendiente",
        duracion_minutos: durMin,
      };
      let cRes;
      try {
        cRes = await dbPost("citas", payload);
      } catch {
        delete payload.duracion_minutos;
        cRes = await dbPost("citas", payload);
      }

      try {
        // Notify nutritionist (fire and forget)
        const citaId = Array.isArray(cRes) && cRes.length > 0 ? cRes[0].id : (cRes && cRes.id ? cRes.id : null);
        await dbPost("notificaciones", {
          profile_id: nutriologoId,
          titulo:"Nueva Solicitud de Cita",
          mensaje: `Un paciente ha solicitado una cita para el ${new Date(selectedSlot.iso).toLocaleDateString('es-ES')}.`,
          tipo:"plan",
          link_url:"agenda",
          entidad_id: citaId
        }, { headers: { Prefer: "return=minimal" } });
      } catch (notifErr) {
        console.warn("No se pudo enviar la notificación", notifErr);
      }

      setExito(true);
      setShowModal(false);
      setSelectedDate(""); 
      setSelectedSlot(null);
      await loadData();
    } catch (e) {
      console.error("Error detallado:", e);
      setErrorReq("Ocurrió un error al agendar la cita: " + (e.message || e.toString()));
    }
    setSaving(false);
  };

  const diasDisponibles = useMemo(
    () => [...new Set(disponibilidad.map((d) => d.dia_semana))].sort((a, b) => a - b),
    [disponibilidad]
  );

  // Calcular fecha mínima (mañana) usando la hora LOCAL, evitando el bug del UTC
  const minDate = useMemo(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const minYear = tomorrow.getFullYear();
    const minMonth = String(tomorrow.getMonth() + 1).padStart(2, "0");
    const minDay = String(tomorrow.getDate()).padStart(2, "0");
    return `${minYear}-${minMonth}-${minDay}`;
  }, []);

  // Próximas 8 fechas abiertas que coinciden con días de atención del especialista
  const nextOpenDates = useMemo(() => {
    if (!diasDisponibles.length) return [];
    const results = [];
    const cursor = new Date();
    for (let offset = 1; offset <= 35 && results.length < 8; offset += 1) {
      const d = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + offset, 12, 0, 0);
      if (!diasDisponibles.includes(d.getDay())) continue;
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      results.push({
        iso,
        weekdayShort: d.toLocaleDateString("es-MX", { weekday: "short" }).replace(".", ""),
        dayNum: d.getDate(),
        monthShort: d.toLocaleDateString("es-MX", { month: "short" }).replace(".", ""),
      });
    }
    return results;
  }, [diasDisponibles]);

  const selectedDayNum = selectedDate ? new Date(`${selectedDate}T12:00:00`).getDay() : null;
  const isClosedWeekday = Boolean(selectedDate && selectedDayNum !== null && !diasDisponibles.includes(selectedDayNum));

  const requestCancelOrReschedule = (cita, { reopenModal = false } = {}) => {
    if (!cita?.id) return;
    const { dia, hora } = fmtFechaHora(cita.fecha_hora);
    setConfirmAction({
      title: reopenModal ? "¿Reprogramar solicitud?" : "¿Cancelar solicitud de cita?",
      description: reopenModal
        ? `Cancelaremos tu solicitud pendiente del ${dia} a las ${hora} y podrás elegir otra fecha y horario.`
        : `Se cancelará tu solicitud pendiente del ${dia} a las ${hora} y avisaremos a tu especialista.`,
      confirmText: reopenModal ? "Elegir nuevo horario" : "Sí, cancelar",
      danger: !reopenModal,
      icon: reopenModal ? "alert" : "trash",
      onConfirm: async () => {
        setConfirmAction(null);
        setCancelingId(cita.id);
        try {
          await dbPatch(`citas?id=eq.${cita.id}`, { estado: "cancelada" });
          setCitas((prev) => prev.map((c) => (c.id === cita.id ? { ...c, estado: "cancelada" } : c)));

          if (nutriologoId) {
            await dbPost(
              "notificaciones",
              {
                profile_id: nutriologoId,
                titulo: reopenModal ? "Solicitud Reprogramada" : "Cita Cancelada por el Paciente",
                mensaje: `${cliente?.nombre || "Un paciente"} canceló su cita solicitada del ${dia} (${hora}).`,
                tipo: "plan",
                link_url: "agenda",
                entidad_id: cita.id,
              },
              { headers: { Prefer: "return=minimal" } }
            ).catch(() => {});
          }

          await loadData();
          if (reopenModal) {
            setExito(false);
            setErrorReq("");
            setSelectedDate("");
            setSelectedSlot(null);
            setShowModal(true);
          }
        } catch (err) {
          console.error("Error al cancelar solicitud de cita:", err);
          showFluxAlert("No se pudo cancelar", err?.message || "Inténtalo nuevamente.");
        } finally {
          setCancelingId(null);
        }
      },
    });
  };

  const citasProximas = citas.filter(c => new Date(c.fecha_hora) >= new Date() && !["cancelada","rechazada","completada"].includes(c.estado));
  const citasPasadas  = citas.filter(c => new Date(c.fecha_hora) <  new Date() || ["cancelada","rechazada","completada"].includes(c.estado));

  return (
    <div className="flex-1 flex flex-col bg-[#F7F9FC]">
      {/* ── Header Minimal-Editorial ── */}
      <div className="px-4 md:px-8 py-3.5 md:pt-7 md:pb-5 bg-white flux-hairline-b mb-0 md:mb-6">
        <div className="flex items-center justify-between gap-4 max-w-6xl mx-auto w-full">
          <div className="min-w-0">
            <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
              Agenda
            </p>
            <h1 className="text-lg md:text-2xl font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
              Mis Citas
            </h1>
            {cliente?.nombre && (
              <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                Paciente: <span className="text-[var(--brand-primary)] font-medium">{cliente.nombre}</span>
              </p>
            )}
          </div>

          {disponibilidad.length > 0 && (
            <button
              type="button"
              onClick={() => { setShowModal(true); setExito(false); setErrorReq(""); }}
              className="h-[40px] md:h-[42px] flex items-center gap-2 bg-[var(--brand-primary)] text-white px-4 md:px-5 rounded-xl text-xs md:text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer shrink-0"
            >
              <CalendarDays size={16} />
              <span>Solicitar cita</span>
            </button>
          )}
        </div>
      </div>

      {/* Mensaje de Éxito Flotante */}
      {exito && (
        <div className="mx-4 md:mx-8 mt-4 md:mt-0 mb-4 md:mb-6 max-w-6xl lg:mx-auto w-auto lg:w-full bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-4 shadow-sm animate-in fade-in slide-in-from-top-4">
          <CheckCircle2 className="text-emerald-500 flex-shrink-0 mt-0.5" size={24} />
          <div className="flex-1">
            <h4 className="text-sm font-bold text-emerald-800">¡Solicitud enviada con éxito!</h4>
            <p className="text-xs text-emerald-600 mt-1">
              Tu nutriólogo revisará la solicitud y te confirmará en breve. Podrás ver el estatus en tus citas próximas.
            </p>
          </div>
          <button type="button" onClick={() => setExito(false)} className="text-emerald-400 hover:text-emerald-600 p-1 cursor-pointer">
            <X size={18} />
          </button>
        </div>
      )}

      {/* ── Main Content ── */}
      <div className="px-0 md:px-8 flex-1 pb-28 md:pb-10 max-w-6xl w-full mx-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-[#6B7A8D]">
            <div className="w-10 h-10 border-4 border-[#F0F4FA] border-t-[var(--brand-primary)] rounded-full animate-spin mb-4" />
            <p className="text-sm font-medium">Cargando agenda...</p>
          </div>
        ) : citas.length === 0 && disponibilidad.length === 0 ? (
          <div className="mx-0 flex flex-col items-center justify-center py-20 text-center bg-white border-b md:border border-[#E2E8F0] rounded-none md:rounded-2xl shadow-none md:shadow-sm px-6">
            <div className="w-16 h-16 bg-[#F0F4FA] rounded-full flex items-center justify-center mb-4">
              <CalendarDays size={32} className="text-[#6B7A8D]" />
            </div>
            <h3 className="text-lg font-bold text-[#0B1929] mb-2" style={{ fontFamily: "DM Sans" }}>
              Agenda no disponible
            </h3>
            <p className="text-sm text-[#6B7A8D] max-w-sm">
              Tu nutriólogo aún no ha configurado sus horarios de atención. Podrás solicitar citas cuando el sistema esté habilitado.
            </p>
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
            {/* Columna principal: Próximas + Historial */}
            <div className="lg:col-span-7 space-y-0 md:space-y-6">
              {/* Próximas Citas */}
              {citasProximas.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold tracking-widest text-[#9BA5B0] uppercase py-2.5 md:py-0 px-4 md:px-0 bg-[#F8FAFC] md:bg-transparent border-b md:border-b-0 border-[#E2E8F0] mb-0 md:mb-3">
                    Citas Próximas ({citasProximas.length})
                  </p>
                  <div className="space-y-0 md:space-y-3">
                    {citasProximas.map(cita => {
                      const estado = ESTADOS[cita.estado] || ESTADOS.pendiente;
                      const { dia, hora } = fmtFechaHora(cita.fecha_hora);
                      const isPending = cita.estado === "pendiente";
                      const isProcessing = cancelingId === cita.id;
                      return (
                        <div key={cita.id} className="bg-white flux-hairline-b md:border md:border-[rgba(15,23,42,0.08)] md:shadow-[var(--shadow-card)] rounded-none md:rounded-2xl overflow-hidden flex relative">
                          <div className="p-4 md:p-5 flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 text-[11px] font-semibold mb-1.5">
                                  <span className={`inline-flex items-center gap-1 ${estado.text}`}>
                                    {estado.icon}
                                    {estado.label}
                                  </span>
                                  <span className="text-[#CBD5E1]">·</span>
                                  <span className="inline-flex items-center gap-1 text-[#6B7A8D] capitalize">
                                    {cita.modalidad === "virtual" ? <Video size={12}/> : <MapPin size={12}/>}
                                    {cita.modalidad}
                                  </span>
                                </div>

                                <h3 className="text-base md:text-lg font-bold text-[#0B1929] capitalize tracking-tight" style={{ fontFamily: "DM Sans" }}>
                                  {dia}
                                </h3>
                                <p className="text-sm font-semibold text-[var(--brand-primary)] flux-num flex items-center gap-1.5 mt-0.5">
                                  <Clock size={14} />
                                  {hora}
                                </p>
                              </div>

                              {isPending && (
                                <ActionMenu
                                  title="Opciones de cita"
                                  size="md"
                                  variant="subtle"
                                  buttonLabel="Gestionar solicitud de cita"
                                  items={[
                                    {
                                      id: "reschedule",
                                      label: "Reprogramar cita",
                                      subtitle: "Elegir otra fecha u horario",
                                      icon: <RefreshCw size={15} className={isProcessing ? "animate-spin" : ""} />,
                                      disabled: isProcessing,
                                      onClick: () => requestCancelOrReschedule(cita, { reopenModal: true }),
                                    },
                                    {
                                      id: "cancel",
                                      label: isProcessing ? "Cancelando..." : "Cancelar solicitud",
                                      subtitle: "Avisar a tu especialista",
                                      icon: <X size={15} />,
                                      danger: true,
                                      disabled: isProcessing,
                                      onClick: () => requestCancelOrReschedule(cita, { reopenModal: false }),
                                    },
                                  ]}
                                />
                              )}
                            </div>

                            {cita.motivo_rechazo && (
                              <div className="mt-3.5 p-3 bg-red-50/80 rounded-xl text-xs md:text-sm text-red-700 flex gap-2 items-start">
                                <AlertCircle size={15} className="mt-0.5 flex-shrink-0" />
                                <p><strong className="font-semibold">Motivo de rechazo:</strong> {cita.motivo_rechazo}</p>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Historial */}
              {citasPasadas.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold tracking-widest text-[#9BA5B0] uppercase py-2.5 md:py-0 px-4 md:px-0 bg-[#F8FAFC] md:bg-transparent border-b md:border-b-0 border-[#E2E8F0] mb-0 md:mb-3">
                    Historial de Citas ({citasPasadas.length})
                  </p>
                  <div className="space-y-0 md:space-y-3">
                    {citasPasadas.map(cita => {
                      const estado = ESTADOS[cita.estado] || ESTADOS.cancelada;
                      const yaCalificado = ratedCitas[cita.id];
                      return (
                        <div key={cita.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-none md:rounded-xl border-b first:border-t md:first:border-t-0 md:border border-[#E2E8F0] p-4 shadow-none md:shadow-xs">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-[#0B1929] capitalize truncate">
                              {fmtFechaCorta(cita.fecha_hora)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide border ${estado.bg} ${estado.border} ${estado.text}`}>
                              {estado.label}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide border border-[#E2E8F0] bg-[#F7F9FC] text-[#6B7A8D]">
                              {cita.modalidad === "virtual" ? "Virtual" : "Presencial"}
                            </span>
                            {cita.estado === "completada" && (
                              yaCalificado ? (
                                <span className="inline-flex items-center gap-1 text-sm font-bold text-amber-500 bg-amber-50 px-2 py-0.5 rounded-md ml-1 border border-amber-200"><Star size={14} className="fill-amber-500"/> {yaCalificado}.0</span>
                              ) : (
                                <button type="button" onClick={() => setRatingModal({ open: true, citaId: cita.id, puntuacion: 5, comentario: "" })} className="h-[34px] text-xs font-semibold text-white bg-[var(--brand-primary)] px-3 rounded-lg hover:opacity-90 transition-all flex items-center gap-1 shadow-sm ml-1 cursor-pointer">
                                  <Star size={12} className="fill-white"/> Calificar
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {citas.length === 0 && (
                <div className="mx-0 flex flex-col items-center justify-center py-16 text-center bg-white border-b md:border border-[#E2E8F0] rounded-none md:rounded-2xl shadow-none md:shadow-xs px-6">
                  <div className="w-16 h-16 bg-[#F0F4FA] rounded-full flex items-center justify-center mb-4">
                    <Plus size={32} className="text-[#CBD5E1]" />
                  </div>
                  <h3 className="text-lg font-bold text-[#0B1929] mb-2" style={{ fontFamily: "DM Sans" }}>
                    Sin citas agendadas
                  </h3>
                  <p className="text-sm text-[#6B7A8D] max-w-sm">
                    Aún no tienes un historial de citas. Selecciona un día disponible o pulsa &ldquo;Solicitar cita&rdquo; para programar tu consulta.
                  </p>
                </div>
              )}
            </div>

            {/* Columna derecha escritorio: Disponibilidad y acceso rápido */}
            <aside className="hidden lg:block lg:col-span-5 lg:sticky lg:top-6 space-y-4">
              <div className="flux-card rounded-2xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
                      Disponibilidad
                    </p>
                    <h2 className="text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                      Horarios de Atención
                    </h2>
                  </div>
                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                    disponibilidad.length > 0
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-slate-100 text-[#6B7A8D] border-slate-200"
                  }`}>
                    {disponibilidad.length > 0 ? "Agenda abierta" : "Sin horarios"}
                  </span>
                </div>

                {diasDisponibles.length > 0 ? (
                  <>
                    <div>
                      <p className="text-xs font-semibold text-[#6B7A8D] mb-2">Días que atiende tu especialista</p>
                      <div className="flex flex-wrap gap-1.5">
                        {diasDisponibles.map((d) => (
                          <span
                            key={d}
                            className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/20"
                          >
                            {DIAS_FULL[d]}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="bg-[#F8FAFC] rounded-xl p-3.5 border border-[#E2E8F0] flex items-center justify-between text-xs">
                      <span className="text-[#6B7A8D] font-medium flex items-center gap-1.5">
                        <Clock size={14} className="text-[var(--brand-primary)]" />
                        Duración de consulta
                      </span>
                      <span className="font-bold text-[#0B1929]">{nutriologoDuracion} minutos</span>
                    </div>

                    {nextOpenDates.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-[#6B7A8D] mb-2">Próximas fechas abiertas</p>
                        <div className="grid grid-cols-2 gap-2">
                          {nextOpenDates.slice(0, 4).map((d) => (
                            <button
                              key={d.iso}
                              type="button"
                              onClick={() => {
                                setSelectedDate(d.iso);
                                setExito(false);
                                setErrorReq("");
                                setShowModal(true);
                              }}
                              className="h-[42px] px-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[var(--brand-primary)] hover:bg-[#F8FAFC] text-left flex items-center justify-between transition-all cursor-pointer group"
                            >
                              <span className="text-xs font-bold text-[#0B1929] capitalize">
                                {d.weekdayShort} {d.dayNum} {d.monthShort}
                              </span>
                              <CalendarDays size={14} className="text-[#9BA5B0] group-hover:text-[var(--brand-primary)]" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => { setShowModal(true); setExito(false); setErrorReq(""); }}
                      className="w-full h-[42px] rounded-xl bg-[var(--brand-primary)] text-white text-sm font-bold shadow-sm hover:opacity-90 transition-opacity flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CalendarDays size={16} />
                      <span>Elegir fecha y horario</span>
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-[#6B7A8D] leading-relaxed">
                    Tu nutriólogo todavía no tiene horarios configurados para nuevas reservas.
                  </p>
                )}
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* ── Modal Agendar Cita ── */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-0 md:p-4 bg-[#0B1929]/40 backdrop-blur-sm animate-in fade-in">
          <div className="w-full md:max-w-[480px] bg-white rounded-none md:rounded-2xl shadow-2xl flex flex-col h-full max-h-full md:h-auto md:max-h-[90vh] animate-in zoom-in-95">
            
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex justify-between items-center bg-white rounded-t-2xl shrink-0 modal-safe-header">
              <h3 className="text-lg font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                Agendar nueva cita
              </h3>
              <button 
                onClick={() => { setShowModal(false); setSelectedDate(""); setSelectedSlot(null); }}
                className="text-[#9BA5B0] hover:text-[#0B1929] hover:bg-[#F0F4FA] p-1.5 rounded-full transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 min-h-0">
              
              {/* Días Disponibles Info */}
              <div className="bg-[#F0F4FA] rounded-xl p-3.5 border border-[#E2E8F0] flex gap-3 items-start">
                <CalendarDays size={18} className="text-[var(--brand-primary)] mt-0.5" />
                <p className="text-xs text-[#6B7A8D] leading-relaxed">
                  Días que atiende el nutriólogo: <br />
                  <strong className="text-[#0B1929]">{diasDisponibles.map(d => DIAS_FULL[d]).join(", ")}</strong>
                </p>
              </div>

              {/* Selector de Fecha */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-widest mb-2">
                  1. Selecciona la Fecha
                </label>

                {nextOpenDates.length > 0 && (
                  <div className="mb-3">
                    <p className="text-[11px] font-medium text-[#6B7A8D] mb-1.5">
                      Próximos días disponibles
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {nextOpenDates.map((d) => {
                        const active = selectedDate === d.iso;
                        return (
                          <button
                            key={d.iso}
                            type="button"
                            onClick={() => setSelectedDate(d.iso)}
                            className={`h-[38px] px-3 rounded-xl border text-xs font-bold capitalize transition-all cursor-pointer ${
                              active
                                ? "bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white shadow-xs"
                                : "bg-white border-[#E2E8F0] text-[#0B1929] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                            }`}
                          >
                            {d.weekdayShort} {d.dayNum} {d.monthShort}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <input
                  type="date"
                  value={selectedDate}
                  min={minDate}
                  onChange={e => setSelectedDate(e.target.value)}
                  className="w-full bg-white border border-[#E2E8F0] rounded-xl px-4 py-3 text-sm font-semibold text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)] transition-shadow"
                />

                {isClosedWeekday && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      Tu especialista no atiende los <strong>{DIAS_FULL[selectedDayNum]}</strong>. Selecciona una fecha disponible arriba.
                    </span>
                  </div>
                )}
              </div>

              {/* Selector de Horario */}
              {selectedDate && (
                <div className="animate-in fade-in slide-in-from-top-2">
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-widest">
                      2. Selecciona el Horario
                    </label>
                    {slots.length > 0 && (
                      <span className="text-[11px] font-bold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2.5 py-0.5 rounded-full">
                        {slots[0]?.duracion || nutriologoDuracion || 60} min por cita
                      </span>
                    )}
                  </div>
                  {slots.length === 0 ? (
                    <div className="text-sm text-[#6B7A8D] bg-white border border-[#E2E8F0] border-dashed rounded-xl p-4 text-center">
                      No hay horarios disponibles para este día. Por favor selecciona otro.
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {slots.map(slot => (
                          <button
                            key={slot.iso}
                            disabled={slot.ocupado}
                            onClick={() => setSelectedSlot(slot)}
                            className={`py-2 rounded-lg text-sm font-mono font-semibold transition-all border ${
                              slot.ocupado 
                                ?"bg-[#F7F9FC] border-[#E2E8F0] text-[#CBD5E1] opacity-50 cursor-not-allowed" 
                                : selectedSlot?.iso === slot.iso
                                  ?"bg-[var(--brand-primary)] border-[var(--brand-primary)] text-white shadow-md"
                                  :"bg-white border-[#E2E8F0] text-[#0B1929] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                            }`}
                          >
                            <span className="flex items-center justify-center gap-1">
                              <span>{slot.hora}</span>
                              {slot.ocupado && <Lock className="w-3 h-3 text-[#CBD5E1]" />}
                            </span>
                          </button>
                        ))}
                      </div>
                      {selectedSlot && (
                        <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-800">
                          <span className="font-semibold flex items-center gap-1.5">
                            <Clock size={14} className="text-emerald-600" />
                            Horario seleccionado: {selectedSlot.hora}
                          </span>
                          <span className="font-bold bg-white px-2 py-0.5 rounded-md border border-emerald-200">
                            {selectedSlot.duracion || 60} minutos
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Selector de Modalidad */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] uppercase tracking-widest mb-2">
                  3. Modalidad
                </label>
                <div className="flex gap-3">
                  <button
                    onClick={() => setModalidad("presencial")}
                    className={`flex-1 flex flex-col items-center gap-1 py-3 rounded-xl border transition-all ${
                      modalidad ==="presencial"
                        ?"border-[var(--brand-primary)] bg-[#E8F1FB] text-[var(--brand-primary)]"
                        :"border-[#E2E8F0] bg-white text-[#6B7A8D] hover:bg-[#F0F4FA]"
                    }`}
                  >
                    <MapPin size={20} />
                    <span className="text-xs font-semibold">Presencial</span>
                  </button>
                  <button
                    onClick={() => setModalidad("virtual")}
                    className={`flex-1 flex flex-col items-center gap-1 py-3 rounded-xl border transition-all ${
                      modalidad ==="virtual"
                        ?"border-[var(--brand-primary)] bg-[#E8F1FB] text-[var(--brand-primary)]"
                        :"border-[#E2E8F0] bg-white text-[#6B7A8D] hover:bg-[#F0F4FA]"
                    }`}
                  >
                    <Video size={20} />
                    <span className="text-xs font-semibold">Virtual</span>
                  </button>
                </div>
              </div>

              {/* Error si falló al guardar */}
              {errorReq && (
                <div className="p-3 bg-red-50 border border-red-100 rounded-lg flex items-start gap-2">
                  <AlertCircle size={16} className="text-red-600 mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-red-700 leading-relaxed">{errorReq}</p>
                </div>
              )}

            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-[#E2E8F0] bg-white rounded-b-2xl flex flex-row gap-3 shrink-0 modal-safe-footer">
              <button 
                onClick={() => { setShowModal(false); setSelectedDate(""); setSelectedSlot(null); }}
                className="flex-1 py-3 rounded-xl font-semibold text-sm border border-[#E2E8F0] text-[#6B7A8D] hover:bg-[#F0F4FA] transition-colors"
              >
                Cancelar
              </button>
              <button 
                onClick={solicitarCita}
                disabled={!selectedSlot || saving}
                className="flex-1 py-3 rounded-xl font-semibold text-sm bg-[var(--brand-primary)] text-white shadow-sm hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-2"
              >
                {saving && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                {saving ?"Procesando..." :"Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Calificación */}
      {ratingModal.open && (
        <div className="fixed inset-0 z-[100] bg-[#0B1929]/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 text-center">
              <h3 className="text-xl font-bold text-[#0B1929] mb-2">Califica a tu Nutriólogo</h3>
              <p className="text-sm text-[#6B7A8D] mb-6">Tu opinión nos ayuda a mantener la mejor calidad en el servicio.</p>
              
              <div className="flex justify-center gap-2 mb-6">
                {[1, 2, 3, 4, 5].map(star => (
                  <button key={star} onClick={() => setRatingModal(prev => ({ ...prev, puntuacion: star }))} className="transition-transform hover:scale-110">
                    <Star size={32} className={`${star <= ratingModal.puntuacion ? 'fill-amber-400 text-amber-400' : 'text-[#E2E8F0]'}`} />
                  </button>
                ))}
              </div>

              <textarea
                value={ratingModal.comentario}
                onChange={(e) => setRatingModal(prev => ({ ...prev, comentario: e.target.value }))}
                placeholder="¿Qué te pareció la consulta? (Opcional)"
                className="w-full h-24 bg-[#F7F9FC] border border-[#E2E5EA] focus:border-[#1A6FD4] rounded-xl p-3 text-sm outline-none resize-none mb-6"
              />

              <div className="flex flex-col sm:flex-row gap-3">
                <button 
                  onClick={() => setRatingModal({ open: false, citaId: null, puntuacion: 5, comentario:"" })}
                  className="w-full sm:flex-1 py-3 rounded-xl font-semibold text-sm border border-[#E2E8F0] text-[#6B7A8D] hover:bg-[#F0F4FA] transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  onClick={submitRating}
                  disabled={saving}
                  className="w-full sm:flex-1 py-3 rounded-xl font-semibold text-sm bg-amber-500 text-white shadow-sm hover:bg-amber-600 transition-colors disabled:opacity-50 flex justify-center items-center gap-2"
                >
                  {saving ?"Enviando..." :"Enviar Calificación"}
                </button>
              </div>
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
        cancelText="Volver"
        danger={confirmAction?.danger ?? true}
        icon={confirmAction?.icon || "trash"}
      />
    </div>
  );
}

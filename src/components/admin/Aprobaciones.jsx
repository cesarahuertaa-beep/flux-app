import { useState, useEffect, useRef, useMemo } from "react";
import { CheckCircle2, XCircle, FileText, Trash2, RotateCcw, Search, X, MapPin, Clock, MessageCircle } from "lucide-react";
import { dbPeek, dbGet, dbGetFresh, dbPatch, dbDel, authInvite, authResetPassword, invalidateCache } from "../../lib/supabase";
import { ConfirmModal } from "../ui/ConfirmModal";
import { ListSkeleton } from "../ui/Skeleton";
import { checkAndCleanOrphanedEmail } from "../../lib/authRoles";
import { getInitials } from "../../utils/helpers";

const formatSolicitudFecha = (iso) => {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return null;
  }
};

export default function Aprobaciones({ setMsg, approverName = "" }) {
  const [filtroEstado, setFiltroEstado] = useState("pendiente"); // "todos" | "pendiente" | "rechazada"
  const [search, setSearch] = useState("");
  const [selectedSolId, setSelectedSolId] = useState(null);
  const _peekSols = dbPeek("solicitudes_profesionales?order=created_at.desc");
  const [solicitudes, setSolicitudes] = useState(() => Array.isArray(_peekSols) ? _peekSols : []);
  const [loading, setLoading] = useState(() => _peekSols === null);
  const hasLoadedRef = useRef(_peekSols !== null);
  const [confirmAction, setConfirmAction] = useState(null);

  const loadData = async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const data = await dbGet(`solicitudes_profesionales?order=created_at.desc`);
      setSolicitudes(data || []);
    } catch (e) {
      setMsg("❌ Error al cargar solicitudes.");
    }
    hasLoadedRef.current = true;
    setLoading(false);
  };

  useEffect(() => {
    loadData();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["solicitudes_profesionales", "profiles", "*"].includes(table)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadData(), 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, []);

  const handleApprove = (sol) => {
    const tipoLabel = sol.tipo === "nutriologo" ? "Nutriólogo" : "Estudiante de Nutrición";
    setConfirmAction({
      title: `¿Aprobar a ${sol.nombre}?`,
      description: `Se registrará como ${tipoLabel} y se le enviará un correo para acceder a la plataforma.`,
      confirmText: "Aprobar",
      danger: false,
      icon: "alert",
      onConfirm: async () => {
        try {
          const cleanEmail = sol.email.trim();
          const targetCedula = sol.tipo === "nutriologo_estudiante" ? null : (sol.cedula?.trim() || null);
          const { existingProfiles: existingProfs } = await checkAndCleanOrphanedEmail(cleanEmail);

          if (existingProfs && existingProfs.length > 0) {
            await dbPatch(`profiles?id=eq.${existingProfs[0].id}`, {
              role: sol.tipo,
              nombre: sol.nombre,
              cedula: targetCedula,
              nombre_marca: sol.nombre_marca || sol.nombre,
              mapa_url: sol.mapa_url || "",
              activo: true,
              ...(approverName ? { creado_por_nombre: approverName } : {})
            });
            try { await authResetPassword(cleanEmail); } catch (e) {}
          } else {
            try {
              const authUser = await authInvite(cleanEmail, {
                role: sol.tipo,
                nombre: sol.nombre,
                nombre_marca: sol.nombre_marca || sol.nombre,
                cedula: targetCedula,
                mapa_url: sol.mapa_url || "",
                ...(approverName ? { creado_por_nombre: approverName } : {})
              });
              if (authUser?.id) {
                await dbPatch(`profiles?id=eq.${authUser.id}`, {
                  role: sol.tipo,
                  nombre: sol.nombre,
                  cedula: targetCedula,
                  nombre_marca: sol.nombre_marca || sol.nombre,
                  mapa_url: sol.mapa_url || "",
                  activo: true,
                  ...(approverName ? { creado_por_nombre: approverName } : {})
                });
              }
            } catch (inviteErr) {
              if (inviteErr.message?.includes("already been registered") || inviteErr.message?.includes("already exists")) {
                const profsRetry = await dbGetFresh(`profiles?email=ilike.${encodeURIComponent(cleanEmail)}`).catch(() => []);
                if (profsRetry.length > 0) {
                  await dbPatch(`profiles?id=eq.${profsRetry[0].id}`, {
                    role: sol.tipo,
                    nombre: sol.nombre,
                    cedula: targetCedula,
                    nombre_marca: sol.nombre_marca || sol.nombre,
                    mapa_url: sol.mapa_url || "",
                    activo: true,
                    ...(approverName ? { creado_por_nombre: approverName } : {})
                  });
                }
                try { await authResetPassword(cleanEmail); } catch (e) {}
              } else {
                throw inviteErr;
              }
            }
          }

          setSolicitudes(prev => prev.filter(s => s.id !== sol.id));
          setConfirmAction(null);
          // Al aprobar, eliminamos la solicitud de solicitudes_profesionales para no dejar filas zombie
          await dbDel(`solicitudes_profesionales?id=eq.${sol.id}`).catch(() => {});
          invalidateCache("solicitudes_profesionales");
          invalidateCache("profiles");
          setMsg("✅ Solicitud aprobada y correo de acceso enviado.");
        } catch (e) {
          setMsg("❌ Error al aprobar: " + e.message);
          loadData();
        }
      }
    });
  };

  const handleReject = (sol) => {
    setConfirmAction({
      title: `¿Rechazar a ${sol.nombre}?`,
      description: "Esta solicitud se marcará como rechazada. Podrás verla en el filtro 'Rechazadas' y eliminarla o reactivarla cuando gustes.",
      confirmText: "Rechazar",
      danger: true,
      icon: "alert",
      onConfirm: async () => {
        setSolicitudes(prev => prev.map(s => s.id === sol.id ? { ...s, estado: 'rechazada' } : s));
        setConfirmAction(null);
        try {
          await dbPatch(`solicitudes_profesionales?id=eq.${sol.id}`, { estado: 'rechazada' });
          invalidateCache("solicitudes_profesionales");
          setMsg("⚠️ Solicitud rechazada.");
        } catch (e) {
          setMsg("❌ Error al rechazar: " + e.message);
          loadData();
        }
      }
    });
  };

  const handleReactivate = async (sol) => {
    setSolicitudes(prev => prev.map(s => s.id === sol.id ? { ...s, estado: 'pendiente' } : s));
    try {
      await dbPatch(`solicitudes_profesionales?id=eq.${sol.id}`, { estado: 'pendiente' });
      invalidateCache("solicitudes_profesionales");
      setMsg("✓ Solicitud reactivada a pendiente.");
    } catch (e) {
      setMsg("❌ Error al reactivar: " + e.message);
      loadData();
    }
  };

  const handleDelete = (id) => {
    setConfirmAction({
      title: "¿Eliminar registro?",
      description: "¿Estás seguro de eliminar este registro permanentemente? El correo quedará 100% liberado.",
      confirmText: "Eliminar",
      danger: true,
      icon: "trash",
      onConfirm: async () => {
        setSolicitudes(prev => prev.filter(s => s.id !== id));
        setConfirmAction(null);
        try {
          await dbDel(`solicitudes_profesionales?id=eq.${id}`);
          invalidateCache("solicitudes_profesionales");
          setMsg("✅ Registro eliminado y correo liberado.");
        } catch (e) {
          setMsg("❌ Error al eliminar: " + e.message);
          loadData();
        }
      }
    });
  };

  const countPendientes = useMemo(() => solicitudes.filter(s => s.estado === "pendiente").length, [solicitudes]);
  const countRechazadas = useMemo(() => solicitudes.filter(s => s.estado === "rechazada").length, [solicitudes]);

  const filterOptions = useMemo(() => [
    ["todos", `Todas (${solicitudes.length})`],
    ["pendiente", `Pendientes (${countPendientes})`],
    ["rechazada", `Rechazadas (${countRechazadas})`],
  ], [solicitudes.length, countPendientes, countRechazadas]);

  const filteredSolicitudes = useMemo(() => {
    let base = filtroEstado === "todos"
      ? solicitudes
      : solicitudes.filter(s => s.estado === filtroEstado);
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(s =>
      (s.nombre || "").toLowerCase().includes(q) ||
      (s.email || "").toLowerCase().includes(q) ||
      (s.nombre_marca || "").toLowerCase().includes(q) ||
      (s.cedula || "").toLowerCase().includes(q) ||
      (s.telefono || "").toLowerCase().includes(q)
    );
  }, [solicitudes, filtroEstado, search]);

  return (
    <div className="w-full max-w-full min-w-0 flex-1 min-h-full flex flex-col overflow-x-hidden bg-white md:bg-[#F7F9FC]">
      {/* ── CABECERA BLANCA UNIFICADA (estándar Directorio, Agenda, Plantillas y Mi Equipo) ── */}
      <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-8 md:pb-6 bg-white border-b-0 md:border-b border-[#E2E8F0] flex flex-col gap-2.5 md:gap-4 shrink-0">
        <div className="min-w-0">
          <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
            Panel de Administración
          </p>
          <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] truncate" style={{ fontFamily: "DM Sans" }}>
            Aprobaciones
          </h1>
          <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
            Solicitudes de registro y verificación de especialistas
          </p>
        </div>

        {/* Buscador a todo lo ancho */}
        <div className="relative w-full min-w-0">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
          <input
            type="text"
            placeholder="Buscar por nombre, correo, marca o cédula..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-[42px] bg-[#F8FAFC] border border-[#E2E8F0] text-[#0B1929] text-sm rounded-xl pl-10 pr-8 outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15 transition-all placeholder:text-[#9BA5B0]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BA5B0] hover:text-[#0B1929] p-0.5 cursor-pointer"
              title="Limpiar búsqueda"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Barra de filtros horizontales dentro de la cabecera blanca */}
        <div className="-mx-4 md:mx-0">
          <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
            {filterOptions.map(([k, lb]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFiltroEstado(k)}
                className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                  filtroEstado === k
                    ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                    : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#E8F1FB]"
                }`}
              >
                {lb}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── CUERPO DE CONTENIDO ── */}
      <div className="flex-1 w-full min-w-0 max-w-full p-0 md:p-8 pb-28 md:pb-8 flex flex-col">
        {loading ? (
          <div className="px-4 md:px-0">
            <ListSkeleton rows={4} />
          </div>
        ) : filteredSolicitudes.length === 0 ? (
          <div className="mx-4 md:mx-0 text-center py-16 bg-slate-50 rounded-2xl border border-slate-200">
            <div className="text-[15px] font-semibold text-[#6B7A8D]">
              {search.trim()
                ? "No se encontraron solicitudes con esa búsqueda"
                : filtroEstado === "pendiente"
                ? "No hay solicitudes pendientes"
                : filtroEstado === "rechazada"
                ? "No hay solicitudes rechazadas"
                : "No hay solicitudes registradas"}
            </div>
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
            <div className="lg:col-span-7 grid grid-cols-1 gap-0 md:gap-4">
              {filteredSolicitudes.map(s => {
                const fechaStr = formatSolicitudFecha(s.created_at);
                const isTitular = s.tipo === "nutriologo";
                const cleanPhone = s.telefono ? String(s.telefono).replace(/\D/g, "") : "";
                const waPhone = cleanPhone.length === 10 ? `52${cleanPhone}` : cleanPhone;
                const activeSolId = selectedSolId && filteredSolicitudes.some(x => x.id === selectedSolId) ? selectedSolId : filteredSolicitudes[0]?.id;
                const isSelected = activeSolId === s.id;

                return (
                  <div
                    key={s.id}
                    onClick={() => setSelectedSolId(s.id)}
                    className={`bg-white rounded-none md:rounded-2xl px-4 py-3.5 md:p-5 shadow-none md:shadow-xs border-b border-[#F1F5F9] last:border-b-0 md:border flex flex-col gap-3 md:gap-4 lg:cursor-pointer transition-all ${
                      isSelected ? "md:border-[var(--brand-primary)] md:ring-2 md:ring-[var(--brand-primary)]/15" : "md:border-[#E2E8F0]"
                    }`}
                  >
                    {/* Encabezado de la solicitud con avatar de iniciales y badges homologados */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-11 h-11 rounded-xl bg-[#F0F4FA] border border-[#E2E8F0] flex items-center justify-center font-bold text-sm text-[var(--brand-primary)] shrink-0">
                          {getInitials(s.nombre || "S")}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="font-bold text-[15px] md:text-base text-[#0B1929] leading-tight truncate">
                            {s.nombre || "Sin nombre"}
                          </h3>
                          <p className="text-xs md:text-sm text-[#6B7A8D] truncate mt-0.5">{s.email}</p>
                          <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                            <span
                              className={`text-[10px] font-bold tracking-wide px-2 py-0.5 rounded uppercase border ${
                                isTitular
                                  ? "bg-blue-50 text-blue-700 border-blue-200"
                                  : "bg-purple-50 text-purple-700 border-purple-200"
                              }`}
                            >
                              {isTitular ? "Titular" : "Estudiante"}
                            </span>
                            {s.estado === "rechazada" && (
                              <span className="text-[10px] font-bold tracking-wide px-2 py-0.5 rounded bg-red-50 text-red-600 border border-red-200 uppercase">
                                Rechazada
                              </span>
                            )}
                            {fechaStr && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#6B7A8D] font-medium">
                                <Clock size={11} className="text-[#94A3B8]" />
                                {fechaStr}
                              </span>
                            )}
                            {waPhone && (
                              <a
                                href={`https://wa.me/${waPhone}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F0FDF4] text-[#15803D] border border-[#DCFCE7] text-[11px] font-semibold no-underline hover:bg-[#DCFCE7] transition-colors"
                              >
                                <MessageCircle size={11} />
                                WhatsApp
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Detalles de verificación */}
                    <div className="bg-[#F8FAFC] border border-[#E2E8F0]/80 p-3 rounded-xl flex flex-col gap-1.5 text-xs md:text-sm">
                      <div className="text-[#0B1929]">
                        <span className="font-semibold text-[#6B7A8D]">Cédula:</span>{" "}
                        {s.tipo === "nutriologo_estudiante" ? (
                          <span className="text-[#6B7A8D] italic">N/A (Estudiante)</span>
                        ) : (
                          <span className="font-medium">{s.cedula || "No especificada"}</span>
                        )}
                      </div>
                      <div className="text-[#0B1929]">
                        <span className="font-semibold text-[#6B7A8D]">Marca / Consultorio:</span>{" "}
                        <span className="font-medium">{s.nombre_marca || "No especificada"}</span>
                      </div>
                      {(s.mapa_url || s.documentacion_url) && (
                        <div className="flex items-center gap-3 flex-wrap pt-1 lg:hidden">
                          {s.mapa_url && (
                            <a
                              href={s.mapa_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs md:text-sm text-[var(--brand-primary)] font-semibold hover:underline"
                            >
                              <MapPin size={14} className="shrink-0" />
                              Ver ubicación
                            </a>
                          )}
                          {s.documentacion_url && (
                            <a
                              href={s.documentacion_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs md:text-sm text-[var(--brand-primary)] font-semibold hover:underline"
                            >
                              <FileText size={14} className="shrink-0" />
                              Ver documento
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Botones de acción (visibles directamente en móvil y tarjeta) */}
                    {s.estado === "rechazada" ? (
                      <div className="flex items-center gap-2 mt-auto">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleReactivate(s); }}
                          className="flex-1 h-10 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs md:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw size={15} /> Reactivar a Pendiente
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDelete(s.id); }}
                          className="w-10 h-10 bg-white border border-[#E2E8F0] hover:bg-red-50 hover:border-red-200 text-[#6B7A8D] hover:text-red-500 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          title="Eliminar permanentemente"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 mt-auto">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleApprove(s); }}
                          className="flex-1 h-10 bg-[#10B981] hover:bg-[#059669] text-white rounded-xl text-xs md:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 size={15} /> Aprobar
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleReject(s); }}
                          className="flex-1 h-10 bg-white border border-[#E2E8F0] hover:bg-gray-50 text-[#6B7A8D] rounded-xl text-xs md:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <XCircle size={15} /> Rechazar
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDelete(s.id); }}
                          className="w-10 h-10 bg-white border border-[#E2E8F0] hover:bg-red-50 hover:border-red-200 text-[#6B7A8D] hover:text-red-500 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          title="Eliminar solicitud"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Inspector lateral Desktop */}
            {(() => {
              const inspected = (selectedSolId && filteredSolicitudes.find(x => x.id === selectedSolId)) || filteredSolicitudes[0];
              if (!inspected) return null;
              const isTitular = inspected.tipo === "nutriologo";
              const isPdfDoc = inspected.documentacion_url && /\.pdf($|\?)/i.test(inspected.documentacion_url);
              const isImgDoc = inspected.documentacion_url && !isPdfDoc;

              return (
                <div className="hidden lg:flex lg:col-span-5 lg:sticky lg:top-6 flex-col bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono uppercase tracking-widest text-[#6B7A8D]">Inspector de Verificación</p>
                      <h3 className="text-base font-bold text-[#0B1929] truncate">{inspected.nombre || "Sin nombre"}</h3>
                    </div>
                    <span className={`text-[10px] font-bold tracking-wide px-2.5 py-1 rounded-lg uppercase border shrink-0 ${
                      isTitular ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-purple-50 text-purple-700 border-purple-200"
                    }`}>
                      {isTitular ? "Titular" : "Estudiante"}
                    </span>
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-[#F8FAFC] p-3 rounded-xl border border-[#E2E8F0]">
                        <p className="text-[#6B7A8D] font-semibold">Marca / Consultorio</p>
                        <p className="text-[#0B1929] font-bold mt-0.5 truncate">{inspected.nombre_marca || "No especificada"}</p>
                      </div>
                      <div className="bg-[#F8FAFC] p-3 rounded-xl border border-[#E2E8F0]">
                        <p className="text-[#6B7A8D] font-semibold">Cédula</p>
                        <p className="text-[#0B1929] font-bold mt-0.5 truncate">
                          {isTitular ? (inspected.cedula || "No especificada") : "N/A (Estudiante)"}
                        </p>
                      </div>
                    </div>

                    {inspected.documentacion_url ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-[#0B1929]">Documento / Comprobante</span>
                          <a
                            href={inspected.documentacion_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-[var(--brand-primary)] hover:underline"
                          >
                            Abrir en pestaña →
                          </a>
                        </div>
                        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
                          {isPdfDoc ? (
                            <iframe
                              src={inspected.documentacion_url}
                              title="Vista previa documento"
                              className="w-full h-[300px] bg-white"
                            />
                          ) : isImgDoc ? (
                            <img
                              src={inspected.documentacion_url}
                              alt="Documento profesional"
                              className="w-full max-h-[300px] object-contain mx-auto bg-white"
                            />
                          ) : null}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#6B7A8D]">
                        Sin documento adjunto en esta solicitud.
                      </div>
                    )}

                    {inspected.mapa_url && (
                      <a
                        href={inspected.mapa_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between p-3 rounded-xl border border-[#E2E8F0] hover:border-[var(--brand-primary)] text-xs font-semibold text-[var(--brand-primary)] transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <MapPin size={15} />
                          Ver ubicación del consultorio
                        </span>
                        <span>Abrir mapa →</span>
                      </a>
                    )}

                    {inspected.estado === "rechazada" ? (
                      <div className="flex items-center gap-2 pt-2 border-t border-[#F0F4FA]">
                        <button
                          type="button"
                          onClick={() => handleReactivate(inspected)}
                          className="flex-1 h-10 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw size={15} /> Reactivar a Pendiente
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 pt-2 border-t border-[#F0F4FA]">
                        <button
                          type="button"
                          onClick={() => handleApprove(inspected)}
                          className="flex-1 h-10 bg-[#10B981] hover:bg-[#059669] text-white rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 size={15} /> Aprobar Solicitud
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReject(inspected)}
                          className="h-10 px-4 bg-white border border-[#E2E8F0] hover:bg-gray-50 text-[#6B7A8D] rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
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
        )}
      </div>

      <ConfirmModal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={confirmAction?.onConfirm}
        title={confirmAction?.title}
        description={confirmAction?.description}
        confirmText={confirmAction?.confirmText || "Eliminar"}
        cancelText={confirmAction?.cancelText || "Cancelar"}
        danger={confirmAction?.danger ?? true}
        icon={confirmAction?.icon || "trash"}
      />
    </div>
  );
}

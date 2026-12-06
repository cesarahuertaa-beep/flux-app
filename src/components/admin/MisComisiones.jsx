import React, { useState, useEffect, useMemo, useRef } from"react";
import { dbPeek, dbGet, dbPatch } from"../../lib/supabase";
import { Banknote, CheckCircle2, Clock, Calendar, CheckSquare, FileText } from"lucide-react";
import { getRatesForCutoff, getReceiptChargeMonthKey } from"../../utils/tarifas";
import { CustomSelect } from "../ui/CustomSelect";

const MODALIDAD_LABELS = {
  solo_comision: "Solo Comisión",
  mixto: "Sueldo Base + Comisión",
  sueldo_fijo: "Sueldo Fijo",
  honorarios: "Honorarios Fijos",
};

export default function MisComisiones({ myId, setMsg, embedded = false }) {
  const _peekMe = myId ? (dbPeek(`profiles?id=eq.${myId}&select=nombre`) || dbPeek(`profiles?id=eq.${myId}`)) : null;
  const _peekCfg = dbPeek("configuracion_plataforma?id=eq.1");
  const _peekComp = myId ? dbPeek(`staff_compensaciones?colaborador_id=eq.${myId}`) : null;
  const [myName, setMyName] = useState(() => Array.isArray(_peekMe) && _peekMe.length > 0 ? (_peekMe[0].nombre || "") : null);
  const [recibos, setRecibos] = useState([]);
  const [nominas, setNominas] = useState([]);
  const [nutriMap, setNutriMap] = useState({});
  const [compConfig, setCompConfig] = useState(() => (Array.isArray(_peekComp) && _peekComp.length > 0 ? _peekComp[0] : null));
  const [rawCfg, setRawCfg] = useState(() => Array.isArray(_peekCfg) && _peekCfg.length > 0 ? _peekCfg[0] : null);
  const [loading, setLoading] = useState(() => _peekMe === null);
  const hasLoadedRef = useRef(_peekMe !== null);
  const [filtroMes, setFiltroMes] = useState("todos");

  const loadData = async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      // Obtener el nombre propio del colaborador, config de plataforma y compensación real en BD
      const [me, cfg, compRows] = await Promise.all([
        dbGet(`profiles?id=eq.${myId}&select=nombre`),
        dbGet("configuracion_plataforma?id=eq.1"),
        myId ? dbGet(`staff_compensaciones?colaborador_id=eq.${myId}`).catch(() => []) : Promise.resolve([]),
      ]);
      if (cfg && cfg.length > 0) setRawCfg(cfg[0]);
      if (Array.isArray(compRows) && compRows.length > 0) {
        setCompConfig(compRows[0]);
      } else if (myId) {
        try {
          const savedComps = JSON.parse(localStorage.getItem("flux_staff_compensaciones_v1") || "{}");
          if (savedComps[myId]) setCompConfig(savedComps[myId]);
        } catch {
          // ignore local fallback error
        }
      }

      const nombre = me[0]?.nombre || "";
      setMyName(nombre);
      if (!nombre) { hasLoadedRef.current = true; setLoading(false); return; }

      // Obtener los nutriólogos y estudiantes que este colaborador invitó
      const profiles = await dbGet(`profiles?role=in.(nutriologo,nutriologo_estudiante)&creado_por_nombre=eq.${encodeURIComponent(nombre)}&select=id,nombre`);
      const nextMap = {};
      (profiles || []).forEach((p) => {
        if (p?.id) nextMap[p.id] = p.nombre || "Especialista";
      });
      setNutriMap(nextMap);

      let dataRecibos = [];
      if (profiles.length > 0) {
        const nutriIds = profiles.map(p => p.id);
        const queryIds = nutriIds.map(id => `nutriologo_id.eq.${id}`).join(',');
        // Solo obtener aprobados porque de ahí sale la nómina real
        dataRecibos = await dbGet(`recibos_pago?or=(${queryIds})&estado=eq.aprobado&order=created_at.desc`);
      }

      // Obtener el estado de nóminas del colaborador
      const dataNominas = await dbGet(`nomina_colaboradores?colaborador_nombre=eq.${encodeURIComponent(nombre)}`);

      setRecibos(dataRecibos || []);
      setNominas(dataNominas || []);
    } catch (e) {
      console.error(e);
      setMsg("❌ Error cargando comisiones:" + e.message);
    }
    hasLoadedRef.current = true;
    setLoading(false);
  };

  useEffect(() => {
    loadData();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["recibos_pago", "nomina_colaboradores", "staff_compensaciones", "configuracion_plataforma", "profiles", "clientes", "*"].includes(table)) return;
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
  }, [myId]);

  // Meses únicos de cobro real
  const mesesDisponibles = useMemo(() => {
    const setMeses = new Set();
    recibos.forEach(r => {
      const mKey = getReceiptChargeMonthKey(r);
      if (mKey) setMeses.add(mKey);
    });
    return Array.from(setMeses).sort().reverse();
  }, [recibos]);

  useEffect(() => {
    if (mesesDisponibles.length > 0 && filtroMes ==="todos") {
      setFiltroMes(mesesDisponibles[0]);
    }
  }, [mesesDisponibles, filtroMes]);

  const filtrados = useMemo(() => {
    if (filtroMes ==="todos") return recibos;
    return recibos.filter(r => getReceiptChargeMonthKey(r) === filtroMes);
  }, [recibos, filtroMes]);

  // Buscar si hay registro de nómina para el mes actual
  const nominaActual = nominas.find(n => n.mes_facturacion === filtroMes);

  const modalidad = compConfig?.modalidad || "solo_comision";
  const tieneComision = modalidad === "solo_comision" || modalidad === "mixto";
  const tieneSueldo = modalidad === "sueldo_fijo" || modalidad === "mixto" || modalidad === "honorarios";
  const sueldoBaseNum = Number(compConfig?.sueldo_base ?? compConfig?.sueldoBase) || 0;
  const bonoFijoNum = Number(compConfig?.bono_fijo ?? compConfig?.bonoFijo) || 0;
  const customPctVal = compConfig?.comision_pct ?? compConfig?.comisionPct;

  const recibosConComision = useMemo(() => {
    return filtrados.map((r) => {
      const baseNeto = Math.max(0, (Number(r.monto ?? r.monto_pagado) || 0) - (Number(r.monto_admin_premium) || 0));
      const rateForCut = getRatesForCutoff(rawCfg, r.created_at || r.fecha_corte_mes);
      const pctNum = customPctVal != null ? Number(customPctVal) : (Number(rateForCut.comision_pct) || 32);
      const comisionGenerada = tieneComision ? baseNeto * (pctNum / 100) : 0;
      return {
        ...r,
        especialistaNombre: nutriMap[r.nutriologo_id] || "Especialista",
        baseNeto,
        pctNum,
        comisionGenerada,
      };
    });
  }, [filtrados, rawCfg, customPctVal, tieneComision, nutriMap]);

  // Total acumulado (monto bruto generado por los nutriólogos) y comisión por fecha de corte
  const totalGenerado = filtrados.reduce((acc, r) => acc + Math.max(0, (Number(r.monto ?? r.monto_pagado) || 0) - (Number(r.monto_admin_premium) || 0)), 0);
  const miPago = useMemo(() => {
    if (filtroMes !== "todos" && nominaActual?.monto != null) {
      return Number(nominaActual.monto);
    }
    const sueldoMonto = (filtroMes !== "todos" && tieneSueldo) ? sueldoBaseNum : 0;
    const bonoMonto = (filtroMes !== "todos") ? bonoFijoNum : 0;
    const comisionesMonto = tieneComision
      ? recibosConComision.reduce((acc, item) => acc + item.comisionGenerada, 0)
      : 0;

    return sueldoMonto + comisionesMonto + bonoMonto;
  }, [recibosConComision, filtroMes, nominaActual, tieneSueldo, sueldoBaseNum, bonoFijoNum, tieneComision]);

  const formatMes = (yyyyMm) => {
    if (yyyyMm === 'todos') return 'Todos los meses (Histórico)';
    const [y, m] = yyyyMm.split('-');
    const date = new Date(y, m - 1);
    return date.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  };

  const confirmarRecepcion = async () => {
    if (!nominaActual) return;
    try {
      setMsg("Confirmando...");
      await dbPatch(`nomina_colaboradores?id=eq.${nominaActual.id}`, { 
        confirmado_por_colaborador: true, 
        fecha_confirmacion: new Date().toISOString() 
      });
      setMsg("✓ Pago confirmado exitosamente");
      loadData();
    } catch (e) {
      setMsg("❌ Error al confirmar:" + e.message);
    }
  };

  return (
    <div className={embedded ? "w-full space-y-4 md:space-y-6 animate-fade-in pb-4 md:pb-6" : "w-full max-w-4xl mx-auto space-y-4 md:space-y-6 animate-fade-in pb-28 md:pb-8 pt-2 md:pt-0"}>
      
      {/* Encabezado */}
      <div className="bg-white p-5 md:p-6 rounded-none md:rounded-2xl shadow-none md:shadow-sm border-y md:border border-[#E2E8F0] flex flex-col md:flex-row justify-between md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1929] flex items-center gap-2">
            <Banknote className="text-indigo-500" />
            Mis Comisiones
          </h2>
          <p className="hidden md:block text-[#6B7A8D] mt-1 text-sm">Resumen de ingresos generados por los nutriólogos que invitaste.</p>
        </div>
        
        <div className="flex items-center gap-2 bg-white border border-[#E2E8F0] rounded-xl px-3 py-1.5 shadow-sm">
          <Calendar size={16} className="text-[#6B7A8D] shrink-0" />
          <CustomSelect
            title="Filtrar por mes"
            value={filtroMes}
            onChange={(v) => setFiltroMes(v)}
            className="bg-transparent text-sm font-bold text-[#0B1929] focus:outline-none cursor-pointer capitalize border-none p-0 shadow-none"
            options={[
              { value: "todos", label: "Todos los meses (Histórico)" },
              ...mesesDisponibles.map((m) => ({ value: m, label: formatMes(m) })),
            ]}
          />
        </div>
      </div>

      {loading ? (
        <div className="text-center p-10 text-[#6B7A8D]">Cargando información...</div>
      ) : (
        <>
          {/* Tarjeta Principal de Ingresos */}
          <div className="bg-white rounded-none md:rounded-2xl shadow-none md:shadow-sm border-y md:border border-[#E2E8F0] overflow-hidden">
            <div className="p-6 md:p-8 bg-gradient-to-br from-indigo-50 to-white flex flex-col items-center justify-center text-center">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-indigo-100 text-[11px] font-bold text-indigo-700 mb-3 shadow-2xs">
                <span>{MODALIDAD_LABELS[modalidad] || "Esquema Colaborador"}</span>
                {tieneComision && customPctVal != null && <span>· {customPctVal}% comisión</span>}
              </div>
              <p className="text-sm font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Total a recibir este periodo</p>
              <h1 className="text-4xl md:text-5xl font-black text-indigo-600 tracking-tight">${miPago.toFixed(2)}</h1>
              <p className="text-xs text-[#6B7A8D] mt-3">
                Basado en ${totalGenerado.toFixed(2)} MXN en {filtrados.length} recibo{filtrados.length === 1 ? "" : "s"} aprobado{filtrados.length === 1 ? "" : "s"}
                {filtroMes !== "todos" && sueldoBaseNum > 0 && tieneSueldo ? ` · Sueldo base $${sueldoBaseNum.toFixed(2)}` : ""}
                {filtroMes !== "todos" && bonoFijoNum > 0 ? ` · Bono $${bonoFijoNum.toFixed(2)}` : ""}
              </p>
            </div>

            {/* Estado del pago del mes (si se filtró un mes) */}
            {filtroMes !== 'todos' && (totalGenerado > 0 || nominaActual) && (
              <div className="px-6 py-5 border-t border-[#E2E8F0] bg-gray-50 flex flex-col md:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  {!nominaActual?.transferido_por_admin ? (
                    <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center text-gray-500">
                      <Clock size={20} />
                    </div>
                  ) : !nominaActual?.confirmado_por_colaborador ? (
                    <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-500">
                      <Banknote size={20} />
                    </div>
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center text-green-600">
                      <CheckCircle2 size={20} />
                    </div>
                  )}

                  <div>
                    <h3 className="font-bold text-[#0B1929]">Estado de la transferencia</h3>
                    <p className="text-xs text-[#6B7A8D]">
                      {!nominaActual?.transferido_por_admin 
                        ?"En proceso de cálculo y liberación por el administrador."
                        : !nominaActual?.confirmado_por_colaborador
                        ?"El administrador ha marcado el pago como transferido. Por favor confirma de recibido."
                        : `Recibido y confirmado el ${new Date(nominaActual.fecha_confirmacion).toLocaleDateString()}`}
                    </p>
                  </div>
                </div>

                {/* Botón de Firma */}
                {nominaActual?.transferido_por_admin && !nominaActual?.confirmado_por_colaborador && (
                  <button 
                    onClick={confirmarRecepcion}
                    className="px-6 py-3 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl flex items-center gap-2 transition-all shadow-sm shrink-0 cursor-pointer"
                  >
                    <CheckSquare size={18} /> Confirmar Recepción (Firma)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Desglose de Recibos Aprobados (Tabla Desktop + Cards Móvil) */}
          <div className="bg-white rounded-none md:rounded-2xl shadow-none md:shadow-sm border-y md:border border-[#E2E8F0] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
              <h3 className="text-sm font-bold text-[#0B1929] flex items-center gap-2">
                <FileText size={16} className="text-indigo-500" />
                Desglose por recibo aprobado
              </h3>
              <span className="text-xs font-semibold text-[#6B7A8D]">
                {recibosConComision.length} registro{recibosConComision.length === 1 ? "" : "s"}
              </span>
            </div>

            {recibosConComision.length === 0 ? (
              <div className="p-8 text-center text-xs md:text-sm text-[#6B7A8D]">
                Aún no hay recibos aprobados vinculados a tu usuario{myName ? ` (${myName})` : ""} en este periodo.
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F8FAFC]/60 border-b border-[#E2E8F0] text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
                        <th className="py-3 px-5">Fecha</th>
                        <th className="py-3 px-5">Especialista</th>
                        <th className="py-3 px-5 text-right">Base Neta</th>
                        <th className="py-3 px-5 text-center">Tasa</th>
                        <th className="py-3 px-5 text-right">Tu Comisión</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F4FA] text-sm">
                      {recibosConComision.map((item) => (
                        <tr key={item.id} className="hover:bg-[#F8FAFC] transition-colors">
                          <td className="py-3 px-5 text-[#6B7A8D]">
                            {item.created_at ? new Date(item.created_at).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" }) : "N/A"}
                          </td>
                          <td className="py-3 px-5 font-semibold text-[#0B1929]">{item.especialistaNombre}</td>
                          <td className="py-3 px-5 text-right text-[#475569]">${item.baseNeto.toFixed(2)}</td>
                          <td className="py-3 px-5 text-center">
                            <span className="text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                              {tieneComision ? `${item.pctNum}%` : "Fijo"}
                            </span>
                          </td>
                          <td className="py-3 px-5 text-right font-black text-indigo-600">
                            ${item.comisionGenerada.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-[#F0F4FA]">
                  {recibosConComision.map((item) => (
                    <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0B1929] truncate">{item.especialistaNombre}</p>
                        <p className="text-[11px] text-[#6B7A8D]">
                          {item.created_at ? new Date(item.created_at).toLocaleDateString("es-MX", { day: "2-digit", month: "short" }) : "N/A"} · Base ${item.baseNeto.toFixed(2)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-black text-indigo-600">${item.comisionGenerada.toFixed(2)}</p>
                        <p className="text-[10px] font-bold text-[#6B7A8D]">{tieneComision ? `${item.pctNum}%` : "Fijo"}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

import React, { useState, useEffect, useRef } from "react";
import {
  X,
  ClipboardList,
  HeartPulse,
  RotateCcw,
  Check,
  Send,
  Calendar,
  AlertCircle,
  CheckCircle2,
  User,
  Phone,
  Mail,
  ShieldAlert,
} from "lucide-react";
import {
  EMPTY_ANAMNESIS,
  peekClinicalRecord,
  fetchClinicalRecord,
  saveClinicalRecord,
} from "../../lib/clinicalRecord";
import { splitFullName, joinFullName, formatShortName } from "../../utils/helpers";
import { dbPeek, dbPatch, dbPost, syncPersonalData } from "../../lib/supabase";
import { ConfirmModal } from "../ui/ConfirmModal";
import { CustomSelect } from "../ui/CustomSelect";
import { calcEdadFromBirthdate, enrichMetrica, generateSmartMacroPrescription, generateSmartTrainingPrescription } from "../../lib/bodyComposition";
import { extractClinicalHighlights, syncDualDomainSummariesInBackground } from "../../lib/clinicalAi";

const GENERO_OPTIONS = [
  { value: "", label: "Selecciona..." },
  { value: "Femenino", label: "Femenino" },
  { value: "Masculino", label: "Masculino" }
];

const normalizeGeneroVal = (val) => {
  if (!val) return "";
  const s = String(val).trim();
  if (s === "M" || s.toLowerCase() === "masculino" || s.toLowerCase() === "hombre") return "Masculino";
  if (s === "F" || s.toLowerCase() === "femenino" || s.toLowerCase() === "mujer") return "Femenino";
  return s.toLowerCase().startsWith("f") ? "Femenino" : "Masculino";
};

const fmtDate = (d) => {
  if (!d) return "";
  const dt = new Date(d.includes("T") ? d : `${d}T12:00:00`);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export default function ExpedienteClinicoModal({
  cliente,
  isOpen,
  onClose,
  mode = "nutriologo", // 'nutriologo' | 'paciente'
  initialSection = null,
  onSaved = null,
}) {
  const clienteId = cliente?.id;
  const [record, setRecord] = useState(() => peekClinicalRecord(clienteId));
  const [historiaStep, setHistoriaStep] = useState("perfil"); // 'perfil' | 'clinico'
  
  // Perfil del paciente editable
  const [perfil, setPerfil] = useState({
    nombre: cliente?.nombre || "",
    email: cliente?.email || "",
    telefono: cliente?.telefono || "",
    sexo: normalizeGeneroVal(cliente?.genero || cliente?.sexo || "Masculino"),
    fecha_nacimiento: cliente?.fecha_nacimiento || "",
  });

  const [anamnesis, setAnamnesis] = useState(() => {
    const local = peekClinicalRecord(clienteId);
    return {
      ...EMPTY_ANAMNESIS,
      ...(local?.anamnesis || {}),
    };
  });

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [showConfirmReset, setShowConfirmReset] = useState(false);
  const dirtyRef = useRef(false);
  const remoteLoadedRef = useRef(false);
  const clienteSnapRef = useRef(cliente);
  useEffect(() => {
    clienteSnapRef.current = cliente;
  }, [cliente]);

  useEffect(() => {
    if (!isOpen || !clienteId) return;
    let active = true;
    dirtyRef.current = false;
    remoteLoadedRef.current = false;

    const c = clienteSnapRef.current;
    const local = peekClinicalRecord(clienteId);
    setRecord(local);
    setAnamnesis({
      ...EMPTY_ANAMNESIS,
      ...(local?.anamnesis || {}),
    });
    setPerfil({
      nombre: c?.nombre || "",
      email: c?.email || "",
      telefono: c?.telefono || local?.anamnesis?.telefono || "",
      fecha_nacimiento: c?.fecha_nacimiento || local?.anamnesis?.fecha_nacimiento || "",
      sexo: normalizeGeneroVal(c?.genero || c?.sexo || local?.anamnesis?.sexo || "Masculino"),
    });

    fetchClinicalRecord(clienteId, { fresh: true }).then((fresh) => {
      if (!active) return;
      remoteLoadedRef.current = true;
      setRecord(fresh);
      setSaveError("");
      if (dirtyRef.current) return;
      const latestClient = clienteSnapRef.current;
      setAnamnesis({
        ...EMPTY_ANAMNESIS,
        ...(fresh?.anamnesis || {}),
      });
      setPerfil((prev) => ({
        ...prev,
        nombre: latestClient?.nombre || prev.nombre,
        telefono: latestClient?.telefono || fresh?.anamnesis?.telefono || prev.telefono,
        fecha_nacimiento: latestClient?.fecha_nacimiento || fresh?.anamnesis?.fecha_nacimiento || prev.fecha_nacimiento,
        sexo: normalizeGeneroVal(latestClient?.genero || latestClient?.sexo || fresh?.anamnesis?.sexo || prev.sexo),
      }));
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, [isOpen, clienteId]);

  if (!isOpen || !cliente) return null;

  const updAnamnesis = (k, v) => {
    dirtyRef.current = true;
    setSaveError("");
    setAnamnesis((prev) => ({ ...prev, [k]: v }));
  };
  const updPerfil = (k, v) => {
    dirtyRef.current = true;
    setSaveError("");
    setPerfil((prev) => ({ ...prev, [k]: v }));
  };
  const [nameParts, setNameParts] = useState(() => splitFullName(perfil?.nombre, perfil?.apellidos));

  useEffect(() => {
    const joined = joinFullName(nameParts.nombres, nameParts.apellidos);
    if ((perfil?.nombre || "").trim() !== joined) {
      setNameParts(splitFullName(perfil?.nombre, perfil?.apellidos));
    }
  }, [perfil?.nombre, perfil?.apellidos]);

  const handleNamePartChange = (field, value) => {
    dirtyRef.current = true;
    setSaveError("");
    const nextParts = { ...nameParts, [field]: value };
    setNameParts(nextParts);
    setPerfil((prev) => ({
      ...prev,
      nombre: joinFullName(nextParts.nombres, nextParts.apellidos),
      apellidos: (nextParts.apellidos || "").trim() || null,
    }));
  };

  const edadNum = perfil.fecha_nacimiento ? calcEdadFromBirthdate(perfil.fecha_nacimiento) : null;

  // Guardar cambios en el expediente e información del cliente
  const handleSaveExpediente = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const baseRecord = remoteLoadedRef.current
        ? record
        : await fetchClinicalRecord(clienteId, { fresh: true }).catch(() => record);

      // 1. Guardar cambios en la tabla clientes si cambiaron datos
      const patchData = {
        nombre: perfil.nombre || cliente.nombre,
        telefono: perfil.telefono || null,
        fecha_nacimiento: perfil.fecha_nacimiento || null,
        genero: perfil.sexo || "Masculino",
      };
      await dbPatch(`clientes?id=eq.${clienteId}`, patchData).catch(() => {});
      if (cliente.email) {
        await syncPersonalData(cliente.email, {
          nombre: patchData.nombre,
          telefono: patchData.telefono,
          fecha_nacimiento: patchData.fecha_nacimiento,
          genero: patchData.genero,
        }).catch(() => {});
      }

      // 2. Guardar en expediente clínico y actualizar diagnóstico con IA
      const updatedAnamnesis = {
        ...anamnesis,
        nombre: perfil.nombre,
        telefono: perfil.telefono,
        fecha_nacimiento: perfil.fecha_nacimiento || null,
        sexo: perfil.sexo,
        updated_at: new Date().toISOString(),
        completado_por: anamnesis.completado_por || mode,
      };

      // Generación inmediata de síntesis analítica y encolar auditoría con IA en segundo plano
      const highlights = extractClinicalHighlights(updatedAnamnesis, { ...cliente, ...patchData });
      updatedAnamnesis.resumen_ia = {
        texto: highlights.sintesisTexto,
        diagnostico: highlights.sintesisTexto,
        alertas: {
          patologias_normalizadas: highlights.patologias.tags,
          exclusiones_alimentarias: highlights.alergias.tags,
          observacion_alergias: "Exclusión de alérgenos reportados",
        },
        medicacion_normalizada: highlights.medicacion.raw || "Sin medicación reportada",
        heredo_normalizado: highlights.heredo.raw || "Sin antecedentes reportados",
        contexto_normalizado: {
          ocupacion: highlights.habitos.ocupacion || "No especificada",
          digestion: highlights.digestivo.isNormal ? "Función digestiva conservada" : highlights.digestivo.raw,
          alcohol_tabaco: highlights.habitos.alcoholTabaco || "No reportado",
        },
        directrices_nutricionales: [],
        origen: "analitico",
        pending_ai: true,
        generado_en: new Date().toISOString(),
        highlights,
      };

      const next = {
        ...baseRecord,
        anamnesis_completada: true,
        anamnesis: updatedAnamnesis,
        solicitud_activa: mode === "paciente" && baseRecord.solicitud_activa === "historia_inicial" ? null : baseRecord.solicitud_activa,
        ultima_respuesta_paciente: mode === "paciente" ? new Date().toISOString() : baseRecord.ultima_respuesta_paciente,
      };

      const saved = await saveClinicalRecord(clienteId, next, { throwOnDbError: true });
      dirtyRef.current = false;
      setRecord(saved);

      // Proceso secundario en segundo plano: actualizar resúmenes exclusivos de Dieta y Rutina al modificar el expediente
      try {
        const ms = dbPeek(`metricas_progreso?cliente_id=eq.${clienteId}&order=fecha.desc`);
        const latestMetrica = Array.isArray(ms) && ms.length > 0 ? enrichMetrica(ms[0]) : null;
        const mergedCliente = { ...cliente, ...patchData };
        const sp = generateSmartMacroPrescription({
          cliente: mergedCliente,
          metrica: latestMetrica,
          clinicalRec: saved,
        });
        const stp = generateSmartTrainingPrescription({
          cliente: mergedCliente,
          metrica: latestMetrica,
          clinicalRec: saved,
          smartPrescription: sp,
        });
        syncDualDomainSummariesInBackground({
          clienteId,
          cliente: mergedCliente,
          clinicalRec: saved,
          metrica: latestMetrica,
          smartPrescription: sp,
          smartTrainingPrescription: stp,
          force: true,
        }).catch(() => {});
      } catch {}

      // Si el paciente completó la historia inicial, notificar a su especialista
      if (mode === "paciente" && cliente?.nutriologo_id) {
        dbPost("notificaciones", {
          profile_id: cliente.nutriologo_id,
          titulo: "Expediente actualizado",
          mensaje: `${cliente.nombre || "Tu paciente"} ha completado o actualizado su expediente clínico.`,
          tipo: "expediente",
          link_url: "clientes",
          entidad_id: cliente.id,
        }).catch(() => {});
      }

      if (onSaved) onSaved(saved, patchData);
      onClose();
    } catch (e) {
      setSaveError(e?.message || "No se pudo guardar el expediente en la nube. Intenta nuevamente.");
    } finally {
      setSaving(false);
    }
  };

  // Reiniciar cuestionario (con ConfirmModal nativo)
  const executeResetAnamnesis = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const next = {
        ...record,
        anamnesis_completada: false,
        draft_step: null,
        draft_anamnesis: null,
        solicitud_activa: null,
        solicitud_fecha: null,
        anamnesis: { ...EMPTY_ANAMNESIS },
        resumenes_programacion: null,
      };
      const saved = await saveClinicalRecord(clienteId, next, { allowReset: true, throwOnDbError: true });
      dirtyRef.current = false;
      setRecord(saved);
      setAnamnesis({ ...EMPTY_ANAMNESIS });
      setShowConfirmReset(false);
      if (onSaved) onSaved(saved);
      onClose();
    } catch (e) {
      setShowConfirmReset(false);
      setSaveError(e?.message || "No se pudo reiniciar la ficha en la nube. Intenta nuevamente.");
    } finally {
      setSaving(false);
    }
  };

  const isCurrentlyRequested = record.solicitud_activa === "historia_inicial";

  const togglePatientRequest = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const next = {
        ...record,
        solicitud_activa: isCurrentlyRequested ? null : "historia_inicial",
        solicitud_fecha: isCurrentlyRequested ? null : new Date().toISOString(),
      };
      const saved = await saveClinicalRecord(clienteId, next, { throwOnDbError: true });
      setRecord(saved);
      if (!isCurrentlyRequested && cliente?.auth_id) {
        await dbPost("notificaciones", {
          profile_id: cliente.auth_id,
          titulo: "Completa tu expediente inicial",
          mensaje: "Tu especialista te ha solicitado llenar o actualizar tus antecedentes y hábitos clínicos.",
          tipo: "alerta",
          link_url: "perfil",
          entidad_id: cliente.id,
        }).catch(() => {});
      }
      if (onSaved) onSaved(saved);
    } catch (e) {
      setSaveError(e?.message || "No se pudo actualizar la solicitud del expediente.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-[#0B1929]/45 backdrop-blur-sm flex items-center justify-center p-0 md:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-none md:rounded-2xl w-full md:max-w-2xl h-full max-h-full md:h-auto md:max-h-[90vh] flex flex-col shadow-xl border-0 md:border md:border-[#E2E8F0] overflow-hidden">
        {/* Header */}
        <div className="px-4 pt-3.5 pb-2.5 md:px-5 md:py-4 border-b-0 md:border-b md:border-[#E2E8F0] flex items-center justify-between gap-3 bg-white modal-safe-header">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-bold text-[#0B1929] truncate">
                {mode === "paciente" ? "Ficha Clínica Permanente" : `Expediente · ${formatShortName(perfil.nombre || cliente.nombre, cliente.apellidos)}`}
              </h2>
              {anamnesis.updated_at && (
                <p className="text-[11px] text-[#6B7A8D] truncate">
                  Última actualización: {fmtDate(anamnesis.updated_at)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#6B7A8D] hover:bg-[#F1F5F9] hover:text-[#0B1929] transition-colors cursor-pointer shrink-0"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs de navegación de las 2 áreas del Expediente Clínico */}
        <div className="px-4 pt-1 pb-2.5 md:px-5 md:py-3 bg-white md:bg-[#F8FAFC] border-b-0 md:border-b md:border-[#E2E8F0] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex gap-1.5 w-full sm:w-auto">
            {[
              { id: "perfil", label: "1. Ficha de Identificación", icon: User },
              { id: "clinico", label: "2. Antecedentes Clínicos", icon: HeartPulse },
            ].map((st) => {
              const Icon = st.icon;
              const active = historiaStep === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setHistoriaStep(st.id)}
                  className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer border ${
                    active
                      ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-xs"
                      : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:text-[#0B1929]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body del Expediente */}
        <div className="px-4 pt-2 pb-4 md:p-5 overflow-y-auto flex-1 space-y-4 bg-white">
          {/* SECCIÓN 1: IDENTIFICACIÓN PERMANENTE */}
          {historiaStep === "perfil" && (
            <div className="space-y-4">
              <div className="bg-transparent border-0 rounded-none p-0 md:bg-[#F8FAFC] md:border md:border-[#E2E8F0] md:rounded-2xl md:p-4 space-y-3.5">
                <span className="block text-xs font-bold text-[#0B1929]">
                  Ficha de Identificación del Paciente
                </span>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Nombre(s) */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#0B1929] mb-1">
                      Nombre(s)
                    </label>
                    <input
                      type="text"
                      value={nameParts.nombres}
                      onChange={(e) => handleNamePartChange("nombres", e.target.value)}
                      placeholder="Nombre(s) del paciente"
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>

                  {/* Apellido(s) */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#0B1929] mb-1">
                      Apellido(s)
                    </label>
                    <input
                      type="text"
                      value={nameParts.apellidos}
                      onChange={(e) => handleNamePartChange("apellidos", e.target.value)}
                      placeholder="Apellido(s) del paciente"
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>

                  {/* Correo Electrónico */}
                  <div>
                    <label className="block text-xs font-bold text-[#0B1929] mb-1">
                      Correo Electrónico
                    </label>
                    <input
                      type="email"
                      value={perfil.email}
                      disabled
                      className="w-full bg-slate-100 border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#6B7A8D] cursor-not-allowed"
                      title="El correo es el identificador único de cuenta"
                    />
                  </div>

                  {/* Teléfono / WhatsApp */}
                  <div>
                    <label className="block text-xs font-bold text-[#0B1929] mb-1">
                      Teléfono / WhatsApp
                    </label>
                    <input
                      type="tel"
                      value={perfil.telefono}
                      onChange={(e) => updPerfil("telefono", e.target.value)}
                      placeholder="Ej. +52 55 1234 5678"
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>

                  {/* Fecha de Nacimiento */}
                  <div>
                    <label className="block text-xs font-bold text-[#0B1929] mb-1">
                      Fecha de Nacimiento {edadNum !== null && <span className="text-[var(--brand-primary)] font-normal">({edadNum} años)</span>}
                    </label>
                    <input
                      type="date"
                      value={perfil.fecha_nacimiento}
                      onChange={(e) => updPerfil("fecha_nacimiento", e.target.value)}
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>

                  {/* Género Biológico */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#0B1929] mb-1">
                      Género Biológico
                    </label>
                    <CustomSelect
                      value={perfil.sexo}
                      onChange={(val) => updPerfil("sexo", val)}
                      placeholder="Selecciona..."
                      options={GENERO_OPTIONS}
                    />
                  </div>
                </div>
              </div>

              {/* Ocupación y contexto general */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Ocupación y contexto laboral / diario
                </label>
                <input
                  type="text"
                  value={anamnesis.ocupacion_actividad || ""}
                  onChange={(e) => updAnamnesis("ocupacion_actividad", e.target.value)}
                  placeholder="Ej. Ingeniero de software sedentario 8h, estudiante, comerciante..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
            </div>
          )}

          {/* SECCIÓN 2: ANTECEDENTES CLÍNICOS Y MÉDICOS */}
          {historiaStep === "clinico" && (
            <div className="space-y-4">
              {/* Patologías */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Condiciones médicas o patologías crónicas
                </label>
                <input
                  type="text"
                  value={anamnesis.patologias || ""}
                  onChange={(e) => updAnamnesis("patologias", e.target.value)}
                  placeholder="Ej. Resistencia a la insulina, hipotiroidismo, hipertensión, SOP..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Antecedentes Heredofamiliares */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Antecedentes Heredofamiliares
                </label>
                <input
                  type="text"
                  value={anamnesis.antecedentes_heredofamiliares || ""}
                  onChange={(e) => updAnamnesis("antecedentes_heredofamiliares", e.target.value)}
                  placeholder="Ej. Diabetes tipo 2 (padre), hipertensión arterial (madre), cardiopatías..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Medicación */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Medicación y suplementación crónica actual
                </label>
                <input
                  type="text"
                  value={anamnesis.medicacion_suplementos || ""}
                  onChange={(e) => updAnamnesis("medicacion_suplementos", e.target.value)}
                  placeholder="Ej. Metformina 850mg c/12h, Levotiroxina 50mcg, Omega 3..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Salud hormonal y ciclo menstrual */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Salud hormonal y ciclo menstrual (si aplica)
                </label>
                <input
                  type="text"
                  value={anamnesis.salud_hormonal_ciclo || ""}
                  onChange={(e) => updAnamnesis("salud_hormonal_ciclo", e.target.value)}
                  placeholder="Ej. Ciclo regular de 28-30 días, SOP, uso de anticonceptivos hormonales, menopausia..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Historial de peso y dietas previas */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Historial de peso y dietas previas
                </label>
                <input
                  type="text"
                  value={anamnesis.historial_dietas_peso || ""}
                  onChange={(e) => updAnamnesis("historial_dietas_peso", e.target.value)}
                  placeholder="Ej. Ha seguido dietas keto o hipocalóricas con rebote, peso habitual adulto 75-80 kg..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Trastornos del sueño o turnos laborales */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Trastornos del sueño o turnos laborales
                </label>
                <input
                  type="text"
                  value={anamnesis.calidad_sueno || ""}
                  onChange={(e) => updAnamnesis("calidad_sueno", e.target.value)}
                  placeholder="Ej. Sin trastornos, apnea del sueño, insomnio crónico, turnos nocturnos rotativos..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Alergias o intolerancias */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Alergias o intolerancias alimentarias crónicas
                </label>
                <input
                  type="text"
                  value={anamnesis.alergias_intolerancias || ""}
                  onChange={(e) => updAnamnesis("alergias_intolerancias", e.target.value)}
                  placeholder="Ej. Lactosa, mariscos, cacahuate, celiaquía/gluten..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Síntomas digestivos */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Síntomas digestivos o gastrointestinales crónicos
                </label>
                <input
                  type="text"
                  value={anamnesis.sintomas_gi || ""}
                  onChange={(e) => updAnamnesis("sintomas_gi", e.target.value)}
                  placeholder="Ej. Normal, reflujo gastroesofágico frecuente, colitis, estreñimiento..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Cirugías o lesiones */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Cirugías previas o lesiones osteomusculares crónicas
                </label>
                <input
                  type="text"
                  value={anamnesis.cirugias_lesiones || ""}
                  onChange={(e) => updAnamnesis("cirugias_lesiones", e.target.value)}
                  placeholder="Ej. Apendicectomía (2020), lesión menisco rodilla derecha, hernia lumbar L4-L5..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Consumo alcohol o tabaco */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Toxicomanías: Consumo de alcohol o tabaco
                </label>
                <input
                  type="text"
                  value={anamnesis.consumo_alcohol_tabaco || ""}
                  onChange={(e) => updAnamnesis("consumo_alcohol_tabaco", e.target.value)}
                  placeholder="Ej. Social fines de semana (cerveza) / No fumador..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {/* Notas permanentes de la consulta */}
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Notas y pautas clínicas permanentes (Opcional)
                </label>
                <textarea
                  rows={3}
                  value={anamnesis.notas_consulta || ""}
                  onChange={(e) => updAnamnesis("notas_consulta", e.target.value)}
                  placeholder="Comentarios clínicos de largo plazo, consideraciones éticas, estilo de vida general..."
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2 text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer del Modal */}
        {saveError && (
          <div className="px-4 py-2 md:px-5 bg-rose-50 border-t border-rose-200 flex items-center gap-2 text-xs text-rose-700 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span className="flex-1">{saveError}</span>
          </div>
        )}
        <div className="px-4 py-3 md:px-5 md:py-3.5 border-t border-[#E2E8F0] bg-white flex items-center justify-between gap-2 modal-safe-footer">
          {mode === "nutriologo" ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowConfirmReset(true)}
                className="h-9 px-2.5 sm:px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer disabled:opacity-50 transition-colors"
                title="Borra la historia inicial para volver a realizar el cuestionario clínico"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Reiniciar Ficha</span>
              </button>

              <button
                type="button"
                onClick={togglePatientRequest}
                disabled={saving}
                className={`h-9 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer border ${
                  isCurrentlyRequested
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                    : "bg-[#F8FAFC] text-[#0B1929] border-[#E2E8F0] hover:bg-gray-100"
                }`}
                title="Solicitar al paciente que responda o actualice desde su app"
              >
                {isCurrentlyRequested ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="hidden sm:inline">Solicitado</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                    <span className="hidden sm:inline">Solicitar al paciente</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 sm:px-4 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#6B7A8D] hover:bg-gray-50 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              title="Cerrar expediente"
            >
              <X className="w-4 h-4 sm:hidden shrink-0" />
              <span className="hidden sm:inline">Cerrar</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveExpediente}
              className="h-9 px-3.5 sm:px-4 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50 shadow-sm flex items-center justify-center gap-1.5"
            >
              {saving ? (
                <span>Guardando...</span>
              ) : (
                <>
                  <Check className="w-4 h-4 sm:hidden shrink-0" />
                  <span className="sm:hidden">Guardar</span>
                  <span className="hidden sm:inline">Guardar Cambios</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Modal Nativo de Confirmación para Reiniciar */}
      <ConfirmModal
        isOpen={showConfirmReset}
        onClose={() => setShowConfirmReset(false)}
        onConfirm={executeResetAnamnesis}
        title="¿Reiniciar Ficha Clínica?"
        description="Se limpiará el registro de antecedentes clínicos del paciente para que puedas volver a responder el expediente o solicitárselo nuevamente."
        confirmText="Sí, reiniciar"
        cancelText="Cancelar"
        danger={false}
        icon="alert"
      />
    </div>
  );
}

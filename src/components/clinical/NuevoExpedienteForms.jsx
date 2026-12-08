import React, { useState, useEffect, useMemo, useRef } from "react";
import { splitFullName, joinFullName } from "../../utils/helpers";
import {
  ClipboardList,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Calendar,
  Send,
  User,
  HeartPulse,
  Utensils,
  Sparkles,
  Clock,
  Save,
  AlertCircle,
  Phone,
  Mail,
  ChevronRight,
  X,
  MessageCircle,
  HelpCircle,
  Lightbulb,
  AlertTriangle
} from "lucide-react";
import {
  peekClinicalRecord,
  fetchClinicalRecord,
  saveClinicalRecord,
  EMPTY_ANAMNESIS
} from "../../lib/clinicalRecord";
import { dbPeek, dbPatch, dbPost, storageUpload, syncPersonalData } from "../../lib/supabase";
import { extractClinicalHighlights, syncDualDomainSummariesInBackground } from "../../lib/clinicalAi";
import { enrichMetrica, generateSmartMacroPrescription, generateSmartTrainingPrescription } from "../../lib/bodyComposition";
import { CustomSelect } from "../ui/CustomSelect";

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

function calcAge(birthdate) {
  if (!birthdate) return null;
  const b = new Date(birthdate + "T12:00:00");
  if (isNaN(b.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - b.getFullYear();
  const m = today.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < b.getDate())) {
    age--;
  }
  return age >= 0 && age < 130 ? age : null;
}

function sanitizeWhatsAppPhone(phone) {
  if (!phone) return "";
  let clean = String(phone).replace(/\D/g, "");
  if (clean.length === 10) clean = "52" + clean;
  return clean;
}

function fmtFechaHora(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function NuevoExpedienteForms({
  cliente,
  onFinished,
  onBackToList,
  setMsg,
  mode = "nutriologo" // "nutriologo" | "paciente" | "mi_plan"
}) {
  const clienteId = cliente?.id;
  const isPatientMode = mode === "paciente";
  const isMiPlan = mode === "mi_plan";
  const isPersonal = isPatientMode || isMiPlan;
  const [record, setRecord] = useState(() => peekClinicalRecord(clienteId));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const dirtyRef = useRef(false);
  const remoteLoadedRef = useRef(false);
  const clienteSnapRef = useRef(cliente);
  useEffect(() => {
    clienteSnapRef.current = cliente;
  }, [cliente]);

  // Determinar paso inicial:
  // - Modo paciente o Mi Plan: empieza directamente en 1 o en su borrador previo guardado (nunca en paso 0 de decisión).
  // - Modo nutriólogo con paciente externo: si tiene borrador va a ese paso; si ya se solicitó al paciente va a "pending_patient"; sino va a 0 (decisión).
  const [step, setStep] = useState(() => {
    const rec = peekClinicalRecord(clienteId);
    if (isPersonal) {
      if (rec?.draft_step && [1, 2].includes(rec.draft_step)) {
        return rec.draft_step;
      }
      return 1;
    }
    if (rec?.draft_step && [1, 2].includes(rec.draft_step)) {
      return rec.draft_step;
    }
    if (rec?.solicitud_activa === "historia_inicial") {
      return "pending_patient";
    }
    return 0; // Pregunta de bienvenida
  });

  // Estado del perfil del paciente
  const [perfil, setPerfil] = useState({
    nombre: cliente?.nombre || "",
    email: cliente?.email || "",
    telefono: cliente?.telefono || "",
    sexo: normalizeGeneroVal(cliente?.genero || cliente?.sexo || "Masculino"),
    fecha_nacimiento: cliente?.fecha_nacimiento || "",
    foto_url: cliente?.foto_url || "",
    objetivo: cliente?.objetivo || "",
  });

  // Estado de la anamnesis
  const [anamnesis, setAnamnesis] = useState(() => {
    const peek = peekClinicalRecord(clienteId);
    return {
      ...EMPTY_ANAMNESIS,
      ...(peek?.anamnesis || {}),
      ...(peek?.draft_anamnesis || {}),
      objetivo_principal: peek?.anamnesis?.objetivo_principal || peek?.draft_anamnesis?.objetivo_principal || cliente?.objetivo || "",
    };
  });

  // Sincronizar con almacenamiento remoto
  useEffect(() => {
    if (!clienteId) return;
    let active = true;
    dirtyRef.current = false;
    remoteLoadedRef.current = false;

    fetchClinicalRecord(clienteId, { fresh: true }).then((fresh) => {
      if (!active) return;
      remoteLoadedRef.current = true;
      setRecord(fresh);
      setSaveError("");
      if (dirtyRef.current) return;

      const latestClient = clienteSnapRef.current;
      if (isPersonal) {
        if (fresh?.draft_step && [1, 2].includes(fresh.draft_step)) {
          setStep(fresh.draft_step);
        } else {
          setStep((prev) => (typeof prev === "number" ? prev : 1));
        }
      } else {
        if (fresh?.draft_step && [1, 2].includes(fresh.draft_step)) {
          setStep((prev) => (prev === 0 ? fresh.draft_step : prev));
        } else if (fresh?.solicitud_activa === "historia_inicial") {
          setStep((prev) => (prev === 0 ? "pending_patient" : prev));
        }
      }
      if (fresh?.anamnesis) {
        setAnamnesis((prev) => ({
          ...prev,
          ...fresh.anamnesis,
          ...(fresh.draft_anamnesis || {}),
          objetivo_principal:
            fresh.anamnesis.objetivo_principal ||
            fresh.draft_anamnesis?.objetivo_principal ||
            latestClient?.objetivo ||
            prev.objetivo_principal ||
            "",
        }));
      }
      setPerfil((prev) => ({
        ...prev,
        nombre: latestClient?.nombre || prev.nombre,
        telefono: latestClient?.telefono || fresh?.anamnesis?.telefono || prev.telefono,
        fecha_nacimiento: latestClient?.fecha_nacimiento || fresh?.anamnesis?.fecha_nacimiento || prev.fecha_nacimiento,
        sexo: normalizeGeneroVal(latestClient?.genero || latestClient?.sexo || fresh?.anamnesis?.sexo || prev.sexo),
        objetivo: latestClient?.objetivo || fresh?.anamnesis?.objetivo_principal || prev.objetivo,
      }));
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, [clienteId, isPersonal]);

  const edadCalc = useMemo(() => calcAge(perfil.fecha_nacimiento), [perfil.fecha_nacimiento]);

  const updPerfil = (k, v) => {
    dirtyRef.current = true;
    setSaveError("");
    setPerfil((p) => ({ ...p, [k]: v }));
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
    setPerfil((p) => ({
      ...p,
      nombre: joinFullName(nextParts.nombres, nextParts.apellidos),
      apellidos: (nextParts.apellidos || "").trim() || null,
    }));
  };
  const updAnam = (k, v) => {
    dirtyRef.current = true;
    setSaveError("");
    setAnamnesis((p) => ({ ...p, [k]: v }));
  };

  // Scroll arriba al cambiar de paso
  useEffect(() => {
    if (typeof window !== "undefined") {
      const scrollParent = document.querySelector(".overflow-y-auto");
      if (scrollParent) {
        scrollParent.scrollTo({ top: 0, behavior: "instant" });
      }
      window.scrollTo(0, 0);
    }
  }, [step]);

  // ── Opción: Solicitar al paciente previo a la cita ──
  const handleSolicitarPaciente = async () => {
    setSaving(true);
    try {
      const next = {
        ...record,
        solicitud_activa: "historia_inicial",
        solicitud_fecha: new Date().toISOString(),
      };
      const saved = await saveClinicalRecord(clienteId, next);
      setRecord(saved);

      // Notificación al paciente si tiene cuenta activa
      if (cliente.auth_id) {
        await dbPost("notificaciones", {
          profile_id: cliente.auth_id,
          titulo: "Completa tu expediente inicial",
          mensaje: "Tu especialista te ha solicitado llenar tus antecedentes y hábitos antes de tu cita.",
          tipo: "alerta",
          link_url: "perfil",
          entidad_id: cliente.id
        }).catch(() => {});
      }

      setStep("solicitud_enviada");
    } catch (e) {
      if (setMsg) setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {e.message}</div>);
    } finally {
      setSaving(false);
    }
  };

  // ── Opción: Terminar más tarde (guarda borrador) ──
  const handleTerminarMasTarde = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const baseRecord = remoteLoadedRef.current
        ? record
        : await fetchClinicalRecord(clienteId, { fresh: true }).catch(() => record);

      // 1. Guardar cambios en el perfil si cambiaron
      const clientPatch = {};
      if (perfil.nombre && perfil.nombre !== cliente.nombre) clientPatch.nombre = perfil.nombre;
      if (perfil.telefono !== cliente.telefono) clientPatch.telefono = perfil.telefono;
      if (perfil.fecha_nacimiento !== cliente.fecha_nacimiento) clientPatch.fecha_nacimiento = perfil.fecha_nacimiento || null;
      if (perfil.sexo) clientPatch.genero = perfil.sexo;
      const targetObj = perfil.objetivo || anamnesis.objetivo_principal || "";
      if (targetObj && targetObj !== cliente.objetivo) clientPatch.objetivo = targetObj;
      if (Object.keys(clientPatch).length > 0) {
        await dbPatch(`clientes?id=eq.${clienteId}`, clientPatch).catch(() => {});
        if (cliente.email) {
          await syncPersonalData(cliente.email, {
            nombre: clientPatch.nombre,
            telefono: clientPatch.telefono,
            fecha_nacimiento: clientPatch.fecha_nacimiento,
            genero: clientPatch.genero,
          }).catch(() => {});
        }
      }

      // 2. Guardar borrador en el expediente
      const next = {
        ...baseRecord,
        draft_step: step,
        draft_anamnesis: anamnesis,
        anamnesis: {
          ...baseRecord.anamnesis,
          ...anamnesis,
          updated_at: new Date().toISOString(),
        }
      };
      const savedDraft = await saveClinicalRecord(clienteId, next, { throwOnDbError: true });
      dirtyRef.current = false;
      setRecord(savedDraft);

      if (setMsg) {
        setMsg(
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-green-500" /> Borrador guardado. Podrás continuar cuando desees.
          </div>
        );
      }
      onBackToList();
    } catch (e) {
      const msg = e?.message || "No se pudo guardar el borrador en la nube.";
      setSaveError(msg);
      if (setMsg) setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {msg}</div>);
    } finally {
      setSaving(false);
    }
  };

  // ── Opción: Finalizar cuestionario ──
  const handleFinalizar = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const baseRecord = remoteLoadedRef.current
        ? record
        : await fetchClinicalRecord(clienteId, { fresh: true }).catch(() => record);
      const targetObj = perfil.objetivo || anamnesis.objetivo_principal || cliente.objetivo || null;
      // 1. Guardar cambios en el perfil del cliente en base de datos
      const clientPatch = {
        nombre: perfil.nombre || cliente.nombre,
        telefono: perfil.telefono || null,
        fecha_nacimiento: perfil.fecha_nacimiento || null,
        genero: perfil.sexo || "Masculino",
        objetivo: targetObj,
      };
      if (perfil.foto_url) clientPatch.foto_url = perfil.foto_url;
      await dbPatch(`clientes?id=eq.${clienteId}`, clientPatch).catch(() => {});
      if (cliente.email) {
        await syncPersonalData(cliente.email, {
          nombre: clientPatch.nombre,
          telefono: clientPatch.telefono,
          fecha_nacimiento: clientPatch.fecha_nacimiento,
          genero: clientPatch.genero,
          foto_url: clientPatch.foto_url,
        }).catch(() => {});
      }

      // 2. Extraer síntesis analítica inmediata (< 1ms) y encolar auditoría con IA
      const highlights = extractClinicalHighlights(anamnesis, { ...cliente, ...clientPatch });
      const initialAiSynopsis = {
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
        pending_ai: true, // Indica a ClinicalAiSummaryCard que audite con IA en segundo plano
        generado_en: new Date().toISOString(),
        highlights,
      };

      const finalAnamnesis = {
        ...anamnesis,
        fecha_nacimiento: perfil.fecha_nacimiento || null,
        sexo: perfil.sexo,
        telefono: perfil.telefono,
        objetivo_principal: targetObj,
        updated_at: new Date().toISOString(),
        completado_por: isPatientMode ? "paciente" : isMiPlan ? "propio" : "nutriologo",
        resumen_ia: initialAiSynopsis,
      };

      const next = {
        ...baseRecord,
        draft_step: null,
        draft_anamnesis: null,
        anamnesis_completada: true,
        solicitud_activa: null,
        anamnesis: finalAnamnesis,
      };

      const saved = await saveClinicalRecord(clienteId, next, { throwOnDbError: true });
      dirtyRef.current = false;
      setRecord(saved);

      // Proceso secundario en segundo plano: generar resúmenes exclusivos de Dieta y Rutina al finalizar el expediente
      try {
        const ms = dbPeek(`metricas_progreso?cliente_id=eq.${clienteId}&order=fecha.desc`);
        const latestMetrica = Array.isArray(ms) && ms.length > 0 ? enrichMetrica(ms[0]) : null;
        const mergedCliente = { ...cliente, ...clientPatch };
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
          isMiPlan,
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

      // Si fue completado por el paciente, notificar al nutriólogo
      if (isPatientMode && cliente.nutriologo_id) {
        await dbPost("notificaciones", {
          profile_id: cliente.nutriologo_id,
          titulo: "Expediente completado",
          mensaje: `${perfil.nombre || cliente.nombre} ha completado su expediente clínico y hábitos. Ya puedes programar su plan.`,
          tipo: "alerta",
          link_url: "programar",
          entidad_id: cliente.id
        }).catch(() => {});
      }

      if (isPatientMode) {
        setStep("patient_success");
      } else {
        if (setMsg) {
          setMsg(
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-green-500" /> {isMiPlan ? "Expediente personal guardado" : "Expediente inicial completado"}
            </div>
          );
        }
        onFinished(saved, clientPatch);
      }
    } catch (e) {
      const msg = e?.message || "No se pudo guardar el expediente en la nube. Intenta nuevamente.";
      setSaveError(msg);
      if (setMsg) setMsg(<div className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-red-500" /> {msg}</div>);
    } finally {
      setSaving(false);
    }
  };

  // URL y mensaje para WhatsApp
  const primerNombre = (perfil.nombre || cliente?.nombre || "campeón").trim().split(" ")[0];
  const appOrigin = typeof window !== "undefined" ? window.location.origin : "https://flux-sport.com";
  const waInvitationMsg = `¡Hola ${primerNombre}! 👋 Te saluda tu especialista de FLUX. Te comparto el acceso a la app para que por favor completes tu expediente clínico y hábitos antes de nuestra consulta: ${appOrigin} ¡Nos vemos pronto!`;
  const waReminderMsg = `¡Hola ${primerNombre}! 👋 Te recuerdo llenar tu cuestionario inicial en FLUX antes de nuestra cita para tener preparado tu plan personalizado: ${appOrigin} 💪`;
  const cleanPhone = sanitizeWhatsAppPhone(perfil.telefono || cliente?.telefono);
  const waInvitationUrl = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waInvitationMsg)}` : null;
  const waReminderUrl = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waReminderMsg)}` : null;

  // ══════════════════════════════════════════════════════════════
  // VISTA 0: PANTALLA DE DECISIÓN INICIAL (SOLO NUTRIÓLOGO)
  // ══════════════════════════════════════════════════════════════
  if (step === 0) {
    return (
      <div className="max-w-2xl mx-auto w-full min-h-full flex-1 flex flex-col bg-white md:bg-transparent py-0 md:py-12 px-0 md:px-4 animate-in fade-in duration-200">
        <div className="bg-white rounded-none md:rounded-3xl border-0 md:border md:border-[#E2E8F0] shadow-none md:shadow-sm overflow-hidden p-4 pb-28 sm:p-6 md:p-10 flex-1 flex flex-col justify-between">
          <div className="flex items-center gap-3 mb-4">
            <button
              type="button"
              onClick={onBackToList}
              className="p-2 -ml-2 rounded-xl text-[#6B7A8D] hover:text-[#0B1929] hover:bg-gray-100 transition-colors"
              title="Volver a la lista de pacientes"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-xs font-bold text-[var(--brand-primary)]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Paciente Nuevo</span>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-[#0B1929] tracking-tight mb-2">
            Expediente Inicial de {cliente.nombre}
          </h2>
          <p className="text-sm text-[#6B7A8D] mb-8 leading-relaxed">
            Antes de diseñar su primer plan, definamos su historial médico, estilo de vida y hábitos alimentarios. ¿Cómo prefieres recopilar esta información?
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
            {/* Opción 1: Llenar en consulta */}
            <button
              type="button"
              onClick={() => setStep(1)}
              className="group text-left p-6 rounded-2xl border-2 border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:bg-blue-50/30 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] group-hover:bg-[var(--brand-primary)] group-hover:text-white transition-all flex items-center justify-center mb-4">
                  <ClipboardList className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#0B1929] group-hover:text-[var(--brand-primary)] transition-colors mb-1.5">
                  Llenar en consulta ahora
                </h3>
                <p className="text-xs text-[#6B7A8D] leading-relaxed">
                  Completa los datos de identificación y antecedentes médicos y clínicos. Podrás guardar borrador en cualquier momento.
                </p>
              </div>
              <div className="mt-6 flex items-center gap-1.5 text-xs font-bold text-[var(--brand-primary)]">
                <span>Comenzar cuestionario</span>
                <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </button>

            {/* Opción 2: Solicitar al paciente */}
            <button
              type="button"
              onClick={handleSolicitarPaciente}
              disabled={saving}
              className="group text-left p-6 rounded-2xl border-2 border-[#E2E8F0] hover:border-emerald-500 hover:bg-emerald-50/30 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-all flex items-center justify-center mb-4">
                  <Send className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#0B1929] group-hover:text-emerald-700 transition-colors mb-1.5">
                  Solicitar previo a cita
                </h3>
                <p className="text-xs text-[#6B7A8D] leading-relaxed">
                  Envía el cuestionario a la app de {cliente.nombre}. Te notificaremos en cuanto lo haya completado para programar.
                </p>
              </div>
              <div className="mt-6 flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                <span>{saving ? "Enviando..." : "Enviar a su app"}</span>
                <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </button>
          </div>

          <div className="pt-4 border-t border-[#F0F4FA] flex justify-between items-center text-xs text-[#6B7A8D]">
            <span className="flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>Ningún campo es obligatorio salvo su email. Podrás editarlo en cualquier momento.</span>
            </span>
            <button
              type="button"
              onClick={onBackToList}
              className="font-bold text-[#6B7A8D] hover:text-[#0B1929] transition-colors"
            >
              Cancelar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════
  // VISTA SUCCESS: SOLICITUD ENVIADA (FEEDBACK CON BOTÓN WHATSAPP)
  // ══════════════════════════════════════════════════════════════
  if (step === "solicitud_enviada") {
    return (
      <div className="max-w-2xl mx-auto w-full min-h-full flex-1 flex flex-col bg-white md:bg-transparent py-0 md:py-12 px-0 md:px-4 animate-in fade-in duration-200">
        <div className="bg-white rounded-none md:rounded-3xl border-0 md:border md:border-[#E2E8F0] shadow-none md:shadow-sm p-4 pb-28 sm:p-6 md:p-10 text-center flex-1 flex flex-col justify-center">
          <div className="w-16 h-16 rounded-3xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-4 border border-emerald-200 shadow-2xs">
            <Send className="w-8 h-8" />
          </div>

          <h2 className="text-2xl font-bold text-[#0B1929] tracking-tight mb-2">
            ¡Cuestionario solicitado a {cliente.nombre}!
          </h2>
          <p className="text-sm text-[#6B7A8D] max-w-md mx-auto mb-6 leading-relaxed">
            Se ha activado la solicitud en su aplicación FLUX. El paciente podrá responder sus datos personales y antecedentes médicos y clínicos desde su dispositivo.
          </p>

          {/* Tarjeta de invitación WhatsApp */}
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-5 mb-6 text-left">
            <div className="flex items-center gap-2 mb-2 text-xs font-bold text-[#0B1929]">
              <MessageCircle className="w-4 h-4 text-[#25D366]" />
              <span>Recordatorio por WhatsApp (Recomendado)</span>
            </div>
            <p className="text-xs text-[#6B7A8D] mb-3">
              Envíale un mensaje a <strong>{cliente.nombre}</strong> con el enlace a su app para que lo conteste antes de la consulta:
            </p>
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 text-xs text-[#4A5568] italic mb-3">
              "{waInvitationMsg}"
            </div>
            {waInvitationUrl ? (
              <a
                href={waInvitationUrl}
                target="_blank"
                rel="noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#20bd5a] text-white py-2.5 px-4 rounded-xl text-xs font-bold transition-colors shadow-sm"
              >
                <MessageCircle className="w-4 h-4 fill-white" />
                <span>Enviar invitación por WhatsApp</span>
              </a>
            ) : (
              <div className="text-xs text-amber-700 font-medium bg-amber-50 p-2.5 rounded-xl border border-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Este paciente no tiene número de teléfono registrado. Puedes agregarlo editando su perfil en Clientes.</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onBackToList}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#0B1929] text-white text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity shadow-sm"
            >
              Listo, volver a Pacientes
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════
  // VISTA PENDING: SOLICITADO AL PACIENTE (ESTADO DE ESPERA)
  // ══════════════════════════════════════════════════════════════
  if (step === "pending_patient") {
    return (
      <div className="max-w-2xl mx-auto w-full min-h-full flex-1 flex flex-col bg-white md:bg-transparent py-0 md:py-12 px-0 md:px-4 animate-in fade-in duration-200">
        <div className="bg-white rounded-none md:rounded-3xl border-0 md:border md:border-[#E2E8F0] shadow-none md:shadow-sm p-4 pb-28 sm:p-6 md:p-10 text-center flex-1 flex flex-col justify-center">
          <div className="w-16 h-16 rounded-3xl bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-4 border border-amber-200 shadow-2xs">
            <Clock className="w-8 h-8" />
          </div>

          <h2 className="text-2xl font-bold text-[#0B1929] tracking-tight mb-2">
            Esperando respuesta del paciente
          </h2>
          <p className="text-sm text-[#6B7A8D] max-w-md mx-auto mb-6 leading-relaxed">
            Se ha solicitado el expediente inicial a <strong>{cliente.nombre}</strong>
            {record?.solicitud_fecha && ` el ${fmtFechaHora(record.solicitud_fecha)}`}. En cuanto termine de responderlo en su aplicación, recibirás una notificación y podrás programar su plan de inmediato.
          </p>

          {/* Recordatorio WhatsApp si tiene teléfono */}
          {waReminderUrl && (
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4 mb-6 text-left">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0B1929] flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                    ¿Aún no lo ha contestado?
                  </p>
                  <p className="text-[11px] text-[#6B7A8D] truncate">
                    Reenvíale un recordatorio directo a su WhatsApp con el enlace.
                  </p>
                </div>
                <a
                  href={waReminderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs shrink-0 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 fill-white" />
                  <span>Recordar</span>
                </a>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={onBackToList}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm font-bold text-[#6B7A8D] hover:bg-gray-50 transition-colors"
            >
              Volver a Clientes
            </button>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-sm font-bold hover:opacity-90 transition-opacity shadow-sm flex items-center justify-center gap-2"
            >
              <ClipboardList className="w-4 h-4" />
              <span>Llenar yo mismo en consulta</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════
  // VISTA SUCCESS PACIENTE: ENVIADO A SU ESPECIALISTA
  // ══════════════════════════════════════════════════════════════
  if (step === "patient_success") {
    return (
      <div className="max-w-2xl mx-auto w-full min-h-full flex-1 flex flex-col bg-white md:bg-transparent py-4 md:py-12 px-0 md:px-4 animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-white rounded-none md:rounded-3xl border-0 md:border md:border-[#E2E8F0] shadow-none md:shadow-sm p-6 pb-28 md:p-12 text-center flex-1 flex flex-col justify-center">
          <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-5 border border-emerald-200 shadow-2xs">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <h2 className="text-2xl font-bold text-[#0B1929] mb-2" style={{ fontFamily: "DM Sans" }}>
            ¡Expediente enviado a tu especialista!
          </h2>
          <p className="text-sm text-[#6B7A8D] max-w-md mx-auto mb-8 leading-relaxed">
            Muchas gracias, <strong>{perfil.nombre || cliente.nombre}</strong>. Tu información clínica, hábitos y preferencias se han guardado con éxito. Tu especialista revisará tus respuestas para diseñar tu plan personalizado.
          </p>
          <button
            type="button"
            onClick={() => {
              if (onFinished) onFinished(record, perfil);
              else if (onBackToList) onBackToList();
            }}
            className="w-full sm:w-auto px-8 py-3 rounded-xl bg-[var(--brand-primary)] text-white text-sm font-bold hover:opacity-90 transition-opacity shadow-sm"
          >
            Continuar a mi aplicación
          </button>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════
  // FORMULARIO DE 2 PÁGINAS (HISTORIAL CLÍNICO Y ANTECEDENTES)
  // ══════════════════════════════════════════════════════════════
  const progressPct = step === 1 ? 50 : 100;

  return (
    <div className="max-w-3xl mx-auto w-full flex flex-col bg-white md:bg-transparent py-0 md:py-10 px-0 md:px-4 gap-0 md:gap-6 animate-in fade-in duration-200">
      
      {/* ── Top Bar con Barra de Progreso ── */}
      <div className="bg-white rounded-none md:rounded-2xl border-b md:border border-[#E2E8F0] px-4 py-2.5 sm:p-5 shadow-none md:shadow-2xs">
        <div className="flex items-center justify-between gap-3 mb-1">
          <span className="text-xs font-semibold text-[var(--brand-primary)] bg-blue-50 px-2.5 py-0.5 rounded-lg">
            Paso {step} de 2
          </span>

          {/* Botón: Terminar más tarde */}
          <button
            type="button"
            onClick={handleTerminarMasTarde}
            disabled={saving}
            className="text-xs font-bold text-[#6B7A8D] hover:text-[#0B1929] hover:bg-gray-100 py-1 px-2.5 rounded-xl transition-colors shrink-0 flex items-center gap-1.5"
            title="Guarda el borrador exacto y continúa después"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Guardar borrador</span>
          </button>
        </div>

        <h2 className="text-sm sm:text-base font-bold text-[#0B1929] mb-2 sm:mb-3">
          {step === 1 && (isPersonal ? "Tus Datos y Contacto" : "Ficha de Identificación del Paciente")}
          {step === 2 && (isPersonal ? "Tu Historial Clínico y Salud" : "Antecedentes Médicos y Clínicos")}
        </h2>

        {/* Barra de progreso visual */}
        <div className="w-full bg-[#F0F4FA] h-1.5 sm:h-2 rounded-full overflow-hidden">
          <div
            className="bg-[var(--brand-primary)] h-full rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Indicadores de pasos */}
        <div className="flex justify-between text-[11px] font-semibold text-[#6B7A8D] mt-1.5 sm:mt-2">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`hover:text-[#0B1929] transition-colors ${step === 1 ? "text-[var(--brand-primary)] font-bold" : ""}`}
          >
            1. {isPersonal ? "Datos Personales" : "Ficha de Identificación"}
          </button>
          <button
            type="button"
            onClick={() => setStep(2)}
            className={`hover:text-[#0B1929] transition-colors ${step === 2 ? "text-[var(--brand-primary)] font-bold" : ""}`}
          >
            2. {isPersonal ? "Historial Clínico" : "Antecedentes Médicos"}
          </button>
        </div>
      </div>

      {/* ── Contenido de la Página Actual ── */}
      <div className="bg-white rounded-none md:rounded-3xl border-b-0 md:border border-[#E2E8F0] px-4 py-3 sm:p-6 md:p-8 shadow-none md:shadow-sm flex flex-col">
        
        {/* ═══════════════════════════════════════════════════════
            PÁGINA 1: FICHA DE IDENTIFICACIÓN Y DATOS PERSONALES
        ═══════════════════════════════════════════════════════ */}
        {step === 1 && (
          <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-150">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#0B1929] mb-0.5 sm:mb-1 flex items-center gap-2">
                <User className="w-4 h-4 text-[var(--brand-primary)]" />
                {isPersonal ? "Tus Datos de Contacto y Personales" : "Ficha de Identificación del Paciente"}
              </h3>
              <p className="text-[11px] sm:text-xs text-[#6B7A8D]">
                {isPersonal
                  ? "Información básica y biológica que servirá de base permanente para tu seguimiento."
                  : "Información demográfica, de contacto y perfil biológico del paciente."}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Nombre(s)
                </label>
                <input
                  type="text"
                  value={nameParts.nombres}
                  onChange={(e) => handleNamePartChange("nombres", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder="Ej. Juan"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Apellido(s)
                </label>
                <input
                  type="text"
                  value={nameParts.apellidos}
                  onChange={(e) => handleNamePartChange("apellidos", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder="Ej. Pérez"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={perfil.email}
                    disabled
                    className="w-full pl-10 pr-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-gray-100/70 text-sm font-semibold text-[#6B7A8D] cursor-not-allowed select-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Teléfono / WhatsApp
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={perfil.telefono}
                    onChange={(e) => updPerfil("telefono", e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                    placeholder="Ej. 55 1234 5678"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  Género biológico
                </label>
                <CustomSelect
                  value={perfil.sexo}
                  onChange={(val) => updPerfil("sexo", val)}
                  placeholder="Selecciona..."
                  options={GENERO_OPTIONS}
                />
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-[#0B1929]">
                    Fecha de nacimiento
                  </label>
                  {edadCalc !== null && (
                    <span className="text-xs font-extrabold text-[var(--brand-primary)] bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full">
                      {edadCalc} años calculados
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="date"
                    value={perfil.fecha_nacimiento || ""}
                    onChange={(e) => updPerfil("fecha_nacimiento", e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm font-semibold text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════
            PÁGINA 2: ANTECEDENTES CLÍNICOS, PATOLÓGICOS Y MÉDICOS
        ═══════════════════════════════════════════════════════ */}
        {step === 2 && (
          <div className="space-y-3.5 sm:space-y-6 animate-in fade-in duration-150">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#0B1929] mb-0.5 sm:mb-1 flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-red-500" />
                {isPersonal ? "Tu Historial Médico y de Salud" : "Antecedentes Médicos y Clínicos"}
              </h3>
              <p className="text-[11px] sm:text-xs text-[#6B7A8D]">
                {isPatientMode
                  ? "Esta información le permite a tu especialista cuidar tu salud y adaptar tus requerimientos permanentemente."
                  : isMiPlan
                  ? "Esta información sirve de base permanente para cuidar tu salud y adaptar tus requerimientos permanentemente."
                  : "Condiciones de salud que guían la seguridad clínica en todos sus ciclos."}
              </p>
            </div>

            <div className="space-y-3 sm:space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Padeces alguna enfermedad, condición o diagnóstico médico?" : "Patologías o diagnósticos médicos"}
                </label>
                <textarea
                  rows={2}
                  value={anamnesis.patologias || ""}
                  onChange={(e) => updAnam("patologias", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Hipotiroidismo, resistencia a la insulina, hipertensión, ninguna..." : "Ej. Resistencia a la insulina, hipotiroidismo, hipertensión..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "Antecedentes familiares de salud (Padres o abuelos con diabetes, hipertensión, etc.)" : "Antecedentes heredo-familiares"}
                </label>
                <textarea
                  rows={2}
                  value={anamnesis.antecedentes_heredofamiliares || ""}
                  onChange={(e) => updAnam("antecedentes_heredofamiliares", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder="Ej. Diabetes tipo 2 (padre), hipertensión (madre), cardiopatías..."
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Tomas algún medicamento recetado o suplemento actualmente?" : "Medicación actual y/o suplementos prescritos"}
                </label>
                <textarea
                  rows={2}
                  value={anamnesis.medicacion_suplementos || ""}
                  onChange={(e) => updAnam("medicacion_suplementos", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Levotiroxina 50mcg, Creatina monohidrato, ninguno..." : "Ej. Metformina 850mg, Levotiroxina 50mcg, Creatina monohidrato..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Presentas alguna condición hormonal o particularidad en tu ciclo menstrual? (Si aplica)" : "Salud hormonal y ciclo menstrual (si aplica)"}
                </label>
                <input
                  type="text"
                  value={anamnesis.salud_hormonal_ciclo || ""}
                  onChange={(e) => updAnam("salud_hormonal_ciclo", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Ciclo regular de 28-30 días, anticonceptivos hormonales, SOP, menopausia, no aplica..." : "Ej. Ciclo regular de 28-30 días, SOP, uso de anticonceptivos hormonales, menopausia..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Has realizado planes de alimentación o dietas previas? ¿Cómo ha sido tu historial de peso?" : "Historial de peso y dietas previas"}
                </label>
                <input
                  type="text"
                  value={anamnesis.historial_dietas_peso || ""}
                  onChange={(e) => updAnam("historial_dietas_peso", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. He seguido dietas bajas en carbohidratos con efecto rebote, peso habitual adulto 75-80 kg..." : "Ej. Ha seguido dietas keto o hipocalóricas con rebote, peso habitual adulto 75-80 kg..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Presentas trastornos del sueño, insomnio frecuente o trabajas en turnos nocturnos?" : "Trastornos del sueño o turnos laborales"}
                </label>
                <input
                  type="text"
                  value={anamnesis.calidad_sueno || ""}
                  onChange={(e) => updAnam("calidad_sueno", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Ninguno, insomnio crónico, apnea del sueño, turnos nocturnos rotativos..." : "Ej. Sin trastornos, apnea del sueño, insomnio crónico, turnos nocturnos rotativos..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Tienes alguna alergia o intolerancia a alimentos?" : "Alergias o intolerancias alimentarias crónicas"}
                </label>
                <textarea
                  rows={2}
                  value={anamnesis.alergias_intolerancias || ""}
                  onChange={(e) => updAnam("alergias_intolerancias", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Intolerante a la lactosa, alergia a mariscos, frutos secos, ninguna..." : "Ej. Lactosa, mariscos, frutos secos, gluten..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Sueles presentar molestias digestivas crónicas?" : "Síntomas gastrointestinales crónicos"}
                </label>
                <textarea
                  rows={2}
                  value={anamnesis.sintomas_gi || ""}
                  onChange={(e) => updAnam("sintomas_gi", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Reflujo nocturno, distensión vespertina, estreñimiento frecuente..." : "Ej. Reflujo nocturno, distensión vespertina, estreñimiento..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Has tenido cirugías previas o tienes alguna lesión física crónica?" : "Cirugías previas o lesiones físicas crónicas"}
                </label>
                <input
                  type="text"
                  value={anamnesis.cirugias_lesiones || ""}
                  onChange={(e) => updAnam("cirugias_lesiones", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Operación de menisco en rodilla derecha, molestia en hombro, ninguna..." : "Ej. Hernia discal L4-L5, operación de menisco rodilla derecha..."}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿A qué te dedicas y cómo es tu actividad laboral habitual?" : "Ocupación y nivel de actividad laboral"}
                </label>
                <input
                  type="text"
                  value={anamnesis.ocupacion_actividad || ""}
                  onChange={(e) => updAnam("ocupacion_actividad", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Ej. Oficina sentado 8h / Trabajo activo de pie / Estudiante..." : "Ej. Ingeniero de software (sedentario 8h) / Trabajo activo"}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Consumes alcohol o tabaco en ocasiones? (Opcional)" : "Consumo habitual de alcohol / tabaco"}
                </label>
                <input
                  type="text"
                  value={anamnesis.consumo_alcohol_tabaco || ""}
                  onChange={(e) => updAnam("consumo_alcohol_tabaco", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder="Ej. Social fines de semana (cerveza) / No fuma"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0B1929] mb-1">
                  {isPersonal ? "¿Algún antecedente o comentario adicional importante para tu expediente?" : "Notas y acuerdos clínicos permanentes"}
                </label>
                <textarea
                  rows={2}
                  value={anamnesis.notas_consulta || ""}
                  onChange={(e) => updAnam("notas_consulta", e.target.value)}
                  className="w-full px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-sm text-[#0B1929] focus:outline-none focus:border-[var(--brand-primary)]"
                  placeholder={isPersonal ? "Pautas personales a considerar en tus planes y entrenamientos..." : "Pautas permanentes a considerar a lo largo de toda su historia clínica..."}
                />
              </div>
            </div>
          </div>
        )}

      </div>

      {/* ── Footer de Navegación ── */}
      {saveError && (
        <div className="mx-4 md:mx-0 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs text-rose-700 font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span className="flex-1">{saveError}</span>
        </div>
      )}
      <div className="mt-4 sm:mt-6 flex items-center gap-3 px-4 pb-28 sm:pb-6 md:px-0 md:py-0 md:pt-4 bg-white md:bg-transparent">
        <div className="w-2/5 sm:w-auto">
          {step === 2 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="w-full sm:w-auto h-11 sm:h-12 px-4 rounded-xl sm:rounded-2xl bg-[#F0F4FA] hover:bg-[#E2E8F0] active:scale-[0.98] text-[#0B1929] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 border border-[#E2E8F0] shadow-2xs cursor-pointer"
              title="Regresar a datos personales"
            >
              <ArrowLeft className="w-4 h-4 shrink-0 text-[#0B1929]" />
              <span className="hidden sm:inline">Anterior: Datos Personales</span>
              <span className="sm:hidden">Anterior</span>
            </button>
          ) : isPersonal ? (
            <button
              type="button"
              onClick={onBackToList}
              className="w-full sm:w-auto h-11 sm:h-12 px-4 rounded-xl sm:rounded-2xl bg-[#F0F4FA] hover:bg-[#E2E8F0] active:scale-[0.98] text-[#0B1929] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 border border-[#E2E8F0] shadow-2xs cursor-pointer"
              title={isMiPlan ? "Continuar a Mi Plan y llenar después" : "Cerrar cuestionario"}
            >
              <X className="w-4 h-4 shrink-0 text-[#0B1929]" />
              <span>{isMiPlan ? "Llenar después" : "Cerrar"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStep(0)}
              className="w-full sm:w-auto h-11 sm:h-12 px-4 rounded-xl sm:rounded-2xl bg-[#F0F4FA] hover:bg-[#E2E8F0] active:scale-[0.98] text-[#0B1929] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 border border-[#E2E8F0] shadow-2xs cursor-pointer"
              title="Volver a Opciones"
            >
              <ArrowLeft className="w-4 h-4 shrink-0 text-[#0B1929]" />
              <span className="hidden sm:inline">Volver a Opciones</span>
              <span className="sm:hidden">Volver</span>
            </button>
          )}
        </div>

        <div className="flex-1 sm:flex-initial">
          {/* Siguiente o Finalizar */}
          {step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="w-full sm:w-auto sm:min-w-[180px] h-11 sm:h-12 px-6 rounded-xl sm:rounded-2xl bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-500/15 cursor-pointer whitespace-nowrap"
            >
              <span>Siguiente</span>
              <span className="hidden sm:inline">: Antecedentes Clínicos</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinalizar}
              disabled={saving}
              className="w-full sm:w-auto sm:min-w-[180px] h-11 sm:h-12 px-6 rounded-xl sm:rounded-2xl bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-500/15 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isPatientMode ? <Send className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>
                {saving
                  ? "Guardando..."
                  : isPatientMode
                  ? "Enviar"
                  : isMiPlan
                  ? "Guardar y Continuar"
                  : "Finalizar"}
              </span>
              <span className="hidden sm:inline">
                {!saving && (isPatientMode ? " a mi Especialista" : isMiPlan ? " a Mi Plan" : " Expediente")}
              </span>
            </button>
          )}
        </div>
      </div>

    </div>
  );
}

export default NuevoExpedienteForms;

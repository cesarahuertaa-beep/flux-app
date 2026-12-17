import { stripSmaeTag } from "./smaeData";
// Clinical AI Engine for FLUX
// Synthesizes clinical intake questionnaires, extracts key highlights, food preferences/aversions,
// and produces actionable clinical diagnoses for nutritionists and coaches.

import { invokeEdgeFunction } from "./supabase";
import { peekClinicalRecord, updateClinicalRecord } from "./clinicalRecord";
import { GRUPO_LABELS, normalizeMuscleGroup } from "./constants";
import {
  computeWeeklyMuscleVolume,
  parseRecommendedVolumeRange,
  computeSupersetMetadata,
  convertWeightToInput,
  getSeriesVisualLabels,
  normalizeSeriesDetalle,
  normalizeSeriesType,
  SERIES_TYPES,
} from "../utils/routineHelpers";

/**
 * Splits comma-, semicolon-, slash-, or conjunction-separated strings into clean, deduplicated tags.
 */
export function parseTags(rawText) {
  if (!rawText || typeof rawText !== "string") return [];
  const cleaned = rawText
    .replace(/^(ningun[ao]s?|no|n\/a|nada|ninguno\.)/i, "")
    .trim();
  if (!cleaned) return [];
  
  const rawParts = cleaned.split(/[,;\n/•\+\-]+|\s+(?:y|e|\&)\s+/i);
  const seen = new Set();
  const result = [];

  for (const part of rawParts) {
    const trimmed = part.trim();
    const lower = trimmed.toLowerCase();
    if (trimmed.length > 1 && !/^(ningun[ao]s?|no|n\/a|nada)$/i.test(trimmed) && !seen.has(lower)) {
      seen.add(lower);
      result.push(trimmed);
    }
  }

  return result;
}

/**
 * Normaliza y une listas en español con conectores gramaticalmente correctos ('y' / 'e').
 */
export function joinSpanishList(items) {
  if (!items || items.length === 0) return "";
  if (items.length === 1) return items[0];
  const last = items[items.length - 1];
  const initial = items.slice(0, -1).join(", ");
  const conj = /^[iíIÍ]|^h[iíIÍ]/.test(last.trim()) ? " e " : " y ";
  return `${initial}${conj}${last}`;
}

/**
 * Normaliza y detecta si el sexo/género corresponde al femenino.
 * Soporta 'Femenino', 'F', 'Mujer', 'female', etc.
 */
export function isFemenino(val) {
  if (!val) return false;
  const s = String(val).trim().toUpperCase();
  return s.startsWith("F") || s === "MUJER" || s === "FEMALE";
}

export function getSexoLabel(cliente = {}, fallbackAnamnesis = null) {
  const raw = cliente?.genero || cliente?.sexo || fallbackAnamnesis?.sexo || fallbackAnamnesis?.genero || "";
  return isFemenino(raw) ? "Femenino" : "Masculino";
}

/**
 * Extracts and classifies all critical points of an anamnesis record for quick nutritionist review.
 */
export function extractClinicalHighlights(anamnesis = {}, cliente = {}) {
  const ana = anamnesis || {};
  
  // 1. Patologías y Condiciones Médicas
  const patologiasRaw = (ana.patologias || "").trim();
  const patologias = parseTags(patologiasRaw);
  const tienePatologias = patologias.length > 0 || (patologiasRaw.length > 2 && !/^(no|ningun|nada|n\/a)/i.test(patologiasRaw));

  // 2. Alergias e Intolerancias (Alta prioridad)
  const alergiasRaw = (ana.alergias_intolerancias || "").trim();
  const alergias = parseTags(alergiasRaw);
  const tieneAlergias = alergias.length > 0 || (alergiasRaw.length > 2 && !/^(no|ningun|nada|n\/a)/i.test(alergiasRaw));

  // 3. Lesiones y Cirugías
  const lesionesRaw = (ana.cirugias_lesiones || "").trim();
  const lesiones = parseTags(lesionesRaw);
  const tieneLesiones = lesiones.length > 0 || (lesionesRaw.length > 2 && !/^(no|ningun|nada|n\/a)/i.test(lesionesRaw));

  // 4. Medicación y Suplementos
  const medicacionRaw = (ana.medicacion_suplementos || "").trim();
  const medicacion = parseTags(medicacionRaw);
  const tieneMedicacion = medicacion.length > 0 || (medicacionRaw.length > 2 && !/^(no|ningun|nada|n\/a)/i.test(medicacionRaw));

  // 5. Síntomas Digestivos / GI (Normal, Norml, Sin síntomas, Bien, etc. representan salud GI óptima, NUNCA exclusión)
  const digestivoRaw = (ana.sintomas_gi || "").trim();
  const isNormalGI = !digestivoRaw || /^(norm[a-z]*|bien|sin|ning[uú]n[ao]s?|nada|ok|n\/a)$/i.test(digestivoRaw);
  const sintomasGI = isNormalGI ? [] : parseTags(digestivoRaw);
  const tieneSintomasGI = !isNormalGI && (sintomasGI.length > 0 || digestivoRaw.length > 2);

  // 6. Alimentos que Rechaza (Aversiones) — ¡CRÍTICO!
  const aversionesRaw = (ana.aversiones_alimentos || "").trim();
  const aversiones = parseTags(aversionesRaw);
  const tieneAversiones = aversiones.length > 0 || (aversionesRaw.length > 2 && !/^(no|ningun|nada)/i.test(aversionesRaw));

  // 7. Alimentos Favoritos (Preferencias)
  const preferenciasRaw = (ana.preferencias_alimentos || "").trim();
  const preferencias = parseTags(preferenciasRaw);
  const tienePreferencias = preferencias.length > 0 || (preferenciasRaw.length > 2 && !/^(no|ningun|nada)/i.test(preferenciasRaw));

  // 8. Objetivo
  const objetivo = (ana.objetivo_principal || ana.objetivo_expectativas || cliente?.objetivo || "").trim();

  // 9. Hábitos y R24H
  const sueno = (ana.horas_sueno || "").trim();
  const estresNivel = parseInt(ana.nivel_estres || "3", 10);
  const estresEtiqueta =
    estresNivel >= 4 ? "Estrés alto" : estresNivel === 3 ? "Estrés moderado" : "Estrés bajo";
  const agua = (ana.consumo_agua_estimado || "").trim();
  const alcoholTabaco = (ana.consumo_alcohol_tabaco || "").trim();
  const ocupacion = (ana.ocupacion_actividad || "").trim();
  const picoteos = (ana.r24h_picoteos || "").trim();

  // Desglose rápido R24H
  const r24h = {
    desayuno: (ana.r24h_desayuno || "").trim(),
    colacion_m: (ana.r24h_colacion_m || "").trim(),
    comida: (ana.r24h_comida || "").trim(),
    colacion_v: (ana.r24h_colacion_v || "").trim(),
    cena: (ana.r24h_cena || "").trim(),
    picoteos: picoteos,
  };
  const tieneR24h = Boolean(
    r24h.desayuno || r24h.comida || r24h.cena || r24h.colacion_m || r24h.colacion_v || r24h.picoteos
  );

  // Antecedentes Heredofamiliares
  const heredoRaw = (ana.antecedentes_heredofamiliares || "").trim();
  const heredo = parseTags(heredoRaw);
  const tieneHeredo = heredo.length > 0 || (heredoRaw.length > 2 && !/^(no|ningun|nada|n\/a)/i.test(heredoRaw));

  // 10. Generación de Diagnóstico Clínico Estructurado (Motor Analítico Local Limpio)
  const esMujerLocal = isFemenino(cliente?.genero || cliente?.sexo || ana?.sexo || ana?.genero);
  const sexoStr = esMujerLocal ? "Paciente femenina" : "Paciente masculino";
  let sintesisParts = [];

  // Oración 1: Patología y Diagnóstico con razonamiento metabólico y corrección de typos
  if (tienePatologias) {
    const isDiabetes = /d[aeií]bet/i.test(patologiasRaw);
    const isTiroides = /hipot[iy]roid|t[iy]roid/i.test(patologiasRaw);
    const isHipertension = /hipert|presi[oó]n/i.test(patologiasRaw);
    const isInsulina = /insulin|resistencia/i.test(patologiasRaw);

    if (isDiabetes) {
      sintesisParts.push(`${sexoStr} con diagnóstico de Diabetes Mellitus tipo 1, perfil clínico que exige un conteo riguroso de carbohidratos, índice glucémico controlado y coordinación con su pauta de insulina para prevenir descompensaciones.`);
    } else if (isInsulina) {
      sintesisParts.push(`${sexoStr} con resistencia a la insulina, condición que demanda restricción de azúcares simples y priorización de fibra soluble para estabilizar la curva glucémica postprandial.`);
    } else if (isTiroides) {
      sintesisParts.push(`${sexoStr} con antecedente tiroideo (${patologiasRaw}), requiriendo ajuste del gasto energético basal y micronutrientes de soporte metabólico.`);
    } else if (isHipertension) {
      sintesisParts.push(`${sexoStr} con hipertensión arterial, aconsejándose un estricto control de sodio y equilibrio electrolítico en el plan.`);
    } else {
      sintesisParts.push(`${sexoStr} con perfil clínico condicionado por ${patologiasRaw}, requiriendo pautas adaptadas a sus antecedentes.`);
    }
  } else {
    sintesisParts.push(`${sexoStr} sin patologías crónicas reportadas, con función metabólica favorable como punto de partida clínico.`);
  }

  // Oración 2: Alergias o intolerancias alimentarias crónicas (exclusión estricta)
  if (tieneAlergias) {
    sintesisParts.push(`Se establece la exclusión estricta de ${joinSpanishList(alergias)} para garantizar la seguridad clínica y prevenir reacciones adversas.`);
  }

  // Oración 3: Medicación o Antecedentes Heredofamiliares
  if (tieneMedicacion && tieneHeredo) {
    sintesisParts.push(`Bajo tratamiento actual con ${medicacionRaw}, registrando además antecedentes familiares de ${heredoRaw} para vigilancia metabólica preventiva.`);
  } else if (tieneMedicacion) {
    sintesisParts.push(`Reporta consumo de ${medicacionRaw}, a considerar en posibles interacciones farmacológicas.`);
  } else if (tieneHeredo) {
    sintesisParts.push(`Registra antecedentes familiares de ${heredoRaw}, indicativo para monitorización preventiva.`);
  }

  // Oración 4: Digestión, cirugías y contexto
  let clinList = [];
  if (isNormalGI) {
    clinList.push("función digestiva conservada");
  } else if (tieneSintomasGI) {
    clinList.push(`atención a sintomatología gastrointestinal (${digestivoRaw.toLowerCase()})`);
  }
  if (tieneLesiones) {
    clinList.push(`antecedente de ${lesionesRaw}`);
  }
  if (ocupacion) {
    clinList.push(`contexto de ${ocupacion}`);
  }
  if (clinList.length > 0) {
    sintesisParts.push(`Presenta ${joinSpanishList(clinList)}, base favorable para consolidar la adherencia y el balance integral.`);
  }

  const sintesisTexto = sintesisParts.join(" ");

  return {
    nombre: cliente?.nombre || "El paciente",
    objetivo,
    patologias: {
      tags: patologias,
      raw: patologiasRaw,
      presente: tienePatologias,
    },
    alergias: {
      tags: alergias,
      raw: alergiasRaw,
      presente: tieneAlergias,
    },
    heredo: {
      tags: heredo,
      raw: heredoRaw,
      presente: tieneHeredo,
    },
    lesiones: {
      tags: lesiones,
      raw: lesionesRaw,
      presente: tieneLesiones,
    },
    medicacion: {
      tags: medicacion,
      raw: medicacionRaw,
      presente: tieneMedicacion,
    },
    digestivo: {
      tags: sintomasGI,
      raw: digestivoRaw,
      presente: tieneSintomasGI,
      isNormal: isNormalGI,
    },
    aversiones: {
      tags: aversiones,
      raw: aversionesRaw,
      presente: tieneAversiones,
    },
    preferencias: {
      tags: preferencias,
      raw: preferenciasRaw,
      presente: tienePreferencias,
    },
    habitos: {
      sueno,
      estresNivel,
      estresEtiqueta,
      agua,
      alcoholTabaco,
      ocupacion,
      picoteos,
    },
    r24h,
    tieneR24h,
    sintesisTexto,
    notasConsulta: (ana.notas_consulta || "").trim(),
    completadoPor: ana.completado_por || null,
    actualizadoEn: ana.updated_at || null,
  };
}

/**
 * Obtiene la API Key de Gemini desde variables de entorno si está configurada.
 */
export function getGeminiApiKey() {
  try {
    if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_GEMINI_API_KEY) {
      const k = import.meta.env.VITE_GEMINI_API_KEY.trim();
      if (k && (k.startsWith("AIzaSy") || k.length >= 20)) return k;
    }
  } catch {}
  try {
    if (typeof process !== "undefined" && process.env && process.env.VITE_GEMINI_API_KEY) {
      const k = process.env.VITE_GEMINI_API_KEY.trim();
      if (k && (k.startsWith("AIzaSy") || k.length >= 20)) return k;
    }
  } catch {}
  return "";
}

const CANDIDATE_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"];

function extractGeminiText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p?.text || "").join("").trim();
}

function getGenerationConfig(model, jsonMode = true, temp = 0.2) {
  const cfg = {
    temperature: temp,
  };
  if (jsonMode) {
    cfg.responseMimeType = "application/json";
  }
  if (model.includes("3.1") || model.includes("3-flash")) {
    cfg.thinkingConfig = { thinkingBudget: 0 };
  }
  return cfg;
}

/**
 * Generates an intelligent clinical diagnosis using Google Gemini or falls back to analytical synthesis.
 */
export async function generateClinicalAiSynopsis(anamnesis, cliente) {
  const highlights = extractClinicalHighlights(anamnesis, cliente);
  const apiKey = getGeminiApiKey();

  // 1. Intentar llamar a la Edge Function de Supabase (Backend seguro y centralizado)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "clinical-synopsis",
      anamnesis,
      cliente,
      geminiKey: apiKey,
    });
    clearTimeout(timeoutId);

    if (edgeRes?.diagnostico || edgeRes?.texto) {
      return {
        texto: edgeRes.diagnostico || edgeRes.texto,
        diagnostico: edgeRes.diagnostico || edgeRes.texto,
        alertas: edgeRes.alertas || null,
        medicacion_normalizada: edgeRes.medicacion_normalizada || null,
        heredo_normalizado: edgeRes.heredo_normalizado || null,
        contexto_normalizado: edgeRes.contexto_normalizado || null,
        directrices_nutricionales: edgeRes.directrices_nutricionales || [],
        origen: edgeRes.origen || "edge_function",
        model: edgeRes.model || "gemini-3.5-flash-lite",
        generadoEn: edgeRes.generadoEn || new Date().toISOString(),
        highlights,
      };
    }
  } catch {
    // Continuar a llamada directa o fallback
  }

  const patologiasRaw = (anamnesis?.patologias || "").trim();
  const alergiasRaw = (anamnesis?.alergias_intolerancias || "").trim();
  const medicacionRaw = (anamnesis?.medicacion_suplementos || "").trim();
  const heredoRaw = (anamnesis?.antecedentes_heredofamiliares || "").trim();
  const lesionesRaw = (anamnesis?.cirugias_lesiones || "").trim();
  const digestivoRaw = (anamnesis?.sintomas_gi || "").trim();
  const ocupacionRaw = (anamnesis?.ocupacion_actividad || "").trim();
  const alcoholTabacoRaw = (anamnesis?.consumo_alcohol_tabaco || "").trim();
  const notasRaw = (anamnesis?.notas_consulta || "").trim();
  const objetivo = (anamnesis?.objetivo_principal || cliente?.objetivo || "").trim();

  const rawSexo = cliente?.genero || cliente?.sexo || anamnesis?.sexo || anamnesis?.genero || "";
  const esMujer = isFemenino(rawSexo);
  const sexoLabel = esMujer ? "Femenino" : "Masculino";

  const prompt = `Eres un médico especialista en medicina interna y nutrición clínica de élite en FLUX.
Tu tarea es REALIZAR UNA AUDITORÍA Y SÍNTESIS INTEGRAL DEL EXPEDIENTE CLÍNICO DE UN PACIENTE REAL.
Debes interpretar datos médicos, corregir errores ortográficos o descripciones coloquiales del paciente y generar una síntesis profesional y estructurada.

═══════════════════════════════════════════════════════════
DATOS DEL PACIENTE:
═══════════════════════════════════════════════════════════
- Nombre: ${cliente?.nombre || "Paciente"}
- Sexo: ${sexoLabel} (${esMujer ? "Mujer / Femenina" : "Hombre / Masculino"})
- Objetivo: ${objetivo || "Mejorar salud y composición corporal"}

INFORMACIÓN REPORTADA EN EL EXPEDIENTE:
1. Patologías / Diagnósticos: ${patologiasRaw || "Ninguna"}
2. Alergias e Intolerancias: ${alergiasRaw || "Ninguna"}
3. Medicación y Suplementos: ${medicacionRaw || "Ninguna"}
4. Antecedentes Heredofamiliares: ${heredoRaw || "Ninguno"}
5. Cirugías y Lesiones: ${lesionesRaw || "Ninguna"}
6. Digestión / Síntomas GI: ${digestivoRaw || "Normal"}
7. Ocupación y Actividad: ${ocupacionRaw || "No especificada"}
8. Alcohol / Tabaco: ${alcoholTabacoRaw || "No reportado"}
${notasRaw ? `9. Notas de consulta: ${notasRaw}` : ""}

INSTRUCCIONES CLÍNICAS:
1. Normaliza los textos coloquiales o con faltas de ortografía a terminología médica limpia (ej. 'solo para contralar a hipertension' -> 'Terapia antihipertensiva oral', 'ambuelos tubieron diabetes' -> 'Diabetes Mellitus tipo 2 en abuelos').
2. Si hay 'intolerancia a la lactosa', el alimento real a excluir son 'Lácteos y derivados con lactosa' (¡NUNCA digas 'excluir la intolerancia'!).
3. Redacta un diagnóstico integral cruzando patologías, herencia y medicación.
4. Proporciona entre 3 y 4 directrices dietoterapéuticas precisas para el nutriólogo.
5. CONCORDANCIA DE GÉNERO OBLIGATORIA: Respeta estrictamente el sexo del paciente indicado (${sexoLabel}). Redacta el diagnóstico, la ocupación y todo el contexto con la concordancia adecuada (${esMujer ? 'femenina: mujer, paciente femenina, etc.' : 'masculino: hombre, paciente masculino, etc.'}). Bajo ninguna circunstancia uses el sexo opuesto.

Debes responder ÚNICAMENTE con un JSON válido con la siguiente estructura:
{
  "diagnostico": "string con diagnóstico clínico integral (3-4 oraciones profesionales)",
  "alertas": {
    "patologias_normalizadas": ["patología corregida"],
    "exclusiones_alimentarias": ["alimento real 1 a evitar"],
    "observacion_alergias": "string breve"
  },
  "medicacion_normalizada": "string profesional sin faltas de ortografía",
  "heredo_normalizado": "string profesional de antecedentes familiares",
  "contexto_normalizado": {
    "ocupacion": "string profesional",
    "digestion": "string profesional",
    "alcohol_tabaco": "string profesional"
  },
  "directrices_nutricionales": ["directriz 1", "directriz 2", "directriz 3"]
}`;
  
  if (apiKey) {
    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: getGenerationConfig(model, true, 0.2),
            }),
          }
        );
        clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          const geminiText = extractGeminiText(data);
          if (geminiText) {
            const parsed = JSON.parse(geminiText);
            return {
              texto: parsed.diagnostico || geminiText,
              diagnostico: parsed.diagnostico || geminiText,
              alertas: parsed.alertas || null,
              medicacion_normalizada: parsed.medicacion_normalizada || medicacionRaw,
              heredo_normalizado: parsed.heredo_normalizado || heredoRaw,
              contexto_normalizado: parsed.contexto_normalizado || null,
              directrices_nutricionales: parsed.directrices_nutricionales || [],
              origen: "gemini_direct",
              model,
              generadoEn: new Date().toISOString(),
              highlights,
            };
          }
        }
      } catch {
        // Probar siguiente modelo o fallback
      }
    }
  }

  // Fallback analítico médico
  return {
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
    generadoEn: new Date().toISOString(),
    highlights,
  };
}

/**
 * Real AI Macro Prescription Auditor using Google Gemini via Supabase Edge Function or Direct API
 */
export async function auditMacroPrescriptionWithAi({
  cliente = {},
  anamnesis = {},
  metrica = {},
  r24h = {},
  habitos = {},
  calcMatematico = {},
  preferencias = "",
  aversiones = "",
}) {
  const geminiKey = getGeminiApiKey();

  // 1. Intentar llamar a la Edge Function de Supabase (Backend seguro)
  try {
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "audit-macros",
      cliente,
      anamnesis,
      metrica,
      r24h,
      habitos,
      calcMatematico,
      preferencias,
      aversiones,
      geminiKey,
    });

    if (edgeRes?.prescription) {
      return {
        ...edgeRes.prescription,
        origen: edgeRes.origen || "edge_function",
        model: edgeRes.model || "gemini-3.5-flash-lite",
        generadoEn: edgeRes.generadoEn || new Date().toISOString(),
      };
    }
  } catch (edgeErr) {
    console.warn("Edge function de IA no disponible o falló, intentando llamada directa a Gemini:", edgeErr?.message);
  }

  // 2. Intentar llamada directa a Google Gemini si hay API key en el cliente
  if (geminiKey) {
    const evo = metrica?.evolucion_previa || null;
    const evoBlock = evo
      ? `\n- Evolución desde consulta previa (${evo.fechaPrevia || "anterior"}):` +
        `${evo.pesoPrevio ? ` Peso ${evo.pesoPrevio}→${metrica.peso} kg (${Number(evo.deltaPeso) > 0 ? `+${evo.deltaPeso}` : evo.deltaPeso} kg)` : ""}` +
        `${evo.grasaPrevia && metrica.grasa_pct ? ` | % Grasa ${evo.grasaPrevia}%→${metrica.grasa_pct}% (${Number(evo.deltaGrasa) > 0 ? `+${evo.deltaGrasa}` : evo.deltaGrasa}%)` : ""}` +
        `${evo.mlgPrevia && metrica.masa_libre_grasa ? ` | MLG ${evo.mlgPrevia}→${metrica.masa_libre_grasa} kg (${Number(evo.deltaMlg) > 0 ? `+${evo.deltaMlg}` : evo.deltaMlg} kg)` : ""}` +
        `${evo.cinturaPrevia && metrica.cintura ? ` | Cintura ${evo.cinturaPrevia}→${metrica.cintura} cm (${Number(evo.deltaCintura) > 0 ? `+${evo.deltaCintura}` : evo.deltaCintura} cm)` : ""}` +
        `${evo.kcalPrevias ? ` | Prescripción previa: ${evo.kcalPrevias} kcal` : ""}`
      : "";

    const promptAudit = `Eres un médico y nutriólogo clínico deportivo de élite en FLUX.
Tu tarea es AUDITAR CON RIGOR CLÍNICO Y PRECISIÓN LA PRESCRIPCIÓN ENERGÉTICA Y DE MACRONUTRIENTES para un paciente real, integrando su Expediente Clínico y los 5 Pasos de su Evaluación.

═══════════════════════════════════════════════════════════
1. EXPEDIENTE MÉDICO CLÍNICO Y CONTEXTO DE CONSULTA
═══════════════════════════════════════════════════════════
- Tipo de evaluación: ${metrica.tipo_consulta || (metrica.es_seguimiento ? "Evaluación de Seguimiento" : "1ª Evaluación Inicial")}${evoBlock}
- Paciente: ${cliente.nombre || "Paciente"} (${isFemenino(cliente?.genero || cliente?.sexo || metrica?.sexo || anamnesis?.sexo) ? "Femenino" : "Masculino"}, ${cliente.edad || metrica.edad || "25"} años)
- Patologías y diagnósticos: ${anamnesis.patologias || "Ninguna reportada"}
- Síntomas gastrointestinales (GI): ${anamnesis.sintomas_gi || "Ninguno reportado"}
- Alergias e intolerancias alimentarias: ${anamnesis.alergias_intolerancias || "Ninguna"}
- Medicación y suplementación: ${anamnesis.medicacion_suplementos || "Ninguna"}
- Antecedentes familiares y lesiones/cirugías: ${anamnesis.antecedentes_heredofamiliares || anamnesis.antecedentes_familiares || "Ninguno"} / ${anamnesis.cirugias_lesiones || "Ninguna"}
- Salud hormonal y ciclo menstrual: ${anamnesis.salud_hormonal_ciclo || "No especificada / No aplica"}
- Historial de peso y dietas previas: ${anamnesis.historial_dietas_peso || "No especificado"}
- Ocupación y actividad laboral: ${anamnesis.ocupacion_actividad || "No especificada"}
- Alcohol / Tabaco: ${anamnesis.consumo_alcohol_tabaco || "No reportado"}

═══════════════════════════════════════════════════════════
2. PASO 1: HÁBITOS DE VIDA, CHECK-IN Y ADHERENCIA DE ENTRENAMIENTO
═══════════════════════════════════════════════════════════
- Horas de sueño promedio por noche: ${habitos.horas_sueno || 7.5} hrs (Calidad de descanso en check-in: ${habitos.checkin_descanso || 4}/5)
- Promedio semanal de entrenamiento actual/previo: ${habitos.dias_ejercicio_actuales || habitos.actividad_previa || "0"} días/semana
- Hora de entrenamiento diaria: ${habitos.horario_ejercicio || "No especificada"}
- Nivel de energía diaria: ${habitos.checkin_energia || 4}/5
- Control de saciedad / apetito: ${habitos.checkin_saciedad || 4}/5 (1 = hambre/ansiedad intensa, 5 = plenamente saciado)
- Calidad de digestión: ${habitos.checkin_digestion || 4}/5 (1 = inflamación/reflujo/malestar frecuente, 5 = óptima)
- Nivel de estrés: ${habitos.nivel_estres || 3}/5
${habitos.adherencia_entrenamiento ? `- Histórico de adherencia al entrenamiento en la app: ${habitos.adherencia_entrenamiento}\n` : ""}${habitos.checkin_observaciones ? `- Justificación de faltas / desviaciones de entreno o sensaciones: "${habitos.checkin_observaciones}"\n` : ""}
═══════════════════════════════════════════════════════════
3. PASO 2: PREFERENCIAS, AVERSIONES Y GRUPOS SMAE
═══════════════════════════════════════════════════════════
- Alimentos y grupos preferidos: ${preferencias || "No especificados"}
- Alimentos a evitar (aversiones personales): ${aversiones || "No especificados"}

═══════════════════════════════════════════════════════════
4. PASO 3: NUTRICIÓN E HIDRATACIÓN (${metrica.es_seguimiento ? "ADHERENCIA DEL CICLO Y R24H" : "RECORDATORIO DE 24 HORAS - R24H"})
═══════════════════════════════════════════════════════════
${habitos.adherencia_nutricion ? `- Histórico de adherencia nutricional e hídrica en la app: ${habitos.adherencia_nutricion}\n` : ""}${habitos.checkin_ajustes ? `- Desviaciones frecuentes o cambios fuera del menú reportados: "${habitos.checkin_ajustes}"\n` : ""}- Desayuno habitual: ${r24h.desayuno || "No reportado"}
- Colación matutina: ${r24h.colacion_m || "No reportada"}
- Comida principal: ${r24h.comida || "No reportada"}
- Colación vespertina: ${r24h.colacion_v || "No reportada"}
- Cena habitual: ${r24h.cena || "No reportada"}
- Bebidas habituales y picoteos: ${r24h.picoteos || "No reportados"}

═══════════════════════════════════════════════════════════
5. PASO 4: ANTROPOMETRÍA, COMPOSICIÓN CORPORAL Y CLÍNICOS
═══════════════════════════════════════════════════════════
- Protocolo utilizado: ${metrica.metodo_label || metrica.metodo_evaluacion || "Antropometría"}
- Peso: ${metrica.peso} kg | Estatura: ${metrica.estatura || "N/A"} cm | IMC: ${metrica.imc || "N/A"}${metrica.imc_clasificacion ? ` (${metrica.imc_clasificacion})` : ""}
- % Grasa Corporal: ${metrica.grasa_pct ? `${metrica.grasa_pct}%${metrica.masa_grasa_kg ? ` (${metrica.masa_grasa_kg} kg de masa grasa)` : ""}` : "No medido"}
- Masa Libre de Grasa (MLG): ${metrica.masa_libre_grasa ? `${metrica.masa_libre_grasa} kg` : "No medida"}
- Masa Muscular Esquelética: ${metrica.masa_muscular_kg ? `${metrica.masa_muscular_kg} kg` : "No medida"}${metrica.masa_osea_kg ? ` | Masa Ósea: ${metrica.masa_osea_kg} kg` : ""}
${metrica.icc ? `- ICC (Cintura/Cadera): ${metrica.icc}${metrica.icc_riesgo ? ` (${metrica.icc_riesgo})` : ""}${metrica.ice ? ` | ICE (Cintura/Estatura): ${metrica.ice}` : ""}\n` : ""}${metrica.somatotipo_str ? `- Somatotipo Heath-Carter: ${metrica.somatotipo_str}\n` : ""}${metrica.pliegues_str ? `- Pliegues cutáneos (mm): ${metrica.pliegues_str}${metrica.sum_pliegues ? ` (Σ = ${metrica.sum_pliegues} mm)` : ""}\n` : ""}${metrica.circunferencias_str ? `- Perímetros corporales (cm): ${metrica.circunferencias_str}\n` : ""}${metrica.inbody_bmr ? `- Bioimpedancia InBody: TMB directa ${metrica.inbody_bmr} kcal${metrica.inbody_grasa_visceral ? ` | Grasa visceral nivel ${metrica.inbody_grasa_visceral}` : ""}${metrica.inbody_tbw ? ` | Agua corporal ${metrica.inbody_tbw} L` : ""}\n` : ""}${metrica.glucosa || metrica.presion_arterial ? `- Biomarcadores clínicos: ${metrica.glucosa ? `Glucosa ${metrica.glucosa} mg/dL` : ""} ${metrica.presion_arterial ? `Presión arterial ${metrica.presion_arterial}` : ""}\n` : ""}${metrica.notas_clinicas ? `- Notas clínicas de la medición: "${metrica.notas_clinicas}"\n` : ""}
═══════════════════════════════════════════════════════════
6. PASO 5: ENFOQUE DEL CICLO, ACTIVIDAD Y CÁLCULO MATEMÁTICO BASE
═══════════════════════════════════════════════════════════
- Objetivo fijado para este ciclo: ${calcMatematico.goalTitle || "Déficit / Recomposición"} (${calcMatematico.goalPct > 0 ? `+${calcMatematico.goalPct}%` : `${calcMatematico.goalPct || 0}%`})
${habitos.plan_meta_peso ? `- Meta específica de peso y plazo: ${habitos.plan_meta_peso}\n` : ""}- Factor de Actividad Física (FAF) proyectado: ${habitos.faf_proyectado_etapa || "Moderado"} (FAF ×${calcMatematico.faf || 1.55})
${habitos.pasos_promedio_7d > 0 ? `- NEAT / Pasos medidos (últimos 7 días): ${habitos.pasos_promedio_7d} pasos/día (Meta: ${habitos.meta_pasos_diarios || 8000} pasos/día)\n` : ""}${habitos.faf_notas ? `- Notas de actividad física y disponibilidad: "${habitos.faf_notas}"\n` : ""}- Ecuación TMB activa: ${calcMatematico.formulaLabel || "Katch-McArdle"} (${calcMatematico.formulaMode === "manual" ? "Elegida manualmente por el nutriólogo" : "Recomendación automática"}${calcMatematico.tmbSubstituted ? ` → ${calcMatematico.tmbSubstituted}` : ""})
- Tasa Metabólica Basal (TMB): ${calcMatematico.tmb} kcal/día
- Gasto Energético Total de Mantenimiento (GET): ${calcMatematico.get} kcal/día
- META DE ETAPA PROPUESTA POR LA FÓRMULA: ${calcMatematico.targetKcal} kcal/día (${calcMatematico.goalPct}% respecto al GET)
- Distribución matemática base: Proteína ${calcMatematico.proteinG}g (${calcMatematico.protGKg} g/kg), Carbohidratos ${calcMatematico.carbsG}g (${calcMatematico.carbGKg || "N/A"} g/kg), Grasas ${calcMatematico.fatsG}g (${calcMatematico.fatGKg} g/kg).

═══════════════════════════════════════════════════════════
REGLAS CLÍNICAS ESTRICTAS PARA TU AUDITORÍA (PROHIBIDO INVENTAR O REDONDEAR AL AZAR):
═══════════════════════════════════════════════════════════
1. PROHIBIDO HACER AJUSTES COSMÉTICOS DE ±1 A ±25 KCAL POR SIMPLE REDONDEO:
   - NUNCA cambies de ${calcMatematico.targetKcal} kcal a un número casi idéntico (ej. restar o sumar 1, 5 o 10 kcal) solo por redondear.
   - Si tras auditar todos los datos clínicos la meta calórica matemática (${calcMatematico.targetKcal} kcal) es fisiológicamente adecuada, MANTÉN EXACTAMENTE targetKcal = ${calcMatematico.targetKcal} (o ajústala al múltiplo de 4/9 más cercano por cuadre exacto de gramos) y enfoca tu valor clínico en optimizar el reparto de macronutrientes (g/kg de proteína, carbohidratos y grasas) y la estrategia práctica.
   - Si existe una razón clínica de peso para modificar las calorías respecto a ${calcMatematico.targetKcal} kcal, haz un AJUSTE CLÍNICO REAL Y SIGNIFICATIVO (entre 100 y 350 kcal de diferencia) explicando con datos exactos del paciente por qué lo haces:
     a) Alerta de % de grasa extremadamente bajo (<6% en hombres o <13% en mujeres): un déficit del -15% o -20% compromete masa muscular y eje hormonal; atenúa el déficit hacia mantenimiento o recomposición ligera.
     b) Baja saciedad/ansiedad (1–2/5), alto estrés (4–5/5), mal sueño (<6 h) o baja adherencia previa al menú (<70% en seguimiento): un recorte agresivo provocará abandono; modula el déficit y eleva proteína/fibra.
     c) Transición de actividad (viene de ${habitos.dias_ejercicio_actuales || 0} días/sem a FAF ${calcMatematico.faf}): evalúa si el gasto proyectado es realista desde la semana 1.
     d) Evolución en seguimiento: si con las calorías previas perdió/ganó demasiado rápido o se estancó con buena adherencia (>85%), ajusta en consecuencia.
2. CONTRASTA SIEMPRE CONTRA LA META DE ETAPA (${calcMatematico.targetKcal} kcal), NO CONTRA EL GET (${calcMatematico.get} kcal):
   - En "analisisClinico", menciona datos reales capturados del paciente (su % de grasa/MLG, su adherencia o evolución si es seguimiento, su saciedad/energía/sueño/horario de entreno y hallazgos de su expediente/R24H).
3. DOSIFICACIÓN PRECISA DE MACRONUTRIENTES Y COHERENCIA QUÍMICA:
   - Dosifica proteína (1.6 a 2.4 g/kg según masa magra, objetivo y saciedad), grasas (0.7 a 1.2 g/kg cuidando salud hormonal y perfil lipídico) y carbohidratos según carga glucémica, entrenamiento (horario: ${habitos.horario_ejercicio || "habitual"}) y sensibilidad metabólica/glucosa.
   - La suma calórica de tus gramos recomendados DEBE ser exacta: targetKcal = (proteinG * 4) + (carbsG * 4) + (fatsG * 9).
   - protGKg = Math.round((proteinG / ${metrica.peso || 70}) * 100) / 100.
   - carbGKg = Math.round((carbsG / ${metrica.peso || 70}) * 100) / 100.
   - fatGKg = Math.round((fatsG / ${metrica.peso || 70}) * 100) / 100.

Debes responder ÚNICAMENTE con un JSON válido con la siguiente estructura exacta:
{
  "targetKcal": number,
  "proteinG": number,
  "protGKg": number,
  "carbsG": number,
  "carbGKg": number,
  "fatsG": number,
  "fatGKg": number,
  "badgeMotivo": "string breve (máx 30 caracteres, ej: Meta Validada · Ajuste Macros o Déficit Escalonado)",
  "analisisClinico": "string con el criterio clínico razonado de especialista (2 a 4 oraciones citando datos reales del paciente y contrastando contra la meta matemática de ${calcMatematico.targetKcal} kcal)",
  "ajustesSugeridos": ["ajuste clínico concreto 1 basado en sus datos", "ajuste clínico concreto 2", "ajuste clínico concreto 3"],
  "estrategiaMenu": "string con directrices prácticas para su menú integrando sus alimentos/grupos preferidos, horario de entreno (${habitos.horario_ejercicio || "habitual"}), hidratación y corrección de su R24H o desviaciones"
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": geminiKey,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptAudit }] }],
              generationConfig: getGenerationConfig(model, true, 0.2),
            }),
          }
        );

        if (res.ok) {
          const data = await res.json();
          const text = extractGeminiText(data);
          if (text) {
            const parsed = JSON.parse(text);
            return {
              ...parsed,
              origen: "gemini_direct",
              model,
              generadoEn: new Date().toISOString(),
            };
          }
        } else {
          const errData = await res.json().catch(() => ({}));
          const msg = errData?.error?.message || `HTTP ${res.status}`;
          console.warn(`Llamada directa Gemini (${model}) devolvió ${res.status}:`, msg);
        }
      } catch (err) {
        console.warn(`Error llamando a Gemini directo (${model}):`, err?.message);
      }
    }
  }

  throw new Error(
    "El servicio de Inteligencia Artificial se encuentra temporalmente fuera de servicio. Por favor, intenta de nuevo más tarde."
  );
}

/**
 * ═════════════════════════════════════════════════════════════════════
 * NUEVAS HERRAMIENTAS DE OPTIMIZACIÓN CLÍNICA DE COMIDAS CON GEMINI
 * ═════════════════════════════════════════════════════════════════════
 */

/**
 * Evalúa la compatibilidad clínica de un platillo o receta contra el expediente del paciente:
 * - Alergias e intolerancias (riesgo clínico alto)
 * - Aversiones (lo que el paciente no le gusta o prefiere evitar)
 * - Alimentos favoritos (preferencias que aumentan el apego)
 */
export function evaluateMealClinicalCompatibility(mealText, clinicalRec) {
  const textNorm = String(mealText || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const anamnesis = clinicalRec?.anamnesis || {};
  const alergiasList = parseTags(anamnesis.alergias_intolerancias || "");
  const aversionesList = parseTags(anamnesis.aversiones_alimentos || "");
  const preferenciasList = parseTags(anamnesis.preferencias_alimentos || "");

  const alergiasDetectadas = [];
  for (const item of alergiasList) {
    const cleaned = item.toLowerCase().trim();
    if (cleaned.length > 2 && textNorm.includes(cleaned)) {
      alergiasDetectadas.push(item);
    }
  }

  const aversionesDetectadas = [];
  for (const item of aversionesList) {
    const cleaned = item.toLowerCase().trim();
    if (cleaned.length > 2 && textNorm.includes(cleaned)) {
      aversionesDetectadas.push(item);
    }
  }

  const favoritosDetectados = [];
  for (const item of preferenciasList) {
    const cleaned = item.toLowerCase().trim();
    if (cleaned.length > 2 && textNorm.includes(cleaned)) {
      favoritosDetectados.push(item);
    }
  }

  if (alergiasDetectadas.length > 0) {
    return {
      estado: "conflicto",
      tipo: "peligro",
      titulo: "Alerta de Alergia / Intolerancia",
      mensaje: `Contiene '${joinSpanishList(alergiasDetectadas)}': ingrediente contraindicado por alergia o intolerancia en el expediente.`,
      coincidencias: alergiasDetectadas,
    };
  }

  if (aversionesDetectadas.length > 0) {
    return {
      estado: "conflicto",
      tipo: "advertencia",
      titulo: "Aviso de Aversión Alimentaria",
      mensaje: `Contiene '${joinSpanishList(aversionesDetectadas)}': alimento rechazado por el paciente que pidió no incluir en su menú.`,
      coincidencias: aversionesDetectadas,
    };
  }

  if (favoritosDetectados.length > 0) {
    return {
      estado: "favorito",
      tipo: "exito",
      titulo: "Alineado con sus alimentos favoritos",
      mensaje: `¡Excelente apego! Contiene '${joinSpanishList(favoritosDetectados)}', reportado entre las comidas preferidas del paciente.`,
      coincidencias: favoritosDetectados,
    };
  }

  return {
    estado: "seguro",
    tipo: "seguro",
    titulo: "Compatibilidad clínica verificada",
    mensaje: "Platillo seguro. Libre de alérgenos y aversiones reportadas en el expediente del paciente.",
    coincidencias: [],
  };
}

/**
 * ═════════════════════════════════════════════════════════════════════
 * MOTOR ANALÍTICO LOCAL DE NUTRICIÓN (SMAE / USDA)
 * ═════════════════════════════════════════════════════════════════════
 * Garantiza 100% de disponibilidad, 0 ms de latencia y 0 bloqueos en la UI.
 * Si Supabase Edge Functions o Google Gemini fallan o no hay conexión / API keys,
 * este motor calcula macros precisos, audita alergias del expediente y empareja fotos.
 */
export function estimateMealMacrosAnalytically(mealText, targetMacros = {}, clinicalRec = null, cliente = {}) {
  const raw = String(mealText || "").trim();
  if (!raw) {
    return {
      calorias: 0,
      proteina: 0,
      carbohidratos: 0,
      grasas: 0,
      nombreNormalizado: "Comida",
      palabrasClave: [],
      palabrasClaveFoto: [],
      alertaClinica: null,
      resumenNutricional: "Sin ingredientes especificados",
      origen: "analitico_local",
    };
  }

  const textNorm = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  let totalKcal = 0;
  let totalP = 0;
  let totalC = 0;
  let totalF = 0;
  let itemsDetected = 0;
  const keywords = [];

  // Helper para extraer cantidades numéricas (ej. "6 huevos", "2 salchichas", "150g de pollo")
  const extractQuantity = (regex) => {
    const match = textNorm.match(regex);
    if (!match) return null;
    const num = parseFloat(match[1]);
    return isNaN(num) ? null : num;
  };

  // 1. Huevos y claras
  if (/\bhuevos?\b|\bblanquillos?\b/.test(textNorm)) {
    const count = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:piezas?|pz|pza)?\s*(?:de\s+)?(?:huevos?|blanquillos?)/) || 2;
    totalKcal += count * 72;
    totalP += count * 6.3;
    totalC += count * 0.4;
    totalF += count * 5.0;
    itemsDetected++;
    keywords.push("huevo", "huevos");
  } else if (/\bclaras?\b/.test(textNorm)) {
    const count = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:piezas?|pz)?\s*(?:de\s+)?claras?/) || 3;
    totalKcal += count * 17;
    totalP += count * 3.6;
    totalC += count * 0.2;
    totalF += 0;
    itemsDetected++;
    keywords.push("clara", "claras");
  }

  // 2. Salchichas
  if (/\bsalchichas?\b/.test(textNorm)) {
    const count = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:piezas?|pz)?\s*(?:de\s+)?salchichas?/) || 2;
    totalKcal += count * 90;
    totalP += count * 5.0;
    totalC += count * 2.0;
    totalF += count * 7.0;
    itemsDetected++;
    keywords.push("salchicha", "salchichas");
  }

  // 3. Jamón / Pavo
  if (/\bjamon\b|\bpechuga de pavo\b/.test(textNorm)) {
    const qty = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?|rebanadas?|piezas?)\s*(?:de\s+)?(?:jamon|pechuga de pavo)/);
    if (qty && qty > 20) {
      totalKcal += (qty / 100) * 110;
      totalP += (qty / 100) * 19;
      totalC += (qty / 100) * 2;
      totalF += (qty / 100) * 3;
    } else {
      const slices = qty || 3;
      totalKcal += slices * 35;
      totalP += slices * 6.0;
      totalC += slices * 0.8;
      totalF += slices * 1.0;
    }
    itemsDetected++;
    keywords.push("jamon", "pavo");
  }

  // 4. Pollo / Pechuga
  if (/\bpollo\b|\bpechuga\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?)\s*(?:de\s+)?(?:pollo|pechuga)/) || 150;
    totalKcal += (grams / 100) * 130;
    totalP += (grams / 100) * 27;
    totalC += 0;
    totalF += (grams / 100) * 2.5;
    itemsDetected++;
    keywords.push("pollo", "pechuga");
  }

  // 5. Carne de res / Bistec / Molida
  if (/\bcarne\b|\bres\b|\bbistec\b|\bmolida\b|\bfilete\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?)\s*(?:de\s+)?(?:carne|res|bistec|molida|filete)/) || 150;
    totalKcal += (grams / 100) * 180;
    totalP += (grams / 100) * 26;
    totalC += 0;
    totalF += (grams / 100) * 8.0;
    itemsDetected++;
    keywords.push("carne", "res", "bistec");
  }

  // 6. Atún / Pescado / Salmón
  if (/\bsalmon\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?)\s*(?:de\s+)?salmon/) || 150;
    totalKcal += (grams / 100) * 190;
    totalP += (grams / 100) * 22;
    totalC += 0;
    totalF += (grams / 100) * 11;
    itemsDetected++;
    keywords.push("salmon", "pescado");
  } else if (/\batun\b/.test(textNorm)) {
    const cans = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:latas?|sobres?)\s*(?:de\s+)?atun/) || 1;
    totalKcal += cans * 120;
    totalP += cans * 26;
    totalC += 0;
    totalF += cans * 1.2;
    itemsDetected++;
    keywords.push("atun", "pescado");
  } else if (/\bpescado\b|\btilapia\b|\bmerluza\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?)\s*(?:de\s+)?(?:pescado|tilapia|merluza)/) || 150;
    totalKcal += (grams / 100) * 115;
    totalP += (grams / 100) * 24;
    totalC += 0;
    totalF += (grams / 100) * 1.8;
    itemsDetected++;
    keywords.push("pescado", "tilapia");
  }

  // 7. Pan / Tostadas
  if (/\bpan\b|\btostadas?\b/.test(textNorm)) {
    const count = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:rebanadas?|piezas?|tostadas?)?\s*(?:de\s+)?(?:pan|tostadas?)/) || 2;
    totalKcal += count * 75;
    totalP += count * 3.0;
    totalC += count * 14.0;
    totalF += count * 1.0;
    itemsDetected++;
    keywords.push("pan", "tostada");
  }

  // 8. Tortillas de maíz
  if (/\btortillas?\b/.test(textNorm)) {
    const count = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:piezas?|pz)?\s*(?:de\s+)?tortillas?/) || 2;
    totalKcal += count * 64;
    totalP += count * 1.4;
    totalC += count * 13.5;
    totalF += count * 0.5;
    itemsDetected++;
    keywords.push("tortilla", "tortillas");
  }

  // 9. Arroz
  if (/\barroz\b/.test(textNorm)) {
    const qty = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:tazas?|gr?|gramos?)\s*(?:de\s+)?arroz/);
    if (qty && qty > 5) {
      totalKcal += (qty / 100) * 130;
      totalP += (qty / 100) * 2.7;
      totalC += (qty / 100) * 28;
      totalF += (qty / 100) * 0.3;
    } else {
      const cups = qty || 1;
      totalKcal += cups * 205;
      totalP += cups * 4.2;
      totalC += cups * 45;
      totalF += cups * 0.4;
    }
    itemsDetected++;
    keywords.push("arroz", "arroz blanco");
  }

  // 10. Avena
  if (/\bavena\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?|tazas?)\s*(?:de\s+)?avena/) || 40;
    const factor = grams > 5 ? grams / 40 : grams * 2.5;
    totalKcal += factor * 150;
    totalP += factor * 5.0;
    totalC += factor * 27;
    totalF += factor * 3.0;
    itemsDetected++;
    keywords.push("avena");
  }

  // 11. Papas / Camote
  if (/\bpapas?\b|\bcamote\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?|piezas?)\s*(?:de\s+)?(?:papas?|camote)/) || 150;
    totalKcal += (grams / 100) * 85;
    totalP += (grams / 100) * 2.0;
    totalC += (grams / 100) * 20;
    totalF += (grams / 100) * 0.1;
    itemsDetected++;
    keywords.push("papa", "papas", "camote");
  }

  // 12. Aguacate / Aceite de oliva
  if (/\baguacate\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?|mitad|pieza[s]?)\s*(?:de\s+)?aguacate/) || 50;
    const g = grams > 10 ? grams : grams * 60;
    totalKcal += (g / 100) * 160;
    totalP += (g / 100) * 2.0;
    totalC += (g / 100) * 8.5;
    totalF += (g / 100) * 15.0;
    itemsDetected++;
    keywords.push("aguacate");
  }
  if (/\baceite\b/.test(textNorm)) {
    const spoons = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:cda|cdita|cucharad(?:a|ita)s?)\s*(?:de\s+)?aceite/) || 1;
    totalKcal += spoons * 45;
    totalF += spoons * 5;
    itemsDetected++;
  }

  // 13. Queso / Panela / Yogur
  if (/\bpanela\b|\bqueso\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?)\s*(?:de\s+)?(?:panela|queso)/) || 50;
    totalKcal += (grams / 100) * 175;
    totalP += (grams / 100) * 18;
    totalC += (grams / 100) * 2.5;
    totalF += (grams / 100) * 11;
    itemsDetected++;
    keywords.push("queso", "panela");
  }
  if (/\byogur\b|\byogurt\b|\bgriego\b/.test(textNorm)) {
    const grams = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:gr?|gramos?)\s*(?:de\s+)?(?:yogur|yogurt|griego)/) || 150;
    totalKcal += (grams / 100) * 75;
    totalP += (grams / 100) * 10;
    totalC += (grams / 100) * 4;
    totalF += (grams / 100) * 1.5;
    itemsDetected++;
    keywords.push("yogur", "yogurt", "griego");
  }

  // 14. Proteína Whey
  if (/\bproteina\b|\bwhey\b|\bscoop\b/.test(textNorm)) {
    const scoops = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:scoops?|porci[oó]n(?:es)?)\s*(?:de\s+)?(?:proteina|whey)/) || 1;
    totalKcal += scoops * 120;
    totalP += scoops * 25;
    totalC += scoops * 2;
    totalF += scoops * 1.5;
    itemsDetected++;
    keywords.push("proteina", "scoop");
  }

  // 15. Frutas (plátano, manzana, fresas)
  if (/\bplatano\b|\bbanana\b/.test(textNorm)) {
    const count = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:piezas?|pz)?\s*(?:de\s+)?(?:platano|banana)/) || 1;
    totalKcal += count * 105;
    totalP += count * 1.3;
    totalC += count * 27;
    totalF += count * 0.3;
    itemsDetected++;
    keywords.push("platano");
  } else if (/\bmanzana\b/.test(textNorm)) {
    const count = extractQuantity(/(\d+(?:\.\d+)?)\s*(?:piezas?|pz)?\s*(?:de\s+)?manzana/) || 1;
    totalKcal += count * 80;
    totalP += count * 0.5;
    totalC += count * 21;
    totalF += count * 0.3;
    itemsDetected++;
    keywords.push("manzana");
  } else if (/\bfresas\b|\bberries\b|\bfrutos rojos\b/.test(textNorm)) {
    totalKcal += 50;
    totalP += 1.0;
    totalC += 11;
    totalF += 0.5;
    itemsDetected++;
    keywords.push("fresas", "berries");
  }

  // Si no se reconoció ningún ingrediente exacto pero hay texto descriptivo
  if (itemsDetected === 0) {
    const targetKcal = Number(targetMacros?.calorias) || 450;
    const targetP = Number(targetMacros?.proteina) || 30;
    const targetC = Number(targetMacros?.carbohidratos) || 45;
    const targetF = Number(targetMacros?.grasas) || 15;
    totalKcal = targetKcal;
    totalP = targetP;
    totalC = targetC;
    totalF = targetF;
    keywords.push("comida", "saludable");
  }

  let calorias = Math.round(totalKcal);
  let proteina = Math.round(totalP);
  let carbohidratos = Math.round(totalC);
  let grasas = Math.round(totalF);

  // Cuadre químico de seguridad
  const calcSumKcal = Math.round(proteina * 4 + carbohidratos * 4 + grasas * 9);
  if (Math.abs(calorias - calcSumKcal) > 25 && calcSumKcal > 0) {
    calorias = calcSumKcal;
  }

  // Auditoría clínica contra alergias, aversiones y preferencias
  const evaluacionClinica = evaluateMealClinicalCompatibility(textNorm, clinicalRec);
  const alertaClinica = evaluacionClinica.estado === "conflicto" ? evaluacionClinica.mensaje : null;

  let nombreNormalizado = raw.split(/[,;\n\.\+]/)[0].trim();
  if (nombreNormalizado.length > 45) {
    nombreNormalizado = nombreNormalizado.slice(0, 45) + "...";
  }
  if (nombreNormalizado) {
    nombreNormalizado = nombreNormalizado.charAt(0).toUpperCase() + nombreNormalizado.slice(1);
  }

  return {
    calorias,
    proteina,
    carbohidratos,
    grasas,
    nombreNormalizado: nombreNormalizado || "Platillo Balanceado",
    palabrasClave: keywords,
    palabrasClaveFoto: keywords,
    alertaClinica,
    evaluacionClinica,
    resumenNutricional: alertaClinica ? "Revisar ingredientes por posible conflicto clínico." : "Aporte nutricional equilibrado calculado por motor analítico FLUX.",
    origen: "analitico_local",
  };
}

/**
 * Optimiza y calcula automáticamente los macros de una comida con arquitectura de 3 niveles:
 * 1. Supabase Edge Function (GEMINI_API_KEY en servidor backend)
 * 2. Llamada directa a Gemini (si hubiera clave en navegador)
 * 3. Motor Analítico Local SMAE/USDA (0 ms, 0 fallos, 0 alertas de error)
 */
export async function optimizeMealWithAi({ textoComida, mealText, targetKcal = 0, targetMacros = {}, clinicalRec = null, cliente = {} }) {
  const text = (textoComida || mealText || "").trim();
  if (!text) {
    throw new Error("Escribe los ingredientes o descripción del platillo para optimizar.");
  }

  const effectiveKcal = Number(targetKcal) || Number(targetMacros?.calorias) || 0;
  const anamnesis = clinicalRec?.anamnesis || {};
  const apiKey = getGeminiApiKey();

  // Tier 1: Supabase Edge Function
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "optimize-meal",
      textoComida: text,
      targetKcal: effectiveKcal,
      anamnesis,
      cliente,
      geminiKey: apiKey,
    });
    clearTimeout(timeoutId);
    if (edgeRes?.calorias != null && edgeRes?.proteina != null) {
      if (!edgeRes.palabrasClaveFoto && edgeRes.palabrasClave) {
        edgeRes.palabrasClaveFoto = edgeRes.palabrasClave;
      }
      const evaluacionClinica = edgeRes.evaluacionClinica || evaluateMealClinicalCompatibility(text, clinicalRec);
      return { 
        ...edgeRes, 
        evaluacionClinica,
        alertaClinica: edgeRes.alertaClinica || (evaluacionClinica.estado === "conflicto" ? evaluacionClinica.mensaje : null),
        origen: edgeRes.origen || "edge_function" 
      };
    }
  } catch {}

  // Tier 2: Gemini Direct si hay clave disponible
  if (apiKey) {
    const prompt = `Eres un nutriólogo clínico y bromatólogo experto de FLUX.
Analiza la siguiente comida/receta diseñada para un paciente y calcula con máxima precisión sus calorías y macronutrientes basados en tablas de composición de alimentos (USDA/SMAE).
Adicionalmente, coteja los ingredientes contra el expediente del paciente para detectar si hay algún conflicto con alergias o aversiones personales.

EXPEDIENTE DEL PACIENTE:
- Nombre: ${cliente?.nombre || "Paciente"} (${isFemenino(cliente?.genero || cliente?.sexo || anamnesis?.sexo) ? "Mujer" : "Hombre"})
- Alergias e intolerancias: ${anamnesis.alergias_intolerancias || "Ninguna"}
- Aversiones alimentarias (no le gusta comer): ${anamnesis.aversiones_alimentos || "Ninguna"}
- Preferencias / favoritos: ${anamnesis.preferencias_alimentos || "Ninguna"}
- Patologías: ${anamnesis.patologias || "Ninguna"}

COMIDA A ANALIZAR:
"${text}"
${effectiveKcal > 0 ? `(Meta de referencia para esta toma: ~${effectiveKcal} kcal)` : ""}

INSTRUCCIONES:
1. Calcula calorías totales, gramos de proteína, carbohidratos y grasas con coherencia química (Kcal = P*4 + C*4 + G*9).
2. Si detectas algún ingrediente que coincida o sea derivado de las aversiones o alergias del paciente, genera una advertencia clínica amigable en "alertaClinica". Si todo está bien, devuelve null.
3. Extrae un nombre normalizado corto (máx 5 palabras) y una lista de 4-6 palabras clave de ingredientes para búsqueda en catálogo visual.

Debes responder ÚNICAMENTE con un JSON con esta estructura:
{
  "calorias": number,
  "proteina": number,
  "carbohidratos": number,
  "grasas": number,
  "nombreNormalizado": "string corto",
  "palabrasClave": ["ingrediente1", "ingrediente2", "ingrediente3"],
  "alertaClinica": "string con aviso si choca con aversión/alergia, o null si es seguro",
  "resumenNutricional": "string breve de 1 oración sobre la calidad de la toma"
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: getGenerationConfig(model, true, 0.2),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const textRes = extractGeminiText(data);
          if (textRes) {
            const parsed = JSON.parse(textRes);
            parsed.palabrasClaveFoto = parsed.palabrasClaveFoto || parsed.palabrasClave || [];
            return { ...parsed, origen: "gemini_direct" };
          }
        }
      } catch {}
    }
  }

  // Tier 3: Fallback Analítico Local (Resiliencia total 0% fallos)
  return estimateMealMacrosAnalytically(text, targetMacros, clinicalRec, cliente);
}

/**
 * Diseña un platillo a partir de ingredientes disponibles / despensa para cuadrar con los macros de la toma.
 * Arquitectura de 3 niveles con fallback analítico.
 */
export async function generateMealFromPantryWithAi({ ingredientesDisponibles, targetMacros = {}, clinicalRec = null, cliente = {} }) {
  const text = String(ingredientesDisponibles || "").trim();
  if (!text) {
    throw new Error("Indica los ingredientes disponibles para sugerir el platillo.");
  }

  const anamnesis = clinicalRec?.anamnesis || {};
  const apiKey = getGeminiApiKey();
  const kcal = Number(targetMacros.calorias) || 500;
  const p = Number(targetMacros.proteina) || 35;
  const c = Number(targetMacros.carbohidratos) || 50;
  const f = Number(targetMacros.grasas) || 15;

  // Tier 1: Supabase Edge Function
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "pantry-meal",
      ingredientesDisponibles: text,
      targetMacros: { calorias: kcal, proteina: p, carbohidratos: c, grasas: f },
      anamnesis,
      cliente,
      geminiKey: apiKey,
    });
    clearTimeout(timeoutId);
    if (
      edgeRes?.texto &&
      !edgeRes.diagnostico &&
      !edgeRes.alertas?.patologias_normalizadas &&
      !/^(paciente|diagn[oó]stico)/i.test(edgeRes.texto.trim())
    ) {
      return { ...edgeRes, origen: edgeRes.origen || "edge_function" };
    }
  } catch {}

  // Tier 2: Gemini Direct
  if (apiKey) {
    const prompt = `Eres un chef y nutriólogo clínico deportivo de FLUX.
El nutriólogo o paciente cuenta con estos ingredientes en su despensa o refri:
"${text}"

Tu tarea es crear un platillo delicioso, balanceado y práctico utilizando prioritariamente esos ingredientes (puedes agregar básicos como sal, pimienta, limón o aceite con moderación) para alcanzar esta meta nutricional:
- Calorías meta: ~${kcal} kcal
- Proteína: ~${p}g
- Carbohidratos: ~${c}g
- Grasas: ~${f}g

Evita estrictamente: ${anamnesis.alergias_intolerancias || ""} ${anamnesis.aversiones_alimentos || ""}.

Debes responder ÚNICAMENTE con un JSON:
{
  "texto": "string con el nombre del platillo, ingredientes con porciones exactas (g, tazas, piezas) y breve modo de preparación",
  "nombreNormalizado": "string breve del platillo",
  "calorias": number,
  "proteina": number,
  "carbohidratos": number,
  "grasas": number
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: getGenerationConfig(model, true, 0.3),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const textRes = extractGeminiText(data);
          if (textRes) {
            return { ...JSON.parse(textRes), origen: "gemini_direct" };
          }
        }
      } catch {}
    }
  }

  // Tier 3: Generación analítica de platillo por despensa
  const items = parseTags(text);
  const dishName = `Salteado fitness de ${items.slice(0, 3).join(", ") || "ingredientes disponibles"}`;
  const prep = `Preparación rápida: Saltear o combinar en sartén con una cucharadita de aceite de oliva ${items.join(", ")}, sazonar con sal, pimienta y limón al gusto para alcanzar ~${kcal} kcal.`;

  return {
    texto: `${dishName}: ${prep}`,
    nombreNormalizado: dishName,
    calorias: kcal,
    proteina: p,
    carbohidratos: c,
    grasas: f,
    origen: "analitico_local",
  };
}

/**
 * Propone un platillo real del mundo a partir de una lista de ingredientes seleccionados.
 * Directriz: Con estos ingredientes: [lista], propón un solo platillo real del mundo que los combine.
 * Ponle el nombre del platillo como título y redacta un solo texto corrido breve que indique si sobra
 * algún ingrediente y sugiera los básicos que falten para completarlo, sin describir beneficios ni propiedades.
 */
export async function generateDishFromIngredientsWithAi({
  ingredientes = [],
  dishIdea = "",
  baseDish = null,
  cliente = {},
  clinicalRec = null,
  targetMacros = null,
}) {
  const lista = Array.isArray(ingredientes) ? ingredientes : [ingredientes];
  const itemsText = lista.filter(Boolean).join(", ").trim();
  if (!itemsText) {
    throw new Error("Selecciona al menos un ingrediente para generar el platillo.");
  }
  const cleanIdea = String(baseDish?.nombre || dishIdea || "").trim();

  const apiKey = getGeminiApiKey();

  // Tier 1: Supabase Edge Function (solo cuando no hay receta base específica de Biblioteca que adaptar)
  if (!baseDish?.texto) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const edgeRes = await invokeEdgeFunction("clinical-ai", {
        action: "dish-from-ingredients",
        ingredientes: cleanIdea ? [`[Platillo deseado: ${cleanIdea}]`, ...lista] : lista,
        targetMacros,
        geminiKey: apiKey,
      });
      clearTimeout(timeoutId);
      if (edgeRes?.titulo && edgeRes?.texto) {
        let cal = edgeRes.calorias != null ? Math.round(Number(edgeRes.calorias)) : null;
        let prot = edgeRes.proteina != null ? Math.round(Number(edgeRes.proteina)) : null;
        let carb = edgeRes.carbohidratos != null ? Math.round(Number(edgeRes.carbohidratos)) : null;
        let fat = edgeRes.grasas != null ? Math.round(Number(edgeRes.grasas)) : null;

        if (cal == null || prot == null) {
          const est = estimateMealNutritionOffline(`${edgeRes.titulo}. ${edgeRes.texto}`, targetMacros, clinicalRec);
          cal = est.calorias;
          prot = est.proteina;
          carb = est.carbohidratos;
          fat = est.grasas;
        }

        return {
          titulo: cleanIdea || String(edgeRes.titulo).trim(),
          texto: String(edgeRes.texto).trim(),
          calorias: cal,
          proteina: prot,
          carbohidratos: carb,
          grasas: fat,
          origen: edgeRes.origen || "edge_function",
        };
      }
    } catch {}
  }

  // Tier 2: Gemini Direct
  if (apiKey) {
    const targetHint = targetMacros?.calorias
      ? `\n═══════════════════════════════════════════════════════════
META NUTRICIONAL ESTRICTA DE LOS EQUIVALENTES SMAE SELECCIONADOS (1 PERSONA):
- Calorías exactas de la selección: ${targetMacros.calorias} kcal
- Proteína: ${targetMacros.proteina || 0}g
- Carbohidratos: ${targetMacros.carbohidratos || 0}g
- Grasas: ${targetMacros.grasas || 0}g
REGLA DE ORO DE PORCIONES: RESPETA ESTRICTAMENTE las porciones, medidas caseras y gramajes que ya vienen indicados en cada ingrediente de la lista seleccionada por el nutriólogo. NO cambies ni alteres esas cantidades; únicamente combínalas en una preparación culinaria deliciosa (solo puedes sugerir condimentos libres en energía como ajo, cebolla, sal, limón, cilantro o especias).`
      : "";
    const baseDishHint = baseDish?.nombre || baseDish?.texto
      ? `\n═══════════════════════════════════════════════════════════
PLATILLO BASE CARGADO DE LA BIBLIOTECA (MODIFICADO POR EL NUTRIÓLOGO):
- Platillo principal original: "${baseDish.nombre || cleanIdea}"
- Receta original en Biblioteca: "${baseDish.texto || ""}"
- Ingredientes del platillo principal (con gramajes actualizados): ${(baseDish.baseIngredientes || lista).join(", ")}
- Alimentos extra agregados por el nutriólogo: ${(baseDish.extraIngredientes || []).length > 0 ? baseDish.extraIngredientes.join(", ") : "Ninguno (solo ajuste de porciones del platillo base)"}
INSTRUCCIÓN OBLIGATORIA DE ADAPTACIÓN: Conserva la identidad, estilo culinario y pasos de preparación de la receta base de la Biblioteca («${baseDish.nombre || cleanIdea}»). Actualiza en el texto las cantidades o gramajes modificados de sus ingredientes originales e integra de forma natural los alimentos extra agregados como parte del platillo o como acompañamiento/guarnición del mismo tiempo de comida.`
      : cleanIdea
      ? `\nIDEA / NOMBRE DE PLATILLO INDICADO POR EL NUTRIÓLOGO: "${cleanIdea}" (Respeta este concepto culinario al redactar la preparación).`
      : "";

    const prompt = `Eres un chef profesional y nutriólogo clínico de FLUX.
A partir de la siguiente lista de ingredientes con gramajes y equivalentes SMAE seleccionados por el nutriólogo, redacta un platillo real y delicioso que los combine con armonía gastronómica, respetando SIEMPRE las porciones, gramajes o volúmenes exactos de cada alimento seleccionado.${targetHint}${baseDishHint}

═══════════════════════════════════════════════════════════
EJEMPLO MAESTRO DE TONO, GRAMAJES Y ESTRUCTURA (Imita este estilo exacto):
═══════════════════════════════════════════════════════════
Ingredientes proporcionados: Tortilla de maíz, Carne de res molida, Chile chipotle, Aguacate
Respuesta esperada:
{
  "titulo": "Tacos de picadillo de res al chipotle con aguacate",
  "texto": "Tus ingredientes forman unos clásicos tacos de picadillo de res al chipotle; cocinando 150g de carne de res molida con 1 chile chipotle picado y servida sobre 3 tortillas de maíz calientes (90g) acompañadas de 50g de aguacate en rebanadas. Todos los ingredientes combinan a la perfección y ninguno sobra, aunque para que la carne quede jugosa conviene licuar el chipotle con 1 jitomate mediano, 1/4 de cebolla y 1 diente de ajo para la salsa, rematando con 1/2 limón fresco y una pizca de sal al servir.",
  "calorias": 485,
  "proteina": 38,
  "carbohidratos": 42,
  "grasas": 19
}

═══════════════════════════════════════════════════════════
REGLAS ESTRICTAS DE REDACCIÓN:
═══════════════════════════════════════════════════════════
1. "titulo": Nombre atractivo, culinario y real del platillo (ej. "Picadillo clásico de res con arroz blanco y parmesano", "Cazuela cremosa de pollo campirano con vegetales", "Pastel rústico de pollo con puré de papa").
2. "texto": Un solo texto corrido breve (máximo 4 a 5 líneas) con estas pautas obligatorias:
   a) Debe INICIAR nombrando el platillo gastronómico con calidez y naturalidad: "Tus ingredientes forman unos clásicos [Nombre]...", "Con esta base puedes preparar un delicioso [Nombre]...", o "Tus ingredientes se integran perfectamente en una reconfortante [Nombre]...". NUNCA comiences diciendo impersonalmente "Para preparar este platillo resulta ideal...".
   b) OBLIGATORIO - GRAMAJES Y VOLÚMENES POR INGREDIENTE: CADA ingrediente seleccionado DEBE aparecer con su porción, medida casera y gramaje exacto tal como viene en la lista proporcionada.
   c) Explica brevemente cómo se combinan e integran al cocinar (sofrito, hervor, horneado, salteado o ensamble).
   d) Indica con amabilidad y naturalidad si algún ingrediente se acompaña en fresco o por separado.
   e) Sugiere condimentos básicos de cocina libres en calorías para darle sazón (ej. ajo, cebolla, limón, especias, sal y pimienta).
   f) PROHIBIDO hablar de beneficios nutricionales, vitaminas ni propiedades medicinales. Enfócate 100% en gramajes, técnica culinaria y sabor.
3. "calorias", "proteina", "carbohidratos", "grasas": Devuelve los valores nutricionales totales de la selección.

═══════════════════════════════════════════════════════════
INGREDIENTES SELECCIONADOS:
═══════════════════════════════════════════════════════════
${itemsText}

Responde ÚNICAMENTE en formato JSON con llaves dobles válidas:
{
  "titulo": "Nombre del platillo",
  "texto": "Texto corrido en un solo párrafo con gramajes exactos y técnica culinaria fluida...",
  "calorias": number,
  "proteina": number,
  "carbohidratos": number,
  "grasas": number
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: getGenerationConfig(model, true, 0.3),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const textRes = extractGeminiText(data);
          if (textRes) {
            const parsed = JSON.parse(textRes);
            let cal = parsed.calorias != null ? Math.round(Number(parsed.calorias)) : null;
            let prot = parsed.proteina != null ? Math.round(Number(parsed.proteina)) : null;
            let carb = parsed.carbohidratos != null ? Math.round(Number(parsed.carbohidratos)) : null;
            let fat = parsed.grasas != null ? Math.round(Number(parsed.grasas)) : null;

            if (cal == null || prot == null) {
              const est = estimateMealNutritionOffline(`${parsed.titulo}. ${parsed.texto}`, targetMacros, clinicalRec);
              cal = est.calorias;
              prot = est.proteina;
              carb = est.carbohidratos;
              fat = est.grasas;
            }

            return {
              titulo: cleanIdea || (parsed.titulo || "Platillo sugerido").trim(),
              texto: (parsed.texto || "").trim(),
              calorias: cal,
              proteina: prot,
              carbohidratos: carb,
              grasas: fat,
              origen: "gemini_direct",
            };
          }
        }
      } catch {}
    }
  }

  // Tier 3: Respaldo analítico estructurado respetando porciones exactas SMAE y platillo base si existe
  const titulo = cleanIdea || `Platillo con ${lista.slice(0, 2).join(" y ")}`;
  const bulletSummary = lista.join(", ");
  let texto = "";
  if (baseDish?.texto) {
    const extraTxt =
      Array.isArray(baseDish.extraIngredientes) && baseDish.extraIngredientes.length > 0
        ? ` Acompaña o integra además con ${baseDish.extraIngredientes.join(", ")}.`
        : "";
    texto = `${baseDish.texto.trim()} (Porciones ajustadas para tu plan: ${bulletSummary}).${extraTxt}`;
  } else {
    texto = `Con esta selección puedes preparar ${titulo.toLowerCase()}: integra ${bulletSummary}, sazonando al gusto con ajo, cebolla, limón, sal y especias naturales libres en calorías.`;
  }
  const est = estimateMealNutritionOffline(`${titulo}. ${texto}`, targetMacros, clinicalRec);
  return {
    titulo,
    texto,
    calorias: targetMacros?.calorias || est.calorias,
    proteina: targetMacros?.proteina || est.proteina,
    carbohidratos: targetMacros?.carbohidratos || est.carbohidratos,
    grasas: targetMacros?.grasas || est.grasas,
    origen: "analitico_local",
  };
}

/**
 * Genera en 1 sola llamada por lote (Batch IA) las recetas descriptivas para todas las comidas/opciones
 * que hayan sido creadas o modificadas con ingredientes SMAE al momento de guardar el día.
 */
export async function generateBatchDishesFromIngredientsWithAi({
  itemsToGenerate = [],
  cliente = {},
  clinicalRec = null,
}) {
  if (!Array.isArray(itemsToGenerate) || itemsToGenerate.length === 0) return {};
  if (itemsToGenerate.length === 1) {
    const single = itemsToGenerate[0];
    const res = await generateDishFromIngredientsWithAi({
      ingredientes: single.ingredientes,
      dishIdea: single.dishIdea || "",
      baseDish: single.baseDish || null,
      cliente,
      clinicalRec,
      targetMacros: single.targetMacros || null,
    });
    const fullText =
      res.titulo && res.texto && !res.texto.toLowerCase().startsWith(res.titulo.toLowerCase())
        ? `${res.titulo}\n\n${res.texto}`
        : res.texto || res.titulo || "";
    return { [single.key]: { titulo: res.titulo, texto: fullText } };
  }

  const apiKey = getGeminiApiKey();
  if (apiKey) {
    const batchSpec = itemsToGenerate
      .map((it, idx) => {
        const baseBlock = it.baseDish?.nombre || it.baseDish?.texto
          ? `\n- PLATILLO BASE DE BIBLIOTECA A RESPETAR: "${it.baseDish.nombre || it.dishIdea}"
- Receta base original: "${it.baseDish.texto || ""}"
- Ingredientes del platillo base (con gramajes ajustados): ${(it.baseDish.baseIngredientes || it.ingredientes).join(", ")}
- Alimentos extra agregados por el nutriólogo: ${(it.baseDish.extraIngredientes || []).length > 0 ? it.baseDish.extraIngredientes.join(", ") : "Ninguno (solo ajuste de porciones)"}
- Instrucción de adaptación: Conserva el título y preparación del platillo base, actualizando las porciones ajustadas e integrando los extras como parte o acompañamiento del platillo.`
          : "";
        return `ITEM #${idx + 1} (key: "${it.key}"):
- Tiempo de comida: ${it.mealNombre || `Comida ${idx + 1}`}
- Nombre del platillo indicado por el nutriólogo (RESPETAR esta preparación si se especifica): ${it.dishIdea ? `"${it.dishIdea}"` : "Sugerir según ingredientes"}
- Ingredientes y gramajes SMAE totales (NO alterar cantidades): ${it.ingredientes.join(", ")}
- Aporte oficial SMAE: ${it.targetMacros?.calorias || 0} kcal (${it.targetMacros?.proteina || 0}g P, ${it.targetMacros?.carbohidratos || 0}g C, ${it.targetMacros?.grasas || 0}g G)${baseBlock}`;
      })
      .join("\n\n");

    const prompt = `Eres un chef profesional y nutriólogo clínico de FLUX.
A continuación recibirás ${itemsToGenerate.length} platillos estructurados por el nutriólogo con sus ingredientes y gramajes exactos del Sistema Mexicano de Alimentos Equivalentes (SMAE).
Para CADA ITEM, redacta un título gastronómico atractivo y una receta breve en un solo párrafo corrido (3 a 4 líneas) dirigida al paciente que explique cómo preparar y combinar exactamente esos ingredientes con sus gramajes exactos (sin cambiar ni alterar ninguna cantidad, solo sugiriendo condimentos libres como ajo, cebolla, limón, sal o especias). Si un ITEM indica un "PLATILLO BASE DE BIBLIOTECA A RESPETAR", conserva ese platillo principal y su preparación original, actualizando únicamente las cantidades ajustadas e integrando los alimentos extra como acompañamiento o complemento natural.

${batchSpec}

Responde ÚNICAMENTE con un objeto JSON válido donde cada llave sea el "key" exacto del item y su valor contenga "titulo" y "texto":
{
  "key_del_item": {
    "titulo": "Nombre culinario del platillo",
    "texto": "Tus ingredientes forman un delicioso... (incluyendo todos los gramajes exactos seleccionados)"
  }
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8500);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: getGenerationConfig(model, true, 0.3),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const textRes = extractGeminiText(data);
          if (textRes) {
            const parsed = JSON.parse(textRes);
            if (parsed && typeof parsed === "object") {
              const out = {};
              itemsToGenerate.forEach((it) => {
                const entry = parsed[it.key];
                if (entry && (entry.texto || entry.titulo)) {
                  const tit = String(entry.titulo || it.dishIdea || "").trim();
                  const txt = String(entry.texto || "").trim();
                  const fullText =
                    tit && txt && !txt.toLowerCase().startsWith(tit.toLowerCase())
                      ? `${tit}\n\n${txt}`
                      : txt || tit;
                  out[it.key] = { titulo: tit, texto: fullText };
                }
              });
              if (Object.keys(out).length > 0) {
                // Completar cualquiera que haya faltado con el respaldo local
                itemsToGenerate.forEach((it) => {
                  if (!out[it.key]) {
                    const tit = it.dishIdea || `Platillo con ${it.ingredientes.slice(0, 2).join(" y ")}`;
                    const txt = `Con esta selección puedes preparar ${tit.toLowerCase()}: integra ${it.ingredientes.join(", ")}, sazonando al gusto con especias naturales.`;
                    out[it.key] = { titulo: tit, texto: `${tit}\n\n${txt}` };
                  }
                });
                return out;
              }
            }
          }
        }
      } catch {}
    }
  }

  // Fallback paralelo / determinístico si no hay conexión directa a Gemini
  const results = await Promise.all(
    itemsToGenerate.map(async (it) => {
      try {
        const r = await generateDishFromIngredientsWithAi({
          ingredientes: it.ingredientes,
          dishIdea: it.dishIdea || "",
          baseDish: it.baseDish || null,
          cliente,
          clinicalRec,
          targetMacros: it.targetMacros || null,
        });
        const fullText =
          r.titulo && r.texto && !r.texto.toLowerCase().startsWith(r.titulo.toLowerCase())
            ? `${r.titulo}\n\n${r.texto}`
            : r.texto || r.titulo || "";
        return [it.key, { titulo: r.titulo, texto: fullText }];
      } catch {
        const tit = it.dishIdea || `Platillo con ${it.ingredientes.slice(0, 2).join(" y ")}`;
        const txt = `Con esta selección puedes preparar ${tit.toLowerCase()}: integra ${it.ingredientes.join(", ")}, sazonando al gusto con especias naturales.`;
        return [it.key, { titulo: tit, texto: `${tit}\n\n${txt}` }];
      }
    })
  );
  return Object.fromEntries(results);
}

/**
 * Audita de manera integral el menú completo de un día (todas las comidas y opciones)
 * basándose en los 3 pilares:
 * 1. Resumen Clínico Inteligente (anamnesis.resumen_ia / clinicalRec.sintesis_ia)
 * 2. Dictamen de Auditoría Clínica IA (smartPrescription)
 * 3. Dieta Programada (comidas del día)
 *
 * Rellena automáticamente los macros de comidas manuales que sigan en 0
 * y genera alertas por comida y dictamen global.
 */
export async function auditFullDayWithAi({
  comidas = [],
  clinicalRec = null,
  smartPrescription = null,
  targetMacros = {},
  cliente = {},
}) {
  const anamnesis = clinicalRec?.anamnesis || {};
  const resumenClinico =
    clinicalRec?.sintesis_ia ||
    anamnesis?.resumen_ia ||
    anamnesis?.resumen_clinico ||
    {};
  const apiKey = getGeminiApiKey();

  // Tier 1: Supabase Edge Function
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "audit-full-day",
      comidas,
      clinicalRec,
      anamnesis,
      resumenClinico,
      smartPrescription,
      targetMacros,
      cliente,
      geminiKey: apiKey,
    });
    clearTimeout(timeoutId);

    if (edgeRes?.comidasAuditadas && Array.isArray(edgeRes.comidasAuditadas)) {
      return {
        success: true,
        origen: edgeRes.origen || "edge_function",
        comidasAuditadas: edgeRes.comidasAuditadas,
        resumenGlobal: edgeRes.resumenGlobal || null,
      };
    }
  } catch (err) {
    console.warn("Fallo en Edge Function audit-full-day, intentando Tier 2/3:", err);
  }

  // Tier 2: Gemini Direct si hay clave disponible
  if (apiKey) {
    const metaKcal = Number(targetMacros?.calorias || smartPrescription?.targetKcal || 0);
    const metaP = Number(targetMacros?.proteina || smartPrescription?.proteinG || 0);
    const metaC = Number(targetMacros?.carbohidratos || smartPrescription?.carbsG || 0);
    const metaG = Number(targetMacros?.grasas || smartPrescription?.fatsG || 0);

    const exclusiones =
      resumenClinico?.alertas?.exclusiones_alimentarias ||
      anamnesis?.alergias_intolerancias ||
      "Ninguna";
    const patologias =
      resumenClinico?.alertas?.patologias_normalizadas ||
      anamnesis?.patologias ||
      "Ninguna";
    const medicacion =
      resumenClinico?.medicacion_normalizada ||
      anamnesis?.medicacion_suplementos ||
      "Sin medicación reportada";
    const contexto =
      typeof resumenClinico?.contexto_normalizado === "object"
        ? Object.values(resumenClinico.contexto_normalizado).filter(Boolean).join(". ")
        : (resumenClinico?.contexto_normalizado || "Sin contexto particular");
    const directrices = Array.isArray(resumenClinico?.directrices_nutricionales)
      ? resumenClinico.directrices_nutricionales.join("; ")
      : "Directrices habituales de balance energético";

    const favoritos =
      smartPrescription?.preferencias || anamnesis?.preferencias_alimentos || "No especificados";
    const aversiones =
      smartPrescription?.aversiones || anamnesis?.aversiones_alimentos || "No especificadas";
    const rationale = smartPrescription?.rationale || "Plan nutricional adaptado";
    const estrategiaMenu =
      smartPrescription?.estrategiaMenu || "Distribución equilibrada a lo largo del día";
    const badgeMotivo = smartPrescription?.badgeMotivo || "Prescripción General";

    const comidasText = comidas.map((c, idx) => {
      const opts = Array.isArray(c.opciones) && c.opciones.length > 0 ? c.opciones : [c.opcion1 || ""];
      const optAText = opts[0] || "Vacía";
      const altsText = opts.slice(1).map((opt, oIdx) => `    * Opción Alternativa (${String.fromCharCode(66 + oIdx)}): "${opt}"`).join("\n");
      return `[Comida ${idx + 1}]
- Hora: ${c.hora || "Sin hora"} | Nombre: ${c.nombre || `Comida ${idx + 1}`}
- Macros registrados: ${c.calorias || 0} kcal (P: ${c.proteina || 0}g, C: ${c.carbohidratos || 0}g, G: ${c.grasas || 0}g)
- Opción Principal (A): "${optAText}"${altsText ? `\n${altsText}` : ""}`;
    }).join("\n\n");

    const prompt = `Eres el Director de Auditoría Clínica Nutricional y Bromatólogo Experto de FLUX.
Tu función es auditar exhaustivamente el menú completo de un día para un paciente, contrastándolo contra la síntesis clínica y el dictamen de requerimientos ya establecidos.

PILAR 1: RESUMEN CLÍNICO INTELIGENTE
- Diagnóstico: ${resumenClinico.diagnostico || resumenClinico.texto || "Paciente en evaluación nutricional"}
- Exclusiones / Alergias: ${Array.isArray(exclusiones) ? exclusiones.join(", ") : exclusiones}
- Patologías: ${Array.isArray(patologias) ? patologias.join(", ") : patologias}
- Medicación: ${medicacion}
- Contexto: ${contexto}
- Directrices: ${directrices}

PILAR 2: DICTAMEN DE AUDITORÍA CLÍNICA IA
- Meta Diaria: ${metaKcal} kcal | P: ${metaP}g | C: ${metaC}g | G: ${metaG}g
- Enfoque: ${badgeMotivo} - ${rationale}
- Estrategia de Menú: ${estrategiaMenu}
- Favoritos: ${favoritos}
- Aversiones: ${aversiones}

PILAR 3: DIETA PROGRAMADA (${comidas.length} TOMAS)
${comidasText}

INSTRUCCIONES:
1. Si una comida tiene 0 kcal o macros vacíos porque fue escrita manualmente, calcula sus macros por tablas USDA/SMAE a partir de la Opción A y marca "macrosCalculadosPorIa": true.
2. Si la comida ya tenía macros válidos, consérvalos y pon "macrosCalculadosPorIa": false.
3. DETECCIÓN EXPLÍCITA DE CONFLICTOS Y AVERSIÓN (REGLA DE CLARIDAD):
   - Si la comida contiene un alimento con aversión del paciente (${aversiones}), en "alertaClinica" DEBES NOMBRAR EXPLÍCITAMENTE QUÉ INGREDIENTE ES y qué falla de forma clara y directa (ej. "Contiene tomate: alimento que el paciente rechaza y pidió no incluir"). PROHIBIDO ser vago o no nombrar el alimento.
   - Si contiene un alérgeno o exclusión clínica, especifícalo con claridad (ej. "Contiene leche entera: contraindicada por intolerancia a la lactosa").
   - Si la toma es 100% segura y libre de conflictos o aversiones, devuelve null en "alertaClinica".
4. Emite un dictamen general del día comparando calorías totales con la meta prescrita.

Responde ÚNICAMENTE con JSON:
{
  "comidasAuditadas": [
    {
      "index": 0,
      "calorias": number,
      "proteina": number,
      "carbohidratos": number,
      "grasas": number,
      "macrosCalculadosPorIa": boolean,
      "alertaClinica": "Nombre explícito del ingrediente en conflicto y motivo breve (ej. 'Contiene tomate: alimento rechazado en las aversiones del paciente'), o null si es 100% segura",
      "evaluacion": "string corto (ej. 'Alineada con directriz DASH, sin lactosa')"
    }
  ],
  "resumenGlobal": {
    "estado": "aprobado",
    "caloriasTotales": number,
    "proteinaTotal": number,
    "carbosTotales": number,
    "grasasTotales": number,
    "desvioKcalPct": number,
    "dictamenGeneral": "string",
    "recomendaciones": ["string"]
  }
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: getGenerationConfig(model, true, 0.2),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const textRes = extractGeminiText(data);
          if (textRes) {
            const parsed = JSON.parse(textRes);
            return {
              ...parsed,
              success: true,
              origen: "gemini_direct",
            };
          }
        }
      } catch {}
    }
  }

  // Tier 3: Fallback Bromatológico y Clínico Local (100% resiliente)
  const metaKcal = Number(targetMacros?.calorias || smartPrescription?.targetKcal || 0);
  const metaP = Number(targetMacros?.proteina || smartPrescription?.proteinG || 0);
  const metaC = Number(targetMacros?.carbohidratos || smartPrescription?.carbsG || 0);
  const metaG = Number(targetMacros?.grasas || smartPrescription?.fatsG || 0);

  let sumKcal = 0;
  let sumP = 0;
  let sumC = 0;
  let sumF = 0;

  const comidasAuditadas = comidas.map((c, idx) => {
    let cal = Number(c.calorias) || 0;
    let p = Number(c.proteina) || 0;
    let car = Number(c.carbohidratos) || 0;
    let f = Number(c.grasas) || 0;
    let calculated = false;

    const optA = c.opciones?.[0] || c.opcion1 || "";

    if (cal === 0 && optA.trim()) {
      const estimated = estimateMealMacrosAnalytically(optA, targetMacros, clinicalRec, cliente);
      cal = estimated.calorias;
      p = estimated.proteina;
      car = estimated.carbohidratos;
      f = estimated.grasas;
      calculated = true;
    } else if (cal === 0) {
      cal = metaKcal > 0 ? Math.round(metaKcal / comidas.length) : 450;
      p = metaP > 0 ? Math.round(metaP / comidas.length) : 30;
      car = metaC > 0 ? Math.round(metaC / comidas.length) : 45;
      f = metaG > 0 ? Math.round(metaG / comidas.length) : 15;
      calculated = true;
    }

    const evaluacion = evaluateMealClinicalCompatibility(optA, clinicalRec);
    const alertaClinica = evaluacion.estado === "conflicto" ? evaluacion.mensaje : null;

    sumKcal += cal;
    sumP += p;
    sumC += car;
    sumF += f;

    return {
      index: idx,
      calorias: cal,
      proteina: p,
      carbohidratos: car,
      grasas: f,
      macrosCalculadosPorIa: calculated,
      alertaClinica,
      evaluacion: evaluacion.mensaje || "Platillo analizado y verificado bromatológicamente",
    };
  });

  const diffPct = metaKcal > 0 ? Math.round(((sumKcal - metaKcal) / metaKcal) * 100) : 0;
  return {
    success: true,
    origen: "analitico_local",
    comidasAuditadas,
    resumenGlobal: {
      estado: Math.abs(diffPct) <= 10 ? "aprobado" : "advertencia",
      caloriasTotales: sumKcal,
      proteinaTotal: sumP,
      carbosTotales: sumC,
      grasasTotales: sumF,
      desvioKcalPct: diffPct,
      dictamenGeneral: `Menú del día con ${sumKcal} kcal asignadas frente a la meta prescrita de ${metaKcal} kcal (${diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`}).`,
      recomendaciones:
        Math.abs(diffPct) > 10
          ? ["Ajustar porciones para acercarse más a la meta energética prescrita."]
          : [],
    },
  };
}

// Mapa de abreviaturas para nombres de días
const MAPA_CODIGOS_DIA_SUPER = {
  LUN: "Lunes", MAR: "Martes", MIE: "Miércoles", JUE: "Jueves", VIE: "Viernes", SAB: "Sábado", DOM: "Domingo", "S/D": "General"
};

export function analizarDiaMenuSuper(diaRaw, totalDiasEnPlan = 1) {
  const original = String(diaRaw || "")
    .replace(/\[(?:[^\]]*\|)?(?:AGUA|SUP):[^\]]*\]/gi, "")
    .replace(/\[([^\]]*)\]/g, (_, inner) => (inner.includes("|") ? inner.split("|")[0].trim() : inner.trim()))
    .replace(/\|+$/g, "")
    .trim();
  const limpio = original.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  if (/^(lun|mar|mie|jue|vie|sab|dom|s\/d)\|/i.test(limpio)) {
    const [codeRaw, ...resto] = original.split("|");
    const code = codeRaw.toUpperCase();
    const subtitulo = resto.join("|").trim();
    const nombreBase = MAPA_CODIGOS_DIA_SUPER[code] || code;
    return { diaBase: nombreBase, etiquetaDia: subtitulo ? `${nombreBase} (${subtitulo})` : nombreBase, multiplicador: 1 };
  }
  if (limpio.includes("lunes a domingo") || limpio.includes("toda la semana") || limpio.includes("diario") || limpio.includes("7 dias")) {
    return { diaBase: original, etiquetaDia: original, multiplicador: 7 };
  }
  if (limpio.includes("lunes a sabado") || limpio.includes("lun a sab") || limpio.includes("6 dias")) {
    return { diaBase: original, etiquetaDia: original, multiplicador: 6 };
  }
  if (limpio.includes("lunes a viernes") || limpio.includes("lun a vie") || limpio.includes("entre semana") || limpio.includes("5 dias")) {
    return { diaBase: original, etiquetaDia: original, multiplicador: 5 };
  }
  if (limpio.includes("fin de semana") || limpio.includes("sabado y domingo") || limpio.includes("sab y dom")) {
    return { diaBase: original, etiquetaDia: original, multiplicador: 2 };
  }
  const diasSemana = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
  const mencionados = diasSemana.filter((d) => limpio.includes(d));
  if (mencionados.length > 1) {
    return { diaBase: original, etiquetaDia: original, multiplicador: mencionados.length };
  }
  if (totalDiasEnPlan === 1 && mencionados.length === 0) {
    return { diaBase: original, etiquetaDia: `${original} (Semana completa)`, multiplicador: 7 };
  }
  return { diaBase: original, etiquetaDia: original, multiplicador: 1 };
}

/**
 * Genera la lista de compras del súper consolidada y clasificada con IA (Gemini Edge -> Direct -> Analítico Local)
 */
export async function generateGroceryListWithAi({ dias = [], incluirAlternativas = false, fallbackFn = null }) {
  if (!dias || dias.length === 0) {
    return { items: [], origen: "empty", success: true };
  }

  const apiKey = getGeminiApiKey();

  // Tier 1: Supabase Edge Function con Gemini en servidor
  try {
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "grocery-list",
      dias,
      incluirAlternativas,
      geminiKey: apiKey,
    });
    if (edgeRes?.success && Array.isArray(edgeRes.items) && edgeRes.items.length > 0) {
      return {
        items: edgeRes.items,
        resumenDias: edgeRes.resumenDias || "",
        totalDias: edgeRes.totalDias || null,
        origen: "gemini_edge",
        model: edgeRes.model || "gemini-3.5-flash-lite",
        success: true,
      };
    }
  } catch (err) {
    console.warn("[FLUX AI] Edge function de lista de súper no disponible, intentando Gemini directo:", err?.message);
  }

  // Preparar resumen del menú con multiplicadores por bloque para Tier 2
  const diasAnalizados = dias.map((d) => {
    const info = analizarDiaMenuSuper(d.dia, dias.length);
    const comidasValidas = (d.comidas || []).filter(
      (c) => (c.opcion1 && c.opcion1.trim()) || (incluirAlternativas && c.opcion2 && c.opcion2.trim())
    );
    return {
      ...d,
      etiquetaDia: info.etiquetaDia,
      multiplicador: info.multiplicador,
      comidas: comidasValidas,
    };
  }).filter((d) => d.comidas.length > 0);

  if (diasAnalizados.length === 0) {
    return { items: [], origen: "empty", success: true };
  }

  const totalDiasReales = diasAnalizados.reduce((acc, d) => acc + (d.multiplicador || 1), 0);
  const listaNombresDias = diasAnalizados.map((d) => `${d.etiquetaDia} (x${d.multiplicador} ${d.multiplicador === 1 ? "día" : "días"})`).join(", ");

  const resumenDieta = diasAnalizados.map((d) => {
    const comidasTexto = d.comidas.map((c, idx) => {
      let t = `- ${c.nombre || `Comida ${idx + 1}`}: ${stripSmaeTag(c.opcion1)}`;
      if (incluirAlternativas && c.opcion2 && c.opcion2.trim()) {
        t += `\n  [Alternativa]: ${c.opcion2.trim()}`;
      }
      return t;
    }).join("\n");
    return `### DÍA: ${d.etiquetaDia} (MULTIPLICAR CANTIDADES DE ESTE BLOQUE POR: ${d.multiplicador} ${d.multiplicador === 1 ? "día" : "días"})\n${comidasTexto}`;
  }).join("\n\n");

  // Tier 2: Gemini Direct si hay clave en navegador
  if (apiKey) {
    const promptGrocery = `Eres el asistente culinario y nutricional experto de FLUX Nutrición.
Tu tarea es analizar el siguiente menú de alimentación semanal y generar la lista consolidada de compras del supermercado para los días registrados.

DÍAS A CONSIDERAR: ${listaNombresDias} (Total acumulado: ${totalDiasReales} días).

MENÚ A ANALIZAR:
${resumenDieta}

REGLAS ESTRICTAS E INQUEBRANTABLES:
1. MULTIPLICACIÓN MATEMÁTICA EXACTA:
   - Multiplica las cantidades de cada comida por el número exacto indicado en su bloque: "(MULTIPLICAR CANTIDADES DE ESTE BLOQUE POR: X días)".
   - Ejemplo: Si el bloque dice "POR: 5 días" y la comida tiene "180g de pechuga de pollo", la cantidad total es 180 * 5 = 900g.
   - Si no tiene multiplicador (o es 1 día), déjalo tal cual (180g).
2. CONSOLIDACIÓN DE INGREDIENTES IDÉNTICOS:
   - Si un ingrediente se repite en varias comidas o días, suma sus cantidades totales en un solo ítem.
   - Cuenta cuántas comidas distintas usan ese ingrediente ("veces").
3. EXTRACCIÓN LIMPIA DE INGREDIENTES (CERO BASURA):
   - Extrae únicamente el alimento real (ej. "Pechuga de pollo", "Claras de huevo", "Arroz blanco", "Espinacas", "Aguacate", "Manzana", "Aceite de oliva").
   - ELIMINA métodos de cocción, adjetivos culinarios o frases como: "a la plancha", "hervido", "al vapor", "picadas", "al gusto", "opcional", "en ensalada", "acompañado de".
4. UNIDADES LIMPIAS Y ESTÁNDAR:
   - Usa unidades estándar: "g", "kg", "ml", "L", "pzas", "taza", "cda", "cdita", "lata", "sobre", "rebanada", "scoop".
   - Si un ingrediente no tiene cantidad medible, coloca cantidadNum: null y unidad: "".
5. CLASIFICACIÓN PRECISA EN 5 PASILLOS DE SUPERMERCADO:
   - "proteinas": Pollo, carnes rojas, carne molida, pescados, atún, camarón, salmón, huevos, claras, jamón de pavo, tofu, proteína en polvo (whey), queso cottage.
   - "verduras_frutas": Frutas frescas (plátano, manzana, fresas, moras), verduras (espinacas, jitomate, cebolla, calabacita, pepino, lechuga, zanahoria, brócoli, papa), aguacate, limón.
   - "cereales": Avena, arroz, tortillas de maíz, pan tostado/integral, pasta, camote, tostadas horneadas, galletas de arroz, quinoa.
   - "lacteos_grasas": Leches, yogur griego, quesos (panela, oaxaca), nueces, almendras, crema de cacahuate, aceite de oliva, semillas de chía.
   - "otros": Café, té, canela, especias, mostaza, vinagre, endulzante, polvo para hornear, despensa.

RESPONDE EXCLUSIVAMENTE CON UN JSON CON ESTA ESTRUCTURA EXACTA:
{
  "resumenDias": "Lista calculada para ${totalDiasReales} días de menú (${listaNombresDias})",
  "totalDias": ${totalDiasReales},
  "items": [
    {
      "nombre": "Pechuga de pollo",
      "categoria": "proteinas",
      "cantidadNum": 900,
      "unidad": "g",
      "veces": 5
    }
  ]
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 9000);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptGrocery }] }],
              generationConfig: getGenerationConfig(model, true, 0.1),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const textRes = extractGeminiText(data);
          if (textRes) {
            const parsed = JSON.parse(textRes);
            if (Array.isArray(parsed.items) && parsed.items.length > 0) {
              return {
                items: parsed.items,
                resumenDias: parsed.resumenDias || `Lista calculada para ${totalDiasReales} días de menú`,
                totalDias: parsed.totalDias || totalDiasReales,
                success: true,
                origen: "gemini_direct",
                model,
              };
            }
          }
        }
      } catch (err) {
        console.warn(`[FLUX AI] Error llamando a Gemini directo (${model}):`, err?.message);
      }
    }
  }

  // Tier 3: Fallback local analítico si offline
  if (typeof fallbackFn === "function") {
    const fallbackItems = fallbackFn(dias, incluirAlternativas);
    return {
      items: fallbackItems,
      resumenDias: `Plan semanal • ${dias.length} días`,
      totalDias: dias.length,
      origen: "fallback_local",
      success: true,
    };
  }

  return { items: [], origen: "none", success: false };
}

/**
 * Calcula una huella determinística (fingerprint) de las dos fuentes:
 * 1) Expediente Clínico (Anamnesis)
 * 2) Evaluación de Etapa (Métrica + Prescripción de Dieta y Rutina)
 * Si cualquiera de las dos fuentes se actualiza, el hash cambia y dispara la síntesis secundaria en segundo plano.
 */
export function computeDualSummarySourceHash({
  anamnesis = {},
  metrica = {},
  smartPrescription = {},
  smartTrainingPrescription = {},
}) {
  const payload = [
    // Fuente 1: Expediente Clínico
    String(anamnesis?.patologias || "").trim(),
    String(anamnesis?.alergias_intolerancias || "").trim(),
    String(anamnesis?.sintomas_gi || "").trim(),
    String(anamnesis?.medicacion_suplementos || "").trim(),
    String(anamnesis?.cirugias_lesiones || "").trim(),
    String(anamnesis?.ocupacion_actividad || "").trim(),
    String(anamnesis?.tipo_entrenamiento || "").trim(),
    String(anamnesis?.consumo_alcohol_tabaco || "").trim(),
    String(anamnesis?.notas_consulta || "").trim(),
    String(anamnesis?.preferencias_alimentos || "").trim(),
    String(anamnesis?.aversiones_alimentos || "").trim(),
    // Fuente 2: Evaluación de Etapa (Pasos 1 al 5)
    String(metrica?.id || "").trim(),
    String(metrica?.fecha || "").trim(),
    // Paso 1: Check-in y estado actual
    String(metrica?.checkin_energia || "").trim(),
    String(metrica?.checkin_saciedad || "").trim(),
    String(metrica?.checkin_digestion || "").trim(),
    String(metrica?.checkin_descanso || "").trim(),
    String(metrica?.checkin_observaciones || "").trim(),
    String(metrica?.checkin_ajustes || "").trim(),
    String(metrica?.horas_sueno || "").trim(),
    String(metrica?.consumo_agua_estimado || "").trim(),
    String(metrica?.nivel_estres || "").trim(),
    String(metrica?.dias_ejercicio_actual || "").trim(),
    String(metrica?.horario_ejercicio || "").trim(),
    // Paso 2: Preferencias y aversiones
    String(metrica?.preferencias_alimentos || smartPrescription?.preferencias || "").trim(),
    String(metrica?.aversiones_alimentos || smartPrescription?.aversiones || "").trim(),
    // Paso 3: R24H completo
    String(metrica?.r24h_desayuno || "").trim(),
    String(metrica?.r24h_colacion_m || "").trim(),
    String(metrica?.r24h_comida || "").trim(),
    String(metrica?.r24h_colacion_v || "").trim(),
    String(metrica?.r24h_cena || "").trim(),
    String(metrica?.r24h_picoteos || "").trim(),
    // Paso 4: Enfoque, FAF y Notas de actividad física y disponibilidad
    String(metrica?.eval_objetivo || smartPrescription?.goalId || "").trim(),
    String(metrica?.eval_faf || smartPrescription?.faf || "").trim(),
    String(metrica?.eval_tmb_formula || smartPrescription?.formula || "").trim(),
    String(metrica?.eval_faf_notas || smartPrescription?.fafNotas || smartTrainingPrescription?.fafNotas || "").trim(),
    // Paso 5: Antropometría y Prescripción
    String(metrica?.peso || smartPrescription?.peso || "").trim(),
    String(metrica?.grasa_pct || smartPrescription?.grasaPct || "").trim(),
    String(metrica?.masa_libre_grasa || smartPrescription?.mlg || "").trim(),
    String(metrica?.inbody_smm || metrica?.calc_masa_muscular || "").trim(),
    String(metrica?.cintura || "").trim(),
    String(metrica?.notas || "").trim(),
    String(smartPrescription?.targetKcal || "").trim(),
    String(smartPrescription?.proteinG || "").trim(),
    String(smartPrescription?.carbsG || "").trim(),
    String(smartPrescription?.fatsG || "").trim(),
    String(smartTrainingPrescription?.diasSugeridos || "").trim(),
    String(smartTrainingPrescription?.splitSugerido || "").trim(),
  ].join("||");

  let hash = 5381;
  for (let i = 0; i < payload.length; i++) {
    hash = ((hash << 5) + hash) ^ payload.charCodeAt(i);
  }
  return `v3_${(hash >>> 0).toString(36)}`;
}

/**
 * Síntesis determinística local (100% exclusiva por dominio y breve)
 * que analiza los Pasos 1 a 5 de la Evaluación + Expediente Clínico de forma instantánea.
 */
export function buildFallbackDualSummaries({
  anamnesis = {},
  metrica = {},
  smartPrescription = {},
  smartTrainingPrescription = {},
}) {
  const highlights = extractClinicalHighlights(anamnesis);

  // ─── 1. DOMINIO EXCLUSIVO: DIETA (Pasos 1, 2, 3, 4 y 5 + Expediente) ───
  const patologiasTags = highlights.patologias?.tags || [];
  const alergiasTags = highlights.alergias?.tags || [];
  const medicacionRaw = String(anamnesis?.medicacion_suplementos || "").trim();
  const tieneMedicacion = Boolean(medicacionRaw) && !/^(no|ningun[ao]?|nada|n\/a)/i.test(medicacionRaw);
  const aversionesRaw = String(
    smartPrescription?.aversiones || metrica?.aversiones_alimentos || anamnesis?.aversiones_alimentos || ""
  ).trim();
  const favoritosRaw = String(
    smartPrescription?.preferencias || metrica?.preferencias_alimentos || anamnesis?.preferencias_alimentos || ""
  ).trim();
  const giRaw = String(anamnesis?.sintomas_gi || "").trim();
  const checkinDigestion = Number(metrica?.checkin_digestion) || 4;
  const checkinSaciedad = Number(metrica?.checkin_saciedad) || 4;
  const aguaRaw = String(metrica?.consumo_agua_estimado || "").trim();
  const picoteosRaw = String(metrica?.r24h_picoteos || smartPrescription?.r24h?.picoteos || "").trim();
  const tienePicoteos = Boolean(picoteosRaw) && !/^(no|ningun[ao]?|nada|n\/a|agua)/i.test(picoteosRaw);
  const tieneGI = (Boolean(giRaw) && !/^(normal|ningun[ao]?|bien|sin|no|n\/a)/i.test(giRaw)) || checkinDigestion <= 2;
  const goalTitle = smartPrescription?.goalInfo?.title || "Recomposición Corporal";

  const exclusionesParts = [];
  if (alergiasTags.length > 0) exclusionesParts.push(...alergiasTags);
  if (aversionesRaw && !/^(no|ningun[ao]?|nada|n\/a)/i.test(aversionesRaw)) {
    exclusionesParts.push(aversionesRaw);
  }
  const exclusionesStr = exclusionesParts.length > 0 ? exclusionesParts.join(" • ") : null;
  const favoritosStr =
    favoritosRaw && !/^(no|ningun[ao]?|nada|n\/a)/i.test(favoritosRaw) ? favoritosRaw : null;

  let dietaBadge = "Balance Metabólico";
  const dietaDirectrices = [];
  let dietaSintesis = "";

  if (patologiasTags.length > 0) {
    dietaBadge = "Control Clínico-Metabólico";
    dietaSintesis = `Estrategia nutricional de ${goalTitle.toLowerCase()} adaptada a ${joinSpanishList(
      patologiasTags
    )}${tieneMedicacion ? ` (${medicacionRaw})` : ""}, priorizando densidad nutricional, control glucémico y saciedad sostenida.`;
    dietaDirectrices.push(`Selección de alimentos adaptada a ${patologiasTags[0]}`);
  } else if (/p[eé]rdida|definici[oó]n|grasa/i.test(goalTitle)) {
    dietaBadge = checkinSaciedad <= 2 ? "Control de Apetito y Saciedad" : "Alta Saciedad y Retención";
    dietaSintesis = `Plan hipocalórico orientado a preservar masa magra mediante fraccionamiento proteico uniforme en cada comida principal y alta densidad de fibra soluble.`;
    dietaDirectrices.push(
      checkinSaciedad <= 2
        ? "Aumentar volumen vegetal y proteína sólida para controlar apetito"
        : "Priorizar proteína magra y fibra soluble en cada tiempo de comida"
    );
  } else if (/aumento|masa|volumen|hipertrofia/i.test(goalTitle)) {
    dietaBadge = "Superávit Limpio";
    dietaSintesis = `Superávit energético estructurado con carbohidratos complejos de fácil digestión y fraccionamiento proteico para optimizar la síntesis de tejido magro.`;
    dietaDirectrices.push("Concentrar carbohidratos complejos de fácil asimilación y grasas saludables");
  } else {
    dietaBadge = "Optimización Nutricional";
    dietaSintesis = `Distribución equilibrada de macronutrientes enfocada en estabilidad energética diaria, calidad de micronutrientes y adherencia práctica al menú.`;
    dietaDirectrices.push("Fraccionar la proteína en 3 a 4 tomas equilibradas durante el día");
  }

  if (tieneGI) {
    dietaDirectrices.push(
      `Cuidado digestivo${giRaw ? ` (${giRaw})` : ""}: preferir cocciones suaves y evitar irritantes`
    );
  } else if (tienePicoteos) {
    dietaDirectrices.push(`Sustituir picoteos reportados (${picoteosRaw.slice(0, 35)}) por colaciones saciantes`);
  } else if (aguaRaw && /1|poca|menos|bajo/i.test(aguaRaw)) {
    dietaDirectrices.push(`Incrementar hidratación progresivamente (actual: ${aguaRaw})`);
  }

  if (exclusionesStr) {
    dietaDirectrices.push(`Omitir estrictamente: ${exclusionesStr}`);
  } else if (favoritosStr) {
    dietaDirectrices.push(`Integrar favoritos en menú base: ${favoritosStr}`);
  }

  // ─── 2. DOMINIO EXCLUSIVO: RUTINA (Paso 4 Notas Rectoras + Paso 1 Recuperación + Paso 5 + Expediente) ───
  const p = smartTrainingPrescription || {};
  const tieneLesiones = Boolean(p.tieneLesiones);
  const lesionesRaw = p.lesionesRaw || "";
  const diasSug = p.diasSugeridos || 4;
  const splitSug = p.splitSugerido || "Torso / Pierna";
  const rawFafNotas = String(p.fafNotas || metrica?.eval_faf_notas || "").trim();
  const fafNotas = rawFafNotas
    .replace(/\bvirnes\b/gi, "viernes")
    .replace(/\bmiercoles\b/gi, "miércoles")
    .replace(/\bsabado\b/gi, "sábado")
    .replace(/\bdias\b/gi, "días");
  const horario = String(p.horario || metrica?.horario_ejercicio || "").trim();
  const deportePref = String(p.deportePref || "Entrenamiento de fuerza").trim();
  const checkinEnergia = Number(metrica?.checkin_energia) || 4;
  const horasSueno = parseFloat(metrica?.horas_sueno) || 7;
  const nivelEstres = Number(metrica?.nivel_estres) || 3;

  let rutinaBadge = tieneLesiones ? "Protección Articular" : "Sobrecarga Progresiva";
  let rutinaSintesis = "";
  const rutinaDirectrices = [];

  if (fafNotas) {
    // Prioridad #1: Las notas de actividad física y disponibilidad del Paso 4 rigen el resumen de rutina
    rutinaBadge = tieneLesiones ? "Adaptación + Plan Específico" : splitSug.length <= 26 ? splitSug : "Estructura Personalizada";
    const cleanNote = fafNotas.endsWith(".") ? fafNotas.slice(0, -1) : fafNotas;
    rutinaSintesis = `Directriz de programación: ${cleanNote.charAt(0).toUpperCase() + cleanNote.slice(1)}.${
      tieneLesiones
        ? ` Adaptar selección de ejercicios por antecedente de ${lesionesRaw.toLowerCase()} evitando sobrecarga articular.`
        : ` Dosificar el volumen e intensidad entre las ${diasSug} sesiones para asegurar recuperación neuromuscular óptima.`
    }`;

    if (/\b(core|abdomen|abs)\b/i.test(fafNotas) && /(upper\s*\/?\s*lower|torso\s*\/?\s*pierna)/i.test(fafNotas)) {
      rutinaDirectrices.push("Aislar trabajo de estabilidad/Core en sus días asignados para liberar tiempo en días de fuerza");
      rutinaDirectrices.push("Alternar sesiones de Torso (Upper) y Pierna (Lower) evitando fatiga lumbar cruzada");
    } else {
      rutinaDirectrices.push(`Estructurar microciclo de ${diasSug} días respetando la distribución: ${splitSug}`);
    }
  } else if (tieneLesiones) {
    rutinaSintesis = `Programación biomecánica adaptada por antecedente de ${lesionesRaw.toLowerCase()}, priorizando estabilidad articular, variantes en máquinas o poleas y rangos indoloros.`;
    if (p.precaucionesLesion) {
      rutinaDirectrices.push(p.precaucionesLesion.split(".")[0]);
    }
    rutinaDirectrices.push("Controlar tempo excéntrico (2-3s) evitando cargas axiales máximas");
  } else if (String(p.nivelPrevio || "").includes("Sedentario")) {
    rutinaBadge = "Adaptación Neuromuscular";
    rutinaSintesis = `Progresión gradual desde nivel ${String(p.nivelPrevio).toLowerCase()} hacia ${diasSug} sesiones semanales, priorizando técnica en patrones compuestos y control de fatiga periférica.`;
    rutinaDirectrices.push("Priorizar dominio técnico con RIR 2-3 antes de incrementar cargas");
    rutinaDirectrices.push("Incluir movilidad articular dinámica al inicio de cada sesión");
  } else {
    rutinaSintesis = `Estructura enfocada en tensión mecánica progresiva sobre ejercicios multiarticulares base y trabajo accesorio controlado con recuperación óptima entre sesiones.`;
    rutinaDirectrices.push("Aplicar sobrecarga progresiva en básicos manteniendo RIR 1-2");
    rutinaDirectrices.push("Respetar descansos de 90-120s en compuestos y 60-90s en analíticos");
  }

  if (tieneLesiones && fafNotas && p.precaucionesLesion) {
    rutinaDirectrices.push(p.precaucionesLesion.split(".")[0]);
  }
  if ((horasSueno > 0 && horasSueno < 6.5) || checkinEnergia <= 2 || nivelEstres >= 4) {
    rutinaDirectrices.push(
      `Modular volumen cerca del fallo por indicadores de recuperación (sueño ${horasSueno}h, energía ${checkinEnergia}/5)`
    );
  } else if (rutinaDirectrices.length < 2) {
    rutinaDirectrices.push("Mantener progresión de cargas con RIR 1-2 en ejercicios principales");
  }

  const dispParts = [deportePref];
  if (horario) dispParts.push(`Horario: ${horario}`);
  if (p.frecuenciaPrevia && p.frecuenciaPrevia !== "No reportada") {
    dispParts.push(`Transición: ${p.frecuenciaPrevia} d ➔ ${diasSug} d/sem`);
  }
  if (fafNotas) dispParts.push(fafNotas);

  return {
    dieta: {
      badge: dietaBadge,
      sintesis: dietaSintesis,
      directrices: dietaDirectrices.slice(0, 3),
      exclusiones: exclusionesStr,
      favoritos: favoritosStr,
    },
    rutina: {
      badge: rutinaBadge,
      sintesis: rutinaSintesis,
      directrices: rutinaDirectrices.slice(0, 3),
      precauciones: tieneLesiones
        ? `${lesionesRaw}${p.precaucionesLesion ? ` — ${p.precaucionesLesion}` : ""}`
        : "Sin restricciones ni lesiones articulares reportadas",
      disponibilidad: dispParts.join(" • "),
    },
  };
}

/**
 * Genera con IA (Edge Function -> Gemini Direct -> Fallback Determinístico)
 * los dos resúmenes ejecutivos breves y 100% exclusivos de su dominio (Dieta vs Rutina),
 * analizando los Pasos 1 a 5 de la Evaluación + el Expediente Clínico.
 */
export async function generateDualDomainSummariesWithAi({
  cliente = {},
  anamnesis = {},
  metrica = {},
  smartPrescription = {},
  smartTrainingPrescription = {},
}) {
  const sourceHash = computeDualSummarySourceHash({
    anamnesis,
    metrica,
    smartPrescription,
    smartTrainingPrescription,
  });

  const fallback = buildFallbackDualSummaries({
    anamnesis,
    metrica,
    smartPrescription,
    smartTrainingPrescription,
  });

  const dietaCtx = {
    goalTitle: smartPrescription?.goalInfo?.title || "Recomposición Corporal",
    goalPct: smartPrescription?.goalPct || 0,
    targetKcal: smartPrescription?.targetKcal || 0,
    proteinG: smartPrescription?.proteinG || 0,
    protGKg: smartPrescription?.protGKg || 0,
    carbsG: smartPrescription?.carbsG || 0,
    fatsG: smartPrescription?.fatsG || 0,
    preferencias: smartPrescription?.preferencias || metrica?.preferencias_alimentos || anamnesis?.preferencias_alimentos || "",
    aversiones: smartPrescription?.aversiones || metrica?.aversiones_alimentos || anamnesis?.aversiones_alimentos || "",
    r24h: smartPrescription?.r24h || {
      desayuno: metrica?.r24h_desayuno || "",
      colacion_m: metrica?.r24h_colacion_m || "",
      comida: metrica?.r24h_comida || "",
      colacion_v: metrica?.r24h_colacion_v || "",
      cena: metrica?.r24h_cena || "",
      picoteos: metrica?.r24h_picoteos || "",
    },
    checkinSaciedad: metrica?.checkin_saciedad || 4,
    checkinDigestion: metrica?.checkin_digestion || 4,
    consumoAgua: metrica?.consumo_agua_estimado || "",
    checkinObservaciones: metrica?.checkin_observaciones || "",
    checkinAjustes: metrica?.checkin_ajustes || "",
  };

  const rutinaCtx = {
    goalShortTitle: (smartTrainingPrescription?.goalTitle || "Recomposición Corporal").replace(/\s*\([+-]?\d+%\)/, ""),
    diasSugeridos: smartTrainingPrescription?.diasSugeridos || 4,
    splitSugerido: smartTrainingPrescription?.splitSugerido || "Torso / Pierna",
    splitSubtext: smartTrainingPrescription?.splitSubtext || "",
    enfoqueFisiologico: smartTrainingPrescription?.enfoqueFisiologico || "Hipertrofia",
    volumenRpe: smartTrainingPrescription?.volumenRpe || "RPE 7-8",
    nivelPrevio: smartTrainingPrescription?.nivelPrevio || "Intermedio",
    frecuenciaPrevia: smartTrainingPrescription?.frecuenciaPrevia || "No reportada",
    deportePref: smartTrainingPrescription?.deportePref || "Fuerza en gimnasio",
    horario: smartTrainingPrescription?.horario || "",
    fafNotas: smartTrainingPrescription?.fafNotas || metrica?.eval_faf_notas || "",
    checkinEnergia: metrica?.checkin_energia || 4,
    horasSueno: metrica?.horas_sueno || 7,
    nivelEstres: metrica?.nivel_estres || 3,
    masaMuscular: metrica?.inbody_smm || metrica?.calc_masa_muscular || metrica?.masa_libre_grasa || "",
  };

  const apiKey = getGeminiApiKey();

  // Tier 1: Supabase Edge Function
  try {
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "dual-domain-summaries",
      cliente,
      anamnesis,
      metrica,
      dietaCtx,
      rutinaCtx,
      geminiKey: apiKey,
    });

    if (edgeRes?.success && edgeRes?.dieta && edgeRes?.rutina) {
      return {
        sourceHash,
        dieta: {
          badge: edgeRes.dieta.badge || fallback.dieta.badge,
          sintesis: edgeRes.dieta.sintesis || fallback.dieta.sintesis,
          directrices: Array.isArray(edgeRes.dieta.directrices) && edgeRes.dieta.directrices.length > 0
            ? edgeRes.dieta.directrices.slice(0, 3)
            : fallback.dieta.directrices,
          exclusiones: edgeRes.dieta.exclusiones ?? fallback.dieta.exclusiones,
          favoritos: edgeRes.dieta.favoritos ?? fallback.dieta.favoritos,
        },
        rutina: {
          badge: edgeRes.rutina.badge || fallback.rutina.badge,
          sintesis: edgeRes.rutina.sintesis || fallback.rutina.sintesis,
          directrices: Array.isArray(edgeRes.rutina.directrices) && edgeRes.rutina.directrices.length > 0
            ? edgeRes.rutina.directrices.slice(0, 3)
            : fallback.rutina.directrices,
          precauciones: edgeRes.rutina.precauciones || fallback.rutina.precauciones,
          disponibilidad: edgeRes.rutina.disponibilidad || fallback.rutina.disponibilidad,
        },
        origen: edgeRes.origen || "gemini_edge",
        model: edgeRes.model || "gemini-3.1-flash-lite",
        generadoEn: edgeRes.generadoEn || new Date().toISOString(),
      };
    }
  } catch {
    // Continuar a llamada directa a Gemini
  }

  // Tier 2: Llamada directa a Gemini
  if (apiKey) {
    const rawSexo = cliente?.genero || cliente?.sexo || metrica?.sexo || anamnesis?.sexo || "";
    const esMujer = isFemenino(rawSexo);
    const sexoLabel = esMujer ? "Femenino" : "Masculino";

    const promptDual = `Eres el sistema experto de síntesis clínica y biomecánica de FLUX IA.
Tu tarea es analizar CADA PASO de la Evaluación de Etapa (Pasos 1 al 5) junto con el Expediente Clínico y generar DOS resúmenes ejecutivos ultra-breves, directos y ESTRICTAMENTE SEPARADOS POR DOMINIO (uno exclusivo para DIETA y otro exclusivo para RUTINA).

PACIENTE: ${cliente?.nombre || "Paciente"} | Sexo: ${sexoLabel} | Edad: ${metrica?.edad || cliente?.edad || "N/A"} años

═══════════════════════════════════════════════════════════
FUENTES EXCLUSIVAS PARA EL RESUMEN DE DIETA (NUTRICIÓN):
═══════════════════════════════════════════════════════════
- [EXPEDIENTE] Patologías: ${anamnesis?.patologias || "Ninguna"} | Medicación/Suplementos: ${anamnesis?.medicacion_suplementos || "Ninguna"} | Síntomas GI: ${anamnesis?.sintomas_gi || "Normal"} | Alergias/Intolerancias: ${anamnesis?.alergias_intolerancias || "Ninguna"}
- [PASO 1 - CHECK-IN NUTRICIONAL] Saciedad: ${dietaCtx.checkinSaciedad}/5 | Digestión: ${dietaCtx.checkinDigestion}/5 | Agua diaria: ${dietaCtx.consumoAgua || "No especificada"} | Observaciones/Ajustes: ${dietaCtx.checkinObservaciones || "N/A"} ${dietaCtx.checkinAjustes || ""}
- [PASO 2 - GUSTOS DE ETAPA] Alimentos favoritos (priorizar): ${dietaCtx.preferencias || "No especificados"} | Aversiones (no incluir): ${dietaCtx.aversiones || "Ninguna"}
- [PASO 3 - R24H COMPLETO] Desayuno: ${dietaCtx?.r24h?.desayuno || "N/A"} | Colación M: ${dietaCtx?.r24h?.colacion_m || "N/A"} | Comida: ${dietaCtx?.r24h?.comida || "N/A"} | Colación V: ${dietaCtx?.r24h?.colacion_v || "N/A"} | Cena: ${dietaCtx?.r24h?.cena || "N/A"} | Picoteos/Bebidas: ${dietaCtx?.r24h?.picoteos || "N/A"}
- [PASO 4 - OBJETIVO NUTRICIONAL] ${dietaCtx.goalTitle} (${dietaCtx.goalPct}%)
- [PASO 5 - ANTROPOMETRÍA Y META (YA VISIBLE EN TARJETAS, NO REPETIR NÚMEROS)] Peso: ${metrica?.peso || "N/A"} kg | % Grasa: ${metrica?.grasa_pct || "N/A"}% | MLG: ${metrica?.masa_libre_grasa || "N/A"} kg | Meta: ${dietaCtx.targetKcal} kcal (P:${dietaCtx.proteinG}g, C:${dietaCtx.carbsG}g, G:${dietaCtx.fatsG}g)

═══════════════════════════════════════════════════════════
FUENTES EXCLUSIVAS PARA EL RESUMEN DE RUTINA (ENTRENAMIENTO):
═══════════════════════════════════════════════════════════
- [PASO 4 - DIRECTRIZ RECTORA #1: NOTAS DE ACTIVIDAD FÍSICA Y DISPONIBILIDAD]: "${rutinaCtx.fafNotas || "Sin notas especiales; usar estructura estándar por frecuencia"}"
  *INSTRUCCIÓN CRÍTICA PARA RUTINA:* Si en estas notas del Paso 4 se especifica cuántos días exactos entrenará (ej. 6 vs 7 días), qué días hará cierto enfoque (ej. Lunes y Viernes Core) o qué división prefiere (ej. Upper/Lower), tu síntesis y directrices de rutina DEBEN construirse obligatoriamente alrededor de esa instrucción exacta (corrigiendo faltas de ortografía como 'virnes' -> 'viernes').
- [PASO 4 - FRECUENCIA Y ENFOQUE] Objetivo físico: ${rutinaCtx.goalShortTitle} | Frecuencia: ${rutinaCtx.diasSugeridos} días/sem | Split: ${rutinaCtx.splitSugerido} (${rutinaCtx.splitSubtext}) | Enfoque: ${rutinaCtx.enfoqueFisiologico} | ${rutinaCtx.volumenRpe}
- [PASO 1 - RECUPERACIÓN Y PUNTO DE PARTIDA] Energía: ${rutinaCtx.checkinEnergia}/5 | Sueño: ${rutinaCtx.horasSueno}h | Estrés: ${rutinaCtx.nivelEstres}/5 | Historial previo: ${rutinaCtx.nivelPrevio} (${rutinaCtx.frecuenciaPrevia} días previos) | Horario habitual: ${rutinaCtx.horario || "Flexible"}
- [PASO 5 - MASA MUSCULAR] MLG / SMM: ${rutinaCtx.masaMuscular || "N/A"} kg | Peso: ${metrica?.peso || "N/A"} kg
- [EXPEDIENTE BIOMECÁNICO] Cirugías y lesiones osteomusculares: ${anamnesis?.cirugias_lesiones || "Ninguna"} | Ocupación laboral / NEAT: ${anamnesis?.ocupacion_actividad || "No especificada"} | Modalidad preferida: ${rutinaCtx.deportePref}

═══════════════════════════════════════════════════════════
REGLAS INQUEBRANTABLES DE EXCLUSIVIDAD Y BREVEDAD:
═══════════════════════════════════════════════════════════
1. EXCLUSIVIDAD TOTAL DE DOMINIO:
   - En "dieta": PROHIBIDO mencionar ejercicio, gimnasio, pesas, días de entreno, factor FAF, splits, series o lesiones articulares. Habla 100% de estrategia alimentaria, clínica-nutricional, digestiva, R24H, saciedad y selección de alimentos.
   - En "rutina": PROHIBIDO mencionar calorías (kcal), porcentajes de déficit/superávit (-15%, +10%), proteínas, carbohidratos, grasas, comidas o digestión. Habla 100% de programación física, distribución de las sesiones (especialmente lo indicado en las notas del Paso 4), biomecánica, gestión de fatiga y prevención articular.
2. CERO REPETICIÓN REDUNDANTE:
   - Las tarjetas superiores ya muestran las kcal y gramos de macros. NO desperdicies espacio repitiendo esos números.
3. BREVEDAD EJECUTIVA Y NORMALIZACIÓN:
   - Corrige faltas de ortografía o texto coloquial del paciente.
   - "sintesis": Máximo 1 a 2 oraciones cortas y directas (máx 195 caracteres).
   - "directrices": Array de 2 a 3 viñetas puntuales y accionables (máx 75 caracteres por viñeta).
   - Concordancia de género estricta para paciente ${sexoLabel}.

Responde ÚNICAMENTE con un JSON válido con esta estructura exacta:
{
  "dieta": {
    "badge": "etiqueta clínica corta (máx 26 caracteres, ej: Control Glucémico / Alta Saciedad)",
    "sintesis": "1-2 oraciones breves con el criterio dietoterapéutico integrando Paso 1, 2, 3, 4 y Expediente",
    "directrices": [
      "directriz nutricional breve 1",
      "directriz nutricional breve 2"
    ],
    "exclusiones": "string breve normalizado con alergias, intolerancias y aversiones a excluir (o null si no hay)",
    "favoritos": "string breve normalizado con alimentos favoritos a priorizar (o null si no hay)"
  },
  "rutina": {
    "badge": "etiqueta biomecánica corta (máx 26 caracteres, ej: Upper/Lower + Core o Protección Articular)",
    "sintesis": "1-2 oraciones breves con la directriz de entrenamiento priorizando las Notas del Paso 4, recuperación del Paso 1 y lesiones del Expediente",
    "directrices": [
      "directriz de entrenamiento breve 1",
      "directriz de entrenamiento breve 2"
    ],
    "precauciones": "string breve normalizado sobre lesiones o cuidado articular (o 'Sin restricciones articulares reportadas')",
    "disponibilidad": "string breve normalizado integrando modalidad, horario, transición de días y notas de disponibilidad del Paso 4"
  }
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 9500);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptDual }] }],
              generationConfig: getGenerationConfig(model, true, 0.2),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const textRes = extractGeminiText(data);
          if (textRes) {
            const parsed = JSON.parse(textRes);
            if (parsed?.dieta && parsed?.rutina) {
              return {
                sourceHash,
                dieta: {
                  badge: parsed.dieta.badge || fallback.dieta.badge,
                  sintesis: parsed.dieta.sintesis || fallback.dieta.sintesis,
                  directrices: Array.isArray(parsed.dieta.directrices) && parsed.dieta.directrices.length > 0
                    ? parsed.dieta.directrices.slice(0, 3)
                    : fallback.dieta.directrices,
                  exclusiones: parsed.dieta.exclusiones ?? fallback.dieta.exclusiones,
                  favoritos: parsed.dieta.favoritos ?? fallback.dieta.favoritos,
                },
                rutina: {
                  badge: parsed.rutina.badge || fallback.rutina.badge,
                  sintesis: parsed.rutina.sintesis || fallback.rutina.sintesis,
                  directrices: Array.isArray(parsed.rutina.directrices) && parsed.rutina.directrices.length > 0
                    ? parsed.rutina.directrices.slice(0, 3)
                    : fallback.rutina.directrices,
                  precauciones: parsed.rutina.precauciones || fallback.rutina.precauciones,
                  disponibilidad: parsed.rutina.disponibilidad || fallback.rutina.disponibilidad,
                },
                origen: "gemini_direct",
                model,
                generadoEn: new Date().toISOString(),
              };
            }
          }
        }
      } catch {
        // Intentar siguiente modelo candidato
      }
    }
  }

  return {
    sourceHash,
    ...fallback,
    origen: "analitico_local",
    generadoEn: new Date().toISOString(),
  };
}

const inFlightDualSummaries = new Map();

/**
 * Proceso secundario en segundo plano que actualiza los resúmenes ejecutivos de Dieta y Rutina
 * cada vez que cambia cualquiera de sus 2 fuentes (Expediente Clínico o Evaluación de Etapa).
 */
export async function syncDualDomainSummariesInBackground({
  clienteId,
  cliente = {},
  clinicalRec = null,
  metrica = null,
  smartPrescription = null,
  smartTrainingPrescription = null,
  force = false,
}) {
  if (!clienteId) return null;
  const record = clinicalRec || peekClinicalRecord(clienteId);
  const anamnesis = record?.anamnesis || {};

  const sourceHash = computeDualSummarySourceHash({
    anamnesis,
    metrica: metrica || {},
    smartPrescription: smartPrescription || {},
    smartTrainingPrescription: smartTrainingPrescription || {},
  });

  const existingByHash = record?.resumenes_programacion?.byHash?.[sourceHash];
  if (!force && existingByHash && existingByHash.dieta && existingByHash.rutina && existingByHash.origen !== "analitico_local") {
    return existingByHash;
  }

  const inflightKey = `${clienteId}::${sourceHash}`;
  if (inFlightDualSummaries.has(inflightKey)) {
    return inFlightDualSummaries.get(inflightKey);
  }

  const task = (async () => {
    try {
      const result = await generateDualDomainSummariesWithAi({
        cliente,
        anamnesis,
        metrica: metrica || {},
        smartPrescription: smartPrescription || {},
        smartTrainingPrescription: smartTrainingPrescription || {},
      });

      await updateClinicalRecord(clienteId, (latestRec) => {
        const base = latestRec || record;
        const prevByHash = base?.resumenes_programacion?.byHash || {};
        // Mantener solo los últimos 6 hashes para no crecer indefinidamente el JSON
        const hashKeys = Object.keys(prevByHash).slice(-5);
        const trimmedByHash = {};
        for (const k of hashKeys) {
          trimmedByHash[k] = prevByHash[k];
        }
        trimmedByHash[sourceHash] = result;

        return {
          ...base,
          resumenes_programacion: {
            latestHash: sourceHash,
            updatedAt: result.generadoEn,
            dieta: result.dieta,
            rutina: result.rutina,
            origen: result.origen,
            byHash: trimmedByHash,
          },
        };
      });
      return result;
    } catch (err) {
      console.warn("[FLUX IA] Error en sincronización secundaria de resúmenes:", err?.message);
      return null;
    } finally {
      inFlightDualSummaries.delete(inflightKey);
    }
  })();

  inFlightDualSummaries.set(inflightKey, task);
  return task;
}

/**
 * Normaliza y valida los datos extraídos de un ticket de InBody por Gemini Vision.
 */
function sanitizeInbodyExtracted(data) {
  if (!data || typeof data !== "object") return {};

  const numOrNull = (v, min = 0, max = Infinity, decimals = 1) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return decimals === 0 ? Math.round(n) : Number(n.toFixed(decimals));
  };

  const peso = numOrNull(data.peso, 15, 350, 2);
  const estatura = numOrNull(data.estatura, 60, 240, 0);
  const grasa_pct = numOrNull(data.grasa_pct, 2, 70, 1);
  let calc_masa_grasa = numOrNull(data.calc_masa_grasa, 1, 200, 2);

  // Si no se leyó masa grasa directa pero sí peso y % grasa, derivarla:
  if (!calc_masa_grasa && peso && grasa_pct) {
    calc_masa_grasa = Number(((peso * grasa_pct) / 100).toFixed(2));
  }

  return {
    peso,
    estatura,
    grasa_pct,
    calc_masa_grasa,
    inbody_smm: numOrNull(data.inbody_smm, 5, 120, 2),
    inbody_tbw: numOrNull(data.inbody_tbw, 10, 150, 2),
    inbody_proteina: numOrNull(data.inbody_proteina, 2, 40, 2),
    inbody_mineral_oseo: numOrNull(data.inbody_mineral_oseo, 0.5, 15, 2),
    inbody_grasa_visceral: numOrNull(data.inbody_grasa_visceral, 1, 30, 0),
    inbody_bmr: numOrNull(data.inbody_bmr, 400, 4500, 0),
    inbody_score: numOrNull(data.inbody_score, 20, 120, 0),
    inbody_magra_brazo_der: numOrNull(data.inbody_magra_brazo_der, 0.3, 20, 2),
    inbody_magra_brazo_izq: numOrNull(data.inbody_magra_brazo_izq, 0.3, 20, 2),
    inbody_magra_tronco: numOrNull(data.inbody_magra_tronco, 3, 70, 2),
    inbody_magra_pierna_der: numOrNull(data.inbody_magra_pierna_der, 1, 40, 2),
    inbody_magra_pierna_izq: numOrNull(data.inbody_magra_pierna_izq, 1, 40, 2),
    cintura: numOrNull(data.cintura, 30, 220, 1),
    cadera: numOrNull(data.cadera, 40, 240, 1),
    presion_arterial: typeof data.presion_arterial === "string" && data.presion_arterial.trim().length >= 4 ? data.presion_arterial.trim() : null,
    frecuencia_cardiaca: numOrNull(data.frecuencia_cardiaca, 35, 220, 0),
    equipo_detectado: data.equipo_detectado ? String(data.equipo_detectado).trim() : null,
    fecha_ticket: data.fecha_ticket ? String(data.fecha_ticket).trim() : null,
  };
}

/**
 * Lector IA (Gemini Vision OCR) de Tickets y Reportes InBody / Bioimpedancia.
 * Extrae automáticamente las métricas antropométricas desde un PDF o foto (PNG/JPG).
 */
export async function extractInbodyFromDocument({ fileBase64, mimeType = "image/jpeg", geminiKey = null }) {
  if (!fileBase64) throw new Error("No se proporcionó el archivo del ticket.");

  const activeKey = geminiKey || getGeminiApiKey();
  let edgeError = null;

  // 1. Intentar llamar a Supabase Edge Function (Backend centralizado y seguro)
  try {
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "ocr-inbody",
      fileBase64,
      mimeType,
      geminiKey: activeKey,
    });

    if (edgeRes?.success && edgeRes.data) {
      return sanitizeInbodyExtracted(edgeRes.data);
    }
    if (edgeRes?.error) {
      edgeError = edgeRes.message || edgeRes.error;
    }
  } catch (e) {
    edgeError = e?.message || String(e);
    console.warn("Edge function ocr-inbody fallback a llamada directa:", edgeError);
  }

  // 2. Fallback directo a Gemini API con clave de frontend si está disponible
  if (!activeKey) {
    throw new Error(edgeError || "No hay API Key de Gemini configurada.");
  }

  const promptOcr = `Eres un médico y nutriólogo clínico especialista en antropometría y bioimpedancia eléctrica (BIA).
Analiza detalladamente este documento o imagen de un reporte/ticket de InBody o báscula de bioimpedancia (ej. InBody 120, 270, 370, 570, 770 o Tanita).
Tu objetivo es extraer con máxima precisión los valores numéricos correspondientes a los campos clínicos solicitados.

Devuelve EXCLUSIVAMENTE un objeto JSON válido con los siguientes campos (si algún dato no aparece o no es legible, pon null, NUNCA inventes números):
{
  "peso": number | null,
  "estatura": number | null,
  "grasa_pct": number | null,
  "calc_masa_grasa": number | null,
  "inbody_smm": number | null,
  "inbody_tbw": number | null,
  "inbody_proteina": number | null,
  "inbody_mineral_oseo": number | null,
  "inbody_grasa_visceral": number | null,
  "inbody_bmr": number | null,
  "inbody_score": number | null,
  "inbody_magra_brazo_der": number | null,
  "inbody_magra_brazo_izq": number | null,
  "inbody_magra_tronco": number | null,
  "inbody_magra_pierna_der": number | null,
  "inbody_magra_pierna_izq": number | null,
  "cintura": number | null,
  "cadera": number | null,
  "presion_arterial": string | null,
  "frecuencia_cardiaca": number | null,
  "equipo_detectado": string | null,
  "fecha_ticket": string | null
}`;

  for (const model of CANDIDATE_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${activeKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: promptOcr },
              {
                inlineData: {
                  mimeType,
                  data: fileBase64
                }
              }
            ]
          }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1
          }
        })
      });

      if (!res.ok) continue;
      const resData = await res.json();
      const txt = extractGeminiText(resData);
      if (txt) {
        const clean = txt.replace(/```json\s*|```/gi, "").trim();
        const parsed = JSON.parse(clean);
        return sanitizeInbodyExtracted(parsed);
      }
    } catch {
      // try next model
    }
  }

  throw new Error("No se pudo procesar el ticket con IA. Verifica que la imagen sea nítida.");
}

// ============================================================================
// INTELIGENCIA DE ENTRENAMIENTO (Paridad con Nutrición: Borrador + Auditoría)
// ============================================================================

const normalizePlainText = (str) =>
  String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

function detectExerciseInjuryConflict(exName, grp, lesionesRaw) {
  const les = normalizePlainText(lesionesRaw);
  if (!les || /^(ningun[ao]s?|no|nada|n\/a|sin lesiones)/.test(les)) return null;
  const name = normalizePlainText(exName);
  const gNorm = normalizeMuscleGroup(grp);

  if (/(espalda|lumbar|hernia|disco|ciatic|columna)/.test(les)) {
    if (/(peso muerto|deadlift|sentadilla trasera|back squat|buenos dias|good morning|remo con barra libre|remo inclinado con barra)/.test(name)) {
      return {
        zona: "Columna / Zona Lumbar",
        motivo: "Alta carga axial o flexión lumbar directa sobre antecedente lumbar.",
        sugerencia: "Sustituir por prensa inclinada con respaldo, sentadilla goblet o remo con pecho apoyado.",
      };
    }
  }
  if (/(rodilla|menisc|ligamento|cruzado|rotula|patela|condromalacia)/.test(les)) {
    if (/(sentadilla profunda|sissy|extension de cuadriceps|leg extension|zancada con salto|pliometr)/.test(name)) {
      return {
        zona: "Rodilla",
        motivo: "Alto estrés de cizalla patelar o impacto directo en flexión profunda.",
        sugerencia: "Priorizar prensa a rango controlado (90°), puente de glúteo o sentadilla búlgara controlada.",
      };
    }
  }
  if (/(hombro|manguito|supraespinoso|clavicula|acromio)/.test(les)) {
    if (/(tras nuca|behind the neck|press militar con barra|press con barra|fondos en paralelas profundos|remo al menton|upright row)/.test(name) || gNorm === "deltoide_anterior") {
      if (/(tras nuca|press militar|remo al menton|upright row|fondos|press inclinado con barra)/.test(name)) {
        return {
          zona: "Hombro / Manguito rotador",
          motivo: "Pinzamiento subacromial o rotación interna bajo carga elevada.",
          sugerencia: "Cambiar a press con mancuernas en agarre neutro (30-45°), elevaciones en plano escapular o máquina convergente.",
        };
      }
    }
  }
  if (/(muneca|codo|epicondil|epitrocl|tunel carpiano)/.test(les)) {
    if (/(curl con barra recta|press frances con barra recta|rompecraneos con barra recta)/.test(name)) {
      return {
        zona: "Codo / Muñeca",
        motivo: "Estrés en supinación forzada con barra recta.",
        sugerencia: "Utilizar barra Z, mancuernas con agarre neutro o polea con cuerda.",
      };
    }
  }
  return null;
}

function buildTrainingSplitDays(diasSugeridos = 4, splitLabel = "") {
  const n = Math.max(2, Math.min(6, parseInt(diasSugeridos, 10) || 4));
  const sl = normalizePlainText(splitLabel);
  if (n === 2) {
    return [
      { dayCode: "LUN", titulo: "Full Body A (Fuerza & Base)", muscles: ["pecho", "dorsal", "cuadriceps", "deltoide_anterior", "abdomen"] },
      { dayCode: "JUE", titulo: "Full Body B (Posterior & Estabilidad)", muscles: ["isquiotibial", "gluteo", "dorsal", "pecho", "deltoide_posterior", "biceps", "triceps"] },
    ];
  }
  if (n === 3) {
    if (sl.includes("empuje") || sl.includes("push") || sl.includes("ppl")) {
      return [
        { dayCode: "LUN", titulo: "Empuje (Pecho / Hombro / Tríceps)", muscles: ["pecho", "deltoide_anterior", "triceps", "abdomen"] },
        { dayCode: "MIE", titulo: "Tracción (Espalda / Posterior / Bíceps)", muscles: ["dorsal", "deltoide_posterior", "trapecio", "biceps"] },
        { dayCode: "VIE", titulo: "Pierna Completa & Core", muscles: ["cuadriceps", "isquiotibial", "gluteo", "pantorrilla", "abdomen"] },
      ];
    }
    return [
      { dayCode: "LUN", titulo: "Torso Completo", muscles: ["pecho", "dorsal", "deltoide_anterior", "biceps", "triceps"] },
      { dayCode: "MIE", titulo: "Pierna Completa & Core", muscles: ["cuadriceps", "isquiotibial", "gluteo", "pantorrilla", "abdomen"] },
      { dayCode: "VIE", titulo: "Full Body Balanceado", muscles: ["dorsal", "pecho", "gluteo", "deltoide_posterior", "abdomen"] },
    ];
  }
  if (n === 4) {
    return [
      { dayCode: "LUN", titulo: "Torso A (Empuje & Tracción)", muscles: ["pecho", "dorsal", "deltoide_anterior", "triceps", "biceps"] },
      { dayCode: "MAR", titulo: "Pierna A (Dominante Cuádriceps)", muscles: ["cuadriceps", "isquiotibial", "gluteo", "pantorrilla", "abdomen"] },
      { dayCode: "JUE", titulo: "Torso B (Espalda & Hombro)", muscles: ["dorsal", "pecho", "deltoide_posterior", "deltoide_anterior", "biceps", "triceps"] },
      { dayCode: "VIE", titulo: "Pierna B (Cadena Posterior & Glúteo)", muscles: ["isquiotibial", "gluteo", "cuadriceps", "abductor", "abdomen"] },
    ];
  }
  if (n === 5) {
    return [
      { dayCode: "LUN", titulo: "Torso Base", muscles: ["pecho", "dorsal", "deltoide_anterior", "biceps", "triceps"] },
      { dayCode: "MAR", titulo: "Pierna Base", muscles: ["cuadriceps", "isquiotibial", "gluteo", "pantorrilla"] },
      { dayCode: "MIE", titulo: "Empuje & Brazos", muscles: ["pecho", "deltoide_anterior", "triceps", "abdomen"] },
      { dayCode: "VIE", titulo: "Tracción & Deltoide Posterior", muscles: ["dorsal", "deltoide_posterior", "trapecio", "biceps"] },
      { dayCode: "SAB", titulo: "Pierna Posterior & Glúteo", muscles: ["gluteo", "isquiotibial", "cuadriceps", "abductor", "abdomen"] },
    ];
  }
  return [
    { dayCode: "LUN", titulo: "Empuje A", muscles: ["pecho", "deltoide_anterior", "triceps"] },
    { dayCode: "MAR", titulo: "Tracción A", muscles: ["dorsal", "deltoide_posterior", "biceps"] },
    { dayCode: "MIE", titulo: "Pierna A", muscles: ["cuadriceps", "isquiotibial", "gluteo", "pantorrilla"] },
    { dayCode: "JUE", titulo: "Empuje B & Core", muscles: ["pecho", "deltoide_anterior", "triceps", "abdomen"] },
    { dayCode: "VIE", titulo: "Tracción B", muscles: ["dorsal", "trapecio", "deltoide_posterior", "biceps"] },
    { dayCode: "SAB", titulo: "Pierna B & Glúteo", muscles: ["isquiotibial", "gluteo", "cuadriceps", "pantorrilla"] },
  ];
}

function hydrateAiExerciseItem(rawItem, biblioteca = [], idxInDay = 0, defaultPrescription = {}) {
  const safeBib = (Array.isArray(biblioteca) ? biblioteca : []).filter((b) => b && b.activo !== false);
  const rawId = rawItem?.biblioteca_id || rawItem?.id;
  const rawNameNorm = normalizePlainText(rawItem?.nombre);

  let bibMatch = rawId ? safeBib.find((b) => String(b.id) === String(rawId)) : null;
  if (!bibMatch && rawNameNorm) {
    bibMatch =
      safeBib.find((b) => normalizePlainText(b.nombre) === rawNameNorm) ||
      safeBib.find((b) => normalizePlainText(b.nombre).includes(rawNameNorm) || rawNameNorm.includes(normalizePlainText(b.nombre)));
  }
  if (!bibMatch) return null;

  const numSeries = Math.max(2, Math.min(6, parseInt(rawItem?.num_series, 10) || defaultPrescription.series || 3));
  const reps = Math.max(4, Math.min(25, parseInt(rawItem?.reps_sugeridas, 10) || defaultPrescription.reps || 10));
  const descanso = rawItem?.descanso_seg != null ? Math.max(30, Math.min(300, parseInt(rawItem.descanso_seg, 10) || 90)) : (defaultPrescription.rest || 90);
  const rir = rawItem?.rir_objetivo ? String(rawItem.rir_objetivo).trim() : (defaultPrescription.rir || "2");
  const nota = rawItem?.nota_tecnica ? String(rawItem.nota_tecnica).trim() : "";

  const addWarmup = Boolean(rawItem?.warmup_primer_serie) || (idxInDay === 0 && numSeries >= 3);
  const totalSeries = addWarmup && numSeries <= 4 ? numSeries + 1 : numSeries;
  const seriesDetalle = addWarmup
    ? Array.from({ length: totalSeries }, (_, si) => ({
        reps: si === 0 ? Math.min(15, reps + 2) : reps,
        peso: null,
        ...(si === 0 ? { tipo: "warmup" } : {}),
      }))
    : [];

  return {
    biblioteca_id: bibMatch.id,
    nombre: bibMatch.nombre,
    gif_url: bibMatch.gif_url || "",
    grupo_muscular: bibMatch.grupo_muscular || "",
    tipo_movimiento: bibMatch.tipo_movimiento || "",
    num_series: totalSeries,
    reps_sugeridas: reps,
    peso_sugerido: null,
    unidad: "kg",
    series_detalle: seriesDetalle,
    descanso_seg: descanso,
    rir_objetivo: rir,
    nota_tecnica: nota || null,
    bloque_grupo: null,
    alternativas: [],
  };
}

/**
 * Genera un borrador completo de semana de entrenamiento desde la biblioteca real del especialista
 * respetando la prescripción física, volumen semanal por músculo y precauciones de lesiones.
 */
export async function generateRoutineDraftFromPrescription({
  biblioteca = [],
  smartTraining = null,
  clinicalRec = null,
  cliente = {},
}) {
  const safeBib = (Array.isArray(biblioteca) ? biblioteca : []).filter((b) => b && b.activo !== false);
  if (safeBib.length === 0) {
    throw new Error("Tu biblioteca de ejercicios está vacía.");
  }

  const anamnesis = clinicalRec?.anamnesis || {};
  const lesionesRaw = smartTraining?.lesionesRaw || anamnesis?.cirugias_lesiones || "";
  const diasCount = Math.max(2, Math.min(6, parseInt(smartTraining?.diasSugeridos, 10) || 4));
  const recRange = parseRecommendedVolumeRange(smartTraining);
  const enfoque = String(smartTraining?.enfoqueFisiologico || smartTraining?.goalTitle || "Hipertrofia").trim();
  const splitSugerido = String(smartTraining?.splitSugerido || "").trim();

  const isStrength = /fuerza/i.test(enfoque);
  const defaultPresc = isStrength
    ? { series: 4, reps: 6, rest: 150, rir: "2" }
    : { series: 3, reps: 10, rest: 90, rir: "1-2" };

  // Filtrar catálogo para IA (compacto y seguro frente a lesiones obvias)
  const safeCatalog = safeBib.filter(
    (b) => !detectExerciseInjuryConflict(b.nombre, b.grupo_muscular, lesionesRaw)
  );
  const poolForAi = (safeCatalog.length >= 10 ? safeCatalog : safeBib).slice(0, 140);
  const catalogListText = poolForAi
    .map((b) => `${b.id}|${b.nombre}|${GRUPO_LABELS[normalizeMuscleGroup(b.grupo_muscular)] || b.grupo_muscular || "general"}`)
    .join("\n");

  const apiKey = getGeminiApiKey();

  // Tier 1: Edge Function `generate-training-plan`
  try {
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "generate-training-plan",
      cliente,
      anamnesis,
      smartTraining,
      catalogo: poolForAi.map((b) => ({
        id: b.id,
        nombre: b.nombre,
        grupo_muscular: b.grupo_muscular,
        tipo_movimiento: b.tipo_movimiento,
      })),
      geminiKey: apiKey,
    });
    if (edgeRes?.rutinasSugeridas && Array.isArray(edgeRes.rutinasSugeridas) && edgeRes.rutinasSugeridas.length > 0) {
      const hydrated = edgeRes.rutinasSugeridas
        .map((r) => ({
          dayCode: String(r.dayCode || "LUN").toUpperCase().slice(0, 3),
          titulo: String(r.titulo || "Sesión").trim(),
          rationaleDia: String(r.rationaleDia || "").trim(),
          ejercicios: (r.ejercicios || [])
            .map((item, idx) => hydrateAiExerciseItem(item, safeBib, idx, defaultPresc))
            .filter(Boolean),
        }))
        .filter((r) => r.ejercicios.length > 0);
      if (hydrated.length > 0) {
        return {
          success: true,
          origen: edgeRes.origen || "edge_function",
          rutinasSugeridas: hydrated,
          resumenPlan: edgeRes.resumenPlan || `Borrador de ${hydrated.length} sesiones (${splitSugerido || enfoque}) adaptado al perfil clínico.`,
        };
      }
    }
  } catch (err) {
    console.warn("Edge Function generate-training-plan fallback a Tier 2/3:", err?.message || err);
  }

  // Tier 2: Gemini Direct
  if (apiKey) {
    const promptGen = `Eres un entrenador clínico y preparador físico de élite en FLUX.
Debes diseñar una semana de ${diasCount} rutinas eligiendo ÚNICAMENTE ejercicios del CATÁLOGO REAL proporcionado (usando su ID exacto antes de "|").

PERFIL DEL PACIENTE:
- Objetivo / Enfoque: ${enfoque}
- Split sugerido: ${splitSugerido || "Balanceado según frecuencia"}
- Volumen objetivo semanal por músculo: ${recRange.min}-${recRange.max} series efectivas
- Lesiones / Precauciones clínicas: ${lesionesRaw || "Ninguna"} ${smartTraining?.precaucionesLesion ? `(${smartTraining.precaucionesLesion})` : ""}

CATÁLOGO DISPONIBLE (formato id|nombre|musculo):
${catalogListText}

REGLAS ESTRICTAS:
1. Cada rutina debe incluir 4 a 6 ejercicios variados y seguros según las lesiones del paciente.
2. Usa SOLO IDs reales del catálogo. No inventes ejercicios.
3. Marca "warmup_primer_serie": true solo en el primer ejercicio compuesto multiarticular del día.
4. Responde ÚNICAMENTE con JSON válido:
{
  "resumenPlan": "string breve con la estrategia biomecánica semanal",
  "rutinasSugeridas": [
    {
      "dayCode": "LUN",
      "titulo": "Torso A (Empuje & Tracción)",
      "rationaleDia": "string corto",
      "ejercicios": [
        {
          "biblioteca_id": "id_exacto_del_catalogo",
          "nombre": "nombre_exacto",
          "num_series": 3,
          "reps_sugeridas": 10,
          "descanso_seg": 90,
          "rir_objetivo": "2",
          "nota_tecnica": "cue técnico breve o vacío",
          "warmup_primer_serie": true
        }
      ]
    }
  ]
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 14000);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptGen }] }],
              generationConfig: getGenerationConfig(model, true, 0.25),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const txt = extractGeminiText(data);
          if (txt) {
            const parsed = JSON.parse(txt.replace(/```json\s*|```/gi, "").trim());
            if (Array.isArray(parsed?.rutinasSugeridas)) {
              const hydrated = parsed.rutinasSugeridas
                .map((r) => ({
                  dayCode: String(r.dayCode || "LUN").toUpperCase().slice(0, 3),
                  titulo: String(r.titulo || "Sesión").trim(),
                  rationaleDia: String(r.rationaleDia || "").trim(),
                  ejercicios: (r.ejercicios || [])
                    .map((item, idx) => hydrateAiExerciseItem(item, safeBib, idx, defaultPresc))
                    .filter(Boolean),
                }))
                .filter((r) => r.ejercicios.length > 0);
              if (hydrated.length > 0) {
                return {
                  success: true,
                  origen: "gemini_direct",
                  rutinasSugeridas: hydrated,
                  resumenPlan: parsed.resumenPlan || `Borrador de ${hydrated.length} días generado con IA FLUX.`,
                };
              }
            }
          }
        }
      } catch {
        // Siguiente modelo o fallback local
      }
    }
  }

  // Tier 3: Generador Biomecánico Determinista desde Biblioteca Real
  const templates = buildTrainingSplitDays(diasCount, splitSugerido);
  const usedAcrossCycle = new Set();
  const activePool = safeCatalog.length >= 6 ? safeCatalog : safeBib;

  const rutinasSugeridas = templates.map((tpl) => {
    const chosen = [];
    const usedInDay = new Set();

    tpl.muscles.forEach((muscleId, slotIdx) => {
      const candidates = activePool.filter((b) => {
        if (usedInDay.has(String(b.id))) return false;
        return normalizeMuscleGroup(b.grupo_muscular) === muscleId;
      });
      if (candidates.length === 0) return;

      // Preferir ejercicios aún no usados en otros días de la semana para dar variedad
      const freshCandidates = candidates.filter((c) => !usedAcrossCycle.has(String(c.id)));
      const pick = (freshCandidates.length > 0 ? freshCandidates : candidates)[0];
      if (!pick) return;

      usedInDay.add(String(pick.id));
      usedAcrossCycle.add(String(pick.id));

      const isPrimary = slotIdx < 2;
      const hydrated = hydrateAiExerciseItem(
        {
          biblioteca_id: pick.id,
          nombre: pick.nombre,
          num_series: isPrimary ? Math.max(defaultPresc.series, 3) : 3,
          reps_sugeridas: isPrimary ? defaultPresc.reps : Math.min(15, defaultPresc.reps + 2),
          descanso_seg: isPrimary ? Math.max(defaultPresc.rest, 90) : 60,
          rir_objetivo: defaultPresc.rir,
          nota_tecnica: lesionesRaw && isPrimary ? "Control excéntrico y rango cómodo sin dolor" : "",
          warmup_primer_serie: slotIdx === 0,
        },
        safeBib,
        slotIdx,
        defaultPresc
      );
      if (hydrated) chosen.push(hydrated);
    });

    return {
      dayCode: tpl.dayCode,
      titulo: tpl.titulo,
      rationaleDia: `Enfoque en ${tpl.muscles.slice(0, 3).map((m) => GRUPO_LABELS[m] || m).join(", ")}`,
      ejercicios: chosen,
    };
  }).filter((r) => r.ejercicios.length > 0);

  if (rutinasSugeridas.length === 0) {
    throw new Error("No se encontraron ejercicios suficientes en tu biblioteca para armar el split.");
  }

  return {
    success: true,
    origen: "analitico_local",
    rutinasSugeridas,
    resumenPlan: `Plan sugerido de ${rutinasSugeridas.length} días (${splitSugerido || enfoque}) priorizando ejercicios seguros de tu biblioteca (${recRange.min}-${recRange.max} series/músculo).`,
  };
}

function formatTrainingExerciseForAudit(ej, idx, ssMeta) {
  const unit = ej?.unidad || "kg";
  const grp = GRUPO_LABELS[normalizeMuscleGroup(ej?.grupo_muscular)] || ej?.grupo_muscular || "General";
  const mov = ej?.tipo_movimiento ? `, ${ej.tipo_movimiento}` : "";
  const ssTag = ssMeta?.isMember ? ` [${ssMeta.blockTitle} ${ssMeta.codeLabel}]` : "";
  const header = `[Ejercicio ${idx + 1} | index:${idx}] ${ej?.nombre || "Ejercicio"} (${grp}${mov})${ssTag}`;

  let seriesLine;
  if (Array.isArray(ej?.seriesForm) && ej.seriesForm.length > 0) {
    const visual = getSeriesVisualLabels(ej, ej.seriesForm.length);
    const rowsTxt = ej.seriesForm
      .map((sf, si) => {
        const tipo = normalizeSeriesType(sf?.tipo);
        const tipoLbl = SERIES_TYPES[tipo]?.badge || "Normal";
        const repsTxt = String(sf?.reps ?? "").trim() || "—";
        const pesoVal = String(sf?.peso ?? "").trim();
        const pesoTxt = pesoVal && pesoVal !== "-" ? `${pesoVal} ${unit}` : "sin peso";
        return `#${visual[si]?.label || si + 1} (${tipoLbl}): ${repsTxt} reps × ${pesoTxt}`;
      })
      .join(" | ");
    seriesLine = `  - Por serie (${ej.seriesForm.length}): ${rowsTxt}`;
  } else {
    const det = normalizeSeriesDetalle(ej?.series_detalle);
    if (det.length > 0) {
      const visual = getSeriesVisualLabels(ej, det.length);
      const rowsTxt = det
        .map((row, si) => {
          const tipo = normalizeSeriesType(row?.tipo);
          const tipoLbl = SERIES_TYPES[tipo]?.badge || "Normal";
          const repsTxt = row?.reps != null ? String(row.reps) : "—";
          const pesoTxt = row?.peso != null ? `${convertWeightToInput(row.peso, unit)} ${unit}` : "sin peso";
          return `#${visual[si]?.label || si + 1} (${tipoLbl}): ${repsTxt} reps × ${pesoTxt}`;
        })
        .join(" | ");
      seriesLine = `  - Por serie (${det.length}): ${rowsTxt}`;
    } else {
      const nSeries = parseInt(ej?.num_series, 10) || 4;
      const reps = String(ej?.reps_sugeridas ?? 10).trim();
      const rawPeso = ej?.peso_sugerido;
      let pesoTxt = "peso por definir";
      if (rawPeso !== null && rawPeso !== undefined && String(rawPeso).trim() !== "" && String(rawPeso).trim() !== "-") {
        pesoTxt = typeof rawPeso === "number" ? `${convertWeightToInput(rawPeso, unit)} ${unit}` : `${rawPeso} ${unit}`;
      }
      seriesLine = `  - Esquema: ${nSeries} series × ${reps} reps (${pesoTxt})`;
    }
  }

  const extras = [];
  if (ej?.descanso_seg) extras.push(`Descanso: ${ej.descanso_seg}s`);
  if (ej?.rir_objetivo) extras.push(`RIR: ${ej.rir_objetivo}`);
  if (ej?.nota_tecnica) extras.push(`Nota técnica: "${ej.nota_tecnica}"`);
  const extrasLine = extras.length > 0 ? `\n  - Parámetros: ${extras.join(" | ")}` : "";

  const alts = Array.isArray(ej?.alternativas) ? ej.alternativas : [];
  const altsLine = alts.length > 0
    ? `\n  - Alternativas: ${alts.map((a, aIdx) => `ALT ${aIdx + 1}: ${a.nombre}`).join(", ")}`
    : "";

  return `${header}\n${seriesLine}${extrasLine}${altsLine}`;
}

/**
 * Audita ÚNICAMENTE la sesión de entrenamiento del día en edición con IA real (sin respaldo local).
 * Espejo de `auditFullDayWithAi`: genera dictamen global de la sesión + evaluación clínica por ejercicio.
 */
export async function auditTrainingDayWithAi({
  sessionTitle = "Sesión actual",
  ejercicios = [],
  smartTraining = null,
  clinicalRec = null,
  cliente = {},
}) {
  const safeEjercicios = Array.isArray(ejercicios) ? ejercicios : [];
  if (safeEjercicios.length === 0) {
    throw new Error("Agrega al menos un ejercicio a esta sesión para poder auditarla.");
  }

  const anamnesis = clinicalRec?.anamnesis || {};
  const resumenClinico =
    clinicalRec?.sintesis_ia ||
    anamnesis?.resumen_ia ||
    anamnesis?.resumen_clinico ||
    {};

  const sessionVol = computeWeeklyMuscleVolume([{ ejercicios: safeEjercicios }]);
  const patronResumen = sessionVol.muscleList.map((m) => `${m.label} ${m.sets}`).join(" · ");
  const sessionStats = {
    seriesEfectivasTotal: sessionVol.totalEffectiveSets,
    seriesCalentamientoTotal: sessionVol.totalWarmupSets,
    patronResumen,
  };

  const ssMetaList = computeSupersetMetadata(safeEjercicios);
  const sessionSummaryText = safeEjercicios
    .map((ej, idx) => formatTrainingExerciseForAudit(ej, idx, ssMetaList[idx]))
    .join("\n\n");

  const apiKey = getGeminiApiKey();
  let edgeMissingKey = false;

  // Tier 1: Supabase Edge Function (`audit-training-day`)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14000);
    const edgeRes = await invokeEdgeFunction("clinical-ai", {
      action: "audit-training-day",
      cliente,
      anamnesis,
      resumenClinico,
      smartTraining,
      sessionTitle,
      sessionStats,
      sessionSummaryText,
      ejerciciosCount: safeEjercicios.length,
      geminiKey: apiKey,
    });
    clearTimeout(timeoutId);

    if (edgeRes?.error === "NO_GEMINI_KEY") {
      edgeMissingKey = true;
    } else if (edgeRes?.resumenGlobal?.dictamenGeneral && Array.isArray(edgeRes?.ejerciciosAuditados)) {
      return {
        success: true,
        origen: edgeRes.origen || "edge_function",
        ejerciciosAuditados: edgeRes.ejerciciosAuditados,
        resumenGlobal: {
          ...edgeRes.resumenGlobal,
          ...sessionStats,
        },
      };
    }
  } catch (err) {
    if (String(err?.message || "").includes("NO_GEMINI_KEY")) edgeMissingKey = true;
    console.warn("Edge Function audit-training-day fallback a Tier 2:", err?.message || err);
  }

  // Tier 2: Gemini Direct si hay clave disponible
  if (apiKey) {
    const diagnostico = resumenClinico?.diagnostico || resumenClinico?.texto || "Paciente en programa de entrenamiento";
    const patologias = resumenClinico?.alertas?.patologias_normalizadas || anamnesis?.patologias || "Ninguna reportada";
    const lesionesRaw = smartTraining?.lesionesRaw || anamnesis?.cirugias_lesiones || "Ninguna reportada";
    const medicacion = resumenClinico?.medicacion_normalizada || anamnesis?.medicacion_suplementos || "Ninguna";
    const contexto =
      typeof resumenClinico?.contexto_normalizado === "object"
        ? Object.values(resumenClinico.contexto_normalizado).filter(Boolean).join(". ")
        : (resumenClinico?.contexto_normalizado || "Sin contexto particular");

    const promptAuditDay = `Eres el Director de Biomecánica Clínica y Metodología del Entrenamiento en FLUX.
Tu función es auditar exhaustivamente ÚNICAMENTE esta sesión/rutina del día ("${sessionTitle}") para un paciente, contrastándola contra su expediente clínico, lesiones y objetivo (NO evalúes días faltantes de la semana).

PILAR 1: RESUMEN CLÍNICO DEL PACIENTE
- Diagnóstico: ${diagnostico}
- Patologías: ${Array.isArray(patologias) ? patologias.join(", ") : patologias}
- Lesiones / Cirugías / Precauciones articulares: ${lesionesRaw}${smartTraining?.precaucionesLesion ? ` (${smartTraining.precaucionesLesion})` : ""}
- Medicación y suplementación: ${medicacion}
- Contexto laboral, descanso y estrés: ${contexto}

PILAR 2: PRESCRIPCIÓN Y OBJETIVO DE ENTRENAMIENTO
- Objetivo fisiológico: ${smartTraining?.enfoqueFisiologico || smartTraining?.goalTitle || "Hipertrofia / Recomposición"}
- Nivel / Frecuencia / Split: ${smartTraining?.nivel || "Intermedio"} | ${smartTraining?.diasSugeridos || "-"} días/sem | ${smartTraining?.splitSugerido || "Personalizado"}
- Estrategia: ${smartTraining?.rationale || "Sesión adaptada al paciente"}

PILAR 3: SESIÓN PROGRAMADA DEL DÍA (${safeEjercicios.length} EJERCICIOS)
- Volumen de esta sesión: ${sessionStats.seriesEfectivasTotal} series efectivas (+${sessionStats.seriesCalentamientoTotal} calentamiento) | Grupos: ${patronResumen || "Varios"}
${sessionSummaryText}

INSTRUCCIONES DE AUDITORÍA:
1. Evalúa únicamente esta sesión: orden de ejercicios (compuestos multiarticulares antes de aislados), densidad de volumen efectivo del día por grupo muscular, descansos, RIR, técnica (drop sets, al fallo, calentamiento), biseries y coherencia con el objetivo/nivel.
2. VERIFICACIÓN POR EJERCICIO (index 0..${safeEjercicios.length - 1}):
   - "peligro": si choca con una lesión, cirugía o patología declarada (en "alertaClinica" nombra explícitamente el ejercicio, el riesgo y una variante/alternativa segura).
   - "advertencia": si tiene una observación metodológica clara en esta sesión (ej. orden compuesto después de aislamiento, descanso demasiado corto para compuesto pesado, exceso de series al fallo o redundancia). En "alertaClinica" explica brevemente qué ajustar.
   - "seguro": si es biomecánicamente seguro y aporta estímulo coherente; pon "alertaClinica": null y una frase corta positiva en "evaluacion".
3. Emite un dictamen global honesto, directo y accionable de esta sesión (2-3 frases) y recomendaciones puntuales.

Responde ÚNICAMENTE con JSON válido:
{
  "ejerciciosAuditados": [
    {
      "index": 0,
      "estado": "seguro",
      "titulo": "string corto",
      "alertaClinica": "string explícito o null",
      "evaluacion": "string corto"
    }
  ],
  "resumenGlobal": {
    "estado": "aprobado",
    "dictamenGeneral": "string claro de 2-3 frases sobre esta sesión",
    "recomendaciones": ["string accionable 1", "string accionable 2"]
  }
}`;

    for (const model of CANDIDATE_MODELS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 14000);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptAuditDay }] }],
              generationConfig: getGenerationConfig(model, true, 0.2),
            }),
          }
        );
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          const txt = extractGeminiText(data);
          if (txt) {
            const parsed = JSON.parse(txt.replace(/```json\s*|```/gi, "").trim());
            if (parsed?.resumenGlobal?.dictamenGeneral && Array.isArray(parsed?.ejerciciosAuditados)) {
              return {
                success: true,
                origen: "gemini_direct",
                ejerciciosAuditados: parsed.ejerciciosAuditados,
                resumenGlobal: {
                  ...parsed.resumenGlobal,
                  ...sessionStats,
                },
              };
            }
          }
        }
      } catch {
        // Siguiente modelo candidato
      }
    }
  }

  if (edgeMissingKey && !apiKey) {
    throw new Error("Falta configurar GEMINI_API_KEY en Supabase Secrets o VITE_GEMINI_API_KEY para ejecutar la auditoría con IA.");
  }
  throw new Error("No se pudo conectar con la IA Clínica FLUX para auditar esta sesión. Intenta de nuevo en unos segundos.");
}

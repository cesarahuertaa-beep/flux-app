import { useState, useEffect, useRef, Suspense } from "react";
import { AppLayout } from "../components/ui/AppLayout";
import { dbPeek, dbGet, dbGetFresh, dbUpsert, dbDel, invalidateCache, updateQueryCache, getPendingMutations } from "../lib/supabase";
import { useBackButton } from "../lib/backButtonHandler";
import { getAll } from "../lib/offlineQueue";
import { useBrand } from "../components/BrandContext";
import { getCurrentCycleWeekInfo, getCycleServices } from "../utils/helpers";
import { fetchClientExerciseHistoryData } from "../utils/routineHelpers";
import BloqueadoPaciente from "../components/BloqueadoPaciente";
import { UtensilsCrossed, Dumbbell, User, CalendarDays, Camera, ShoppingBag, MapPin, Trophy, Activity, ClipboardList, X, Home } from "lucide-react";
import { enrichMetrica, linkMetricasToCiclos } from "../lib/bodyComposition";
import { extractCycleStepGoal, normalizeStepGoal } from "../lib/steps";
import { ListSkeleton } from "../components/ui/Skeleton";

import { peekClinicalRecord, fetchClinicalRecord } from "../lib/clinicalRecord";
import { canSwitchRoles } from "../lib/authRoles";
import { lazyWithRetry as lazyRetry } from "../lib/chunkRecovery";

const CitasCliente = lazyRetry(() => import("../components/CitasCliente").then((m) => ({ default: m.CitasCliente })));
const InicioAtleta = lazyRetry(() => import("../components/cliente/InicioAtleta"));
const Nutrition = lazyRetry(() => import("../components/cliente/Nutrition"));
const Training = lazyRetry(() => import("../components/cliente/Training"));
const Progreso = lazyRetry(() => import("../components/cliente/Progreso"));
const Pasos = lazyRetry(() => import("../components/cliente/Pasos"));
const UserProfile = lazyRetry(() => import("../components/UserProfile"));
const PerfilNutriologo = lazyRetry(() => import("../components/admin/PerfilNutriologo"));
const NuevoExpedienteForms = lazyRetry(() => import("../components/clinical/NuevoExpedienteForms"));

// dbUpsert ya guarda offline (cola + copia local) y envía al volver la conexión con retorno mínimo para máxima velocidad
const offlineAwareUpsert = async (records) => {
  const recordsClean = (Array.isArray(records) ? records : [records]).map((r) => ({
    ...r,
    variante_id: r.variante_id || "original",
  }));

  try {
    return await dbUpsert(
      "progreso?on_conflict=ejercicio_id,cliente_id,semana,serie,tipo,variante_id",
      recordsClean,
      { headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }
    );
  } catch (err) {
    const errStr = String(err?.message || err || "");
    if (
      errStr.includes("57014") ||
      errStr.includes("statement timeout") ||
      errStr.includes("on_conflict") ||
      errStr.includes("constraint")
    ) {
      // Fallback al índice único base de 5 columnas
      return await dbUpsert(
        "progreso?on_conflict=ejercicio_id,cliente_id,semana,serie,tipo",
        recordsClean,
        { headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }
      );
    }
    throw err;
  }
};

const offlineAwareNutriUpsert = (records) =>
  dbUpsert("nutricion_progreso?on_conflict=cliente_id,dia_id,semana", records, {
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
  });

const resolveActiveStepGoal = (ciclosList, rawMetricasList) => {
  const cs = Array.isArray(ciclosList) ? ciclosList : [];
  const activeCycle = cs.find((c) => c.activo) || cs[0] || null;
  const rawMets = Array.isArray(rawMetricasList) ? rawMetricasList : [];
  const enriched = rawMets.map((m) => enrichMetrica(m));
  const linked = linkMetricasToCiclos(enriched, cs);

  const sortLatestFirst = (arr) =>
    [...arr].sort((a, b) => {
      const getT = (m) => {
        const f = m?.fecha ? `${String(m.fecha).split("T")[0]}T12:00:00` : m?.created_at;
        const t = new Date(f || 0).getTime();
        return Number.isNaN(t) ? 0 : t;
      };
      const diff = getT(b) - getT(a);
      if (diff !== 0) return diff;
      return new Date(b?.created_at || 0).getTime() - new Date(a?.created_at || 0).getTime();
    });

  if (activeCycle?.id) {
    const forCycle = sortLatestFirst(linked.filter((m) => String(m?.ciclo_id) === String(activeCycle.id)));
    if (forCycle.length > 0) {
      const evalGoal = normalizeStepGoal(forCycle[0]?.eval_meta_pasos);
      if (evalGoal) return evalGoal;
    }
    return extractCycleStepGoal(activeCycle);
  }

  if (cs.length === 0 && linked.length > 0) {
    const latest = sortLatestFirst(linked)[0];
    return normalizeStepGoal(latest?.eval_meta_pasos);
  }
  return null;
};

export default function ClienteView({
  session,
  onLogout,
  isAtletaMode,
  onBackToAdmin,
  onChangeRole,
  onRolesUpdated,
  multiRoles,
  isEmbedded,
  embeddedTab,
  isEmbeddedVisible = true,
  isCivilHost = false,
  progresoReq: externalProgresoReq = null,
  allowedProgresoViews = null,
  onNavigateExternalTab = null,
}) {
  const { data: cliente } = session;
  const brand = useBrand();

  useBackButton(isAtletaMode && typeof onBackToAdmin === "function", onBackToAdmin, 5);
  
  const [tabState, setTab] = useState(() => {
    const saved = sessionStorage.getItem("flux_cliente_tab");
    if (saved === "pasos") return "progreso";
    return saved ? saved : "inicio";
  });

  const [internalProgresoReq, setInternalProgresoReq] = useState(() => {
    const saved = sessionStorage.getItem("flux_cliente_tab");
    return saved === "pasos" ? { view: "actividad", nonce: 1 } : { view: "metricas", nonce: 0 };
  });

  const tab = isEmbedded ? embeddedTab : tabState;
  const prevTabRef = useRef("inicio");
  useEffect(() => {
    if (tab && tab !== "perfil") {
      prevTabRef.current = tab;
    }
  }, [tab]);

  useBackButton(!isEmbedded && tab === "perfil", () => {
    setTab(prevTabRef.current || "inicio");
  }, 5);

  const [visitedTabs, setVisitedTabs] = useState(() => new Set([tab]));

  useEffect(() => {
    if (tab) {
      if (!isEmbedded) {
        sessionStorage.setItem("flux_cliente_tab", tab);
      }
      setVisitedTabs(prev => {
        if (prev.has(tab)) return prev;
        const next = new Set(prev);
        next.add(tab);
        return next;
      });
    }
  }, [tab, isEmbedded]);

  useEffect(() => {
    if (isEmbedded) return;
    const onNavigateTab = (e) => {
      const nextTab = e?.detail?.tab;
      const nextView = e?.detail?.view;
      if (!nextTab) return;
      if (nextTab === "pasos" || nextTab === "actividad") {
        setInternalProgresoReq((prev) => ({ view: "actividad", nonce: (prev?.nonce || 0) + 1 }));
        setTab("progreso");
        return;
      }
      if (nextTab === "progreso" && nextView) {
        setInternalProgresoReq((prev) => ({ view: nextView, nonce: (prev?.nonce || 0) + 1 }));
      }
      setTab(nextTab);
    };
    window.addEventListener("flux:navigate-tab", onNavigateTab);
    return () => window.removeEventListener("flux:navigate-tab", onNavigateTab);
  }, [isEmbedded]);

  // Precargar pasivamente en segundo plano los módulos de las pestañas del atleta tras el primer pintado
  // para que el cambio de pestañas (y el uso en sótanos/gimnasios sin señal) sea en 0 ms
  useEffect(() => {
    const t = setTimeout(() => {
      import("../components/cliente/InicioAtleta").catch(() => {});
      import("../components/cliente/Nutrition").catch(() => {});
      import("../components/cliente/Training").catch(() => {});
      import("../components/cliente/Progreso").catch(() => {});
      import("../components/cliente/Pasos").catch(() => {});
      import("../components/CitasCliente").catch(() => {});
      import("../components/UserProfile").catch(() => {});
    }, 900);
    return () => clearTimeout(t);
  }, []);

  const _peekCiclosAll = cliente?.id ? dbPeek(`ciclos?cliente_id=eq.${cliente.id}&order=created_at.desc`) : null;
  const _peekCiclos = cliente?.id ? dbPeek(`ciclos?cliente_id=eq.${cliente.id}&activo=eq.true&limit=1`) : null;
  const _peekCiclo = Array.isArray(_peekCiclosAll)
    ? (_peekCiclosAll.find(c => c.activo) || _peekCiclosAll[0] || null)
    : (Array.isArray(_peekCiclos) && _peekCiclos.length ? _peekCiclos[0] : null);
  const _peekCicloFilter = _peekCiclo ? `ciclo_id=eq.${_peekCiclo.id}` : `ciclo_id=is.null`;
  const _peekNs = cliente?.id ? dbPeek(`nutricion?cliente_id=eq.${cliente.id}&${_peekCicloFilter}`) : null;
  const _peekNutri = Array.isArray(_peekNs) && _peekNs.length ? _peekNs[0] : null;
  const _peekDs = _peekNutri ? dbPeek(`nutricion_dias?nutricion_id=eq.${_peekNutri.id}&select=*,comidas(*)&order=orden.asc`) : null;
  const _peekRs = cliente?.id ? dbPeek(`rutinas?cliente_id=eq.${cliente.id}&${_peekCicloFilter}&select=*,ejercicios(*)&order=orden.asc`) : null;

  const [nutri, setNutri] = useState(() => _peekNutri);
  const [dias, setDias] = useState(() =>
    Array.isArray(_peekDs)
      ? _peekDs.map(d => ({ ...d, comidas: (d.comidas || []).sort((a, b) => a.orden - b.orden) }))
      : []
  );
  const [rutinas, setRutinas] = useState(() =>
    Array.isArray(_peekRs)
      ? _peekRs.map(r => ({ ...r, ejercicios: (r.ejercicios || []).filter(e => e?.activo !== false).sort((a, b) => a.orden - b.orden) }))
      : []
  );
  const [progreso, setProgreso] = useState(() => {
    if (!cliente?.id) return {};
    const rs = Array.isArray(_peekRs) ? _peekRs : [];
    const allIds = rs.flatMap(r => (r.ejercicios || []).map(e => e.id));
    const peeked = (allIds.length > 0 ? dbPeek(`progreso?cliente_id=eq.${cliente.id}&ejercicio_id=in.(${allIds.join(",")})&limit=3000`) : null) ||
                   dbPeek(`progreso?cliente_id=eq.${cliente.id}&limit=3000`);
    if (Array.isArray(peeked) && peeked.length > 0) {
      const pm = {};
      peeked.forEach(p => {
        pm[`${p.ejercicio_id}-${p.semana}-${p.serie}-${p.tipo}-${p.variante_id || 'original'}`] = p.valor;
      });
      return pm;
    }
    return {};
  });
  const [nutriProgreso, setNutriProgreso] = useState(() => {
    const npRows = cliente?.id ? dbPeek(`nutricion_progreso?cliente_id=eq.${cliente.id}&limit=1000`) : null;
    if (!Array.isArray(npRows)) return {};
    const npMap = {};
    npRows.forEach(r => {
      if (r?.dia_id && r?.semana != null) npMap[`${r.dia_id}-${r.semana}`] = r;
    });
    return npMap;
  });
  const [loading, setLoading] = useState(() => !(_peekCiclos !== null || _peekRs !== null || _peekNs !== null));
  const hasLoadedRef = useRef(_peekCiclos !== null || _peekRs !== null || _peekNs !== null);
  const [cicloActivo, setCicloActivo] = useState(() => _peekCiclo);
  const [cicloLoaded, setCicloLoaded] = useState(() => _peekCiclosAll !== null || _peekCiclos !== null);
  const [historicalBest1RMMap, setHistoricalBest1RMMap] = useState({});
  const [finalizedSessions, setFinalizedSessions] = useState(() => {
    const out = {};
    try {
      const localRaw = cliente?.id ? localStorage.getItem(`flux_rutina_sesiones_${cliente.id}`) : null;
      if (localRaw) Object.assign(out, JSON.parse(localRaw));
    } catch {}
    const peekSes = cliente?.id ? dbPeek(`rutina_sesiones?cliente_id=eq.${cliente.id}&limit=500`) : null;
    if (Array.isArray(peekSes)) {
      peekSes.forEach((s) => {
        if (s?.rutina_id && s?.semana != null) out[`${s.rutina_id}-${s.semana}`] = s;
      });
    }
    return out;
  });
  const [syncStatus, setSyncStatus] = useState("synced");
  const [nutriologoBloqueado, setNutriologoBloqueado] = useState(false);
  const [ultimoPeso, setUltimoPeso] = useState(() => {
    const met = cliente?.id
      ? dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc,created_at.desc&limit=20`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc,created_at.desc&limit=5`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc&limit=1`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc`)
      : null;
    const withPeso = Array.isArray(met) ? met.find((m) => parseFloat(m?.peso) > 0) : null;
    return withPeso ? parseFloat(withPeso.peso) : null;
  });
  const [ultimaEstatura, setUltimaEstatura] = useState(() => {
    const met = cliente?.id
      ? dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc,created_at.desc&limit=20`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc,created_at.desc&limit=5`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc&limit=1`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc`)
      : null;
    if (Array.isArray(met)) {
      for (const m of met) {
        const h = parseFloat(enrichMetrica(m)?.estatura);
        if (h > 0) return h;
      }
    }
    const rec = cliente?.id ? peekClinicalRecord(cliente.id) : null;
    const hRec = parseFloat(rec?.anamnesis?.estatura);
    return hRec > 0 ? hRec : null;
  });
  const [metaPasos, setMetaPasos] = useState(() => {
    const cs = cliente?.id ? dbPeek(`ciclos?cliente_id=eq.${cliente.id}&order=created_at.desc`) : null;
    const met = cliente?.id
      ? dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc,created_at.desc&limit=20`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc,created_at.desc&limit=5`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc&limit=1`) ||
        dbPeek(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc`)
      : null;
    return resolveActiveStepGoal(cs, met);
  });

  const [clinicalRec, setClinicalRec] = useState(() =>
    cliente?.id ? peekClinicalRecord(cliente.id) : null
  );
  const [showIntakeForms, setShowIntakeForms] = useState(false);

  useBackButton(showIntakeForms, () => setShowIntakeForms(false), 60);

  const loadData = async ({ silent = false, forceFresh = false } = {}) => {
    if (!silent && !hasLoadedRef.current) {
      setLoading(true);
    }
    const fetcher = forceFresh ? dbGetFresh : dbGet;
    try {
      if (cliente?.id) {
        fetchClinicalRecord(cliente.id).then((rec) => {
          if (rec) setClinicalRec(rec);
        }).catch(() => {});
      }

      if (!isEmbedded && cliente?.nutriologo_id) {
        const nutriProfile = await fetcher(`profiles?id=eq.${cliente.nutriologo_id}&select=bloqueado`);
        if (nutriProfile && nutriProfile[0]?.bloqueado) {
          setNutriologoBloqueado(true);
          setLoading(false);
          return;
        }
      }

      // Consultas paralelas iniciales
      const [cs, met, npRows] = await Promise.all([
        fetcher(`ciclos?cliente_id=eq.${cliente.id}&order=created_at.desc`).catch(() => []),
        fetcher(`metricas_progreso?cliente_id=eq.${cliente.id}&order=fecha.desc,created_at.desc&limit=20`).catch(() => []),
        fetcher(`nutricion_progreso?cliente_id=eq.${cliente.id}&limit=1000`).catch(() => [])
      ]);

      const ciclo = (cs || []).find(c => c.activo) || (cs || [])[0] || null;
      setCicloActivo(ciclo);
      setCicloLoaded(true);

      const metList = Array.isArray(met) ? met : [];
      const latestWithPeso = metList.find((m) => parseFloat(m?.peso) > 0);
      if (latestWithPeso?.peso) {
        setUltimoPeso(parseFloat(latestWithPeso.peso));
      }
      let resolvedEstatura = null;
      for (const m of metList) {
        const h = parseFloat(enrichMetrica(m)?.estatura);
        if (h > 0) {
          resolvedEstatura = h;
          break;
        }
      }
      if (!resolvedEstatura) {
        const rec = peekClinicalRecord(cliente.id);
        const hRec = parseFloat(rec?.anamnesis?.estatura);
        if (hRec > 0) resolvedEstatura = hRec;
      }
      if (resolvedEstatura) {
        setUltimaEstatura(resolvedEstatura);
      }
      setMetaPasos(resolveActiveStepGoal(cs, metList));

      if (Array.isArray(npRows)) {
        const npMap = {};
        npRows.forEach(r => {
          if (r?.dia_id && r?.semana != null) {
            npMap[`${r.dia_id}-${r.semana}`] = r;
          }
        });
        setNutriProgreso(npMap);
      }

      const cicloFilter = ciclo ? `ciclo_id=eq.${ciclo.id}` : `ciclo_id=is.null`;

      // Consultas paralelas de nutrición y rutinas
      const [ns, rs] = await Promise.all([
        fetcher(`nutricion?cliente_id=eq.${cliente.id}&${cicloFilter}`).catch(() => []),
        fetcher(`rutinas?cliente_id=eq.${cliente.id}&${cicloFilter}&select=*,ejercicios(*)&order=orden.asc`).catch(() => [])
      ]);

      if (ns && ns.length) {
        setNutri(ns[0]);
        const ds = await fetcher(`nutricion_dias?nutricion_id=eq.${ns[0].id}&select=*,comidas(*)&order=orden.asc`).catch(() => []);
        if (ds) {
          setDias(ds.map(d => ({ 
            ...d, 
            comidas: (d.comidas || []).sort((a, b) => a.orden - b.orden) 
          })));
        }
      } else {
        setNutri(null);
        setDias([]);
      }

      const rawRs = Array.isArray(rs) ? rs : [];
      const rsFull = await Promise.all(rawRs.map(async (r) => {
        let ejs = (r.ejercicios || []).filter(e => e?.activo !== false).sort((a, b) => (a.orden || 0) - (b.orden || 0));
        if (ejs.length === 0) {
          const directEjs = await fetcher(`ejercicios?rutina_id=eq.${r.id}&order=orden.asc`).catch(() => []);
          if (Array.isArray(directEjs) && directEjs.length > 0) {
            ejs = directEjs.filter(e => e?.activo !== false).sort((a, b) => (a.orden || 0) - (b.orden || 0));
          }
        }
        return { ...r, ejercicios: ejs };
      }));

      setRutinas(prev => {
        const tempRutinas = prev.filter(p => String(p.id).startsWith("temp_") && !rsFull.some(m => m.nombre === p.nombre));
        return [...rsFull, ...tempRutinas];
      });

      // Cargar historial transversal de rutinas, progreso completo y sesiones finalizadas
      const [historyRes, sesRows] = await Promise.all([
        fetchClientExerciseHistoryData(fetcher, cliente.id, { excludeCicloId: ciclo?.id || null }).catch(() => ({ best1RMByKey: {}, progRows: [] })),
        fetcher(`rutina_sesiones?cliente_id=eq.${cliente.id}&limit=500`).catch(() => null),
      ]);

      let progressRows = Array.isArray(historyRes?.progRows) ? historyRes.progRows : [];
      if (progressRows.length === 0) {
        const allIds = rsFull.flatMap(r => (r.ejercicios || []).map(e => e.id));
        if (allIds.length > 0) {
          progressRows = await fetcher(`progreso?cliente_id=eq.${cliente.id}&ejercicio_id=in.(${allIds.join(",")})&limit=3000`).catch(() => []);
        }
      }

      setHistoricalBest1RMMap(historyRes?.best1RMByKey || {});

      if (Array.isArray(sesRows)) {
        const sesMap = {};
        sesRows.forEach((s) => {
          if (s?.rutina_id && s?.semana != null) {
            sesMap[`${s.rutina_id}-${s.semana}`] = s;
          }
        });
        setFinalizedSessions((prev) => {
          const merged = { ...prev, ...sesMap };
          try {
            localStorage.setItem(`flux_rutina_sesiones_${cliente.id}`, JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }

      if (progressRows && Array.isArray(progressRows)) {
        const pm = {};
        progressRows.forEach(p => {
          pm[`${p.ejercicio_id}-${p.semana}-${p.serie}-${p.tipo}-${p.variante_id || 'original'}`] = p.valor;
        });

        try {
          const pending = await getAll();
          pending.forEach(p => {
            pm[`${p.ejercicio_id}-${p.semana}-${p.serie}-${p.tipo}-${p.variante_id || 'original'}`] = p.valor;
          });
        } catch (err) {}

        setProgreso(pm);
      }
    } catch (e) {
      console.error("Error cargando datos del cliente:", e);
    }
    hasLoadedRef.current = true;
    setLoading(false);
  };

  useEffect(() => {
    loadData({ silent: hasLoadedRef.current, forceFresh: true });
    let cacheTimer = null;
    let lastFocusAt = 0;

    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusAt < 10000) return;
      lastFocusAt = now;
      loadData({ silent: true, forceFresh: true });
    };

    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["ciclos", "nutricion", "nutricion_dias", "comidas", "rutinas", "ejercicios", "progreso", "nutricion_progreso", "metricas_progreso", "rutina_sesiones"].includes(table)) return;
      if (cacheTimer) clearTimeout(cacheTimer);
      cacheTimer = setTimeout(() => {
        if (
          Object.keys(pendingSavesRef.current || {}).length === 0 &&
          Object.keys(pendingNutriSavesRef.current || {}).length === 0
        ) {
          loadData({ silent: true, forceFresh: false });
        }
      }, 250);
    };

    const onPlanUpdated = (e) => {
      const targetId = e?.detail?.clienteId;
      if (!targetId || targetId === cliente?.id) {
        loadData({ silent: true, forceFresh: true });
      }
    };

    const onExpedienteUpdated = (e) => {
      const targetId = e?.detail?.clienteId;
      if (!targetId || targetId === cliente?.id) {
        if (e?.detail?.record) setClinicalRec(e.detail.record);
        else if (cliente?.id) fetchClinicalRecord(cliente.id).then(rec => rec && setClinicalRec(rec)).catch(() => {});
      }
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("visibilitychange", onFocus);
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    window.addEventListener("flux:plan-updated", onPlanUpdated);
    window.addEventListener("flux:metricas-updated", onPlanUpdated);
    window.addEventListener("flux:expediente-updated", onExpedienteUpdated);
    
    return () => {
      if (cacheTimer) clearTimeout(cacheTimer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
      window.removeEventListener("flux:plan-updated", onPlanUpdated);
      window.removeEventListener("flux:metricas-updated", onPlanUpdated);
      window.removeEventListener("flux:expediente-updated", onExpedienteUpdated);
    };
  }, [cliente?.id]);

  // Si está embebido en el panel de Admin (nutriólogo o atleta con Mi Plan)
  // o el cliente navega a Nutrición, Entrenamiento, Pasos o Progreso, mantener sincronizados los datos con la caché inteligente
  useEffect(() => {
    if (
      (isEmbedded && (embeddedTab === "inicio" || embeddedTab === "nutricion" || embeddedTab === "deporte" || embeddedTab === "pasos" || embeddedTab === "progreso")) ||
      (!isEmbedded && (tab === "inicio" || tab === "nutricion" || tab === "deporte" || tab === "pasos" || tab === "progreso"))
    ) {
      loadData({ silent: true, forceFresh: false });
    }
  }, [isEmbedded, embeddedTab, tab]);

  const pendingSavesRef = useRef({});
  const globalSaveTimerRef = useRef(null);
  const pendingNutriSavesRef = useRef({});
  const nutriSaveTimerRef = useRef(null);

  const handleNutriProgressChange = (record) => {
    if (!record?.dia_id || !cliente?.id) return;
    const key = `${record.dia_id}-${record.semana}`;
    const isEmpty = (Number(record.agua_ml) || 0) <= 0 && (Number(record.comidas_realizadas) || 0) <= 0;
    const fullRecord = {
      ...record,
      cliente_id: cliente.id,
      updated_at: new Date().toISOString(),
    };
    setNutriProgreso((prev) => {
      if (isEmpty) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: fullRecord };
    });
    pendingNutriSavesRef.current[key] = isEmpty ? { ...fullRecord, _delete: true } : fullRecord;

    if (nutriSaveTimerRef.current) clearTimeout(nutriSaveTimerRef.current);
    nutriSaveTimerRef.current = setTimeout(async () => {
      const batch = Object.values(pendingNutriSavesRef.current);
      if (batch.length === 0) return;
      pendingNutriSavesRef.current = {};
      const toUpsert = batch.filter((r) => !r._delete);
      const toDelete = batch.filter((r) => r._delete);
      try {
        if (toUpsert.length > 0) {
          await offlineAwareNutriUpsert(toUpsert);
        }
        for (const d of toDelete) {
          await dbDel(
            `nutricion_progreso?cliente_id=eq.${cliente.id}&dia_id=eq.${d.dia_id}&semana=eq.${Number(d.semana) || 1}`
          );
          updateQueryCache("nutricion_progreso", (old) =>
            Array.isArray(old)
              ? old.filter(
                  (r) =>
                    !(
                      String(r?.cliente_id) === String(cliente.id) &&
                      String(r?.dia_id) === String(d.dia_id) &&
                      Number(r?.semana) === (Number(d.semana) || 1)
                    )
                )
              : old
          );
          invalidateCache("nutricion_progreso");
        }
      } catch (e) {
        console.error("Error guardando progreso nutricional:", e);
      }
    }, 500);
  };

  const flushPendingWorkoutSaves = async () => {
    if (globalSaveTimerRef.current) {
      clearTimeout(globalSaveTimerRef.current);
      globalSaveTimerRef.current = null;
    }
    const recordsToSave = Object.values(pendingSavesRef.current || {});
    if (recordsToSave.length === 0) return true;
    pendingSavesRef.current = {};
    const toUpsert = recordsToSave.filter((r) => String(r?.valor ?? "").trim() !== "");
    const toDelete = recordsToSave.filter((r) => String(r?.valor ?? "").trim() === "");
    setSyncStatus("saving");
    try {
      if (toUpsert.length > 0) {
        await offlineAwareUpsert(toUpsert);
      }
      for (const d of toDelete) {
        const vKey = d.variante_id || "original";
        const varClause =
          vKey === "original"
            ? "or=(variante_id.eq.original,variante_id.is.null)"
            : `variante_id=eq.${encodeURIComponent(vKey)}`;
        await dbDel(
          `progreso?cliente_id=eq.${d.cliente_id}&ejercicio_id=eq.${d.ejercicio_id}&semana=eq.${d.semana}&serie=eq.${d.serie}&tipo=eq.${encodeURIComponent(d.tipo)}&${varClause}`
        );
        updateQueryCache("progreso", (old) =>
          Array.isArray(old)
            ? old.filter(
                (r) =>
                  !(
                    String(r?.cliente_id) === String(d.cliente_id) &&
                    String(r?.ejercicio_id) === String(d.ejercicio_id) &&
                    Number(r?.semana) === Number(d.semana) &&
                    Number(r?.serie) === Number(d.serie) &&
                    String(r?.tipo) === String(d.tipo) &&
                    String(r?.variante_id || "original") === vKey
                  )
              )
            : old
        );
        invalidateCache("progreso");
      }
      setSyncStatus(navigator.onLine && (await getPendingMutations()) === 0 ? "synced" : "local");
      return true;
    } catch (e) {
      console.error("Error guardando progreso en lote:", e);
      setSyncStatus("local");
      return false;
    }
  };

  const handleSetSessionFinalized = async (rutinaId, semana, finalizada, resumen = {}) => {
    if (!cliente?.id || !rutinaId) return;
    if (finalizada) {
      await flushPendingWorkoutSaves();
    }
    const key = `${rutinaId}-${semana}`;
    const record = {
      cliente_id: cliente.id,
      rutina_id: rutinaId,
      semana: Number(semana) || 1,
      finalizada: Boolean(finalizada),
      finalizada_at: new Date().toISOString(),
      resumen: resumen || {},
    };
    setFinalizedSessions((prev) => {
      const next = { ...prev, [key]: record };
      try {
        localStorage.setItem(`flux_rutina_sesiones_${cliente.id}`, JSON.stringify(next));
      } catch {}
      return next;
    });
    try {
      await dbUpsert("rutina_sesiones?on_conflict=cliente_id,rutina_id,semana", [record], {
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      });
    } catch (e) {
      console.warn("rutina_sesiones upsert (ejecuta el SQL de migración si aún no existe):", e?.message || e);
    }
  };

  const handleProgressChange = (ejId, wi, si, tipo, val, variante_id ="original") => {
    const key = `${ejId}-${wi}-${si}-${tipo}-${variante_id}`;
    setProgreso(p => ({ ...p, [key]: val }));
    
    pendingSavesRef.current[key] = {
      ejercicio_id: ejId, 
      cliente_id: cliente.id, 
      semana: parseInt(wi), 
      serie: parseInt(si), 
      tipo, 
      valor: val,
      variante_id,
      updated_at: new Date().toISOString() 
    };
    
    setSyncStatus("saving");
    
    if (globalSaveTimerRef.current) {
      clearTimeout(globalSaveTimerRef.current);
    }
    
    globalSaveTimerRef.current = setTimeout(() => {
      flushPendingWorkoutSaves();
    }, 1000); // 1 segundo global debounce
  };

    // Ocultar pestaña de citas si es usuario civil (no tiene nutriólogo)
  const isActuallyCivil = cliente?.nutriologo_id === null;

  const { nutricion: hasNutriService, entrenamiento: hasEntrenamientoService } = getCycleServices(
    cicloActivo,
    clinicalRec?.servicios_activos
  );

  const SIDEBAR_ITEMS = [
    { id:"inicio",   label:"Inicio",          icon: <Home size={18} strokeWidth={1.5} /> },
    ...(hasNutriService ? [{ id:"nutricion",label:"Nutrición",       icon: <UtensilsCrossed size={18} strokeWidth={1.5} /> }] : []),
    ...(hasEntrenamientoService ? [{ id:"deporte",  label:"Entrenamiento", mobileLabel:"Entreno", icon: <Dumbbell size={18} strokeWidth={1.5} /> }] : []),
    { id:"progreso", label:"Progreso",        icon: <Camera size={18} strokeWidth={1.5} /> },
    ...((!isActuallyCivil && cliente?.objetivo !=="Mi entrenamiento personal") ? [
      { id:"citas",    label:"Citas",           icon: <CalendarDays size={18} strokeWidth={1.5} /> }
    ] : [])
  ];

  // Si aún no hay plan o el servicio activo desactiva la pestaña actual, redirigir a una pestaña activa
  useEffect(() => {
    if (!isEmbedded && tab === "pasos") {
      setInternalProgresoReq((prev) => ({ view: "actividad", nonce: (prev?.nonce || 0) + 1 }));
      setTab("progreso");
      return;
    }
    if (!cicloLoaded) return;
    if (tab === "nutricion" && !hasNutriService) {
      setTab(hasEntrenamientoService ? "deporte" : (isEmbedded ? "progreso" : "inicio"));
    } else if (tab === "deporte" && !hasEntrenamientoService) {
      setTab(hasNutriService ? "nutricion" : (isEmbedded ? "progreso" : "inicio"));
    }
  }, [isEmbedded, tab, hasNutriService, hasEntrenamientoService, cicloLoaded]);

  // Cálculo de semana actual en zona horaria local del dispositivo (sin desfase UTC)
  const startStr = cicloActivo?.fecha_inicio || cicloActivo?.created_at || (rutinas.length > 0 ? rutinas[0].created_at : (nutri?.updated_at || null));
  const { currentCycleWeek, isFuture } = getCurrentCycleWeekInfo(startStr);

  const cycleWeeksFromName = cicloActivo?.nombre?.includes("|") ? parseInt(cicloActivo.nombre.split("|")[1]) : 0;
  const cycleDuration = rutinas.length > 0
    ? Math.max(cycleWeeksFromName || 0, ...rutinas.map(r => parseInt(r.semanas) || 4))
    : (cycleWeeksFromName || 4);
  const isFinished = !isFuture && currentCycleWeek > cycleDuration;

  if (nutriologoBloqueado) {
    return <BloqueadoPaciente onLogout={onLogout} />;
  }

  const hasActiveClinicalRequest =
    !isEmbedded &&
    !isAtletaMode &&
    Boolean(cliente?.nutriologo_id) &&
    clinicalRec?.solicitud_activa === "historia_inicial";

  const hasMultipleRolesCliente = canSwitchRoles(
    multiRoles,
    isCivilHost ? "civil" : session?.role,
    cliente
  );

  const activeProgresoReq = isEmbedded ? externalProgresoReq : internalProgresoReq;

  const innerContent = (
    <>
      {isAtletaMode && (
        <div className="bg-[#10B981] bg-opacity-10 border-b border-[#10B981] border-opacity-20 px-4 md:px-8 py-3 flex items-center justify-between sticky top-0 z-40 backdrop-blur-md">
          <div className="flex flex-col">
            <span className="font-bold text-[#065F46] text-sm md:text-base flex items-center gap-2">
              <Dumbbell size={16} /> {cliente?.nutriologo_id === null || isAtletaMode ?"Entrenando" :"Estás en Modo Atleta"}
            </span>
            <span className="text-[#047857] text-xs md:text-sm hidden sm:block">
              {cliente?.nutriologo_id === null ?"Modo de ejecución de rutina." :"Previsualiza tu app exactamente como lo verían tus pacientes."}
            </span>
          </div>
          <button onClick={onBackToAdmin} className="bg-[#10B981] text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-[#059669] transition-colors shadow-sm whitespace-nowrap">
            {cliente?.nutriologo_id === null ?"Volver al Editor" :"Volver al Panel"}
          </button>
        </div>
      )}
      {hasActiveClinicalRequest && (
        <div className="px-4 md:px-8 pt-4 max-w-5xl w-full mx-auto">
          <div className="bg-white border border-[var(--brand-primary)]/25 rounded-2xl p-3.5 sm:px-5 flex items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                <ClipboardList size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0B1929] truncate">
                  Historia clínica inicial solicitada
                </p>
                <p className="text-[11px] text-[#6B7A8D] truncate">
                  Completa tus antecedentes y hábitos para tu especialista.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowIntakeForms(true)}
              className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95 transition-opacity shrink-0 shadow-sm cursor-pointer"
            >
              Completar
            </button>
          </div>
        </div>
      )}
      {loading ? (
        <div className="p-6 md:p-8 max-w-5xl w-full mx-auto">
          <ListSkeleton rows={4} />
        </div>
      ) : (
        <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
          {isFinished && (tab ==="nutricion" || tab ==="deporte") ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-gray-50/50">
              <div className="w-16 h-16 bg-[#F0FDF4] rounded-full flex items-center justify-center shadow-sm mb-4">
                <Trophy size={32} className="text-[#10B981]" />
              </div>
              <h3 className="text-[#0B1929] font-bold text-xl mb-2" style={{ fontFamily:"DM Sans" }}>
                ¡Felicidades, terminaste!
              </h3>
              <p className="text-[#6B7A8D] text-sm max-w-[280px]">
                {cliente?.nutriologo_id === null || isEmbedded ?"Has completado exitosamente todas las semanas de este ciclo. ¡Es momento de ir al editor y diseñar tu próximo plan!" :"Has completado exitosamente todas las semanas de este ciclo. Contacta a tu nutriólogo para agendar tu próxima evaluación y recibir tu nuevo plan."}
              </p>
            </div>
          ) : (
            <>
              {(tab === "nutricion" || visitedTabs.has("nutricion")) && (
                <div className={tab === "nutricion" ? "flex-1 flex flex-col" : "hidden"}>
                  <Nutrition
                    dias={dias}
                    cliente={cliente}
                    nutri={nutri}
                    semanaActualCiclo={currentCycleWeek}
                    ultimoPeso={ultimoPeso}
                    nutriProgreso={nutriProgreso}
                    onNutriProgressChange={handleNutriProgressChange}
                    isSelfManaged={cliente?.nutriologo_id === null || isAtletaMode || isEmbedded}
                  />
                </div>
              )}

              {(tab === "deporte" || visitedTabs.has("deporte")) && (
                <div className={tab === "deporte" ? "flex-1 flex flex-col" : "hidden"}>
                  <Training 
                    rutinas={rutinas} 
                    progreso={progreso}
                    progresoSemanaAnterior={progreso}
                    historicalBest1RMMap={historicalBest1RMMap}
                    finalizedSessions={finalizedSessions}
                    onSetSessionFinalized={handleSetSessionFinalized}
                    clienteNombre={cliente.nombre}
                    onSaveExercise={async () => {}}
                    onProgressChange={handleProgressChange}
                    semanaActualCiclo={currentCycleWeek}
                    syncStatus={syncStatus}
                    isLocked={isFuture}
                    ultimoPeso={ultimoPeso}
                    isSelfManaged={cliente?.nutriologo_id === null || isAtletaMode || isEmbedded}
                    ciclo={cicloActivo}
                    isActive={(!isEmbedded || isEmbeddedVisible) && tab === "deporte"}
                  />
                </div>
              )}
            </>
          )}

          {(tab === "inicio" || visitedTabs.has("inicio")) && (!isEmbedded || isCivilHost || tab === "inicio") && (
            <div className={tab === "inicio" ? "flex-1 flex flex-col" : "hidden"}>
              <InicioAtleta
                session={session}
                cliente={cliente}
                nutri={nutri}
                dias={dias}
                rutinas={rutinas}
                progreso={progreso}
                finalizedSessions={finalizedSessions}
                nutriProgreso={nutriProgreso}
                onNutriProgressChange={handleNutriProgressChange}
                semanaActualCiclo={currentCycleWeek}
                ultimoPeso={ultimoPeso}
                ultimaEstatura={ultimaEstatura}
                clinicalRec={clinicalRec}
                metaPasos={metaPasos}
                cicloActivo={cicloActivo}
                hasNutriService={hasNutriService}
                hasEntrenamientoService={hasEntrenamientoService}
                isSelfManaged={cliente?.nutriologo_id === null || isAtletaMode || isEmbedded}
                isActuallyCivil={isActuallyCivil}
                isCivil={isCivilHost}
                hasMultipleRoles={hasMultipleRolesCliente}
                multiRoles={multiRoles}
                onChangeRole={onChangeRole}
                isFinished={isFinished}
                isActive={(!isEmbedded || isEmbeddedVisible) && tab === "inicio"}
                onNavigateTab={(target) => {
                  if (isEmbedded && typeof onNavigateExternalTab === "function") {
                    onNavigateExternalTab(target);
                    return;
                  }
                  if (target === "actividad") {
                    setInternalProgresoReq((prev) => ({ view: "actividad", nonce: (prev?.nonce || 0) + 1 }));
                    setTab("progreso");
                    return;
                  }
                  setTab(target);
                }}
                onOpenAjustes={() => {
                  if (isEmbedded && typeof onNavigateExternalTab === "function") {
                    onNavigateExternalTab("perfil");
                    return;
                  }
                  setTab("perfil");
                }}
              />
            </div>
          )}

          {isEmbedded && (tab === "pasos" || visitedTabs.has("pasos")) && (
            <div className={tab === "pasos" ? "flex-1 flex flex-col" : "hidden"}>
              <Pasos
                cliente={cliente}
                isActive={(!isEmbedded || isEmbeddedVisible) && tab === "pasos"}
                ultimoPeso={ultimoPeso || parseFloat(clinicalRec?.anamnesis?.peso) || null}
                ultimaEstatura={ultimaEstatura || parseFloat(clinicalRec?.anamnesis?.estatura) || null}
                sexoFallback={clinicalRec?.anamnesis?.genero || clinicalRec?.anamnesis?.sexo || null}
                metaPasos={metaPasos}
                isSelfManaged={cliente?.nutriologo_id === null || isAtletaMode || isEmbedded}
              />
            </div>
          )}

          {(tab === "progreso" || visitedTabs.has("progreso")) && (
            <div className={tab === "progreso" ? "flex-1 flex flex-col" : "hidden"}>
              <Progreso
                cliente={cliente}
                isActive={(!isEmbedded || isEmbeddedVisible) && tab === "progreso"}
                isSelfManaged={cliente?.nutriologo_id === null || isAtletaMode || isEmbedded}
                requestedView={activeProgresoReq}
                allowedViews={allowedProgresoViews}
                ultimoPeso={ultimoPeso || parseFloat(clinicalRec?.anamnesis?.peso) || null}
                ultimaEstatura={ultimaEstatura || parseFloat(clinicalRec?.anamnesis?.estatura) || null}
                sexoFallback={clinicalRec?.anamnesis?.genero || clinicalRec?.anamnesis?.sexo || null}
                metaPasos={metaPasos}
              />
            </div>
          )}

          {(tab === "citas" || visitedTabs.has("citas")) && (
            <div className={tab === "citas" ? "flex-1 flex flex-col" : "hidden"}>
              <CitasCliente cliente={cliente} />
            </div>
          )}

          {(tab === "perfil" || visitedTabs.has("perfil")) && (
            <div className={tab === "perfil" ? "flex-1 flex flex-col" : "hidden"}>
              {isAtletaMode ? (
                <PerfilNutriologo profileId={session.profileId} onLogout={onLogout} role={session.adminRole} onChangeRole={onChangeRole} onRolesUpdated={onRolesUpdated} multiRoles={multiRoles} hideExtraSections={true} />
              ) : (
                <UserProfile session={session} onLogout={onLogout} onChangeRole={onChangeRole} onRolesUpdated={onRolesUpdated} multiRoles={multiRoles} onBack={() => setTab(prevTabRef.current || "inicio")} />
              )}
            </div>
          )}
        </Suspense>
      )}
      {showIntakeForms && (
        <div className="fixed inset-0 z-[120] bg-white md:bg-[#F7F9FC] overflow-y-auto flex flex-col p-0 md:p-6 animate-in fade-in duration-200">
          <div className="w-full max-w-3xl mx-auto flex justify-end px-3 py-2 md:px-0 md:py-0 md:mb-1 border-b border-[#E2E8F0] md:border-0 bg-white md:bg-transparent sticky top-0 z-10 md:static modal-safe-sticky-top">
            <button
              type="button"
              onClick={() => setShowIntakeForms(false)}
              className="p-2 rounded-xl text-[#6B7A8D] hover:text-[#0B1929] hover:bg-white transition-colors flex items-center gap-1.5 text-xs font-bold"
            >
              <X size={16} />
              <span>Cerrar</span>
            </button>
          </div>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-3xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <NuevoExpedienteForms
              cliente={cliente}
              mode="paciente"
              onFinished={(savedRec) => {
                if (savedRec) setClinicalRec(savedRec);
                setShowIntakeForms(false);
              }}
              onBackToList={() => setShowIntakeForms(false)}
            />
          </Suspense>
        </div>
      )}
    </>
  );

  if (isEmbedded) return innerContent;

  return (
    <AppLayout 
      nav={SIDEBAR_ITEMS}
      active={tab}
      setActive={setTab}
      brand={brand}
      session={session}
      onLogout={onLogout}
      showMobileAjustesTab={false}
      multiRoles={multiRoles}
      onChangeRole={onChangeRole}
    >
      {innerContent}
    </AppLayout>
  );
}

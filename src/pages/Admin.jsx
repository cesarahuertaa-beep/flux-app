import { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { createPortal } from "react-dom";
import { 
  Home, Users, Folder, CalendarDays, UsersRound, Building2, 
  Search, Plus, Activity, Edit2, MessageCircle, AlertCircle, X, ShoppingBag, Banknote 
, UserCheck, Dumbbell, BarChart2, User, CheckCircle2, UtensilsCrossed, Camera, Trash2, Check,
  Clock, Sparkles, ChevronDown,
  Mail, Phone, Target, ClipboardList, Footprints, Bookmark
} from "lucide-react";
import { AppLayout } from "../components/ui/AppLayout";
import { ActionMenu } from "../components/ui/ActionMenu";
import BloqueadoNutriologo from "../components/BloqueadoNutriologo";
import { authInvite, authResetPassword, dbPeek, dbGet, dbGetFresh, dbPost, dbPatch, dbDel, getProfileId, storageListFolder, storageRemoveMany, updateQueryCache, invalidateCache, syncPersonalData } from "../lib/supabase";
import { useBrand } from "../components/BrandContext";
import { CardGridSkeleton, ListSkeleton } from "../components/ui/Skeleton";
import { useBackButton } from "../lib/backButtonHandler";

import { peekClinicalRecord } from "../lib/clinicalRecord";
import { calcEdadFromBirthdate } from "../lib/bodyComposition";
import { CachedImage } from "../lib/mediaCache";
import { checkAndCleanOrphanedEmail, deletePatientAccount, canSwitchRoles, isLegacyShadowClient, refreshUserRoles } from "../lib/authRoles";
import { getRatesForCutoff } from "../utils/tarifas";
import { getCycleServices, splitFullName, joinFullName, formatShortName, getInitials } from "../utils/helpers";
import { lazyWithRetry as lazyRetry } from "../lib/chunkRecovery";

const Biblioteca = lazyRetry(() => import("../components/admin/Biblioteca").then((m) => ({ default: m.Biblioteca })));
const ProgramarCliente = lazyRetry(() => import("../components/admin/ProgramarCliente").then((m) => ({ default: m.ProgramarCliente })));
const MisPlantillas = lazyRetry(() => import("../components/admin/MisPlantillas").then((m) => ({ default: m.MisPlantillas })));
const GestionEquipo = lazyRetry(() => import("../components/admin/GestionEquipo").then((m) => ({ default: m.GestionEquipo })));
const AgendaAdmin = lazyRetry(() => import("../components/admin/AgendaAdmin").then((m) => ({ default: m.AgendaAdmin })));
const InicioConsultorio = lazyRetry(() => import("../components/admin/InicioConsultorio"));
const InicioOperativo = lazyRetry(() => import("../components/admin/InicioOperativo"));
const ClienteView = lazyRetry(() => import("./Cliente"));
const UserProfile = lazyRetry(() => import("../components/UserProfile"));
const PerfilNutriologo = lazyRetry(() => import("../components/admin/PerfilNutriologo"));
const Aprobaciones = lazyRetry(() => import("../components/admin/Aprobaciones"));
const GestorTienda = lazyRetry(() => import("../components/admin/GestorTienda"));
const ControlPagos = lazyRetry(() => import("../components/admin/ControlPagos"));
const DirectorioSuperadmin = lazyRetry(() => import("../components/admin/DirectorioSuperadmin").then((m) => ({ default: m.DirectorioSuperadmin })));
const ExpedienteClinicoModal = lazyRetry(() => import("../components/clinical/ExpedienteClinicoModal"));

const DEFAULT_STAFF_ROLES = [
  { id: "staff_general", modulos: ["clientes", "biblioteca", "tienda"] },
  { id: "staff_ventas", modulos: ["clientes", "aprobaciones", "tienda"] },
  { id: "staff_finanzas", modulos: ["pagos", "clientes"] },
  { id: "staff_marketing", modulos: ["tienda", "biblioteca"] },
  { id: "staff_soporte", modulos: ["clientes", "aprobaciones"] },
];

const sanitizeWhatsAppPhone = (phone) => {
  if (!phone) return "";
  let clean = String(phone).replace(/\D/g, "");
  if (clean.length === 10) clean = "52" + clean;
  return clean;
};

export default function Admin({ role, isSuperadmin, profileId, onLogout, onModoAtleta, onChangeRole, onRolesUpdated, multiRoles, clienteData, session }) {
  const isCivil = role ==="civil";
  const isNutriRole = role === "nutriologo" || role === "nutriologo_estudiante";
  const brand = useBrand();
  const { setBrandColor } = brand;
  
  const defaultPrimaryTab = "inicio";

  const [tab, setTab] = useState(() => {
    if (typeof window !== "undefined" && window.location.hash === "#membresia") {
      return isSuperadmin ? "pagos" : "perfil";
    }
    const saved = sessionStorage.getItem("flux_admin_tab");
    if (saved === "membresia") return isSuperadmin ? "pagos" : "perfil";
    if (saved === "comisiones") return (role === "staff" || role === "administrativo") ? "perfil" : defaultPrimaryTab;
    if (saved === "pasos" && role !== "administrativo") return "progreso_atleta";
    return saved || defaultPrimaryTab;
  });

  const [progresoSectionReq, setProgresoSectionReq] = useState(() => {
    const saved = sessionStorage.getItem("flux_admin_tab");
    return role !== "administrativo" && saved === "pasos" ? { view: "actividad", nonce: 1 } : { view: "metricas", nonce: 0 };
  });

  const [ajustesSection, setAjustesSection] = useState(() => {
    if (typeof window !== "undefined" && window.location.hash === "#membresia") {
      return (!isSuperadmin && role !== "staff" && role !== "administrativo") ? "membresia" : "cuenta";
    }
    const saved = sessionStorage.getItem("flux_admin_tab");
    if (saved === "membresia" && !isSuperadmin && role !== "staff" && role !== "administrativo") return "membresia";
    if (saved === "comisiones" && (role === "staff" || role === "administrativo")) return "comisiones";
    return "cuenta";
  });

  const tabRef = useRef(tab);
  const prevTabRef = useRef(defaultPrimaryTab);

  const handleSetTab = useCallback((nextTabOrUpdater) => {
    const prev = tabRef.current;
    const rawResolved = typeof nextTabOrUpdater === "function" ? nextTabOrUpdater(prev) : nextTabOrUpdater;
    if (!rawResolved) return;
    const resolved = rawResolved === "deporte" ? "entrenamiento" : rawResolved;

    if (resolved === "membresia") {
      if (isSuperadmin) {
        if (prev !== "pagos") prevTabRef.current = prev || defaultPrimaryTab;
        setTab("pagos");
        return;
      }
      if (prev !== "perfil") prevTabRef.current = prev || defaultPrimaryTab;
      if (role !== "staff" && role !== "administrativo") {
        setAjustesSection("membresia");
      }
      setTab("perfil");
      return;
    }

    if (resolved === "comisiones") {
      if (prev !== "perfil") prevTabRef.current = prev || defaultPrimaryTab;
      setAjustesSection((role === "staff" || role === "administrativo") ? "comisiones" : "cuenta");
      setTab("perfil");
      return;
    }

    if (resolved === "perfil") {
      if (prev !== "perfil") {
        prevTabRef.current = prev || defaultPrimaryTab;
        setAjustesSection("cuenta");
      }
      setTab("perfil");
      return;
    }

    if (role !== "administrativo" && (resolved === "pasos" || resolved === "actividad")) {
      setProgresoSectionReq((p) => ({ view: "actividad", nonce: (p?.nonce || 0) + 1 }));
      setTab("progreso_atleta");
      return;
    }

    if (role !== "administrativo" && resolved === "progreso") {
      setTab("progreso_atleta");
      return;
    }

    if (!isCivil && role !== "administrativo" && resolved === "mi_plan") {
      setTab("mi_entrenamiento");
      return;
    }

    setTab(resolved);
  }, [isSuperadmin, isCivil, role, defaultPrimaryTab]);

  const handleSetTabRef = useRef(handleSetTab);

  useEffect(() => {
    tabRef.current = tab;
    if (tab && tab !== "perfil") {
      prevTabRef.current = tab;
    }
  }, [tab]);

  useEffect(() => {
    handleSetTabRef.current = handleSetTab;
  }, [handleSetTab]);

  const [visitedTabs, setVisitedTabs] = useState(() => new Set([tab]));

  useEffect(() => {
    if (tab) {
      sessionStorage.setItem("flux_admin_tab", tab);
      setVisitedTabs(prev => {
        if (prev.has(tab)) return prev;
        const next = new Set(prev);
        next.add(tab);
        return next;
      });
    }
  }, [tab]);

  useEffect(() => {
    const clearMembresiaHash = () => {
      if (window.location.hash === "#membresia") {
        try {
          window.history.replaceState({}, "", window.location.pathname + window.location.search);
        } catch {
          // ignore
        }
      }
    };
    clearMembresiaHash();
    const onNavigateTab = (e) => {
      const nextTab = e?.detail?.tab;
      if (nextTab) handleSetTabRef.current(nextTab);
    };
    const onHashChange = () => {
      if (window.location.hash === "#membresia") {
        handleSetTabRef.current("membresia");
        clearMembresiaHash();
      }
    };
    window.addEventListener("flux:navigate-tab", onNavigateTab);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("flux:navigate-tab", onNavigateTab);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  // Precargar pasivamente en segundo plano los módulos correspondientes al rol tras el primer pintado
  useEffect(() => {
    const t = setTimeout(() => {
      import("../components/admin/ProgramarCliente").catch(() => {});
      import("./Cliente").catch(() => {});
      if (isCivil) {
        import("../components/UserProfile").catch(() => {});
      } else {
        import("../components/admin/PerfilNutriologo").catch(() => {});
        import("../components/clinical/ExpedienteClinicoModal").catch(() => {});
        import("../components/admin/AgendaAdmin").catch(() => {});
        if (isNutriRole) {
          import("../components/admin/InicioConsultorio").catch(() => {});
        }
        if (isSuperadmin || role === "staff") {
          import("../components/admin/DirectorioSuperadmin").catch(() => {});
          import("../components/admin/Biblioteca").catch(() => {});
        }
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [isCivil, isSuperadmin, role]);
  
  const myId = profileId || getProfileId();
  const _peekMe = myId ? (dbPeek(`profiles?id=eq.${myId}&select=id,nombre,email,nombre_marca,telefono,ubicacion_texto,mapa_url,avatar_url,nutriologo_id,especialidad`) || dbPeek(`profiles?id=eq.${myId}`)) : null;
  const _initOwnerId = (role === "administrativo" && ((Array.isArray(_peekMe) && _peekMe[0]?.nutriologo_id) || session?.data?.nutriologo_id))
    ? ((Array.isArray(_peekMe) && _peekMe[0]?.nutriologo_id) || session?.data?.nutriologo_id)
    : myId;
  const _initClientesFilter = (isSuperadmin || role === "staff")
    ? "clientes?order=created_at.asc"
    : `clientes?nutriologo_id=eq.${_initOwnerId}&order=created_at.asc`;
  const _peekClientes = dbPeek(_initClientesFilter);
  const _peekBiblio = dbPeek("biblioteca_ejercicios?order=nombre.asc");

  const [clientes, setClientes] = useState(() =>
    Array.isArray(_peekClientes)
      ? _peekClientes.filter(c => c.objetivo !== "Mi entrenamiento personal")
      : []
  );
  const [selected, setSelected] = useState(() => {
    try {
      const s = sessionStorage.getItem("flux_admin_selected_client");
      return s ? JSON.parse(s) : null;
    } catch(e) { return null; }
  });
  const [masterCollapsed, setMasterCollapsed] = useState(false);

  useEffect(() => {
    if (selected) sessionStorage.setItem("flux_admin_selected_client", JSON.stringify(selected));
    else sessionStorage.removeItem("flux_admin_selected_client");
  }, [selected]);

  const [loading, setLoading]               = useState(() => _peekClientes === null);
  const [showNewClient, setShowNewClient]   = useState(false);
  const [newClient, setNewClient]           = useState({ nombres:"", apellidos:"", email:"", objetivo:"", telefono:"" });
  const [editClient, setEditClient]         = useState(null);
  const [editClientForm, setEditClientForm] = useState({ nombres:"", apellidos:"", telefono:"", objetivo:"" });
  const [saving, setSaving]                 = useState(false);
  const [msg, setMsg]                       = useState("");

  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => {
      setMsg("");
    }, 3500);
    return () => clearTimeout(timer);
  }, [msg]);

  // Detectar retorno exitoso desde Stripe Checkout (?pago=exitoso)
  useEffect(() => {
    let retryTimer = null;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("pago") === "exitoso") {
        invalidateCache("recibos_pago");
        invalidateCache("recibos_pago_civil");
        invalidateCache("profiles");
        invalidateCache("clientes");
        hasCheckedPagoRef.current = false;
        setBloqueado(false);
        handleSetTabRef.current("membresia");
        setMsg("✓ ¡Pago con tarjeta confirmado! Tu membresía se está actualizando.");
        url.searchParams.delete("pago");
        window.history.replaceState({}, "", url.toString());
        retryTimer = setTimeout(() => {
          invalidateCache("recibos_pago");
          invalidateCache("recibos_pago_civil");
          window.dispatchEvent(new CustomEvent("flux:synced", { detail: { table: "*" } }));
        }, 2500);
      }
    } catch {}
    return () => { if (retryTimer) clearTimeout(retryTimer); };
  }, []);

  const [biblioteca, setBiblioteca]         = useState(() => Array.isArray(_peekBiblio) ? _peekBiblio : []);
  const [nutriologoMap, setNutrioMap]       = useState({});
  const [searchClientes, setSearchClientes] = useState("");

  const [myProfile, setMyProfile]           = useState(() => (Array.isArray(_peekMe) && _peekMe.length > 0 ? _peekMe[0] : null));
  const [retentionData, setRetentionData]   = useState({ activeCiclos: [], lastActivityMap: {} });
  const [filtroRetencion, setFiltroRetencion] = useState("todos"); // "todos" | "inactivos" | "venciendo" | "al_dia"
  const [selectedWaClient, setSelectedWaClient] = useState(null);
  const [expedienteClient, setExpedienteClient] = useState(null);

  const [myShadowClient, setMyShadowClient] = useState(() => {
    try {
      const s = sessionStorage.getItem(`flux_shadow_client_${myId}`);
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (myShadowClient && myId) {
      try {
        sessionStorage.setItem(`flux_shadow_client_${myId}`, JSON.stringify(myShadowClient));
      } catch {}
    }
  }, [myShadowClient, myId]);

  const [civilClientState, setCivilClientState] = useState(clienteData || null);
  useEffect(() => {
    if (clienteData) {
      setCivilClientState(prev => ({ ...(prev || {}), ...clienteData }));
    }
  }, [clienteData]);

  const personalAthleteClient = isCivil ? (civilClientState || clienteData) : myShadowClient;
  const personalAthleteId = personalAthleteClient?.id || null;

  const [personalActiveCycle, setPersonalActiveCycle] = useState(() => {
    if (!personalAthleteId) return null;
    const list = dbPeek(`ciclos?cliente_id=eq.${personalAthleteId}&order=created_at.desc`);
    if (Array.isArray(list)) return list.find(c => c.activo) || list[0] || null;
    const act = dbPeek(`ciclos?cliente_id=eq.${personalAthleteId}&activo=eq.true&limit=1`);
    return Array.isArray(act) && act.length > 0 ? act[0] : null;
  });
  const [personalCycleLoaded, setPersonalCycleLoaded] = useState(() => {
    if (!personalAthleteId) return false;
    return (
      dbPeek(`ciclos?cliente_id=eq.${personalAthleteId}&order=created_at.desc`) !== null ||
      dbPeek(`ciclos?cliente_id=eq.${personalAthleteId}&activo=eq.true&limit=1`) !== null
    );
  });

  const loadPersonalCycle = useCallback(async ({ forceFresh = false } = {}) => {
    if (!personalAthleteId || role === "administrativo") {
      if (role === "administrativo") setPersonalCycleLoaded(true);
      return;
    }
    try {
      const fetcher = forceFresh ? dbGetFresh : dbGet;
      const rows = await fetcher(`ciclos?cliente_id=eq.${personalAthleteId}&order=created_at.desc`);
      const active = Array.isArray(rows) ? (rows.find(c => c.activo) || rows[0] || null) : null;
      setPersonalActiveCycle(active);
    } catch {
      // Conservar último estado conocido ante fallas transitorias de red
    } finally {
      setPersonalCycleLoaded(true);
    }
  }, [personalAthleteId, role]);

  useEffect(() => {
    if (!personalAthleteId) return undefined;
    loadPersonalCycle({ forceFresh: true });
    let timer = null;
    let lastFocusAt = 0;
    const onPlanOrCacheUpdate = (ev) => {
      const t = ev?.detail?.table;
      if (t && t !== "ciclos" && t !== "*") return;
      const targetClient = ev?.detail?.clienteId;
      if (targetClient && String(targetClient) !== String(personalAthleteId)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadPersonalCycle({ forceFresh: ev?.type === "flux:plan-updated" }), 150);
    };
    const onPersonalResume = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusAt < 10000) return;
      lastFocusAt = now;
      loadPersonalCycle({ forceFresh: true });
    };
    window.addEventListener("flux:plan-updated", onPlanOrCacheUpdate);
    window.addEventListener("flux:cache-updated", onPlanOrCacheUpdate);
    window.addEventListener("flux:synced", onPlanOrCacheUpdate);
    window.addEventListener("visibilitychange", onPersonalResume);
    window.addEventListener("focus", onPersonalResume);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:plan-updated", onPlanOrCacheUpdate);
      window.removeEventListener("flux:cache-updated", onPlanOrCacheUpdate);
      window.removeEventListener("flux:synced", onPlanOrCacheUpdate);
      window.removeEventListener("visibilitychange", onPersonalResume);
      window.removeEventListener("focus", onPersonalResume);
    };
  }, [personalAthleteId, loadPersonalCycle]);

  const personalClinicalRec = personalAthleteId ? peekClinicalRecord(personalAthleteId) : null;
  const personalServices = getCycleServices(personalActiveCycle, personalClinicalRec?.servicios_activos);

  const [bloqueado, setBloqueado] = useState(false);
  const [diasGracia, setDiasGracia] = useState(false); // true = días 11-12, mostrar alerta

  const hasCheckedPagoRef = useRef(false);
  const hasHealedShadowRef = useRef(false);
  const hasLoadedClientesRef = useRef(_peekClientes !== null);
  const myShadowClientRef = useRef(myShadowClient);
  myShadowClientRef.current = myShadowClient;
  const onRolesUpdatedRef = useRef(onRolesUpdated);
  onRolesUpdatedRef.current = onRolesUpdated;
  const [lastAthleteTab, setLastAthleteTab] = useState(() => (isCivil ? "inicio" : "nutricion"));
  useEffect(() => {
    if (tab === "inicio") setLastAthleteTab("inicio");
    else if (tab === "entrenamiento") setLastAthleteTab("deporte");
    else if (tab === "pasos") setLastAthleteTab("pasos");
    else if (tab === "progreso_atleta") setLastAthleteTab("progreso");
    else if (tab === "nutricion") setLastAthleteTab("nutricion");
  }, [tab]);

  // ── VERIFICACIÓN DE MORA (Nutriólogos y Civiles) ──
  useEffect(() => {
    const checkPago = async () => {
      if (role !== "nutriologo" && role !== "nutriologo_estudiante" && role !== "civil") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (hasCheckedPagoRef.current) return;
      hasCheckedPagoRef.current = true;

      try {
        const today = new Date();

        const updateBloqueado = async (shouldBlock, inGrace = false) => {
          setBloqueado(shouldBlock);
          setDiasGracia(inGrace);
          if (shouldBlock) setAjustesSection("membresia");
          try {
            const current = await dbGet(`profiles?id=eq.${myId}&select=bloqueado`);
            if (current && current.length > 0 && current[0]?.bloqueado !== shouldBlock) {
              await dbPatch(`profiles?id=eq.${myId}`, { bloqueado: shouldBlock });
            }
          } catch (e) {
            console.warn("Error actualizando bloqueado en profiles:", e);
          }
        };

        // ── LOGICA PARA CIVILES (Suscripción rolling de 30 días) ──
        if (isCivil && clienteData) {
          try {
            const fresh = await dbGet(`clientes?id=eq.${clienteData.id}&select=premium_origen,plan_tipo,activo`);
            const origen = fresh?.[0]?.premium_origen;
            if (origen === 'staff' || origen === 'patrocinado' || origen === 'profesional') {
              await dbPost('rpc/verificar_premium_cliente', { p_cliente: clienteData.id }).catch(() => {});
              setBloqueado(false);
              setDiasGracia(false);
              return;
            }

            const recibos = await dbGet(`recibos_pago_civil?cliente_id=eq.${clienteData.id}&order=created_at.desc`);
            const approvedCivil = (recibos || []).filter(r => r.estado === 'aprobado');
            const lastValid = approvedCivil.sort((a, b) =>
              String(b.fecha_corte_mes || "").localeCompare(String(a.fecha_corte_mes || ""))
            )[0];

            if (!lastValid) {
              if (fresh?.[0]?.plan_tipo !== 'estandar') {
                await dbPatch(`clientes?id=eq.${clienteData.id}`, { plan_tipo: 'estandar' });
              }
              setBloqueado(false);
              setDiasGracia(false);
              return;
            }

            const expirationDate = new Date(lastValid.fecha_corte_mes + "T23:59:59");
            const blockDate = new Date(expirationDate);
            blockDate.setDate(blockDate.getDate() + 2);

            if (today > blockDate) {
              if (fresh?.[0]?.plan_tipo !== 'estandar') {
                await dbPatch(`clientes?id=eq.${clienteData.id}`, { plan_tipo: 'estandar' });
              }
              setBloqueado(false);
              setDiasGracia(false);
            } else if (today > expirationDate && today <= blockDate) {
              setDiasGracia(true);
              setBloqueado(false);
            } else {
              if (fresh?.[0]?.plan_tipo !== 'premium' || !fresh?.[0]?.activo) {
                await dbPatch(`clientes?id=eq.${clienteData.id}`, { activo: true, plan_tipo: 'premium', deactivated_at: null });
              }
              setBloqueado(false);
              setDiasGracia(false);
            }
          } catch (e) {
            console.warn('Error en verificacion pago civil:', e);
          }
          return;
        }

        let firstClientDate = null;
        if (myId) {
          const firstClient = await dbGet(`clientes?nutriologo_id=eq.${myId}&objetivo=neq.Mi%20entrenamiento%20personal&order=created_at.asc&limit=1`);
          if (firstClient && firstClient.length > 0) {
            firstClientDate = new Date(firstClient[0].created_at);
          }
        }

        // ── LOGICA UNIFICADA PARA NUTRIÓLOGOS Y ESTUDIANTES (Mensual 30d / Anual 365d + 2 de gracia + 7 días prueba desde 1er paciente) ──
        if (role === "nutriologo" || role === "nutriologo_estudiante") {
          const [recibosNutri, cfgRows] = await Promise.all([
            dbGet(`recibos_pago?nutriologo_id=eq.${myId}&order=created_at.desc`),
            dbGet("configuracion_plataforma?id=eq.1&select=landing_config").catch(() => []),
          ]);
          const overrideMode = cfgRows?.[0]?.landing_config?.nutri_status_overrides?.[myId];
          if (overrideMode === "forzar_activo") {
            await updateBloqueado(false, false);
            return;
          }
          if (overrideMode === "forzar_inactivo") {
            await updateBloqueado(true, false);
            return;
          }

          const tienePendiente = recibosNutri?.some(r => r.estado === "pendiente");
          const approvedNutri = (recibosNutri || []).filter(r => r.estado === "aprobado");
          const lastApproved = approvedNutri.sort((a, b) =>
            String(b.fecha_corte_mes || "").localeCompare(String(a.fecha_corte_mes || ""))
          )[0];

          if (tienePendiente || (!firstClientDate && !lastApproved)) {
            await updateBloqueado(false, false);
            return;
          }

          let expirationDate;
          if (lastApproved) {
            const rawCut = lastApproved.fecha_corte_mes || "";
            expirationDate = new Date((rawCut.includes("T") ? rawCut.split("T")[0] : rawCut) + "T23:59:59");
            if (lastApproved.created_at) {
              const createdAtDate = new Date(lastApproved.created_at);
              if (expirationDate <= createdAtDate) {
                const paidPlus30 = new Date(createdAtDate);
                paidPlus30.setDate(paidPlus30.getDate() + 30);
                paidPlus30.setHours(23, 59, 59, 999);
                expirationDate = paidPlus30;
              }
            }
          } else {
            expirationDate = new Date(firstClientDate);
            expirationDate.setDate(expirationDate.getDate() + 7);
            expirationDate.setHours(23, 59, 59, 999);
          }

          const blockDate = new Date(expirationDate);
          blockDate.setDate(blockDate.getDate() + 2);

          if (today > blockDate) {
            await updateBloqueado(true, false);
          } else if (today > expirationDate && today <= blockDate) {
            await updateBloqueado(false, true);
          } else {
            await updateBloqueado(false, false);
          }
          return;
        }

      } catch (e) {
        console.error("Error verificando pago:", e);
      }
    };

    checkPago();
  }, [myId, role, isCivil, clienteData]);

  const clinicOwnerId = (role === "administrativo" && (myProfile?.nutriologo_id || session?.data?.nutriologo_id))
    ? (myProfile?.nutriologo_id || session?.data?.nutriologo_id)
    : myId;

  const clientesFilter = (isSuperadmin || role ==="staff")
    ?"clientes?order=created_at.asc"
    : `clientes?nutriologo_id=eq.${clinicOwnerId}&order=created_at.asc`;
  const bibliotecaFilter ="biblioteca_ejercicios?order=nombre.asc";

  const loadClientes = useCallback(async ({ silent = false, forceFresh = false } = {}) => {
    if (!silent && !hasLoadedClientesRef.current) setLoading(true);
    let _allNutris = [];
    let _me = [];

    const setShadowClientStable = (nextClone) => {
      if (!nextClone) return;
      myShadowClientRef.current = nextClone;
      setMyShadowClient(prev => {
        if (
          prev &&
          prev.id === nextClone.id &&
          prev.nombre === nextClone.nombre &&
          prev.email === nextClone.email &&
          prev.plan_tipo === nextClone.plan_tipo &&
          prev.activo === nextClone.activo
        ) {
          return prev;
        }
        return nextClone;
      });
    };

    const getJwtEmail = () => {
      try {
        const tok = session?.token || localStorage.getItem("flux_token");
        if (!tok) return "";
        const payload = JSON.parse(atob(tok.split(".")[1]));
        return (payload.email || "").trim();
      } catch {
        return "";
      }
    };

    const findShadowCandidates = (list, myEmailNorm) => {
      const matches = (Array.isArray(list) ? list : []).filter(c =>
        (!c.nutriologo_id && c.auth_id && c.auth_id === myId) ||
        (!c.nutriologo_id && myEmailNorm && (c.email || "").trim().toLowerCase() === myEmailNorm) ||
        (c.nutriologo_id === myId && isLegacyShadowClient(c)) ||
        (c.nutriologo_id === myId && c.auth_id && c.auth_id === myId)
      );
      return matches.sort((a, b) => {
        // Priorizar la fila unificada de Atleta Independiente (nutriologo_id === null y sin objetivo legacy)
        const aScore = (!a.nutriologo_id ? 4 : 0) + (!isLegacyShadowClient(a) ? 2 : 0) + (a.auth_id === myId ? 1 : 0);
        const bScore = (!b.nutriologo_id ? 4 : 0) + (!isLegacyShadowClient(b) ? 2 : 0) + (b.auth_id === myId ? 1 : 0);
        return bScore - aScore;
      });
    };

    const updateState = (r, allNutris, me) => {
      const jwtEmail = getJwtEmail();
      const rawEmail = (me.length > 0 && me[0].email) ? me[0].email : jwtEmail;
      const myEmailNorm = (rawEmail || "").trim().toLowerCase();

      const nutriIdByEmail = new Map();
      allNutris.forEach(n => {
        const em = (n.email || "").trim().toLowerCase();
        if (em && n.id) nutriIdByEmail.set(em, n.id);
      });
      if (myEmailNorm && myId) nutriIdByEmail.set(myEmailNorm, myId);

      const candidates = findShadowCandidates(r, myEmailNorm);
      if (candidates.length > 0) {
        const currentShadowId = myShadowClientRef.current?.id;
        const preferred = (currentShadowId && candidates.find(c => c.id === currentShadowId)) || candidates[0];
        setShadowClientStable(preferred);
      }

      const shadowIds = new Set(candidates.map(c => c.id));
      const filteredList = r.filter(c => {
        if (deletingClientIdsRef.current.has(c.id)) return false;
        if (shadowIds.has(c.id)) return false;
        if (c.objetivo === "Mi entrenamiento personal") return false;
        if (c.auth_id && c.nutriologo_id && c.auth_id === c.nutriologo_id) return false;
        const cEmail = (c.email || "").trim().toLowerCase();
        if (myEmailNorm && cEmail === myEmailNorm) return false;
        if (cEmail && nutriIdByEmail.has(cEmail)) {
          const ownerNutriId = nutriIdByEmail.get(cEmail);
          if (!c.nutriologo_id || c.nutriologo_id === ownerNutriId) return false;
        }
        return true;
      });
      setClientes(filteredList);
      setSelected(prev => {
        if (!prev?.id) return prev;
        const freshMatch = r.find(c => c.id === prev.id);
        return freshMatch ? { ...prev, ...freshMatch } : prev;
      });
    };

    const fetcher = forceFresh ? dbGetFresh : dbGet;
    try { 
      const [r, allNutris, me] = await Promise.all([
        fetcher(clientesFilter, (freshR) => updateState(freshR, _allNutris, _me)).catch(() => []),
        fetcher(`profiles?role=in.(nutriologo,nutriologo_estudiante,superadmin)&select=id,email`).catch(() => []),
        fetcher(`profiles?id=eq.${myId}&select=id,nombre,email,nombre_marca,telefono,ubicacion_texto,mapa_url,nutriologo_id,especialidad`).catch(() => []),
      ]);
      _allNutris = allNutris;
      _me = me;
      if (me && me.length > 0) {
        setMyProfile(me[0]);
      }
      updateState(r, allNutris, me);

      // Consulta de retención acotada por IDs de clientes (ejecuta en <10ms en vez de escanear toda la DB)
      const clientIds = (Array.isArray(r) ? r : []).map(c => c.id).filter(Boolean);
      let activeCiclosRes = [];
      let recentProgRes = [];
      let recentMetricasRes = [];

      if (clientIds.length > 0) {
        if (!isSuperadmin && role !== "staff") {
          const cIdsParam = clientIds.slice(0, 100).join(",");
          [activeCiclosRes, recentProgRes, recentMetricasRes] = await Promise.all([
            dbGet(`ciclos?activo=eq.true&cliente_id=in.(${cIdsParam})&select=id,cliente_id,nombre,fecha_inicio,activo`).catch(() => []),
            dbGet(`progreso?cliente_id=in.(${cIdsParam})&select=cliente_id,updated_at&order=updated_at.desc&limit=500`).catch(() => []),
            dbGet(`metricas_progreso?cliente_id=in.(${cIdsParam})&select=cliente_id,fecha,created_at&order=created_at.desc&limit=500`).catch(() => [])
          ]);
        } else {
          [activeCiclosRes, recentProgRes, recentMetricasRes] = await Promise.all([
            dbGet(`ciclos?activo=eq.true&select=id,cliente_id,nombre,fecha_inicio,activo`).catch(() => []),
            dbGet(`progreso?select=cliente_id,updated_at&order=updated_at.desc&limit=1000`).catch(() => []),
            dbGet(`metricas_progreso?select=cliente_id,fecha,created_at&order=created_at.desc&limit=500`).catch(() => [])
          ]);
        }
      }

      const activityMap = {};
      if (Array.isArray(recentMetricasRes)) {
        for (const m of recentMetricasRes) {
          if (!m.cliente_id) continue;
          const dateStr = m.fecha || m.created_at;
          if (!dateStr) continue;
          const time = new Date(dateStr).getTime();
          if (!isNaN(time) && (!activityMap[m.cliente_id] || time > activityMap[m.cliente_id])) {
            activityMap[m.cliente_id] = time;
          }
        }
      }
      if (Array.isArray(recentProgRes)) {
        for (const p of recentProgRes) {
          if (!p.cliente_id) continue;
          const dateStr = p.updated_at;
          if (!dateStr) continue;
          const time = new Date(dateStr).getTime();
          if (!isNaN(time) && (!activityMap[p.cliente_id] || time > activityMap[p.cliente_id])) {
            activityMap[p.cliente_id] = time;
          }
        }
      }

      setRetentionData({
        activeCiclos: Array.isArray(activeCiclosRes) ? activeCiclosRes : [],
        lastActivityMap: activityMap
      });

      // Vincular o inicializar perfil personal unificado de Atleta Independiente (nutriologo_id = NULL)
      if (!isCivil && role !== "administrativo" && !hasHealedShadowRef.current) {
        hasHealedShadowRef.current = true;
        const jwtEmail = getJwtEmail();
        const meProfile = (me && me.length > 0) ? me[0] : (session?.data || {});
        const trueEmail = (meProfile.email || jwtEmail || "").trim();
        const myEmailNorm = trueEmail.toLowerCase();
        const personalOrigin = role === "staff" ? "staff" : "profesional";
        let rolesNeedRefresh = false;

        if (!meProfile.email && trueEmail && myId) {
          dbPatch(`profiles?id=eq.${myId}`, { email: trueEmail }).catch(() => {});
        }

        let candidates = findShadowCandidates(r, myEmailNorm);

        // Si no está en r (ej. nutriólogo cuyo clientesFilter solo trae pacientes con nutriologo_id = myId), buscar directo
        if (candidates.length === 0 && myId) {
          try {
            let directDb = await dbGet(`clientes?or=(auth_id.eq.${myId},and(nutriologo_id.eq.${myId},objetivo.eq.Mi%20entrenamiento%20personal))&order=created_at.desc`).catch(() => []);
            if ((!directDb || directDb.length === 0) && myEmailNorm) {
              directDb = await dbGet(`clientes?email=ilike.${encodeURIComponent(myEmailNorm)}&nutriologo_id=is.null&order=created_at.desc`).catch(() => []);
            }
            if (directDb && directDb.length > 0) {
              candidates = findShadowCandidates(directDb, myEmailNorm);
            }
          } catch (e) {
            console.warn("Error buscando perfil atleta personal:", e);
          }
        }

        if (candidates.length === 0 && (typeof navigator === "undefined" || navigator.onLine) && myId) {
          try {
            const created = await dbPost("clientes", {
              nombre: meProfile.nombre || "Atleta",
              email: trueEmail || `${myId}@flux.app`,
              auth_id: myId,
              nutriologo_id: null,
              activo: true,
              plan_tipo: "premium",
              premium_origen: personalOrigin
            });
            if (created && created.length > 0) {
              setShadowClientStable(created[0]);
              rolesNeedRefresh = true;
            }
          } catch (err) {
            console.error("Error auto-creando perfil atleta:", err);
          }
        } else if (candidates.length > 0) {
          let primaryClone = candidates[0];
          if (candidates.length > 1) {
            const candidateChecks = await Promise.all(
              candidates.map(async (cand) => {
                try {
                  const [cics, ruts, mets] = await Promise.all([
                    dbGet(`ciclos?cliente_id=eq.${cand.id}&select=id&limit=1`).catch(() => []),
                    dbGet(`rutinas?cliente_id=eq.${cand.id}&select=id&limit=1`).catch(() => []),
                    dbGet(`metricas_progreso?cliente_id=eq.${cand.id}&select=id&limit=1`).catch(() => [])
                  ]);
                  const hasData = (cics?.length > 0) || (ruts?.length > 0) || (mets?.length > 0);
                  return { cand, hasData };
                } catch {
                  return { cand, hasData: true };
                }
              })
            );

            const withData = candidateChecks.find(x => x.hasData);
            if (withData) primaryClone = withData.cand;

            for (const item of candidateChecks) {
              if (item.cand.id !== primaryClone.id && !item.hasData && isLegacyShadowClient(item.cand)) {
                dbDel(`clientes?id=eq.${item.cand.id}`).catch(() => {});
              }
            }
          }

          const patchPayload = {};
          if (trueEmail && (primaryClone.email || "").toLowerCase() !== myEmailNorm) patchPayload.email = trueEmail;
          if (myId && primaryClone.auth_id !== myId) patchPayload.auth_id = myId;
          // Promover cualquier fila legacy sombra al modelo limpio Atleta Independiente (nutriologo_id = null, sin objetivo mágico)
          if (primaryClone.nutriologo_id === myId) {
            patchPayload.nutriologo_id = null;
            rolesNeedRefresh = true;
          }
          if (isLegacyShadowClient(primaryClone)) {
            patchPayload.objetivo = null;
            rolesNeedRefresh = true;
          }
          if (primaryClone.plan_tipo !== "premium") patchPayload.plan_tipo = "premium";
          if (!primaryClone.premium_origen) patchPayload.premium_origen = personalOrigin;
          if (!primaryClone.activo) patchPayload.activo = true;

          if (Object.keys(patchPayload).length > 0) {
            try {
              const updated = await dbPatch(`clientes?id=eq.${primaryClone.id}`, patchPayload);
              primaryClone = (updated && updated.length > 0) ? updated[0] : { ...primaryClone, ...patchPayload };
            } catch (patchErr) {
              console.error("Error actualizando perfil atleta personal:", patchErr);
            }
          }

          setShadowClientStable(primaryClone);
        }

        if (rolesNeedRefresh && typeof onRolesUpdatedRef.current === "function" && (myId || trueEmail)) {
          refreshUserRoles(myId, trueEmail).then((latest) => {
            if (Array.isArray(latest) && latest.length > 0) {
              onRolesUpdatedRef.current?.(latest);
            }
          }).catch(() => {});
        }
      }
    } catch(e) { console.error("Error cargando clientes:", e); }
    hasLoadedClientesRef.current = true;
    setLoading(false);
  }, [clientesFilter, myId, isCivil, role, session?.token]);

  useEffect(() => {
    if (!isCivil && !myShadowClient && ["mi_entrenamiento", "nutricion", "entrenamiento", "pasos", "progreso_atleta"].includes(tab)) {
      loadClientes({ silent: true });
    }
  }, [tab, isCivil, myShadowClient, loadClientes]);

  const loadBiblioteca = useCallback(async () => {
    try { 
      const r = await dbGet(bibliotecaFilter, (freshData) => setBiblioteca(freshData)); 
      setBiblioteca(r); 
    } catch(e) { console.error("Error cargando biblioteca:", e); }
  }, [bibliotecaFilter]);

  const deletingClientIdsRef = useRef(new Set());

  useEffect(() => { 
    loadClientes(); 
    loadBiblioteca(); 
    let syncDebounce = null;
    const onCacheUpdated = (ev) => {
      if (deletingClientIdsRef.current.size > 0) return;
      const table = ev?.detail?.table;
      if (table && !["clientes", "profiles", "ciclos", "biblioteca_ejercicios"].includes(table)) return;
      if (syncDebounce) clearTimeout(syncDebounce);
      syncDebounce = setTimeout(() => {
        if (deletingClientIdsRef.current.size === 0) {
          loadClientes({ silent: true });
          if (!table || table === "biblioteca_ejercicios") loadBiblioteca();
        }
      }, 450);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      if (syncDebounce) clearTimeout(syncDebounce);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, [loadClientes, loadBiblioteca]);

  useEffect(() => {
    if (tab === "membresia" || tab === "comisiones") {
      handleSetTabRef.current(tab);
    }
  }, [tab]);

  useEffect(() => {
    if (!isSuperadmin) return;
    dbGet("profiles?role=in.(nutriologo,nutriologo_estudiante)&select=id,nombre").then(rows => {
      const map = {};
      rows.forEach(r => { map[r.id] = r.nombre; });
      setNutrioMap(map);
    }).catch(() => {});
  }, [isSuperadmin]);

  const [conflictClient, setConflictClient] = useState(null);

  useBackButton(!!conflictClient, () => setConflictClient(null), 30);
  useBackButton(!!showNewClient, () => setShowNewClient(false), 20);
  useBackButton(!!editClient, () => setEditClient(null), 20);
  useBackButton(!!selectedWaClient, () => setSelectedWaClient(null), 25);
  useBackButton(!!expedienteClient, () => setExpedienteClient(null), 25);
  useBackButton(!!selected && tab === "programar", () => {
    setSelected(null);
    setTab("clientes");
  }, 16);
  useBackButton(tab === "perfil" && !bloqueado, () => {
    handleSetTabRef.current(prevTabRef.current || defaultPrimaryTab);
  }, 5);
  useBackButton(!isCivil && role !== "administrativo" && tab === "equipo", () => {
    handleSetTabRef.current("inicio");
  }, 5);

  useEffect(() => {
    if (tab === "programar" && !selected) {
      setTab("clientes");
    }
  }, [tab, selected]);

  const createClient = async () => {
    const cleanEmail = (newClient.email || "").trim().toLowerCase();
    const cleanNombres = (newClient.nombres || "").trim();
    const cleanApellidos = (newClient.apellidos || "").trim();
    const cleanNombre = joinFullName(cleanNombres, cleanApellidos);
    if (!cleanEmail || !cleanNombres) { setMsg("❌ Nombre(s) y email son obligatorios"); return; }

    if (role === "nutriologo_estudiante") {
      try {
        const cfgRows = await dbGet("configuracion_plataforma?id=eq.1").catch(() => []);
        const rates = getRatesForCutoff(cfgRows?.[0], new Date());
        const estMax = Number(rates.estudiante_max ?? 15);
        const currentActiveCount = clientes.filter(item => item.activo !== false).length;
        if (currentActiveCount >= estMax) {
          setMsg(`⚠️ Has alcanzado el límite de ${estMax} pacientes activos del Plan Estudiante. Desactiva un paciente inactivo o actualiza tu plan en Mi Membresía.`);
          setShowNewClient(false);
          return;
        }
      } catch {}
    }

    setSaving(true);
    try {
      // INTERCEPTOR: Detectar si el correo ya existe (limpiando huérfanos automáticamente)
      const { existingProfiles, existingClientes } = await checkAndCleanOrphanedEmail(cleanEmail);

      // 1. Verificar si ya es paciente de ESTE mismo nutriólogo (evitar duplicados)
      const alreadyMyClient = existingClientes.find(c => c.nutriologo_id === clinicOwnerId);
      if (alreadyMyClient) {
        if (!alreadyMyClient.activo) {
          await dbPatch(`clientes?id=eq.${alreadyMyClient.id}`, { activo: true, deactivated_at: null });
        }
        try {
          await authResetPassword(cleanEmail);
          setMsg("✅ Este paciente ya estaba en tu lista. Se le acaba de reenviar un nuevo enlace de acceso a su correo.");
        } catch (resetErr) {
          setMsg("✅ El paciente ya está en tu lista. (" + resetErr.message + ")");
        }
        setShowNewClient(false);
        setNewClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
        await loadClientes();
        setSaving(false);
        return;
      }

      if (existingProfiles.length > 0 || existingClientes.length > 0) {
        const profile = existingProfiles[0];

        // Bloqueo / Consentimiento: Si es un colega o rol superior
        if (profile && ["nutriologo", "nutriologo_estudiante", "administrativo", "staff", "superadmin"].includes(profile.role)) {
          const me = await dbGet(`profiles?id=eq.${clinicOwnerId}`);
          const myName = me[0]?.nombre || 'Nutriólogo';

          await dbPost("solicitudes_entrenamiento", {
            from_nutriologo_id: clinicOwnerId,
            from_nutriologo_nombre: myName,
            to_email: cleanEmail,
            estado: "pendiente"
          });

          setMsg("✅ Solicitud de consentimiento enviada. El colega deberá aceptar desde su perfil.");
          setShowNewClient(false);
          setNewClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
          setSaving(false);
          return;
        }

        // Es un paciente de alguien más o un Atleta Independiente
        setConflictClient({
          profile: existingProfiles[0],
          cliente: existingClientes[0],
          email: cleanEmail,
          typedData: { nombre: cleanNombre, apellidos: cleanApellidos || null, telefono: newClient.telefono, objetivo: newClient.objetivo }
        });
        setShowNewClient(false);
        setSaving(false);
        return;
      }

      const authUser = await authInvite(cleanEmail, { role: "cliente", nombre: cleanNombre });
      await dbPost("clientes", {
        nombre: cleanNombre,
        apellidos: cleanApellidos || null,
        objetivo: newClient.objetivo,
        email: cleanEmail,
        telefono: newClient.telefono,
        auth_id: authUser.id,
        activo: true,
        nutriologo_id: clinicOwnerId
      });
      setShowNewClient(false); setNewClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
      await loadClientes(); setMsg("✅ Paciente creado — se le envió correo de invitación para crear su contraseña.");
    } catch (e) {
      if (e.message?.includes("already been registered") || e.message?.includes("already exists")) {
        try {
          const cleanEmailFallback = newClient.email.trim().toLowerCase();
          const existingCli = await dbGet(`clientes?email=ilike.${encodeURIComponent(cleanEmailFallback)}&auth_id=not.is.null`).catch(() => []);
          const existingProf = await dbGet(`profiles?email=ilike.${encodeURIComponent(cleanEmailFallback)}`).catch(() => []);
          const fallbackAuthId = existingCli[0]?.auth_id || existingProf[0]?.id || null;

          await dbPost("clientes", {
            nombre: cleanNombre,
            apellidos: cleanApellidos || null,
            objetivo: newClient.objetivo,
            email: cleanEmailFallback,
            telefono: newClient.telefono,
            auth_id: fallbackAuthId,
            activo: true,
            nutriologo_id: clinicOwnerId
          });
          setShowNewClient(false); setNewClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
          await loadClientes();
          setMsg("✅ Paciente vinculado con éxito a tu lista. Como ya tiene cuenta, podrá acceder o alternar su perfil directamente.");
        } catch (fallbackErr) {
          setMsg("❌ " + fallbackErr.message);
        }
      } else {
        setMsg("❌ " + e.message);
      }
    }
    setSaving(false);
  };

  const resolveConflict = async (useNewData) => {
    setSaving(true);
    try {
      const p = conflictClient.profile;
      const c = conflictClient.cliente;

      const finalNombre = useNewData ? conflictClient.typedData.nombre : (c?.nombre || p?.nombre || conflictClient.typedData.nombre);
      const finalApellidos = useNewData ? conflictClient.typedData.apellidos : (c?.apellidos || p?.apellidos || conflictClient.typedData.apellidos || null);
      const finalTelefono = useNewData ? conflictClient.typedData.telefono : (c?.telefono || p?.telefono || conflictClient.typedData.telefono);

      let resolvedAuthId = p?.id || c?.auth_id;
      if (!resolvedAuthId) {
        const cliAuth = await dbGet(`clientes?email=ilike.${encodeURIComponent(conflictClient.email)}&auth_id=not.is.null`).catch(() => []);
        const profAuth = await dbGet(`profiles?email=ilike.${encodeURIComponent(conflictClient.email)}`).catch(() => []);
        resolvedAuthId = cliAuth[0]?.auth_id || profAuth[0]?.id || null;
      }

      // Evitar duplicado si ya existiera bajo este nutriólogo
      const existingCheck = await dbGet(`clientes?email=ilike.${encodeURIComponent(conflictClient.email)}&nutriologo_id=eq.${clinicOwnerId}`);
      if (existingCheck.length === 0) {
        await dbPost("clientes", {
          nombre: finalNombre,
          apellidos: finalApellidos,
          objetivo: conflictClient.typedData.objetivo || "Mejorar salud",
          email: conflictClient.email,
          telefono: finalTelefono,
          auth_id: resolvedAuthId,
          activo: true,
          nutriologo_id: clinicOwnerId
        });
      }

      // Si el cliente original no tenía auth_id vinculado y encontramos uno, actualizarlo
      if (resolvedAuthId && c?.id && !c.auth_id) {
        await dbPatch(`clientes?id=eq.${c.id}`, { auth_id: resolvedAuthId }).catch(() => {});
      }

      // Sincronizar datos si eligió actualizarlos
      if (useNewData) {
        if (p) await dbPatch(`profiles?id=eq.${p.id}`, { nombre: finalNombre, apellidos: finalApellidos, telefono: finalTelefono });
        await syncPersonalData(conflictClient.email, { nombre: finalNombre, apellidos: finalApellidos, telefono: finalTelefono }).catch(() => {});
      }

      setMsg(`✅ Paciente vinculado exitosamente a tu lista.`);
      setConflictClient(null);
      setNewClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
      loadClientes();
    } catch (e) {
      setMsg("❌ Error al vincular paciente: " + e.message);
    }
    setSaving(false);
  };

  const resendClientAccess = async (emailToSend) => {
    if (!emailToSend) return;
    setSaving(true);
    try {
      await authResetPassword(emailToSend.trim());
      setMsg(`✅ Enlace para crear/restablecer contraseña enviado a ${emailToSend}`);
    } catch (e) {
      setMsg(`❌ ${e.message}`);
    }
    setSaving(false);
  };

  const toggleActivo = async (c) => {
    const nextActivo = !c.activo;
    if (nextActivo && role === "nutriologo_estudiante") {
      try {
        const cfgRows = await dbGet("configuracion_plataforma?id=eq.1").catch(() => []);
        const rates = getRatesForCutoff(cfgRows?.[0], new Date());
        const estMax = Number(rates.estudiante_max ?? 15);
        const currentActiveCount = clientes.filter(item => item.activo !== false).length;
        if (currentActiveCount >= estMax) {
          setMsg(`⚠️ Límite alcanzado (${estMax} pacientes activos en Plan Estudiante). Desactiva otro paciente o actualiza tu plan en Mi Membresía.`);
          return;
        }
      } catch {}
    }
    const payload = { activo: nextActivo };
    if (!nextActivo) {
      payload.deactivated_at = new Date().toISOString();
    } else {
      payload.deactivated_at = null; // Limpiar si se vuelve a activar
    }

    // 1. Optimista instantáneo en 0ms
    setClientes(prev => prev.map(item => item.id === c.id ? { ...item, ...payload } : item));
    updateQueryCache("clientes", (list) => Array.isArray(list) ? list.map(item => item.id === c.id ? { ...item, ...payload } : item) : list);
    setMsg(`✓ Cliente ${nextActivo ? "activado" : "desactivado"}`);

    try {
      await dbPatch(`clientes?id=eq.${c.id}`, payload);
      invalidateCache("clientes");
    } catch (e) {
      setMsg("❌ Error:" + e.message);
      loadClientes({ silent: true, forceFresh: true });
    }
  };

  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);

  useEffect(() => {
    if (editClient) {
      const { nombres, apellidos } = splitFullName(editClient.nombre || "", editClient.apellidos || "");
      setEditClientForm({
        nombres,
        apellidos,
        telefono: editClient.telefono || "",
        objetivo: editClient.objetivo || ""
      });
      setShowConfirmDelete(false);
      setConfirmDeleteText("");
    }
  }, [editClient]);

  const saveEditClient = async () => {
    const cleanNombres = (editClientForm.nombres || "").trim();
    if (!cleanNombres) { setMsg("❌ El nombre es obligatorio"); return; }
    const cleanApellidos = (editClientForm.apellidos || "").trim();
    const fullNombre = joinFullName(cleanNombres, cleanApellidos);
    const payload = {
      nombre: fullNombre,
      apellidos: cleanApellidos || null,
      telefono: editClientForm.telefono,
      objetivo: editClientForm.objetivo
    };
    setSaving(true);
    try {
      await dbPatch(`clientes?id=eq.${editClient.id}`, payload);
      if (editClient.email) {
        await syncPersonalData(editClient.email, {
          nombre: fullNombre,
          apellidos: cleanApellidos || null,
          telefono: editClientForm.telefono
        }).catch(() => {});
      }
      setMsg("✓ Cliente actualizado");
      if (selected?.id === editClient.id) {
        setSelected(prev => prev ? { ...prev, ...payload } : prev);
      }
      setEditClient(null);
      loadClientes({ forceFresh: true });
    } catch (e) { setMsg("❌" + e.message); }
    setSaving(false);
  };

  const deleteClient = async () => {
    if (confirmDeleteText !=="ELIMINAR" || !editClient) return;
    const targetId = editClient.id;
    const targetAuthId = editClient.auth_id;
    const cliEmail = (editClient?.email || "").trim();
    const prevClientes = clientes;

    // 1. Cierre inmediato y actualización optimista instantánea (0 ms)
    deletingClientIdsRef.current.add(targetId);
    setClientes(prev => prev.filter(c => c.id !== targetId));
    if (selected?.id === targetId) setSelected(null);
    setEditClient(null);
    setShowConfirmDelete(false);
    setConfirmDeleteText("");
    updateQueryCache("clientes", (list) => Array.isArray(list) ? list.filter(c => c.id !== targetId) : list);
    setMsg("✓ Paciente eliminado permanentemente.");

    setSaving(true);
    try {
      await deletePatientAccount({
        clienteId: targetId,
        authId: targetAuthId,
        email: cliEmail
      });
      deletingClientIdsRef.current.delete(targetId);
      invalidateCache("clientes");
      invalidateCache("profiles");
      await loadClientes({ silent: true, forceFresh: true });
    } catch(e) {
      deletingClientIdsRef.current.delete(targetId);
      setClientes(prevClientes);
      setMsg("❌ Error eliminando:" + e.message);
    }
    setSaving(false);
  };

  const activarModoAtleta = async () => {
    if (myShadowClient) {
      onModoAtleta(myShadowClient);
      return;
    }
  };

  const getPatientRetention = useCallback((c) => {
    if (!c) return { isInactivo: false, isVenciendo: false, isVencido: false, daysInactive: null, daysToExpire: null, activeCycle: null, isAlDia: false, isNuevo: false };
    const now = new Date();
    
    // 1. Ciclo Activo
    const activeCycle = retentionData.activeCiclos?.find(ac => ac.cliente_id === c.id);
    let daysToExpire = null;
    let isVenciendo = false;
    let isVencido = false;
    
    if (activeCycle) {
      let semanas = 4;
      if (activeCycle.nombre && activeCycle.nombre.includes("|")) {
        const parsed = parseInt(activeCycle.nombre.split("|")[1], 10);
        if (!isNaN(parsed) && parsed > 0) semanas = parsed;
      }
      const startDate = new Date(activeCycle.fecha_inicio + "T12:00:00");
      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + (semanas * 7));
      const diffMs = endDate.getTime() - now.getTime();
      daysToExpire = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      isVenciendo = daysToExpire <= 3;
      isVencido = daysToExpire <= 0;
    }
    
    // 2. Inactividad
    const lastTime = retentionData.lastActivityMap?.[c.id];
    let daysInactive = null;
    let isInactivo = false;
    let isNuevo = false;
    
    if (lastTime) {
      const diffMs = now.getTime() - lastTime;
      daysInactive = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      isInactivo = daysInactive >= 5;
    } else if (c.created_at) {
      const regTime = new Date(c.created_at).getTime();
      const diffMs = now.getTime() - regTime;
      const daysSinceReg = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      if (daysSinceReg < 5) {
        isNuevo = true;
      } else {
        daysInactive = daysSinceReg;
        isInactivo = true;
      }
    }

    const isAlDia = !isInactivo && !isVenciendo && c.activo;

    return {
      activeCycle,
      daysToExpire,
      isVenciendo,
      isVencido,
      daysInactive,
      isInactivo,
      isNuevo,
      isAlDia
    };
  }, [retentionData]);

  const buildWhatsAppMessage = useCallback((c, templateType) => {
    const ret = getPatientRetention(c);
    const primerNombre = (c.nombre || "campeón").trim().split(" ")[0];
    const remitente = myProfile?.nombre_marca || myProfile?.nombre || "tu especialista";

    if (templateType === "cuestionario") {
      const appUrl = typeof window !== "undefined" ? window.location.origin : "https://flux-sport.com";
      return `¡Hola ${primerNombre}! 👋 Te saluda ${remitente}. Te recuerdo llenar tu cuestionario inicial en tu app FLUX antes de nuestra cita para tener listo tu plan personalizado: ${appUrl} 💪`;
    }

    if (templateType === "inactividad") {
      const diasTxt = ret.daysInactive ? `llevas ${ret.daysInactive} días` : "llevas unos días";
      return `¡Hola ${primerNombre}! 👋 Te escribe ${remitente}. Noté que ${diasTxt} sin registrar tus comidas o entrenamientos en tu app FLUX. ¿Cómo te has sentido? ¿Se te ha complicado algún ejercicio o comida? Recuerda que estoy aquí para apoyarte y podemos hacer cualquier ajuste que necesites 💪`;
    }

    if (templateType === "renovacion") {
      const estadoCiclo = ret.isVencido 
        ? "ha finalizado" 
        : (ret.daysToExpire === 0 ? "finaliza hoy" : `está por concluir (le quedan ${ret.daysToExpire} día${ret.daysToExpire > 1 ? 's' : ''})`);
      return `¡Hola ${primerNombre}! 🎯 Te escribe ${remitente}. Tu plan actual de entrenamiento y nutrición ${estadoCiclo}. ¡Muchas felicidades por el esfuerzo y constancia en el proceso! 🚀 ¿Cuándo tienes un espacio para agendar tu cita de valoración y preparar tu siguiente ciclo con nuevos objetivos?`;
    }

    if (templateType === "bienvenida") {
      return `¡Hola ${primerNombre}! 🎉 ¡Te damos la bienvenida a FLUX! Ya tienes activo tu plan. Recuerda entrar a tu app para consultar tus rutinas de entrenamiento y nutrición. Cualquier duda que tengas sobre cómo registrar tus avances, aquí estoy para ayudarte 🙌`;
    }

    // templateType === "seguimiento" o default
    return `¡Hola ${primerNombre}! 👋 Te saluda ${remitente}. Paso a saludarte y ver cómo vas con tu plan esta semana. ¿Tienes alguna duda con tus entrenamientos o tu alimentación? ¡A seguir con toda la motivación! 💥`;
  }, [getPatientRetention, myProfile]);

  const getWhatsAppUrl = (phone, text) => {
    const cleanPhone = sanitizeWhatsAppPhone(phone);
    if (!cleanPhone) return "";
    if (!text) return `https://wa.me/${cleanPhone}`;
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  };

  useEffect(() => {
    const onExpUpdated = () => {
      loadClientes({ silent: true, forceFresh: true });
    };
    window.addEventListener("flux:expediente-updated", onExpUpdated);

    const onProfileUpd = (e) => {
      if (e.detail) {
        setMyProfile(p => ({ ...(p || {}), ...e.detail }));
      }
    };
    window.addEventListener("flux:profile-updated", onProfileUpd);
    return () => {
      window.removeEventListener("flux:expediente-updated", onExpUpdated);
      window.removeEventListener("flux:profile-updated", onProfileUpd);
    };
  }, [loadClientes]);

  const activeCount = clientes.filter(c => c.activo).length;
  const inactivosCount = clientes.filter(c => c.activo && getPatientRetention(c).isInactivo).length;
  const venciendoCount = clientes.filter(c => c.activo && getPatientRetention(c).isVenciendo).length;
  const alDiaCount = clientes.filter(c => c.activo && getPatientRetention(c).isAlDia).length;

  const filteredClientes = clientes.filter(c => {
    const matchesSearch = 
      c.nombre?.toLowerCase().includes(searchClientes.toLowerCase()) ||
      c.email?.toLowerCase().includes(searchClientes.toLowerCase());
    if (!matchesSearch) return false;

    if (filtroRetencion === "inactivos") return c.activo && getPatientRetention(c).isInactivo;
    if (filtroRetencion === "venciendo") return c.activo && getPatientRetention(c).isVenciendo;
    if (filtroRetencion === "al_dia") return c.activo && getPatientRetention(c).isAlDia;
    return true;
  });

  const [staffCustomRoles, setStaffCustomRoles] = useState(() => {
    try {
      const saved = localStorage.getItem("flux_staff_roles_v4");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_STAFF_ROLES;
  });

  useEffect(() => {
    if (role !== "staff") return;
    dbGet("staff_roles?activo=eq.true&order=nombre.asc")
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          setStaffCustomRoles(rows);
          try {
            localStorage.setItem("flux_staff_roles_v4", JSON.stringify(rows));
          } catch {}
        }
      })
      .catch(() => {});
  }, [role]);

  const staffModules = (() => {
    if (role !== "staff") return [];
    const esp = myProfile?.especialidad || session?.data?.especialidad || "staff_general";
    const found = staffCustomRoles.find((r) => r.id === esp);
    if (found && Array.isArray(found.modulos) && found.modulos.length > 0) {
      return found.modulos;
    }
    return ["clientes", "aprobaciones", "biblioteca", "tienda"];
  })();

  const staffHasPasos = role !== "staff" || staffModules.includes("pasos");

  useEffect(() => {
    if (!personalAthleteId || role === "administrativo" || !staffHasPasos || typeof window === "undefined") return;
    try {
      window.FluxStepsNative?.setOwnerClient?.(String(personalAthleteId));
    } catch {
      // Ignore bridge errors
    }
  }, [personalAthleteId, role, staffHasPasos]);

  const staffHasProgresoFull = role !== "staff" || staffModules.includes("progreso_atleta");
  const staffHasPersonalProgreso = role !== "staff" || staffHasPasos || staffHasProgresoFull;
  const staffAllowedProgresoViews =
    role !== "staff"
      ? null
      : staffHasProgresoFull && staffHasPasos
      ? null
      : staffHasProgresoFull
      ? ["metricas", "muscular", "galeria"]
      : staffHasPasos
      ? ["actividad"]
      : [];

  const STAFF_ALL_CATALOG_ITEMS = [
    { id:"clientes",         label:"Directorio",          mobileLabel:"Directorio", group:"Operación", icon: <Users size={18} strokeWidth={1.5} />, activeAliases: ["programar"] },
    { id:"aprobaciones",     label:"Aprobaciones",        mobileLabel:"Altas",      group:"Operación", icon: <UserCheck size={18} strokeWidth={1.5} /> },
    { id:"pagos",            label:"Control de Ingresos", mobileLabel:"Ingresos",   group:"Operación", icon: <Banknote size={18} strokeWidth={1.5} /> },
    { id:"agenda",           label:"Agenda",              mobileLabel:"Agenda",     group:"Operación", icon: <CalendarDays size={18} strokeWidth={1.5} /> },
    { id:"tienda",           label:"Tienda",              mobileLabel:"Tienda",     group:"Operación", icon: <ShoppingBag size={18} strokeWidth={1.5} /> },
    { id:"equipo",           label:"Mi Equipo",           mobileLabel:"Equipo",     group:"Operación", icon: <UsersRound size={18} strokeWidth={1.5} /> },
    { id:"biblioteca",       label:"Biblioteca",          mobileLabel:"Biblioteca", group:"Operación", icon: <Folder size={18} strokeWidth={1.5} /> },
    { id:"plantillas",       label:"Mis Plantillas",      mobileLabel:"Plantillas", group:"Operación", icon: <Bookmark size={18} strokeWidth={1.5} /> },
    {
      id:"mi_entrenamiento",
      label:"Mi Plan",
      mobileLabel:"Mi Espacio",
      group:"Mi Entreno",
      activeAliases: ["mi_entrenamiento", "nutricion", "entrenamiento", "pasos", "progreso_atleta"],
      icon: <Activity size={18} strokeWidth={1.5} />,
    },
    { id:"nutricion",        label:"Nutrición",           group:"Mi Entreno", hideOnMobile: true, icon: <UtensilsCrossed size={18} strokeWidth={1.5} /> },
    { id:"entrenamiento",    label:"Entrenamiento",       group:"Mi Entreno", hideOnMobile: true, icon: <Dumbbell size={18} strokeWidth={1.5} /> },
    { id:"progreso_atleta",  label:"Progreso",            group:"Mi Entreno", hideOnMobile: true, icon: <Camera size={18} strokeWidth={1.5} /> },
  ];

  const staffAllowedCatalog = role === "staff"
    ? STAFF_ALL_CATALOG_ITEMS.filter((item) => {
        if (item.id === "plantillas") return staffModules.includes("plantillas") || staffModules.includes("clientes");
        if (item.id === "progreso_atleta") return staffModules.includes("progreso_atleta") || staffHasPasos;
        if (!staffModules.includes(item.id)) return false;
        if (item.id === "nutricion") return personalServices.nutricion;
        if (item.id === "entrenamiento") return personalServices.entrenamiento;
        return true;
      })
    : [];

  const staffOpsForMobile = staffAllowedCatalog.filter((i) => i.group === "Operación");
  const staffHasPersonalSpace = staffAllowedCatalog.some((i) => i.id === "mi_entrenamiento");
  const staffMobilePrimaryIds = new Set(["inicio"]);
  const maxStaffOpsMobile = staffHasPersonalSpace ? 3 : 4;
  staffOpsForMobile.slice(0, maxStaffOpsMobile).forEach((i) => staffMobilePrimaryIds.add(i.id));
  if (staffHasPersonalSpace) {
    staffMobilePrimaryIds.add("mi_entrenamiento");
  } else if (staffAllowedCatalog.some((i) => i.id === "progreso_atleta")) {
    staffMobilePrimaryIds.add("progreso_atleta");
  }

  const RAW_SIDEBAR_ITEMS = isCivil ? [
    { id:"inicio",          label:"Inicio",        icon: <Home size={18} strokeWidth={1.5} /> },
    ...(personalServices.nutricion ? [{ id:"nutricion",     label:"Nutrición",     icon: <UtensilsCrossed size={18} strokeWidth={1.5} /> }] : []),
    ...(personalServices.entrenamiento ? [{ id:"entrenamiento", label:"Entrenamiento", mobileLabel:"Entreno", icon: <Dumbbell size={18} strokeWidth={1.5} /> }] : []),
    { id:"progreso_atleta", label:"Progreso",      icon: <Camera size={18} strokeWidth={1.5} /> },
    { id:"mi_plan",         label:"Mi Plan",       icon: <Activity size={18} strokeWidth={1.5} /> },
  ]
  : role === "staff"
    ? [
        { id:"inicio", label:"Inicio", mobileLabel:"Inicio", group:"Operación", icon: <Home size={18} strokeWidth={1.5} /> },
        ...staffAllowedCatalog.map((item) =>
          staffMobilePrimaryIds.has(item.id) ? item : { ...item, hideOnMobile: true }
        ),
      ]
    : role === "administrativo"
      ? [
          { id:"inicio",   label:"Inicio",    mobileLabel:"Inicio",    group:"Recepción", icon: <Home size={18} strokeWidth={1.5} /> },
          { id:"clientes", label:"Pacientes", mobileLabel:"Pacientes", group:"Recepción", activeAliases: ["programar"], icon: <Users size={18} strokeWidth={1.5} /> },
          { id:"agenda",   label:"Agenda",    mobileLabel:"Agenda",    group:"Recepción", icon: <CalendarDays size={18} strokeWidth={1.5} /> },
        ]
      : isNutriRole
        ? [
            { id:"inicio",           label:"Inicio",         mobileLabel:"Inicio",     group:"Consultorio", icon: <Home size={18} strokeWidth={1.5} /> },
            { id:"clientes",         label:"Pacientes",      mobileLabel:"Pacientes",  group:"Consultorio", activeAliases: ["programar"], icon: <Users size={18} strokeWidth={1.5} /> },
            { id:"agenda",           label:"Agenda",         mobileLabel:"Agenda",     group:"Consultorio", icon: <CalendarDays size={18} strokeWidth={1.5} /> },
            { id:"plantillas",       label:"Mis Plantillas", mobileLabel:"Plantillas", group:"Consultorio", icon: <Bookmark size={18} strokeWidth={1.5} /> },
            {
              id:"mi_entrenamiento",
              label:"Mi Plan",
              mobileLabel:"Mi Espacio",
              group:"Mi Entreno",
              mobileActiveAliases: ["mi_entrenamiento", "nutricion", "entrenamiento", "pasos", "progreso_atleta"],
              icon: <Activity size={18} strokeWidth={1.5} />,
            },
            ...(personalServices.nutricion ? [{ id:"nutricion",     label:"Nutrición",     group:"Mi Entreno", hideOnMobile: true, icon: <UtensilsCrossed size={18} strokeWidth={1.5} /> }] : []),
            ...(personalServices.entrenamiento ? [{ id:"entrenamiento", label:"Entrenamiento", group:"Mi Entreno", hideOnMobile: true, icon: <Dumbbell size={18} strokeWidth={1.5} /> }] : []),
            { id:"progreso_atleta",  label:"Progreso",       group:"Mi Entreno", hideOnMobile: true, icon: <Camera size={18} strokeWidth={1.5} /> },
            { id:"equipo",           label:"Mi Equipo",      group:"Clínica",    hideOnMobile: true, icon: <UsersRound size={18} strokeWidth={1.5} /> },
          ]
      : [
          { id:"inicio",           label:"Inicio",              mobileLabel:"Inicio",     group:"Plataforma",  icon: <Home size={18} strokeWidth={1.5} /> },
          { id:"clientes",         label: isSuperadmin ? "Directorio" : "Pacientes", mobileLabel: isSuperadmin ? "Directorio" : "Pacientes", group:"Plataforma", activeAliases: ["programar"], icon: <Users size={18} strokeWidth={1.5} /> },
          ...(isSuperadmin ? [
            { id:"aprobaciones",   label:"Aprobaciones",        mobileLabel:"Altas",      group:"Plataforma",  icon: <UserCheck size={18} strokeWidth={1.5} /> },
            { id:"pagos",          label:"Control de Ingresos", mobileLabel:"Ingresos",   group:"Plataforma",  icon: <Banknote size={18} strokeWidth={1.5} /> },
            { id:"tienda",         label:"Tienda",              group:"Plataforma",  hideOnMobile: true, icon: <ShoppingBag size={18} strokeWidth={1.5} /> },
            { id:"biblioteca",     label:"Biblioteca",          group:"Plataforma",  hideOnMobile: true, icon: <Folder size={18} strokeWidth={1.5} /> },
          ] : []),
          { id:"equipo",           label:"Mi Equipo",           group:"Plataforma",  hideOnMobile: true, icon: <UsersRound size={18} strokeWidth={1.5} /> },
          { id:"agenda",           label:"Agenda",              group:"Consultorio", hideOnMobile: true, icon: <CalendarDays size={18} strokeWidth={1.5} /> },
          { id:"plantillas",       label:"Mis Plantillas",      group:"Consultorio", hideOnMobile: true, icon: <Bookmark size={18} strokeWidth={1.5} /> },
          {
            id:"mi_entrenamiento",
            label:"Mi Plan",
            mobileLabel:"Mi Espacio",
            group:"Mi Entreno",
            mobileActiveAliases: ["mi_entrenamiento", "nutricion", "entrenamiento", "pasos", "progreso_atleta"],
            icon: <Activity size={18} strokeWidth={1.5} />,
          },
          ...(personalServices.nutricion ? [{ id:"nutricion",     label:"Nutrición",     group:"Mi Entreno", hideOnMobile: true, icon: <UtensilsCrossed size={18} strokeWidth={1.5} /> }] : []),
          ...(personalServices.entrenamiento ? [{ id:"entrenamiento", label:"Entrenamiento", group:"Mi Entreno", hideOnMobile: true, icon: <Dumbbell size={18} strokeWidth={1.5} /> }] : []),
          { id:"progreso_atleta",  label:"Progreso",            group:"Mi Entreno", hideOnMobile: true, icon: <Camera size={18} strokeWidth={1.5} /> },
        ];

  const PERSONAL_ALIAS_IDS = new Set(["mi_entrenamiento", "nutricion", "entrenamiento", "pasos", "progreso_atleta"]);
  const mobilePrimaryTabIds = RAW_SIDEBAR_ITEMS.filter((item) => !item.hideOnMobile).map((item) => item.id);
  const mobileHiddenOperationalIds = RAW_SIDEBAR_ITEMS
    .filter((item) => item.hideOnMobile && !PERSONAL_ALIAS_IDS.has(item.id))
    .map((item) => item.id);
  const isMobileHiddenTab = (id) => mobileHiddenOperationalIds.includes(id);

  const SIDEBAR_ITEMS = RAW_SIDEBAR_ITEMS.map((item) =>
    item.id === "inicio" && mobileHiddenOperationalIds.length > 0
      ? { ...item, mobileActiveAliases: mobileHiddenOperationalIds }
      : item
  );

  useBackButton(isMobileHiddenTab(tab), () => handleSetTab("inicio"), 6);

  const firstStaffTab = role === "staff" ? (SIDEBAR_ITEMS[0]?.id || "inicio") : null;
  const isStaffTabAllowed = role !== "staff" || tab === "perfil" || tab === "programar" || SIDEBAR_ITEMS.some((item) => item.id === tab) || (tab === "pasos" && staffHasPasos);

  useEffect(() => {
    if (role === "staff" && !isStaffTabAllowed && firstStaffTab) {
      setTab(firstStaffTab);
    }
  }, [role, isStaffTabAllowed, firstStaffTab]);

  const staffHasMiPlan = isCivil || role !== "staff" || staffModules.includes("mi_entrenamiento");
  const canShowPersonalNutri = personalServices.nutricion && (isCivil || role !== "staff" || staffModules.includes("nutricion"));
  const canShowPersonalEntreno = personalServices.entrenamiento && (isCivil || role !== "staff" || staffModules.includes("entrenamiento"));

  useEffect(() => {
    if (role === "administrativo") {
      if (["mi_entrenamiento", "nutricion", "entrenamiento", "pasos", "progreso_atleta"].includes(tab)) {
        setTab("inicio");
      }
      return;
    }
    if (role !== "administrativo" && tab === "pasos") {
      setProgresoSectionReq((p) => ({ view: "actividad", nonce: (p?.nonce || 0) + 1 }));
      setTab("progreso_atleta");
      return;
    }
    if (!personalCycleLoaded) return;
    const fallbackTab = isCivil ? "inicio" : (staffHasMiPlan ? "mi_entrenamiento" : (staffHasPersonalProgreso ? "progreso_atleta" : "inicio"));
    if (tab === "nutricion" && !canShowPersonalNutri) {
      setTab(canShowPersonalEntreno ? "entrenamiento" : fallbackTab);
    } else if (tab === "entrenamiento" && !canShowPersonalEntreno) {
      setTab(canShowPersonalNutri ? "nutricion" : fallbackTab);
    }
  }, [tab, personalCycleLoaded, canShowPersonalNutri, canShowPersonalEntreno, staffHasMiPlan, staffHasPersonalProgreso, isCivil, role]);

  const handlePaymentUploaded = async () => {
    try {
      const cfgRows = await dbGet("configuracion_plataforma?id=eq.1&select=landing_config").catch(() => []);
      const overrideMode = cfgRows?.[0]?.landing_config?.nutri_status_overrides?.[myId];
      if (overrideMode === "forzar_inactivo") return;
    } catch {
      // ignore
    }
    setBloqueado(false);
    setDiasGracia(false);
    if (myId) {
      await dbPatch(`profiles?id=eq.${myId}`, { bloqueado: false });
    }
  };


  if (bloqueado && tab !== "perfil") {
    return <BloqueadoNutriologo onLogout={onLogout} onGoToMembresia={() => handleSetTab("membresia")} />;
  }

  return (
    <AppLayout
      nav={SIDEBAR_ITEMS}
      active={tab === "programar" ? "clientes" : tab}
      setActive={handleSetTab}
      brand={brand}
      onLogout={onLogout}
      session={session}
      showMobileAjustesTab={false}
      hideMobileBottomBar={tab === "programar"}
      userAvatar={myProfile?.avatar_url || session?.data?.avatar_url || session?.avatar_url}
      multiRoles={multiRoles}
      onChangeRole={onChangeRole}
    >
      {diasGracia && !isCivil && tab !== "inicio" && (
        <button
          type="button"
          onClick={() => handleSetTab("membresia")}
          className="w-full bg-red-500 hover:bg-red-600 transition-colors text-white p-3 text-center text-sm font-bold animate-pulse z-50 relative shrink-0 flex items-center justify-center gap-2 cursor-pointer"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-yellow-200" />
          <span>Tu suscripción vence pronto. Sube tu comprobante en Ajustes → Mi Membresía antes de 48 horas para evitar la suspensión.</span>
        </button>
      )}
      {/* Barra contextual móvil para navegar dentro de Mi Espacio sin saturar la barra inferior */}
      {!isCivil && role !== "administrativo" && ["mi_entrenamiento", "nutricion", "entrenamiento", "progreso_atleta"].includes(tab) && (
        <div className="md:hidden shrink-0 bg-white border-b border-[#E2E8F0] px-3 py-2 flex items-center gap-1.5 overflow-x-auto scroll-hide">
          {[
            { id: "mi_entrenamiento", label: "Mi Plan", show: staffHasMiPlan },
            { id: "nutricion", label: "Nutrición", show: canShowPersonalNutri },
            { id: "entrenamiento", label: "Entreno", show: canShowPersonalEntreno },
            { id: "progreso_atleta", label: "Progreso", show: staffHasPersonalProgreso },
          ]
            .filter((item) => item.show)
            .map((item) => {
              const activeSub = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSetTab(item.id)}
                  className={`h-[34px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    activeSub
                      ? "bg-[var(--brand-primary)] text-white shadow-xs"
                      : "bg-[#F0F4FA] text-[#6B7A8D] hover:text-[#0B1929]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
        </div>
      )}
      {isNutriRole && (tab === "inicio" || visitedTabs.has("inicio")) && (
        <div className={tab === "inicio" ? "flex-1 flex flex-col bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-6xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <InicioConsultorio
              profileId={myId}
              clinicOwnerId={clinicOwnerId}
              myProfile={myProfile}
              session={session}
              role={role}
              clientes={clientes}
              getPatientRetention={getPatientRetention}
              buildWhatsAppMessage={buildWhatsAppMessage}
              getWhatsAppUrl={getWhatsAppUrl}
              onSelectClient={(c) => { setSelected(c); setTab("programar"); }}
              onOpenWaSheet={(c) => setSelectedWaClient(c)}
              onNewClient={() => setShowNewClient(true)}
              onNavigateTab={(nextTab, opts) => {
                if (opts?.filtro) setFiltroRetencion(opts.filtro);
                handleSetTab(nextTab);
              }}
              onOpenAjustes={(section = "cuenta") => {
                if (section === "membresia") {
                  handleSetTab("membresia");
                  return;
                }
                setAjustesSection(section);
                handleSetTab("perfil");
              }}
              hasMultipleRoles={canSwitchRoles(multiRoles, role, myProfile || { id: myId })}
              multiRoles={multiRoles}
              onChangeRole={onChangeRole}
              personalActiveCycle={personalActiveCycle}
              personalServices={personalServices}
              myShadowClient={myShadowClient}
              diasGracia={diasGracia}
              setMsg={setMsg}
              isActive={tab === "inicio"}
            />
          </Suspense>
        </div>
      )}
      {!isCivil && !isNutriRole && (isSuperadmin || role === "staff" || role === "administrativo") && (tab === "inicio" || visitedTabs.has("inicio")) && (
        <div className={tab === "inicio" ? "flex-1 flex flex-col bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-6xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <InicioOperativo
              profileId={myId}
              clinicOwnerId={clinicOwnerId}
              myProfile={myProfile}
              session={session}
              role={role}
              isSuperadmin={isSuperadmin}
              staffModules={staffModules}
              staffHasPasos={staffHasPasos}
              mobilePrimaryTabIds={mobilePrimaryTabIds}
              clientes={clientes}
              getPatientRetention={getPatientRetention}
              buildWhatsAppMessage={buildWhatsAppMessage}
              getWhatsAppUrl={getWhatsAppUrl}
              onOpenWaSheet={(c) => setSelectedWaClient(c)}
              onNewClient={() => setShowNewClient(true)}
              onNavigateTab={(nextTab, opts) => {
                if (opts?.filtro) setFiltroRetencion(opts.filtro);
                handleSetTab(nextTab);
              }}
              onOpenAjustes={(section = "cuenta") => {
                if (section === "comisiones") {
                  handleSetTab("comisiones");
                  return;
                }
                setAjustesSection(section);
                handleSetTab("perfil");
              }}
              hasMultipleRoles={canSwitchRoles(multiRoles, role, myProfile || { id: myId })}
              multiRoles={multiRoles}
              onChangeRole={onChangeRole}
              personalActiveCycle={personalActiveCycle}
              personalServices={personalServices}
              myShadowClient={myShadowClient}
              setMsg={setMsg}
              isActive={tab === "inicio"}
            />
          </Suspense>
        </div>
      )}
      {/* Toast Notification (visible en móvil y escritorio, por encima de modales y alertas) */}
      {msg && (
        <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] md:top-5 left-1/2 -translate-x-1/2 z-[260] w-[calc(100vw-1.5rem)] md:w-max max-w-md md:max-w-lg animate-in slide-in-from-top-4 duration-200 pointer-events-auto">
          <div className="bg-white px-4 py-3 rounded-2xl shadow-xl border border-[#E2E8F0] flex items-center gap-3">
            <span className="text-xs md:text-sm font-medium text-[#0B1929] break-words min-w-0 flex-1">{msg}</span>
            <button 
              type="button"
              onClick={() => setMsg("")} 
              className="text-[#6B7A8D] hover:text-[#0B1929] p-1.5 rounded-lg hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
              title="Cerrar notificación"
              aria-label="Cerrar notificación"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {!isCivil && tab ==="clientes" && (isSuperadmin || role ==="staff") ? (
        <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
          <DirectorioSuperadmin 
            myId={myId} 
            clientes={clientes} 
            loadClientes={loadClientes} 
            setMsg={setMsg} 
            setSelected={setSelected} 
            setTab={setTab}
            setEditClient={setEditClient}
            toggleActivo={toggleActivo}
            isSuperadmin={isSuperadmin}
          />
        </Suspense>
      ) : !isCivil && isNutriRole && (tab === "clientes" || tab === "programar" || visitedTabs.has("clientes") || visitedTabs.has("programar")) ? (
        <div className={(tab === "clientes" || tab === "programar") ? "flex-1 flex flex-col lg:flex-row min-h-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          {/* Panel Master Izquierdo (Móvil solo en tab clientes; Escritorio sticky lateral colapsable) */}
          <div
            className={`${
              tab === "clientes" ? "flex-1 flex flex-col" : "hidden lg:flex lg:flex-col"
            } ${
              masterCollapsed
                ? "lg:hidden"
                : "lg:flex-none lg:w-[330px] xl:w-[360px] lg:border-r lg:border-[#E2E8F0] lg:bg-white lg:sticky lg:top-0 lg:h-[calc(100dvh-env(safe-area-inset-top,0px))] lg:overflow-hidden"
            }`}
          >
            {/* Cabecera Master */}
            <div className="px-4 pt-3 pb-2.5 md:pt-6 md:pb-4 lg:px-4 lg:pt-5 lg:pb-3 bg-white border-0 md:border-b border-[#E2E8F0] flex flex-col gap-2.5 lg:gap-3 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="hidden md:block lg:hidden text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
                    Panel de Administración
                  </p>
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg md:text-2xl lg:text-lg font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                      Pacientes
                    </h1>
                    <span className="hidden lg:inline-flex text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#F0F4FA] text-[#6B7A8D]">
                      {activeCount}/{clientes.length}
                    </span>
                  </div>
                  <p className="hidden md:block lg:hidden text-sm text-[#6B7A8D] mt-1">
                    {activeCount} pacientes activos de {clientes.length} totales
                  </p>
                </div>

                {selected && (
                  <button
                    type="button"
                    onClick={() => setMasterCollapsed(true)}
                    className="hidden lg:inline-flex text-[11px] font-bold text-[#6B7A8D] hover:text-[#0B1929] px-2 py-1 rounded-lg hover:bg-[#F0F4FA] transition-colors cursor-pointer"
                    title="Ocultar lista de pacientes"
                  >
                    Ocultar
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 w-full">
                <div className="relative flex-1 min-w-0">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
                  <input
                    type="text"
                    placeholder="Buscar por nombre o email..."
                    value={searchClientes}
                    onChange={(e) => setSearchClientes(e.target.value)}
                    className="w-full bg-[#F0F4FA] text-[#0B1929] text-sm rounded-xl pl-9 pr-3 py-2.5 outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all placeholder:text-[#9BA5B0]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewClient(true)}
                  className="flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white h-[42px] px-3 sm:px-4 lg:px-3 rounded-xl text-sm font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0 cursor-pointer"
                  title="Nuevo Paciente"
                  aria-label="Nuevo Paciente"
                >
                  <Plus size={18} strokeWidth={2.5} className="shrink-0" />
                  <span className="hidden sm:inline lg:hidden">Nuevo Paciente</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 pt-0 overflow-x-auto scroll-hide pb-0.5 -mx-4 px-4 lg:mx-0 lg:px-0">
                {[
                  { key: "todos", label: `Todos (${clientes.length})`, Icon: null },
                  { key: "inactivos", label: `Inactivos >5d (${inactivosCount})`, Icon: AlertCircle },
                  { key: "venciendo", label: `Por Vencer (${venciendoCount})`, Icon: Clock },
                  { key: "al_dia", label: `Al Día (${alDiaCount})`, Icon: CheckCircle2 },
                ].map(({ key, label, Icon }) => {
                  const isSelectedFilter = filtroRetencion === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFiltroRetencion(key)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                        isSelectedFilter
                          ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                          : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#F0F4FA] hover:text-[#0B1929]"
                      }`}
                    >
                      {Icon && <Icon size={12} />}
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lista de Pacientes (Móvil compacto / Tablet grid / Desktop Master rows) */}
            <div className="flex-1 px-0 py-0 pb-28 md:p-6 lg:p-0 lg:pb-4 lg:overflow-y-auto">
              {loading ? (
                <div className="p-4">
                  <CardGridSkeleton count={6} />
                </div>
              ) : filteredClientes.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 px-6 text-center opacity-70">
                  <div className="w-14 h-14 bg-[#F0F4FA] rounded-full flex items-center justify-center mb-3">
                    <Users size={26} className="text-[#6B7A8D]" />
                  </div>
                  <h2 className="text-base font-bold text-[#0B1929] mb-1" style={{ fontFamily: "DM Sans" }}>
                    No se encontraron pacientes
                  </h2>
                  <p className="text-xs text-[#6B7A8D]">Agrega un nuevo paciente o cambia el filtro activo.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:flex lg:flex-col gap-0 md:gap-4 lg:gap-0 lg:divide-y lg:divide-[#F0F4FA]">
                  {filteredClientes.map((c) => {
                    const ret = getPatientRetention(c);
                    const clinRec = peekClinicalRecord(c.id);
                    const activeCycle = ret.activeCycle;
                    const cleanCycleName = activeCycle?.nombre ? activeCycle.nombre.split("|")[0].trim() : null;
                    const isIntakePending = clinRec?.solicitud_activa === "historia_inicial" && !clinRec?.anamnesis_completada;
                    const isCurrentMaster = selected?.id === c.id;
                    const dotCls = !c.activo
                      ? "bg-slate-400"
                      : ret.isInactivo
                      ? "bg-rose-500"
                      : ret.isVenciendo
                      ? "bg-amber-400"
                      : "bg-emerald-500";
                    const masterStatusText = !c.activo
                      ? "Suspendido"
                      : ret.isVenciendo
                      ? ret.isVencido
                        ? `Vencido ${Math.abs(ret.daysToExpire)}d`
                        : ret.daysToExpire === 0
                        ? "Vence hoy"
                        : `Vence en ${ret.daysToExpire}d`
                      : ret.isInactivo
                      ? `Inactivo ${ret.daysInactive || ""}d`
                      : isIntakePending
                      ? "Cuestionario pendiente"
                      : cleanCycleName || c.objetivo || "Activo y al día";

                    const waQuickUrl = c.telefono
                      ? getWhatsAppUrl(
                          c.telefono,
                          buildWhatsAppMessage(
                            c,
                            isIntakePending ? "cuestionario" : (ret.isVenciendo ? "renovacion" : (ret.isInactivo ? "inactividad" : (ret.isNuevo ? "bienvenida" : "seguimiento")))
                          )
                        )
                      : "";

                    const openClientDetail = () => {
                      setSelected(c);
                      if (typeof window !== "undefined" && window.innerWidth < 1024) {
                        setTab("programar");
                      }
                    };

                    const patientRowMenuItems = [
                      {
                        id: "open",
                        label: "Abrir expediente y plan",
                        icon: <ClipboardList size={15} />,
                        onClick: openClientDetail,
                      },
                      {
                        id: "wa_templates",
                        label: "Plantillas de WhatsApp",
                        icon: <MessageCircle size={15} />,
                        hidden: !c.telefono,
                        onClick: () => setSelectedWaClient(c),
                      },
                      {
                        id: "edit",
                        label: "Editar datos del paciente",
                        icon: <Edit2 size={15} />,
                        onClick: () => setEditClient(c),
                      },
                      {
                        id: "toggle_active",
                        label: c.activo ? "Suspender acceso" : "Reactivar paciente",
                        icon: <AlertCircle size={15} />,
                        danger: Boolean(c.activo),
                        onClick: () => toggleActivo(c),
                      },
                    ];

                    return (
                      <div
                        key={c.id}
                        onClick={openClientDetail}
                        className={`cursor-pointer group transition-all overflow-hidden ${
                          isCurrentMaster
                            ? "lg:bg-[var(--brand-primary)]/[0.08] lg:border-l-4 lg:border-l-[var(--brand-primary)] bg-white rounded-none md:rounded-2xl lg:rounded-none"
                            : "lg:hover:bg-[#F7F9FC] lg:border-l-4 lg:border-l-transparent bg-white rounded-none md:rounded-2xl lg:rounded-none"
                        }`}
                      >
                        {/* Vista Móvil y Tablet (< lg): Limpia estilo WhatsApp + Regla 1 + ⋮ */}
                        <div className="px-4 py-3 md:p-4 lg:hidden flex items-center gap-3">
                          <div className="relative shrink-0">
                            {c.avatar_url || c.foto_url ? (
                              <CachedImage
                                src={c.avatar_url || c.foto_url}
                                alt={c.nombre}
                                className="w-11 h-11 rounded-2xl object-cover border border-[rgba(15,23,42,0.08)] bg-[#F7F9FC]"
                                fallback={
                                  <div className="w-11 h-11 rounded-2xl bg-[#F3F6FA] flex items-center justify-center text-[var(--brand-primary)] font-bold text-sm">
                                    {getInitials(c.nombre)}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-2xl bg-[#F3F6FA] flex items-center justify-center text-[var(--brand-primary)] font-bold text-sm">
                                {getInitials(c.nombre)}
                              </div>
                            )}
                            <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${dotCls}`} />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <h3 className="font-semibold text-[#0B1929] text-[15px] leading-tight truncate group-hover:text-[var(--brand-primary)] transition-colors" title={c.nombre}>
                                {formatShortName(c.nombre, c.apellidos)}
                              </h3>
                              {c.activo && ret.isNuevo && (
                                <span className="text-[10px] font-bold text-[var(--brand-primary)] shrink-0">· Nuevo</span>
                              )}
                            </div>
                            <p className={`text-xs truncate mt-0.5 ${
                              !c.activo ? "text-[#6B7A8D]" : ret.isInactivo ? "text-rose-600 font-medium" : ret.isVenciendo ? "text-amber-700 font-medium" : "text-[#6B7A8D]"
                            }`}>
                              {masterStatusText}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                            {waQuickUrl && (
                              <a
                                href={waQuickUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-[#25D366] text-[#16A34A] hover:text-white flex items-center justify-center transition-colors shrink-0"
                                title="Enviar WhatsApp rápido"
                                aria-label="Enviar WhatsApp rápido"
                              >
                                <MessageCircle size={16} />
                              </a>
                            )}
                            <ActionMenu
                              title={formatShortName(c.nombre, c.apellidos)}
                              size="md"
                              variant="subtle"
                              isActive={tab === "clientes"}
                              buttonLabel={`Acciones para ${c.nombre}`}
                              items={patientRowMenuItems}
                            />
                          </div>
                        </div>

                        {/* Fila Master de Escritorio (lg+) */}
                        <div className="hidden lg:flex items-center gap-3 px-4 py-3">
                          <div className="relative shrink-0">
                            {c.avatar_url || c.foto_url ? (
                              <CachedImage
                                src={c.avatar_url || c.foto_url}
                                alt={c.nombre}
                                className="w-10 h-10 rounded-xl object-cover border border-[rgba(15,23,42,0.08)] bg-[#F7F9FC]"
                                fallback={
                                  <div className="w-10 h-10 rounded-xl bg-[#F3F6FA] flex items-center justify-center text-[var(--brand-primary)] font-bold text-xs">
                                    {getInitials(c.nombre)}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-[#F3F6FA] flex items-center justify-center text-[var(--brand-primary)] font-bold text-xs">
                                {getInitials(c.nombre)}
                              </div>
                            )}
                            <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${dotCls}`} />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1.5">
                              <h3 className={`text-sm font-semibold truncate transition-colors ${isCurrentMaster ? "text-[var(--brand-primary)]" : "text-[#0B1929] group-hover:text-[var(--brand-primary)]"}`} title={c.nombre}>
                                {formatShortName(c.nombre, c.apellidos)}
                              </h3>
                              {c.activo && ret.isNuevo && (
                                <span className="text-[10px] font-bold text-[var(--brand-primary)] shrink-0">
                                  Nuevo
                                </span>
                              )}
                            </div>
                            <p className={`text-[11px] truncate mt-0.5 ${
                              ret.isInactivo ? "text-rose-600 font-medium" : ret.isVenciendo ? "text-amber-700 font-medium" : "text-[#6B7A8D]"
                            }`}>
                              {masterStatusText}
                            </p>
                          </div>

                          <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                            <ActionMenu
                              title={formatShortName(c.nombre, c.apellidos)}
                              size="sm"
                              variant="ghost"
                              isActive={tab === "clientes" || tab === "programar"}
                              buttonLabel={`Acciones para ${c.nombre}`}
                              items={patientRowMenuItems}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Panel Detail Derecho (Escritorio lado a lado; Móvil pantalla completa al seleccionar) */}
          <div className={`${tab === "programar" ? "flex" : "hidden lg:flex"} flex-1 min-w-0 flex-col bg-[#F7F9FC]`}>
            {selected ? (
              <Suspense fallback={<div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>}>
                <ProgramarCliente
                  key={`programar_${selected?.id || "empty"}`}
                  clientes={clientes}
                  selected={selected}
                  setSelected={setSelected}
                  onBackToList={() => { setSelected(null); setTab("clientes"); }}
                  onToggleMaster={() => setMasterCollapsed((v) => !v)}
                  isMasterCollapsed={masterCollapsed}
                  showMasterToggle={true}
                  onEditClient={(c) => setEditClient(c)}
                  setMsg={setMsg}
                  biblioteca={biblioteca}
                  profileId={myId}
                />
              </Suspense>
            ) : (
              <div className="hidden lg:flex flex-1 flex-col items-center justify-center p-10 text-center">
                <div className="w-16 h-16 rounded-2xl bg-white border border-[#E2E8F0] shadow-xs flex items-center justify-center mb-4">
                  <Users size={28} className="text-[var(--brand-primary)]" />
                </div>
                <h2 className="text-lg font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                  Selecciona un paciente
                </h2>
                <p className="text-sm text-[#6B7A8D] max-w-sm mt-1">
                  Elige un paciente de la lista izquierda para consultar o editar su evaluación, plan nutricional y rutina en tiempo real.
                </p>
                <div className="flex items-center gap-2.5 mt-5">
                  {masterCollapsed && (
                    <button
                      type="button"
                      onClick={() => setMasterCollapsed(false)}
                      className="h-[42px] px-4 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-sm font-bold text-[#0B1929] transition-colors cursor-pointer"
                    >
                      Mostrar lista de pacientes
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNewClient(true)}
                    className="h-[42px] px-4 rounded-xl bg-[var(--brand-primary)] text-white text-sm font-bold shadow-sm hover:opacity-90 transition-opacity flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={16} />
                    <span>Nuevo Paciente</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : !isCivil && role === "administrativo" && (tab === "clientes" || visitedTabs.has("clientes")) && (
        <div className={tab === "clientes" ? "flex-1 flex flex-col bg-white md:bg-[#F7F9FC]" : "hidden"}>
          {/* Header */}
          <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-8 md:pb-6 bg-white flux-hairline-b flex flex-col gap-2.5 md:gap-4">
            {/* Cabecera superior: Título */}
            <div className="flex items-start justify-between">
              <div>
                <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
                  Panel de Administración
                </p>
                <h1 className="text-lg md:text-2xl font-bold text-[#0B1929]" style={{ fontFamily:"DM Sans" }}>
                  Pacientes
                </h1>
                <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
                  {activeCount} pacientes activos de {clientes.length} totales
                </p>
              </div>
            </div>
            
            {/* Controles de búsqueda y acción */}
            <div className="flex items-center gap-2 sm:gap-3 w-full">
              <div className="relative flex-1 min-w-0">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
                <input
                  type="text"
                  placeholder="Buscar por nombre o email..."
                  value={searchClientes}
                  onChange={(e) => setSearchClientes(e.target.value)}
                  className="w-full bg-[#F0F4FA] text-[#0B1929] text-sm rounded-xl pl-9 pr-4 py-2.5 outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all placeholder:text-[#9BA5B0]"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowNewClient(true)}
                className="flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white h-[42px] px-3 sm:px-4 rounded-xl text-sm font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0 cursor-pointer"
                title="Nuevo Paciente"
                aria-label="Nuevo Paciente"
              >
                <Plus size={18} strokeWidth={2.5} className="shrink-0" />
                <span className="hidden sm:inline">Nuevo Paciente</span>
              </button>
            </div>

            {/* Píldoras de filtro por Retención y Estado (scroll horizontal estilo agenda) */}
            <div className="flex items-center gap-2 pt-0 overflow-x-auto scroll-hide pb-0.5 -mx-4 px-4 md:mx-0 md:px-0">
              {[
                { key: "todos", label: `Todos (${clientes.length})`, Icon: null },
                { key: "inactivos", label: `Inactivos >5d (${inactivosCount})`, Icon: AlertCircle },
                { key: "venciendo", label: `Por Vencer (${venciendoCount})`, Icon: Clock },
                { key: "al_dia", label: `Al Día (${alDiaCount})`, Icon: CheckCircle2 },
              ].map(({ key, label, Icon }) => {
                const isSelected = filtroRetencion === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFiltroRetencion(key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                        : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#F0F4FA] hover:text-[#0B1929]"
                    }`}
                  >
                    {Icon && <Icon size={13} />}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lista de Clientes */}
          <div className="flex-1 px-0 py-0 pb-28 md:p-8">
            {loading ? (
              <CardGridSkeleton count={6} />
            ) : filteredClientes.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center opacity-60">
                <div className="w-16 h-16 bg-[#E2E8F0] rounded-full flex items-center justify-center mb-4">
                  <Users size={32} className="text-[#6B7A8D]" />
                </div>
                <h2 className="text-xl font-bold text-[#0B1929] mb-2" style={{ fontFamily:"DM Sans" }}>
                  No se encontraron pacientes
                </h2>
                <p className="text-sm text-[#6B7A8D]">Agrega un nuevo paciente para comenzar.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-0 md:gap-4 divide-y divide-[rgba(15,23,42,0.06)] md:divide-y-0">
                {filteredClientes.map((c) => {
                  const ret = getPatientRetention(c);

                  const clinRec = peekClinicalRecord(c.id);
                  const edad = calcEdadFromBirthdate(c.fecha_nacimiento || clinRec?.anamnesis?.fecha_nacimiento, null);
                  const generoRaw = c.genero || clinRec?.anamnesis?.genero;
                  const genero = generoRaw ? (generoRaw.toLowerCase().startsWith("m") ? "Masculino" : generoRaw.toLowerCase().startsWith("f") ? "Femenino" : generoRaw) : null;
                  const pesoVal = c.peso || clinRec?.anamnesis?.peso;
                  const peso = pesoVal ? `${pesoVal} kg` : null;
                  const demograficos = [edad ? `${edad} años` : null, genero, peso].filter(Boolean);

                  const activeCycle = ret.activeCycle;
                  const cleanCycleName = activeCycle?.nombre ? activeCycle.nombre.split("|")[0].trim() : null;
                  const isIntakePending = clinRec?.solicitud_activa === "historia_inicial" && !clinRec?.anamnesis_completada;

                  const retentionBadges = (
                    <>
                      {c.activo && ret.isVenciendo && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                          <Clock size={10} />
                          {ret.isVencido 
                            ? `Vencido (${Math.abs(ret.daysToExpire)}d)` 
                            : (ret.daysToExpire === 0 ? "Vence hoy" : `Vence en ${ret.daysToExpire}d`)}
                        </span>
                      )}

                      {c.activo && ret.isInactivo && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200 whitespace-nowrap">
                          <AlertCircle size={10} />
                          {ret.daysInactive ? `Inactivo (${ret.daysInactive}d)` : "Inactivo"}
                        </span>
                      )}

                      {c.activo && ret.isAlDia && !ret.isVenciendo && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                          <CheckCircle2 size={10} />
                          Al día
                        </span>
                      )}

                      {isIntakePending && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                          <Clock size={10} />
                          Expediente solicitado
                        </span>
                      )}
                    </>
                  );

                  const whatsappControl = c.telefono ? (
                    <div className="inline-flex items-stretch h-6 md:h-7 rounded-lg overflow-hidden shadow-2xs border border-emerald-500/20 shrink-0 ml-auto" onClick={e => e.stopPropagation()}>
                      <a 
                        href={getWhatsAppUrl(
                          c.telefono,
                          buildWhatsAppMessage(
                            c, 
                            isIntakePending ? "cuestionario" : (ret.isVenciendo ? "renovacion" : (ret.isInactivo ? "inactividad" : (ret.isNuevo ? "bienvenida" : "seguimiento")))
                          )
                        )} 
                        target="_blank" 
                        rel="noreferrer" 
                        className={`inline-flex items-center gap-1 text-[11px] font-bold text-white px-2 md:px-2.5 transition-colors ${
                          isIntakePending
                            ? 'bg-blue-600 hover:bg-blue-700'
                            : ret.isVenciendo 
                            ? 'bg-amber-600 hover:bg-amber-700' 
                            : ret.isInactivo 
                            ? 'bg-rose-600 hover:bg-rose-700' 
                            : 'bg-[#25D366] hover:bg-[#20bd5a]'
                        }`}
                        title="Enviar mensaje por WhatsApp a 1 clic"
                      >
                        <MessageCircle size={11} className="fill-white shrink-0" />
                        <span>
                          {isIntakePending ? "Quest" : ret.isVenciendo ? "Renovar" : ret.isInactivo ? "Check-in" : "WhatsApp"}
                        </span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setSelectedWaClient(c)}
                        className={`w-5 md:w-6 flex items-center justify-center border-l border-white/20 transition-colors text-white shrink-0 ${
                          ret.isVenciendo 
                            ? 'bg-amber-700 hover:bg-amber-800' 
                            : ret.isInactivo 
                            ? 'bg-rose-700 hover:bg-rose-800' 
                            : 'bg-[#20bd5a] hover:bg-[#1caa50]'
                        }`}
                        title="Ver todas las plantillas de mensaje"
                      >
                        <ChevronDown size={11} />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#9BA5B0] italic flex items-center gap-1 shrink-0 ml-auto">
                      <Phone size={11} className="text-slate-300" /> Sin tel
                    </span>
                  );

                  const admDotCls = !c.activo
                    ? "bg-slate-400"
                    : ret.isInactivo
                    ? "bg-rose-500"
                    : ret.isVenciendo
                    ? "bg-amber-400"
                    : "bg-emerald-500";
                  const admStatusText = !c.activo
                    ? "Inactivo"
                    : isIntakePending
                    ? "Expediente solicitado"
                    : ret.isVenciendo
                    ? (ret.isVencido ? `Plan vencido (${Math.abs(ret.daysToExpire)}d)` : ret.daysToExpire === 0 ? "Plan vence hoy" : `Vence en ${ret.daysToExpire}d`)
                    : ret.isInactivo
                    ? (ret.daysInactive ? `Sin actividad · ${ret.daysInactive}d` : "Sin actividad reciente")
                    : cleanCycleName || "Al día";
                  const admWaQuickUrl = c.telefono
                    ? getWhatsAppUrl(
                        c.telefono,
                        buildWhatsAppMessage(
                          c,
                          isIntakePending ? "cuestionario" : (ret.isVenciendo ? "renovacion" : (ret.isInactivo ? "inactividad" : (ret.isNuevo ? "bienvenida" : "seguimiento")))
                        )
                      )
                    : null;
                  const admMenuItems = [
                    {
                      id: "edit",
                      label: "Editar datos básicos",
                      icon: <Edit2 size={15} />,
                      onClick: () => setEditClient(c),
                    },
                    ...(c.telefono
                      ? [
                          {
                            id: "wa_templates",
                            label: "Plantillas WhatsApp",
                            icon: <MessageCircle size={15} />,
                            onClick: () => setSelectedWaClient(c),
                          },
                        ]
                      : []),
                  ];

                  return (
                    <div 
                      key={c.id} 
                      onClick={() => {
                        if (role !== "administrativo") {
                          setSelected(c);
                          setTab("programar");
                        }
                      }}
                      className={`bg-white rounded-none md:rounded-2xl border-0 md:border border-[#E2E8F0] hover:border-[var(--brand-primary)]/40 hover:shadow-sm transition-all flex flex-col shadow-none md:shadow-xs overflow-hidden ${role !== "administrativo" ? "cursor-pointer group" : ""}`}
                    >
                      {/* ── VISTA MÓVIL (Minimal-Editorial + Regla 1 + ⋮) ── */}
                      <div className="px-4 py-3 md:hidden flex items-center gap-3">
                        <div className="relative shrink-0">
                          {c.avatar_url || c.foto_url ? (
                            <CachedImage
                              src={c.avatar_url || c.foto_url}
                              alt={c.nombre}
                              className="w-11 h-11 rounded-2xl object-cover border border-[rgba(15,23,42,0.08)] bg-[#F7F9FC]"
                              fallback={
                                <div className="w-11 h-11 rounded-2xl bg-[#F3F6FA] flex items-center justify-center text-[var(--brand-primary)] font-bold text-sm">
                                  {getInitials(c.nombre)}
                                </div>
                              }
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-2xl bg-[#F3F6FA] flex items-center justify-center text-[var(--brand-primary)] font-bold text-sm">
                              {getInitials(c.nombre)}
                            </div>
                          )}
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${admDotCls}`}
                            title={admStatusText}
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h3 className="font-semibold text-[#0B1929] text-[15px] leading-tight truncate" title={c.nombre}>
                              {formatShortName(c.nombre, c.apellidos)}
                            </h3>
                            {c.activo && ret.isNuevo && (
                              <span className="text-[10px] font-bold text-[var(--brand-primary)] shrink-0">· Nuevo</span>
                            )}
                          </div>
                          <p className={`text-xs truncate mt-0.5 ${
                            !c.activo ? "text-[#6B7A8D]" : ret.isInactivo ? "text-rose-600 font-medium" : ret.isVenciendo || isIntakePending ? "text-amber-700 font-medium" : "text-[#6B7A8D]"
                          }`}>
                            {admStatusText}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {admWaQuickUrl && (
                            <a
                              href={admWaQuickUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="w-9 h-9 rounded-xl bg-emerald-50 hover:bg-[#25D366] text-[#16A34A] hover:text-white flex items-center justify-center transition-colors shrink-0"
                              title="Enviar WhatsApp rápido"
                              aria-label="Enviar WhatsApp rápido"
                            >
                              <MessageCircle size={16} />
                            </a>
                          )}
                          <ActionMenu
                            title={formatShortName(c.nombre, c.apellidos)}
                            size="md"
                            variant="subtle"
                            isActive={tab === "clientes"}
                            buttonLabel={`Acciones para ${c.nombre}`}
                            items={admMenuItems}
                          />
                        </div>
                      </div>

                      {/* ── VISTA ESCRITORIO (md:flex) ── */}
                      <div className="hidden md:flex p-4 flex-1 flex-col justify-between">
                        <div>
                          {/* Cabecera con Avatar e Información Principal */}
                          <div className="flex items-start justify-between gap-2.5 mb-2.5">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="relative shrink-0">
                                {c.avatar_url || c.foto_url ? (
                                  <CachedImage
                                    src={c.avatar_url || c.foto_url}
                                    alt={c.nombre}
                                    className="w-11 h-11 rounded-2xl object-cover border border-slate-200/80 shadow-2xs bg-[#F7F9FC]"
                                    fallback={
                                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-100/80 border border-blue-200/60 flex items-center justify-center text-[var(--brand-primary)] font-black text-sm tracking-wide shadow-2xs">
                                        {getInitials(c.nombre)}
                                      </div>
                                    }
                                  />
                                ) : (
                                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-100/80 border border-blue-200/60 flex items-center justify-center text-[var(--brand-primary)] font-black text-sm tracking-wide shadow-2xs">
                                    {getInitials(c.nombre)}
                                  </div>
                                )}
                                <span 
                                  className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${
                                    !c.activo 
                                      ? 'bg-slate-400' 
                                      : ret.isInactivo 
                                      ? 'bg-rose-500' 
                                      : ret.isVenciendo 
                                      ? 'bg-amber-400' 
                                      : 'bg-emerald-500'
                                  }`} 
                                  title={!c.activo ? "Inactivo" : ret.isInactivo ? "Requiere atención / Inactivo" : ret.isVenciendo ? "Por vencer" : "Activo y al día"}
                                />
                              </div>

                              <div className="min-w-0">
                                <h3 className="font-bold text-[#0B1929] text-base leading-tight truncate group-hover:text-[var(--brand-primary)] transition-colors" title={c.nombre}>
                                  {formatShortName(c.nombre, c.apellidos)}
                                </h3>
                                <div className="text-xs text-[#6B7A8D] font-medium mt-0.5 truncate">
                                  {demograficos.length > 0 ? demograficos.join(" • ") : (
                                    <span className="text-[#9BA5B0] italic">Datos clínicos pendientes</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Badge Nuevo (y Editar solo para rol administrativo que no entra al editor) */}
                            {(c.activo && ret.isNuevo || role === "administrativo") && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                {c.activo && ret.isNuevo && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
                                    <Sparkles size={10} />
                                    Nuevo
                                  </span>
                                )}
                                {role === "administrativo" && (
                                  <button 
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditClient(c);
                                    }}
                                    className="inline-flex p-1.5 text-[#6B7A8D] hover:text-[var(--brand-primary)] hover:bg-blue-50 rounded-lg border border-[#E2E8F0] transition-colors cursor-pointer shrink-0"
                                    title="Editar datos básicos"
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Fila de Badges de Retención y WhatsApp */}
                          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-3">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              {retentionBadges}
                            </div>
                            {whatsappControl}
                          </div>

                          {/* Recuadro de Tratamiento Clínico y Plan Actual */}
                          <div className="bg-[#F8FAFC] rounded-xl p-3 border border-[#E2E8F0] space-y-2">
                            <div className="flex items-center gap-2 text-xs truncate">
                              <Target size={14} className="text-[var(--brand-primary)] shrink-0" />
                              <div className="min-w-0 flex-1 truncate">
                                <span className="text-[#6B7A8D] font-medium">Objetivo: </span>
                                <span className="text-[#0B1929] font-bold" title={c.objetivo || "General / Salud"}>
                                  {c.objetivo || "General / Salud"}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 text-xs">
                              <UtensilsCrossed size={14} className="text-indigo-600 shrink-0" />
                              <div className="min-w-0 flex-1 truncate">
                                <span className="text-[#6B7A8D] font-medium">Plan activo: </span>
                                {cleanCycleName ? (
                                  <span className="text-[#0B1929] font-bold" title={cleanCycleName}>{cleanCycleName}</span>
                                ) : (
                                  <span className="text-[#9BA5B0] italic">Sin plan asignado</span>
                                )}
                              </div>
                            </div>
                          </div>

                          {isSuperadmin && c.nutriologo_id && (
                            <div className="text-[10px] text-[#6B7A8D] mt-2 font-medium flex items-center gap-1">
                              <Building2 size={12} /> {nutriologoMap[c.nutriologo_id] || "Nutriólogo desconocido"}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-Components */}
      {(role === "superadmin" || role === "staff") && (tab === "biblioteca" || visitedTabs.has("biblioteca")) && (
        <div className={tab === "biblioteca" ? "flex-1 flex flex-col bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <Biblioteca
              biblioteca={biblioteca}
              onUpdate={loadBiblioteca}
              onOptimisticChange={setBiblioteca}
              setMsg={setMsg}
              isSuperadmin={true}
              onBack={isMobileHiddenTab("biblioteca") ? () => handleSetTab("inicio") : undefined}
            />
          </Suspense>
        </div>
      )}

      {!isCivil && role !== "administrativo" && (role !== "staff" || staffModules.includes("plantillas") || staffModules.includes("clientes")) && (tab === "plantillas" || visitedTabs.has("plantillas")) && (
        <div className={tab === "plantillas" ? "flex-1 flex flex-col w-full min-w-0 max-w-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <MisPlantillas
              biblioteca={biblioteca}
              profileId={myId}
              setMsg={setMsg}
              isActive={tab === "plantillas"}
              onBack={isMobileHiddenTab("plantillas") ? () => handleSetTab("inicio") : undefined}
            />
          </Suspense>
        </div>
      )}
      
      {!isCivil && (tab === "mi_entrenamiento" || visitedTabs.has("mi_entrenamiento")) && (
        <div className={tab === "mi_entrenamiento" ? "flex-1 min-h-full flex flex-col w-full min-w-0 max-w-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>}>
            {myShadowClient ? (
              <ProgramarCliente
                key={`mi_plan_${myShadowClient.id}`}
                clientes={clientes && clientes.length > 0 ? clientes : [myShadowClient]}
                selected={myShadowClient}
                setSelected={(updater) => setMyShadowClient(prev => typeof updater === "function" ? updater(prev) : updater)}
                setMsg={setMsg}
                biblioteca={biblioteca}
                isMiPlan={true}
                miPlanEyebrow="Mi Seguimiento"
                profileId={myId}
              />
            ) : (
              <div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>
            )}
          </Suspense>
        </div>
      )}

      {!isCivil && !isNutriRole && role !== "administrativo" && (tab === "programar" || visitedTabs.has("programar")) && selected && (
        <div className={tab === "programar" ? "flex-1 min-h-full flex flex-col w-full min-w-0 max-w-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>}>
            <ProgramarCliente
              key={`programar_${selected?.id || "empty"}`}
              clientes={clientes}
              selected={selected}
              setSelected={setSelected}
              onBackToList={() => { setSelected(null); setTab("clientes"); }}
              onEditClient={(c) => setEditClient(c)}
              setMsg={setMsg}
              biblioteca={biblioteca}
              profileId={myId}
            />
          </Suspense>
        </div>
      )}

      {!isCivil && role !== "administrativo" && (role !== "staff" || staffModules.includes("equipo")) && (tab === "equipo" || visitedTabs.has("equipo")) && (
        <div className={tab === "equipo" ? "flex-1 min-h-full flex flex-col w-full min-w-0 max-w-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>}>
            <GestionEquipo
              setMsg={setMsg}
              profileId={myId}
              isSuperadmin={isSuperadmin}
              role={role}
              onBack={(isNutriRole || isSuperadmin || role === "staff") ? () => handleSetTab("inicio") : undefined}
            />
          </Suspense>
        </div>
      )}

      {!isCivil && (role !== "staff" || staffModules.includes("agenda")) && (tab === "agenda" || visitedTabs.has("agenda")) && (
        <div className={tab === "agenda" ? "flex-1 min-h-full flex flex-col w-full min-w-0 max-w-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>}>
            <AgendaAdmin
              setMsg={setMsg}
              profileId={clinicOwnerId}
              clientes={clientes}
              onBack={isMobileHiddenTab("agenda") ? () => handleSetTab("inicio") : undefined}
            />
          </Suspense>
        </div>
      )}

      {(isSuperadmin || role === "staff") && (tab === "aprobaciones" || visitedTabs.has("aprobaciones")) && (
        <div className={tab === "aprobaciones" ? "flex-1 min-h-full flex flex-col w-full min-w-0 max-w-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>}>
            <Aprobaciones
              setMsg={setMsg}
              approverName={role === "staff" ? (myProfile?.nombre || session?.data?.nombre || "") : ""}
            />
          </Suspense>
        </div>
      )}

      {(isSuperadmin || (role === "staff" && staffModules.includes("pagos"))) && (tab === "pagos" || visitedTabs.has("pagos")) && (
        <div className={tab === "pagos" ? "flex-1 flex flex-col bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <ControlPagos
              setMsg={setMsg}
              onOpenSpeiSettings={isSuperadmin ? () => {
                setAjustesSection("cuenta");
                handleSetTab("perfil");
              } : null}
            />
          </Suspense>
        </div>
      )}

      {/* Modals (z-[100] para sobreponerse a la barra móvil que tiene z-50) */}
      {conflictClient && (
        <div className="fixed inset-0 bg-[#0B1929]/60 backdrop-blur-sm z-[100] flex items-center justify-center p-0 md:p-4">
          <div className="bg-white rounded-none md:rounded-2xl shadow-xl w-full md:max-w-lg h-full md:h-auto overflow-y-auto p-5 md:p-6 animate-in zoom-in-95">
            <h3 className="text-xl font-bold text-[#0B1929] flex items-center gap-2 mb-5">
              <AlertCircle className="w-5 h-5 text-yellow-500" /> Usuario Existente
            </h3>
            
            <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 p-4 rounded-xl text-sm mb-5">
              El correo <strong>{conflictClient.email}</strong> ya pertenece a otro paciente de la plataforma.
              <br/><br/>
              <strong>Datos Actuales:</strong><br/>
              Nombre: {conflictClient.cliente?.nombre || conflictClient.profile?.nombre ||"Sin nombre"}<br/>
              Teléfono: {conflictClient.cliente?.telefono || conflictClient.profile?.telefono ||"Sin teléfono"}
            </div>

            <p className="text-[#6B7A8D] text-sm mb-5">
              Al agregarlo a tu lista, el paciente podrá ver tus rutinas usando su misma cuenta actual. ¿Qué datos deseas usar para su expediente contigo?
            </p>

            <div className="flex flex-col gap-3">
              <button 
                onClick={() => resolveConflict(false)}
                disabled={saving}
                className="w-full text-left p-4 rounded-xl border border-[#E2E8F0] hover:border-[#3B82F6] hover:bg-blue-50 transition-colors flex items-start gap-3"
              >
                <div className="w-5 h-5 mt-0.5 rounded-full border-2 border-[#3B82F6] flex items-center justify-center"><div className="w-2.5 h-2.5 bg-[#3B82F6] rounded-full"></div></div>
                <div>
                  <div className="font-bold text-[#0B1929] text-sm">Usar sus datos actuales</div>
                  <div className="text-xs text-[#6B7A8D] mt-1">Ignora lo que escribiste y vincúlalo usando el nombre y teléfono que ya tenía registrado.</div>
                </div>
              </button>

              <button 
                onClick={() => resolveConflict(true)}
                disabled={saving}
                className="w-full text-left p-4 rounded-xl border border-[#E2E8F0] hover:border-[#3B82F6] hover:bg-blue-50 transition-colors flex items-start gap-3"
              >
                <div className="w-5 h-5 mt-0.5 rounded-full border-2 border-[#E2E8F0] flex items-center justify-center"></div>
                <div>
                  <div className="font-bold text-[#0B1929] text-sm">Actualizar todo con los datos nuevos</div>
                  <div className="text-xs text-[#6B7A8D] mt-1">Sobrescribe su nombre y teléfono globalmente usando la información que acabas de escribir.</div>
                </div>
              </button>
            </div>

            <div className="flex justify-end mt-6 pt-4 border-t border-[#E2E8F0]">
              <button onClick={() => setConflictClient(null)} disabled={saving} className="px-5 py-2.5 text-sm font-bold border border-[#E2E8F0] text-[#6B7A8D] rounded-xl hover:bg-[#F8FAFC]">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {showNewClient && (
        <div className="fixed inset-0 bg-[#0B1929]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-0 md:p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-none md:rounded-2xl shadow-xl border-0 md:border border-[#E2E8F0] w-full md:max-w-md h-full max-h-full md:h-auto md:max-h-[85vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between shrink-0 bg-white modal-safe-header">
              <h2 className="text-lg font-bold text-[#0B1929]">Nuevo Paciente</h2>
              <button onClick={() => setShowNewClient(false)} className="text-[#6B7A8D] hover:text-[#0B1929]">
                <X size={20} />
              </button>
            </div>
            <div className="p-4 md:p-6 space-y-4 flex-1 md:max-h-[calc(85vh-130px)] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Nombre(s)</label>
                <input value={newClient.nombres} onChange={e=>setNewClient(p=>({...p,nombres:e.target.value}))} placeholder="Ej. Ana María" className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Apellido(s)</label>
                <input value={newClient.apellidos} onChange={e=>setNewClient(p=>({...p,apellidos:e.target.value}))} placeholder="Ej. García López" className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Email</label>
                <input type="email" value={newClient.email} onChange={e=>setNewClient(p=>({...p,email:e.target.value}))} placeholder="ana@email.com" className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Teléfono (WhatsApp)</label>
                <input type="tel" value={newClient.telefono} onChange={e=>setNewClient(p=>({...p,telefono:e.target.value}))} placeholder="Ej. +525512345678" className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Objetivo</label>
                <input value={newClient.objetivo} onChange={e=>setNewClient(p=>({...p,objetivo:e.target.value}))} placeholder="Pérdida de peso, ganancia muscular..." className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
              </div>
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-xs text-blue-700 mt-2">
                El paciente recibirá un email de invitación para crear su contraseña.
              </div>
            </div>
            <div className="px-6 py-4 border-t border-[#E2E8F0] bg-[#F7F9FC] flex justify-end gap-3 modal-safe-footer">
              <button onClick={() => setShowNewClient(false)} className="px-4 py-2 rounded-xl text-sm font-semibold text-[#6B7A8D] hover:bg-[#E2E8F0] transition-colors">Cancelar</button>
              <button onClick={createClient} disabled={saving} className="px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 transition-opacity">
                {saving ?"Enviando..." :"Crear y enviar invitación"}
              </button>
            </div>
          </div>
        </div>
      )}

      {editClient && (
        <div className="fixed inset-0 bg-[#0B1929]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-0 md:p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-none md:rounded-2xl shadow-xl border-0 md:border border-[#E2E8F0] w-full md:max-w-md h-full max-h-full md:h-auto overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
            {/* Header igual al de Editar Nutriólogo */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] shrink-0 bg-white modal-safe-header">
              <h3 className="text-lg font-bold text-[#0B1929] flex items-center gap-2 min-w-0 truncate">
                <Edit2 size={18} className="text-[var(--brand-primary)] shrink-0" />
                <span className="truncate">Editar {formatShortName(editClient.nombre, editClient.apellidos) || "Paciente"}</span>
              </h3>
              <button
                type="button"
                onClick={() => { setEditClient(null); setShowConfirmDelete(false); setConfirmDeleteText(""); }}
                className="p-1 rounded-md text-[#6B7A8D] hover:text-[#0B1929] hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                title="Cerrar"
                aria-label="Cerrar modal"
              >
                <X size={20} />
              </button>
            </div>
            <div className="p-5 md:p-6 space-y-4 flex-1 md:max-h-[80vh] overflow-y-auto">
              {editClient.email && (
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1.5">Correo de acceso</label>
                  <input
                    type="email"
                    value={editClient.email}
                    readOnly
                    className="w-full bg-[#F0F4FA] border border-transparent text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => resendClientAccess(editClient.email)}
                    disabled={saving}
                    className="mt-2 w-full py-2 px-3 rounded-xl bg-[#F0F4FA] hover:bg-[#E2E8F0]/70 border border-[#E2E8F0] text-[var(--brand-primary)] text-xs font-bold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    📧 Reenviar correo de acceso
                  </button>
                </div>
              )}
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1.5">Nombre(s)</label>
                  <input value={editClientForm.nombres} onChange={e=>setEditClientForm(p=>({...p,nombres:e.target.value}))} className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1.5">Apellido(s)</label>
                  <input value={editClientForm.apellidos} onChange={e=>setEditClientForm(p=>({...p,apellidos:e.target.value}))} className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">Teléfono (WhatsApp)</label>
                <input type="tel" value={editClientForm.telefono} onChange={e=>setEditClientForm(p=>({...p,telefono:e.target.value}))} placeholder="Ej. +525512345678" className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">Objetivo</label>
                <input value={editClientForm.objetivo} onChange={e=>setEditClientForm(p=>({...p,objetivo:e.target.value}))} className="w-full bg-[#F0F4FA] border border-transparent focus:border-[var(--brand-primary)] text-[#0B1929] rounded-xl px-4 py-2.5 text-sm outline-none transition-colors" />
              </div>

              {/* Estado del paciente: mismo diseño visual en 3 líneas */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#0B1929]">Estado de la cuenta:</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${editClient.activo ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                      {editClient.activo ? "Activo" : "Suspendido"}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-[#6B7A8D] leading-snug">
                  {editClient.activo 
                    ? "El paciente puede ingresar a su app y registrar avances." 
                    : "El acceso del paciente se encuentra suspendido temporalmente."}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    await toggleActivo(editClient);
                    setEditClient(prev => prev ? { ...prev, activo: !prev.activo } : null);
                  }}
                  disabled={saving}
                  className={`w-full px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    editClient.activo
                      ? "border-red-200 bg-white text-red-600 hover:bg-red-50"
                      : "border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50"
                  }`}
                >
                  {editClient.activo ? "Suspender paciente" : "Activar paciente"}
                </button>
              </div>

              {/* Footer igual al de Editar Nutriólogo: Borrar a la izq, Cancelar y Guardar cambios a la der */}
              <div className="pt-4 border-t border-slate-100 mt-4">
                {showConfirmDelete ? (
                  <div className="bg-red-50 border border-red-100 p-3 rounded-xl animate-in fade-in">
                    <p className="text-red-700 text-xs font-bold mb-2">
                      Esta acción es irreversible. Se borrarán todas las fotos, planes, progreso y cuenta del paciente.
                      Escribe la palabra <strong>ELIMINAR</strong> para confirmar.
                    </p>
                    <input 
                      value={confirmDeleteText}
                      onChange={e => setConfirmDeleteText(e.target.value)}
                      placeholder="ELIMINAR"
                      className="w-full bg-white border border-red-200 text-red-900 rounded-lg px-3 py-1.5 text-sm outline-none focus:border-red-500 mb-2"
                    />
                    <div className="flex justify-end gap-2">
                      <button 
                        type="button"
                        onClick={() => { setShowConfirmDelete(false); setConfirmDeleteText(""); }} 
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:bg-white transition-colors cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button 
                        type="button"
                        onClick={deleteClient} 
                        disabled={confirmDeleteText !== "ELIMINAR" || saving} 
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {saving ? "Eliminando..." : "Eliminar Definitivamente"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowConfirmDelete(true)}
                      className="text-xs font-bold text-red-500 hover:text-red-700 transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={14} /> Borrar Paciente
                    </button>
                    <div className="flex gap-2.5">
                      <button
                        type="button"
                        onClick={() => { setEditClient(null); setShowConfirmDelete(false); setConfirmDeleteText(""); }}
                        className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={saveEditClient}
                        disabled={saving}
                        className="px-4 py-2 rounded-xl text-sm font-semibold bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 transition-opacity shadow-sm cursor-pointer"
                      >
                        {saving ? "Guardando..." : "Guardar cambios"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal / Action Sheet de Plantillas WhatsApp */}
      {selectedWaClient && createPortal(
        <div 
          className="fixed inset-0 bg-[#0B1929]/50 backdrop-blur-sm z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
          onClick={() => setSelectedWaClient(null)}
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
                  Plantillas para {selectedWaClient.nombre}
                </h3>
                <p className="text-xs text-[#6B7A8D] mt-0.5">
                  {selectedWaClient.telefono ? `WhatsApp: ${selectedWaClient.telefono}` : "Sin teléfono"}
                </p>
              </div>
              <button 
                onClick={() => setSelectedWaClient(null)} 
                className="w-8 h-8 rounded-full bg-[#F0F4FA] text-[#6B7A8D] hover:text-[#0B1929] flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body con plantillas interactivas */}
            <div className="p-5 overflow-y-auto space-y-3 bg-[#F8FAFC]">
              {/* Template 1: Check-in Adherencia */}
              {(() => {
                const ret = getPatientRetention(selectedWaClient);
                const isRec = ret.isInactivo;
                return (
                  <a
                    href={getWhatsAppUrl(selectedWaClient.telefono, buildWhatsAppMessage(selectedWaClient, "inactividad"))}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setSelectedWaClient(null)}
                    className={`block p-4 rounded-xl border transition-all text-left group bg-white ${
                      isRec 
                        ? 'border-rose-300 ring-2 ring-rose-500/20 shadow-sm' 
                        : 'border-[#E2E8F0] hover:border-[#25D366] hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-sm text-[#0B1929] flex items-center gap-1.5 group-hover:text-rose-600 transition-colors">
                        <AlertCircle size={16} className="text-rose-500" />
                        Check-in de Adherencia
                      </span>
                      {isRec && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">
                          Sugerido ({ret.daysInactive ? `${ret.daysInactive}d inactivo` : 'Inactivo'})
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7A8D] leading-relaxed">
                      "{buildWhatsAppMessage(selectedWaClient, "inactividad")}"
                    </p>
                    <div className="mt-2.5 flex items-center gap-1 text-[11px] font-bold text-rose-600">
                      <span>Enviar por WhatsApp</span>
                      <span className="group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </a>
                );
              })()}

              {/* Template 2: Renovación de Plan */}
              {(() => {
                const ret = getPatientRetention(selectedWaClient);
                const isRec = ret.isVenciendo;
                return (
                  <a
                    href={getWhatsAppUrl(selectedWaClient.telefono, buildWhatsAppMessage(selectedWaClient, "renovacion"))}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setSelectedWaClient(null)}
                    className={`block p-4 rounded-xl border transition-all text-left group bg-white ${
                      isRec 
                        ? 'border-amber-300 ring-2 ring-amber-500/20 shadow-sm' 
                        : 'border-[#E2E8F0] hover:border-[#25D366] hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-sm text-[#0B1929] flex items-center gap-1.5 group-hover:text-amber-600 transition-colors">
                        <Clock size={16} className="text-amber-500" />
                        Renovación de Plan / Ciclo
                      </span>
                      {isRec && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                          {ret.isVencido ? 'Plan finalizado' : `Vence en ${ret.daysToExpire}d`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7A8D] leading-relaxed">
                      "{buildWhatsAppMessage(selectedWaClient, "renovacion")}"
                    </p>
                    <div className="mt-2.5 flex items-center gap-1 text-[11px] font-bold text-amber-600">
                      <span>Enviar por WhatsApp</span>
                      <span className="group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </a>
                );
              })()}

              {/* Template 3: Saludo / Seguimiento Semanal */}
              <a
                href={getWhatsAppUrl(selectedWaClient.telefono, buildWhatsAppMessage(selectedWaClient, "seguimiento"))}
                target="_blank"
                rel="noreferrer"
                onClick={() => setSelectedWaClient(null)}
                className="block p-4 rounded-xl border border-[#E2E8F0] hover:border-[#25D366] hover:shadow-sm transition-all text-left group bg-white"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-sm text-[#0B1929] flex items-center gap-1.5 group-hover:text-emerald-600 transition-colors">
                    <Sparkles size={16} className="text-emerald-500" />
                    Saludo / Seguimiento Semanal
                  </span>
                </div>
                <p className="text-xs text-[#6B7A8D] leading-relaxed">
                  "{buildWhatsAppMessage(selectedWaClient, "seguimiento")}"
                </p>
                <div className="mt-2.5 flex items-center gap-1 text-[11px] font-bold text-emerald-600">
                  <span>Enviar por WhatsApp</span>
                  <span className="group-hover:translate-x-1 transition-transform">→</span>
                </div>
              </a>

              {/* Template 4: Chat Libre */}
              <a
                href={getWhatsAppUrl(selectedWaClient.telefono, "")}
                target="_blank"
                rel="noreferrer"
                onClick={() => setSelectedWaClient(null)}
                className="flex items-center justify-between p-3.5 rounded-xl border border-dashed border-[#CBD5E1] hover:border-[#25D366] hover:bg-emerald-50/50 transition-colors text-slate-600 hover:text-emerald-700 font-medium text-xs bg-white"
              >
                <span className="flex items-center gap-2">
                  <MessageCircle size={15} />
                  Abrir conversación en blanco (sin texto previo)
                </span>
                <span className="font-bold">Abrir chat →</span>
              </a>
            </div>

            {/* Footer */}
            <div className="p-4 bg-white border-t border-[#F0F4FA] flex justify-end shrink-0 modal-safe-sheet-bottom">
              <button
                onClick={() => setSelectedWaClient(null)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold text-[#6B7A8D] hover:bg-[#F0F4FA] transition-colors"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {!isCivil && (tab === "perfil" || visitedTabs.has("perfil")) && (
        <div className={tab === "perfil" ? "flex-1 flex flex-col bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <PerfilNutriologo
              profileId={myId}
              onLogout={onLogout}
              role={role}
              onChangeRole={onChangeRole}
              onRolesUpdated={onRolesUpdated}
              multiRoles={multiRoles}
              clientes={clientes}
              onPaymentUploaded={handlePaymentUploaded}
              setMsg={setMsg}
              activeSection={ajustesSection}
              onSectionChange={setAjustesSection}
              isLocked={bloqueado}
              onBack={!bloqueado ? () => handleSetTab(prevTabRef.current || defaultPrimaryTab) : undefined}
            />
          </Suspense>
        </div>
      )}

      {(isSuperadmin || role === "staff") && (tab === "tienda" || visitedTabs.has("tienda")) && (
        <div className={tab === "tienda" ? "flex-1 flex flex-col bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <GestorTienda
              setMsg={setMsg}
              isActive={tab === "tienda"}
              onBack={isMobileHiddenTab("tienda") ? () => handleSetTab("inicio") : undefined}
            />
          </Suspense>
        </div>
      )}
    
      {/* ════════════ CIVIL PREMIUM TABS ════════════ */}
      {isCivil && (tab === "mi_plan" || visitedTabs.has("mi_plan")) && (
        <div className={tab === "mi_plan" ? "flex-1 min-h-full flex flex-col w-full min-w-0 max-w-full bg-white md:bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>}>
            {(civilClientState || clienteData) ? (
              <ProgramarCliente
                key={`civil_plan_${(civilClientState || clienteData)?.id || "civil"}`}
                clientes={[civilClientState || clienteData]}
                selected={civilClientState || clienteData}
                setSelected={setCivilClientState}
                setMsg={setMsg}
                biblioteca={biblioteca}
                isMiPlan={true}
                miPlanEyebrow="Atleta Independiente"
                profileId={myId || (civilClientState || clienteData)?.auth_id || (civilClientState || clienteData)?.id}
              />
            ) : (
              <div className="p-6 md:p-8 w-full"><ListSkeleton rows={4} /></div>
            )}
          </Suspense>
        </div>
      )}

      {isCivil && (tab === "perfil" || visitedTabs.has("perfil")) && (
        <div className={tab === "perfil" ? "min-h-full flex-1 flex flex-col bg-[#F7F9FC]" : "hidden"}>
          <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
            <UserProfile
              session={{ role:"civil", data: clienteData, profileId: profileId || clienteData?.auth_id }}
              onLogout={onLogout}
              onChangeRole={onChangeRole}
              onRolesUpdated={onRolesUpdated}
              multiRoles={multiRoles}
              activeSection={ajustesSection}
              onSectionChange={setAjustesSection}
              setMsg={setMsg}
              onBack={() => handleSetTab(prevTabRef.current || "inicio")}
            />
          </Suspense>
        </div>
      )}
      {/* ════════════ END CIVIL PREMIUM TABS ════════════ */}

    
      {role !== "administrativo" && (((isCivil && (tab === 'inicio' || visitedTabs.has('inicio'))) || tab === 'nutricion' || tab === 'entrenamiento' || tab === 'pasos' || tab === 'progreso_atleta') ||
        visitedTabs.has('nutricion') || visitedTabs.has('entrenamiento') || visitedTabs.has('pasos') || visitedTabs.has('progreso_atleta')) && (
        <div className={((isCivil && tab === 'inicio') || tab === 'nutricion' || tab === 'entrenamiento' || tab === 'pasos' || tab === 'progreso_atleta') ? "flex-1 flex flex-col" : "hidden"}>
          {(isCivil ? clienteData : myShadowClient) ? (
            <Suspense fallback={<div className="p-6 md:p-8 max-w-5xl w-full mx-auto"><ListSkeleton rows={4} /></div>}>
              <ClienteView 
                session={{ role:'cliente', data: isCivil ? clienteData : myShadowClient, token:session?.token, profileId: session?.profileId, adminRole: session?.role }}
                isAtletaMode={false}
                isEmbedded={true}
                isCivilHost={isCivil}
                multiRoles={multiRoles}
                onChangeRole={onChangeRole}
                embeddedTab={
                  tab === "inicio"
                    ? "inicio"
                    : tab === "entrenamiento"
                    ? "deporte"
                    : tab === "pasos"
                    ? "pasos"
                    : tab === "progreso_atleta"
                    ? "progreso"
                    : tab === "nutricion"
                    ? "nutricion"
                    : lastAthleteTab
                }
                progresoReq={progresoSectionReq}
                allowedProgresoViews={staffAllowedProgresoViews}
                isEmbeddedVisible={(isCivil && tab === 'inicio') || tab === 'nutricion' || tab === 'entrenamiento' || tab === 'pasos' || tab === 'progreso_atleta'}
                onNavigateExternalTab={(next) => handleSetTab(next)}
                onLogout={onLogout}
              />
            </Suspense>
          ) : (
            <div className="p-6 md:p-8 max-w-5xl w-full mx-auto">
              <ListSkeleton rows={4} />
            </div>
          )}
        </div>
      )}
      {/* Modal de Expediente Clínico Integral desde Lista de Pacientes */}
      {expedienteClient && (
        <Suspense fallback={null}>
          <ExpedienteClinicoModal
            cliente={expedienteClient}
            isOpen={!!expedienteClient}
            onClose={() => setExpedienteClient(null)}
            onSaved={(savedRec, updatedClient) => {
              if (updatedClient) {
                setClientes((prev) =>
                  prev.map((cli) => (cli.id === updatedClient.id ? { ...cli, ...updatedClient } : cli))
                );
              }
              setMsg("Expediente clínico guardado correctamente");
              setTimeout(() => setMsg(""), 3000);
            }}
          />
        </Suspense>
      )}

</AppLayout>
  );
}



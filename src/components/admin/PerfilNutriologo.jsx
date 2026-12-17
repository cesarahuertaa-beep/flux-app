import { useState, useEffect, useRef, useMemo, Suspense } from "react";
import { dbPeek, dbGet, dbGetFresh, dbPatch, dbPost } from "../../lib/supabase";
import { updateClinicalRecord } from "../../lib/clinicalRecord";
import {
  User,
  LogOut,
  CheckCircle2,
  ShoppingBag,
  CreditCard,
  Loader2,
  XCircle,
  Trash2,
  AlertTriangle,
  X,
  Banknote,
  ArrowLeft,
  ChevronRight,
  Palette,
  Building2,
  Pencil,
  ShieldCheck,
  Info,
} from "lucide-react";
import DatosPersonalesCard from "./DatosPersonalesCard";
import IdentidadEmpresarialCard from "./IdentidadEmpresarialCard";
import RoleSwitcher from "../RoleSwitcher";
import { syncPersonalData } from "../../lib/supabase";
import { isNativePlayApp } from "../../lib/playBilling";
import { useBackButton } from "../../lib/backButtonHandler";
import { refreshUserRoles, deleteNutriologoAccount, deleteCollaboratorAccount, canSwitchRoles } from "../../lib/authRoles";
import { lazyWithRetry as lazyRetry } from "../../lib/chunkRecovery";
import { ListSkeleton } from "../ui/Skeleton";
import { CachedImage } from "../../lib/mediaCache";
import { calcEdadFromBirthdate } from "../../lib/bodyComposition";
import { getInitials, splitFullName, joinFullName } from "../../utils/helpers";
import {
  getRatesForCutoff,
  resolveNutriPlanByVolume,
  getNutriPlanByTier,
} from "../../utils/tarifas";

const MODALIDAD_LABELS = {
  solo_comision: "Solo Comisión",
  mixto: "Sueldo Base + Comisión",
  sueldo_fijo: "Sueldo Fijo",
  honorarios: "Honorarios Fijos",
};

const MiMembresia = lazyRetry(() => import("./MiMembresia"));
const MisComisiones = lazyRetry(() => import("./MisComisiones"));

export default function PerfilNutriologo({
  profileId,
  onLogout,
  role,
  onChangeRole,
  onRolesUpdated,
  multiRoles,
  clientes = [],
  onPaymentUploaded,
  setMsg: setParentMsg,
  activeSection,
  onSectionChange,
  isLocked = false,
  hideExtraSections = false,
  onBack = null,
}) {
  const isPlayApp = isNativePlayApp();
  const _peekRows = profileId ? dbPeek(`profiles?id=eq.${profileId}`) : null;
  const _peekP = Array.isArray(_peekRows) && _peekRows.length > 0 ? _peekRows[0] : null;
  const _peekCfg = dbPeek("configuracion_plataforma?id=eq.1");
  const _peekC = Array.isArray(_peekCfg) && _peekCfg.length > 0 ? _peekCfg[0] : null;
  const _peekRecibos = profileId ? dbPeek(`recibos_pago?nutriologo_id=eq.${profileId}&order=created_at.desc`) : null;
  const _peekComp = profileId ? dbPeek(`staff_compensaciones?colaborador_id=eq.${profileId}`) : null;

  const [loading, setLoading] = useState(() => !_peekP);
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [savingBusiness, setSavingBusiness] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [rawCfg, setRawCfg] = useState(() => _peekC);
  const [recibosResumen, setRecibosResumen] = useState(() => (Array.isArray(_peekRecibos) ? _peekRecibos : []));
  const [compResumen, setCompResumen] = useState(() => (Array.isArray(_peekComp) && _peekComp.length > 0 ? _peekComp[0] : null));

  const [profileRole, setProfileRole] = useState(() => role || _peekP?.role || (typeof localStorage !== "undefined" ? localStorage.getItem("flux_role") : "") || "");
  const effectiveRole = role || profileRole || _peekP?.role || (typeof localStorage !== "undefined" ? localStorage.getItem("flux_role") : "");
  const isSuperadmin = effectiveRole === "superadmin";
  const isTeam = effectiveRole === "staff" || effectiveRole === "administrativo";
  const isRecepcion = effectiveRole === "administrativo";
  const isEstudiante = effectiveRole === "nutriologo_estudiante";
  const hasMembresiaTab = !hideExtraSections && (effectiveRole === "nutriologo" || effectiveRole === "nutriologo_estudiante");
  const hasComisionesTab = !hideExtraSections && isTeam && !isRecepcion;

  // Sub-vistas internas estilo ajustes nativos: null (hub) | "personal" | "marca" | "spei" | "membresia" | "comisiones"
  const [subView, setSubView] = useState(() => {
    if (isLocked && hasMembresiaTab) return "membresia";
    if (activeSection === "membresia" && hasMembresiaTab) return "membresia";
    if (activeSection === "comisiones" && hasComisionesTab) return "comisiones";
    return null;
  });

  useEffect(() => {
    if (isLocked && hasMembresiaTab) {
      setSubView("membresia");
      return;
    }
    if (activeSection === "membresia" && hasMembresiaTab) {
      setSubView("membresia");
    } else if (activeSection === "comisiones" && hasComisionesTab) {
      setSubView("comisiones");
    } else if (activeSection === "cuenta") {
      setSubView((prev) => (prev === "membresia" || prev === "comisiones" ? null : prev));
    }
  }, [activeSection, isLocked, hasMembresiaTab, hasComisionesTab]);

  const openSubView = (next) => {
    if (isLocked && next !== "membresia") return;
    setSubView(next);
    if (typeof onSectionChange === "function") {
      if (next === "membresia" || next === "comisiones") onSectionChange(next);
      else onSectionChange("cuenta");
    }
  };

  const closeSubView = () => {
    if (isLocked) return;
    setSubView(null);
    if (typeof onSectionChange === "function") onSectionChange("cuenta");
  };

  useBackButton(Boolean(subView) && !isLocked, closeSubView, 15);

  const [currentMultiRoles, setCurrentMultiRoles] = useState(multiRoles || []);

  const [personalForm, setPersonalForm] = useState(() => ({
    nombre: _peekP?.nombre ||"",
    apellidos: _peekP?.apellidos ||"",
    telefono: _peekP?.telefono ||"",
    email: _peekP?.email ||"",
    avatar_url: _peekP?.avatar_url ||"",
    fecha_nacimiento: _peekP?.fecha_nacimiento ||"",
    genero: _peekP?.genero ||"",
    pais: _peekP?.pais ||"México",
    estado_provincia: _peekP?.estado_provincia ||""
  }));

  const [businessForm, setBusinessForm] = useState(() => ({
    nombre_marca: _peekP?.nombre_marca ||"",
    especialidad: _peekP?.especialidad ||"",
    ubicacion_texto: _peekP?.ubicacion_texto ||"",
    cedula: _peekP?.cedula ||"",
    mapa_url: _peekP?.mapa_url ||"",
    color_primario: _peekP?.color_primario ||"#1A6FD4",
    logo_url: _peekP?.logo_url ||""
  }));

  const [bossId, setBossId] = useState(null);

  // Config de cobro (solo superadmin)
  const [configPago, setConfigPago] = useState(() => ({
    clabe: _peekC?.clabe ||"",
    banco: _peekC?.banco ||"",
    beneficiario: _peekC?.beneficiario ||""
  }));
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSuccess, setConfigSuccess] = useState(false);
  const [configError, setConfigError] = useState(false);
  const isFirstRenderConfig = useRef(true);
  const hasPatchedEmailRef = useRef(false);
  const [solicitudes, setSolicitudes] = useState([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useBackButton(showDeleteModal && !isDeleting, () => setShowDeleteModal(false), 40);

  const hasMultipleRoles = canSwitchRoles(currentMultiRoles, role, _peekP || { id: profileId });

  useEffect(() => {
    loadProfile();
    let timer = null;
    const onCacheUpdated = (ev) => {
      const table = ev?.detail?.table;
      if (table && !["profiles", "solicitudes_profesionales", "configuracion_app", "*"].includes(table)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadProfile(), 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, [profileId]);

  const loadProfile = async () => {
    try {
      const rows = await dbGetFresh(`profiles?id=eq.${profileId}`);
      if (rows.length > 0) {
        const p = rows[0];
        if (p.role) setProfileRole(p.role);
        let resolvedEmail = p.email || "";
        if (!resolvedEmail) {
          try {
            const tok = localStorage.getItem("flux_token");
            if (tok) {
              const payload = JSON.parse(atob(tok.split(".")[1]));
              if (payload.email) {
                resolvedEmail = payload.email.trim();
                if (!hasPatchedEmailRef.current) {
                  hasPatchedEmailRef.current = true;
                  dbPatch(`profiles?id=eq.${profileId}`, { email: resolvedEmail }).catch(() => {});
                }
              }
            }
          } catch {}
        }

        let tel = p.telefono || "";
        let nom = p.nombre || "";
        let av = p.avatar_url || "";

        // Fallback cruzado con tabla clientes si algún dato básico no estaba en profiles
        if ((!tel || !nom || !av) && resolvedEmail) {
          const cliRows = await dbGetFresh(`clientes?email=ilike.${encodeURIComponent(resolvedEmail)}`).catch(() => []);
          if (cliRows && cliRows.length > 0) {
            const cp = cliRows[0];
            if (!tel && cp.telefono) tel = cp.telefono;
            if (!nom && cp.nombre) nom = cp.nombre;
            if (!av && cp.avatar_url) av = cp.avatar_url;
          }
        }

        setPersonalForm(prev => ({
          ...prev,
          nombre: nom || prev.nombre,
          apellidos: p.apellidos || prev.apellidos || "",
          telefono: tel || prev.telefono,
          email: resolvedEmail || prev.email,
          avatar_url: av || prev.avatar_url,
          fecha_nacimiento: p.fecha_nacimiento || prev.fecha_nacimiento || "",
          genero: p.genero || prev.genero || "",
          pais: p.pais || prev.pais || "México",
          estado_provincia: p.estado_provincia || prev.estado_provincia || ""
        }));

        const targetBusinessId = (isTeam && p.nutriologo_id) ? p.nutriologo_id : profileId;
        setBossId(targetBusinessId);

        const busRows = await dbGet(`profiles?id=eq.${targetBusinessId}`);
        if (busRows.length > 0) {
          const b = busRows[0];
          setBusinessForm({
            nombre_marca: b.nombre_marca ||"",
            especialidad: b.especialidad ||"",
            ubicacion_texto: b.ubicacion_texto ||"",
            cedula: b.cedula ||"",
            mapa_url: b.mapa_url ||"",
            color_primario: b.color_primario ||"#1A6FD4",
            logo_url: b.logo_url ||""
          });
                  }

        if (resolvedEmail && !isTeam) {
          const reqs = await dbGet(`solicitudes_entrenamiento?to_email=ilike.${encodeURIComponent(resolvedEmail)}&estado=eq.pendiente`);
          setSolicitudes(reqs);
        }
      }

      if (isSuperadmin || isTeam || hasMembresiaTab) {
        const cfg = await dbGet("configuracion_plataforma?id=eq.1").catch(() => []);
        if (cfg && cfg.length > 0) {
          setRawCfg(cfg[0]);
          if (isSuperadmin || isTeam) {
            setConfigPago({
              clabe: cfg[0].clabe ||"",
              banco: cfg[0].banco ||"",
              beneficiario: cfg[0].beneficiario ||""
            });
          }
        }
      }

      if (hasMembresiaTab && profileId) {
        const recs = await dbGet(`recibos_pago?nutriologo_id=eq.${profileId}&order=created_at.desc`).catch(() => []);
        if (Array.isArray(recs)) setRecibosResumen(recs);
      }

      if (hasComisionesTab && profileId) {
        const compRows = await dbGet(`staff_compensaciones?colaborador_id=eq.${profileId}`).catch(() => []);
        if (Array.isArray(compRows) && compRows.length > 0) {
          setCompResumen(compRows[0]);
        } else {
          try {
            const savedComps = JSON.parse(localStorage.getItem("flux_staff_compensaciones_v1") || "{}");
            if (savedComps[profileId]) setCompResumen(savedComps[profileId]);
          } catch {}
        }
      }
    } catch (error) {
      setErr("Error cargando perfil:" + error.message);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (multiRoles && multiRoles.length > 0) {
      setCurrentMultiRoles(multiRoles);
    }
  }, [multiRoles]);

  useEffect(() => {
    if (!profileId && !personalForm.email) return;
    refreshUserRoles(profileId, personalForm.email).then(roles => {
      if (roles && roles.length > 0) {
        setCurrentMultiRoles(roles);
        try { localStorage.setItem("flux_multi_roles", JSON.stringify(roles)); } catch {}
        if (typeof onRolesUpdated === "function") {
          onRolesUpdated(roles);
        }
      }
    }).catch(e => console.error("Error refreshing roles in PerfilNutriologo:", e));
  }, [profileId, personalForm.email]);

  const handleSavePersonal = async (formData) => {
    setSavingPersonal(true);
    try {
      await syncPersonalData(personalForm.email, formData);
      window.dispatchEvent(new CustomEvent("flux:profile-updated", { detail: formData }));
      if (currentMultiRoles && currentMultiRoles.length > 0) {
        currentMultiRoles.forEach(r => {
          if (r.data) Object.assign(r.data, formData);
        });
        localStorage.setItem("flux_multi_roles", JSON.stringify(currentMultiRoles));
        if (typeof onRolesUpdated === "function") {
          onRolesUpdated(currentMultiRoles);
        }
      }

      // Sincronizar también con el expediente clínico de su propio perfil Atleta Independiente (con fallback legacy)
      if (profileId) {
        try {
          let personalRows = await dbGet(`clientes?auth_id=eq.${profileId}&nutriologo_id=is.null&select=id`).catch(() => []);
          if (!personalRows || personalRows.length === 0) {
            personalRows = await dbGet(`clientes?nutriologo_id=eq.${profileId}&objetivo=eq.${encodeURIComponent("Mi entrenamiento personal")}&select=id`).catch(() => []);
          }
          const shadowId = personalRows?.[0]?.id;
          if (shadowId) {
            await updateClinicalRecord(shadowId, (rec) => ({
              ...rec,
              anamnesis: {
                ...rec.anamnesis,
                telefono: formData.telefono !== undefined ? formData.telefono : rec.anamnesis?.telefono,
                fecha_nacimiento: formData.fecha_nacimiento !== undefined ? (formData.fecha_nacimiento || null) : rec.anamnesis?.fecha_nacimiento,
                sexo: formData.genero ? (formData.genero.toLowerCase().startsWith("f") ? "F" : "M") : rec.anamnesis?.sexo,
                updated_at: new Date().toISOString()
              }
            }));
          }
        } catch (clinicalErr) {
          console.warn("Aviso sincronizando perfil de nutriólogo con Mi Plan:", clinicalErr);
        }
      }
    } catch (e) {
      setErr("Error guardando datos personales: " + (e.message || ""));
    }
    setSavingPersonal(false);
  };

  const handleDeleteOwnAccount = async () => {
    if (confirmDeleteText.trim().toUpperCase() !== "ELIMINAR" || isSuperadmin) return;
    setIsDeleting(true);
    setDeleteError("");
    try {
      const targetEmail = (personalForm?.email || "").trim();
      if (isTeam) {
        await deleteCollaboratorAccount({
          profileId,
          email: targetEmail
        });
      } else {
        await deleteNutriologoAccount({
          nutriologoId: profileId,
          email: targetEmail
        });
      }
      localStorage.clear();
      setShowDeleteModal(false);
      if (onLogout) {
        onLogout();
      } else {
        window.location.href = "/app";
      }
    } catch (e) {
      console.error("Error eliminando cuenta:", e);
      setDeleteError("No se pudo completar la eliminación: " + (e.message || "Intenta de nuevo."));
      setIsDeleting(false);
    }
  };

  const handleSaveBusiness = async (formData) => {
    setSavingBusiness(true);
    try {
      if (bossId) {
        const payload = { ...formData };
        if (isEstudiante) {
          payload.cedula = null;
        }
        await dbPatch(`profiles?id=eq.${bossId}`, payload);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("flux:brand-updated"));
        }
      }
    } catch (e) {
      setErr("Error guardando datos empresariales.");
    }
    setSavingBusiness(false);
  };

  useEffect(() => {
    if (!isSuperadmin || loading || isFirstRenderConfig.current) {
      isFirstRenderConfig.current = false;
      return;
    }
    const timeoutId = setTimeout(async () => {
      setSavingConfig(true);
      setConfigSuccess(false);
      setConfigError(false);
      try {
        await dbPatch("configuracion_plataforma?id=eq.1", { ...configPago, updated_at: new Date().toISOString() });
        setConfigSuccess(true);
        setTimeout(() => setConfigSuccess(false), 2000);
      } catch (error) {
        setConfigError(true);
      }
      setSavingConfig(false);
    }, 1000);
    return () => clearTimeout(timeoutId);
  }, [configPago.clabe, configPago.banco, configPago.beneficiario]);

  // Resumen compacto de membresía para el Hub de Ajustes (Nutriólogo / Estudiante)
  const membershipSummary = useMemo(() => {
    if (!hasMembresiaTab) return null;
    const today = new Date();
    const myClients = (clientes || []).filter(
      (c) => c.nutriologo_id === profileId && c.objetivo !== "Mi entrenamiento personal"
    );
    const activePatientsCount = myClients.filter((c) => c.activo !== false).length;
    const pendingPayment = recibosResumen.some((r) => r.estado === "pendiente");
    const approved = recibosResumen
      .filter((r) => r.estado === "aprobado")
      .sort((a, b) => {
        const cmp = String(b.fecha_corte_mes || "").localeCompare(String(a.fecha_corte_mes || ""));
        return cmp !== 0 ? cmp : new Date(b.created_at || 0) - new Date(a.created_at || 0);
      });
    const lastApproved = approved[0] || null;
    const rates = getRatesForCutoff(rawCfg, today);

    let planInfo = resolveNutriPlanByVolume(activePatientsCount, rates, isEstudiante);
    if (lastApproved && lastApproved.tier !== null && lastApproved.tier !== undefined && !isEstudiante) {
      const paidPlan = getNutriPlanByTier(Number(lastApproved.tier), rates);
      if (paidPlan && (!paidPlan.maxPatients || activePatientsCount <= paidPlan.maxPatients)) {
        planInfo = paidPlan;
      }
    }

    let badgeLabel = isEstudiante ? "Plan Estudiante" : (planInfo?.tierLabel || "Plan Profesional");
    let statusLabel = "Activo";
    let statusTone = "bg-[var(--brand-primary)]/[0.12] text-[var(--brand-primary)]";
    let vigenciaText = "";

    if (!lastApproved) {
      if (myClients.length === 0) {
        statusLabel = "Cortesía";
        vigenciaText = "7 días de prueba al registrar tu 1er paciente";
      } else {
        const firstDate = new Date(
          [...myClients].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))[0].created_at
        );
        const trialExp = new Date(firstDate);
        trialExp.setDate(trialExp.getDate() + 7);
        const graceExp = new Date(trialExp);
        graceExp.setDate(graceExp.getDate() + 2);
        const expFmt = trialExp.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
        if (today <= trialExp) {
          statusLabel = "Prueba";
          vigenciaText = `Prueba vigente al ${expFmt}`;
        } else if (today <= graceExp) {
          statusLabel = "En gracia";
          statusTone = "bg-amber-50 text-amber-700";
          vigenciaText = `Venció el ${expFmt}`;
        } else {
          statusLabel = "Vencido";
          statusTone = "bg-rose-50 text-rose-700";
          vigenciaText = `Requiere renovación`;
        }
      }
    } else if (lastApproved.fecha_corte_mes) {
      const rawCut = String(lastApproved.fecha_corte_mes).split("T")[0];
      const expDate = new Date(`${rawCut}T23:59:59`);
      const expFmt = expDate.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
      if (today > expDate) {
        statusLabel = pendingPayment ? "En revisión" : "Por renovar";
        statusTone = "bg-amber-50 text-amber-700";
        vigenciaText = `Vigencia vencida (${expFmt})`;
      } else {
        statusLabel = pendingPayment ? "En revisión" : "Activo";
        vigenciaText = `Vigencia al ${expFmt}`;
      }
    }

    const maxPatients = planInfo?.maxPatients ?? null;
    const pct = maxPatients ? Math.min(100, Math.round((activePatientsCount / maxPatients) * 100)) : 100;

    return {
      activePatientsCount,
      maxPatients,
      pct,
      pillText: `${badgeLabel} · ${statusLabel}`,
      statusTone,
      vigenciaText,
    };
  }, [hasMembresiaTab, clientes, profileId, recibosResumen, rawCfg, isEstudiante]);

  const parsedNameDisplay = splitFullName(personalForm.nombre, personalForm.apellidos);
  const fullNameDisplay = joinFullName(parsedNameDisplay.nombres, parsedNameDisplay.apellidos) || "Mi Cuenta";
  const edadCalculada = calcEdadFromBirthdate(personalForm.fecha_nacimiento, null);
  const ubicacionDisplay = [personalForm.estado_provincia, personalForm.pais].filter(Boolean).join(", ");
  const metaPillParts = [
    edadCalculada ? `${edadCalculada} años` : null,
    ubicacionDisplay || null,
  ].filter(Boolean);
  const metaPillText = metaPillParts.length > 0
    ? metaPillParts.join(" · ")
    : (isSuperadmin ? "Administrador de plataforma" : isTeam ? (isRecepcion ? "Recepción de clínica" : "Colaborador FLUX") : "Completa tus datos personales");

  const brandRowTitle = isSuperadmin || (isTeam && !isRecepcion)
    ? "Identidad de Plataforma"
    : isRecepcion
    ? "Clínica Asignada"
    : "Identidad de Marca";
  const brandRowValue = businessForm.nombre_marca || (isSuperadmin ? "FLUX" : "Configurar");

  const speiLast4 = configPago.clabe && configPago.clabe.length >= 4
    ? `${configPago.banco ? `${configPago.banco} · ` : ""}****${configPago.clabe.slice(-4)}`
    : (configPago.banco || "Sin configurar");

  const showWebStoreBtn =
    typeof window !== "undefined" &&
    !(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) &&
    !(window.Capacitor && window.Capacitor.isNativePlatform());

  const subViewTitles = {
    personal: "Datos Personales",
    marca: brandRowTitle,
    spei: "Datos de Cobro (SPEI)",
    membresia: "Mi Membresía",
    comisiones: "Mis Comisiones",
  };

  return (
    <div className="w-full flex-1 flex flex-col bg-[#F7F9FC]">
      {/* ── CABECERA MINIMAL-EDITORIAL (Exacta a referencia móvil + escritorio global) ── */}
      <div className="px-4 md:px-8 py-3.5 md:py-5 bg-white flux-hairline-b shrink-0">
        <div className="max-w-5xl mx-auto">
          {subView ? (
            <div className="grid grid-cols-3 items-center md:flex md:items-center md:justify-between gap-2">
              <div className="flex items-center">
                {!isLocked && (
                  <button
                    type="button"
                    onClick={closeSubView}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--brand-primary)] -ml-1.5 px-2 py-1 rounded-lg hover:bg-[#F3F6FA] transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={16} />
                    <span>Ajustes</span>
                  </button>
                )}
              </div>
              <h1 className="text-base md:text-xl font-bold text-[#0B1929] text-center md:text-left truncate" style={{ fontFamily: "DM Sans" }}>
                {subViewTitles[subView] || "Ajustes"}
              </h1>
              <div className="flex items-center justify-end">
                {isLocked && onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="h-[34px] px-3 rounded-xl text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <LogOut size={14} />
                    <span>Salir</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 items-center md:flex md:items-center md:justify-between gap-2">
              <div className="flex items-center md:hidden">
                {typeof onBack === "function" && !isLocked && (
                  <button
                    type="button"
                    onClick={onBack}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--brand-primary)] -ml-1.5 px-2 py-1 rounded-lg hover:bg-[#F3F6FA] transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={16} />
                    <span>Inicio</span>
                  </button>
                )}
              </div>
              <div className="text-center md:text-left">
                <h1 className="text-base md:text-2xl font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                  Ajustes
                </h1>
                <p className="hidden md:block text-sm text-[#6B7A8D] mt-0.5">
                  Cuenta, perfiles activos y configuración
                </p>
              </div>
              <div className="flex items-center justify-end">
                {isLocked && onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="h-[34px] px-3 rounded-xl text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <LogOut size={14} />
                    <span>Salir</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── CUERPO PRINCIPAL ── */}
      <div className="max-w-5xl mx-auto w-full pb-28 md:pb-12 px-4 md:px-8 pt-4 md:pt-7 overflow-x-hidden">
        {err && <div className="mb-4 bg-red-50 text-red-600 px-4 py-3 rounded-2xl border border-red-200/70 text-xs font-medium">{err}</div>}
        {msg && <div className="mb-4 bg-emerald-50 text-emerald-700 px-4 py-3 rounded-2xl border border-emerald-200/70 text-xs font-medium">{msg}</div>}

        {subView === "membresia" && hasMembresiaTab ? (
          <Suspense fallback={<div className="py-4"><ListSkeleton rows={4} /></div>}>
            <MiMembresia
              role={effectiveRole}
              clientes={clientes}
              profileId={profileId}
              setMsg={setParentMsg || setMsg}
              onPaymentUploaded={onPaymentUploaded}
            />
          </Suspense>
        ) : subView === "comisiones" && hasComisionesTab ? (
          <Suspense fallback={<div className="py-4"><ListSkeleton rows={4} /></div>}>
            <MisComisiones myId={profileId} setMsg={setParentMsg || setMsg} embedded />
          </Suspense>
        ) : subView === "personal" ? (
          <div className="max-w-2xl mx-auto">
            <DatosPersonalesCard
              form={personalForm}
              setForm={setPersonalForm}
              onSave={handleSavePersonal}
              loading={loading}
              isSaving={savingPersonal}
            />
          </div>
        ) : subView === "marca" ? (
          <div className="max-w-2xl mx-auto">
            <IdentidadEmpresarialCard
              form={businessForm}
              setForm={setBusinessForm}
              onSave={handleSaveBusiness}
              loading={loading}
              isSaving={savingBusiness}
              isSuperadmin={isSuperadmin}
              isEstudiante={isEstudiante}
              readOnly={isTeam}
            />
          </div>
        ) : subView === "spei" && !isPlayApp && (isSuperadmin || isTeam) ? (
          <div className="max-w-2xl mx-auto">
            <div className="flux-card rounded-2xl p-5 md:p-6">
              <div className="flex items-center justify-between mb-1">
                <h2 className="font-bold text-base text-[#0B1929] flex items-center gap-2" style={{ fontFamily: "DM Sans" }}>
                  <CreditCard size={18} className="text-[var(--brand-primary)]" /> Datos de Cobro de la Plataforma (SPEI)
                </h2>
                <div className="h-6 flex items-center justify-end min-w-[24px]">
                  {savingConfig && <Loader2 size={16} className="text-[#6B7A8D] animate-spin" />}
                  {configSuccess && !savingConfig && <CheckCircle2 size={16} className="text-emerald-500" />}
                  {configError && !savingConfig && <XCircle size={16} className="text-red-500" title="Error al guardar config" />}
                </div>
              </div>
              <p className="text-xs text-[#6B7A8D] mb-5">
                {isSuperadmin
                  ? "Cuenta bancaria a la que los nutriólogos y atletas realizan sus transferencias SPEI en la versión Web."
                  : "Datos de la cuenta a la que los nutriólogos realizan sus pagos (solo lectura)."}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Banco</label>
                  <input
                    className={`w-full px-3.5 py-2.5 rounded-xl border border-[rgba(15,23,42,0.1)] bg-[#F7F9FC] text-sm text-[#0B1929] focus:outline-none ${isSuperadmin ? "focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white" : "text-[#6B7A8D] cursor-not-allowed"}`}
                    placeholder="Ej. BBVA, BANAMEX..."
                    value={configPago.banco}
                    onChange={(e) => isSuperadmin && setConfigPago((p) => ({ ...p, banco: e.target.value }))}
                    readOnly={!isSuperadmin}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5">CLABE Interbancaria (18 dígitos)</label>
                  <input
                    className={`w-full px-3.5 py-2.5 rounded-xl border border-[rgba(15,23,42,0.1)] bg-[#F7F9FC] text-sm font-mono tracking-widest text-[#0B1929] focus:outline-none ${isSuperadmin ? "focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white" : "text-[#6B7A8D] cursor-not-allowed"}`}
                    placeholder="000000000000000000"
                    maxLength={18}
                    value={configPago.clabe}
                    onChange={(e) => isSuperadmin && setConfigPago((p) => ({ ...p, clabe: e.target.value.replace(/\D/g, "") }))}
                    readOnly={!isSuperadmin}
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[11px] font-bold text-[#6B7A8D] uppercase tracking-wider mb-1.5">Beneficiario / Razón Social</label>
                  <input
                    className={`w-full px-3.5 py-2.5 rounded-xl border border-[rgba(15,23,42,0.1)] bg-[#F7F9FC] text-sm text-[#0B1929] focus:outline-none ${isSuperadmin ? "focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white" : "text-[#6B7A8D] cursor-not-allowed"}`}
                    placeholder="Ej. Flux Technologies SA de CV"
                    value={configPago.beneficiario}
                    onChange={(e) => isSuperadmin && setConfigPago((p) => ({ ...p, beneficiario: e.target.value }))}
                    readOnly={!isSuperadmin}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ═══════════════════════════════════════════════════════════════════
             HUB RAÍZ DE AJUSTES (1 col móvil exacto a referencia | 2 cols desktop)
          ═══════════════════════════════════════════════════════════════════ */
          <div className="space-y-4 md:space-y-6">
            {/* BUZÓN CONDICIONAL: SOLICITUDES DE COLEGA */}
            {solicitudes.length > 0 && !isTeam && (
              <div className="flux-card rounded-2xl p-4 md:p-5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D] mb-3">
                  Solicitudes de Paciente
                </h3>
                <div className="flex flex-col gap-3">
                  {solicitudes.map((req) => (
                    <div key={req.id} className="bg-[#F7F9FC] p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs sm:text-sm text-[#0B1929]">
                        <strong>{req.from_nutriologo_nombre}</strong> desea agregarte como paciente para asignarte planes.
                      </p>
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => { await dbPatch(`solicitudes_entrenamiento?id=eq.${req.id}`, { estado: "rechazada" }); loadProfile(); }}
                          className="h-9 px-3.5 text-xs font-semibold bg-white border border-[rgba(15,23,42,0.1)] text-[#6B7A8D] rounded-xl hover:bg-gray-50 flex-1 sm:flex-initial cursor-pointer"
                        >
                          Rechazar
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await dbPost("clientes", {
                              nombre: personalForm.nombre || "Colega",
                              objetivo: "Entrenamiento entre colegas",
                              email: personalForm.email,
                              telefono: personalForm.telefono || null,
                              fecha_nacimiento: personalForm.fecha_nacimiento || null,
                              genero: personalForm.genero || null,
                              pais: personalForm.pais || "México",
                              estado_provincia: personalForm.estado_provincia || null,
                              avatar_url: personalForm.avatar_url || null,
                              nutriologo_id: req.from_nutriologo_id,
                              auth_id: profileId,
                              activo: true,
                            });
                            await dbPatch(`solicitudes_entrenamiento?id=eq.${req.id}`, { estado: "aceptada" });
                            await loadProfile();
                            const updatedRoles = await refreshUserRoles(profileId, personalForm.email).catch(() => []);
                            if (updatedRoles && updatedRoles.length > 0) {
                              setCurrentMultiRoles(updatedRoles);
                              try { localStorage.setItem("flux_multi_roles", JSON.stringify(updatedRoles)); } catch {}
                              if (typeof onRolesUpdated === "function") onRolesUpdated(updatedRoles);
                            }
                          }}
                          className="h-9 px-3.5 text-xs font-bold bg-[var(--brand-primary)] text-white rounded-xl hover:opacity-90 flex-1 sm:flex-initial cursor-pointer"
                        >
                          Aceptar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
              {/* BLOQUE 1: CAMBIAR PERFIL (1° en móvil | Columna derecha arriba en desktop) */}
              {hasMultipleRoles && (
                <div className="order-1 lg:col-span-5 lg:col-start-8 lg:row-start-1">
                  <RoleSwitcher
                    currentRole={role}
                    currentData={_peekP || { id: profileId }}
                    multiRoles={currentMultiRoles}
                    onChangeRole={onChangeRole}
                  />
                </div>
              )}

              {/* COLUMNA PRINCIPAL: BLOQUE 2 (MI PERFIL) + BLOQUE 3 (MEMBRESÍA / COMISIONES) */}
              <div className="order-2 lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:row-span-4 flex flex-col gap-4 md:gap-5">
                {/* BLOQUE 2 — MI PERFIL */}
                <section className="flux-card rounded-2xl p-4 md:p-5 space-y-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
                    Mi Perfil
                  </p>

                  <div className="flex items-center gap-3.5 min-w-0">
                    {personalForm.avatar_url ? (
                      <CachedImage
                        src={personalForm.avatar_url}
                        alt={fullNameDisplay}
                        className="w-14 h-14 rounded-full object-cover border border-[rgba(15,23,42,0.08)] bg-[#F7F9FC] shrink-0"
                        fallback={
                          <div className="w-14 h-14 rounded-full bg-[#F3F6FA] text-[var(--brand-primary)] font-bold text-base flex items-center justify-center shrink-0">
                            {getInitials(fullNameDisplay)}
                          </div>
                        }
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-full bg-[#F3F6FA] text-[var(--brand-primary)] font-bold text-base flex items-center justify-center shrink-0">
                        {getInitials(fullNameDisplay)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <h2 className="text-base md:text-lg font-bold text-[#0B1929] leading-tight truncate" style={{ fontFamily: "DM Sans" }}>
                        {fullNameDisplay}
                      </h2>
                      {personalForm.email && (
                        <p className="text-xs text-[#6B7A8D] truncate mt-0.5">{personalForm.email}</p>
                      )}
                      {personalForm.telefono && (
                        <p className="text-xs text-[#6B7A8D] flux-num truncate mt-0.5">{personalForm.telefono}</p>
                      )}
                    </div>
                  </div>

                  {/* Franja suave de metadata + escudo de verificación */}
                  <div className="bg-[#F3F6FA] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#475569] truncate">
                      {metaPillText}
                    </span>
                    {(businessForm.cedula || isSuperadmin) && (
                      <ShieldCheck size={16} className="text-[#475569] shrink-0" title={businessForm.cedula ? `Cédula ${businessForm.cedula}` : "Cuenta verificada"} />
                    )}
                  </div>

                  {/* Filas de configuración contextual */}
                  <div className="divide-y divide-[rgba(15,23,42,0.06)] flux-hairline-t">
                    <button
                      type="button"
                      onClick={() => openSubView("marca")}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 text-sm font-medium text-[#0B1929] min-w-0">
                        {isRecepcion ? (
                          <Building2 size={16} className="text-[#475569] shrink-0" />
                        ) : (
                          <Palette size={16} className="text-[#475569] shrink-0" />
                        )}
                        <span className="truncate">{brandRowTitle}</span>
                      </span>
                      <span className="flex items-center gap-1.5 text-xs font-medium text-[#6B7A8D] shrink-0 max-w-[48%]">
                        <span className="truncate">{brandRowValue}</span>
                        <ChevronRight size={15} className="text-[#94A3B8] shrink-0" />
                      </span>
                    </button>

                    {!isPlayApp && (isSuperadmin || isTeam) && (
                      <button
                        type="button"
                        onClick={() => openSubView("spei")}
                        className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 text-sm font-medium text-[#0B1929] min-w-0">
                          <CreditCard size={16} className="text-[#475569] shrink-0" />
                          <span className="truncate">Datos de Cobro (SPEI)</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-medium text-[#6B7A8D] flux-num shrink-0 max-w-[48%]">
                          <span className="truncate">{speiLast4}</span>
                          <ChevronRight size={15} className="text-[#94A3B8] shrink-0" />
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Acción inferior centrada: Editar datos personales */}
                  <div className="flux-hairline-t pt-3 flex justify-center">
                    <button
                      type="button"
                      onClick={() => openSubView("personal")}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-primary)] hover:opacity-80 py-1 px-3 rounded-lg transition-opacity cursor-pointer"
                    >
                      <Pencil size={14} />
                      <span>Editar datos personales</span>
                    </button>
                  </div>
                </section>

                {/* BLOQUE 3A — MI MEMBRESÍA (Nutriólogo / Nutriólogo Estudiante) */}
                {hasMembresiaTab && membershipSummary && (
                  <section
                    onClick={!isPlayApp ? () => openSubView("membresia") : undefined}
                    className={`flux-card rounded-2xl p-4 md:p-5 space-y-3.5 ${!isPlayApp ? "cursor-pointer hover:border-[var(--brand-primary)]/35 transition-colors" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
                        Mi Membresía
                      </p>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${membershipSummary.statusTone}`}>
                        {membershipSummary.pillText}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="text-[#0B1929] font-medium">Capacidad de pacientes</span>
                        <span className="font-bold text-[#0B1929] flux-num">
                          {membershipSummary.activePatientsCount} / {membershipSummary.maxPatients ?? "∞"} pacientes
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#E8EEF6] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${membershipSummary.pct}%`,
                            background: membershipSummary.pct >= 95 ? "#F59E0B" : "var(--brand-primary)",
                          }}
                        />
                      </div>
                    </div>

                    {membershipSummary.vigenciaText && (
                      <p className="text-xs text-[#6B7A8D]">{membershipSummary.vigenciaText}</p>
                    )}

                    {isPlayApp ? (
                      <div className="bg-[#F3F6FA] rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#475569]">
                        <Info size={15} className="text-[#6B7A8D] shrink-0 mt-0.5" />
                        <span>Administra tu plan y facturación desde el portal web</span>
                      </div>
                    ) : (
                      <div className="flux-hairline-t pt-3 flex items-center justify-between text-xs font-semibold text-[var(--brand-primary)]">
                        <span>Administrar plan, pagos y comprobantes</span>
                        <ChevronRight size={15} />
                      </div>
                    )}
                  </section>
                )}

                {/* BLOQUE 3B — MIS COMISIONES (Staff / Administrativo) */}
                {hasComisionesTab && (
                  <button
                    type="button"
                    onClick={() => openSubView("comisiones")}
                    className="w-full text-left flux-card hover:border-[var(--brand-primary)]/35 rounded-2xl p-4 md:p-5 space-y-2.5 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
                        Mis Comisiones
                      </p>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--brand-primary)]/[0.12] text-[var(--brand-primary)]">
                        {MODALIDAD_LABELS[compResumen?.modalidad] || "Esquema activo"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                          Resumen de comisiones y nómina
                        </p>
                        <p className="text-xs text-[#6B7A8D] truncate mt-0.5">
                          Consulta tus ingresos mensuales, afiliados y estado de transferencia
                        </p>
                      </div>
                      <ChevronRight size={16} className="text-[#94A3B8] shrink-0" />
                    </div>
                  </button>
                )}
              </div>

              {/* BLOQUE 4 (SESIÓN LIMPIO) + PIE DISCRETO ELIMINAR CUENTA */}
              <div className={`order-3 lg:col-span-5 lg:col-start-8 ${hasMultipleRoles ? "lg:row-start-2" : "lg:row-start-1"} flex flex-col gap-4`}>
                <div className="flux-card rounded-2xl overflow-hidden divide-y divide-[rgba(15,23,42,0.06)]">
                  {showWebStoreBtn && (
                    <button
                      type="button"
                      onClick={() => (window.location.href = "/")}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-sm font-medium text-[#0B1929] hover:bg-[#F7F9FC] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3">
                        <ShoppingBag size={17} className="text-[#475569]" />
                        <span>Ir a la tienda FLUX</span>
                      </span>
                      <ChevronRight size={15} className="text-[#94A3B8]" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full px-4 py-3.5 flex items-center gap-3 text-sm font-medium text-[#0B1929] hover:bg-[#F7F9FC] transition-colors cursor-pointer text-left"
                  >
                    <LogOut size={17} className="text-[#475569]" />
                    <span>Cerrar Sesión</span>
                  </button>
                </div>

                {!isSuperadmin && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteText("");
                        setDeleteError("");
                        setShowDeleteModal(true);
                      }}
                      className="text-xs font-semibold text-rose-600/85 hover:text-rose-700 py-2 px-3 rounded-lg transition-colors cursor-pointer"
                    >
                      Eliminar mi cuenta
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

      {showDeleteModal && (
        <div className="fixed inset-0 z-[200] bg-[#0B1929]/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-[#E2E8F0] shadow-2xl">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans, sans-serif" }}>
                    Eliminar cuenta definitivamente
                  </h3>
                  <p className="text-xs text-[#6B7A8D]">Esta acción es permanente e irreversible</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isDeleting && setShowDeleteModal(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-[#6B7A8D] flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-red-50/70 border border-red-100 rounded-2xl p-3.5 text-xs text-red-900 space-y-1.5 mb-4 leading-relaxed">
              <p>
                Se eliminará tu perfil profesional, credenciales de acceso, configuración de consultorio y los expedientes clínicos vinculados a este consultorio. Los pacientes que cuenten con un perfil independiente o en otro consultorio conservarán esas cuentas intactas.
              </p>
            </div>

            <div className="space-y-2 mb-5">
              <label className="block text-xs font-bold text-[#0B1929]">
                Escribe <span className="font-mono text-red-600 bg-red-50 px-1.5 py-0.5 rounded">ELIMINAR</span> para confirmar la baja definitiva:
              </label>
              <input
                type="text"
                value={confirmDeleteText}
                onChange={(e) => setConfirmDeleteText(e.target.value)}
                placeholder="ELIMINAR"
                disabled={isDeleting}
                className="w-full px-3.5 py-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm font-mono text-[#0B1929] focus:outline-none focus:border-red-500"
              />
              {deleteError && (
                <p className="text-xs text-red-600 font-medium mt-1">{deleteError}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-[#6B7A8D] hover:bg-gray-100 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting || confirmDeleteText.trim().toUpperCase() !== "ELIMINAR"}
                onClick={handleDeleteOwnAccount}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
                  confirmDeleteText.trim().toUpperCase() === "ELIMINAR" && !isDeleting
                    ? "bg-red-600 hover:bg-red-700 text-white cursor-pointer shadow-md shadow-red-500/20"
                    : "bg-gray-200 text-gray-400 cursor-not-allowed"
                }`}
              >
                {isDeleting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Eliminando...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    <span>Confirmar baja definitiva</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

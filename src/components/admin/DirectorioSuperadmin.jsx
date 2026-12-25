import { useState, useEffect, useMemo, useRef } from "react";
import { updateProfile, authInvite, authResetPassword, storageUpload, storageListFolder, storageRemoveMany, dbPeek, dbGet, dbGetFresh, dbPost, dbPatch, dbDel, updateQueryCache, invalidateCache } from "../../lib/supabase";
import { 
  User, UserPlus, MessageCircle, Pencil, X, Plus, Mail, ChevronDown, ChevronUp, 
  Users, Search, Target, CheckCircle2, AlertCircle, Dumbbell, Trash2,
  ArrowLeft, Clock, Sparkles, UtensilsCrossed, Phone, Edit2, Lock
} from "lucide-react";
import { ListSkeleton } from "../ui/Skeleton";
import { CustomSelect } from "../ui/CustomSelect";
import { ActionMenu } from "../ui/ActionMenu";
import BrandColorPicker from "../ui/BrandColorPicker";
import PhotoUploadBox from "../ui/PhotoUploadBox";
import { useBackButton } from "../../lib/backButtonHandler";
import { CachedImage } from "../../lib/mediaCache";
import { calcEdadFromBirthdate } from "../../lib/bodyComposition";
import { peekClinicalRecord } from "../../lib/clinicalRecord";
import { checkAndCleanOrphanedEmail, deleteNutriologoAccount } from "../../lib/authRoles";
import { splitFullName, joinFullName, formatShortName } from "../../utils/helpers";

const getInitials = (name) => {
  if (!name) return "P";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const sanitizeWhatsAppPhone = (phone) => {
  if (!phone) return "";
  let clean = String(phone).replace(/\D/g, "");
  if (clean.length === 10) clean = "52" + clean;
  return clean;
};

const getWhatsAppUrl = (phone, text) => {
  const cleanPhone = sanitizeWhatsAppPhone(phone);
  if (!cleanPhone) return "";
  if (!text) return `https://wa.me/${cleanPhone}`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
};

const buildWhatsAppMessage = (c, templateType, remitente) => {
  const primerNombre = (c.nombre || "campeón").trim().split(" ")[0];
  const sender = remitente || "tu especialista";

  if (templateType === "cuestionario") {
    const appUrl = typeof window !== "undefined" ? window.location.origin : "https://flux-sport.com";
    return `¡Hola ${primerNombre}! 👋 Te saluda ${sender}. Te recuerdo llenar tu cuestionario inicial en tu app FLUX antes de nuestra cita para tener listo tu plan personalizado: ${appUrl} 💪`;
  }

  if (templateType === "inactividad") {
    return `¡Hola ${primerNombre}! 👋 Te escribe ${sender}. Noté que llevas unos días sin registrar tus comidas o entrenamientos en tu app FLUX. ¿Cómo te has sentido? ¿Se te ha complicado algún ejercicio o comida? Recuerda que estoy aquí para apoyarte y podemos hacer cualquier ajuste que necesites 💪`;
  }

  if (templateType === "renovacion") {
    return `¡Hola ${primerNombre}! 🎯 Te escribe ${sender}. Tu plan actual de entrenamiento y nutrición está por concluir. ¡Muchas felicidades por el esfuerzo y constancia en el proceso! 🚀 ¿Cuándo tienes un espacio para agendar tu cita de valoración y preparar tu siguiente ciclo con nuevos objetivos?`;
  }

  if (templateType === "bienvenida") {
    return `¡Hola ${primerNombre}! 🎉 ¡Te damos la bienvenida a FLUX! Ya tienes activo tu plan. Recuerda entrar a tu app para consultar tus rutinas de entrenamiento y nutrición. Cualquier duda que tengas sobre cómo registrar tus avances, aquí estoy para ayudarte 🙌`;
  }

  return `¡Hola ${primerNombre}! 👋 Te saluda ${sender}. Paso a saludarte y ver cómo vas con tu plan esta semana. ¿Tienes alguna duda con tus entrenamientos o tu alimentación? ¡A seguir con toda la motivación! 💥`;
};

const uploadLogo = async (file) => {
  const ext  = file.name.split(".").pop();
  const fname = `${Date.now()}.${ext}`;
  return await storageUpload("logos", fname, file);
};

const Btn = ({ children, onClick, disabled, small, outline, grad, className = "" }) => {
  let baseClass = "inline-flex items-center justify-center font-medium transition-all duration-200 rounded-lg outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed";
  if (small) baseClass += " px-3 py-1.5 text-xs";
  else baseClass += " px-4 py-2 text-sm";
  
  if (grad) baseClass += " bg-[var(--brand-primary)] text-white hover:opacity-90 border-transparent shadow-sm focus:ring-[var(--brand-primary)]";
  else if (outline) baseClass += " border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus:ring-slate-200";
  else baseClass += " bg-[var(--brand-primary)] text-white hover:opacity-90 border-transparent shadow-sm focus:ring-[var(--brand-primary)]";
  
  if (outline && className.includes("text-red-500")) {
    baseClass = baseClass.replace("text-slate-700 hover:bg-slate-50", "text-red-600 hover:bg-red-50 border-red-200");
  }
  
  return <button onClick={onClick} disabled={disabled} className={`${baseClass} ${className}`}>{children}</button>;
};

const Modal = ({ title, onClose, children }) => {
  useBackButton(true, onClose, 20);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-0 md:p-4 bg-[#0B1929]/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-none md:rounded-2xl shadow-xl border-0 md:border border-[#E2E8F0] w-full md:max-w-md h-full max-h-full md:h-auto overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] modal-safe-header">
          <h3 className="text-lg font-bold text-[#0B1929] flex items-center gap-2">{title}</h3>
          <button onClick={onClose} className="p-1 rounded-md text-[#6B7A8D] hover:text-[#0B1929] hover:bg-slate-100 transition-colors"><X size={20} /></button>
        </div>
        <div className="p-5 md:p-6 space-y-4 flex-1 md:max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

const Field = ({ label, hint, children }) => (
  <div>
    <label className="block text-sm font-semibold text-slate-700 mb-1.5">{label}</label>
    {children}
    {hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
  </div>
);

const LogoPicker = ({ value, onChange, onRemove, uploading }) => (
  <div className="mt-1">
    <PhotoUploadBox
      value={value}
      onChange={onChange}
      onRemove={onRemove}
      uploading={uploading}
      label="Subir logo"
      size="sm"
      shape="square"
    />
  </div>
);

export function DirectorioSuperadmin({ myId, clientes, loadClientes, setMsg, setSelected, setTab, setEditClient, toggleActivo, isSuperadmin: propIsSuperadmin = null }) {
  const _peekNutris = dbPeek("profiles?role=in.(nutriologo,nutriologo_estudiante)&order=created_at.desc");
  const _peekMe = myId ? dbPeek(`profiles?id=eq.${myId}`) : null;
  const [nutriologos, setNutriologos] = useState(() => {
    if (Array.isArray(_peekMe) && _peekMe.length > 0 && Array.isArray(_peekNutris)) {
      const owner = { ..._peekMe[0], isSuperadmin: true, nombre_marca: _peekMe[0].nombre_marca || "Flux Sports" };
      return [owner, ..._peekNutris];
    }
    return Array.isArray(_peekNutris) ? _peekNutris : [];
  });
  const [loading, setLoading] = useState(() => _peekNutris === null);
  const hasLoadedRef = useRef(_peekNutris !== null);
  const [search, setSearch] = useState("");
  
  // Modals state
  const [showInviteNutri, setShowInviteNutri] = useState(false);
  const [showEditNutri, setShowEditNutri] = useState(null);
  const [showNewClient, setShowNewClient] = useState(false);
  const [showConfirmDeleteNutri, setShowConfirmDeleteNutri] = useState(false);
  const [confirmDeleteNutriText, setConfirmDeleteNutriText] = useState("");
  
  const [conflictUser, setConflictUser] = useState(null);
  const [conflictType, setConflictType] = useState(null);

  useBackButton(!!conflictUser, () => setConflictUser(null), 30);
  
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  
  // Vista detallada de pacientes del nutriólogo
  const [selectedNutri, setSelectedNutri] = useState(() => {
    try {
      const s = sessionStorage.getItem("flux_admin_selected_nutri");
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (selectedNutri) {
      sessionStorage.setItem("flux_admin_selected_nutri", JSON.stringify(selectedNutri));
    } else {
      sessionStorage.removeItem("flux_admin_selected_nutri");
    }
  }, [selectedNutri]);

  useBackButton(!!selectedNutri, () => setSelectedNutri(null), 15);

  const [patientSearch, setPatientSearch] = useState("");
  const [patientFilter, setPatientFilter] = useState("todos"); // "todos" | "inactivos" | "venciendo" | "al_dia"
  const [nutriFilter, setNutriFilter] = useState("todos"); // "todos" | "titulares" | "estudiantes" | "alerta"
  const [retentionData, setRetentionData] = useState({ activeCiclos: [], lastActivityMap: {} });

  // Forms
  const [formNutri, setFormNutri] = useState({ nombres: "", apellidos: "", email: "", telefono: "", nombre_marca: "", logo_url: "", color_primario: "#1A6FD4", role: "nutriologo", cedula: "" });
  const [editFormNutri, setEditFormNutri] = useState({ nombres: "", apellidos: "", nombre_marca: "", color_primario: "", email: "", telefono: "", logo_url: "", role: "nutriologo", cedula: "", creado_por_nombre: "" });
  const [formClient, setFormClient] = useState({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });

  const [resolvedOwnerId, setResolvedOwnerId] = useState(myId);
  const [myName, setMyName] = useState("");
  const [myRole, setMyRole] = useState("superadmin");
  const isOwnerSuperadmin = propIsSuperadmin ?? (myRole === "superadmin");
  const [fluxStaffList, setFluxStaffList] = useState([]);
  const [recibosNutriList, setRecibosNutriList] = useState(() => {
    const peeked = dbPeek("recibos_pago?order=created_at.desc");
    return Array.isArray(peeked) ? peeked : [];
  });
  const [statusOverridesMap, setStatusOverridesMap] = useState(() => {
    const peeked =
      dbPeek("configuracion_plataforma?id=eq.1&select=landing_config") ||
      dbPeek("configuracion_plataforma?id=eq.1");
    return peeked?.[0]?.landing_config?.nutri_status_overrides || {};
  });
  const deletingNutriIdsRef = useRef(new Set());

  const loadNutriologos = async ({ forceFresh = false } = {}) => {
    if (!hasLoadedRef.current) setLoading(true);
    const fetcher = forceFresh ? dbGetFresh : dbGet;
    try {
      const [rawData, currentUser, rawFluxStaff, rawRecibos, rawCfg] = await Promise.all([
        fetcher("profiles?role=in.(nutriologo,nutriologo_estudiante)&order=created_at.desc").catch(() => []),
        fetcher(`profiles?id=eq.${myId}`).catch(() => []),
        fetcher("profiles?role=in.(superadmin,staff)&select=id,nombre,role,activo&order=nombre.asc").catch(() => []),
        fetcher("recibos_pago?order=created_at.desc").catch(() => []),
        fetcher("configuracion_plataforma?id=eq.1&select=landing_config").catch(() => []),
      ]);
      const data = (rawData || []).filter(n => !deletingNutriIdsRef.current.has(n.id));
      // Filtrar estrictamente solo al Staff de FLUX y Superadmin (nunca administrativos de nutriólogos)
      const cleanFluxStaff = (rawFluxStaff || []).filter(
        s => (s.role === "staff" || s.role === "superadmin") && (s.nombre || "").trim()
      );
      setFluxStaffList(cleanFluxStaff);
      if (Array.isArray(rawRecibos)) setRecibosNutriList(rawRecibos);
      const overridesFromDb = rawCfg?.[0]?.landing_config?.nutri_status_overrides;
      if (overridesFromDb && typeof overridesFromDb === "object") {
        setStatusOverridesMap(overridesFromDb);
      }
      
      if (currentUser && currentUser.length > 0) {
        const me = currentUser[0];
        setMyName(me.nombre || "Staff");
        setMyRole(me.role || "superadmin");

        let owner = { ...me };
        // Si es staff/administrativo, el "dueño" del directorio corporativo es su jefe (el superadmin)
        if (me.role === "staff" || me.role === "administrativo") {
          if (me.nutriologo_id) {
            const boss = await dbGet(`profiles?id=eq.${me.nutriologo_id}`).catch(() => []);
            if (boss && boss.length > 0) owner = { ...boss[0] };
          } else {
            const superBoss = await dbGet("profiles?role=eq.superadmin&limit=1").catch(() => []);
            if (superBoss && superBoss.length > 0) owner = { ...superBoss[0] };
          }
        }

        setResolvedOwnerId(owner.id);
        owner.isSuperadmin = true;
        
        owner.nombre_marca = owner.nombre_marca || "Flux Sports";
        
        setNutriologos([owner, ...(data || [])]);
      } else if (data && data.length > 0) {
        setNutriologos(data);
      }
    } catch(e) {
      const isOffline = !navigator.onLine || (e?.message || "").toLowerCase().includes("offline");
      if (!isOffline) setMsg("❌ Error cargando nutriólogos");
    }
    hasLoadedRef.current = true;
    setLoading(false);
  };

  useEffect(() => {
    loadNutriologos();
    let timer = null;
    const onCacheUpdated = (ev) => {
      if (deletingNutriIdsRef.current.size > 0) return;
      const table = ev?.detail?.table;
      if (table && !["profiles", "clientes", "recibos_pago", "configuracion_plataforma", "solicitudes_profesionales", "*"].includes(table)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (deletingNutriIdsRef.current.size === 0) loadNutriologos();
      }, 250);
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, []);

  const handleLogoChange = async (e, setFnc) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadLogo(file);
      setFnc(p => ({ ...p, logo_url: url }));
      setMsg("✅ Logo subido");
    } catch(err) {
      setMsg("❌ Error al subir logo: " + err.message);
    }
    setUploadingLogo(false);
  };

  const inviteNutri = async () => {
    const cleanEmail = (formNutri.email || "").trim().toLowerCase();
    const cleanNombres = (formNutri.nombres || "").trim();
    const cleanApellidos = (formNutri.apellidos || "").trim();
    const cleanNombre = joinFullName(cleanNombres, cleanApellidos);
    if (!cleanEmail || !cleanNombres) { setMsg("❌ Nombre(s) y email requeridos"); return; }
    setSaving(true);
    try {
      const { existingProfiles, existingClientes } = await checkAndCleanOrphanedEmail(cleanEmail);

      if (existingProfiles.length > 0 && ["nutriologo", "nutriologo_estudiante"].includes(existingProfiles[0].role)) {
        try {
          await authResetPassword(cleanEmail);
          setMsg("✅ Este nutriólogo ya está registrado. Se le reenvió un enlace de acceso a su correo.");
        } catch (err) {
          setMsg("✅ Este nutriólogo ya está registrado. (" + err.message + ")");
        }
        setShowInviteNutri(false);
        setSaving(false);
        return;
      }

      if (existingProfiles.length > 0 || existingClientes.length > 0) {
        setConflictUser({
          profile: existingProfiles[0],
          cliente: existingClientes[0],
          email: cleanEmail,
          typedData: { ...formNutri, email: cleanEmail, nombre: cleanNombre, apellidos: cleanApellidos || null }
        });
        setConflictType("nutri");
        setShowInviteNutri(false);
        setSaving(false);
        return;
      }

      const targetRole = formNutri.role || "nutriologo";
      const finalCedula = targetRole === "nutriologo" ? (formNutri.cedula?.trim() || null) : null;
      const authUser = await authInvite(cleanEmail, { 
        role: targetRole, 
        nombre: cleanNombre,
        apellidos: cleanApellidos || null,
        telefono: formNutri.telefono || null,
        nombre_marca: formNutri.nombre_marca || null,
        logo_url: formNutri.logo_url || null,
        color_primario: formNutri.color_primario || "#1A6FD4",
        cedula: finalCedula,
        creado_por_nombre: myName || null,
      });
      if (authUser?.id) {
        await updateProfile(authUser.id, {
          role: targetRole,
          nombre: cleanNombre,
          apellidos: cleanApellidos || null,
          telefono: formNutri.telefono,
          nombre_marca: formNutri.nombre_marca,
          logo_url: formNutri.logo_url,
          color_primario: formNutri.color_primario,
          cedula: finalCedula,
          creado_por_nombre: myName,
          activo: true
        }).catch(() => {});
      }
      setShowInviteNutri(false);
      setFormNutri({ nombres: "", apellidos: "", email: "", telefono: "", nombre_marca: "", logo_url: "", color_primario: "#1A6FD4", role: "nutriologo", cedula: "" });
      loadNutriologos();
      setMsg("✅ Invitación enviada al nutriólogo");
    } catch (e) {
      if (e.message?.includes("already been registered")) {
        try {
          await authResetPassword(cleanEmail);
          setMsg("⚠️ El correo ya existía en Auth; se le envió un enlace para configurar su contraseña.");
        } catch (err) {
          setMsg("❌ Este usuario ya tiene cuenta registrada.");
        }
      } else {
        setMsg("❌ " + e.message);
      }
    }
    setSaving(false);
  };

  const resendNutriAccess = async (emailToSend) => {
    if (!emailToSend) return;
    setSaving(true);
    try {
      await authResetPassword(emailToSend.trim());
      setMsg(`✅ Enlace de acceso/contraseña enviado a ${emailToSend}`);
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setSaving(false);
  };

  const saveEditNutri = async () => {
    const cleanNombres = (editFormNutri.nombres || "").trim();
    if (!cleanNombres) { setMsg("❌ El nombre es obligatorio"); return; }
    const cleanApellidos = (editFormNutri.apellidos || "").trim();
    setSaving(true);
    try {
      const { nombres: _n, ...restForm } = editFormNutri;
      const payload = {
        ...restForm,
        nombre: joinFullName(cleanNombres, cleanApellidos),
        apellidos: cleanApellidos || null,
      };
      delete payload.email;
      if (showEditNutri?.isSuperadmin) {
        delete payload.role;
        delete payload.creado_por_nombre;
      } else if (myRole === "superadmin") {
        payload.creado_por_nombre = payload.creado_por_nombre?.trim() || null;
      } else {
        delete payload.creado_por_nombre;
      }
      if (payload.role === "nutriologo_estudiante") {
        payload.cedula = null;
      } else if (payload.cedula !== undefined) {
        payload.cedula = payload.cedula?.trim() || null;
      }
      await updateProfile(showEditNutri.id, payload);
      setSelectedNutri(prev => prev && prev.id === showEditNutri.id ? { ...prev, ...payload } : prev);
      setShowEditNutri(null);
      loadNutriologos();
      setMsg("✅ Cambios guardados");
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setSaving(false);
  };

  // Evalúa el estado automático por pagos y el modo efectivo (auto | forzar_activo | forzar_inactivo)
  const getNutriAccountStatus = (n) => {
    if (!n || n.isSuperadmin || n.isAtletas) {
      return {
        mode: "auto",
        isActive: true,
        autoActive: true,
        inGrace: false,
        badgeLabel: "Activo",
        description: "Cuenta corporativa principal con acceso permanente.",
      };
    }

    const today = new Date();
    const recibosForNutri = (recibosNutriList || []).filter((r) => r.nutriologo_id === n.id);
    const tienePendiente = recibosForNutri.some((r) => r.estado === "pendiente");
    const approvedNutri = recibosForNutri.filter((r) => r.estado === "aprobado");
    const lastApproved = approvedNutri.sort((a, b) =>
      String(b.fecha_corte_mes || "").localeCompare(String(a.fecha_corte_mes || ""))
    )[0];

    const nutriRealClients = (clientes || [])
      .filter((c) => c.nutriologo_id === n.id && c.objetivo !== "Mi entrenamiento personal" && c.created_at)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const firstClientDate = nutriRealClients.length > 0 ? new Date(nutriRealClients[0].created_at) : null;

    let autoActive = true;
    let inGrace = false;
    let autoReason = "Sistema automático: suscripción al corriente.";

    if (tienePendiente) {
      autoActive = true;
      autoReason = "Sistema automático: comprobante de pago en revisión.";
    } else if (!firstClientDate && !lastApproved) {
      autoActive = true;
      autoReason = "Sistema automático: cuenta nueva en periodo inicial (sin pacientes aún).";
    } else {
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
        autoActive = false;
        autoReason = "Sistema automático: membresía vencida sin pago registrado (acceso desactivado).";
      } else if (today > expirationDate && today <= blockDate) {
        autoActive = true;
        inGrace = true;
        autoReason = "Sistema automático: en días de gracia (48 h para subir su comprobante).";
      } else {
        autoActive = true;
        autoReason = "Sistema automático: suscripción al corriente.";
      }
    }

    const rawOverride = statusOverridesMap?.[n.id];
    const mode =
      rawOverride === "forzar_activo" || rawOverride === "forzar_inactivo"
        ? rawOverride
        : n.activo === false
        ? "forzar_inactivo"
        : "auto";

    let isActive = autoActive;
    let description = autoReason;

    if (mode === "forzar_activo") {
      isActive = true;
      description = autoActive
        ? "Forzado Activo manualmente (además su suscripción automática está al corriente)."
        : "Forzado Activo manualmente (días de gracia / cortesía otorgados aunque su pago esté vencido).";
    } else if (mode === "forzar_inactivo") {
      isActive = false;
      description = "Forzado Inactivo manualmente: acceso suspendido para el nutriólogo y sus pacientes sin importar la fecha de pago.";
    }

    return {
      mode,
      isActive,
      autoActive,
      inGrace,
      badgeLabel: isActive ? "Activo" : "Inactivo",
      description,
    };
  };

  // Mantener sincronizada la columna profiles.bloqueado en segundo plano cuando el cálculo automático o manual difiera
  useEffect(() => {
    if (loading || !Array.isArray(nutriologos) || nutriologos.length === 0) return;
    nutriologos.forEach((n) => {
      if (!n?.id || n.isSuperadmin || n.isAtletas) return;
      const st = getNutriAccountStatus(n);
      const shouldBlock = !st.isActive;
      const shouldActivoCol = true;
      if (Boolean(n.bloqueado) !== shouldBlock || (st.mode !== "forzar_inactivo" && n.activo === false)) {
        dbPatch(`profiles?id=eq.${n.id}`, { bloqueado: shouldBlock, activo: shouldActivoCol }).catch(() => {});
      }
    });
  }, [nutriologos, recibosNutriList, statusOverridesMap, clientes, loading]);

  const changeNutriStatusMode = async (n, nextMode) => {
    if (!n || n.isSuperadmin || myRole !== "superadmin") return;
    const cleanMode =
      nextMode === "forzar_activo" || nextMode === "forzar_inactivo" ? nextMode : "auto";

    const nextOverrides = { ...(statusOverridesMap || {}) };
    if (cleanMode === "auto") {
      delete nextOverrides[n.id];
    } else {
      nextOverrides[n.id] = cleanMode;
    }
    setStatusOverridesMap(nextOverrides);

    // Calcular si debe quedar bloqueado o desbloqueado con el nuevo modo
    const currentStatus = getNutriAccountStatus(n);
    const nextIsActive =
      cleanMode === "forzar_activo"
        ? true
        : cleanMode === "forzar_inactivo"
        ? false
        : currentStatus.autoActive;
    const nextBloqueado = !nextIsActive;

    setNutriologos((prev) =>
      prev.map((item) =>
        item.id === n.id ? { ...item, bloqueado: nextBloqueado, activo: true } : item
      )
    );
    setShowEditNutri((prev) =>
      prev && prev.id === n.id ? { ...prev, bloqueado: nextBloqueado, activo: true } : prev
    );
    setSelectedNutri((prev) =>
      prev && prev.id === n.id ? { ...prev, bloqueado: nextBloqueado, activo: true } : prev
    );
    updateQueryCache("profiles", (list) =>
      Array.isArray(list)
        ? list.map((item) =>
            item.id === n.id ? { ...item, bloqueado: nextBloqueado, activo: true } : item
          )
        : list
    );

    try {
      const cfgRows = await dbGetFresh("configuracion_plataforma?id=eq.1&select=landing_config").catch(() => []);
      const existingLandingCfg =
        cfgRows?.[0]?.landing_config && typeof cfgRows[0].landing_config === "object"
          ? cfgRows[0].landing_config
          : {};
      await Promise.all([
        dbPatch("configuracion_plataforma?id=eq.1", {
          landing_config: {
            ...existingLandingCfg,
            nutri_status_overrides: nextOverrides,
          },
        }),
        updateProfile(n.id, { bloqueado: nextBloqueado, activo: true }),
      ]);
      invalidateCache("configuracion_plataforma");
      invalidateCache("profiles");
      const modeLabel =
        cleanMode === "auto"
          ? `Modo Automático (${nextIsActive ? "Activo" : "Inactivo"})`
          : cleanMode === "forzar_activo"
          ? "Forzado Activo (Cortesía)"
          : "Forzado Inactivo (Suspendido)";
      setMsg(`✅ Estado actualizado: ${modeLabel}`);
    } catch (e) {
      setMsg("❌ Error al actualizar estado: " + e.message);
      loadNutriologos({ forceFresh: true });
    }
  };

  const deleteNutriologo = async () => {
    if (confirmDeleteNutriText !== "ELIMINAR" || !showEditNutri || showEditNutri.isSuperadmin) return;
    const targetId = showEditNutri.id;
    const nutriEmail = (showEditNutri?.email || "").trim();
    const prevNutris = nutriologos;

    // 1. Cierre inmediato de modal y actualización optimista instantánea (0 ms)
    deletingNutriIdsRef.current.add(targetId);
    setNutriologos(prev => prev.filter(n => n.id !== targetId));
    if (selectedNutri?.id === targetId) setSelectedNutri(null);
    setShowEditNutri(null);
    setShowConfirmDeleteNutri(false);
    setConfirmDeleteNutriText("");
    updateQueryCache("profiles", (list) => Array.isArray(list) ? list.filter(n => n.id !== targetId) : list);
    updateQueryCache("clientes", (list) => Array.isArray(list) ? list.filter(c => c.nutriologo_id !== targetId && c.auth_id !== targetId) : list);
    setMsg("✅ Nutriólogo y sus expedientes eliminados permanentemente.");

    setSaving(true);
    try {
      await deleteNutriologoAccount({ nutriologoId: targetId, email: nutriEmail });
      deletingNutriIdsRef.current.delete(targetId);
      invalidateCache("profiles");
      invalidateCache("clientes");
      await loadNutriologos({ forceFresh: true });
      await loadClientes({ forceFresh: true });
    } catch (e) {
      deletingNutriIdsRef.current.delete(targetId);
      setNutriologos(prevNutris);
      setMsg("❌ Error eliminando nutriólogo: " + e.message);
    }
    setSaving(false);
  };

  const createClient = async () => {
    const cleanEmail = (formClient.email || "").trim().toLowerCase();
    const cleanNombres = (formClient.nombres || "").trim();
    const cleanApellidos = (formClient.apellidos || "").trim();
    const cleanNombre = joinFullName(cleanNombres, cleanApellidos);
    if (!cleanEmail || !cleanNombres) { setMsg("❌ Nombre(s) y email son obligatorios"); return; }
    setSaving(true);
    try {
      const { existingProfiles, existingClientes } = await checkAndCleanOrphanedEmail(cleanEmail);

      // Evitar duplicado si ya es paciente de este mismo directorio corporativo
      const alreadyMine = existingClientes.find(c => c.nutriologo_id === resolvedOwnerId);
      if (alreadyMine) {
        if (!alreadyMine.activo) {
          await dbPatch(`clientes?id=eq.${alreadyMine.id}`, { activo: true, deactivated_at: null });
        }
        try {
          await authResetPassword(cleanEmail);
          setMsg("✅ Este paciente ya estaba en tu lista. Se le reenvió un enlace de acceso a su correo.");
        } catch (err) {
          setMsg("✅ Este paciente ya está en tu lista. (" + err.message + ")");
        }
        setShowNewClient(false);
        setFormClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
        await loadClientes();
        setSaving(false);
        return;
      }

      if (existingProfiles.length > 0 || existingClientes.length > 0) {
        const profile = existingProfiles[0];

        // Consentimiento si es colega o rol superior (solo para cuando lo invitan como paciente)
        if (profile && ["nutriologo", "nutriologo_estudiante", "administrativo", "staff", "superadmin"].includes(profile.role)) {
          await dbPost("solicitudes_entrenamiento", {
            from_nutriologo_id: myId,
            from_nutriologo_nombre: myName || 'Superadmin',
            to_email: cleanEmail,
            estado: "pendiente"
          });

          setMsg("✅ Solicitud de consentimiento enviada. El colega deberá aceptar desde su perfil.");
          setShowNewClient(false);
          setFormClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
          setSaving(false);
          return;
        }

        setConflictUser({
          profile: existingProfiles[0],
          cliente: existingClientes[0],
          email: cleanEmail,
          typedData: { ...formClient, email: cleanEmail, nombre: cleanNombre, apellidos: cleanApellidos || null }
        });
        setConflictType("cliente");
        setShowNewClient(false);
        setSaving(false);
        return;
      }

      const authUser = await authInvite(cleanEmail, { role: "cliente", nombre: cleanNombre });
      await dbPost("clientes", {
        nombre: cleanNombre,
        apellidos: cleanApellidos || null,
        objetivo: formClient.objetivo,
        email: cleanEmail,
        telefono: formClient.telefono,
        nutriologo_id: resolvedOwnerId,
        auth_id: authUser.id,
        activo: true
      });
      setShowNewClient(false);
      setFormClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
      await loadClientes();
      setMsg("✅ Paciente creado y correo de invitación enviado");
    } catch (e) {
      if (e.message?.includes("already been registered")) {
        try {
          const cleanEmailFallback = formClient.email.trim().toLowerCase();
          await dbPost("clientes", {
            nombre: cleanNombre,
            apellidos: cleanApellidos || null,
            objetivo: formClient.objetivo,
            email: cleanEmailFallback,
            telefono: formClient.telefono,
            nutriologo_id: resolvedOwnerId,
            activo: true
          });
          await authResetPassword(cleanEmailFallback).catch(() => {});
          setShowNewClient(false);
          setFormClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
          await loadClientes();
          setMsg("✅ Paciente vinculado y se le envió un enlace para configurar su contraseña.");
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
      const p = conflictUser.profile;
      const c = conflictUser.cliente;
      const targetId = p?.id || c?.auth_id;

      const finalNombre = useNewData ? conflictUser.typedData.nombre : (p?.nombre || c?.nombre || conflictUser.typedData.nombre);
      const finalApellidos = useNewData ? (conflictUser.typedData.apellidos || null) : (p?.apellidos || c?.apellidos || conflictUser.typedData.apellidos || null);
      const finalTelefono = useNewData ? conflictUser.typedData.telefono : (p?.telefono || c?.telefono || conflictUser.typedData.telefono);

      if (conflictType === "nutri") {
        const targetRole = conflictUser.typedData?.role || "nutriologo";
        const finalCedula = targetRole === "nutriologo" ? (conflictUser.typedData.cedula || p?.cedula || null) : null;
        if (p) {
          await dbPatch(`profiles?id=eq.${p.id}`, {
            role: targetRole,
            nombre: finalNombre,
            apellidos: finalApellidos,
            telefono: finalTelefono,
            nombre_marca: useNewData ? conflictUser.typedData.nombre_marca : p.nombre_marca,
            logo_url: useNewData ? conflictUser.typedData.logo_url : p.logo_url,
            color_primario: useNewData ? conflictUser.typedData.color_primario : p.color_primario,
            cedula: finalCedula,
            creado_por_nombre: myName,
            activo: true
          });
        } else if (targetId) {
          await dbPost("profiles", {
            id: targetId,
            email: conflictUser.email,
            role: targetRole,
            nombre: finalNombre,
            apellidos: finalApellidos,
            telefono: finalTelefono,
            nombre_marca: conflictUser.typedData.nombre_marca || finalNombre,
            logo_url: conflictUser.typedData.logo_url || "",
            color_primario: conflictUser.typedData.color_primario || "#1A6FD4",
            cedula: finalCedula,
            creado_por_nombre: myName,
            activo: true
          });
        } else {
          const authUser = await authInvite(conflictUser.email, {
            role: targetRole,
            nombre: finalNombre,
            apellidos: finalApellidos,
            telefono: finalTelefono || null,
            nombre_marca: conflictUser.typedData.nombre_marca || finalNombre,
            logo_url: conflictUser.typedData.logo_url || null,
            color_primario: conflictUser.typedData.color_primario || "#1A6FD4",
            cedula: finalCedula,
            creado_por_nombre: myName || null,
          });
          if (c && authUser?.id) {
            await dbPatch(`clientes?id=eq.${c.id}`, {
              auth_id: authUser.id,
              ...(useNewData ? { nombre: finalNombre, apellidos: finalApellidos, telefono: finalTelefono } : {}),
            }).catch(() => {});
          }
        }
        if (useNewData && c && (p || targetId)) {
          await dbPatch(`clientes?id=eq.${c.id}`, { nombre: finalNombre, apellidos: finalApellidos, telefono: finalTelefono });
        }
        loadNutriologos();
      } else {
        const existingCheck = await dbGet(`clientes?email=ilike.${encodeURIComponent(conflictUser.email)}&nutriologo_id=eq.${resolvedOwnerId}`);
        if (existingCheck.length === 0) {
          await dbPost("clientes", {
            nombre: finalNombre,
            apellidos: finalApellidos,
            objetivo: conflictUser.typedData.objetivo || "Mejorar salud",
            email: conflictUser.email,
            telefono: finalTelefono,
            nutriologo_id: resolvedOwnerId,
            auth_id: targetId,
            activo: true
          });
        }
        if (useNewData && p) await dbPatch(`profiles?id=eq.${p.id}`, { nombre: finalNombre, apellidos: finalApellidos, telefono: finalTelefono });
        loadClientes();
      }

      setMsg(`✅ Permisos otorgados exitosamente.`);
      setConflictUser(null);
      setConflictType(null);
      setFormNutri({ nombres: "", apellidos: "", email: "", telefono: "", nombre_marca: "", logo_url: "", color_primario: "#1A6FD4", role: "nutriologo", cedula: "" });
      setFormClient({ nombres: "", apellidos: "", email: "", objetivo: "", telefono: "" });
    } catch (e) {
      setMsg("❌ Error al resolver: " + e.message);
    }
    setSaving(false);
  };

  const nutriStats = useMemo(() => {
    let titulares = 0;
    let estudiantes = 0;
    let alerta = 0;
    for (const n of nutriologos) {
      if (n.role === "nutriologo_estudiante") estudiantes += 1;
      else titulares += 1;
      const st = getNutriAccountStatus(n);
      if (!st.isActive || st.inGrace) alerta += 1;
    }
    return { titulares, estudiantes, alerta };
  }, [nutriologos]);

  const filteredNutris = nutriologos.filter(n => {
    const term = search.toLowerCase().trim();
    const matchesSearch = !term ||
      (n.nombre || "").toLowerCase().includes(term) ||
      (n.apellidos || "").toLowerCase().includes(term) ||
      (n.nombre_marca || "").toLowerCase().includes(term) ||
      (n.cedula || "").toLowerCase().includes(term);
    if (!matchesSearch) return false;

    if (nutriFilter === "titulares") return n.role !== "nutriologo_estudiante";
    if (nutriFilter === "estudiantes") return n.role === "nutriologo_estudiante";
    if (nutriFilter === "alerta") {
      const st = getNutriAccountStatus(n);
      return !st.isActive || st.inGrace;
    }
    return true;
  });

  // Cargar métricas de retención para el nutriólogo seleccionado
  useEffect(() => {
    if (!selectedNutri) return;
    const targetClients = selectedNutri.id === "__atletas__" 
      ? clientes.filter(c => !c.nutriologo_id)
      : clientes.filter(c => c.nutriologo_id === selectedNutri.id);
    const ids = targetClients.map(c => c.id).filter(Boolean);
    if (ids.length === 0) {
      setRetentionData({ activeCiclos: [], lastActivityMap: {} });
      return;
    }
    const cIdsParam = ids.slice(0, 100).join(",");
    Promise.all([
      dbGet(`ciclos?activo=eq.true&cliente_id=in.(${cIdsParam})&select=id,cliente_id,nombre,fecha_inicio,activo`).catch(() => []),
      dbGet(`progreso?cliente_id=in.(${cIdsParam})&select=cliente_id,updated_at&order=updated_at.desc&limit=500`).catch(() => []),
      dbGet(`metricas_progreso?cliente_id=in.(${cIdsParam})&select=cliente_id,fecha,created_at&order=created_at.desc&limit=500`).catch(() => [])
    ]).then(([activeCiclosRes, recentProgRes, recentMetricasRes]) => {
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
    }).catch(() => {});
  }, [selectedNutri, clientes]);

  const getPatientRetention = (c) => {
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
  };

  const currentNutriClients = useMemo(() => {
    if (!selectedNutri) return [];
    if (selectedNutri.id === "__atletas__") {
      return clientes.filter(c => !c.nutriologo_id);
    }
    return clientes.filter(c => c.nutriologo_id === selectedNutri.id);
  }, [clientes, selectedNutri]);

  const activeClientsCount = currentNutriClients.filter(c => c.activo).length;
  const inactivosCount = currentNutriClients.filter(c => c.activo && getPatientRetention(c).isInactivo).length;
  const venciendoCount = currentNutriClients.filter(c => c.activo && getPatientRetention(c).isVenciendo).length;
  const alDiaCount = currentNutriClients.filter(c => c.activo && getPatientRetention(c).isAlDia).length;

  const filteredPatients = useMemo(() => {
    return currentNutriClients.filter(c => {
      const term = patientSearch.toLowerCase().trim();
      const matchesSearch = !term || 
        (c.nombre || "").toLowerCase().includes(term) ||
        (c.email || "").toLowerCase().includes(term);
      if (!matchesSearch) return false;

      if (patientFilter === "inactivos") return c.activo && getPatientRetention(c).isInactivo;
      if (patientFilter === "venciendo") return c.activo && getPatientRetention(c).isVenciendo;
      if (patientFilter === "al_dia") return c.activo && getPatientRetention(c).isAlDia;
      return true;
    });
  }, [currentNutriClients, patientSearch, patientFilter, retentionData]);

  const openEditNutriModal = (n, e) => {
    if (e) e.stopPropagation();
    if (!n || n.isAtletas) return;
    const { nombres, apellidos } = splitFullName(n.nombre || "", n.apellidos || "");
    setShowEditNutri(n);
    setEditFormNutri({ 
      nombres,
      apellidos,
      nombre_marca: n.nombre_marca || "", 
      color_primario: n.color_primario || "#1A6FD4", 
      email: n.email || "", 
      telefono: n.telefono || "", 
      logo_url: n.logo_url || "", 
      role: n.role || "nutriologo", 
      cedula: n.cedula || "",
      creado_por_nombre: n.creado_por_nombre || ""
    });
  };

  const renderNutri = (n) => {
    const nClients = clientes.filter(c => c.nutriologo_id === n.id);
    const accStatus = getNutriAccountStatus(n);

    const whatsAppUrl = n.telefono
      ? `https://wa.me/${n.telefono.replace(/\D/g, '').length === 10 ? '52' + n.telefono.replace(/\D/g, '') : n.telefono.replace(/\D/g, '')}`
      : "";

    const displayName = n.nombre_marca || formatShortName(n.nombre, n.apellidos) || n.nombre || "Sin nombre";
    const fullSpecialist = formatShortName(n.nombre, n.apellidos) || n.nombre || "";
    const isDuplicateSpecialist = fullSpecialist.trim().toLowerCase() === displayName.trim().toLowerCase();
    const roleLabel = n.role === "nutriologo_estudiante" ? "Estudiante" : "Titular";
    const statusDotClass = !accStatus.isActive ? "bg-rose-500" : accStatus.inGrace ? "bg-amber-400" : "bg-emerald-500";
    const statusTitle = !accStatus.isActive
      ? "Cuenta inactiva"
      : accStatus.inGrace
        ? "En periodo de gracia (pago pendiente)"
        : "Cuenta activa y al corriente";

    const desktopMetaParts = [
      roleLabel,
      !isDuplicateSpecialist && fullSpecialist ? fullSpecialist : null,
      n.cedula ? `Céd. ${n.cedula}` : null,
      n.creado_por_nombre && !n.isSuperadmin ? `Invitado por ${n.creado_por_nombre}` : null,
    ].filter(Boolean);

    const menuItems = [
      {
        id: "open",
        label: "Ver pacientes",
        icon: <Users size={15} />,
        onClick: () => setSelectedNutri(n),
      },
      {
        id: "edit",
        label: "Editar perfil y estado",
        icon: <Edit2 size={15} />,
        onClick: () => openEditNutriModal(n),
      },
      ...(whatsAppUrl
        ? [
            {
              id: "whatsapp",
              label: "Contactar por WhatsApp",
              icon: <MessageCircle size={15} />,
              onClick: () => window.open(whatsAppUrl, "_blank", "noopener,noreferrer"),
            },
          ]
        : []),
    ];

    return (
      <div
        key={n.id}
        onClick={() => setSelectedNutri(n)}
        className="bg-white rounded-none md:rounded-2xl border-0 border-b border-[#F0F4FA] md:border md:border-[#E2E8F0] overflow-hidden shadow-none md:shadow-xs hover:border-[var(--brand-primary)]/40 hover:shadow-sm transition-all cursor-pointer group"
      >
        {/* ── VISTA MÓVIL (Compacta 2 filas + acceso rápido + ⋮) ── */}
        <div className="px-4 py-3 md:hidden flex items-center gap-3">
          <div className="relative shrink-0">
            <div className="w-12 h-12 rounded-xl border border-slate-100 overflow-hidden flex items-center justify-center bg-slate-50">
              {n.logo_url ? (
                <CachedImage
                  src={n.logo_url}
                  alt={n.nombre || "Logo"}
                  className="w-full h-full object-cover"
                  fallback={<User className="text-slate-300" size={22} />}
                />
              ) : (
                <User className="text-slate-300" size={22} />
              )}
            </div>
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${statusDotClass}`}
              title={statusTitle}
            />
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-1.5">
              <h3 className="font-semibold text-[#0B1929] text-[15px] leading-tight truncate group-hover:text-[var(--brand-primary)] transition-colors">
                {displayName}
              </h3>
              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                {whatsAppUrl && (
                  <a
                    href={whatsAppUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-8 h-8 rounded-xl bg-emerald-50 hover:bg-[#25D366] text-[#16A34A] hover:text-white flex items-center justify-center transition-colors shrink-0"
                    title={`Contactar por WhatsApp a ${n.nombre}`}
                    aria-label={`Contactar por WhatsApp a ${n.nombre}`}
                  >
                    <MessageCircle size={15} />
                  </a>
                )}
                <ActionMenu
                  title={displayName}
                  size="sm"
                  variant="subtle"
                  buttonLabel={`Más opciones para ${displayName}`}
                  items={menuItems}
                />
              </div>
            </div>

            <p className="text-xs text-[#6B7A8D] truncate flux-num">
              {[
                roleLabel,
                `${nClients.length} ${nClients.length === 1 ? "pac." : "pacs."}`,
                !isDuplicateSpecialist && fullSpecialist ? fullSpecialist : null,
              ].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>

        {/* ── VISTA ESCRITORIO (Minimal-Editorial 2 cols + ActionMenu ⋮) ── */}
        <div className="hidden md:flex p-4.5 items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div className="relative shrink-0">
              <div className="w-12 h-12 rounded-xl border border-slate-100 overflow-hidden flex items-center justify-center bg-[#F8FAFC] relative">
                {n.logo_url ? (
                  <CachedImage
                    src={n.logo_url}
                    alt={n.nombre || "Logo"}
                    className="w-full h-full object-cover"
                    fallback={<User className="text-slate-300" size={22} />}
                  />
                ) : (
                  <User className="text-slate-300" size={22} />
                )}
                {n.isSuperadmin && <div className="absolute top-0 right-0 w-2.5 h-2.5 bg-amber-400 rounded-full border-2 border-white" />}
              </div>
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${statusDotClass}`}
                title={statusTitle}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-0.5 min-w-0">
                <h3 className="font-bold text-[#0B1929] text-[15px] leading-snug truncate group-hover:text-[var(--brand-primary)] transition-colors" style={{ fontFamily: "DM Sans" }}>
                  {displayName}
                </h3>
                {!accStatus.isActive && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                    Inactiva
                  </span>
                )}
                {accStatus.isActive && accStatus.inGrace && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                    Gracia
                  </span>
                )}
              </div>

              <p className="text-xs text-[#6B7A8D] truncate flux-num">
                {desktopMetaParts.join(" · ")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] text-[#0B1929] text-xs font-bold border border-[#E2E8F0] flux-num">
              <Users size={13} className="text-[#6B7A8D]" />
              <span>{nClients.length} {nClients.length === 1 ? "Paciente" : "Pacientes"}</span>
            </div>
            <ActionMenu
              title={displayName}
              size="sm"
              variant="subtle"
              buttonLabel={`Más opciones para ${displayName}`}
              items={menuItems}
            />
          </div>
        </div>
      </div>
    );
  };

  const InputClass = "w-full bg-[#F0F4FA] border border-transparent rounded-xl px-3.5 py-2.5 text-sm text-[#0B1929] outline-none focus:bg-white focus:border-[var(--brand-primary)] transition-all";

  const isSuperadminProfile = !!selectedNutri && (
    selectedNutri.isSuperadmin || 
    selectedNutri.id === myId || 
    selectedNutri.id === resolvedOwnerId
  );

  return (
    <div className="flex-1 flex flex-col bg-white md:bg-[#F7F9FC]">
      {selectedNutri ? (
        <div className="flex-1 flex flex-col bg-white md:bg-[#F7F9FC]">
          {/* Header Vista Nutriólogo */}
          <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-6 md:pb-5 bg-white border-0 md:border-b border-[#E2E8F0] flex flex-col gap-2.5 md:gap-3">
            <div className="flex items-center justify-between">
              <button 
                type="button"
                onClick={() => setSelectedNutri(null)}
                className="inline-flex items-center gap-2 text-xs md:text-sm font-bold text-[#6B7A8D] hover:text-[#0B1929] transition-colors cursor-pointer group"
              >
                <ArrowLeft size={16} className="group-hover:-translate-x-0.5 transition-transform" />
                <span>Volver al Directorio</span>
              </button>
            </div>

            <div className="flex items-start md:items-center justify-between gap-3">
              {(() => {
                const selStatus = !selectedNutri.isAtletas ? getNutriAccountStatus(selectedNutri) : null;
                return (
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div className="relative shrink-0">
                      <div className="w-11 h-11 md:w-12 md:h-12 rounded-2xl border border-slate-200 overflow-hidden flex items-center justify-center bg-[#F8FAFC]">
                        {selectedNutri.isAtletas ? (
                          <Dumbbell className="text-[var(--brand-primary)]" size={22} />
                        ) : selectedNutri.logo_url ? (
                          <CachedImage 
                            src={selectedNutri.logo_url} 
                            alt={selectedNutri.nombre || "Logo"} 
                            className="w-full h-full object-cover" 
                            fallback={<User className="text-slate-300" size={24}/>} 
                          />
                        ) : (
                          <User className="text-slate-300" size={24}/>
                        )}
                      </div>
                      {selStatus && (
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${
                            !selStatus.isActive
                              ? "bg-rose-500"
                              : selStatus.inGrace
                              ? "bg-amber-400"
                              : "bg-emerald-500"
                          }`}
                          title={
                            !selStatus.isActive
                              ? "Cuenta inactiva"
                              : selStatus.inGrace
                              ? "En periodo de gracia (pago pendiente)"
                              : "Cuenta activa y al corriente"
                          }
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] leading-tight truncate" style={{ fontFamily: "DM Sans" }} title={selectedNutri.nombre_marca || selectedNutri.nombre || "Sin nombre"}>
                          {selectedNutri.nombre_marca || (selectedNutri.isAtletas ? selectedNutri.nombre : formatShortName(selectedNutri.nombre, selectedNutri.apellidos)) || "Sin nombre"}
                        </h1>
                        {!selectedNutri.isAtletas && !selectedNutri.isSuperadmin && (
                          selectedNutri.role === "nutriologo_estudiante" ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700">ESTUDIANTE</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-700">TITULAR</span>
                          )
                        )}
                      </div>
                      <p className="text-xs md:text-sm text-[#6B7A8D] mt-0.5 truncate">
                        <span className="hidden md:inline">
                          {activeClientsCount} pacientes activos de {currentNutriClients.length} totales
                        </span>
                        {!selectedNutri.isAtletas && selectedNutri.nombre && selectedNutri.nombre !== selectedNutri.nombre_marca && (
                          <span className="text-slate-400">
                            <span className="hidden md:inline"> · </span>
                            Especialista: <strong className="text-slate-600 font-semibold">{formatShortName(selectedNutri.nombre, selectedNutri.apellidos)}</strong>
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })()}
              {!selectedNutri.isAtletas && (
                <button
                  type="button"
                  onClick={(e) => openEditNutriModal(selectedNutri, e)}
                  className="w-9 h-9 md:w-10 md:h-10 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F0F4FA] text-[#6B7A8D] hover:text-[var(--brand-primary)] flex items-center justify-center transition-colors shadow-2xs shrink-0 cursor-pointer"
                  title="Editar nutriólogo"
                  aria-label="Editar nutriólogo"
                >
                  <Pencil size={15} />
                </button>
              )}
            </div>

            {/* Controles de búsqueda y acción */}
            <div className="flex items-center gap-2 sm:gap-3 w-full mt-1">
              <div className="relative flex-1 min-w-0">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
                <input
                  type="text"
                  placeholder="Buscar por nombre o email..."
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  className="w-full h-[42px] pl-10 pr-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm text-[#0B1929] focus:outline-none focus:bg-white focus:border-[var(--brand-primary)] placeholder:text-[#9BA5B0] transition-colors"
                />
                {patientSearch && (
                  <button
                    type="button"
                    onClick={() => setPatientSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BA5B0] hover:text-[#0B1929] p-0.5 rounded transition-colors cursor-pointer"
                    title="Limpiar búsqueda"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              {isSuperadminProfile && (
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
              )}
            </div>

            {/* Píldoras de retención */}
            <div className="flex items-center gap-2 pt-0.5 overflow-x-auto scroll-hide pb-0.5 -mx-4 px-4 md:mx-0 md:px-0">
              {[
                { key: "todos", label: `Todos (${currentNutriClients.length})`, Icon: null },
                { key: "inactivos", label: `Inactivos >5d (${inactivosCount})`, Icon: AlertCircle },
                { key: "venciendo", label: `Por Vencer (${venciendoCount})`, Icon: Clock },
                { key: "al_dia", label: `Al Día (${alDiaCount})`, Icon: CheckCircle2 },
              ].map(({ key, label, Icon }) => {
                const isSelected = patientFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPatientFilter(key)}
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

          {/* Grilla de Pacientes */}
          <div className="flex-1 px-0 py-0 pb-28 md:p-8">
            {filteredPatients.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center opacity-60">
                <div className="w-16 h-16 bg-[#E2E8F0] rounded-full flex items-center justify-center mb-4">
                  <Users size={30} className="text-[#6B7A8D]" />
                </div>
                <h2 className="text-lg font-bold text-[#0B1929] mb-1" style={{ fontFamily: "DM Sans" }}>
                  No se encontraron pacientes
                </h2>
                <p className="text-xs text-[#6B7A8D]">
                  {currentNutriClients.length === 0 ? "Este nutriólogo aún no tiene pacientes asignados." : "Ningún paciente coincide con los filtros aplicados."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-0 md:gap-4 max-w-6xl mx-auto">
                {filteredPatients.map(c => {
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
                    <a 
                      href={getWhatsAppUrl(
                        c.telefono,
                        buildWhatsAppMessage(
                          c, 
                          isIntakePending ? "cuestionario" : (ret.isVenciendo ? "renovacion" : (ret.isInactivo ? "inactividad" : (ret.isNuevo ? "bienvenida" : "seguimiento"))),
                          selectedNutri.nombre_marca || selectedNutri.nombre
                        )
                      )} 
                      target="_blank" 
                      rel="noreferrer" 
                      onClick={(e) => e.stopPropagation()}
                      className={`inline-flex items-center gap-1 text-[11px] font-bold text-white px-2 md:px-2.5 py-0.5 md:py-1 rounded-lg transition-colors shrink-0 ml-auto ${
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
                  ) : (
                    <span className="text-[11px] text-[#9BA5B0] italic flex items-center gap-1 shrink-0 ml-auto">
                      <Phone size={11} className="text-slate-300" /> Sin tel
                    </span>
                  );

                  const dirDotCls = !c.activo
                    ? "bg-slate-400"
                    : ret.isInactivo
                    ? "bg-rose-500"
                    : ret.isVenciendo
                    ? "bg-amber-400"
                    : "bg-emerald-500";
                  const dirStatusText = !c.activo
                    ? "Inactivo"
                    : isIntakePending
                    ? "Expediente solicitado"
                    : ret.isVenciendo
                    ? (ret.isVencido ? `Plan vencido (${Math.abs(ret.daysToExpire)}d)` : ret.daysToExpire === 0 ? "Plan vence hoy" : `Vence en ${ret.daysToExpire}d`)
                    : ret.isInactivo
                    ? (ret.daysInactive ? `Sin actividad · ${ret.daysInactive}d` : "Sin actividad reciente")
                    : cleanCycleName || "Al día";
                  const dirWaUrl = c.telefono
                    ? getWhatsAppUrl(
                        c.telefono,
                        buildWhatsAppMessage(
                          c,
                          isIntakePending ? "cuestionario" : (ret.isVenciendo ? "renovacion" : (ret.isInactivo ? "inactividad" : (ret.isNuevo ? "bienvenida" : "seguimiento"))),
                          selectedNutri.nombre_marca || selectedNutri.nombre
                        )
                      )
                    : null;
                  const dirMenuItems = [
                    {
                      id: "open",
                      label: "Abrir seguimiento",
                      icon: <UtensilsCrossed size={15} />,
                      onClick: () => { setSelected(c); setTab("programar"); },
                    },
                    ...(typeof setEditClient === "function"
                      ? [
                          {
                            id: "edit",
                            label: "Editar datos del paciente",
                            icon: <Edit2 size={15} />,
                            onClick: () => setEditClient(c),
                          },
                        ]
                      : []),
                    ...(typeof toggleActivo === "function"
                      ? [
                          {
                            id: "toggle",
                            label: c.activo ? "Desactivar acceso" : "Reactivar acceso",
                            icon: <Lock size={15} />,
                            danger: Boolean(c.activo),
                            onClick: () => toggleActivo(c),
                          },
                        ]
                      : []),
                  ];

                  return (
                    <div 
                      key={c.id} 
                      onClick={() => {
                        setSelected(c);
                        setTab("programar");
                      }}
                      className="bg-white rounded-none md:rounded-2xl border-b border-[rgba(15,23,42,0.06)] last:border-b-0 md:border md:border-[rgba(15,23,42,0.08)] hover:border-[var(--brand-primary)]/40 hover:shadow-sm transition-all flex flex-col shadow-none md:shadow-xs overflow-hidden cursor-pointer group"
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
                            className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${dirDotCls}`} 
                            title={dirStatusText}
                          />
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
                            !c.activo ? "text-[#6B7A8D]" : ret.isInactivo ? "text-rose-600 font-medium" : ret.isVenciendo || isIntakePending ? "text-amber-700 font-medium" : "text-[#6B7A8D]"
                          }`}>
                            {dirStatusText}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {dirWaUrl && (
                            <a
                              href={dirWaUrl}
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
                            buttonLabel={`Acciones para ${c.nombre}`}
                            items={dirMenuItems}
                          />
                        </div>
                      </div>

                      {/* ── VISTA ESCRITORIO (md:flex) ── */}
                      <div className="hidden md:flex p-4 flex-1 flex-col justify-between">
                        <div>
                          {/* Cabecera paciente */}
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

                            {/* Badge Nuevo */}
                            {c.activo && ret.isNuevo && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
                                  <Sparkles size={10} />
                                  Nuevo
                                </span>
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

                          {/* Recuadro de Objetivo y Plan Actual */}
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
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col bg-white md:bg-[#F7F9FC]">
          {/* Header */}
          <div className="px-4 md:px-8 pt-3 pb-2.5 md:pt-8 md:pb-6 bg-white border-b-0 md:border-b border-[#E2E8F0] flex flex-col gap-2.5 md:gap-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
                  {myRole === "staff" ? "Panel de Staff FLUX" : "Panel de Super Administrador"}
                </p>
                <h1 className="text-lg md:text-2xl font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>Directorio</h1>
                <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">{clientes.length} pacientes y {nutriologos.length} nutriólogos en la plataforma</p>
              </div>
            </div>

            {/* Controles de búsqueda y acción */}
            <div className="flex items-center gap-2 sm:gap-3 w-full">
              <div className="relative flex-1 min-w-0">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9BA5B0]" />
                <input
                  type="text"
                  placeholder="Buscar por nutriólogo, marca o cédula..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full h-[42px] pl-10 pr-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl text-sm text-[#0B1929] focus:outline-none focus:bg-white focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15 placeholder:text-[#9BA5B0] transition-all"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9BA5B0] hover:text-[#0B1929] p-0.5 rounded transition-colors cursor-pointer"
                    title="Limpiar búsqueda"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button 
                type="button"
                onClick={() => setShowInviteNutri(true)} 
                className="flex items-center justify-center gap-1.5 bg-[var(--brand-primary)] text-white w-[42px] sm:w-auto h-[42px] sm:px-4 rounded-xl text-sm font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0 cursor-pointer"
                title="Nuevo Nutriólogo"
                aria-label="Nuevo Nutriólogo"
              >
                <Plus size={18} strokeWidth={2.5} className="shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">Nutriólogo</span>
              </button>
            </div>

            {/* Píldoras de filtro de directorio */}
            <div className="-mx-4 md:mx-0">
              <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scroll-hide px-4 md:px-0 pb-0.5">
                {[
                  { key: "todos", label: `Todos (${nutriologos.length})` },
                  ...(nutriStats.titulares > 0 ? [{ key: "titulares", label: `Titulares (${nutriStats.titulares})` }] : []),
                  ...(nutriStats.estudiantes > 0 ? [{ key: "estudiantes", label: `Estudiantes (${nutriStats.estudiantes})` }] : []),
                  ...(nutriStats.alerta > 0 ? [{ key: "alerta", label: `Con alerta (${nutriStats.alerta})` }] : []),
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setNutriFilter(f.key)}
                    className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-semibold border transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                      nutriFilter === f.key
                        ? "bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm"
                        : "bg-white text-[#6B7A8D] border-[#E2E8F0] hover:bg-[#F0F4FA] hover:text-[#0B1929]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Directorio List */}
          <div className="flex-1 px-0 py-0 pb-28 md:px-8 md:py-6">
            {loading ? (
              <ListSkeleton rows={5} />
            ) : (() => {
              const term = search.toLowerCase().trim();
              const showAtletas =
                nutriFilter === "todos" &&
                (!term || "atletas independientes autodirigidos sin nutriologo".includes(term));
              const atletasIndependientes = clientes.filter(c => !c.nutriologo_id);
              const superadminNutris = filteredNutris.filter(n => n.isSuperadmin);
              const regularNutris = filteredNutris.filter(n => !n.isSuperadmin);
              const isEmpty = !showAtletas && superadminNutris.length === 0 && regularNutris.length === 0;

              if (isEmpty) {
                return (
                  <div className="text-center py-12 md:py-16 text-[#6B7A8D] md:bg-white md:rounded-2xl md:border md:border-[#E2E8F0] md:shadow-xs px-6">
                    <Users size={42} className="mx-auto mb-3 text-[#CBD5E1]" />
                    <div className="text-base font-bold text-[#0B1929] mb-1">Sin coincidencias en el directorio</div>
                    <p className="text-xs sm:text-sm text-[#6B7A8D]">
                      Intenta con otro nombre, marca, cédula o filtro.
                    </p>
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-0 md:gap-4 items-stretch">
                  {superadminNutris.map(n => renderNutri(n))}

                  {showAtletas && (
                    <div
                      key="__atletas__"
                      onClick={() => setSelectedNutri({ id: "__atletas__", nombre: "Atletas Independientes", nombre_marca: "Atletas Independientes", isAtletas: true })}
                      className="bg-white rounded-none md:rounded-2xl border-0 border-b border-[#F0F4FA] md:border md:border-[#E2E8F0] overflow-hidden shadow-none md:shadow-xs hover:border-[var(--brand-primary)]/40 hover:shadow-sm transition-all cursor-pointer group"
                    >
                      {/* Vista Móvil */}
                      <div className="px-4 py-3 md:hidden flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl border border-slate-100 shrink-0 flex items-center justify-center bg-[var(--brand-primary)]/10">
                          <Dumbbell className="text-[var(--brand-primary)]" size={20} />
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-semibold text-[#0B1929] text-[15px] leading-tight truncate group-hover:text-[var(--brand-primary)] transition-colors">
                              Atletas Independientes
                            </h3>
                            <div
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#F0F4FA] text-[#0B1929] text-[11px] font-bold font-mono flux-num border border-[#E2E8F0]/80 shrink-0"
                              title={`${atletasIndependientes.length} ${atletasIndependientes.length !== 1 ? 'atletas' : 'atleta'}`}
                            >
                              <Users size={11} className="text-[#6B7A8D]" />
                              <span>{atletasIndependientes.length}</span>
                            </div>
                          </div>

                          <p className="text-xs text-[#6B7A8D] truncate">
                            Autodirigidos · Sin nutriólogo asignado
                          </p>
                        </div>
                      </div>

                      {/* Vista Escritorio */}
                      <div className="hidden md:flex p-4.5 items-center justify-between gap-3.5 h-full">
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <div className="w-12 h-12 rounded-xl border border-slate-100 shrink-0 flex items-center justify-center bg-[var(--brand-primary)]/10">
                            <Dumbbell className="text-[var(--brand-primary)]" size={20} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="font-bold text-[#0B1929] text-[15px] leading-snug mb-0.5 truncate group-hover:text-[var(--brand-primary)] transition-colors" style={{ fontFamily: "DM Sans" }}>
                              Atletas Independientes
                            </h3>
                            <p className="text-xs text-[#6B7A8D] truncate">
                              Autodirigidos · Usuarios que gestionan su propio plan
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] text-[#0B1929] text-xs font-bold border border-[#E2E8F0] flux-num">
                            <Users size={13} className="text-[#6B7A8D]" />
                            <span>{atletasIndependientes.length} {atletasIndependientes.length !== 1 ? 'Atletas' : 'Atleta'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {regularNutris.map(n => renderNutri(n))}
                </div>
              );
            })()}
          </div>
        </div>
      )}


      {/* Modals */}
      {conflictUser && (
        <div className="fixed inset-0 bg-[#0B1929]/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 animate-in zoom-in-95">
            <h3 className="text-xl font-bold text-[#0B1929] flex items-center gap-2 mb-5">
              <AlertCircle className="w-5 h-5 text-yellow-500" /> Usuario Existente
            </h3>
            
            <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 p-4 rounded-xl text-sm mb-5">
              El correo <strong>{conflictUser.email}</strong> ya pertenece a otro usuario de la plataforma.
              <br/><br/>
              <strong>Datos Actuales:</strong><br/>
              Nombre: {conflictUser.cliente?.nombre || conflictUser.profile?.nombre || "Sin nombre"}<br/>
              Teléfono: {conflictUser.cliente?.telefono || conflictUser.profile?.telefono || "Sin teléfono"}
            </div>

            <p className="text-[#6B7A8D] text-sm mb-5">
              ¿Qué datos deseas usar para su expediente en este nuevo rol?
            </p>

            <div className="flex flex-col gap-3">
              <button 
                onClick={() => resolveConflict(false)}
                disabled={saving}
                className="w-full text-left p-4 rounded-xl border border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:bg-blue-50 transition-colors flex items-start gap-3"
              >
                <div className="w-5 h-5 mt-0.5 rounded-full border-2 border-[var(--brand-primary)] flex items-center justify-center"><div className="w-2.5 h-2.5 bg-[var(--brand-primary)] rounded-full"></div></div>
                <div>
                  <div className="font-bold text-[#0B1929] text-sm">Usar sus datos actuales</div>
                  <div className="text-xs text-[#6B7A8D] mt-1">Ignora lo que escribiste y vincúlalo usando el nombre y teléfono que ya tenía registrado.</div>
                </div>
              </button>

              <button 
                onClick={() => resolveConflict(true)}
                disabled={saving}
                className="w-full text-left p-4 rounded-xl border border-[#E2E8F0] hover:border-[var(--brand-primary)] hover:bg-blue-50 transition-colors flex items-start gap-3"
              >
                <div className="w-5 h-5 mt-0.5 rounded-full border-2 border-[#E2E8F0] flex items-center justify-center"></div>
                <div>
                  <div className="font-bold text-[#0B1929] text-sm">Actualizar todo con los datos nuevos</div>
                  <div className="text-xs text-[#6B7A8D] mt-1">Sobrescribe su nombre y teléfono globalmente usando la información que acabas de escribir.</div>
                </div>
              </button>
            </div>

            <div className="flex justify-end mt-6 pt-4 border-t border-[#E2E8F0]">
              <button onClick={() => { setConflictUser(null); setConflictType(null); }} disabled={saving} className="px-5 py-2.5 text-sm font-bold border border-[#E2E8F0] text-[#6B7A8D] rounded-xl hover:bg-[#F8FAFC]">Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {showInviteNutri && (
        <Modal title={<><User size={20} className="text-[var(--brand-primary)]"/> Nuevo Nutriólogo</>} onClose={() => setShowInviteNutri(false)}>
          <Field label="Tipo de perfil">
            <CustomSelect
              title="Tipo de perfil"
              className={InputClass}
              value={formNutri.role || "nutriologo"}
              onChange={(v) => setFormNutri((p) => ({ ...p, role: v }))}
              options={[
                { value: "nutriologo", label: "Nutriólogo Titular" },
                { value: "nutriologo_estudiante", label: "Nutriólogo Estudiante" },
              ]}
            />
          </Field>
          <div className="space-y-3">
            <Field label="Nombre(s)">
              <input className={InputClass} value={formNutri.nombres} onChange={e => setFormNutri(p=>({...p,nombres:e.target.value}))} placeholder="Ej. Ana María"/>
            </Field>
            <Field label="Apellido(s)">
              <input className={InputClass} value={formNutri.apellidos} onChange={e => setFormNutri(p=>({...p,apellidos:e.target.value}))} placeholder="Ej. García López"/>
            </Field>
          </div>
          {formNutri.role !== "nutriologo_estudiante" && (
            <Field label="Cédula profesional">
              <input 
                className={InputClass} 
                placeholder="Ej. 12345678" 
                value={formNutri.cedula || ""} 
                onChange={e => setFormNutri(p=>({...p, cedula: e.target.value}))}
              />
            </Field>
          )}
          <Field label="Email">
            <input className={InputClass} type="email" value={formNutri.email} onChange={e => setFormNutri(p=>({...p,email:e.target.value}))}/>
          </Field>
          <Field label="Teléfono">
            <input className={InputClass} type="tel" value={formNutri.telefono} onChange={e => setFormNutri(p=>({...p,telefono:e.target.value}))}/>
          </Field>
          <Field label="Nombre de marca">
            <input className={InputClass} value={formNutri.nombre_marca} onChange={e => setFormNutri(p=>({...p,nombre_marca:e.target.value}))}/>
          </Field>
          <div className="grid grid-cols-2 gap-4 items-start">
            <Field label="Logo de marca">
              <LogoPicker value={formNutri.logo_url} onChange={e => handleLogoChange(e, setFormNutri)} onRemove={() => setFormNutri(p => ({ ...p, logo_url: "" }))} uploading={uploadingLogo}/>
            </Field>
            <div className="flex flex-col items-end">
              <label className="block text-sm font-semibold text-slate-700 mb-1.5 text-right">Color de marca</label>
              <BrandColorPicker
                value={formNutri.color_primario || "#1A6FD4"}
                onChange={val => setFormNutri(p => ({ ...p, color_primario: val }))}
                logoSource={formNutri.logo_url}
              />
            </div>
          </div>
          <div className="flex gap-2.5 justify-end mt-4">
            <Btn outline onClick={() => setShowInviteNutri(false)}>Cancelar</Btn>
            <Btn grad onClick={inviteNutri} disabled={saving || uploadingLogo}>{saving ? "Enviando..." : "Invitar Nutriólogo"}</Btn>
          </div>
        </Modal>
      )}

      {showEditNutri && (
        <Modal title={<><Pencil size={20} className="text-[var(--brand-primary)]"/> Editar {showEditNutri.nombre}</>} onClose={() => { setShowEditNutri(null); setShowConfirmDeleteNutri(false); setConfirmDeleteNutriText(""); }}>
          {showEditNutri.email && (
            <Field label="Correo de acceso">
              <input className={InputClass} type="email" value={showEditNutri.email} readOnly />
              <button
                type="button"
                onClick={() => resendNutriAccess(showEditNutri.email)}
                disabled={saving}
                className="mt-2 w-full py-2 px-3 rounded-xl bg-[#F0F4FA] hover:bg-[#E2E8F0]/70 border border-[#E2E8F0] text-[var(--brand-primary)] text-xs font-bold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                📧 Reenviar correo de acceso
              </button>
            </Field>
          )}
          {!showEditNutri.isSuperadmin && (
            <Field label="Tipo de perfil">
              <CustomSelect
                title="Tipo de perfil"
                className={InputClass}
                value={editFormNutri.role || "nutriologo"}
                onChange={(v) => setEditFormNutri((p) => ({ ...p, role: v }))}
                options={[
                  { value: "nutriologo", label: "Nutriólogo Titular" },
                  { value: "nutriologo_estudiante", label: "Nutriólogo Estudiante" },
                ]}
              />
            </Field>
          )}
          <div className="space-y-3">
            <Field label="Nombre(s)">
              <input className={InputClass} value={editFormNutri.nombres} onChange={e => setEditFormNutri(p=>({...p,nombres:e.target.value}))}/>
            </Field>
            <Field label="Apellido(s)">
              <input className={InputClass} value={editFormNutri.apellidos} onChange={e => setEditFormNutri(p=>({...p,apellidos:e.target.value}))}/>
            </Field>
          </div>
          {!showEditNutri.isSuperadmin && editFormNutri.role !== "nutriologo_estudiante" && (
            <Field label="Cédula profesional">
              <input 
                className={InputClass} 
                placeholder="Ej. 12345678" 
                value={editFormNutri.cedula || ""} 
                onChange={e => setEditFormNutri(p=>({...p, cedula: e.target.value}))}
              />
            </Field>
          )}
          <Field label="Teléfono">
            <input className={InputClass} type="tel" value={editFormNutri.telefono} onChange={e => setEditFormNutri(p=>({...p,telefono:e.target.value}))}/>
          </Field>
          <Field label="Nombre de marca">
            <input className={InputClass} value={editFormNutri.nombre_marca} onChange={e => setEditFormNutri(p=>({...p,nombre_marca:e.target.value}))}/>
          </Field>
          {!showEditNutri.isSuperadmin && (
            <Field label="Invitado por (Staff FLUX)">
              {myRole === "superadmin" ? (
                <CustomSelect
                  title="Invitado por (Staff FLUX)"
                  className={InputClass}
                  value={editFormNutri.creado_por_nombre || ""}
                  onChange={(v) => setEditFormNutri((p) => ({ ...p, creado_por_nombre: v }))}
                  options={(() => {
                    const namesSet = new Set();
                    const opts = [{ value: "", label: "Sin invitación (llegada directa)" }];
                    fluxStaffList.forEach((s) => {
                      const clean = (s.nombre || "").trim();
                      if (clean && !namesSet.has(clean)) {
                        namesSet.add(clean);
                        opts.push({ value: clean, label: clean });
                      }
                    });
                    const currentCreator = (editFormNutri.creado_por_nombre || "").trim();
                    if (currentCreator && !namesSet.has(currentCreator)) {
                      opts.push({ value: currentCreator, label: currentCreator });
                    }
                    return opts;
                  })()}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setMsg("🔒 Solo el Superadmin puede modificar qué staff invitó a este nutriólogo")}
                  className="w-full bg-[#F0F4FA] border border-transparent rounded-xl px-3.5 py-2.5 text-sm text-[#6B7A8D] flex items-center justify-between gap-2 cursor-not-allowed"
                  title="Campo exclusivo para Superadmin"
                >
                  <span className="truncate font-medium">
                    {(editFormNutri.creado_por_nombre || "").trim() || "Sin invitación (llegada directa)"}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-600 text-[11px] font-bold shrink-0">
                    <Lock size={12} />
                    <span>Bloqueado</span>
                  </span>
                </button>
              )}
            </Field>
          )}
          <div className="grid grid-cols-2 gap-4 items-start">
            <Field label="Logo de marca">
              <LogoPicker value={editFormNutri.logo_url} onChange={e => handleLogoChange(e, setEditFormNutri)} onRemove={() => setEditFormNutri(p => ({ ...p, logo_url: "" }))} uploading={uploadingLogo}/>
            </Field>
            <div className="flex flex-col items-end">
              <label className="block text-sm font-semibold text-slate-700 mb-1.5 text-right">Color de marca</label>
              <BrandColorPicker
                value={editFormNutri.color_primario || "#1A6FD4"}
                onChange={val => setEditFormNutri(p => ({ ...p, color_primario: val }))}
                logoSource={editFormNutri.logo_url}
              />
            </div>
          </div>

          {!showEditNutri.isSuperadmin && (() => {
            const editAccStatus = getNutriAccountStatus(showEditNutri);
            const statusOptions = [
              {
                value: "auto",
                label: `Automático (Según pagos · ${editAccStatus.autoActive ? "Activo" : "Inactivo"})`,
              },
              {
                value: "forzar_activo",
                label: "Manual: Forzar Activo (Días de gracia / Cortesía)",
              },
              {
                value: "forzar_inactivo",
                label: "Manual: Forzar Inactivo (Suspender acceso)",
              },
            ];
            const currentOptionLabel =
              statusOptions.find((o) => o.value === editAccStatus.mode)?.label ||
              "Automático (Según pagos)";

            return (
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 flex flex-col gap-2.5">
                {/* Línea 1: Estado de la cuenta + Badge real */}
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#0B1929] flex items-center gap-2">
                    <span>Estado de la cuenta:</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        editAccStatus.isActive
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-red-100 text-red-700"
                      }`}
                    >
                      {editAccStatus.badgeLabel}
                    </span>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200/70 text-[#475569]">
                    {editAccStatus.mode === "auto" ? "Automático" : "Manual"}
                  </span>
                </div>

                {/* Línea 2: Descripción */}
                <p className="text-[11px] text-[#6B7A8D] leading-relaxed">
                  {editAccStatus.description}
                </p>

                {/* Línea 3: Selector de modo (Superadmin) o Bloqueado (Staff) */}
                <div>
                  {myRole === "superadmin" ? (
                    <CustomSelect
                      title="Modo de estado de la cuenta"
                      className={InputClass}
                      value={editAccStatus.mode}
                      onChange={(nextMode) => changeNutriStatusMode(showEditNutri, nextMode)}
                      options={statusOptions}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setMsg("🔒 Solo el Superadmin puede modificar el estado de la cuenta")
                      }
                      className="w-full bg-[#F0F4FA] border border-transparent rounded-xl px-3.5 py-2.5 text-sm text-[#6B7A8D] flex items-center justify-between gap-2 cursor-not-allowed"
                      title="Campo exclusivo para Superadmin"
                    >
                      <span className="truncate font-medium">{currentOptionLabel}</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-600 text-[11px] font-bold shrink-0">
                        <Lock size={12} />
                        <span>Bloqueado</span>
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="pt-4 border-t border-slate-100 mt-4">
            {showConfirmDeleteNutri && isOwnerSuperadmin && !showEditNutri.isSuperadmin ? (
              <div className="bg-red-50 border border-red-100 p-3 rounded-xl">
                <p className="text-red-700 text-xs font-bold mb-2">
                  Esta acción es irreversible. Se eliminará al nutriólogo y todos los expedientes clínicos de sus pacientes (si algún paciente tiene cuenta independiente, su cuenta independiente se conservará).
                  Escribe la palabra <strong>ELIMINAR</strong> para confirmar.
                </p>
                <input 
                  value={confirmDeleteNutriText}
                  onChange={e => setConfirmDeleteNutriText(e.target.value)}
                  placeholder="ELIMINAR"
                  className="w-full bg-white border border-red-200 text-red-900 rounded-lg px-3 py-1.5 text-sm outline-none focus:border-red-500 mb-2"
                />
                <div className="flex justify-end gap-2">
                  <button onClick={() => { setShowConfirmDeleteNutri(false); setConfirmDeleteNutriText(""); }} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:bg-white transition-colors">Cancelar</button>
                  <button onClick={deleteNutriologo} disabled={confirmDeleteNutriText !== "ELIMINAR" || saving} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                    {saving ? "Eliminando..." : "Eliminar Definitivamente"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between">
                {isOwnerSuperadmin && !showEditNutri.isSuperadmin ? (
                  <button onClick={() => setShowConfirmDeleteNutri(true)} className="text-xs font-bold text-red-500 hover:text-red-700 transition-colors flex items-center gap-1">
                    <Trash2 size={14} /> Borrar Nutriólogo
                  </button>
                ) : <div />}
                <div className="flex gap-2.5">
                  <Btn outline onClick={() => { setShowEditNutri(null); setShowConfirmDeleteNutri(false); setConfirmDeleteNutriText(""); }}>Cancelar</Btn>
                  <Btn grad onClick={saveEditNutri} disabled={saving || uploadingLogo}>{saving ? "Guardando..." : "Guardar cambios"}</Btn>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {showNewClient && (
        <Modal title={<><Users size={20} className="text-[var(--brand-primary)]"/> Nuevo Paciente</>} onClose={() => setShowNewClient(false)}>
          <div className="bg-blue-50 border border-blue-100 rounded-lg p-3 text-xs text-blue-800 mb-4 flex items-start gap-2">
            <CheckCircle2 size={16} className="text-[var(--brand-primary)] shrink-0 mt-0.5" />
            <span>Este paciente quedará asignado directamente a tu cuenta (Flux Sports).</span>
          </div>
          <div className="space-y-3">
            <Field label="Nombre(s)">
              <input className={InputClass} value={formClient.nombres} onChange={e => setFormClient(p=>({...p,nombres:e.target.value}))} placeholder="Ej. Ana María"/>
            </Field>
            <Field label="Apellido(s)">
              <input className={InputClass} value={formClient.apellidos} onChange={e => setFormClient(p=>({...p,apellidos:e.target.value}))} placeholder="Ej. García López"/>
            </Field>
          </div>
          <Field label="Email">
            <input className={InputClass} type="email" value={formClient.email} onChange={e => setFormClient(p=>({...p,email:e.target.value}))}/>
          </Field>
          <Field label="Teléfono (WhatsApp)">
            <input className={InputClass} type="tel" value={formClient.telefono} onChange={e => setFormClient(p=>({...p,telefono:e.target.value}))}/>
          </Field>
          <Field label="Objetivo principal">
            <textarea className={InputClass + " min-h-[80px] resize-none"} value={formClient.objetivo} onChange={e => setFormClient(p=>({...p,objetivo:e.target.value}))} placeholder="Ej. Pérdida de grasa, hipertrofia..."/>
          </Field>
          <div className="flex gap-2.5 justify-end mt-4">
            <Btn outline onClick={() => setShowNewClient(false)}>Cancelar</Btn>
            <Btn grad onClick={createClient} disabled={saving}>{saving ? "Creando..." : "Crear paciente"}</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}


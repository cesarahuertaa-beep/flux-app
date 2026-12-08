import { useState, useEffect, useMemo, Suspense } from "react";
import { dbPeek, dbPatch, dbGet, dbGetFresh } from "../lib/supabase";
import {
  LogOut,
  ShoppingBag,
  MapPin,
  User,
  Mail,
  Trash2,
  AlertTriangle,
  X,
  ArrowLeft,
  ChevronRight,
  Pencil,
  Target,
  Info,
  MessageCircle,
} from "lucide-react";
import DatosPersonalesCard from "./admin/DatosPersonalesCard";
import { syncPersonalData } from "../lib/supabase";
import RoleSwitcher from "./RoleSwitcher";
import { useBackButton } from "../lib/backButtonHandler";
import { CachedImage } from "../lib/mediaCache";
import { showFluxAlert } from "./ui/ConfirmModal";
import { refreshUserRoles, deletePatientAccount, deleteNutriologoAccount, deleteCollaboratorAccount } from "../lib/authRoles";
import { updateClinicalRecord } from "../lib/clinicalRecord";
import { lazyWithRetry as lazyRetry } from "../lib/chunkRecovery";
import { ListSkeleton } from "./ui/Skeleton";
import { calcEdadFromBirthdate } from "../lib/bodyComposition";
import { getInitials, splitFullName, joinFullName } from "../utils/helpers";
import { isNativePlayApp } from "../lib/playBilling";

const MiMembresiaCivil = lazyRetry(() => import("./admin/MiMembresiaCivil"));

export default function UserProfile({
  session,
  onLogout,
  onChangeRole,
  onRolesUpdated,
  multiRoles,
  activeSection,
  onSectionChange,
  setMsg,
  onBack = null,
}) {
  const isPlayApp = isNativePlayApp();
  const user = session?.data || session; // Cliente o Admin
  const isCliente = session?.role === "cliente" || session?.role === "civil";
  const isCivilAccount = session?.role === "civil";
  const isSuperadmin = session?.role === "superadmin" || user?.role === "superadmin";

  // Sub-vistas internas estilo ajustes nativos: null (hub) | "personal" | "membresia"
  const [subView, setSubView] = useState(() =>
    isCivilAccount && activeSection === "membresia" ? "membresia" : null
  );

  useEffect(() => {
    if (isCivilAccount && activeSection === "membresia") {
      setSubView("membresia");
    } else if (activeSection === "cuenta") {
      setSubView((prev) => (prev === "membresia" ? null : prev));
    }
  }, [activeSection, isCivilAccount]);

  const openSubView = (next) => {
    setSubView(next);
    if (typeof onSectionChange === "function") {
      onSectionChange(next === "membresia" ? "membresia" : "cuenta");
    }
  };

  const closeSubView = () => {
    setSubView(null);
    if (typeof onSectionChange === "function") onSectionChange("cuenta");
  };

  useBackButton(Boolean(subView), closeSubView, 15);

  const _peekCivilRecs = isCivilAccount && user?.id
    ? dbPeek(`recibos_pago_civil?cliente_id=eq.${user.id}&order=created_at.desc`)
    : null;
  const [civilRecibos, setCivilRecibos] = useState(() => (Array.isArray(_peekCivilRecs) ? _peekCivilRecs : []));

  useEffect(() => {
    if (!isCivilAccount || !user?.id) return;
    dbGet(`recibos_pago_civil?cliente_id=eq.${user.id}&order=created_at.desc`)
      .then((rows) => { if (Array.isArray(rows)) setCivilRecibos(rows); })
      .catch(() => {});
  }, [isCivilAccount, user?.id]);
  
  const [currentMultiRoles, setCurrentMultiRoles] = useState(multiRoles || []);
  const hasMultipleRoles = (currentMultiRoles || []).filter(
    (r) => (r.data?.objetivo || "").trim() !== "Mi entrenamiento personal"
  ).length > 1;

  const [form, setForm] = useState({
    nombre: user?.nombre || "",
    telefono: user?.telefono || "",
    email: user?.email || "",
    avatar_url: user?.avatar_url || "",
    fecha_nacimiento: user?.fecha_nacimiento || "",
    genero: user?.genero || "",
    pais: user?.pais || "México",
    estado_provincia: user?.estado_provincia || ""
  });
  
  const [objetivo, setObjetivo] = useState(user?.objetivo || "");
  const [isSaving, setIsSaving] = useState(false);
  const [miNutriologo, setMiNutriologo] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useBackButton(showDeleteModal && !isDeleting, () => setShowDeleteModal(false), 40);

  useEffect(() => {
    if (isCliente && user?.nutriologo_id) {
      dbGet(`profiles?id=eq.${user.nutriologo_id}`).then(rows => {
        if (rows.length > 0) setMiNutriologo(rows[0]);
      }).catch(()=>{});
    }
  }, [isCliente, user?.nutriologo_id]);

  useEffect(() => {
    if (multiRoles && multiRoles.length > 0) {
      setCurrentMultiRoles(multiRoles);
    }
  }, [multiRoles]);

  // Sincronizar roles disponibles desde Supabase para detectar invitaciones recientes sin requerir cerrar sesión
  useEffect(() => {
    const emailToLookup = form.email || user?.email;
    const authIdToLookup = session?.profileId || user?.auth_id;
    if (!emailToLookup && !authIdToLookup) return;

    refreshUserRoles(authIdToLookup, emailToLookup).then(roles => {
      if (roles && roles.length > 0) {
        setCurrentMultiRoles(roles);
        try { localStorage.setItem("flux_multi_roles", JSON.stringify(roles)); } catch {}
        if (typeof onRolesUpdated === "function") {
          onRolesUpdated(roles);
        }
      }
    }).catch(e => console.error("Error refreshing roles in UserProfile:", e));
  }, [user?.email, form.email, session?.profileId]);

  // Refrescar datos frescos desde la BD al montar y cuando ocurran cambios en tiempo real
  useEffect(() => {
    const email = (user?.email || "").trim();
    const recordId = user?.id;
    if (!email && !recordId) return;
    const table = isCliente ? "clientes" : "profiles";
    const query = recordId
      ? `${table}?id=eq.${encodeURIComponent(recordId)}`
      : `${table}?email=ilike.${encodeURIComponent(email)}`;
    const loadPersonal = () => {
      dbGetFresh(query).then(async rows => {
        if (rows && rows.length > 0) {
          const p = rows[0];
          let tel = p.telefono || "";
          let nom = p.nombre || "";
          let av = p.avatar_url || "";

          // Fallback cruzado: Si falta teléfono, nombre o foto y existe la otra tabla asociada
          if ((!tel || !nom || !av) && email) {
            const otherTable = isCliente ? "profiles" : "clientes";
            const otherRows = await dbGetFresh(`${otherTable}?email=ilike.${encodeURIComponent(email)}`).catch(() => []);
            if (otherRows && otherRows.length > 0) {
              const op = otherRows[0];
              if (!tel && op.telefono) tel = op.telefono;
              if (!nom && op.nombre) nom = op.nombre;
              if (!av && op.avatar_url) av = op.avatar_url;
            }
          }

          setForm(prev => ({
            ...prev,
            nombre: nom || prev.nombre,
            apellidos: p.apellidos || prev.apellidos || "",
            telefono: tel || prev.telefono,
            avatar_url: av || prev.avatar_url,
            fecha_nacimiento: p.fecha_nacimiento || prev.fecha_nacimiento || "",
            genero: p.genero || prev.genero || "",
            pais: p.pais || prev.pais || "México",
            estado_provincia: p.estado_provincia || prev.estado_provincia || "",
          }));
          if (isCliente && p.objetivo !== undefined) setObjetivo(p.objetivo || "");
        }
      }).catch(() => {});
    };
    loadPersonal();
    const onCacheUpdated = (ev) => {
      const tbl = ev?.detail?.table;
      if (!tbl || tbl === "*" || tbl === "profiles" || tbl === "clientes") {
        loadPersonal();
      }
    };
    window.addEventListener("flux:cache-updated", onCacheUpdated);
    window.addEventListener("flux:synced", onCacheUpdated);
    return () => {
      window.removeEventListener("flux:cache-updated", onCacheUpdated);
      window.removeEventListener("flux:synced", onCacheUpdated);
    };
  }, [user?.id, user?.email, isCliente]);

  const handleSavePersonal = async (formData) => {
    setIsSaving(true);
    try {
      await syncPersonalData(form.email, formData);
      window.dispatchEvent(new CustomEvent("flux:profile-updated", { detail: formData }));
      if (user) {
        Object.assign(user, formData); // Actualizar cache local de sesión
      }
      if (currentMultiRoles && currentMultiRoles.length > 0) {
        currentMultiRoles.forEach(r => {
          if (r.data) Object.assign(r.data, formData);
        });
        localStorage.setItem("flux_multi_roles", JSON.stringify(currentMultiRoles));
        if (typeof onRolesUpdated === "function") {
          onRolesUpdated(currentMultiRoles);
        }
      }

      // Sincronizar también con el expediente clínico si es paciente (leyendo la versión más reciente primero)
      if (isCliente && user?.id) {
        try {
          await updateClinicalRecord(user.id, (rec) => ({
            ...rec,
            anamnesis: {
              ...rec.anamnesis,
              telefono: formData.telefono !== undefined ? formData.telefono : rec.anamnesis?.telefono,
              fecha_nacimiento: formData.fecha_nacimiento !== undefined ? (formData.fecha_nacimiento || null) : rec.anamnesis?.fecha_nacimiento,
              sexo: formData.genero ? (formData.genero.toLowerCase().startsWith("f") ? "F" : "M") : rec.anamnesis?.sexo,
              updated_at: new Date().toISOString()
            }
          }));
        } catch (clinicalErr) {
          console.warn("Aviso sincronizando perfil con expediente:", clinicalErr);
        }
      }
    } catch (e) {
      console.error("Error saving profile", e);
      showFluxAlert("Error guardando datos", e.message);
    }
    setIsSaving(false);
  };

  const handleSaveObjetivo = async () => {
    if (!isCliente) return;
    try {
      await dbPatch(`clientes?id=eq.${user.id}`, { objetivo });
      if (user) user.objetivo = objetivo;

      // Sincronizar objetivo con el expediente clínico (leyendo la versión más reciente primero)
      try {
        await updateClinicalRecord(user.id, (rec) => ({
          ...rec,
          anamnesis: {
            ...rec.anamnesis,
            objetivo_principal: objetivo,
            objetivo_expectativas: objetivo,
            updated_at: new Date().toISOString()
          }
        }));
      } catch (clinicalErr) {
        console.warn("Aviso sincronizando objetivo con expediente:", clinicalErr);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteOwnAccount = async () => {
    if (confirmDeleteText.trim().toUpperCase() !== "ELIMINAR" || isSuperadmin) return;
    setIsDeleting(true);
    setDeleteError("");
    try {
      const targetEmail = (user?.email || form?.email || "").trim();
      if (isCliente) {
        await deletePatientAccount({
          clienteId: user.id,
          authId: user.auth_id || null,
          email: targetEmail
        });
      } else if (session?.role === "staff" || session?.role === "administrativo") {
        await deleteCollaboratorAccount({
          profileId: user.id,
          email: targetEmail
        });
      } else {
        await deleteNutriologoAccount({
          nutriologoId: user.id,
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

  const parsedNameDisplay = splitFullName(form.nombre, form.apellidos);
  const fullNameDisplay = joinFullName(parsedNameDisplay.nombres, parsedNameDisplay.apellidos) || "Mi Cuenta";
  const edadCalculada = calcEdadFromBirthdate(form.fecha_nacimiento, null);
  const ubicacionDisplay = [form.estado_provincia, form.pais].filter(Boolean).join(", ");
  const metaPillParts = [
    edadCalculada ? `${edadCalculada} años` : null,
    ubicacionDisplay || null,
  ].filter(Boolean);
  const metaPillText = metaPillParts.length > 0
    ? metaPillParts.join(" · ")
    : (isCivilAccount ? "Atleta Independiente" : "Completa tus datos personales");

  const civilMembershipSummary = useMemo(() => {
    if (!isCivilAccount) return null;
    const isPremium = user?.plan_tipo === "premium";
    const hasPending = civilRecibos.some((r) => r.estado === "pendiente");
    const approved = civilRecibos
      .filter((r) => r.estado === "aprobado" && r.fecha_corte_mes)
      .sort((a, b) => String(b.fecha_corte_mes).localeCompare(String(a.fecha_corte_mes)));
    const lastApproved = approved[0] || null;

    let vigenciaText = isPremium ? "Acceso completo a planes, IA y métricas" : "Funciones básicas activas";
    if (lastApproved?.fecha_corte_mes) {
      const rawCut = String(lastApproved.fecha_corte_mes).split("T")[0];
      const expDate = new Date(`${rawCut}T23:59:59`);
      const expFmt = expDate.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
      vigenciaText = `Vigencia al ${expFmt}`;
    } else if (hasPending) {
      vigenciaText = "Comprobante en revisión";
    }

    const pillText = isPremium
      ? (hasPending ? "Premium · Renovando" : "Plan Premium · Activo")
      : (hasPending ? "En revisión" : "Plan Estándar");
    const statusTone = isPremium
      ? "bg-[var(--brand-primary)]/[0.12] text-[var(--brand-primary)]"
      : hasPending
      ? "bg-amber-50 text-amber-700"
      : "bg-[#F3F6FA] text-[#475569]";

    return { isPremium, pillText, statusTone, vigenciaText };
  }, [isCivilAccount, user?.plan_tipo, civilRecibos]);

  const showWebStoreBtn =
    typeof window !== "undefined" &&
    !(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) &&
    !(window.Capacitor && window.Capacitor.isNativePlatform());

  const subViewTitles = {
    personal: "Datos Personales",
    membresia: "Mi Membresía",
  };

  return (
    <div className="w-full flex-1 flex flex-col bg-[#F7F9FC]">
      {/* ── CABECERA MINIMAL-EDITORIAL (Exacta a referencia móvil + escritorio global) ── */}
      <div className="px-4 md:px-8 py-3.5 md:py-5 bg-white flux-hairline-b shrink-0">
        <div className="max-w-5xl mx-auto">
          {subView ? (
            <div className="grid grid-cols-3 items-center md:flex md:items-center md:justify-between gap-2">
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={closeSubView}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--brand-primary)] -ml-1.5 px-2 py-1 rounded-lg hover:bg-[#F3F6FA] transition-colors cursor-pointer"
                >
                  <ArrowLeft size={16} />
                  <span>Ajustes</span>
                </button>
              </div>
              <h1 className="text-base md:text-xl font-bold text-[#0B1929] text-center md:text-left truncate" style={{ fontFamily: "DM Sans" }}>
                {subViewTitles[subView] || "Ajustes"}
              </h1>
              <div />
            </div>
          ) : (
            <div className="grid grid-cols-3 items-center md:flex md:items-center md:justify-between gap-2">
              <div className="flex items-center md:hidden">
                {typeof onBack === "function" && (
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
                  Cuenta, perfiles activos y preferencias
                </p>
              </div>
              <div />
            </div>
          )}
        </div>
      </div>

      {/* ── CUERPO PRINCIPAL ── */}
      <div className={`max-w-5xl mx-auto w-full ${onBack ? "pb-12" : "pb-28"} md:pb-12 px-4 md:px-8 pt-4 md:pt-7 overflow-x-hidden`}>
        {isCivilAccount && subView === "membresia" ? (
          <Suspense fallback={<div className="py-4"><ListSkeleton rows={4} /></div>}>
            <MiMembresiaCivil clienteData={user} setMsg={setMsg} />
          </Suspense>
        ) : subView === "personal" ? (
          <div className="max-w-2xl mx-auto space-y-4">
            <DatosPersonalesCard
              form={form}
              setForm={setForm}
              onSave={handleSavePersonal}
              loading={false}
              isSaving={isSaving}
            />

            {isCliente && (
              <div className="flux-card rounded-2xl p-4 md:p-6">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D] mb-2">
                  Objetivo Principal
                </label>
                <textarea
                  value={objetivo}
                  onChange={(e) => setObjetivo(e.target.value)}
                  onBlur={handleSaveObjetivo}
                  placeholder="Ej. Pérdida de grasa, hipertrofia..."
                  rows={3}
                  className="w-full min-w-0 bg-[#F7F9FC] border border-[rgba(15,23,42,0.1)] rounded-xl px-4 py-2.5 text-sm text-[#0B1929] outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white transition-all resize-none"
                />
                <p className="text-[11px] text-[#6B7A8D] mt-1.5">
                  Se guarda automáticamente al salir del campo.
                </p>
              </div>
            )}
          </div>
        ) : (
          /* ═══════════════════════════════════════════════════════════════════
             HUB RAÍZ DE AJUSTES (1 col móvil exacto a referencia | 2 cols desktop)
          ═══════════════════════════════════════════════════════════════════ */
          <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
            {/* BLOQUE 1: CAMBIAR PERFIL */}
            {hasMultipleRoles && (
              <div className="order-1 lg:col-span-5 lg:col-start-8 lg:row-start-1">
                <RoleSwitcher
                  currentRole={session?.role}
                  currentData={user}
                  multiRoles={currentMultiRoles}
                  onChangeRole={onChangeRole}
                  activeNutriologo={miNutriologo}
                />
              </div>
            )}

            {/* COLUMNA PRINCIPAL: BLOQUE 2 (MI PERFIL) + BLOQUE 3 (MI MEMBRESÍA / MI ESPECIALISTA) */}
            <div className="order-2 lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:row-span-4 flex flex-col gap-4 md:gap-5">
              {/* BLOQUE 2 — MI PERFIL */}
              <section className="flux-card rounded-2xl p-4 md:p-5 space-y-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
                  Mi Perfil
                </p>

                <div className="flex items-center gap-3.5 min-w-0">
                  {form.avatar_url ? (
                    <CachedImage
                      src={form.avatar_url}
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
                    {form.email && (
                      <p className="text-xs text-[#6B7A8D] truncate mt-0.5">{form.email}</p>
                    )}
                    {form.telefono && (
                      <p className="text-xs text-[#6B7A8D] flux-num truncate mt-0.5">{form.telefono}</p>
                    )}
                  </div>
                </div>

                <div className="bg-[#F3F6FA] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#475569] truncate">
                    {metaPillText}
                  </span>
                </div>

                {isCliente && (
                  <div className="flux-hairline-t">
                    <button
                      type="button"
                      onClick={() => openSubView("personal")}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 text-sm font-medium text-[#0B1929] shrink-0">
                        <Target size={16} className="text-[#475569] shrink-0" />
                        <span>Objetivo Principal</span>
                      </span>
                      <span className="flex items-center gap-1.5 text-xs font-medium text-[#6B7A8D] min-w-0 max-w-[52%]">
                        <span className="truncate">{objetivo || "Definir objetivo"}</span>
                        <ChevronRight size={15} className="text-[#94A3B8] shrink-0" />
                      </span>
                    </button>
                  </div>
                )}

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

              {/* BLOQUE 3A — MI MEMBRESÍA (Atleta Independiente / Civil) */}
              {isCivilAccount && civilMembershipSummary && (
                <section
                  onClick={!isPlayApp ? () => openSubView("membresia") : undefined}
                  className={`flux-card rounded-2xl p-4 md:p-5 space-y-3 ${!isPlayApp ? "cursor-pointer hover:border-[var(--brand-primary)]/35 transition-colors" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
                      Mi Membresía
                    </p>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${civilMembershipSummary.statusTone}`}>
                      {civilMembershipSummary.pillText}
                    </span>
                  </div>

                  <p className="text-xs text-[#6B7A8D]">{civilMembershipSummary.vigenciaText}</p>

                  {isPlayApp ? (
                    <div className="bg-[#F3F6FA] rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#475569]">
                      <Info size={15} className="text-[#6B7A8D] shrink-0 mt-0.5" />
                      <span>Administra tu plan y facturación desde el portal web</span>
                    </div>
                  ) : (
                    <div className="flux-hairline-t pt-3 flex items-center justify-between text-xs font-semibold text-[var(--brand-primary)]">
                      <span>{civilMembershipSummary.isPremium ? "Ver vigencia y pagos" : "Conocer Plan Premium"}</span>
                      <ChevronRight size={15} />
                    </div>
                  )}
                </section>
              )}

              {/* BLOQUE 3B — MI ESPECIALISTA (Paciente con nutriólogo) */}
              {isCliente && !isCivilAccount && miNutriologo && (
                <section className="flux-card rounded-2xl p-4 md:p-5 space-y-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
                    Mi Especialista
                  </p>

                  <div className="flex items-center gap-3.5 min-w-0">
                    {miNutriologo.avatar_url || miNutriologo.logo_url ? (
                      <CachedImage
                        src={miNutriologo.avatar_url || miNutriologo.logo_url}
                        alt={miNutriologo.nombre || "Especialista"}
                        className="w-13 h-13 rounded-full object-cover border border-[rgba(15,23,42,0.08)] bg-[#F7F9FC] shrink-0"
                        fallback={
                          <div className="w-13 h-13 rounded-full bg-[#F3F6FA] text-[#6B7A8D] flex items-center justify-center shrink-0">
                            <User size={22} />
                          </div>
                        }
                      />
                    ) : (
                      <div className="w-13 h-13 rounded-full bg-[#F3F6FA] text-[#6B7A8D] flex items-center justify-center shrink-0">
                        <User size={22} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold text-[#0B1929] leading-tight truncate" style={{ fontFamily: "DM Sans" }}>
                        {miNutriologo.nombre}
                      </h3>
                      {(miNutriologo.nombre_marca || miNutriologo.especialidad) && (
                        <p className="text-xs text-[#6B7A8D] truncate mt-0.5">
                          {[miNutriologo.nombre_marca, miNutriologo.especialidad].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-[rgba(15,23,42,0.06)] flux-hairline-t">
                    {miNutriologo.telefono && (() => {
                      const cleanPhone = miNutriologo.telefono.replace(/\D/g, "");
                      return (
                        <a
                          href={`https://wa.me/${cleanPhone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2.5 flex items-center justify-between gap-3 text-sm text-[#0B1929] hover:opacity-80 transition-opacity"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <MessageCircle size={15} className="text-[#16A34A] shrink-0" />
                            <span className="truncate flux-num">{miNutriologo.telefono}</span>
                          </span>
                          <ChevronRight size={15} className="text-[#94A3B8] shrink-0" />
                        </a>
                      );
                    })()}

                    {miNutriologo.email && (
                      <a
                        href={`mailto:${miNutriologo.email}`}
                        className="py-2.5 flex items-center justify-between gap-3 text-sm text-[#0B1929] hover:opacity-80 transition-opacity"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Mail size={15} className="text-[#475569] shrink-0" />
                          <span className="truncate">{miNutriologo.email}</span>
                        </span>
                        <ChevronRight size={15} className="text-[#94A3B8] shrink-0" />
                      </a>
                    )}

                    {(miNutriologo.ubicacion_texto || miNutriologo.estado || miNutriologo.pais) && (
                      miNutriologo.mapa_url ? (
                        <a
                          href={miNutriologo.mapa_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2.5 flex items-center justify-between gap-3 text-sm text-[#0B1929] hover:opacity-80 transition-opacity"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <MapPin size={15} className="text-[var(--brand-primary)] shrink-0" />
                            <span className="truncate">
                              {miNutriologo.ubicacion_texto || [miNutriologo.estado, miNutriologo.pais].filter(Boolean).join(", ")}
                            </span>
                          </span>
                          <ChevronRight size={15} className="text-[#94A3B8] shrink-0" />
                        </a>
                      ) : (
                        <div className="py-2.5 flex items-center gap-2.5 text-sm text-[#475569]">
                          <MapPin size={15} className="text-[#6B7A8D] shrink-0" />
                          <span className="truncate">
                            {miNutriologo.ubicacion_texto || [miNutriologo.estado, miNutriologo.pais].filter(Boolean).join(", ")}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </section>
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

                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full px-4 py-3.5 flex items-center gap-3 text-sm font-medium text-[#0B1929] hover:bg-[#F7F9FC] transition-colors cursor-pointer text-left"
                  >
                    <LogOut size={17} className="text-[#475569]" />
                    <span>Cerrar Sesión</span>
                  </button>
                )}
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
        )}

      {/* Modal de Confirmación de Eliminación de Cuenta */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-[110] bg-[#0B1929]/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-[#E2E8F0] animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                    ¿Eliminar cuenta definitivamente?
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
              {isCliente ? (
                <p>
                  Se eliminará este perfil, sus planes asociados, historial de entrenamientos, mediciones y fotografías de progreso de forma definitiva. Si tienes otros perfiles vinculados a tu correo, estos se conservarán intactos.
                </p>
              ) : (
                <p>
                  Se eliminará este perfil profesional y tu vinculación con el consultorio. Si tienes otros perfiles vinculados a tu correo (como atleta o en otro consultorio), estos se conservarán intactos.
                </p>
              )}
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
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-[#6B7A8D] bg-gray-100 hover:bg-gray-200 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={confirmDeleteText.trim().toUpperCase() !== "ELIMINAR" || isDeleting}
                onClick={handleDeleteOwnAccount}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold text-white transition-all flex items-center gap-2 ${
                  confirmDeleteText.trim().toUpperCase() === "ELIMINAR" && !isDeleting
                    ? "bg-red-600 hover:bg-red-700 shadow-sm cursor-pointer"
                    : "bg-red-300 cursor-not-allowed"
                }`}
              >
                <Trash2 size={14} />
                <span>{isDeleting ? "Eliminando cuenta..." : "Confirmar eliminación"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      </div>
    </div>
  );
}

import { useState, useEffect, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { dbPatch, dbGet, dbGetFresh, dbPost, dbDel, storageListFolder, storageRemoveMany } from "../lib/supabase";
import { LogOut, ShoppingBag, RefreshCw, CheckCircle2, MapPin, User, Mail, Phone, Trash2, AlertTriangle, X, CreditCard, ArrowLeft } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import DatosPersonalesCard from "./admin/DatosPersonalesCard";
import { syncPersonalData } from "../lib/supabase";
import RoleSwitcher from "./RoleSwitcher";
import { useBackButton } from "../lib/backButtonHandler";
import { CachedImage } from "../lib/mediaCache";
import { showFluxAlert } from "./ui/ConfirmModal";
import { refreshUserRoles, deletePatientAccount, deleteNutriologoAccount, deleteCollaboratorAccount } from "../lib/authRoles";
import { peekClinicalRecord, saveClinicalRecord } from "../lib/clinicalRecord";
import { lazyWithRetry as lazyRetry } from "../lib/chunkRecovery";
import { ListSkeleton } from "./ui/Skeleton";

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
  const navigate = useNavigate();
  const user = session?.data || session; // Cliente o Admin
  const isCliente = session?.role === "cliente" || session?.role === "civil";
  const isCivilAccount = session?.role === "civil";
  const isSuperadmin = session?.role === "superadmin" || user?.role === "superadmin";

  const [internalSection, setInternalSection] = useState("cuenta");
  const currentSection = activeSection || internalSection;
  const setCurrentSection = (sec) => {
    if (typeof onSectionChange === "function") onSectionChange(sec);
    else setInternalSection(sec);
  };
  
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

      // Sincronizar también con el expediente clínico si es paciente
      if (isCliente && user?.id) {
        try {
          const rec = peekClinicalRecord(user.id);
          const nextRec = {
            ...rec,
            anamnesis: {
              ...rec.anamnesis,
              telefono: formData.telefono !== undefined ? formData.telefono : rec.anamnesis?.telefono,
              fecha_nacimiento: formData.fecha_nacimiento !== undefined ? (formData.fecha_nacimiento || null) : rec.anamnesis?.fecha_nacimiento,
              sexo: formData.genero ? (formData.genero.toLowerCase().startsWith("f") ? "F" : "M") : rec.anamnesis?.sexo,
              updated_at: new Date().toISOString()
            }
          };
          await saveClinicalRecord(user.id, nextRec);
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

      // Sincronizar objetivo con el expediente clínico
      try {
        const rec = peekClinicalRecord(user.id);
        const nextRec = {
          ...rec,
          anamnesis: {
            ...rec.anamnesis,
            objetivo_principal: objetivo,
            objetivo_expectativas: objetivo,
            updated_at: new Date().toISOString()
          }
        };
        await saveClinicalRecord(user.id, nextRec);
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

  return (
    <div className="w-full flex-1 flex flex-col bg-[#F7F9FC]">
      <div className="px-4 md:px-8 py-3.5 md:pt-7 md:pb-5 bg-white flux-hairline-b">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div>
            {typeof onBack === "function" && (
              <button
                type="button"
                onClick={onBack}
                className="md:hidden inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-primary)] mb-1 -ml-1 px-1.5 py-1 rounded-lg hover:bg-[#F0F4FA] cursor-pointer"
              >
                <ArrowLeft size={15} />
                <span>Inicio</span>
              </button>
            )}
            <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1">
              Mi Cuenta
            </p>
            <h1 className="text-lg md:text-2xl font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
              Ajustes
            </h1>
            <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
              {currentSection === "membresia" && isCivilAccount
                ? "Consulta tu suscripción actual y gestiona tu plan."
                : "Gestiona tu información personal, cambio de perfil e identidad en la plataforma."}
            </p>
          </div>

          {isCivilAccount && (
            <div className="inline-flex p-1 bg-[#F0F4FA] rounded-xl border border-[#E2E8F0] self-start md:self-auto w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setCurrentSection("cuenta")}
                className={`flex-1 sm:flex-initial h-[36px] md:h-[38px] px-4 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  currentSection !== "membresia"
                    ? "bg-white text-[var(--brand-primary)] shadow-2xs"
                    : "text-[#6B7A8D] hover:text-[#0B1929]"
                }`}
              >
                <User size={14} />
                <span>Mi Perfil</span>
              </button>
              <button
                type="button"
                onClick={() => setCurrentSection("membresia")}
                className={`flex-1 sm:flex-initial h-[36px] md:h-[38px] px-4 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  currentSection === "membresia"
                    ? "bg-white text-[var(--brand-primary)] shadow-2xs"
                    : "text-[#6B7A8D] hover:text-[#0B1929]"
                }`}
              >
                <CreditCard size={14} />
                <span>Mi Membresía</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className={`max-w-5xl mx-auto w-full ${onBack ? "pb-10" : "pb-28"} md:pb-10 px-0 md:px-8 pt-0 md:pt-6 overflow-x-hidden`}>
        {isCivilAccount && currentSection === "membresia" ? (
          <Suspense fallback={<div className="p-6 md:p-8"><ListSkeleton rows={4} /></div>}>
            <MiMembresiaCivil clienteData={user} setMsg={setMsg} />
          </Suspense>
        ) : (
        <div className="flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
          {hasMultipleRoles && (
            <div className="order-1 lg:col-span-5 lg:col-start-8 lg:row-start-1">
              <RoleSwitcher currentRole={session?.role} currentData={user} multiRoles={currentMultiRoles} onChangeRole={onChangeRole} activeNutriologo={miNutriologo} />
            </div>
          )}

          <div className="order-2 lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:row-span-4 flex flex-col lg:gap-6">
            <DatosPersonalesCard 
              form={form} 
              setForm={setForm} 
              onSave={handleSavePersonal} 
              loading={false} 
              isSaving={isSaving} 
            />

            {isCliente && (
              <div className="bg-white px-4 py-4 md:p-6 rounded-none md:rounded-2xl flux-hairline-t md:border md:border-[rgba(15,23,42,0.08)] md:shadow-[var(--shadow-card)]">
                <label className="block text-sm font-medium text-[#0B1929] mb-1.5">
                  Objetivo Principal
                </label>
                <textarea 
                  value={objetivo} 
                  onChange={e => setObjetivo(e.target.value)}
                  onBlur={handleSaveObjetivo}
                  placeholder="Ej. Pérdida de grasa, hipertrofia..."
                  rows={3}
                  className="w-full min-w-0 bg-[#F7F9FC] border border-[#E2E8F0] rounded-xl px-4 py-2.5 text-sm text-[#0B1929] outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:bg-white transition-all resize-none"
                />
              </div>
            )}
          </div>

          <div className={`order-3 lg:col-span-5 lg:col-start-8 ${hasMultipleRoles ? "lg:row-start-2" : "lg:row-start-1"} flex flex-col lg:gap-6`}>
            {isCliente && miNutriologo && (
              <div className="bg-white px-4 py-4 md:p-6 rounded-none md:rounded-2xl flux-hairline-t md:border md:border-[rgba(15,23,42,0.08)] md:shadow-[var(--shadow-card)]">
                <h2 className="text-lg font-bold text-[#0B1929] flex items-center gap-2 mb-3">
                  <User size={18} className="text-[var(--brand-primary)]" />
                  Mi Especialista
                </h2>
                <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-4">
                  <div className="flex justify-center sm:justify-start gap-3 shrink-0">
                    {miNutriologo.logo_url && (
                      <CachedImage 
                        src={miNutriologo.logo_url} 
                        alt="Logo" 
                        className="w-16 h-16 rounded-2xl object-cover border-2 border-white shadow-sm bg-[#F7F9FC]" 
                        fallback={
                          <div className="w-16 h-16 rounded-2xl bg-[#F0F4FA] text-[#6B7A8D] flex items-center justify-center border border-[#CBD5E1]">
                            <User size={28} />
                          </div>
                        }
                      />
                    )}
                    {miNutriologo.avatar_url && (
                      <CachedImage 
                        src={miNutriologo.avatar_url} 
                        alt="Avatar" 
                        className="w-16 h-16 rounded-2xl object-cover border-2 border-white shadow-sm bg-[#F7F9FC]" 
                        fallback={
                          <div className="w-16 h-16 rounded-2xl bg-[#F0F4FA] text-[#6B7A8D] flex items-center justify-center border border-[#CBD5E1]">
                            <User size={28} />
                          </div>
                        }
                      />
                    )}
                    {!miNutriologo.logo_url && !miNutriologo.avatar_url && (
                      <div className="w-16 h-16 rounded-2xl bg-[#F0F4FA] text-[#6B7A8D] flex items-center justify-center border border-dashed border-[#CBD5E1]">
                        <User size={28} />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-center">
                    <h3 className="text-base font-bold text-[#0B1929]">{miNutriologo.nombre}</h3>
                    {miNutriologo.nombre_marca && <p className="text-sm font-semibold text-[var(--brand-primary)] mb-0.5">{miNutriologo.nombre_marca}</p>}
                    {miNutriologo.especialidad && <p className="text-[11px] text-[#6B7A8D] uppercase tracking-wider font-bold mb-2">{miNutriologo.especialidad}</p>}
                    
                    <div className="space-y-2 mt-1">
                      {miNutriologo.email && (
                        <div className="flex items-center gap-2 text-sm text-[#6B7A8D]">
                          <Mail size={15} className="shrink-0" /> <a href={`mailto:${miNutriologo.email}`} className="text-[#0B1929] hover:underline truncate">{miNutriologo.email}</a>
                        </div>
                      )}
                        {miNutriologo.telefono && (() => {
                          const cleanPhone = miNutriologo.telefono.replace(/\D/g, '');
                          return (
                            <div className="flex items-center gap-2 text-sm text-[#6B7A8D]">
                              <svg className="w-4 h-4 shrink-0 text-[#25D366]" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.888-.788-1.489-1.761-1.663-2.06-.173-.299-.018-.461.13-.611.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                              <a href={`https://wa.me/${cleanPhone}`} target="_blank" rel="noopener noreferrer" className="text-[#0B1929] hover:underline font-medium">{miNutriologo.telefono}</a>
                            </div>
                          );
                        })()}
                      {(miNutriologo.pais || miNutriologo.estado || miNutriologo.ubicacion_texto) && (
                        <div className="flex items-start gap-2 text-sm text-[#6B7A8D]">
                          <MapPin size={15} className="shrink-0 mt-0.5" /> 
                          <span className="text-[#0B1929]">
                            {miNutriologo.ubicacion_texto ? miNutriologo.ubicacion_texto : [miNutriologo.estado, miNutriologo.pais].filter(Boolean).join(", ")}
                          </span>
                        </div>
                      )}
                    </div>
                    {miNutriologo.mapa_url && (
                      <div className="mt-4">
                        <a href={miNutriologo.mapa_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-xs font-bold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-4 py-2.5 rounded-xl hover:bg-[var(--brand-primary)]/20 transition-colors">
                          <MapPin size={15} /> Ver ubicación en Maps
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="bg-white px-4 py-4 md:p-5 rounded-none md:rounded-2xl shadow-none md:shadow-sm border-t md:border border-[#E2E8F0] flex flex-col gap-3">
              {!(window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) && !(window.Capacitor && window.Capacitor.isNativePlatform()) && (
                <button 
                  onClick={() => window.location.href = "/"}
                  className="w-full min-w-0 px-5 py-3 rounded-xl font-bold text-sm text-[#0B1929] bg-[#F7F9FC] hover:bg-gray-100 flex items-center justify-center gap-2 transition-all border border-[#E2E8F0] cursor-pointer"
                >
                  <ShoppingBag size={17} /> Ir a la tienda FLUX
                </button>
              )}

              {onLogout && (
                <button 
                  onClick={onLogout}
                  className="w-full min-w-0 px-5 py-3 rounded-xl font-bold text-sm text-red-600 bg-red-50 hover:bg-red-100 flex items-center justify-center gap-2 transition-all border border-red-100 cursor-pointer"
                >
                  <LogOut size={17} /> Cerrar Sesión
                </button>
              )}
            </div>

            {/* Zona de Privacidad y Eliminación de Cuenta (Requisito Google Play) */}
            {!isSuperadmin && (
              <div className="bg-white px-4 pt-4 pb-6 md:p-5 rounded-none md:rounded-2xl shadow-none md:shadow-sm border-t md:border border-[#E2E8F0] md:border-red-100 flex flex-col gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#0B1929] flex items-center gap-2">
                    <Trash2 size={15} className="text-red-500" />
                    Eliminar mi cuenta y datos personales
                  </h3>
                  <p className="text-xs text-[#6B7A8D] leading-relaxed">
                    Puedes solicitar la baja definitiva e irreversible de tu cuenta, credenciales de acceso y registros personales asociados en cualquier momento.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteText("");
                    setDeleteError("");
                    setShowDeleteModal(true);
                  }}
                  className="w-full sm:w-auto self-start px-4 py-2.5 rounded-xl text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 transition-colors shrink-0 cursor-pointer"
                >
                  Eliminar cuenta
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

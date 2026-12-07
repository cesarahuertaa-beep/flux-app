import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Settings, User, X } from "lucide-react";
import { useBrand } from "../BrandContext";
import { CachedImage } from "../../lib/mediaCache";
import { useBackButton } from "../../lib/backButtonHandler";
import { formatShortName } from "../../utils/helpers";
import RoleSwitcher from "../RoleSwitcher";


/**
 * AppLayout — Mobile-First
 *
 * Mobile  (< md): Barra de navegación en la PARTE INFERIOR. Sin sidebar.
 *                 El contenido ocupa toda la pantalla menos la barra inferior.
 * Desktop (≥ md): Sidebar colapsable a la izquierda, igual que Figma.
 *
 * @param {Array}    nav      - Array de objetos { id, label, icon }
 * @param {string}   active   - Tab actual activa
 * @param {Function} setActive - Función para cambiar tab
 * @param {Object}   session  - Objeto de sesión (para nombre/rol)
 */
export function AppLayout({
  children,
  nav,
  active,
  setActive,
  session,
  userAvatar: userAvatarProp,
  showMobileAjustesTab = true,
  hideMobileBottomBar = false,
  multiRoles = null,
  onChangeRole = null,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const brand = useBrand();

  useBackButton(showRoleModal, () => setShowRoleModal(false), 55);

  const visibleRolesCount = Array.isArray(multiRoles)
    ? multiRoles.filter((r) => (r.data?.objetivo || "").trim() !== "Mi entrenamiento personal").length
    : 0;
  const canQuickSwitchRole = visibleRolesCount > 1 && typeof onChangeRole === "function";

  const propAvatar = userAvatarProp || session?.data?.avatar_url || session?.avatar_url || session?.data?.foto_url || null;
  const [eventAvatar, setEventAvatar] = useState(undefined);
  const liveAvatar = eventAvatar !== undefined ? eventAvatar : propAvatar;

  useEffect(() => {
    const onProfileUpdated = (e) => {
      if (e.detail?.avatar_url !== undefined) {
        setEventAvatar(e.detail.avatar_url || null);
      }
    };
    window.addEventListener("flux:profile-updated", onProfileUpdated);
    return () => window.removeEventListener("flux:profile-updated", onProfileUpdated);
  }, []);

  const navRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    if (navRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = navRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(Math.ceil(scrollLeft + clientWidth) < scrollWidth);
    }
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener("resize", checkScroll);
    return () => window.removeEventListener("resize", checkScroll);
  }, [nav]);

  const rawUserName = session?.data?.nombre || session?.nombre || "Usuario";
  const userName = formatShortName(rawUserName, session?.data?.apellidos) || rawUserName;
  const navList = Array.isArray(nav) ? nav : [];
  const desktopNav = navList.filter((item) => !item.mobileOnly);
  const mobileNav = navList.filter((item) => !item.hideOnMobile);
  const hasNavGroups = desktopNav.some((item) => Boolean(item.group));
  const isNavItemActive = (item) =>
    active === item.id || (Array.isArray(item.activeAliases) && item.activeAliases.includes(active));
  const isMobileNavItemActive = (item) =>
    isNavItemActive(item) || (Array.isArray(item.mobileActiveAliases) && item.mobileActiveAliases.includes(active));

  const ROLE_LABELS = {
    superadmin: "Superadmin",
    nutriologo: "Nutriólogo",
    nutriologo_estudiante: "Nutriólogo Estudiante",
    staff: "Staff FLUX",
    administrativo: "Administrativo",
    civil: "Atleta Independiente",
    cliente: "Paciente",
  };
  const subtitle = ROLE_LABELS[session?.role] || "Panel Admin";

  return (
    <div className="flex bg-[#F7F9FC] overflow-hidden" style={{ height:"100dvh", width:"100vw", paddingTop:"env(safe-area-inset-top, 0px)" }}>
      

      {/* ══════════════════════════════════════════════
          SIDEBAR — sólo visible en pantallas ≥ md
      ══════════════════════════════════════════════ */}
      <aside
        className="hidden md:flex flex-shrink-0 flex-col h-full bg-white border-r border-[rgba(15,23,42,0.08)] transition-all duration-300"
        style={{ width: collapsed ? 64 : 228 }}
      >
        {/* Logo de Marca Dinámico */}
        <div className={`flex items-center gap-3 px-4 py-4 flux-hairline-b min-h-[68px] ${collapsed ? "justify-center" : ""}`}>
          <CachedImage
            src={brand.logo_url}
            alt="Logo"
            className="w-9 h-9 rounded-xl object-cover flex-shrink-0 bg-[#F7F9FC] border border-[rgba(15,23,42,0.06)]"
            fallback={
              <img
                src="/flux_logo.jpeg"
                alt="Logo"
                className="w-9 h-9 rounded-xl object-cover flex-shrink-0 bg-[#F7F9FC]"
              />
            }
          />
          {!collapsed && (
            <div className="leading-tight truncate pr-2">
              <p className="text-[15px] font-bold tracking-tight text-[#0B1929] truncate" style={{ fontFamily:"DM Sans, sans-serif" }}>
                {brand.nombre_marca}
              </p>
              <p className="text-[10px] font-semibold tracking-widest text-[var(--brand-primary)] uppercase truncate">
                Health System
              </p>
            </div>
          )}
        </div>

        {/* User Pill -> Ajustes + Botón inferior de Switch Rápido de Perfil (solo Escritorio) */}
        {!collapsed ? (
          <div className="mx-3 mt-3.5 mb-1 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setActive("perfil")}
              title="Abrir Ajustes y Cuenta"
              className={`w-full min-w-0 px-2.5 py-2 rounded-xl flex items-center gap-2.5 transition-all text-left cursor-pointer ${
                active === "perfil"
                  ? "bg-[var(--brand-primary)]/[0.09] text-[var(--brand-primary)]"
                  : "bg-[#F7F9FC] hover:bg-[#F0F4FA]"
              }`}
            >
              {liveAvatar ? (
                <CachedImage
                  src={liveAvatar}
                  alt={userName}
                  className="w-7 h-7 rounded-full object-cover flex-shrink-0 border border-[rgba(15,23,42,0.08)]"
                  fallback={
                    <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0" style={{ background:"var(--brand-primary)" }}>
                      <User size={13} strokeWidth={2} className="text-white" />
                    </div>
                  }
                />
              ) : (
                <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0" style={{ background:"var(--brand-primary)" }}>
                  <User size={13} strokeWidth={2} className="text-white" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#0B1929] truncate leading-tight" title={rawUserName}>{userName}</p>
                <p className="text-[10px] text-[#6B7A8D] leading-tight truncate">{subtitle}</p>
              </div>
              <Settings size={14} className={`shrink-0 transition-colors ${active === "perfil" ? "text-[var(--brand-primary)]" : "text-[#94A3B8]"}`} />
            </button>
            {canQuickSwitchRole && (
              <button
                type="button"
                onClick={() => setShowRoleModal(true)}
                title="Cambiar de perfil o clínica"
                aria-label="Cambiar de perfil"
                className="w-full h-8 px-2.5 rounded-xl bg-[#F7F9FC] hover:bg-[var(--brand-primary)]/[0.08] text-[#475569] hover:text-[var(--brand-primary)] text-[11px] font-semibold flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Cambiar perfil</span>
                <ArrowLeftRight size={13} className="shrink-0" />
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 mt-3.5 mb-1">
            <button
              type="button"
              onClick={() => setActive("perfil")}
              title="Ajustes y Cuenta"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-all overflow-hidden cursor-pointer ${active ==="perfil" ?"ring-2 ring-offset-2 ring-[var(--brand-primary)]" :"hover:scale-105"}`}
              style={{ background:"var(--brand-primary)" }}
            >
              {liveAvatar ? (
                <CachedImage
                  src={liveAvatar}
                  alt={userName}
                  className="w-full h-full object-cover"
                  fallback={<User size={13} strokeWidth={2} className="text-white" />}
                />
              ) : (
                <User size={13} strokeWidth={2} className="text-white" />
              )}
            </button>
            {canQuickSwitchRole && (
              <button
                type="button"
                onClick={() => setShowRoleModal(true)}
                title="Cambiar de perfil"
                aria-label="Cambiar de perfil"
                className="w-8 h-8 rounded-lg bg-[#F7F9FC] hover:bg-[var(--brand-primary)]/[0.1] text-[#6B7A8D] hover:text-[var(--brand-primary)] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ArrowLeftRight size={13} />
              </button>
            )}
          </div>
        )}

        {/* Nav links */}
        <nav className="flex-1 px-2.5 pt-3 space-y-0.5 overflow-y-auto">
          {!collapsed && !hasNavGroups && (
            <p className="text-[9px] font-semibold tracking-widest text-[#9BA5B0] uppercase px-3 pb-2">Menú</p>
          )}
          {desktopNav.map((item, idx) => {
            const { id, label, icon, group } = item;
            const prevGroup = idx > 0 ? desktopNav[idx - 1].group : null;
            const showGroupHeader = hasNavGroups && group && group !== prevGroup;
            const isActive = isNavItemActive(item);
            return (
              <React.Fragment key={id}>
                {showGroupHeader && (
                  collapsed
                    ? (idx > 0 ? <div className="my-2 mx-2 flux-hairline-t" /> : null)
                    : (
                      <p className={`text-[9px] font-semibold tracking-widest text-[#9BA5B0] uppercase px-3 ${idx === 0 ? "pb-1.5" : "pt-4 pb-1.5"}`}>
                        {group}
                      </p>
                    )
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActive(id);
                  }}
                  title={collapsed ? label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                    isActive
                      ? "bg-[var(--brand-primary)]/[0.09] text-[var(--brand-primary)]"
                      : "text-[#6B7A8D] hover:bg-[#F3F6FA] hover:text-[#0B1929]"
                  } ${collapsed ? "justify-center" : ""}`}
                >
                  <span className={`flex-shrink-0 ${isActive ? "text-[var(--brand-primary)]" : ""}`}>{icon}</span>
                  {!collapsed && (
                    <span className={`text-[13.5px] truncate ${isActive ? "text-[var(--brand-primary)] font-semibold" : "font-medium"}`}>
                      {label}
                    </span>
                  )}
                  {!collapsed && isActive && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)] flex-shrink-0" />
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Footer: colapsar */}
        <div className={`px-2.5 pb-4 pt-2.5 flux-hairline-t flex flex-col gap-1 ${collapsed ? "items-center" : ""}`}>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-[#6B7A8D] hover:bg-[#F3F6FA] hover:text-[#0B1929] transition-all text-xs font-medium w-full cursor-pointer"
            style={{ justifyContent: collapsed ? "center" : "flex-start" }}
          >
            {collapsed
              ? <ChevronRight size={16} strokeWidth={1.5} />
              : <><ChevronLeft size={16} strokeWidth={1.5} /><span>Ocultar menú</span></>
            }
          </button>
        </div>
      </aside>

      {/* ══════════════════════════════════════════════
          MAIN CONTENT
          - Mobile:   ocupa todo el ancho, deja padding-bottom para la bottom nav
          - Desktop:  flex-1 al lado del sidebar
      ══════════════════════════════════════════════ */}
      <main className="flex-1 min-w-0 overflow-hidden bg-[#F7F9FC] flex flex-col relative">
          
        
        {/* Mobile Notification Bell */}
        <div className="md:hidden absolute top-4 right-4 z-50">
          
        </div>

        {/* Área de contenido que hace scroll */}
        <div className="flex-1 overflow-y-auto flex flex-col bg-[#F7F9FC]">
          <div className="flex-1 flex flex-col">
            {children}
          </div>
        </div>
      </main>

      {/* ══════════════════════════════════════════════
          BOTTOM NAV BAR — sólo visible en mobile (< md)
          Fija en la parte inferior de la pantalla.
      ══════════════════════════════════════════════ */}
      {(() => {
        const hideBottomNavInAjustes = hideMobileBottomBar || (active === "perfil" && !showMobileAjustesTab);
        if (hideBottomNavInAjustes) return null;
        const mobileItemCount = mobileNav.length + (showMobileAjustesTab ? 1 : 0);
        const isFixedMobileBar = mobileItemCount > 0 && mobileItemCount <= 5;
        return (
          <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-[rgba(15,23,42,0.08)] shadow-[0_-4px_16px_rgba(11,25,41,0.04)]" style={{ paddingBottom:"env(safe-area-inset-bottom)" }}>
            {!isFixedMobileBar && (
              <>
                {/* Left Indicator */}
                <div 
                  className="absolute left-0 top-0 bottom-0 w-10 pointer-events-none transition-opacity duration-300 z-10" 
                  style={{ 
                    background:"linear-gradient(to right, var(--brand-primary), transparent)", 
                    opacity: canScrollLeft ? 0.35 : 0 
                  }} 
                />
                {/* Right Indicator */}
                <div 
                  className="absolute right-0 top-0 bottom-0 w-10 pointer-events-none transition-opacity duration-300 z-10" 
                  style={{ 
                    background:"linear-gradient(to left, var(--brand-primary), transparent)", 
                    opacity: canScrollRight ? 0.35 : 0 
                  }} 
                />
              </>
            )}

            <nav 
              ref={navRef}
              onScroll={checkScroll}
              className={`${isFixedMobileBar ? "overflow-hidden" : "overflow-x-auto scroll-hide"} w-full relative z-20`}
            >
              <div className={isFixedMobileBar ? "flex items-stretch justify-around w-full px-1" : "flex items-stretch justify-center min-w-full w-max"}>
                {mobileNav.map((item) => {
                  const { id, label, mobileLabel, icon } = item;
                  const isActive = isMobileNavItemActive(item);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setActive(id);
                      }}
                      className={`${
                        isFixedMobileBar
                          ? "flex-1 min-w-0 px-1"
                          : "flex-1 min-w-[70px] max-w-[88px] flex-shrink-0"
                      } flex flex-col items-center justify-center gap-0.5 py-2 transition-all cursor-pointer ${isActive ? "text-[var(--brand-primary)]" : "text-[#8A97A8]"}`}
                    >
                      <span
                        className={`flex items-center justify-center px-3 py-1 rounded-full transition-all ${
                          isActive ? "bg-[var(--brand-primary)]/[0.11] text-[var(--brand-primary)]" : "bg-transparent"
                        }`}
                      >
                        {icon}
                      </span>
                      <span className={`text-[10px] leading-none mt-0.5 truncate max-w-full ${isActive ? "font-bold text-[var(--brand-primary)]" : "font-medium"}`}>
                        {mobileLabel || label}
                      </span>
                    </button>
                  );
                })}
                {showMobileAjustesTab && (() => {
                  const isPerfilActive = active === "perfil";
                  return (
                    <button
                      key="perfil"
                      type="button"
                      onClick={() => setActive("perfil")}
                      className={`${
                        isFixedMobileBar
                          ? "flex-1 min-w-0 px-1"
                          : "flex-1 min-w-[70px] max-w-[88px] flex-shrink-0"
                      } flex flex-col items-center justify-center gap-0.5 py-2.5 transition-all ${isPerfilActive ? "text-[var(--brand-primary)]" : "text-[#9BA5B0]"}`}
                    >
                      <span
                        className="block h-0.5 w-5 rounded-full mb-1 transition-all"
                        style={{ background: isPerfilActive ? "var(--brand-primary)" : "transparent" }}
                      />
                      <span className={`transition-transform flex items-center justify-center ${isPerfilActive ? "scale-110" : "scale-100"}`}>
                        {liveAvatar ? (
                          <CachedImage
                            src={liveAvatar}
                            alt={userName}
                            className={`w-[20px] h-[20px] rounded-full object-cover border ${isPerfilActive ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/25" : "border-[#CBD5E1]"}`}
                            fallback={<User size={18} strokeWidth={1.5} />}
                          />
                        ) : (
                          <User size={18} strokeWidth={1.5} />
                        )}
                      </span>
                      <span className={`text-[10px] font-medium leading-none mt-0.5 truncate max-w-full ${isPerfilActive ? "font-semibold" : ""}`}>
                        Ajustes
                      </span>
                    </button>
                  );
                })()}
              </div>
            </nav>
          </div>
        );
      })()}

      {/* Modal rápido de cambio de perfil desde el Sidebar de Escritorio */}
      {showRoleModal && canQuickSwitchRole && typeof document !== "undefined" && createPortal(
        <div
          onClick={() => setShowRoleModal(false)}
          className="fixed inset-0 z-[130] bg-[#0B1929]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-[rgba(15,23,42,0.08)] overflow-hidden max-h-[85vh] flex flex-col"
          >
            <div className="px-5 py-4 flux-hairline-b flex items-center justify-between modal-safe-header">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                  Cambiar Perfil
                </h3>
                <p className="text-xs text-[#6B7A8D]">{visibleRolesCount} perfiles disponibles</p>
              </div>
              <button
                type="button"
                onClick={() => setShowRoleModal(false)}
                className="w-8 h-8 rounded-lg bg-[#F3F6FA] text-[#6B7A8D] hover:text-[#0B1929] flex items-center justify-center cursor-pointer"
                aria-label="Cerrar"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1 min-h-0">
              <RoleSwitcher
                embedded={true}
                currentRole={session?.role}
                currentData={session?.data || { id: session?.profileId }}
                multiRoles={multiRoles}
                onChangeRole={(target, all) => {
                  setShowRoleModal(false);
                  onChangeRole?.(target, all);
                }}
              />
            </div>
            <div className="px-5 py-3 flux-hairline-t bg-[#F7F9FC] modal-safe-footer flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowRoleModal(false);
                  setActive("perfil");
                }}
                className="text-xs font-bold text-[var(--brand-primary)] hover:underline cursor-pointer"
              >
                Ir a Ajustes completos →
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}







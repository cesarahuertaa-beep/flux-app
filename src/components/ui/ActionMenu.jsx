import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { MoreVertical, X } from "lucide-react";
import { useBackButton } from "../../lib/backButtonHandler";

/**
 * ActionMenu — Menú contextual unificado (`1 + ⋮`)
 * Aplica Ley de Hick, Pareto, Posición Serial (frecuentes arriba, destructivas abajo)
 * y Ley de Fitts (hoja inferior en móvil < 640px, popover anclado y contenido al viewport en escritorio).
 */
export function ActionMenu({
  items = [],
  title = "Acciones",
  align = "right",
  size = "md",
  variant = "outline",
  buttonLabel = "Más acciones",
  triggerIcon = null,
  isActive = true,
  className = "",
  buttonClassName = "",
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, openUpward: false });
  const triggerRef = useRef(null);
  const mobileMenuRef = useRef(null);
  const desktopMenuRef = useRef(null);

  const visibleItems = (Array.isArray(items) ? items : []).filter((item) => item && !item.hidden);
  const normalItems = visibleItems.filter((item) => !item.danger);
  const dangerItems = visibleItems.filter((item) => item.danger);

  const closeMenu = useCallback(() => setOpen(false), []);
  useBackButton(isActive && open, closeMenu, 60);

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 236;
    const estimatedHeight = Math.min(360, visibleItems.length * 44 + (dangerItems.length > 0 && normalItems.length > 0 ? 18 : 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight + 16 && rect.top > estimatedHeight;

    let left = align === "left" ? rect.left : rect.right - menuWidth;
    left = Math.max(10, Math.min(left, window.innerWidth - menuWidth - 10));

    const top = openUpward
      ? Math.max(10, rect.top - 6)
      : Math.min(window.innerHeight - 10, rect.bottom + 6);

    setCoords({ top, left, openUpward });
  }, [align, visibleItems.length, dangerItems.length, normalItems.length]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e) => {
      if (e.key === "Escape") closeMenu();
    };
    const handlePointerDown = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        mobileMenuRef.current?.contains(e.target) ||
        desktopMenuRef.current?.contains(e.target)
      ) {
        return;
      }
      closeMenu();
    };
    const handleReposition = () => computePosition();

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, closeMenu, computePosition]);

  if (visibleItems.length === 0) return null;

  const sizeClass = {
    sm: "w-8 h-8 rounded-lg",
    md: "w-9 h-9 rounded-xl",
    lg: "w-[42px] h-[42px] rounded-xl",
  }[size] || "w-9 h-9 rounded-xl";

  const variantClass = {
    ghost: "bg-transparent hover:bg-[#F0F4FA] text-[#6B7A8D] hover:text-[#0B1929] border border-transparent",
    subtle: "bg-[#F3F6FA] hover:bg-[#E8EEF6] text-[#475569] hover:text-[#0B1929] border border-transparent",
    outline: "bg-white hover:bg-[#F7F9FC] text-[#475569] hover:text-[#0B1929] border border-[#E2E8F0]",
  }[variant] || "bg-white hover:bg-[#F7F9FC] text-[#475569] border border-[#E2E8F0]";

  const handleToggle = (e) => {
    e.stopPropagation();
    if (!open) {
      computePosition();
    }
    setOpen((prev) => !prev);
  };

  const renderItem = (item, idx, isMobileSheet) => {
    const key = item.id || `${item.label}-${idx}`;
    const baseClasses = `w-full flex items-center gap-3 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
      isMobileSheet ? "px-4 py-3.5 rounded-xl text-sm" : "px-3 py-2.5 rounded-xl text-xs"
    } ${
      item.danger
        ? "text-red-600 hover:bg-red-50 active:bg-red-100/70 font-semibold"
        : "text-[#0B1929] hover:bg-[#F3F6FA] active:bg-[#E8EEF6] font-medium"
    }`;

    const content = (
      <>
        {item.icon && (
          <span className={`shrink-0 flex items-center justify-center ${item.danger ? "text-red-500" : "text-[#6B7A8D]"}`}>
            {item.icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate leading-tight">{item.label}</span>
          {item.subtitle && (
            <span className={`block truncate text-[11px] mt-0.5 ${item.danger ? "text-red-500/80" : "text-[#6B7A8D]"}`}>
              {item.subtitle}
            </span>
          )}
        </span>
      </>
    );

    if (item.href && !item.disabled) {
      return (
        <a
          key={key}
          href={item.href}
          target={item.target || "_blank"}
          rel={item.rel || "noopener noreferrer"}
          onClick={(e) => {
            e.stopPropagation();
            item.onClick?.(e);
            closeMenu();
          }}
          className={`${baseClasses} no-underline`}
          role="menuitem"
        >
          {content}
        </a>
      );
    }

    return (
      <button
        key={key}
        type="button"
        disabled={item.disabled}
        onClick={(e) => {
          e.stopPropagation();
          closeMenu();
          item.onClick?.(e);
        }}
        className={baseClasses}
        role="menuitem"
      >
        {content}
      </button>
    );
  };

  const portalContent =
    open && typeof document !== "undefined"
      ? createPortal(
          <>
            {/* Móvil (< 640px): Bottom Sheet en zona del pulgar (Ley de Fitts + Jakob) */}
            <div
              className="sm:hidden fixed inset-0 z-[130] bg-[#0B1929]/45 backdrop-blur-[2px] flex items-end justify-center"
              onClick={(e) => {
                e.stopPropagation();
                closeMenu();
              }}
            >
              <div
                ref={mobileMenuRef}
                onClick={(e) => e.stopPropagation()}
                className="w-full bg-white rounded-t-3xl shadow-2xl border-t border-[rgba(15,23,42,0.08)] flex flex-col max-h-[80vh] overflow-hidden"
                role="menu"
              >
                <div className="pt-2.5 pb-1 flex justify-center shrink-0">
                  <span className="w-10 h-1 rounded-full bg-[#CBD5E1]" />
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between flux-hairline-b shrink-0">
                  <span className="text-sm font-bold text-[#0B1929]" style={{ fontFamily: "DM Sans" }}>
                    {title}
                  </span>
                  <button
                    type="button"
                    onClick={closeMenu}
                    className="w-8 h-8 rounded-lg text-[#6B7A8D] hover:bg-[#F3F6FA] flex items-center justify-center cursor-pointer"
                    aria-label="Cerrar menú"
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="p-2 overflow-y-auto flex-1 min-h-0 space-y-0.5">
                  {normalItems.map((item, idx) => renderItem(item, idx, true))}
                  {normalItems.length > 0 && dangerItems.length > 0 && (
                    <div className="my-1.5 mx-2 flux-hairline-t" />
                  )}
                  {dangerItems.map((item, idx) => renderItem(item, idx, true))}
                </div>
                <div className="p-3 flux-hairline-t bg-[#F7F9FC] modal-safe-footer">
                  <button
                    type="button"
                    onClick={closeMenu}
                    className="w-full h-11 rounded-xl bg-white border border-[#E2E8F0] text-sm font-bold text-[#0B1929] active:bg-[#F0F4FA] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>

            {/* Escritorio / Tablet (>= 640px): Popover flotante anclado y contenido */}
            <div
              ref={desktopMenuRef}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                transform: coords.openUpward ? "translateY(-100%)" : "none",
                width: 236,
                boxShadow: "var(--shadow-popover)",
              }}
              className="hidden sm:block z-[130] bg-white rounded-2xl border border-[rgba(15,23,42,0.08)] p-1.5"
              role="menu"
            >
              <div className="space-y-0.5">
                {normalItems.map((item, idx) => renderItem(item, idx, false))}
                {normalItems.length > 0 && dangerItems.length > 0 && (
                  <div className="my-1 mx-2 flux-hairline-t" />
                )}
                {dangerItems.map((item, idx) => renderItem(item, idx, false))}
              </div>
            </div>
          </>,
          document.body
        )
      : null;

  return (
    <div className={`inline-flex shrink-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        title={buttonLabel}
        aria-label={buttonLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${sizeClass} ${variantClass} ${buttonClassName}`}
      >
        {triggerIcon || <MoreVertical size={16} strokeWidth={1.8} />}
      </button>
      {portalContent}
    </div>
  );
}

export default ActionMenu;

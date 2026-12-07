/**
 * Habilita arrastre horizontal con clic izquierdo (drag-to-scroll) en escritorio
 * para cualquier contenedor con desborde horizontal (`overflow-x: auto | scroll`).
 *
 * - Solo actúa con botón izquierdo del mouse (el touch/trackpad nativo no se altera).
 * - Umbral de 5 px para distinguir clic normal (seleccionar píldora/tarjeta) vs. arrastre.
 * - Suprime el evento `click` al soltar únicamente si hubo arrastre real.
 */
export function initHorizontalDragScroll() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const DRAG_THRESHOLD = 5;
  const IGNORED_SELECTOR =
    'input, textarea, select, option, [contenteditable="true"], [data-no-drag-scroll], .recharts-wrapper';

  let state = null;
  let suppressClickTimer = null;

  const findHorizontalScrollContainer = (startEl) => {
    let el = startEl;
    while (el && el !== document.body && el !== document.documentElement) {
      if (el.scrollWidth > el.clientWidth + 2) {
        const style = window.getComputedStyle(el);
        const ox = style.overflowX;
        if (ox === "auto" || ox === "scroll" || ox === "overlay") {
          return el;
        }
      }
      el = el.parentElement;
    }
    return null;
  };

  const blockNextClick = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
  };

  const cleanupDragStyles = () => {
    if (!state) return;
    document.body.style.userSelect = state.prevUserSelect;
    document.body.style.cursor = state.prevBodyCursor;
    state.container.style.scrollBehavior = state.prevScrollBehavior;
  };

  const onMouseDown = (e) => {
    if (e.button !== 0) return;
    if (e.target?.closest?.(IGNORED_SELECTOR)) return;

    const container = findHorizontalScrollContainer(e.target);
    if (!container) return;

    state = {
      container,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: container.scrollLeft,
      dragging: false,
      prevUserSelect: document.body.style.userSelect,
      prevBodyCursor: document.body.style.cursor,
      prevScrollBehavior: container.style.scrollBehavior,
    };
  };

  const onMouseMove = (e) => {
    if (!state) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;

    if (!state.dragging) {
      // Si el movimiento inicial es claramente vertical, cancelar para no interferir
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > DRAG_THRESHOLD) {
        state = null;
        return;
      }
      if (Math.abs(dx) < DRAG_THRESHOLD) return;

      state.dragging = true;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      state.container.style.scrollBehavior = "auto";
    }

    e.preventDefault();
    state.container.scrollLeft = state.startScrollLeft - dx;
  };

  const onMouseUp = () => {
    if (!state) return;
    const wasDragging = state.dragging;
    if (wasDragging) {
      cleanupDragStyles();
      if (suppressClickTimer) clearTimeout(suppressClickTimer);
      window.addEventListener("click", blockNextClick, { capture: true, once: true });
      suppressClickTimer = setTimeout(() => {
        window.removeEventListener("click", blockNextClick, { capture: true });
        suppressClickTimer = null;
      }, 60);
    }
    state = null;
  };

  document.addEventListener("mousedown", onMouseDown, { passive: true });
  window.addEventListener("mousemove", onMouseMove, { passive: false });
  window.addEventListener("mouseup", onMouseUp, { passive: true });
  window.addEventListener("blur", onMouseUp);

  return () => {
    if (suppressClickTimer) clearTimeout(suppressClickTimer);
    if (state?.dragging) cleanupDragStyles();
    state = null;
    document.removeEventListener("mousedown", onMouseDown);
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
    window.removeEventListener("blur", onMouseUp);
    window.removeEventListener("click", blockNextClick, { capture: true });
  };
}

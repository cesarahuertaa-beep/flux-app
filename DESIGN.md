# FLUX Design System (`DESIGN.md`)

**Platform:** FLUX Sport Supplements — Multi-platform Web / PWA (`dist/`), Android Native (`Capacitor v8.5.1`), Desktop (`Electron v44.2.0` legacy/optional)
**Active Baseline Version:** `1.6.0` (`versionCode 10600`)
**Primary Design Principle:** **Dual-Viewport Precision + Zero Feature Loss.** Every view must feel purpose-built for both desktop (`>= 768px`, multi-column workspace ergonomics) and mobile (`< 768px`, thumb-friendly native precision) without ever hiding, deleting, or breaking existing clinical, nutrition, workout, commercial, or admin workflows.

---

## 1. Visual Personality & Atmosphere

- **Clinical-Athletic Light Workspace:** Clean, calm, high-contrast light surface system designed for long nutrition consultations on desktop and fast gym/kitchen check-ins on mobile.
- **No Unrequested Dark Shifts:** Core application surfaces stay crisp and bright (`#F7F9FC` canvas over pure `#FFFFFF` cards).
- **Dynamic White-Label Primaries:** FLUX supports clinic/brand theming at runtime via `BrandContext.jsx`. Never hardcode static accent colors (`#1A6FD4` or `#56CCF2`) when a semantic brand CSS variable applies.

---

## 2. Color System & Brand Tokens

Defined in `src/index.css` and dynamically injected by `src/components/BrandContext.jsx`:

| Token / Role | Fallback Value | White-Label Runtime Override | Usage |
| :--- | :--- | :--- | :--- |
| `--background` | `#F7F9FC` | Static surface canvas | App shell background |
| `--card` / surface | `#FFFFFF` | Static elevated surface | Cards, sheets, dropdowns, sticky headers |
| `--foreground` | `#0B1929` | — | Primary headings, active metrics, strong text |
| `--muted` | `#F0F4FA` | — | Secondary pill backgrounds, subtle rows, tracks |
| `--muted-foreground` | `#6B7A8D` | — | Metadata, timestamps, axis subtitles, placeholders |
| `--border` | `#E2E8F0` | — | `1px` crisp hairlines, card strokes, dividers |
| `--brand-primary` | `#56CCF2` (`FLUX_DEFAULT` overrides to `#1A6FD4`) | Injects active clinic primary | Primary CTA, active nav highlight, selected pills |
| `--brand-primary-hover` | Computed dark shade | Injected by `BrandContext` | Hover / active states on primary CTAs |
| `--brand-primary-light` | Computed light tint | Injected by `BrandContext` | Soft selection fills, subtle badge backgrounds |
| `--brand-secondary` | `#E0F7FE` | Injected by `BrandContext` | Secondary highlights and subtle progress tints |

### Semantic Status & Action Rules
- **Neutral Action Menus (`⋮`):** Trigger buttons use neutral surfaces (`bg-white border-slate-200 text-slate-600`) rather than saturated colored pills unless directly embedded inside a selected pill. Destructive actions (`Borrar`, `Eliminar`) live inside overflow menus or explicit confirmation modals with red semantic styling — never loose next to primary editing triggers.
- **Compact Status Indicators:** In dense directories (`Directorio`, `Equipo`), prefer crisp avatar-corner status dots (`Activo` / `Inactivo` / `Suspendido`) over wide horizontal text badges so names and controls breathe on `390px` screens.

---

## 3. Typography & Numeric Precision

- **Headings (`h1`–`h6`):** `'DM Sans', sans-serif` — geometric clarity, tight tracking on KPI numerals and section headers.
- **Body & UI Controls:** `'Inter', sans-serif` — maximum legibility across clinical notes, SMAE equivalents, chat/CRM tables, and compact mobile lists.
- **Tabular / Technical Numbers (`.font-mono`):** `'JetBrains Mono', monospace` — weights, body fat %, kilocalories, 1RM records, macro grams (`g`), dates (`dd mmm`), and currency/commission figures should remain aligned and easy to scan.

---

## 4. Dual-Viewport Architecture (Desktop vs Mobile)

### Desktop (`md:` >= 768px) — Workspace Ergonomics
- **Navigation:** Collapsible persistent left sidebar (`220px` expanded / `64px` collapsed) with brand header, grouped navigation links, and anchored bottom user pill (quick access to `Perfil` / `Ajustes` / Role Switcher).
- **Spatial Strategy:** Avoid stretched single-column mobile stacks. Use balanced 2-column / 3-column master-detail layouts where appropriate (e.g., patient list + clinical editor, catalog + inspector drawer, split dashboard grid + telemetry rail), keeping max reading widths comfortable without dead white voids.
- **Desktop Accordions & Spacing:** Cards and accordions keep balanced padding (`md:first:pt-4 md:last:pb-4`), hover affordances, keyboard accessibility, and generous scannable tables without unnecessary mobile chrome.

### Mobile (`< 768px`) — Linear Visual Calm & Thumb-Zone Precision
- **Linear, Uncluttered Flow:** Mobile intentionally favors calm vertical linearity (`Spotify` / `Avena` / `Fitbod` / `Linear` simplicity) over heavy desktop KPI banners, redundant subtitles, or noisy multi-card walls (`hidden md:block` is used deliberately to keep desktop metrics from crowding `390px` screens).
- **Bottom Navigation Discipline:** Strictly **4 to 5 primary destinations max** in the fixed bottom bar — **never horizontal overflow or scrolling** inside the bottom bar.
- **No Double Headers:** Each screen owns one crisp unified header row (`42px` control baseline where actions/selectors align cleanly). Avoid stacking a page title bar, subtitle banner, filter bar, and action bar vertically before real content begins.
- **Popovers & Overflow Menus:** Anchor with `right-0 md:left-0` (or viewport-clamped portals) so menus never bleed past the `390px` right edge.
- **Pagination & Scroll Performance:** Large media galleries (`Progreso` photos) paginate at `24` items per page (`pageSize = 24`) to prevent WebView memory spikes.
- **Safe Area & Modal Shields:** Respect Android/iOS CSS containment rules in `src/index.css`:
  - `.fixed.inset-0` overlays are confined strictly between `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`.
  - Scrollable modal bodies inside `.flex-col` require `flex: 1 1 0%; min-height: 0;` alongside `.modal-safe-header` / `.modal-safe-footer` (`flex-shrink: 0`).

---

## 5. Core Component & Interaction Contracts

1. **`42px` Unified Control Baseline:** Segmented tabs, plan selector pills, primary search inputs, and inline header action buttons (`Expediente`, `Registrar`, `⋮`) align cleanly on a consistent height rhythm (`~40px–42px` touch targets, avoiding tiny misaligned `28px` buttons next to `44px` pills).
2. **Inline Sublists Over Nested Modals:** Secondary drill-downs (such as historical cycles inside a plan selector or quick plan metadata toggles) prefer inline expandable drawers/menus over stacking a modal on top of a modal.
3. **Zero Silent Overflow:** Horizontal pill strips (`flex-nowrap overflow-x-auto no-scrollbar`) are valid for secondary sub-tabs or macro day pills, never for primary bottom navigation or uncontrolled dropdowns.
4. **Capacitor Hardware Back Button (`useBackButton`):**
   - Defined in `src/lib/backButtonHandler.js`.
   - Every drawer, modal, dropdown menu, gallery lightbox, and subview **must** register `useBackButton(isActive && isOpen, onClose, priority)` so pressing Android Back closes the topmost layer first.
   - Inactive/hidden mounted tabs **must** pass `isActive && ...` so background tabs never hijack the Back key.
5. **Strict React Hook Order:** Never place a hook (`useState`, `useEffect`, `useMemo`, `useBackButton`) after a conditional `return` (guards against React error `#310`).

---

## 6. Global Redesign & Benchmarking Compass

Every upcoming screen optimization evaluates real-world benchmarks from world-class apps while keeping **100% of FLUX's current features intact**:

| App Benchmark | Pattern Adopted for FLUX | Primary FLUX Modules |
| :--- | :--- | :--- |
| **Spotify** | Role-tailored **Homepage** (`Inicio`): top-left user avatar pill (opening `Perfil` / `Ajustes` + instant Role Switcher), 2x2 / 2x3 quick-jump resume tiles, contextual "Today" feed, clean <=5-tab bottom bar | `AppLayout.jsx`, per-role Homepages (`cliente`, `nutriologo`, `staff`, `administrativo`, `superadmin`) |
| **Instagram** | Clean photo grid, edge-to-edge swipe lightbox, comparison sliders, zero mobile clutter around gallery chrome | `Progreso.jsx` (`Galería`), `ProgresoCliente.jsx` |
| **Avena** | Clinical clarity in Nutrition: macro & SMAE calorie/equivalent balance, fast patient plan timeline, clean food-swap UX, clear anthropometry comparisons | `ProgramarCliente.jsx`, `MiPlan` / Nutrition views |
| **WhatsApp** | High-density scannable directory/CRM rows: crisp avatar + corner status dot, instant filter chips, unobtrusive metadata | `Directorio`, `Clientes`, `GestionEquipo`, CRM views |
| **FitApp / Fitbod / Symmetri** | Live workout clarity: clear muscle map highlighting, 1RM & weekly volume KPIs, unobtrusive live rest timer, clean set logging cards | Routine player, `Progreso` (`Muscular`), exercise library |

---

## 7. Non-Negotiable Redesign Guardrails

- **Feature Parity First:** Before refactoring any page, inventory every interactive flow (modals, edits, exports, AI clinical summaries, offline queues, back navigation, role permissions) and verify every single capability survives in the new layout.
- **Play Store & Platform Store Compliance (`isNativePlayApp()`):** Native Android/iOS builds intentionally hide external pricing tiers, Stripe checkout triggers, external store buttons, and SPEI payment instructions (`MiMembresia.jsx`, `MiMembresiaCivil.jsx`, `UpgradeModal.jsx`, `UserProfile.jsx`, `PerfilNutriologo.jsx`), showing read-only status and multiplatform notices instead. **Never expose external payment flows inside native mobile layouts.**
- **Offline-First Integrity:** Never bypass `src/lib/supabase.js` helpers (`dbPeek`, `dbGet`, `dbGetFresh`, `updateQueryCache`, `invalidateCache`, `dbPost`/`dbPatch`/`dbDel`) or break Dexie persistence (`src/lib/offlineStore.js`).
- **Build & Sync Discipline:** Every `src/` edit verified with `npm run build` (`0` errors) and `npx cap sync android` before commit; never touch `public/version.json` prematurely prior to Play Store release approval.

---

## 8. Lenguaje Visual Oficial v2: Híbrido Minimal-Editorial + 12 Leyes UX

Para evitar el aspecto "Tailwind genérico" (exceso de bordes grises, tarjetas anidadas y muros de botones) sin perder ni una sola función clínica, comercial o deportiva, toda la interfaz sigue el sistema **Híbrido Minimal-Editorial** (calma estructural `M3/D1` + foco cromático adaptativo `M1/D2`) regido por las **12 Leyes UX**:

1. **Ley de Prägnanz (Simplicidad visual):** Superficies limpias (`#F7F9FC` lienzo + `#FFFFFF` bloques elevados con hairline `rgba(15, 23, 42, 0.08)` y sombra sutil `.flux-card`). Evitar tarjetas con borde dentro de tarjetas con borde y eliminar la *pill-itis* (metadatos secundarios en texto limpio separado por `·` o dots en avatar).
2. **Ley de Hick (Menos opciones simultáneas):** Reducir drásticamente la cantidad de botones visibles por zona usando el componente unificado `<ActionMenu />` (`⋮`).
3. **Ley de Tesler (Complejidad irreducible = Zero Feature Loss):** Ninguna función real se elimina; la complejidad clínica/administrativa se organiza en flujos por pasos, inspectores laterales en escritorio y listas contextuales `⋮`.
4. **Ley de Proximidad:** Agrupar controles que operan sobre el mismo objeto (sidebar agrupada por contexto, metadato junto al nombre, menú `⋮` pegado al elemento que controla).
5. **Efecto de Posición Serial:** En barra móvil fija (`<= 5` tabs), **`Inicio`** va primero y el acceso personal/secundario al final. Dentro de `<ActionMenu />` (`⋮`), la acción más frecuente va **primero** y las acciones destructivas (`Eliminar`, `Dar de baja`) van **al final en rojo** separadas por una línea fina.
6. **Ley de Fitts:** Botones y controles principales con altura cómoda (`>= 40–42px`, `.flux-touch`), tarjetas tocables completas para abrir detalles y menús contextuales presentados como **hoja inferior (bottom sheet)** en móvil (`< 640px`, zona del pulgar) y popover anclado en escritorio.
7. **Ley de Parkinson:** Atajos de 1 toque para tareas frecuentes (`Confirmar cita`, `WhatsApp`, `+250ml`, `Registrar serie`, `Aprobar`).
8. **Efecto Von Restorff (Un único punto focal):** Máximo **1 tarjeta focal de alto contraste** (`.flux-focal-card`) o **1 CTA primario** con `--brand-primary` por vista; los elementos secundarios permanecen sobrios para que lo importante resalte de inmediato.
9. **Principio de Pareto (80/20):** El 20% de acciones críticas diarias queda en primer plano visible; el 80% de acciones de gestión ocasional vive en `<ActionMenu />` (`⋮`) o `Ajustes`.
10. **Efecto Zeigarnik:** Mostrar avances abiertos claros (hidratación, comidas/series pendientes del día, citas por confirmar, recibos SPEI pendientes) que se limpian al completarse.
11. **Ley de Miller:** Máximo 5 destinos en barra móvil y 3–4 datos escaneables por fila en listas/tablas.
12. **Ley de Jakob:** Convenciones familiares: barra inferior nativa, avatar superior izquierdo en `Inicio` para Perfil/Switch, menú `⋮`, listas tipo WhatsApp y Back físico de Android (`useBackButton`).

### Regla de Presupuesto de Acciones (`1 + ⋮`)
- **Tarjetas, filas y listas:** `0` o máximo `1` botón visible directo (si toda la fila/tarjeta abre el detalle, omitir botón redundante `"Ver"`). Si existen `>= 2` acciones secundarias sobre el mismo elemento (`Editar`, `WhatsApp`, `Expediente`, `Histórico`, `Modo Atleta`, `Cambiar estado`, `Eliminar`), colapsarlas dentro de `<ActionMenu />` (`⋮`).
- **Cabeceras de pantalla/editor:** `1` único CTA principal + `1` botón `<ActionMenu />` (`⋮`) neutro para acciones de contexto.
- **Excepción única:** Decisiones binarias operativas inmediatas (`Aprobar` / `Rechazar` en inspectores, o `+250ml` / `+500ml` en hidratación).

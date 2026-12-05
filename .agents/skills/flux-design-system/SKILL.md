---
name: flux-design-system
description: Standards and implementation rules for the FLUX Design System across Web/PWA desktop and Capacitor Android mobile. Use before editing any JSX/CSS UI, building new pages, or running visual QA in FLUX.
---

# FLUX Design System Skill

Before building or modifying any FLUX UI component, read [DESIGN.md](../../../DESIGN.md) in the workspace root.

## 1. Visual Tokens (Never Hardcode Primary Colors)
- Use semantic CSS tokens from `src/index.css` injected by `src/components/BrandContext.jsx`:
  - `--background` (`#F7F9FC`), `--card` (`#FFFFFF`), `--foreground` (`#0B1929`)
  - `--muted` (`#F0F4FA`), `--muted-foreground` (`#6B7A8D`), `--border` (`#E2E8F0`)
  - `--brand-primary`, `--brand-primary-hover`, `--brand-primary-light`, `--brand-secondary`
- Fonts: `'DM Sans'` (headings), `'Inter'` (UI/body), `.font-mono` `'JetBrains Mono'` (KPIs, dates, macros, weights).
- Do not introduce dark mode unless explicitly requested by the user.

## 2. Dual-Viewport Optimization (`Desktop` vs `Mobile`)
- **Desktop (`md:` >= 768px):** Build true workspace layouts (master-detail split panes, multi-column grids, aligned table densities, `md:first:pt-4 md:last:pb-4` accordion spacing). Never ship a stretched 1-column mobile screen to desktop.
- **Mobile (`< 768px`):**
  - Keep bottom navigation to **4–5 primary tabs max** with zero horizontal scrolling.
  - One unified header per screen (`~42px` control height alignment); no stacked double headers.
  - Anchor dropdowns safely inside the `390px` viewport (`right-0 md:left-0`).
  - Use avatar corner status dots instead of wide horizontal text badges in compact lists.
  - Keep galleries paginated (`24` items/page) to avoid WebView memory pressure.

## 3. Navigation & Hook Safety
- Wrap modals, dropdowns, lightboxes, and subviews with `useBackButton(isActive && isOpen, onClose, priority)` from `src/lib/backButtonHandler.js`.
- Always gate hidden/background mounted views with `isActive` so inactive tabs never intercept Android hardware Back.
- Never place any React hook (`useState`, `useEffect`, `useMemo`, `useBackButton`) after an early conditional `return` (prevents React error `#310`).

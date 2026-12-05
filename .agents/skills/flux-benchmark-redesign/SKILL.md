---
name: flux-benchmark-redesign
description: End-to-end redesign workflow for FLUX screens using world-class benchmarks (Spotify, Instagram, Avena, WhatsApp, FitApp, Symmetri), Mobbin, StitchMCP, Chrome DevTools, and strict zero-feature-loss auditing.
---

# FLUX Benchmark Redesign Workflow

Use this workflow when planning or executing visual and UX upgrades across FLUX roles (`cliente`, `nutriologo`, `staff`, `administrativo`, `superadmin`) on **both Desktop and Mobile**.

## Mandatory Rule: Zero Feature Loss
Before proposing or writing UI changes:
1. Inventory **every interactive function** in the target component (buttons, modals, exports, filters, AI cards, role switching, subscriptions/commissions, edits, deletes, offline mutations).
2. Explicitly map where each function lives in the new Desktop and Mobile layouts. Moving a screen (e.g. `Perfil` + `Membresía` -> `Ajustes`, or top avatar pill -> Profile sheet) is encouraged; deleting or breaking any capability is forbidden.

## Tooling Pipeline
1. **Benchmark Research (Screenshots / Web / Mobbin):**
   - If the user provides screenshots or has a paid Mobbin plan connected (`mobbin_mobbin`), load `best-practices` + `search` (search `ios` for mobile + `web` for desktop, max 3 constraints) or use the `browser` subagent / curated screenshots.
   - Reference targets: **Spotify** (homepage & avatar sheet), **Instagram** (gallery/feed clarity), **Avena** (nutrition consultation & SMAE clarity), **WhatsApp** (compact avatar+dot lists), **FitApp / Fitbod / Symmetri** (live workout tracker, muscle balance, 1RM).
2. **Design System & Prototyping (StitchMCP):**
   - Generate or iterate screen layouts against FLUX's synced `DESIGN.md` project (`FLUX Sport System`, `projects/17871532079881381409`) before coding major structural changes when exploring alternatives.
3. **Implementation (`src/`):**
   - Implement dual-responsive React + Tailwind components cleanly (`DESIGN.md` tokens, `42px` control rhythm, neutral `⋮` overflow menus, `useBackButton`).
4. **Live Verification (`browser` subagent / Chrome DevTools & Android Build):**
   - Inspect live rendered UI at **mobile (`390x844`)** and **desktop (`1440x900`)** viewports.
   - Verify no horizontal overflow, no clipped dropdowns, clean console (no React `#310` or uncaught errors), and run `npm run build && npx cap sync android`.

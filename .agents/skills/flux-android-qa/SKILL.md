---
name: flux-android-qa
description: Verification, Capacitor sync, Play Store versioning rules, and Android/Web build QA checklist for FLUX. Use after any code edit in src/ or before building APK/AAB releases.
---

# FLUX Android & Build QA Skill

Follow `AGENTS.md` and these checks after any `src/` modification.

## 1. Obligatory Sync Pipeline
Whenever `src/` changes before a commit or push:
1. Run `cmd.exe /c "npm run build"` inside sandbox — must pass with **0 errors**.
2. Run `cmd.exe /c "npx cap sync android"` inside sandbox — copies fresh `dist/` into `android/app/src/main/assets/public`.

## 2. Pre-Commit & Mobile/Desktop Checklist
- **React Hook Integrity:** Zero hooks placed after early conditional returns (`#310` check).
- **Hardware Back Button (`useBackButton`):** All new modals/drawers/popovers/tabs obey priority layering and gate on `isActive && isOpen`.
- **Safe Areas & Modals:** `.fixed.inset-0` overlays stay confined within `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` (`src/index.css`); scrollable content inside flex modals uses `.overflow-y-auto` + `min-h-0`.
- **Desktop + Mobile Check:** Confirm no `md:` desktop layout looks stretched or broken, and no `< 768px` element overflows `390px` horizontally.

## 3. Versioning & Security Guardrails (`AGENTS.md`)
- **NEVER** modify `public/version.json` until Google Play Store has **approved and published** the release (otherwise `AppUpdater.jsx` prompts users for a version not yet live).
- Semantic version formula for `android/app/build.gradle`: `versionCode = MAJOR * 10000 + MINOR * 100 + PATCH` (`1.6.0` -> `10600`).
- **NEVER** commit, print, or expose `flux-upload-key.jks`, `android/keystore.properties`, or `.env*` secrets.
- **NEVER** run `electron:build` unless the user explicitly requests a Windows desktop build.

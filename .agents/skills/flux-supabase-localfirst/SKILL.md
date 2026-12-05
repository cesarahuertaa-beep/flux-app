---
name: flux-supabase-localfirst
description: Rules and patterns for reading, mutating, caching, and troubleshooting Supabase data and Dexie offline persistence in FLUX. Use before changing queries, caches, or Supabase schemas.
---

# FLUX Supabase & Local-First Skill

FLUX uses a strict **Local-First** architecture (`src/lib/supabase.js` + Dexie IndexedDB in `src/lib/offlineStore.js`, mirrored with native Android WorkManager).

## 1. Existing Data Helpers (`src/lib/supabase.js`)
Always reuse FLUX's sanctioned REST/cache helpers instead of writing raw `fetch` calls:
- `dbPeek(path)`: Instant synchronous/cache read for immediate render.
- `dbGet(path, onBgUpdate)`: Local-first read with background stale-while-revalidate refresh.
- `dbGetFresh(path)`: Forced network read when strict freshness is required.
- `dbPost` / `dbPatch` / `dbDel` / `dbUpsert`: Queued/offline-safe mutations that sync cleanly.
- `updateQueryCache(tablePrefix, updater)` & `invalidateCache(table, extraDetail)`: Immediate optimistic UI updates across views.

## 2. Protected Offline Tables (`src/lib/offlineStore.js`)
Core tables (`profiles`, `clientes`, `ciclos`, `nutricion`, `nutricion_dias`, `nutricion_progreso`, `comidas`, `rutinas`, `rutina_sesiones`, `ejercicios`, `biblioteca_ejercicios`) are marked in `PROTECTED_TABLES` (`MAX_CACHE_ENTRIES = 5000`). Do not bypass caching on these paths without strong reason, or offline gym/clinic workflows will degrade.

## 3. Supabase MCP & Security Guardrails
- Always load the installed `supabase` and `supabase-postgres-best-practices` plugin skills before writing Postgres SQL, RLS policies, migrations, or Edge Function edits.
- Never rely on editable `user_metadata` for authorization/RLS; ensure `UPDATE` policies include both `SELECT` visibility and `USING` + `WITH CHECK`.
- Any schema/query performance fix should be checked via `supabase_mcp` tools (`execute_sql`, `get_advisors`, `query_logs`).

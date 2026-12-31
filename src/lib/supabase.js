import { Capacitor } from "@capacitor/core";
import {
  loadAllCache,
  persistCacheKey,
  persistCacheBatchNow,
  clearCacheStore,
  addMutation,
  getMutations,
  removeMutation,
  countMutations,
  clearMutations,
  syncNativeFlushedMutations,
} from "./offlineStore";

const SUPA_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPA_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const DEFAULT_PUBLIC_APP_URL = (import.meta.env.VITE_PUBLIC_APP_URL || "https://flux-sport.com").replace(/\/+$/, "");

export const getPublicAppUrl = () => {
  if (typeof window !== "undefined") {
    const isNative = Capacitor.isNativePlatform();
    const host = window.location.hostname;
    const isLocalHost = host === "localhost" || host === "127.0.0.1";
    if (!isNative && (!isLocalHost || import.meta.env.DEV)) {
      return window.location.origin.replace(/\/+$/, "");
    }
  }
  return DEFAULT_PUBLIC_APP_URL;
};

// Token de autenticación — se activa al hacer login o se restaura desde localStorage
let _authToken = (typeof window !== "undefined" && localStorage.getItem("flux_token")) || null;
let _profileId = null;
let _onSessionExpired = null; // callback para redirigir al login
let _sessionExpireNotified = false;
let _isRefreshing = false;
let _refreshQueue = []; // promesas pendientes mientras se renueva el token

export const getValidToken = () => {
  if (_authToken) return _authToken;
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem("flux_token");
    if (saved) {
      _authToken = saved;
      return saved;
    }
  }
  return null;
};

/** Sincroniza credenciales y metadatos de sesión con el WorkManager nativo de Android */
export const syncNativeCredentials = () => {
  try {
    if (typeof window === "undefined" || !window.FluxNativeSync?.saveCredentials) return;
    const accessToken = _authToken || localStorage.getItem("flux_token") || "";
    const refreshToken = localStorage.getItem("flux_refresh_token") || "";
    const profileId = _profileId || localStorage.getItem("flux_profileId") || "";
    const role = localStorage.getItem("flux_role") || "";
    const clientId = localStorage.getItem("flux_client_id") || "";
    const snapRaw = localStorage.getItem("flux_session_snapshot");
    const multiRaw = localStorage.getItem("flux_multi_roles");
    let email = "";
    let nutriologoId = "";
    try {
      const snap = snapRaw ? JSON.parse(snapRaw) : null;
      email = snap?.data?.email || "";
      nutriologoId = snap?.data?.nutriologo_id || "";
    } catch { /* ignore */ }

    if (!accessToken && !refreshToken) return;

    window.FluxNativeSync.saveCredentials(
      JSON.stringify({
        supaUrl: SUPA_URL,
        supaKey: SUPA_KEY,
        accessToken,
        refreshToken,
        profileId,
        role,
        clientId,
        email,
        nutriologoId,
        multiRolesJson: multiRaw || "[]",
      })
    );
  } catch { /* ignore */ }
};

export const setAuthToken = (t) => {
  _authToken = t;
  if (t) {
    _sessionExpireNotified = false;
    localStorage.setItem("flux_token", t);
  } else {
    localStorage.removeItem("flux_token");
  }
  syncNativeCredentials();
};

/** Guardar refresh_token al hacer login */
export const saveRefreshToken = (rt) => {
  if (rt) localStorage.setItem("flux_refresh_token", rt);
  else localStorage.removeItem("flux_refresh_token");
  syncNativeCredentials();
};

const withTimeout = (ms) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, done: () => clearTimeout(timer) };
};

// Sincronizar _authToken entre pestañas del navegador cuando otra pestaña renueva la sesión
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === "flux_token" && e.newValue && e.newValue !== _authToken) {
      _authToken = e.newValue;
    }
  });
}

/** Renovar el access_token silenciosamente usando el refresh_token */
export const refreshSession = async () => {
  // 0. Verificar si otra pestaña del navegador ya renovó el access_token en localStorage
  try {
    if (typeof window !== "undefined") {
      const latestStored = localStorage.getItem("flux_token");
      if (latestStored && latestStored !== _authToken) {
        _authToken = latestStored;
        return true;
      }
    }
  } catch { /* ignore */ }

  // 1. Verificar si el WorkManager nativo ya renovó el token recientemente
  try {
    if (typeof window !== "undefined" && window.FluxNativeSync?.getRefreshedTokens) {
      const raw = window.FluxNativeSync.getRefreshedTokens();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.access_token && parsed.access_token !== _authToken) {
          setAuthToken(parsed.access_token);
          if (parsed.refresh_token) saveRefreshToken(parsed.refresh_token);
          return true;
        }
      }
    }
  } catch { /* ignore */ }

  const tokenBeforeRefresh = _authToken;
  const rt = localStorage.getItem("flux_refresh_token");
  if (!rt) {
    // Si hay token actual aunque sea viejo, en modo offline no cerrar la sesión
    return "OFFLINE";
  }
  const t = withTimeout(10000);
  try {
    const r = await fetch(`${SUPA_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: SUPA_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: rt }),
      signal: t.signal,
    });
    t.done();
    if (!r.ok) {
      // Errores de red, servidor (5xx), rate limit (429) o portales cautivos NUNCA deben cerrar sesión
      if (r.status >= 500 || r.status === 429 || r.status === 408) return "OFFLINE";
      const errBody = await r.json().catch(() => null);
      if (!errBody) return "OFFLINE"; // Portal cautivo devolvió HTML
      const errCode = String(errBody.error || errBody.error_code || errBody.msg || "").toLowerCase();
      if (errCode.includes("invalid_grant") || errCode.includes("refresh_token_not_found")) {
        // Verificar si otra pestaña del navegador renovó el token en paralelo mientras corríamos fetch
        try {
          if (typeof window !== "undefined") {
            const afterStored = localStorage.getItem("flux_token");
            if (afterStored && afterStored !== tokenBeforeRefresh) {
              _authToken = afterStored;
              return true;
            }
          }
        } catch { /* ignore */ }
        // Verificar por segunda vez si el WorkManager nativo rotó el refresh_token en paralelo
        try {
          if (typeof window !== "undefined" && window.FluxNativeSync?.getRefreshedTokens) {
            const raw = window.FluxNativeSync.getRefreshedTokens();
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed?.access_token) {
                setAuthToken(parsed.access_token);
                if (parsed.refresh_token) saveRefreshToken(parsed.refresh_token);
                return true;
              }
            }
          }
        } catch { /* ignore */ }
        return false;
      }
      return "OFFLINE";
    }
    const d = await r.json();
    if (!d?.access_token) return "OFFLINE";
    setAuthToken(d.access_token);
    if (d.refresh_token) saveRefreshToken(d.refresh_token);
    return true;
  } catch {
    t.done();
    return "OFFLINE";
  }
};

const refreshSessionLocked = async () => {
  if (!_isRefreshing) {
    _isRefreshing = true;
    try {
      const ok = await refreshSession();
      _refreshQueue.forEach((resolve) => resolve(ok));
      _refreshQueue = [];
      return ok;
    } finally {
      _isRefreshing = false;
    }
  }
  return new Promise((res) => _refreshQueue.push(res));
};

const hasStoredUserSession = () => {
  try {
    return typeof window !== "undefined" && Boolean(localStorage.getItem("flux_role"));
  } catch {
    return false;
  }
};

export const notifySessionExpired = (
  reason = "Tu sesión expiró porque iniciaste sesión en otro dispositivo o tu acceso fue renovado. Por favor inicia sesión nuevamente."
) => {
  _authToken = null;
  try {
    localStorage.removeItem("flux_token");
    localStorage.removeItem("flux_refresh_token");
  } catch { /* ignore */ }
  if (!_sessionExpireNotified && typeof _onSessionExpired === "function") {
    _sessionExpireNotified = true;
    try {
      _onSessionExpired(reason);
    } catch { /* ignore */ }
  }
};

export const ensureAuthenticatedToken = async () => {
  const existing = getValidToken();
  if (existing) return existing;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("OFFLINE");
  }

  let hasRt = false;
  try {
    hasRt = typeof window !== "undefined" && Boolean(localStorage.getItem("flux_refresh_token"));
  } catch { /* ignore */ }

  if (!hasRt) {
    if (hasStoredUserSession()) {
      notifySessionExpired();
      throw new Error("SESSION_EXPIRED");
    }
    return null;
  }

  const ok = await refreshSessionLocked();
  if (ok === true) {
    const refreshed = getValidToken();
    if (refreshed) return refreshed;
  }
  if (ok === false) {
    if (hasStoredUserSession()) {
      notifySessionExpired();
    }
    throw new Error("SESSION_EXPIRED");
  }
  throw new Error("OFFLINE");
};

export const getAuthToken = () => _authToken;

/** Restaurar token guardado (llamar al montar App) */
export const restoreSession = () => {
  try {
    if (typeof window !== "undefined" && window.FluxNativeSync?.getRefreshedTokens) {
      const raw = window.FluxNativeSync.getRefreshedTokens();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.access_token) {
          localStorage.setItem("flux_token", parsed.access_token);
        }
        if (parsed?.refresh_token) {
          localStorage.setItem("flux_refresh_token", parsed.refresh_token);
        }
      }
    }
  } catch { /* ignore */ }

  const saved = localStorage.getItem("flux_token");
  if (saved) {
    _authToken = saved;
    syncNativeCredentials();
    return saved;
  }
  return null;
};

// ── Caché de Consultas GET (Fuente Única de la Verdad Local-First) ─────────
const queryCache = new Map(); // path -> { data, timestamp, invalidated? }
let _isHydrated = false;
let _hydrationPromise = null;

const persistEntry = (path) => {
  const e = queryCache.get(path);
  persistCacheKey(path, e ? { data: e.data, timestamp: e.timestamp, invalidated: !!e.invalidated } : null);
};

const emitCacheUpdate = (path, table, data) => {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("flux:cache-updated", { detail: { path, table, data } }));
  } catch { /* ignore */ }
};

/** Aplica el cambio de forma optimista sobre la caché para que la UI lo vea al milisegundo */
const applyOptimistic = (method, path, body) => {
  const [table, query = ""] = path.split("?");
  const m = /(?:^|&)id=eq\.([^&]+)/.exec(query);
  if (!m || (method !== "PATCH" && method !== "DELETE")) return;
  const id = decodeURIComponent(m[1]);
  let patch = null;
  try { patch = typeof body === "string" ? JSON.parse(body) : body; } catch { /* ignore */ }
  for (const [key, entry] of queryCache.entries()) {
    if (key.split("?")[0] !== table || !Array.isArray(entry.data)) continue;
    entry.data = method === "DELETE"
      ? entry.data.filter((r) => String(r?.id) !== id)
      : entry.data.map((r) => (String(r?.id) === id ? { ...r, ...patch } : r));
    persistEntry(key);
  }
};

/** Aplica un upsert (progreso, etc.) sobre las consultas guardadas: lo registrado se ve al instante */
const applyOptimisticUpsert = (path, rows) => {
  const [table, query = ""] = path.split("?");
  const oc = /(?:^|&)on_conflict=([^&]+)/.exec(query);
  const keys = oc ? decodeURIComponent(oc[1]).split(",") : ["id"];
  for (const [key, entry] of queryCache.entries()) {
    if (key.split("?")[0] !== table || !Array.isArray(entry.data)) continue;
    const kq = key.split("?")[1] || "";
    // Si la consulta en caché tiene un select= parcial que no incluye las llaves de conflicto, no insertar filas completas ahí
    const selMatch = /(?:^|&)select=([^&]+)/.exec(kq);
    if (selMatch) {
      const selCols = decodeURIComponent(selMatch[1]).split(",");
      if (!selCols.includes("*") && !keys.every((k) => selCols.includes(k))) continue;
    }
    const cm = /(?:^|&)cliente_id=eq\.([^&]+)/.exec(kq);
    const data = entry.data.slice();
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      if (cm && row.cliente_id != null && String(row.cliente_id) !== cm[1]) continue;
      const idx = keys.includes("id") && row.id == null
        ? -1
        : data.findIndex((r) => keys.every((k) => String(r?.[k] ?? "") === String(row?.[k] ?? "")));
      if (idx >= 0) data[idx] = { ...data[idx], ...row };
      else data.push(row);
    }
    entry.data = data;
    entry.timestamp = Date.now();
    entry.invalidated = false;
    persistEntry(key);
  }
};

/** Reaplica todas las mutaciones pendientes encima de queryCache para proteger ediciones offline ("Push antes de Pull") */
const reapplyPendingMutations = async (filterTable = null) => {
  try {
    const items = await getMutations();
    for (const m of items) {
      if (filterTable && m.table !== filterTable) continue;
      if (m.method === "PATCH" || m.method === "DELETE") {
        applyOptimistic(m.method, m.path, m.body);
      } else if (m.method === "POST" && (m.table === "progreso" || m.table === "nutricion_progreso" || m.table === "pasos_diarios")) {
        try {
          const b = JSON.parse(m.body);
          applyOptimisticUpsert(m.path, Array.isArray(b) ? b : [b]);
        } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
};

/** Incorpora en queryCache e IndexedDB cualquier caché descargada por el WorkManager nativo de Android */
const mergeNativeSyncedCache = async () => {
  try {
    if (typeof window === "undefined" || !window.FluxNativeSync?.getSyncedCache) return false;
    const raw = window.FluxNativeSync.getSyncedCache();
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return false;

    const batchToPersist = new Map();
    for (const [key, entry] of Object.entries(parsed)) {
      if (!entry || !Array.isArray(entry.data)) continue;
      const nativeTs = Number(entry.timestamp || 0);
      if (nativeTs <= 0) continue;
      const existing = queryCache.get(key);
      const existingTs = Number(existing?.timestamp || 0);
      if (!existing || nativeTs > existingTs) {
        const record = { data: entry.data, timestamp: nativeTs, invalidated: false };
        queryCache.set(key, record);
        batchToPersist.set(key, record);
      }
    }
    if (batchToPersist.size > 0) {
      await persistCacheBatchNow(batchToPersist);
      return true;
    }
  } catch (e) {
    console.warn("[FLUX native cache merge]", e?.message);
  }
  return false;
};

/** Cargar la caché persistida (se garantiza su resolución antes de cualquier dbGet) */
export const hydrateOfflineCache = () => {
  if (_hydrationPromise) return _hydrationPromise;
  const doHydrate = (async () => {
    try {
      // Limpieza del antiguo caché en localStorage (límite 5MB)
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("flux_query_cache")) localStorage.removeItem(key);
      });
    } catch { /* ignore */ }

    try {
      // 1. Sincronizar mutaciones ya subidas por el WorkManager nativo con la app cerrada
      await syncNativeFlushedMutations();

      // 2. Cargar toda la base de datos local desde IndexedDB
      const rows = await loadAllCache();
      rows.forEach((r) => {
        if (!queryCache.has(r.key)) {
          queryCache.set(r.key, {
            data: r.data,
            timestamp: r.timestamp || Date.now(),
            invalidated: !!r.invalidated,
          });
        }
      });

      // 3. Fusionar los datos más recientes descargados en segundo plano por el WorkManager nativo de Android
      await mergeNativeSyncedCache();

      // 4. Reaplicar cualquier mutación pendiente local encima para no perder ediciones hechas offline
      await reapplyPendingMutations();

      // 5. Al arrancar online, marcar tablas dinámicas como pendientes de revalidación pasiva:
      //    dbPeek sigue pintando en 0ms desde caché local, pero el primer dbGet consulta la nube
      //    en lugar de quedar atrapado 5 min con datos viejos de otra sesión/dispositivo.
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        markDynamicCacheForRefresh();
      }
    } catch (e) {
      console.warn("[FLUX hydrate]", e?.message);
    } finally {
      _isHydrated = true;
    }
  })();

  _hydrationPromise = Promise.race([
    doHydrate,
    new Promise((resolve) =>
      setTimeout(() => {
        _isHydrated = true;
        resolve();
      }, 1500)
    ),
  ]);
  return _hydrationPromise;
};

// Callback global invocado por Android cuando el WorkManager termina una sincronización o la app vuelve al primer plano
if (typeof window !== "undefined") {
  let _syncingNative = false;
  window.__onFluxNativeSync = async () => {
    if (_syncingNative) return;
    _syncingNative = true;
    try {
      await syncNativeFlushedMutations();
      const updated = await mergeNativeSyncedCache();
      await reapplyPendingMutations();
      if (updated) {
        emitCacheUpdate("*", "*", null);
      }
    } catch { /* ignore */ } finally {
      _syncingNative = false;
    }
  };
  window.addEventListener("flux:native-sync-complete", () => {
    window.__onFluxNativeSync?.();
  });
  let _lastHiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      _lastHiddenAt = Date.now();
    } else if (document.visibilityState === "visible") {
      if (_lastHiddenAt > 0 && Date.now() - _lastHiddenAt > 5000) {
        markDynamicCacheForRefresh();
      }
      window.__onFluxNativeSync?.();
    }
  });
  window.addEventListener("focus", () => {
    window.__onFluxNativeSync?.();
  });
}

const RELATED_TABLES = {
  ejercicios: ["ejercicios", "rutinas", "progreso"],
  rutinas: ["rutinas", "ejercicios", "progreso", "ciclos", "rutina_sesiones"],
  comidas: ["comidas", "nutricion_dias", "nutricion"],
  nutricion_dias: ["nutricion_dias", "comidas", "nutricion", "nutricion_progreso"],
  nutricion: ["nutricion", "nutricion_dias", "nutricion_progreso", "ciclos"],
  ciclos: ["ciclos", "rutinas", "nutricion", "nutricion_dias", "progreso", "nutricion_progreso", "metricas_progreso", "rutina_sesiones"],
  disponibilidad: ["disponibilidad", "citas"],
  citas: ["citas", "disponibilidad", "citas_ratings", "notificaciones"],
  citas_ratings: ["citas_ratings", "citas", "directorio_nutriologos_publicos"],
  profiles: ["profiles", "directorio_nutriologos_publicos"],
  clientes: ["clientes", "ciclos", "metricas_progreso", "progreso", "nutricion_progreso", "rutina_sesiones", "pasos_diarios"],
  expediente_clinico: ["clientes"],
  metricas_progreso: ["metricas_progreso", "clientes"],
  progreso: ["progreso"],
  rutina_sesiones: ["rutina_sesiones"],
  nutricion_progreso: ["nutricion_progreso"],
  pasos_diarios: ["pasos_diarios"],
  pagos_manuales: ["pagos_manuales", "profiles", "clientes", "comisiones"],
  solicitudes_profesionales: ["solicitudes_profesionales", "profiles"],
  productos: ["productos"],
  notificaciones: ["notificaciones"],
  "rpc/eliminar_paciente_definitivo": ["clientes", "profiles", "ciclos", "rutinas", "nutricion", "progreso", "metricas_progreso", "citas"],
  "rpc/eliminar_nutriologo_definitivo": ["profiles", "clientes", "citas", "disponibilidad", "recibos_pago"],
  "rpc/eliminar_colaborador_definitivo": ["profiles", "clientes"],
  "rpc/sincronizar_perfil_universal": ["profiles", "clientes"],
  "rpc/vincular_auth_pacientes": ["clientes"],
};

const DYNAMIC_SYNC_TABLES = new Set([
  "profiles",
  "clientes",
  "ciclos",
  "nutricion",
  "nutricion_dias",
  "comidas",
  "rutinas",
  "ejercicios",
  "rutina_sesiones",
  "progreso",
  "nutricion_progreso",
  "metricas_progreso",
  "pasos_diarios",
  "citas",
  "notificaciones",
  "recibos_pago",
  "recibos_pago_civil",
  "solicitudes_profesionales",
  "solicitudes_entrenamiento",
]);

/**
 * Marca en RAM las tablas dinámicas de usuario como pendientes de revalidación sin borrar su data
 * ni disparar re-renders innecesarios: dbPeek sigue entregando 0 ms, y el siguiente dbGet/refresh
 * valida contra Supabase y solo notifica a la UI si algo cambió en otro dispositivo.
 */
export const markDynamicCacheForRefresh = () => {
  for (const [key, entry] of queryCache.entries()) {
    const keyTable = key.split("?")[0];
    if (entry && DYNAMIC_SYNC_TABLES.has(keyTable)) {
      entry.invalidated = true;
    }
  }
};

/** Marca como obsoleta (NO borra): así el dato sigue disponible en 0 ms para dbPeek pero se refresca cuando se consulte. */
export const invalidateCache = (table, extraDetail = null) => {
  const targets = table ? (RELATED_TABLES[table] || [table]) : null;
  const targetClientId = extraDetail?.clienteId || extraDetail?.cliente_id || null;
  for (const [key, entry] of queryCache.entries()) {
    const keyTable = key.split("?")[0];
    if (!targets || targets.includes(keyTable)) {
      if (targetClientId && key.includes("cliente_id=eq.") && !key.includes(`cliente_id=eq.${targetClientId}`)) {
        continue;
      }
      entry.invalidated = true;
      persistEntry(key);
    }
  }
  emitCacheUpdate("*", table || "*", extraDetail);
};

// ── Canal en Tiempo Real Multi-Dispositivo (Supabase Realtime WebSocket + Broadcast) ──
let _rtSocket = null;
let _rtHeartbeatTimer = null;
let _rtReconnectTimer = null;
let _rtRef = 1;
let _rtJoined = false;
let _rtWasDisconnected = false;
const _clientInstanceId = Math.random().toString(36).slice(2, 10);

const handleRemoteTableChange = (table, payload = null) => {
  if (!table) return;
  if (payload?.sender === _clientInstanceId) return;

  // Aislar eventos remotos por cliente cuando la sesión activa es de paciente/atleta
  const rec = payload?.data?.record || payload?.record || payload?.new || payload;
  const remoteClientId = rec?.clienteId || rec?.cliente_id || null;
  if (remoteClientId && typeof window !== "undefined") {
    const myRole = localStorage.getItem("flux_role");
    const myClientId = localStorage.getItem("flux_client_id");
    if ((myRole === "cliente" || myRole === "civil") && myClientId && String(remoteClientId) !== String(myClientId)) {
      return;
    }
  }

  if (table === "expediente_clinico" && payload?.clienteId && typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent("flux:expediente-updated", {
          detail: { clienteId: payload.clienteId, remote: true },
        })
      );
    } catch { /* ignore */ }
  }
  invalidateCache(table, rec);
};

export const broadcastTableChange = (table, extra = {}) => {
  if (!table || typeof window === "undefined" || !SUPA_URL || !SUPA_KEY) return;
  const payload = { table, sender: _clientInstanceId, ts: Date.now(), ...extra };

  // 1. Envío inmediato por WebSocket si está conectado (evita duplicar llamada HTTP REST)
  if (_rtSocket && _rtSocket.readyState === WebSocket.OPEN && _rtJoined) {
    try {
      _rtSocket.send(
        JSON.stringify({
          topic: "realtime:flux_live_sync",
          event: "broadcast",
          payload: {
            type: "broadcast",
            event: "table_changed",
            payload,
          },
          ref: String(++_rtRef),
        })
      );
      return;
    } catch { /* ignore */ }
  }

  // 2. Respaldo por REST Broadcast SOLO si el WebSocket no está abierto
  try {
    fetch(`${SUPA_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${_authToken || SUPA_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            topic: "flux_live_sync",
            event: "table_changed",
            payload,
          },
        ],
      }),
    }).catch(() => {});
  } catch { /* ignore */ }
};

export const initRealtimeSync = () => {
  if (typeof window === "undefined" || !SUPA_URL || !SUPA_KEY) return;
  if (_rtSocket && (_rtSocket.readyState === WebSocket.OPEN || _rtSocket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    const wsBase = SUPA_URL.replace(/^http/, "ws");
    const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPA_KEY)}&vsn=1.0.0`;
    const ws = new WebSocket(wsUrl);
    _rtSocket = ws;
    _rtJoined = false;

    ws.onopen = () => {
      if (_rtSocket !== ws) return;
      try {
        ws.send(
          JSON.stringify({
            topic: "realtime:flux_live_sync",
            event: "phx_join",
            payload: {
              config: {
                broadcast: { ack: false, self: false },
                presence: { key: "" },
                postgres_changes: [{ event: "*", schema: "public" }],
              },
              access_token: _authToken || SUPA_KEY,
            },
            ref: String(++_rtRef),
          })
        );
        _rtJoined = true;
        if (_rtWasDisconnected) {
          _rtWasDisconnected = false;
          markDynamicCacheForRefresh();
          refreshStaleCache(15 * 60 * 1000, 16).catch(() => {});
        }
      } catch { /* ignore */ }

      if (_rtHeartbeatTimer) clearInterval(_rtHeartbeatTimer);
      _rtHeartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(
              JSON.stringify({
                topic: "phoenix",
                event: "heartbeat",
                payload: {},
                ref: String(++_rtRef),
              })
            );
          } catch { /* ignore */ }
        }
      }, 25000);
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (!msg || !msg.event) return;
        if (msg.event === "broadcast" && msg.payload?.event === "table_changed") {
          handleRemoteTableChange(msg.payload?.payload?.table, msg.payload?.payload);
        } else if (
          msg.event === "postgres_changes" ||
          msg.event === "INSERT" ||
          msg.event === "UPDATE" ||
          msg.event === "DELETE"
        ) {
          const tbl = msg.payload?.data?.table || msg.payload?.table;
          if (tbl) handleRemoteTableChange(tbl, msg.payload);
        }
      } catch { /* ignore */ }
    };

    const scheduleReconnect = () => {
      _rtWasDisconnected = true;
      if (_rtHeartbeatTimer) {
        clearInterval(_rtHeartbeatTimer);
        _rtHeartbeatTimer = null;
      }
      _rtJoined = false;
      if (_rtReconnectTimer) clearTimeout(_rtReconnectTimer);
      _rtReconnectTimer = setTimeout(() => {
        if (typeof navigator === "undefined" || navigator.onLine !== false) {
          initRealtimeSync();
        }
      }, 3000);
    };

    ws.onclose = scheduleReconnect;
    ws.onerror = () => {
      try { ws.close(); } catch { /* ignore */ }
    };
  } catch { /* ignore */ }
};

if (typeof window !== "undefined") {
  setTimeout(() => initRealtimeSync(), 200);
  window.addEventListener("online", () => initRealtimeSync());
}

/** Actualiza de forma síncrona las entradas en caché de una tabla para mantener UI optimista en 0ms */
export const updateQueryCache = (tablePrefix, updater) => {
  for (const [key, entry] of queryCache.entries()) {
    if (key.startsWith(tablePrefix) && entry && entry.data !== undefined) {
      const next = updater(entry.data, key);
      if (next !== undefined) {
        entry.data = next;
        entry.timestamp = Date.now();
        persistEntry(key);
      }
    }
  }
};

/** Borrar todo el contenido offline (SOLO al cerrar sesión explícitamente por el usuario) */
export const clearOfflineData = async () => {
  queryCache.clear();
  try {
    if (typeof window !== "undefined" && window.FluxNativeSync?.clearCredentials) {
      window.FluxNativeSync.clearCredentials();
    }
  } catch { /* ignore */ }
  await Promise.all([clearCacheStore(), clearMutations()]);
};

export const onSessionExpired = (cb) => { _onSessionExpired = cb; };

// Estado de red "conocido": se marca caído al primer fallo de fetch y se limpia al primer éxito.
let _netDown = false;
let _lastRetry = 0;
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { _netDown = false; });
  window.addEventListener("offline", () => { _netDown = true; });
}

const isOfflineNow = () => typeof navigator !== "undefined" && navigator.onLine === false;

// Tablas cuyo POST es seguro de encolar offline
const QUEUEABLE_POST = ["progreso", "nutricion_progreso", "pasos_diarios", "citas_ratings", "notificaciones", "metricas_progreso", "solicitudes_entrenamiento", "solicitudes_profesionales"];

const isQueueable = (method, table) => {
  if (table.startsWith("rpc/")) return false;
  if (method === "PATCH" || method === "DELETE") return true;
  if (method === "POST") return QUEUEABLE_POST.includes(table);
  return false;
};

const queueMutation = async (method, path, body, prefer) => {
  const table = path.split("?")[0];
  await addMutation({ method, path, body: body ?? null, prefer: prefer ?? null, table });
  applyOptimistic(method, path, body);
  if (method === "POST" && (table === "progreso" || table === "nutricion_progreso" || table === "pasos_diarios")) {
    try { const b = JSON.parse(body); applyOptimisticUpsert(path, Array.isArray(b) ? b : [b]); } catch { /* ignore */ }
  }
  invalidateCache(table);
};

// Deduplicación de peticiones GET simultáneas para evitar peticiones duplicadas al mismo endpoint
const _inflightGets = new Map();
// Ventana de frescura por defecto (5 minutos) mientras la tabla no haya sido invalidada por un cambio real
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
// Antirrebote para lecturas forzadas repetidas en el mismo instante (2.5 segundos)
const FORCE_DEDUP_MS = 2500;

// ── Función base de petición (Caché inteligente + Sincronización en vivo + Fallback Offline instantáneo) ──
const q = async (path, opts = {}, onBackgroundUpdate = null) => {
  if (!_isHydrated) {
    await hydrateOfflineCache();
  }

  const method = (opts.method || "GET").toUpperCase();
  const isGet = method === "GET";
  const table = path.split("?")[0];
  let returnedCache = false;

  const fetchNetwork = async () => {
    const { headers: extraHeaders, upsert, force, ...restOpts } = opts;

    // Si hay una sesión de usuario activa pero el access_token se perdió o fue limpiado,
    // intentar restaurarlo vía refresh_token antes de consultar con SUPA_KEY (evita respuestas RLS vacías como anon).
    if (!getValidToken() && hasStoredUserSession()) {
      try {
        await ensureAuthenticatedToken();
      } catch (sessionErr) {
        if (sessionErr?.message === "SESSION_EXPIRED") {
          throw sessionErr;
        }
        if (isGet) {
          const cached = queryCache.get(path);
          if (cached && !returnedCache) return cached.data;
        } else if (isQueueable(method, table)) {
          const fallbackPrefer = upsert ? "resolution=merge-duplicates,return=representation" : "return=representation";
          await queueMutation(method, path, restOpts.body, extraHeaders?.Prefer || fallbackPrefer);
          let echo = [];
          try { const b = restOpts.body ? JSON.parse(restOpts.body) : []; echo = Array.isArray(b) ? b : [b]; } catch { /* ignore */ }
          return method === "POST" ? echo : [];
        }
        if (returnedCache) return;
        throw new Error("OFFLINE");
      }
    }

    const prefer = upsert ? "resolution=merge-duplicates,return=representation" : "return=representation";
    const headers = {
      apikey: SUPA_KEY,
      Authorization: `Bearer ${_authToken || SUPA_KEY}`,
      "Content-Type": "application/json",
      Prefer: prefer,
      ...extraHeaders,
    };
    let r;
    const t = withTimeout(isGet ? (queryCache.has(path) ? 5000 : 12000) : 25000);
    try {
      if (isOfflineNow() || (_netDown && !isGet && isQueueable(method, table))) throw new Error("OFFLINE");
      r = await fetch(`${SUPA_URL}/rest/v1/${path}`, {
        headers,
        ...restOpts,
        signal: t.signal,
      });
      t.done();
      _netDown = false;
    } catch {
      t.done();
      _netDown = true;
      if (isGet) {
        const cached = queryCache.get(path);
        if (cached && !returnedCache) return cached.data;
      } else if (isQueueable(method, table)) {
        await queueMutation(method, path, restOpts.body, headers.Prefer);
        let echo = [];
        try { const b = restOpts.body ? JSON.parse(restOpts.body) : []; echo = Array.isArray(b) ? b : [b]; } catch { /* ignore */ }
        return method === "POST" ? echo : [];
      }
      if (returnedCache) return;
      throw new Error("OFFLINE");
    }

    // Interceptar 401 — renovar token de forma segura; si el refresh_token fue revocado online, cerrar sesión limpiamente en vez de degradar a anon
    if (r.status === 401 && _authToken) {
      const ok = await refreshSessionLocked();

      if (ok === false) {
        notifySessionExpired();
        throw new Error("SESSION_EXPIRED");
      }

      if (ok === "OFFLINE" || !ok) {
        if (returnedCache) return;
        if (isGet && queryCache.has(path)) return queryCache.get(path).data;
        if (!isGet && isQueueable(method, table)) {
          await queueMutation(method, path, restOpts.body, headers.Prefer);
          let echo = [];
          try { const b = restOpts.body ? JSON.parse(restOpts.body) : []; echo = Array.isArray(b) ? b : [b]; } catch { /* ignore */ }
          return method === "POST" ? echo : [];
        }
        throw new Error("OFFLINE");
      }
      return fetchNetwork();
    }

    if ((opts.headers?.Prefer?.includes("return=minimal") || headers.Prefer?.includes("return=minimal")) && r.ok) {
      if (!isGet) {
        if (method === "POST" && (table === "progreso" || table === "nutricion_progreso" || table === "pasos_diarios")) {
          // applyOptimisticUpsert ya inyectó las filas en queryCache con invalidated=false;
          // solo notificamos localmente (0 bytes de GET extra) y por WebSocket a otros dispositivos
          emitCacheUpdate("*", table, null);
        } else {
          invalidateCache(table);
        }
        broadcastTableChange(table);
      }
      return [];
    }
    if (!r.ok) {
      if (returnedCache) return;
      // En lectura, cualquier fallo HTTP devuelve el último dato bueno de la base local si existe
      if (isGet && queryCache.has(path)) return queryCache.get(path).data;
      const e = await r.text().catch(() => "Error de red");

      // Si el servidor dio timeout (57014 / 504) durante una mutación en progreso/entrenamiento, guardarla en cola offline local
      if (!isGet && isQueueable(method, table) && (e.includes("57014") || e.includes("statement timeout") || r.status === 504)) {
        await queueMutation(method, path, restOpts.body, headers.Prefer);
        let echo = [];
        try { const b = restOpts.body ? JSON.parse(restOpts.body) : []; echo = Array.isArray(b) ? b : [b]; } catch { /* ignore */ }
        return method === "POST" ? echo : [];
      }

      throw new Error(e);
    }

    let data;
    try {
      const txt = await r.text();
      data = txt ? JSON.parse(txt) : [];
    } catch {
      // Si un portal cautivo de Wi-Fi devuelve HTML en vez de JSON, tratar como OFFLINE y usar caché local
      _netDown = true;
      if (returnedCache) return;
      if (isGet && queryCache.has(path)) return queryCache.get(path).data;
      throw new Error("OFFLINE");
    }

    if (isGet) {
      const prevCached = queryCache.get(path);
      const prevJson = prevCached ? JSON.stringify(prevCached.data) : null;

      queryCache.set(path, { data, timestamp: Date.now(), invalidated: false });
      // Proteger cambios hechos en offline que aún estén en la cola de salida ("Push antes de Pull")
      await reapplyPendingMutations(table);

      const finalData = queryCache.get(path)?.data ?? data;
      const isDifferent = !prevCached || prevJson !== JSON.stringify(finalData);

      if (isDifferent || prevCached?.invalidated) persistEntry(path);

      if (onBackgroundUpdate && isDifferent) {
        onBackgroundUpdate(finalData);
      }
      if (prevCached && isDifferent) {
        emitCacheUpdate(path, table, finalData);
      }
      return finalData;
    }

    // Mutación (POST / PATCH / DELETE) completada en servidor: invalidar caché y notificar a otros dispositivos al instante
    invalidateCache(table);
    broadcastTableChange(table);
    return data;
  };

  if (isGet) {
    const cached = queryCache.get(path);
    // Si estamos sin internet, responder de inmediato desde la base de datos local
    if (isOfflineNow() && cached) {
      return cached.data;
    }
    const now = Date.now();
    const ageMs = cached ? now - (cached.timestamp || 0) : Infinity;

    // Si el dato en caché es válido (no fue invalidado por ningún cambio local o remoto),
    // no está vacío (un array vacío nunca debe bloquear la consulta de red) y está fresco dentro del TTL
    const isEmptyArray = Array.isArray(cached?.data) && cached.data.length === 0;
    if (cached && !cached.invalidated && !isEmptyArray) {
      const ttl = opts.force ? FORCE_DEDUP_MS : DEFAULT_CACHE_TTL_MS;
      if (ageMs < ttl) {
        if (onBackgroundUpdate) {
          try { onBackgroundUpdate(cached.data); } catch { /* ignore */ }
        }
        return cached.data;
      }
    }

    // Con internet disponible: si hay callback de fondo y caché previa, entregar adelanto en 0ms mientras refresca
    if (cached && !opts.force && onBackgroundUpdate) {
      try { onBackgroundUpdate(cached.data); } catch { /* ignore */ }
    }
    // Deduplicar lecturas concurrentes en vuelo al mismo endpoint
    if (_inflightGets.has(path)) {
      const p = _inflightGets.get(path);
      if (onBackgroundUpdate) {
        p.then((res) => { try { onBackgroundUpdate(res); } catch { /* ignore */ } }).catch(() => {});
      }
      return p;
    }
    const netPromise = fetchNetwork().finally(() => {
      _inflightGets.delete(path);
    });
    _inflightGets.set(path, netPromise);
    return netPromise;
  } else {
    // En mutaciones (PATCH / DELETE / Upsert de progreso), actualizar optimísticamente la caché local de inmediato
    if (method === "PATCH" || method === "DELETE") {
      applyOptimistic(method, path, opts.body);
    } else if (method === "POST" && (table === "progreso" || table === "nutricion_progreso" || table === "pasos_diarios")) {
      try {
        const b = typeof opts.body === "string" ? JSON.parse(opts.body) : opts.body;
        applyOptimisticUpsert(path, Array.isArray(b) ? b : [b]);
      } catch { /* ignore */ }
    }
    // Marcar entradas relacionadas como obsoletas (salvo progreso/nutricion_progreso/pasos_diarios que ya quedaron actualizadas en memoria)
    if (!(method === "POST" && (table === "progreso" || table === "nutricion_progreso" || table === "pasos_diarios"))) {
      const targets = table ? (RELATED_TABLES[table] || [table]) : null;
      for (const [key, entry] of queryCache.entries()) {
        const keyTable = key.split("?")[0];
        if (!targets || targets.includes(keyTable)) {
          entry.invalidated = true;
        }
      }
    }
  }

  return fetchNetwork();
};

// ── Normalizar llaves en inserciones masivas para evitar error PGRST102 ──
const normalizeBatchKeys = (data) => {
  if (!Array.isArray(data) || data.length <= 1) return data;
  const allKeys = new Set();
  for (const item of data) {
    if (item && typeof item === "object") {
      Object.keys(item).forEach((k) => allKeys.add(k));
    }
  }
  return data.map((item) => {
    if (!item || typeof item !== "object") return item;
    const normalized = {};
    for (const key of allKeys) {
      normalized[key] = item[key] !== undefined ? item[key] : null;
    }
    return normalized;
  });
};

// ── Operaciones de base de datos ──
/** Lectura 100% síncrona en 0 ms desde la memoria RAM (queryCache) para inicializar estados sin "Cargando..." */
export const dbPeek = (p) => {
  const entry = queryCache.get(p);
  return entry && entry.data !== undefined ? entry.data : null;
};
const stripApellidosFromPayload = (b) => {
  if (Array.isArray(b)) {
    return b.map((item) => {
      if (!item || typeof item !== "object" || !("apellidos" in item)) return item;
      const { apellidos: _omit, ...rest } = item;
      return rest;
    });
  }
  if (b && typeof b === "object" && "apellidos" in b) {
    const { apellidos: _omit, ...rest } = b;
    return rest;
  }
  return b;
};

const hasApellidosField = (b) =>
  Array.isArray(b)
    ? b.some((item) => item && typeof item === "object" && "apellidos" in item)
    : Boolean(b && typeof b === "object" && "apellidos" in b);

const isMissingApellidosColError = (err) => {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("apellidos") && (msg.includes("schema cache") || msg.includes("column") || msg.includes("pgrst204") || msg.includes("42703"));
};

export const dbGet = (p, onBgUpdate) => q(p, {}, onBgUpdate);
export const dbPost = async (p, b, opts = {}) => {
  try {
    return await q(p, { method: "POST", body: JSON.stringify(normalizeBatchKeys(b)), ...opts });
  } catch (err) {
    if (hasApellidosField(b) && isMissingApellidosColError(err)) {
      return await q(p, { method: "POST", body: JSON.stringify(normalizeBatchKeys(stripApellidosFromPayload(b))), ...opts });
    }
    throw err;
  }
};
export const dbPatch = async (p, b, opts = {}) => {
  try {
    return await q(p, { method: "PATCH", body: JSON.stringify(b), ...opts, headers: { Prefer: "return=minimal", ...(opts?.headers || {}) } });
  } catch (err) {
    if (hasApellidosField(b) && isMissingApellidosColError(err)) {
      return await q(p, { method: "PATCH", body: JSON.stringify(stripApellidosFromPayload(b)), ...opts, headers: { Prefer: "return=minimal", ...(opts?.headers || {}) } });
    }
    throw err;
  }
};
export const dbGetFresh = (p) => q(p, { force: true });
export const dbDel = (p, opts = {}) => q(p, { method: "DELETE", ...opts, headers: { Prefer: "return=minimal", ...(opts?.headers || {}) } });

export const dbUpsert = async (p, b, opts = {}) => {
  if (!_isHydrated) {
    await hydrateOfflineCache();
  }
  const normalizedBody = normalizeBatchKeys(b);
  const rows = Array.isArray(normalizedBody) ? normalizedBody : [normalizedBody];
  const table = p.split("?")[0];

  // Actualización Optimista Inmediata en la base local (tanto online como offline)
  applyOptimisticUpsert(p, rows);
  const targets = table ? (RELATED_TABLES[table] || [table]) : null;
  for (const [key, entry] of queryCache.entries()) {
    const keyTable = key.split("?")[0];
    if (!targets || targets.includes(keyTable)) {
      entry.invalidated = true;
    }
  }

  const prefer = opts?.headers?.Prefer || "resolution=merge-duplicates,return=representation";
  const body = JSON.stringify(normalizedBody);
  const queueIt = async () => {
    await addMutation({ method: "POST", path: p, body, prefer, table });
    invalidateCache(table);
    return rows;
  };
  if (isOfflineNow() || _netDown) return queueIt();
  let r;
  const t = withTimeout(25000);
  try {
    r = await fetch(`${SUPA_URL}/rest/v1/${p}`, {
      method: "POST",
      headers: {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${_authToken || SUPA_KEY}`,
        "Content-Type": "application/json",
        Prefer: prefer,
      },
      body,
      signal: t.signal,
    });
    t.done();
    _netDown = false;
  } catch {
    t.done();
    _netDown = true;
    return queueIt(); // Sin conexión: queda en cola para enviarse al recuperar señal
  }
  // Interceptar 401 en upsert — renovar token silenciosamente; si falla, encolar para no perder jamás el registro
  if (r.status === 401 && _authToken) {
    const ok = await refreshSessionLocked();
    if (ok !== true) return queueIt();
    return dbUpsert(p, normalizedBody, opts);
  }
  if (!r.ok) {
    if (r.status >= 500 || r.status === 408 || r.status === 429) return queueIt();
    const e = await r.text();
    throw new Error(e);
  }
  invalidateCache(table);
  broadcastTableChange(table);
  if (prefer.includes("return=minimal")) return [];
  const txt = await r.text();
  try {
    return txt ? JSON.parse(txt) : [];
  } catch {
    return queueIt();
  }
};

// ── Sincronización en segundo plano ("Push antes de Pull") ──
let _flushingPromise = null;

/** Envía a Supabase las escrituras guardadas sin internet (en estricto orden FIFO). */
export const flushMutations = async () => {
  if (!_isHydrated) await hydrateOfflineCache();
  if (isOfflineNow()) return 0;
  if (_flushingPromise) return _flushingPromise;

  _flushingPromise = (async () => {
    let sent = 0;
    const touched = new Set();
    try {
      const items = await getMutations();
      for (const m of items) {
        let r;
        const t = withTimeout(20000);
        try {
          const send = () =>
            fetch(`${SUPA_URL}/rest/v1/${m.path}`, {
              method: m.method,
              headers: {
                apikey: SUPA_KEY,
                Authorization: `Bearer ${_authToken || SUPA_KEY}`,
                "Content-Type": "application/json",
                ...(m.prefer ? { Prefer: m.prefer } : {}),
              },
              body: m.body ?? undefined,
              signal: t.signal,
            });
          r = await send();
          if (r.status === 401) {
            const ok = await refreshSessionLocked();
            if (ok !== true) {
              t.done();
              break; // sin sesión renovada o sin red: conservar en cola para reintentar luego
            }
            r = await send();
          }
          t.done();
        } catch {
          t.done();
          _netDown = true;
          break; // sin red: conservar en cola para reintentar luego
        }
        _netDown = false;
        if (r.status === 401 || r.status === 408 || r.status === 429 || r.status >= 500) break;
        if (!r.ok) console.warn("[FLUX offline] Mutación descartada:", r.status, m.method, m.path);
        await removeMutation(m.id);
        touched.add(m.table);
        sent++;
      }
    } finally {
      _flushingPromise = null;
    }
    if (sent) {
      touched.forEach((t) => {
        invalidateCache(t);
        broadcastTableChange(t);
      });
      try {
        window.dispatchEvent(new CustomEvent("flux:synced", { detail: { tables: [...touched] } }));
      } catch { /* ignore */ }
    }
    return sent;
  })();

  return _flushingPromise;
};

/** Refresca en segundo plano únicamente las consultas marcadas como modificadas (invalidated) o muy antiguas. */
export const refreshStaleCache = async (maxAgeMs = 15 * 60 * 1000, limit = 8) => {
  if (!_authToken || isOfflineNow()) return;
  if (_flushingPromise) await _flushingPromise;
  const effectiveMaxAge = Math.max(maxAgeMs, 10 * 60 * 1000);
  const now = Date.now();
  const getPriority = (k) => (k.startsWith("ciclos") ? 0 : k.startsWith("clientes") ? 1 : 2);
  const stale = [...queryCache.entries()]
    .filter(([k, v]) => {
      if (k.startsWith("rpc/")) return false;
      if (v.invalidated) return true;
      // Catálogos estáticos no necesitan refresco periódico por tiempo
      if (k.startsWith("biblioteca_ejercicios") || k.startsWith("smae_alimentos") || k.startsWith("biblioteca_platillos")) {
        return false;
      }
      return now - (v.timestamp || 0) > effectiveMaxAge;
    })
    .sort((a, b) => {
      if (a[1].invalidated !== b[1].invalidated) return a[1].invalidated ? -1 : 1;
      const pa = getPriority(a[0]);
      const pb = getPriority(b[0]);
      if (pa !== pb) return pa - pb;
      return a[1].timestamp - b[1].timestamp;
    })
    .slice(0, Math.min(limit, 20));
  for (const [path] of stale) {
    try {
      await q(path, { force: true });
    } catch {
      if (isOfflineNow() || _netDown) break;
    }
  }
};

export const getPendingMutations = countMutations;

const parseStorageError = (rawText, status) => {
  try {
    const parsed = JSON.parse(rawText);
    const code = parsed.code || parsed.error || "";
    const msg = parsed.message || "";
    if (status === 544 || code === "DatabaseTimeout" || msg.includes("timed out")) {
      return "El servidor tardó en responder. Por favor intenta subir la foto de nuevo.";
    }
    if (msg.includes("row-level security") || msg.includes("Unauthorized") || status === 403) {
      return "Permiso denegado al subir imagen. Por favor vuelve a intentarlo o verifica tu sesión.";
    }
    if (msg) return msg;
  } catch {}
  if (status === 544 || status === 504 || status === 502 || status === 503) {
    return "El servidor tardó en responder. Por favor intenta subir la foto de nuevo.";
  }
  return rawText || `Error al subir archivo (${status})`;
};

export const storageUpload = async (bucket, path, file, opts = {}) => {
  const maxAttempts = 3;
  let lastError = null;
  let useUpsert = Boolean(opts.upsert);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeout || 90000);
    const token = getValidToken();
    try {
      const isJsonConfig = String(path).endsWith(".json") || file?.type === "application/json";
      const headers = {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${token || SUPA_KEY}`,
        "Content-Type": file.type || (isJsonConfig ? "application/json" : "image/jpeg"),
        "Cache-Control": isJsonConfig ? "no-cache, max-age=0" : "public, max-age=31536000",
      };
      if (useUpsert) {
        headers["x-upsert"] = "true";
      }

      let r = await fetch(`${SUPA_URL}/storage/v1/object/${bucket}/${path}`, {
        method: "POST",
        headers,
        body: file,
        signal: controller.signal,
      });

      const hasRt = typeof window !== "undefined" && !!localStorage.getItem("flux_refresh_token");
      const isAuthIssue = r.status === 401;

      if (isAuthIssue && hasRt && attempt === 1) {
        clearTimeout(timer);
        const refreshed = await refreshSessionLocked();
        if (refreshed === true) {
          attempt--; // Retry with fresh token
          continue;
        }
      }

      clearTimeout(timer);

      if (r.ok) {
        return `${SUPA_URL}/storage/v1/object/public/${bucket}/${path}`;
      }

      const errText = await r.text();

      // Si el archivo ya existe y no habíamos enviado x-upsert, reintentar con x-upsert o sufijo único
      if (
        !useUpsert &&
        (r.status === 409 || errText.includes("Duplicate") || errText.includes("already exists") || errText.includes("KeyAlreadyExists"))
      ) {
        useUpsert = true;
        attempt--;
        continue;
      }

      // Si falla por RLS o por restricción de MIME type del bucket (ej: `index.json` en bucket de solo imágenes),
      // hacer fallback transparente al bucket público "logos" que cuenta con permisos abiertos completos.
      const isRlsOrMimeDenied =
        r.status === 403 ||
        r.status === 400 ||
        r.status === 415 ||
        errText.includes("row-level security") ||
        errText.includes("AccessDenied") ||
        errText.includes("Unauthorized") ||
        errText.toLowerCase().includes("mime") ||
        errText.toLowerCase().includes("content-type") ||
        errText.toLowerCase().includes("not supported");

      if (isRlsOrMimeDenied && bucket !== "logos") {
        const safePath = `${bucket}_${path.replace(/\//g, "_")}`;
        const fbRes = await fetch(`${SUPA_URL}/storage/v1/object/logos/${safePath}`, {
          method: "POST",
          headers: {
            apikey: SUPA_KEY,
            Authorization: `Bearer ${getValidToken() || SUPA_KEY}`,
            "Content-Type": file.type || (isJsonConfig ? "application/json" : "image/jpeg"),
            "x-upsert": "true",
          },
          body: file,
        });
        if (fbRes.ok) {
          return `${SUPA_URL}/storage/v1/object/public/logos/${safePath}`;
        }
      }

      const isTransient =
        r.status === 544 ||
        r.status === 502 ||
        r.status === 503 ||
        r.status === 504 ||
        r.status === 408 ||
        r.status === 429 ||
        errText.includes("DatabaseTimeout") ||
        errText.includes("timed out");

      if (isTransient && attempt < maxAttempts) {
        await new Promise((res) => setTimeout(res, 800 * attempt));
        continue;
      }

      throw new Error(parseStorageError(errText, r.status));
    } catch (e) {
      clearTimeout(timer);
      lastError = e;
      const isAbortOrNetwork =
        e.name === "AbortError" ||
        e.message?.includes("Failed to fetch") ||
        e.message?.includes("NetworkError") ||
        e.message?.includes("Load failed");
      if (isAbortOrNetwork && attempt < maxAttempts) {
        await new Promise((res) => setTimeout(res, 800 * attempt));
        continue;
      }
      if (e.name === "AbortError") {
        throw new Error("Tiempo de espera agotado al subir la foto. Verifica tu conexión e intenta de nuevo.");
      }
      throw e;
    }
  }

  throw lastError || new Error("No se pudo subir la foto.");
};

export const extractStorageBucketAndPath = (url) => {
  if (!url || typeof url !== "string") return null;
  const clean = url.split("?")[0].split("#")[0];
  const m = clean.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
  if (m && m[1] && m[2]) {
    try {
      return { bucket: decodeURIComponent(m[1]), path: decodeURIComponent(m[2]) };
    } catch {
      return { bucket: m[1], path: m[2] };
    }
  }
  for (const b of ["progress-photos", "logos", "comidas", "comprobantes", "ejercicios"]) {
    const marker = `${b}/`;
    const idx = clean.indexOf(marker);
    if (idx !== -1) {
      const rest = clean.slice(idx + marker.length).replace(/^\/+/, "");
      if (rest) {
        try {
          return { bucket: b, path: decodeURIComponent(rest) };
        } catch {
          return { bucket: b, path: rest };
        }
      }
    }
  }
  return null;
};

const fetchStorageWithAuthRetry = async (url, initBuilder) => {
  const token = getValidToken();
  let r = await fetch(url, initBuilder(token));
  const hasRt = typeof window !== "undefined" && !!localStorage.getItem("flux_refresh_token");
  if (r.status === 401 && hasRt) {
    const refreshed = await refreshSessionLocked();
    if (refreshed === true) {
      r = await fetch(url, initBuilder(getValidToken()));
    }
  }
  return r;
};

export const storageDelete = async (bucket, path) => {
  const cleanPath = String(path || "").split("?")[0].split("#")[0].replace(/^\/+/, "");
  if (!bucket || !cleanPath) return;
  const r = await fetchStorageWithAuthRetry(
    `${SUPA_URL}/storage/v1/object/${bucket}/${cleanPath}`,
    (token) => ({
      method: "DELETE",
      headers: { apikey: SUPA_KEY, Authorization: `Bearer ${token || SUPA_KEY}` },
    })
  );
  if (!r.ok && r.status !== 404) {
    const e = await r.text();
    throw new Error(e);
  }
};

export const storageListFolder = async (bucket, prefix, opts = {}) => {
  const body = {
    prefix: prefix ?? "",
    limit: opts.limit || 1000,
    offset: opts.offset || 0,
  };
  if (opts.search) body.search = opts.search;
  if (opts.sortBy) body.sortBy = opts.sortBy;

  const r = await fetchStorageWithAuthRetry(
    `${SUPA_URL}/storage/v1/object/list/${bucket}`,
    (token) => ({
      method: "POST",
      headers: {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${token || SUPA_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    })
  );
  if (!r.ok) return [];
  return await r.json();
};

export const storageRemoveMany = async (bucket, prefixes) => {
  const cleanPrefixes = (Array.isArray(prefixes) ? prefixes : [])
    .map((p) => String(p || "").split("?")[0].split("#")[0].replace(/^\/+/, ""))
    .filter(Boolean);
  if (!bucket || cleanPrefixes.length === 0) return;
  const r = await fetchStorageWithAuthRetry(
    `${SUPA_URL}/storage/v1/object/${bucket}`,
    (token) => ({
      method: "DELETE",
      headers: {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${token || SUPA_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefixes: cleanPrefixes }),
    })
  );
  if (!r.ok && r.status !== 404) {
    const e = await r.text();
    throw new Error(e);
  }
};

// ── Multi-tenancy: Profile del usuario logueado ──
export const setProfileId = (id) => {
  _profileId = id;
  if (id) localStorage.setItem("flux_profileId", id);
  else localStorage.removeItem("flux_profileId");
  syncNativeCredentials();
};
export const getProfileId = () => _profileId;

/** Restaurar profileId guardado */
export const restoreProfileId = () => {
  const saved = localStorage.getItem("flux_profileId");
  if (saved) {
    _profileId = saved;
    return saved;
  }
  return null;
};

// Obtener lista de nutriólogos (solo superadmin)
export const getNutriologos = () =>
  dbGet("profiles?role=eq.nutriologo&select=id,nombre,nombre_marca,email,telefono,color_primario,logo_url,activo&order=nombre.asc");

// Actualizar perfil (nombre, marca, color, rol)
export const updateProfile = (id, data) => dbPatch(`profiles?id=eq.${id}`, data);

// ── Autenticación ──
export const authSignIn = async (email, password) => {
  const r = await fetch(`${SUPA_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SUPA_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error_description || d.msg || "Error de autenticación");
  if (d.refresh_token) saveRefreshToken(d.refresh_token);
  return d;
};

export const authSignUp = async (email, password, nombre, extraMeta = {}) => {
  const redirectUrl = `${getPublicAppUrl()}/login`;

  const r = await fetch(`${SUPA_URL}/auth/v1/signup?redirect_to=${encodeURIComponent(redirectUrl)}`, {
    method: "POST",
    headers: { apikey: SUPA_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      data: { nombre, ...(extraMeta && typeof extraMeta === "object" ? extraMeta : {}) },
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.msg || d.error_description || d.message || "Error registrando cuenta");

  if (d.session) {
    if (d.session.refresh_token) saveRefreshToken(d.session.refresh_token);
    if (d.session.access_token) setAuthToken(d.session.access_token);
  }
  return d;
};

export const authResendSignUp = async (email) => {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!cleanEmail) throw new Error("Ingresa tu correo electrónico.");
  const redirectUrl = `${getPublicAppUrl()}/login`;

  const r = await fetch(`${SUPA_URL}/auth/v1/resend`, {
    method: "POST",
    headers: { apikey: SUPA_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "signup",
      email: cleanEmail,
      options: { email_redirect_to: redirectUrl },
    }),
  });
  if (!r.ok) {
    const errData = await r.json().catch(() => ({}));
    const rawMsg = errData.msg || errData.error_description || errData.message || "";
    if (
      r.status === 429 ||
      rawMsg.toLowerCase().includes("rate limit") ||
      rawMsg.toLowerCase().includes("security purposes")
    ) {
      throw new Error("Por seguridad, espera 60 segundos antes de reenviar otro correo de confirmación.");
    }
    throw new Error(rawMsg || "No se pudo reenviar el correo de confirmación.");
  }
  return true;
};

export const invokeEdgeFunction = async (functionName, body = {}, opts = {}) => {
  const { requireAuth = false, timeoutMs = 25000, _retried = false } = opts;

  if (isOfflineNow()) {
    throw new Error("Sin conexión a internet. Verifica tu señal e intenta de nuevo.");
  }

  let token = getValidToken();
  if (requireAuth && !token) {
    const ok = await refreshSessionLocked();
    if (ok === true) {
      token = getValidToken();
    } else if (ok === "OFFLINE") {
      throw new Error("No se pudo validar tu sesión por falta de conexión. Intenta de nuevo con internet.");
    } else {
      if (hasStoredUserSession()) notifySessionExpired();
      throw new Error("Tu sesión expiró. Vuelve a iniciar sesión para continuar.");
    }
  }

  const t = withTimeout(timeoutMs);
  let r;
  try {
    r = await fetch(`${SUPA_URL}/functions/v1/${functionName}`, {
      method: "POST",
      headers: {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${token || SUPA_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: t.signal,
    });
    t.done();
  } catch (err) {
    t.done();
    if (err?.name === "AbortError") {
      throw new Error("La solicitud tardó demasiado. Verifica tu conexión e intenta de nuevo.");
    }
    throw new Error("No se pudo conectar con el servidor. Verifica tu conexión a internet e intenta de nuevo.");
  }

  const data = await r.json().catch(() => ({}));
  const rawErrMsg = String(data.message || data.error || "");
  const isTokenExpired =
    r.status === 401 ||
    (r.status === 500 && /token inv[aá]lido|expirado|invalid jwt/i.test(rawErrMsg));

  if (isTokenExpired && !_retried) {
    const ok = await refreshSessionLocked();
    if (ok === true) {
      return invokeEdgeFunction(functionName, body, { ...opts, _retried: true });
    }
    if (ok === "OFFLINE") {
      throw new Error("No se pudo validar tu sesión por falta de conexión. Intenta de nuevo con internet.");
    }
    if (hasStoredUserSession()) notifySessionExpired();
    throw new Error("Tu sesión expiró (pudo haberse abierto en otro dispositivo). Vuelve a iniciar sesión para continuar.");
  }

  if (!r.ok) {
    throw new Error(rawErrMsg || `Error en función ${functionName} (${r.status})`);
  }
  return data;
};

export const authInvite = (email, extraData = {}) =>
  invokeEdgeFunction("invite-user", { email, ...extraData }, { requireAuth: true });

export const authResetPassword = async (email) => {
  const redirectUrl = `${getPublicAppUrl()}/login`;

  const r = await fetch(`${SUPA_URL}/auth/v1/recover`, {
    method: "POST",
    headers: { apikey: SUPA_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, redirect_to: redirectUrl }),
  });
  if (!r.ok) {
    const errData = await r.json().catch(() => ({}));
    const rawMsg = errData.msg || errData.error_description || errData.message || "";
    if (r.status === 429 || rawMsg.toLowerCase().includes("rate limit") || rawMsg.toLowerCase().includes("security purposes")) {
      throw new Error("Por seguridad, espera 60 segundos antes de solicitar otro enlace al mismo correo.");
    }
    throw new Error(rawMsg || "Error al enviar email de recuperación");
  }
};

export const authUpdatePassword = async (token, password) => {
  if (!token) {
    throw new Error("La sesión de recuperación expiró. Solicita un nuevo enlace con '¿Olvidaste tu contraseña?'.");
  }
  const r = await fetch(`${SUPA_URL}/auth/v1/user`, {
    method: "PUT",
    headers: { apikey: SUPA_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!r.ok) {
    const errData = await r.json().catch(() => ({}));
    const rawMsg = errData.msg || errData.error_description || errData.message || "";
    if (r.status === 401 || r.status === 403 || rawMsg.toLowerCase().includes("expired") || rawMsg.toLowerCase().includes("invalid")) {
      throw new Error("El enlace ya expiró. Por favor solicita uno nuevo en '¿Olvidaste tu contraseña?'.");
    }
    if (rawMsg.toLowerCase().includes("same_password") || rawMsg.toLowerCase().includes("different from the old")) {
      throw new Error("La nueva contraseña debe ser diferente a la anterior.");
    }
    throw new Error(rawMsg || "Error al actualizar contraseña");
  }
  return await r.json().catch(() => ({}));
};

export const authUpdateUserMetadata = async (metadata) => {
  const token = getAuthToken();
  if (!token) return null;
  try {
    const r = await fetch(`${SUPA_URL}/auth/v1/user`, {
      method: "PUT",
      headers: {
        apikey: SUPA_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ data: metadata }),
    });
    if (!r.ok) return null;
    return await r.json().catch(() => null);
  } catch {
    return null;
  }
};

export const authGetUserMetadata = async () => {
  const token = getAuthToken();
  if (!token) return null;
  try {
    const r = await fetch(`${SUPA_URL}/auth/v1/user`, {
      headers: { apikey: SUPA_KEY, Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const u = await r.json().catch(() => null);
    return u?.user_metadata || null;
  } catch {
    return null;
  }
};

export const captureAuthHashSynchronously = (isAppMode = false) => {
  if (typeof window === "undefined") return false;

  const rawHash = window.location.hash || "";
  const rawSearch = window.location.search || "";
  const combined = `${rawHash}&${rawSearch}`;

  const hasAuthCallback =
    combined.includes("access_token=") ||
    combined.includes("error_description=") ||
    combined.includes("error=access_denied") ||
    combined.includes("error=unauthorized_client") ||
    combined.includes("error_code=otp_expired");

  if (!hasAuthCallback) return false;

  const hashQuery = rawHash
    .replace(/^#\/[^#?]*[#?]?/, "")
    .replace(/^#/, "");
  const searchQuery = rawSearch.replace(/^\?/, "");
  const fullQuery = [hashQuery, searchQuery].filter(Boolean).join("&");
  const params = new URLSearchParams(fullQuery);

  const token = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  const type = params.get("type") || "recovery";
  const errorDesc = params.get("error_description");
  const errorCode = params.get("error_code");
  const errorType = params.get("error");

  setAuthToken(null);
  setProfileId(null);
  saveRefreshToken(null);
  localStorage.removeItem("flux_role");
  localStorage.removeItem("flux_client_id");
  localStorage.removeItem("flux_multi_roles");
  sessionStorage.removeItem("flux_atleta_data");
  sessionStorage.removeItem("flux_admin_tab");
  sessionStorage.removeItem("flux_cliente_tab");
  sessionStorage.removeItem("flux_programar_subtab");
  sessionStorage.removeItem("flux_programar_plan_action");
  sessionStorage.removeItem("flux_admin_selected_client");

  if (token) {
    let decodedEmail = "";
    try {
      const base64Url = token.split(".")[1];
      if (base64Url) {
        const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
        const jsonPayload = decodeURIComponent(
          atob(base64)
            .split("")
            .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
            .join("")
        );
        const payload = JSON.parse(jsonPayload);
        if (payload.email) decodedEmail = payload.email;
      }
    } catch { /* ignore */ }

    if (decodedEmail) {
      sessionStorage.setItem("flux_login_email", decodedEmail);
    }
    sessionStorage.removeItem("flux_pending_auth_error");

    if (type === "signup") {
      sessionStorage.removeItem("flux_pending_auth_token");
      sessionStorage.removeItem("flux_pending_auth_type");
      sessionStorage.setItem(
        "flux_pending_auth_info",
        "¡Correo confirmado exitosamente! Ya puedes iniciar sesión con tu contraseña."
      );
      sessionStorage.setItem("flux_login_mode", "login");
    } else {
      sessionStorage.setItem("flux_pending_auth_token", token);
      sessionStorage.setItem("flux_pending_auth_type", type);
      if (refreshToken) {
        sessionStorage.setItem("flux_pending_auth_refresh", refreshToken);
      }
      sessionStorage.removeItem("flux_pending_auth_info");
      sessionStorage.setItem("flux_login_mode", "set_password");
    }
  } else if (errorDesc || errorCode || errorType) {
    sessionStorage.removeItem("flux_pending_auth_token");
    sessionStorage.removeItem("flux_pending_auth_type");
    sessionStorage.removeItem("flux_pending_auth_info");
    sessionStorage.setItem(
      "flux_pending_auth_error",
      "Este enlace ya expiró o ya fue utilizado (recuerda que los enlaces de correo son de un solo uso). Ingresa tu correo abajo para enviarte un enlace nuevo."
    );
    sessionStorage.setItem("flux_login_mode", "reset");
  }

  try {
    if (isAppMode) {
      window.history.replaceState(null, "", window.location.pathname + "#/login");
    } else {
      window.history.replaceState(null, "", "/login");
    }
  } catch { /* ignore */ }

  return true;
};

export const dbPostMinimal = (p, b) => dbPost(p, b, { headers: { Prefer: "return=minimal" } });

/** Sincroniza datos personales universales en todas las identidades del usuario */
export const syncPersonalData = async (email, data) => {
  const cleanEmail = (email || "").trim();
  if (!cleanEmail) return;
  const encodedEmail = encodeURIComponent(cleanEmail);

  const profileFields = ["nombre", "apellidos", "telefono", "email", "avatar_url", "firma_url", "fecha_nacimiento", "genero", "pais", "estado_provincia"];
  const clienteFields = ["nombre", "apellidos", "telefono", "email", "avatar_url", "fecha_nacimiento", "genero", "pais", "estado_provincia", "objetivo"];

  const dataForProfile = {};
  const dataForCliente = {};

  const sanitizedData = { ...data };
  if (sanitizedData.fecha_nacimiento === "") {
    sanitizedData.fecha_nacimiento = null;
  }

  Object.keys(sanitizedData).forEach((k) => {
    if (profileFields.includes(k)) dataForProfile[k] = sanitizedData[k];
    if (clienteFields.includes(k)) dataForCliente[k] = sanitizedData[k];
  });

  // 1. Intentar sincronización atómica universal en Postgres (SECURITY DEFINER, actualiza profiles y todos los clientes asociados)
  try {
    await dbPost("rpc/sincronizar_perfil_universal", {
      p_email: cleanEmail,
      p_nombre: sanitizedData.nombre !== undefined ? sanitizedData.nombre : null,
      p_telefono: sanitizedData.telefono !== undefined ? sanitizedData.telefono : null,
      p_avatar_url: sanitizedData.avatar_url !== undefined ? sanitizedData.avatar_url : null,
      p_fecha_nacimiento: sanitizedData.fecha_nacimiento !== undefined ? sanitizedData.fecha_nacimiento : null,
      p_genero: sanitizedData.genero !== undefined ? sanitizedData.genero : null,
      p_pais: sanitizedData.pais !== undefined ? sanitizedData.pais : null,
      p_estado_provincia: sanitizedData.estado_provincia !== undefined ? sanitizedData.estado_provincia : null
    });
    if (sanitizedData.apellidos !== undefined) {
      await Promise.all([
        dbPatch(`profiles?email=ilike.${encodedEmail}`, { apellidos: sanitizedData.apellidos }).catch(() => {}),
        dbPatch(`clientes?email=ilike.${encodedEmail}`, { apellidos: sanitizedData.apellidos }).catch(() => {})
      ]);
    }
    invalidateCache("profiles");
    invalidateCache("clientes");
    return;
  } catch {
    // Si la función RPC aún no está creada en la BD o falla la conexión directa al RPC, fallback inmediato a dbPatch
  }

  const promises = [];
  try {
    const [profs, clis] = await Promise.all([
      dbGetFresh(`profiles?email=ilike.${encodedEmail}&select=id`).catch(() => []),
      dbGetFresh(`clientes?email=ilike.${encodedEmail}&select=id`).catch(() => [])
    ]);
    (profs || []).forEach(p => {
      if (p?.id && Object.keys(dataForProfile).length > 0) {
        promises.push(dbPatch(`profiles?id=eq.${p.id}`, dataForProfile).catch(() => {}));
      }
    });
    (clis || []).forEach(c => {
      if (c?.id && Object.keys(dataForCliente).length > 0) {
        promises.push(dbPatch(`clientes?id=eq.${c.id}`, dataForCliente).catch(() => {}));
      }
    });
  } catch {}

  if (Object.keys(dataForProfile).length > 0) {
    promises.push(dbPatch(`profiles?email=ilike.${encodedEmail}`, dataForProfile).catch(() => {}));
  }
  if (Object.keys(dataForCliente).length > 0) {
    promises.push(dbPatch(`clientes?email=ilike.${encodedEmail}`, dataForCliente).catch(() => {}));
  }

  await Promise.all(promises);
  invalidateCache("profiles");
  invalidateCache("clientes");
};

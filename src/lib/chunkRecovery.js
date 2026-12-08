import { lazy } from "react";
import { Capacitor } from "@capacitor/core";
import { hasNewServerVersion } from "./versionWatcher";

const CHUNK_RETRY_AT_KEY = "flux_chunk_retry";
const CHUNK_RETRY_COUNT_KEY = "flux_chunk_retry_count";
const RETRY_WINDOW_MS = 20000;

/** Indica si el error corresponde a la carga fallida de un chunk JS/CSS dinámico. */
export function isChunkLoadError(err) {
  if (!err) return false;
  const msg = String(err?.message || err || "");
  return (
    err?.name === "ChunkLoadError" ||
    msg.includes("Failed to fetch dynamically imported module") ||
    msg.includes("dynamically imported module") ||
    msg.includes("Importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("Unable to preload CSS") ||
    msg.includes("Expected a JavaScript") ||
    msg.includes("vite:preloadError")
  );
}

/** Limpia Service Workers y cachés de código (conservando flux-media-v1) antes de recargar. */
export async function clearCodeCachesAndSW() {
  if (typeof window === "undefined") return;
  try {
    const tasks = [];
    if (navigator.serviceWorker?.getRegistrations) {
      tasks.push(
        navigator.serviceWorker.getRegistrations().then((rs) =>
          Promise.all(rs.map((r) => r.unregister().catch(() => {})))
        )
      );
    }
    if (window.caches?.keys) {
      tasks.push(
        caches.keys().then((ks) =>
          Promise.all(
            ks
              .filter((k) => k !== "flux-media-v1")
              .map((k) => caches.delete(k).catch(() => {}))
          )
        )
      );
    }
    if (tasks.length > 0) {
      await Promise.race([Promise.allSettled(tasks), new Promise((r) => setTimeout(r, 700))]);
    }
  } catch { /* ignore */ }
}

/** Recarga la aplicación saltándose cachés obsoletas de HTML/SW sin tocar sesión ni caché multimedia. */
export async function reloadWithCacheBust({ preserveRetryState = false } = {}) {
  if (typeof window === "undefined") return;
  if (!preserveRetryState) {
    try {
      sessionStorage.removeItem(CHUNK_RETRY_AT_KEY);
      sessionStorage.removeItem(CHUNK_RETRY_COUNT_KEY);
    } catch { /* ignore */ }
  }

  await clearCodeCachesAndSW();

  if (
    Capacitor.isNativePlatform() ||
    window.location.protocol === "file:" ||
    window.location.protocol === "app:"
  ) {
    window.location.reload();
    return;
  }

  // Forzar revalidación del documento en caché HTTP del navegador móvil antes de reemplazar la URL
  try {
    await Promise.race([
      fetch(window.location.pathname || "/index.html", { cache: "reload" }),
      new Promise((r) => setTimeout(r, 500)),
    ]);
  } catch { /* ignore */ }

  try {
    const url = new URL(window.location.href);
    url.searchParams.set("_cb", String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

let activeRecoveryPromise = null;

/** Autorecupera fallos de carga de chunks recargando si hay versión nueva o dentro del límite de reintentos. */
export async function tryAutoRecoverChunk(err) {
  if (!isChunkLoadError(err)) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  if (activeRecoveryPromise) return activeRecoveryPromise;

  activeRecoveryPromise = (async () => {
    try {
      const now = Date.now();
      const last = Number(sessionStorage.getItem(CHUNK_RETRY_AT_KEY) || 0);
      const prevCount =
        now - last < RETRY_WINDOW_MS
          ? Number(sessionStorage.getItem(CHUNK_RETRY_COUNT_KEY) || 0)
          : 0;

      if (prevCount >= 4) return false;

      const serverChanged = await hasNewServerVersion().catch(() => false);
      if (prevCount < 3 || serverChanged) {
        if (prevCount > 0 && !serverChanged) {
          await new Promise((r) => setTimeout(r, 700 * prevCount));
        }
        sessionStorage.setItem(CHUNK_RETRY_AT_KEY, String(Date.now()));
        sessionStorage.setItem(CHUNK_RETRY_COUNT_KEY, String(prevCount + 1));
        await reloadWithCacheBust({ preserveRetryState: true });
        return true;
      }
    } catch { /* ignore */ }
    return false;
  })();

  const result = await activeRecoveryPromise;
  if (!result) activeRecoveryPromise = null;
  return result;
}

/** Envuelve React.lazy con reintento breve de red y recarga automática ante despliegues nuevos. */
export function lazyWithRetry(importer) {
  return lazy(async () => {
    const loadModule = async () => {
      const mod = await importer();
      if (!mod || !mod.default) {
        const emptyErr = new Error("Failed to fetch dynamically imported module: empty module");
        emptyErr.name = "ChunkLoadError";
        throw emptyErr;
      }
      return mod;
    };

    try {
      return await loadModule();
    } catch (firstErr) {
      if (isChunkLoadError(firstErr) && (typeof navigator === "undefined" || navigator.onLine !== false)) {
        const serverChanged = await hasNewServerVersion().catch(() => false);
        if (!serverChanged) {
          await new Promise((r) => setTimeout(r, 350));
          try {
            return await loadModule();
          } catch { /* continuar a autorecuperación */ }
        }
        const recovered = await tryAutoRecoverChunk(firstErr);
        if (recovered) return new Promise(() => {});
      }
      throw firstErr;
    }
  });
}

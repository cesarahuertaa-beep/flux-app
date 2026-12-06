import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { normalizeSexo } from "./bodyComposition";
import {
  DEFAULT_STEP_GOAL,
  normalizeStepGoal,
  getStepsPlatform,
  isNativeStepsAvailable,
  nativeStepsSupported,
  nativeStepsPermission,
  nativeStepsPermissionBlocked,
  openNativeAppSettings,
  requestNativeStepsPermission,
  startNativeSteps,
  nativeLiveStepsSupported,
  startNativeLiveSteps,
  stopNativeLiveSteps,
  refreshNativeSteps,
  setNativeStepsOwner,
  mergeNativeCloudHistory,
  getNativeHistory,
  getNativeEstimatedDays,
  fetchCloudSteps,
  syncStepsToCloud,
  mergeStepHistories,
  computeStepMetrics,
  classifySteps,
  averageSteps,
  computeStreak,
  toDateKey,
  fromDateKey,
  addDays,
} from "./steps";

const DAY_LABELS = ["DOM", "LUN", "MAR", "MIE", "JUE", "VIE", "SAB"];

const sameMap = (a, b) => {
  const ka = Object.keys(a || {});
  const kb = Object.keys(b || {});
  if (ka.length !== kb.length) return false;
  return ka.every((k) => (a || {})[k] === (b || {})[k]);
};

const nextSnapshot = (prev, ownerId, days, est = {}) =>
  prev && prev.ownerId === ownerId && sameMap(prev.days, days) && sameMap(prev.est, est)
    ? prev
    : { ownerId, days, est };

/** Hook compartido para sensor nativo de pasos, historial en nube (120d) y métricas NEAT. */
export function useStepsTracker({
  cliente,
  isActive = true,
  pollActive = isActive,
  autoRequestPermission = false,
  ultimoPeso = null,
  ultimaEstatura = null,
  sexoFallback = null,
  metaPasos = null,
  isSelfManaged = false,
}) {
  const clienteId = cliente?.id;
  const platform = useMemo(() => getStepsPlatform(), []);
  const native = isNativeStepsAvailable();

  const [supported, setSupported] = useState(() => (native ? nativeStepsSupported() : false));
  const [permission, setPermission] = useState(() => (native ? nativeStepsPermission() : false));
  const [permissionBlocked, setPermissionBlocked] = useState(() => (native ? nativeStepsPermissionBlocked() : false));
  const [nativeSnapshot, setNativeSnapshot] = useState(() => {
    if (!native || !clienteId) return { ownerId: null, days: {}, est: {} };
    setNativeStepsOwner(clienteId);
    return { ownerId: clienteId, days: getNativeHistory(), est: getNativeEstimatedDays() };
  });
  const [cloudSnapshot, setCloudSnapshot] = useState({ ownerId: null, days: {} });
  const [requesting, setRequesting] = useState(false);
  const [todayKey, setTodayKey] = useState(() => toDateKey());

  const pollRef = useRef(null);
  const autoRequestedRef = useRef(false);

  const nativeHistory = useMemo(
    () => (clienteId && nativeSnapshot.ownerId === clienteId ? nativeSnapshot.days : {}),
    [clienteId, nativeSnapshot]
  );
  const estimatedDays = useMemo(
    () => (clienteId && nativeSnapshot.ownerId === clienteId ? nativeSnapshot.est : {}),
    [clienteId, nativeSnapshot]
  );
  const cloudHistory = useMemo(
    () => (clienteId && cloudSnapshot.ownerId === clienteId ? cloudSnapshot.days : {}),
    [clienteId, cloudSnapshot]
  );

  const effectiveSelfManaged = Boolean(
    isSelfManaged ||
      !cliente?.nutriologo_id ||
      cliente?.objetivo === "Mi entrenamiento personal" ||
      (cliente?.auth_id && cliente?.nutriologo_id && String(cliente.auth_id) === String(cliente.nutriologo_id))
  );
  const hasSpecialist = Boolean(cliente?.nutriologo_id) && !effectiveSelfManaged;
  const specialistGoal = normalizeStepGoal(metaPasos);
  const goal = specialistGoal || DEFAULT_STEP_GOAL;

  const history = useMemo(() => mergeStepHistories(cloudHistory, nativeHistory), [cloudHistory, nativeHistory]);

  useEffect(() => {
    const checkDate = () => {
      const next = toDateKey();
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    checkDate();
    const timer = setInterval(checkDate, 30000);
    const onVis = () => {
      if (document.visibilityState === "visible") checkDate();
    };
    window.addEventListener("focus", checkDate);
    window.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", checkDate);
      window.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!clienteId) return undefined;
    if (native) {
      setNativeStepsOwner(clienteId);
    }
    const loadCloud = (forceFetch) => {
      fetchCloudSteps(clienteId, 120, { force: forceFetch }).then((h) => {
        if (!active) return;
        setCloudSnapshot((prev) => nextSnapshot(prev, clienteId, h));
        if (native) {
          if (h && Object.keys(h).length > 0) {
            mergeNativeCloudHistory(clienteId, h);
          }
          setNativeSnapshot((prev) =>
            nextSnapshot(prev, clienteId, getNativeHistory(), getNativeEstimatedDays())
          );
        }
      });
    };
    loadCloud(isActive);

    const onCacheOrSync = (e) => {
      const table = e?.detail?.table;
      if (table && table !== "pasos_diarios" && table !== "*") return;
      if (isActive) loadCloud(false);
    };
    window.addEventListener("flux:cache-updated", onCacheOrSync);
    window.addEventListener("flux:synced", onCacheOrSync);
    return () => {
      active = false;
      window.removeEventListener("flux:cache-updated", onCacheOrSync);
      window.removeEventListener("flux:synced", onCacheOrSync);
    };
  }, [clienteId, isActive, native]);

  useEffect(() => {
    if (!native || !supported || !permission || !clienteId) return undefined;
    startNativeSteps();
    const onUpdated = () => {
      setNativeSnapshot((prev) =>
        nextSnapshot(prev, clienteId, getNativeHistory(), getNativeEstimatedDays())
      );
    };
    window.addEventListener("flux:steps-updated", onUpdated);
    return () => window.removeEventListener("flux:steps-updated", onUpdated);
  }, [native, supported, permission, clienteId]);

  useEffect(() => {
    if (!native || !supported || !permission || !pollActive) return undefined;
    const hasLive = nativeLiveStepsSupported();
    if (hasLive) {
      startNativeLiveSteps();
    }
    refreshNativeSteps();
    const retryAfterGap = !hasLive
      ? setTimeout(() => {
          if (document.visibilityState === "visible") refreshNativeSteps();
        }, 5200)
      : null;
    const t = setInterval(
      () => {
        if (document.visibilityState === "visible") refreshNativeSteps();
      },
      hasLive ? 30000 : 8000
    );
    return () => {
      if (hasLive) stopNativeLiveSteps();
      if (retryAfterGap) clearTimeout(retryAfterGap);
      clearInterval(t);
    };
  }, [native, supported, permission, pollActive]);

  useEffect(() => {
    if (
      !native ||
      !permission ||
      !clienteId ||
      nativeSnapshot.ownerId !== clienteId ||
      cloudSnapshot.ownerId !== clienteId ||
      Object.keys(nativeHistory).length === 0
    ) {
      return undefined;
    }
    const t = setTimeout(() => syncStepsToCloud(clienteId, nativeHistory, cloudHistory), 1500);
    return () => clearTimeout(t);
  }, [native, permission, clienteId, nativeSnapshot.ownerId, cloudSnapshot.ownerId, nativeHistory, cloudHistory]);

  useEffect(() => () => pollRef.current && clearInterval(pollRef.current), []);

  useEffect(() => {
    if (!native) return undefined;
    const onPermResult = (e) => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      const granted = Boolean(e?.detail?.granted);
      const permanentlyDenied = Boolean(e?.detail?.permanentlyDenied);
      setRequesting(false);
      setPermission(granted);
      setPermissionBlocked(!granted && permanentlyDenied);
      if (granted && clienteId) {
        setNativeSnapshot((prev) =>
          nextSnapshot(prev, clienteId, getNativeHistory(), getNativeEstimatedDays())
        );
      }
    };
    const onPermSync = (e) => {
      const granted = Boolean(e?.detail?.granted);
      const blocked = Boolean(e?.detail?.blocked);
      if (typeof e?.detail?.supported === "boolean") {
        setSupported(e.detail.supported);
      } else {
        setSupported(nativeStepsSupported());
      }
      setRequesting(false);
      setPermission(granted);
      setPermissionBlocked(!granted && blocked);
      if (granted && clienteId) {
        setNativeSnapshot((prev) =>
          nextSnapshot(prev, clienteId, getNativeHistory(), getNativeEstimatedDays())
        );
      }
    };
    window.addEventListener("flux:steps-permission-result", onPermResult);
    window.addEventListener("flux:steps-permission-sync", onPermSync);
    return () => {
      window.removeEventListener("flux:steps-permission-result", onPermResult);
      window.removeEventListener("flux:steps-permission-sync", onPermSync);
    };
  }, [native, clienteId]);

  const handleRequestPermission = useCallback(() => {
    if (permissionBlocked) {
      openNativeAppSettings();
      return;
    }
    setRequesting(true);
    requestNativeStepsPermission();
    let tries = 0;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(() => {
      tries++;
      if (nativeStepsPermission()) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setPermission(true);
        setPermissionBlocked(false);
        setRequesting(false);
        if (clienteId) {
          setNativeSnapshot((prev) =>
            nextSnapshot(prev, clienteId, getNativeHistory(), getNativeEstimatedDays())
          );
        }
      } else if (tries >= 15) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setPermissionBlocked(nativeStepsPermissionBlocked());
        setRequesting(false);
      }
    }, 1000);
  }, [permissionBlocked, clienteId]);

  useEffect(() => {
    if (!autoRequestPermission || !pollActive || !native || !supported || permission || permissionBlocked || autoRequestedRef.current) {
      return;
    }
    autoRequestedRef.current = true;
    handleRequestPermission();
  }, [autoRequestPermission, pollActive, native, supported, permission, permissionBlocked, handleRequestPermission]);

  const todaySteps = history[todayKey] || 0;
  const sexo = normalizeSexo(cliente?.genero || cliente?.sexo || sexoFallback || "M");
  const metrics = computeStepMetrics({
    steps: todaySteps,
    pesoKg: ultimoPeso || cliente?.peso,
    estaturaCm: ultimaEstatura || cliente?.estatura,
    sexo,
  });

  const week = useMemo(() => {
    const out = [];
    const baseDate = fromDateKey(todayKey);
    for (let i = 6; i >= 0; i--) {
      const d = addDays(baseDate, -i);
      const key = toDateKey(d);
      out.push({
        key,
        label: DAY_LABELS[d.getDay()],
        steps: history[key] || 0,
        isToday: key === todayKey,
        isEstimated: Boolean(estimatedDays[key]),
      });
    }
    return out;
  }, [history, todayKey, estimatedDays]);

  const hasEstimatedInWeek = week.some((d) => d.isEstimated && d.steps > 0);
  const weekMax = Math.max(goal, ...week.map((d) => d.steps), 1);

  const { avg: avg7, daysWithData } = useMemo(() => {
    const closedStats = averageSteps(history, 7, false, todayKey);
    return closedStats.daysWithData > 0 ? closedStats : averageSteps(history, 7, true, todayKey);
  }, [history, todayKey]);

  const avgLevel = classifySteps(avg7);
  const streak = useMemo(() => computeStreak(history, goal, todayKey), [history, goal, todayKey]);
  const daysHitGoal = week.filter((d) => d.steps >= goal).length;
  const bestDay = useMemo(
    () =>
      Object.entries(history).reduce(
        (best, [k, v]) => (v > best.steps ? { key: k, steps: v } : best),
        { key: null, steps: 0 }
      ),
    [history]
  );

  const hasAnyData = useMemo(() => Object.values(history).some((v) => Number(v) > 0), [history]);
  const showTracking = native && supported && permission;

  return {
    native,
    platform,
    supported,
    permission,
    permissionBlocked,
    requesting,
    handleRequestPermission,
    history,
    estimatedDays,
    todayKey,
    todaySteps,
    goal,
    specialistGoal,
    hasSpecialist,
    effectiveSelfManaged,
    metrics,
    week,
    hasEstimatedInWeek,
    weekMax,
    avg7,
    daysWithData,
    avgLevel,
    streak,
    daysHitGoal,
    bestDay,
    hasAnyData,
    showTracking,
  };
}

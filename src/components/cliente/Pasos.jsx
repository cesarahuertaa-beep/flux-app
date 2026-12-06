import { useMemo } from "react";
import { Footprints, Flame, MapPin, Clock, Trophy, Smartphone, Check, Lock, Activity, TrendingUp } from "lucide-react";
import { STEP_LEVELS, toDateKey, fromDateKey, addDays } from "../../lib/steps";
import { useStepsTracker } from "../../lib/useStepsTracker";

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("es-MX");

function StepRing({ steps, goal }) {
  const size = 188;
  const stroke = 14;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = goal > 0 ? Math.min(1, steps / goal) : 0;
  const done = goal > 0 && steps >= goal;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEF2F7" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={done ? "#10B981" : "var(--brand-primary)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset 600ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {done ? (
          <Trophy className="w-5 h-5 text-emerald-500 mb-0.5" />
        ) : (
          <Footprints className="w-5 h-5 text-[var(--brand-primary)] mb-0.5" />
        )}
        <div className="text-[34px] leading-none font-black text-[#0B1929] font-['Rajdhani']">{fmt(steps)}</div>
        <div className="text-[11px] font-semibold text-[#6B7A8D] mt-1">de {fmt(goal)} pasos</div>
        <div className={`text-[11px] font-extrabold mt-0.5 ${done ? "text-emerald-600" : "text-[var(--brand-primary)]"}`}>
          {Math.round(pct * 100)}%
        </div>
      </div>
    </div>
  );
}

function StatTile({ icon, label, value, unit }) {
  return (
    <div className="px-2 py-1 sm:bg-[#F8FAFC] sm:border sm:border-[#E2E8F0] sm:rounded-xl sm:p-3 text-center">
      <div className="flex items-center justify-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#6B7A8D]">
        {icon}
        <span>{label}</span>
      </div>
      <div className="text-xl font-black text-[#0B1929] font-['Rajdhani'] mt-0.5">{value}</div>
      <div className="text-[10px] text-[#6B7A8D]">{unit}</div>
    </div>
  );
}

export default function Pasos({
  cliente,
  isActive = true,
  ultimoPeso = null,
  ultimaEstatura = null,
  sexoFallback = null,
  metaPasos = null,
  isSelfManaged = false,
  embedded = false,
}) {
  const {
    native,
    platform,
    supported,
    permission,
    permissionBlocked,
    requesting,
    handleRequestPermission,
    history,
    todayKey,
    todaySteps,
    goal,
    specialistGoal,
    hasSpecialist,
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
  } = useStepsTracker({
    cliente,
    isActive,
    pollActive: isActive,
    autoRequestPermission: true,
    ultimoPeso,
    ultimaEstatura,
    sexoFallback,
    metaPasos,
    isSelfManaged,
  });

  const calendar = useMemo(() => {
    const today = fromDateKey(todayKey);
    const dow = (today.getDay() + 6) % 7; // lunes=0
    const start = addDays(today, -(dow + 35));
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      const key = toDateKey(d);
      cells.push({
        key,
        day: d.getDate(),
        future: key > todayKey,
        steps: history[key] || 0,
        isToday: key === todayKey,
      });
    }
    return cells;
  }, [history, todayKey]);

  const cellStyle = (c) => {
    if (c.future) return { background: "transparent", border: "1px dashed #E2E8F0", color: "#CBD5E1" };
    if (c.steps >= goal) return { background: "#10B981", color: "#fff" };
    if (c.steps >= goal * 0.7) return { background: "color-mix(in srgb, var(--brand-primary) 55%, white)", color: "#0B1929" };
    if (c.steps > 0) return { background: "color-mix(in srgb, var(--brand-primary) 22%, white)", color: "#0B1929" };
    return { background: "#F1F5F9", color: "#94A3B8" };
  };

  return (
    <div className={embedded ? "flex flex-col w-full space-y-0 md:space-y-4" : "flex-1 flex flex-col bg-[#F7F9FC] min-h-full"}>
      {embedded ? (
        <div className="px-4 md:px-0 py-3 md:py-0 bg-white md:bg-transparent border-t md:border-t-0 border-b md:border-b-0 border-[#E2E8F0] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D]">
              Actividad diaria · NEAT
            </p>
            <p className="text-xs text-[#6B7A8D] truncate">
              {hasSpecialist && specialistGoal
                ? `Meta sugerida por tu especialista: ${fmt(goal)} pasos`
                : `Meta diaria sugerida: ${fmt(goal)} pasos`}
            </p>
          </div>
          {(showTracking || hasAnyData) && (
            <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-xl px-3 py-1.5 flex items-center gap-2 shrink-0">
              <Flame className="w-4 h-4 text-orange-500 shrink-0" />
              <div className="text-right">
                <p className="text-[9px] text-[#9A3412] font-mono font-semibold uppercase tracking-wider leading-none">
                  Racha
                </p>
                <p className="text-sm font-bold text-[#C2410C] font-mono leading-none mt-0.5 whitespace-nowrap">
                  {streak} <span className="text-[10px] font-sans font-semibold">{streak === 1 ? "día" : "días"}</span>
                </p>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="px-4 sm:px-6 md:px-8 py-3 md:pt-8 md:pb-6 bg-white border-b border-[#F0F4FA] shrink-0">
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <p className="hidden md:block text-[10px] font-mono tracking-widest text-[#6B7A8D] uppercase mb-1 whitespace-nowrap">
                Actividad Diaria • NEAT
              </p>
              <h1 className="text-lg md:text-2xl font-bold text-[#0B1929] whitespace-nowrap" style={{ fontFamily: "DM Sans" }}>
                Pasos y Actividad
              </h1>
              <p className="hidden md:block text-sm text-[#6B7A8D] mt-1">
                {hasSpecialist && specialistGoal
                  ? `Meta diaria sugerida por tu especialista: ${fmt(goal)} pasos · Cualquier paso extra sigue sumando`
                  : `Meta diaria sugerida: ${fmt(goal)} pasos · Tu movimiento cotidiano suma a tu gasto energético`}
              </p>
            </div>

            {(showTracking || hasAnyData) && (
              <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-xl px-3 py-1.5 sm:px-4 sm:py-2 flex items-center gap-2 shrink-0">
                <Flame className="w-4 h-4 sm:w-5 sm:h-5 text-orange-500 shrink-0" />
                <div className="text-right sm:text-left">
                  <p className="text-[9px] sm:text-[10px] text-[#9A3412] font-mono font-semibold uppercase tracking-wider leading-none">
                    Racha Activa
                  </p>
                  <p className="text-sm sm:text-lg font-bold text-[#C2410C] font-mono leading-none mt-0.5 whitespace-nowrap">
                    {streak} <span className="text-[10px] sm:text-xs font-sans font-semibold">{streak === 1 ? "día" : "días"}</span>
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Contenido Principal (Sin huecos ni bordes dobles en móvil, tarjetas espaciadas en escritorio) ── */}
      <div className={embedded ? "w-full space-y-0 md:space-y-4" : "px-0 md:px-8 py-0 md:py-6 pb-28 md:pb-8 max-w-5xl w-full mx-auto space-y-0 md:space-y-4"}>
        {/* Dispositivo sin sensor */}
        {native && !supported && (
          <div className="bg-amber-50 rounded-none md:rounded-2xl border-b md:border border-amber-200 px-4 py-3.5 text-xs text-amber-900 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Este dispositivo no cuenta con sensor de pasos, por lo que no es posible medir tu actividad diaria.</span>
          </div>
        )}

        {/* Permiso de actividad física pendiente en app nativa */}
        {native && supported && !permission && (
          <div className="bg-white rounded-none md:rounded-2xl border-b md:border border-[#E2E8F0] md:border-[var(--brand-primary)]/25 px-4 py-4 sm:p-5 shadow-none md:shadow-sm flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-sm font-bold text-[#0B1929]">
                {permissionBlocked ? "Permiso desactivado en tu dispositivo" : "Permiso de actividad física requerido"}
              </p>
              <p className="text-xs text-[#6B7A8D] mt-0.5 leading-relaxed">
                {permissionBlocked
                  ? `Para medir tus pasos diarios, habilita el permiso "${platform === "ios" ? "Movimiento y actividad física" : "Actividad física"}" dentro de los Ajustes de tu teléfono.`
                  : `Activa el permiso de "${platform === "ios" ? "Movimiento y actividad física" : "Actividad física"}" para comenzar a contar tus pasos diarios.`}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRequestPermission}
              disabled={requesting}
              className="px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 disabled:opacity-60 transition-opacity shadow-xs cursor-pointer shrink-0"
            >
              {permissionBlocked
                ? "Abrir Ajustes"
                : requesting
                ? "Esperando respuesta..."
                : "Activar contador"}
            </button>
          </div>
        )}

        {/* Anillo + métricas del día */}
        {(supported || hasAnyData || !native) && (
          <div className="bg-white rounded-none md:rounded-2xl border-b md:border border-[#E2E8F0] px-4 py-4 sm:p-6 shadow-none md:shadow-sm">
            <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-8">
              <StepRing steps={todaySteps} goal={goal} />
              <div className="flex-1 w-full space-y-3">
                {showTracking && todaySteps === 0 && (
                  <p className="text-[11px] text-[#6B7A8D] text-center sm:text-left">
                    Sensor activo: tu conteo diario avanzará automáticamente al caminar.
                  </p>
                )}
                <div className="grid grid-cols-3 divide-x divide-[#E2E8F0] sm:divide-x-0 sm:gap-2.5 pt-1 sm:pt-0">
                  <StatTile icon={<MapPin className="w-3 h-3" />} label="Distancia" value={metrics.km} unit="km" />
                  <StatTile icon={<Flame className="w-3 h-3" />} label="Activas" value={fmt(metrics.kcal)} unit="kcal" />
                  <StatTile icon={<Clock className="w-3 h-3" />} label="Tiempo" value={metrics.minutes} unit="min activos" />
                </div>
                {!native && platform !== "android" && (
                  <div className="pt-2.5 border-t border-[#F0F4FA] flex items-center justify-center sm:justify-start gap-1.5 text-[11px] text-[#6B7A8D]">
                    <Smartphone className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                    <span>Las versiones web y PWA muestran los pasos sincronizados desde la app móvil de FLUX.</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Gráfica semanal */}
        {(showTracking || hasAnyData || !native) && (
          <div className="bg-white rounded-none md:rounded-2xl border-b md:border border-[#E2E8F0] px-4 py-4 sm:p-5 shadow-none md:shadow-sm">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <h3 className="text-xs font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-[var(--brand-primary)]" /> Últimos 7 días
              </h3>
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[#6B7A8D]">
                <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                  <span className="w-3 border-t border-dashed border-emerald-500" />
                  <span>Meta {fmt(goal)}</span>
                </span>
                <span className="text-[#CBD5E1]">·</span>
                <span>{daysHitGoal}/7 cumplidos</span>
              </div>
            </div>

            {/* Fila superior: etiquetas de conteo separadas del área proporcional de barras */}
            <div className="flex justify-between gap-2 mb-1 h-4 items-end">
              {week.map((d) => (
                <div key={d.key} className="flex-1 text-center text-[9px] font-bold text-[#6B7A8D] truncate">
                  {d.steps > 0 ? `${d.isEstimated ? "~" : ""}${fmt(d.steps)}` : ""}
                </div>
              ))}
            </div>

            {/* Área proporcional 0..weekMax donde barra 100% coincide exacto con la línea de Meta */}
            <div className="relative h-32">
              <div
                className="absolute left-0 right-0 border-t border-dashed border-emerald-400/80 z-10 pointer-events-none"
                style={{ bottom: `${Math.min(100, (goal / weekMax) * 100)}%` }}
              />
              <div className="absolute inset-0 flex items-end justify-between gap-2">
                {week.map((d) => {
                  const h = Math.min(100, Math.max(d.steps > 0 ? 4 : 0, (d.steps / weekMax) * 100));
                  const hit = d.steps >= goal;
                  return (
                    <div key={d.key} className="flex-1 h-full flex items-end justify-center min-w-0">
                      <div
                        className="w-full max-w-[34px] rounded-t-lg transition-all"
                        style={{
                          height: `${h}%`,
                          background: hit ? "#10B981" : "var(--brand-primary)",
                          opacity: d.isToday ? 1 : 0.75,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-between gap-2 mt-1.5">
              {week.map((d) => (
                <div
                  key={d.key}
                  className={`flex-1 text-center text-[10px] font-bold ${d.isToday ? "text-[var(--brand-primary)]" : "text-[#94A3B8]"}`}
                >
                  {d.label}
                </div>
              ))}
            </div>

            {hasEstimatedInWeek && (
              <p className="text-[10px] text-[#6B7A8D] mt-2">
                ~ Días con reparto nocturno estimado cuando el teléfono estuvo en ahorro profundo de batería.
              </p>
            )}
          </div>
        )}

        {/* Resumen NEAT */}
        {(showTracking || hasAnyData || !native) && (
          <div className="bg-white rounded-none md:rounded-2xl border-b md:border border-[#E2E8F0] px-4 py-4 sm:p-5 shadow-none md:shadow-sm space-y-3">
            <h3 className="text-xs font-bold text-[#0B1929] uppercase tracking-wider flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--brand-primary)]" /> Tu nivel de actividad (NEAT)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-2.5">
              <StatTile icon={null} label="Promedio 7 días" value={avg7 > 0 ? fmt(avg7) : "—"} unit="pasos/día" />
              <div className="px-2 py-1 sm:bg-[#F8FAFC] sm:border sm:border-[#E2E8F0] sm:rounded-xl sm:p-3 text-center flex flex-col items-center justify-center">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7A8D]">Nivel</div>
                <span
                  className="mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold text-white"
                  style={{ background: avg7 > 0 ? avgLevel.color : "#CBD5E1" }}
                >
                  {avg7 > 0 ? avgLevel.label : "Sin datos"}
                </span>
              </div>
              <StatTile icon={null} label="Mejor día" value={bestDay.steps > 0 ? fmt(bestDay.steps) : "—"} unit="pasos" />
              <StatTile icon={null} label="Días medidos" value={daysWithData} unit="de los últimos 7" />
            </div>
            <div className="grid grid-cols-5 gap-1 pt-1">
              {STEP_LEVELS.map((l) => (
                <div key={l.id} className="text-center">
                  <div className="h-1.5 rounded-full" style={{ background: l.color, opacity: avg7 > 0 && avgLevel.id === l.id ? 1 : 0.35 }} />
                  <div className="text-[9px] font-bold text-[#6B7A8D] mt-1 leading-tight">{l.label}</div>
                  <div className="text-[9px] text-[#94A3B8] leading-tight">{l.short}</div>
                </div>
              ))}
            </div>
            {hasSpecialist && (
              <p className="hidden md:block text-[11px] text-[#6B7A8D] leading-relaxed">
                Tu especialista consulta este promedio al evaluar tu gasto energético para ajustar tus calorías de forma más precisa.
              </p>
            )}
          </div>
        )}

        {/* Calendario de constancia */}
        {(showTracking || hasAnyData || !native) && (
          <div className="bg-white rounded-none md:rounded-2xl border-b md:border border-[#E2E8F0] px-4 py-4 sm:p-5 shadow-none md:shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-bold text-[#0B1929] uppercase tracking-wider">Constancia (6 semanas)</h3>
              <div className="flex items-center gap-1.5 text-[9px] font-semibold text-[#6B7A8D]">
                <span className="w-2.5 h-2.5 rounded bg-[#F1F5F9] border border-[#E2E8F0]" /> Sin datos
                <span className="w-2.5 h-2.5 rounded" style={{ background: "color-mix(in srgb, var(--brand-primary) 22%, white)" }} /> Parcial
                <span className="w-2.5 h-2.5 rounded bg-emerald-500" /> Meta
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {["L", "M", "M", "J", "V", "S", "D"].map((l, i) => (
                <div key={i} className="text-center text-[9px] font-bold text-[#94A3B8]">{l}</div>
              ))}
              {calendar.map((c) => (
                <div
                  key={c.key}
                  title={`${c.key}: ${fmt(c.steps)} pasos`}
                  className={`aspect-square rounded-lg flex items-center justify-center text-[10px] font-bold ${c.isToday ? "ring-2 ring-[var(--brand-primary)] ring-offset-1" : ""}`}
                  style={cellStyle(c)}
                >
                  {c.steps >= goal && !c.future ? <Check className="w-3 h-3" /> : c.day}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

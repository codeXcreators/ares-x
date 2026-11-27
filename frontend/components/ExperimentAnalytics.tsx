"use client";

import React, { useMemo, useState } from "react";
import { Download, Upload, Star } from "lucide-react";
import { SectionLabel } from "@/components/ui";
import { STATUS_COLORS } from "@/lib/status";
import type { EventLogEntry, SwarmState } from "@/types/swarm";

const resultMetrics = [
  ["mission", "mission_completion_rate", "Mission completion", "high"],
  ["mission", "completion_time_s", "Completion time (s)", "low"],
  ["mission", "priority_weighted_score", "Priority-weighted completion", "high"],
  ["communication", "packet_delivery_ratio", "Packet delivery ratio", "high"],
  ["communication", "mean_latency_ms", "Mean latency (ms)", "low"],
  ["communication", "p95_latency_ms", "p95 latency (ms)", "low"],
  ["communication", "connectivity_availability", "Connectivity availability", "high"],
  ["communication", "total_communication_downtime_s", "Downtime (s)", "low"],
  ["communication", "number_of_disconnect_events", "Disconnects", "low"],
  ["autonomy", "relay_reallocations", "Relay reallocations", "low"],
  ["autonomy", "mean_reconfiguration_time_s", "Recovery duration (s)", "low"],
  ["autonomy", "successful_recoveries", "Completed recoveries", "high"],
  ["autonomy", "role_changes", "Role changes", "low"],
  ["safety", "collision_count", "Collisions", "low"],
  ["safety", "minimum_inter_uav_distance_m", "Minimum separation (m)", "high"],
  ["safety", "geofence_violations", "Geofence violations", "low"],
  ["safety", "battery_reserve_violations", "Battery reserve violations", "low"],
] as const;

type Result = {
  scenario: string;
  seed: number;
  policy: string;
  source_revision?: string | null;
  run_id?: string;
  log_file?: string;
} & Partial<Record<"mission" | "communication" | "autonomy" | "safety", Record<string, number | null>>>;

const POLICY_ORDER = ["baseline_A", "baseline_B", "baseline_C", "proposed"] as const;
const POLICIES: Record<string, string> = {
  baseline_A: "Static task & relay",
  baseline_B: "Static relay",
  baseline_C: "Dynamic relay",
  proposed: "Resilience Potential Map",
};

const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
const csv = (rows: unknown[][]) => rows.map((row) => row.map((value) => quote(value)).join(",")).join("\r\n");

function downloadFile(name: string, data: string, mime: string) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function numericMean(
  runs: Result[],
  group: keyof Pick<Result, "mission" | "communication" | "autonomy" | "safety">,
  metric: string
): number | null {
  const values = runs
    .map((r) => r[group]?.[metric])
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!values.length) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function formatStatistic(
  runs: Result[],
  group: keyof Pick<Result, "mission" | "communication" | "autonomy" | "safety">,
  metric: string
) {
  const values = runs
    .map((r) => r[group]?.[metric])
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!values.length) return "—";
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  if (values.length === 1) return mean.toFixed(3);
  const dev = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1));
  return `${mean.toFixed(3)} ± ${dev.toFixed(3)}`;
}

export default function ExperimentAnalytics({
  frames,
  state,
  archived,
  selectedUavId,
}: {
  frames: readonly SwarmState[];
  state: SwarmState;
  archived: boolean;
  selectedUavId?: string | null;
}) {
  const [batteryUav, setBatteryUav] = useState("");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [selectedScenarioFilter, setSelectedScenarioFilter] = useState<string>("all");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");

  const uavKeys = Object.keys(state.uavs);
  const activeVehicle = state.uavs[batteryUav]?.id ?? (selectedUavId && state.uavs[selectedUavId]?.id) ?? uavKeys[0] ?? "uav_01";

  // Synchronized time series across 4 small-multiple charts
  const series = frames.map((f) => ({
    t: f.timestamp,
    connectivity: f.metrics.connectivity_availability ?? 0,
    pdr: f.metrics.mean_pdr ?? 0,
    completion: f.metrics.mission_completion_rate ?? 0,
    battery: f.uavs[activeVehicle]?.battery ?? 0,
  }));

  const timelineEvents = useMemo(() => {
    const map = new Map<string | number, EventLogEntry>();
    for (const f of frames) {
      for (const ev of f.events) {
        map.set(ev.seq ?? `${ev.timestamp}/${ev.title}`, ev);
      }
    }
    return [...map.values()];
  }, [frames]);

  const firstT = series[0]?.t ?? 0;
  const lastT = series.at(-1)?.t ?? Math.max(1, firstT + 1);
  const spanT = Math.max(0.5, lastT - firstT);

  const charts = [
    { id: "connectivity", title: "Connectivity Availability", unit: "%", color: STATUS_COLORS.healthy, data: series.map((s) => s.connectivity) },
    { id: "pdr", title: "Mean Mesh PDR", unit: "%", color: STATUS_COLORS.fg, data: series.map((s) => s.pdr) },
    { id: "completion", title: "Mission Completion", unit: "%", color: STATUS_COLORS.relay, data: series.map((s) => s.completion) },
    { id: "battery", title: `Battery (${activeVehicle.toUpperCase()})`, unit: "%", color: STATUS_COLORS.backupRelay, data: series.map((s) => s.battery) },
  ] as const;

  const scenariosInResults = useMemo(() => {
    return [...new Set(results.map((r) => r.scenario))];
  }, [results]);

  const filteredResults = useMemo(() => {
    if (selectedScenarioFilter === "all") return results;
    return results.filter((r) => r.scenario === selectedScenarioFilter);
  }, [results, selectedScenarioFilter]);

  const policyColumns = useMemo(() => {
    const present = POLICY_ORDER.filter((p) => filteredResults.some((r) => r.policy === p));
    const extras = [...new Set(filteredResults.map((r) => r.policy))].filter(
      (p) => !POLICY_ORDER.includes(p as (typeof POLICY_ORDER)[number])
    );
    return [...present, ...extras];
  }, [filteredResults]);

  async function loadBenchmarkJson(file: File) {
    try {
      const data: unknown = JSON.parse(await file.text());
      if (
        !Array.isArray(data) ||
        !data.length ||
        !data.every(
          (item) =>
            item &&
            typeof item.scenario === "string" &&
            typeof item.policy === "string" &&
            Number.isInteger(item.seed) &&
            typeof item.mission?.mission_completion_rate === "number"
        )
      ) {
        throw new Error("Select comparison.json exported by the ARES-X batch runner.");
      }
      setResults(data);
      setFileName(file.name);
      setSelectedScenarioFilter("all");
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not read experiment file.");
    }
  }

  const hoveredSample = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div className="space-y-6 select-none">
      {/* 1. Small Multiples: 4 Aligned Synchronized Time-Series Charts */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-2">
          <div>
            <SectionLabel as="h2" className="border-none pb-0">
              Mission Telemetry Small Multiples
            </SectionLabel>
            <p className="text-xs font-mono text-dim mt-0.5">
              {archived ? "Saved run" : "Live buffer"} · {state.scenario} · s:{state.seed ?? "—"} ·{" "}
              {hoveredSample
                ? `Cursor T+${hoveredSample.t.toFixed(1)}s`
                : `T+${firstT.toFixed(1)}s → T+${lastT.toFixed(1)}s`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-mono text-dim">
              UAV
              <select
                aria-label="Battery UAV"
                value={activeVehicle}
                onChange={(e) => setBatteryUav(e.target.value)}
                className="rounded-[2px] border border-rule bg-bg px-2 py-1 text-xs font-mono text-fg"
              >
                {uavKeys.map((id) => (
                  <option key={id} value={id}>
                    {id.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={!series.length}
              onClick={() =>
                downloadFile(
                  `ares-${state.scenario}-telemetry.csv`,
                  csv([
                    ["run_id", "scenario", "seed", "timestamp_s", "connectivity_pct", "mean_pdr_pct", "mission_completion_pct", `${activeVehicle}_battery_pct`],
                    ...series.map((s) => [
                      state.metrics.session_id,
                      state.scenario,
                      state.seed,
                      s.t,
                      s.connectivity,
                      s.pdr,
                      s.completion,
                      s.battery,
                    ]),
                  ]),
                  "text/csv"
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border border-rule text-xs font-mono text-fg hover:bg-white/5 disabled:opacity-40 cursor-pointer"
            >
              <Download size={13} /> Export Telemetry CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {charts.map((chart) => {
            const W = 320;
            const H = 148;
            const padL = 34;
            const padR = 10;
            const padT = 14;
            const padB = 22;
            const plotW = W - padL - padR;
            const plotH = H - padT - padB;
            const xOf = (t: number) => padL + ((t - firstT) / spanT) * plotW;
            const yOf = (v: number) => padT + (1 - Math.max(0, Math.min(100, v)) / 100) * plotH;

            const currentVal = hoverIdx !== null ? chart.data[hoverIdx] : chart.data.at(-1);
            const points = series
              .map((s, idx) => `${xOf(s.t).toFixed(1)},${yOf(chart.data[idx]).toFixed(1)}`)
              .join(" ");

            return (
              <div key={chart.id} className="border border-rule rounded-[2px] bg-bg p-2.5 space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-dim truncate">{chart.title}</span>
                  <span className="font-mono text-xs font-semibold text-fg shrink-0">
                    {currentVal !== undefined ? `${currentVal.toFixed(1)}${chart.unit}` : "—"}
                  </span>
                </div>

                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="w-full h-36 cursor-crosshair"
                  onMouseMove={(e) => {
                    if (!series.length) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / rect.width) * W;
                    const pct = Math.max(0, Math.min(1, (relX - padL) / plotW));
                    const targetT = firstT + pct * spanT;
                    let best = 0;
                    let minDiff = Infinity;
                    series.forEach((s, i) => {
                      const diff = Math.abs(s.t - targetT);
                      if (diff < minDiff) {
                        minDiff = diff;
                        best = i;
                      }
                    });
                    setHoverIdx(best);
                  }}
                  onMouseLeave={() => setHoverIdx(null)}
                  aria-label={chart.title}
                >
                  {[0, 50, 100].map((tick) => (
                    <g key={tick}>
                      <line x1={padL} x2={W - padR} y1={yOf(tick)} y2={yOf(tick)} stroke="var(--color-rule)" />
                      <text
                        x={padL - 4}
                        y={yOf(tick) + 4}
                        textAnchor="end"
                        fill="var(--color-dim)"
                        fontSize={12}
                        fontFamily="var(--font-mono)"
                      >
                        {tick}
                      </text>
                    </g>
                  ))}

                  {/* Thin vertical ticks ONLY for the 4 marker types */}
                  {timelineEvents.map((ev, i) => {
                    const t = ev.event_type ?? "";
                    const evColor =
                      t === "UAV_FAILURE_INJECTED" || t === "UAV_FAILURE_DETECTED" || t === "LINK_OUTAGE"
                        ? STATUS_COLORS.danger
                        : t === "LINK_DEGRADED"
                        ? STATUS_COLORS.degraded
                        : t === "RECOVERY_COMPLETED"
                        ? STATUS_COLORS.healthy
                        : t === "PRIORITY_ESCALATED" || t === "NEW_PRIORITY_POI"
                        ? STATUS_COLORS.backupRelay
                        : null;
                    if (!evColor) return null;
                    const ex = xOf(ev.timestamp);
                    if (ex < padL || ex > W - padR) return null;
                    return (
                      <line
                        key={ev.seq ?? i}
                        x1={ex}
                        x2={ex}
                        y1={padT}
                        y2={H - padB}
                        stroke={evColor}
                        strokeWidth={1}
                        strokeOpacity={0.75}
                      />
                    );
                  })}

                  {/* Data line */}
                  {series.length > 1 && (
                    <polyline fill="none" stroke={chart.color} strokeWidth={1.75} points={points} />
                  )}

                  {/* Synchronized hover cursor */}
                  {hoveredSample && (
                    <g>
                      <line
                        x1={xOf(hoveredSample.t)}
                        x2={xOf(hoveredSample.t)}
                        y1={padT}
                        y2={H - padB}
                        stroke="var(--color-fg)"
                        strokeOpacity={0.5}
                      />
                      <circle
                        cx={xOf(hoveredSample.t)}
                        cy={yOf(chart.data[hoverIdx!])}
                        r={3.5}
                        fill={chart.color}
                      />
                    </g>
                  )}

                  <text x={padL} y={H - 4} fill="var(--color-dim)" fontSize={12} fontFamily="var(--font-mono)">
                    T+{firstT.toFixed(0)}s
                  </text>
                  <text
                    x={W - padR}
                    y={H - 4}
                    textAnchor="end"
                    fill="var(--color-dim)"
                    fontSize={12}
                    fontFamily="var(--font-mono)"
                  >
                    T+{lastT.toFixed(0)}s
                  </text>
                </svg>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Benchmark Comparison Table (baseline_A/B/C vs proposed) */}
      <section className="space-y-3 border-t border-rule pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SectionLabel as="h2" className="border-none pb-0">
              Policy Benchmark Comparison
            </SectionLabel>
            <p className="text-xs font-mono text-dim mt-0.5">
              {fileName || "Load comparison.json from batch experiments to compare baseline_A/B/C vs proposed."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {scenariosInResults.length > 1 && (
              <select
                aria-label="Filter scenario"
                value={selectedScenarioFilter}
                onChange={(e) => setSelectedScenarioFilter(e.target.value)}
                className="rounded-[2px] border border-rule bg-bg px-2 py-1 text-xs font-mono text-fg"
              >
                <option value="all">All Scenarios</option>
                {scenariosInResults.map((sc) => (
                  <option key={sc} value={sc}>
                    {sc}
                  </option>
                ))}
              </select>
            )}

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border border-rule text-xs font-mono text-fg hover:bg-white/5 cursor-pointer">
              <Upload size={13} /> Import Benchmark JSON
              <input
                type="file"
                accept=".json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void loadBenchmarkJson(file);
                  e.target.value = "";
                }}
              />
            </label>

            {filteredResults.length > 0 && (
              <button
                onClick={() =>
                  downloadFile(
                    "ares-benchmark-comparison.csv",
                    csv([
                      ["scenario", "policy", "seed", "source_revision", "run_id", "log_file", ...resultMetrics.map(([, , label]) => label)],
                      ...filteredResults.map((run) => [
                        run.scenario,
                        run.policy,
                        run.seed,
                        run.source_revision,
                        run.run_id,
                        run.log_file,
                        ...resultMetrics.map(([group, metric]) => run[group]?.[metric]),
                      ]),
                    ]),
                    "text/csv"
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border border-rule text-xs font-mono text-fg hover:bg-white/5 cursor-pointer"
              >
                <Download size={13} /> Export Runs CSV
              </button>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs font-mono text-danger">
            {error}
          </p>
        )}

        {policyColumns.length === 0 ? (
          <div className="border border-rule rounded-[2px] p-8 text-center space-y-2 bg-white/[0.01]">
            <p className="text-xs font-mono text-fg uppercase tracking-wider">
              No Benchmark Results Loaded
            </p>
            <p className="text-xs text-dim max-w-md mx-auto">
              Import <span className="font-mono text-fg">comparison.json</span> generated by the ARES-X batch runner to compare{" "}
              <span className="font-mono">baseline_A</span>, <span className="font-mono">baseline_B</span>,{" "}
              <span className="font-mono">baseline_C</span>, and <span className="font-mono">proposed</span> policies side-by-side.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-rule rounded-[2px]">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-rule bg-white/[0.02] text-dim">
                <tr>
                  <th className="px-3 py-2 font-normal">Metric</th>
                  {policyColumns.map((policy) => {
                    const isProposed = policy === "proposed";
                    return (
                      <th
                        key={policy}
                        className={`px-3 py-2 font-semibold ${
                          isProposed ? "text-healthy bg-healthy/10 border-x border-healthy/40" : "text-fg"
                        }`}
                      >
                        <div>{policy}</div>
                        <div className="text-xs font-normal text-dim">{POLICIES[policy] ?? policy}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-rule/60">
                {resultMetrics.map(([group, metric, label, direction]) => {
                  const means = policyColumns.map((p) =>
                    numericMean(
                      filteredResults.filter((r) => r.policy === p),
                      group,
                      metric
                    )
                  );
                  const valid = means.filter((v): v is number => v !== null);
                  const bestVal = valid.length
                    ? direction === "high"
                      ? Math.max(...valid)
                      : Math.min(...valid)
                    : null;

                  return (
                    <tr key={metric} className="hover:bg-white/[0.02]">
                      <td className="px-3 py-2 font-sans text-fg">{label}</td>
                      {policyColumns.map((p, idx) => {
                        const runsForPolicy = filteredResults.filter((r) => r.policy === p);
                        const val = means[idx];
                        const isBest = bestVal !== null && val !== null && Math.abs(val - bestVal) < 1e-6;
                        const isProposed = p === "proposed";
                        return (
                          <td
                            key={p}
                            className={`px-3 py-2 ${
                              isProposed ? "bg-healthy/5 border-x border-healthy/40" : ""
                            } ${isBest ? "text-healthy font-semibold" : "text-fg"}`}
                          >
                            <span className="inline-flex items-center gap-1.5">
                              {formatStatistic(runsForPolicy, group, metric)}
                              {isBest && <Star size={12} className="text-healthy shrink-0" />}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

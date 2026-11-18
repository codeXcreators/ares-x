"use client";

import { useRef, useState } from "react";
import { ChartNoAxesCombined, Download, Upload } from "lucide-react";
import { downloadFile } from "@/components/ReplayScrubber";
import type { SwarmState } from "@/types/swarm";

const liveMetrics = [
  ["mission_completion_rate", "Mission completion", "%"],
  ["mean_pdr", "Mean link PDR", "%"],
  ["connectivity_availability", "Connectivity availability", "%"],
  ["total_downtime_s", "Communication downtime", "s"],
  ["relay_reallocations", "Relay reallocations", ""],
  ["mttr_s", "Mean recovery time", "s"],
  ["min_separation_m", "Minimum separation", "m"],
  ["priority_weighted_score", "Priority-weighted completion", "%"],
  ["battery", "Vehicle battery", "%"],
] as const;
const resultMetrics = [
  ["mission", "mission_completion_rate", "Mission completion"],
  ["mission", "completion_time_s", "Completion time (s)"],
  ["mission", "priority_weighted_score", "Priority-weighted completion"],
  ["communication", "packet_delivery_ratio", "Packet delivery ratio"],
  ["communication", "mean_latency_ms", "Mean latency (ms)"],
  ["communication", "p95_latency_ms", "p95 latency (ms)"],
  ["communication", "connectivity_availability", "Connectivity availability"],
  ["communication", "total_communication_downtime_s", "Downtime (s)"],
  ["communication", "number_of_disconnect_events", "Disconnects"],
  ["autonomy", "relay_reallocations", "Relay reallocations"],
  ["autonomy", "mean_reconfiguration_time_s", "Recovery duration (s)"],
  ["autonomy", "successful_recoveries", "Completed recoveries"],
  ["autonomy", "role_changes", "Role changes"],
  ["safety", "collision_count", "Collisions"],
  ["safety", "minimum_inter_uav_distance_m", "Minimum separation (m)"],
  ["safety", "geofence_violations", "Geofence violations"],
  ["safety", "battery_reserve_violations", "Battery reserve violations"],
] as const;
type Result = {
  scenario: string; seed: number; policy: string; source_revision?: string | null;
  run_id?: string; log_file?: string;
} & Partial<Record<"mission" | "communication" | "autonomy" | "safety", Record<string, number | null>>>;
const policies: Record<string, string> = {
  baseline_A: "Static task and relay", baseline_B: "Static relay",
  baseline_C: "Dynamic relay", proposed: "Resilience Potential Map",
};
const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
const csv = (rows: unknown[][]) => rows.map(row => row.map(value => quote(value)).join(",")).join("\r\n");
const button = "inline-flex items-center justify-center gap-2 rounded-md border border-[#38515a] px-3 py-2 text-xs hover:bg-[#253940] disabled:opacity-40";
const input = "rounded-md border border-[#38515a] bg-[#14252d] px-2 py-1.5 text-xs";

function statistic(runs: Result[], group: keyof Pick<Result, "mission" | "communication" | "autonomy" | "safety">, metric: string) {
  const values = runs.map(run => run[group]?.[metric]).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (!values.length) return "—";
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (values.length === 1) return mean.toFixed(3);
  const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
  return `${mean.toFixed(3)} ± ${deviation.toFixed(3)} (n=${values.length})`;
}

export default function ExperimentAnalytics({ frames, state, archived }: {
  frames: readonly SwarmState[]; state: SwarmState; archived: boolean;
}) {
  const [metricIndex, setMetricIndex] = useState(0);
  const [batteryUav, setBatteryUav] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(1);
  const svg = useRef<SVGSVGElement>(null);
  const [key, name, unit] = liveMetrics[metricIndex];
  const vehicle = state.uavs[batteryUav]?.id ?? Object.keys(state.uavs)[0];
  const values = frames.flatMap(frame => {
    const value = key === "battery" ? frame.uavs[vehicle]?.battery : frame.metrics[key];
    return typeof value === "number" && Number.isFinite(value) ? [{ t: frame.timestamp, value }] : [];
  });
  const first = values[0]?.t ?? 0, last = values.at(-1)?.t ?? 1;
  const top = unit === "%" ? 100 : Math.max(1, ...values.map(sample => sample.value));
  const scaleX = (time: number) => 52 + (time - first) / Math.max(0.1, last - first) * 675;
  const scaleY = (value: number) => 186 - value / top * 154;
  const groups = new Map<string, Result[]>();
  for (const result of results) {
    const label = `${result.scenario} · ${policies[result.policy] ?? result.policy}`;
    const group = groups.get(label) ?? [];
    group.push(result);
    groups.set(label, group);
  }
  const options = [...groups];
  const a = options[left], b = options[right];

  async function load(file: File) {
    try {
      const data: unknown = JSON.parse(await file.text());
      if (!Array.isArray(data) || !data.length || !data.every(item =>
        item && typeof item.scenario === "string" && typeof item.policy === "string" && Number.isInteger(item.seed)
        && typeof item.mission?.mission_completion_rate === "number")) {
        throw new Error("Select comparison.json exported by the ARES-X batch runner.");
      }
      setResults(data);
      setFileName(file.name);
      setLeft(0);
      setRight(data.some(item => item.scenario !== data[0].scenario || item.policy !== data[0].policy) ? 1 : 0);
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not read experiment file.");
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-[#2b424b] bg-[#101c23] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="flex items-center gap-2 text-sm font-semibold"><ChartNoAxesCombined size={17} className="text-teal-300" /> Telemetry analytics</h2>
            <p className="mt-1 text-xs text-slate-400">{archived ? "Saved run" : "Recent telemetry"} · {state.scenario} · seed {state.seed ?? "—"}</p></div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Chart metric" className={input} value={metricIndex} onChange={event => setMetricIndex(Number(event.target.value))}>
              {liveMetrics.map(([id, label], index) => <option key={id} value={index}>{label}</option>)}
            </select>
            {key === "battery" && <select aria-label="Battery vehicle" className={input} value={vehicle} onChange={event => setBatteryUav(event.target.value)}>
              {Object.keys(state.uavs).map(id => <option key={id}>{id}</option>)}
            </select>}
            <button className={button} disabled={!values.length} onClick={() => downloadFile(`ares-${key}.csv`,
              csv([["run_id", "scenario", "seed", "timestamp_s", key], ...values.map(sample =>
                [state.metrics.session_id, state.scenario, state.seed, sample.t, sample.value])]), "text/csv")}><Download size={13} /> CSV</button>
            <button className={button} disabled={!values.length} onClick={() => {
              if (svg.current) downloadFile(`ares-${key}.svg`, new XMLSerializer().serializeToString(svg.current), "image/svg+xml");
            }}><Download size={13} /> SVG</button>
          </div>
        </div>
        {values.length ? (
          <svg ref={svg} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 222" className="mt-4 w-full rounded-lg" aria-label={name}>
            <rect width="760" height="222" fill="#0c181e" />
            <text x="52" y="20" fill="#d6f5f3" fontSize="13" fontFamily="monospace">{name}{key === "battery" ? ` · ${vehicle}` : ""}{unit ? ` (${unit})` : ""}</text>
            {[0, 0.25, 0.5, 0.75, 1].map(r => <g key={r}>
              <line x1="52" x2="727" y1={scaleY(top * r)} y2={scaleY(top * r)} stroke="#29414b" />
              <text x="44" y={scaleY(top * r) + 4} textAnchor="end" fill="#a9bdc2" fontSize="10" fontFamily="monospace">{(top * r).toFixed(top < 10 ? 1 : 0)}</text>
            </g>)}
            <polyline fill="none" stroke="#70e9d4" strokeWidth="2.5" points={values.map(sample => `${scaleX(sample.t)},${scaleY(sample.value)}`).join(" ")} />
            {[first, (first + last) / 2, last].map((time, i) => <text key={i} x={52 + 337.5 * i} y="208" textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}
              fill="#a9bdc2" fontSize="10" fontFamily="monospace">T+{time.toFixed(1)}s</text>)}
          </svg>
        ) : <p className="mt-5 text-xs text-slate-400">No samples are available for this metric.</p>}
      </section>
      <section className="rounded-xl border border-[#2b424b] bg-[#101c23] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-semibold">Benchmark comparison</h2><p className="mt-1 text-xs text-slate-400">{fileName || "Load the comparison.json generated by the batch runner."}</p></div>
          <label className={`${button} cursor-pointer`}><Upload size={13} /> Import benchmark JSON
            <input type="file" accept=".json" className="sr-only" onChange={event => {
              const file = event.target.files?.[0];
              if (file) void load(file);
              event.target.value = "";
            }} />
          </label>
        </div>
        {error && <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p>}
        {a && b && <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {[{ value: left, set: setLeft, title: "Baseline group" }, { value: right, set: setRight, title: "Comparison group" }]
              .map(choice => <label key={choice.title} className="flex flex-col gap-1 text-xs text-slate-300">{choice.title}
                <select className={input} value={choice.value} onChange={event => choice.set(Number(event.target.value))}>
                  {options.map(([label], i) => <option key={label} value={i}>{label}</option>)}
                </select>
              </label>)}
            <button className={`${button} self-end`} onClick={() => downloadFile("ares-benchmark-comparison.csv",
              csv([["scenario", "policy", "seed", "source_revision", "run_id", "log_file", ...resultMetrics.map(([, , name]) => name)],
                ...[...new Set([...a[1], ...b[1]])].map(run => [run.scenario, run.policy, run.seed, run.source_revision, run.run_id, run.log_file,
                  ...resultMetrics.map(([group, metric]) => run[group]?.[metric])])]), "text/csv")}><Download size={13} /> Runs CSV</button>
          </div>
          <div className="mt-3 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-300"><tr><th className="p-2">Metric</th>{[a, b].map(([label, runs], index) => <th key={index} className="p-2">
                {label}<span className="mt-1 block font-normal text-slate-400">Seeds {runs.map(run => run.seed).join(", ")}</span>
              </th>)}</tr></thead>
              <tbody>{resultMetrics.map(([group, key, label]) => <tr key={key} className="border-t border-[#2b424b]">
                <td className="p-2 text-slate-300">{label}</td><td className="p-2 font-mono">{statistic(a[1], group, key)}</td><td className="p-2 font-mono">{statistic(b[1], group, key)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-400">Groups show mean ± sample standard deviation. Ratios in the batch report use a 0–1 scale.</p>
          <ul className="mt-3 space-y-1 text-xs text-slate-300" aria-label="Benchmark run provenance">
            {[...new Set([...a[1], ...b[1]])].map((run, index) => <li key={index} className="border-t border-[#2b424b] py-2 font-mono">
              {run.scenario} · {run.policy} · seed {run.seed} · source {run.source_revision?.slice(0, 8) ?? "unavailable"}
              {run.log_file && <span className="block break-all text-teal-200">{run.log_file}</span>}
            </li>)}
          </ul>
        </>}
      </section>
    </div>
  );
}

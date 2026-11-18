"use client";

import { useMemo, useState } from "react";
import { Activity, AlertTriangle, Antenna, ChartNoAxesCombined, CircleDot, Clock3, Crosshair, Film,
  Map as MapIcon, Network, Radar, Radio, Shield, Target, TriangleAlert } from "lucide-react";
import { useSwarmWebSocket } from "@/hooks/useSwarmWebSocket";
import TacticalMap3D from "@/components/TacticalMap3D";
import NetworkGraphView from "@/components/NetworkGraphView";
import ScenarioControlPanel from "@/components/ScenarioControlPanel";
import ReplayScrubber, { type Recording } from "@/components/ReplayScrubber";
import ExperimentAnalytics from "@/components/ExperimentAnalytics";
import LinkDetailModal from "@/components/LinkDetailModal";
import TelemetryScope from "@/components/TelemetryScope";
import ComparisonView from "@/components/ComparisonView";
import type { EventLogEntry, LinkMetrics, Position, SwarmState } from "@/types/swarm";

const panel = "rounded-xl border border-[#293f48] bg-[#101c23]";
const small = "text-[10px] font-mono uppercase tracking-[.15em] text-slate-400";
const position = (value: Position) => value.map(axis => axis.toFixed(1)).join(" / ");
const missionTime = (time: number) => `${Math.floor(time / 60).toString().padStart(2, "0")}:${Math.floor(time % 60).toString().padStart(2, "0")}`;
const nodeName = (id: string) => id === "__gcs__" ? "GCS" : id.toUpperCase();
const incidentTypes = new Set(["UAV_FAILURE_INJECTED", "LINK_OUTAGE", "LINK_DEGRADED", "PRIORITY_ESCALATED"]);
const nav = [
  { id: "map", title: "Mission map", icon: MapIcon },
  { id: "network", title: "Network", icon: Network },
  { id: "control", title: "Scenario & recovery", icon: Crosshair },
  { id: "analytics", title: "Analytics", icon: ChartNoAxesCombined },
  { id: "engineering", title: "Flight diagnostics", icon: Activity },
] as const;

function MissionStats({ state }: { state: SwarmState }) {
  const fleet = Object.values(state.uavs);
  const failed = fleet.filter(uav => uav.role === "FAILED").length;
  const returning = fleet.filter(uav => uav.role === "RTB").length;
  const points = Object.values(state.pois);
  const completed = points.filter(point => point.status === "COMPLETED").length;
  const items = [
    { label: "Mission time", value: missionTime(state.timestamp), detail: state.mission_status ?? (state.is_paused ? "PAUSED" : "RUNNING"), icon: Clock3 },
    { label: "Active fleet", value: `${fleet.length - failed - returning} / ${fleet.length}`, detail: `${failed} failed · ${returning} returning`, icon: Radar },
    { label: "Survey progress", value: `${state.metrics.mission_completion_rate.toFixed(0)}%`, detail: `${completed} complete · ${points.length - completed} pending`, icon: Target },
    { label: "Mesh health", value: state.global_network_state, detail: `${state.metrics.mean_pdr.toFixed(1)}% mean link delivery`, icon: Antenna },
  ];
  return <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
    {items.map(item => <article key={item.label} className={`${panel} min-w-0 p-3 lg:p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={small}>{item.label}</h2><item.icon size={15} className="shrink-0 text-teal-300" />
      </div>
      <div className="mt-2 truncate font-mono text-[clamp(1rem,2vw,1.55rem)] font-semibold tracking-tight text-[#effcfb]">{item.value}</div>
      <div className="mt-1 truncate text-xs text-[#aabcc3]">{item.detail}</div>
    </article>)}
  </div>;
}

function FleetPanel({ state, selected, onSelect }: { state: SwarmState; selected: string | null; onSelect: (id: string) => void }) {
  const fleet = Object.values(state.uavs);
  return <section className={`${panel} overflow-hidden`}>
    <h2 className="flex items-center gap-2 p-4 text-sm font-semibold"><Radar size={16} className="text-teal-300" /> UAV fleet</h2>
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-left text-xs">
        <thead className="bg-[#14242c] text-slate-300"><tr>{["Vehicle", "Role / health", "Position (m)", "Speed", "Battery", "Assigned PoI", "GCS path", "PDR", "Waypoint (m)", "Telemetry"].map(column =>
          <th scope="col" key={column} className="px-3 py-2 font-medium">{column}</th>)}</tr></thead>
        <tbody>{fleet.map(uav => <tr key={uav.id} className={`border-t border-[#253841] ${selected === uav.id ? "bg-teal-900/30" : ""}`}>
          <td className="p-3"><button onClick={() => onSelect(uav.id)} className="font-mono font-semibold text-teal-200 hover:underline">{nodeName(uav.id)}</button></td>
          <td className={`px-3 ${uav.role === "FAILED" ? "text-rose-300" : "text-slate-200"}`}>{uav.role} · {uav.health_state ?? "Unknown"}</td>
          <td className="px-3 font-mono">{position(uav.position)}</td><td className="px-3">{Math.hypot(...uav.velocity).toFixed(1)} m/s</td>
          <td className="px-3">{uav.battery.toFixed(1)}%</td><td className="px-3">{uav.current_task ?? "—"}</td>
          <td className="px-3">{uav.path_to_gcs.length > 1 ? `${uav.path_to_gcs.length - 1} hop(s)` : "Disconnected"}</td>
          <td className="px-3">{(uav.end_to_end_pdr * 100).toFixed(1)}%</td><td className="px-3 font-mono">{position(uav.target_position)}</td>
          <td className="px-3 font-mono">T+{state.timestamp.toFixed(1)}s</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!fleet.length && <p className="p-4 text-xs text-slate-400">No vehicle telemetry in this frame.</p>}
  </section>;
}

function Inspector({ state, uavId, poiId, onUav, onPoi }: {
  state: SwarmState; uavId: string | null; poiId: string | null; onUav: (id: string) => void; onPoi: (id: string) => void;
}) {
  const uav = uavId ? state.uavs[uavId] : undefined;
  const poi = poiId ? state.pois[poiId] : undefined;
  const coordinator = state.coordinator;
  const entries = uav ? [
    ["Role", uav.role], ["Health", uav.health_state ?? "Unknown"], ["Altitude", `${uav.position[2].toFixed(1)} m`],
    ["Speed", `${Math.hypot(...uav.velocity).toFixed(1)} m/s`], ["Battery", `${uav.battery.toFixed(1)}%`],
    ["Assigned PoI", uav.current_task ?? "—"], ["Link delivery", `${(100 * uav.end_to_end_pdr).toFixed(1)}%`],
    ["GCS path", uav.path_to_gcs.length > 1 ? uav.path_to_gcs.map(nodeName).join(" → ") : "Disconnected"],
  ] : poi ? [
    ["Status", poi.status.replaceAll("_", " ")], ["Priority", poi.priority.toFixed(2)], ["Assignment", poi.assigned_uav ?? "Unassigned"],
    ["Location (m)", position(poi.position)], ["Deadline", poi.deadline != null ? `T+${poi.deadline}s` : "—"],
    ["Completed", poi.completed_at != null ? `T+${poi.completed_at.toFixed(1)}s` : "—"],
  ] : [];
  return <aside className="space-y-3">
    <section className={`${panel} p-4`}>
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Radar size={16} className="text-teal-300" /> Fleet inspector</h2>
      <div className="mt-3 max-h-52 space-y-1.5 overflow-auto" aria-label="Select vehicle">
        {Object.values(state.uavs).map(item => <button key={item.id} onClick={() => onUav(item.id)} aria-pressed={uavId === item.id}
          className={`grid w-full grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 rounded-md border px-3 py-2 text-left text-xs ${uavId === item.id ? "border-teal-500/70 bg-[#173438]" : "border-[#253c44] bg-[#13232b] hover:bg-[#1b333b]"}`}>
          <strong className="font-mono text-[#e7f8f8]">{nodeName(item.id)}</strong>
          <span className={item.role === "FAILED" ? "text-rose-300" : "text-teal-200"}>{item.battery.toFixed(0)}%</span>
          <span className="text-slate-300">{item.role.replaceAll("_", " ")}</span>
          <span className={item.path_to_gcs.length > 1 ? "text-slate-400" : "text-amber-200"}>{item.path_to_gcs.length > 1 ? "Connected" : "Offline mesh"}</span>
        </button>)}
      </div>
      {entries.length > 0 && <div className="mt-3 border-t border-[#293f48] pt-3">
        <h3 className="font-mono text-xs font-semibold text-teal-200">{nodeName(uav?.id ?? poi?.id ?? "")}{poi?.emergency ? " · EMERGENCY" : ""}</h3>
        <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5 text-xs">
          {entries.map(([name, value]) => <div key={name} className="min-w-0">
            <dt className="text-slate-400">{name}</dt><dd className="mt-0.5 break-words text-slate-100">{value}</dd>
          </div>)}
        </dl>
      </div>}
    </section>
    <section className={`${panel} p-4`}>
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Target size={16} className="text-teal-300" /> Mission PoIs</h2>
      <div className="mt-3 max-h-40 space-y-2 overflow-auto">
        {Object.values(state.pois).sort((a, b) => b.priority - a.priority).map(item => <button key={item.id} onClick={() => onPoi(item.id)} aria-pressed={poiId === item.id}
          className="grid w-full grid-cols-[1fr_auto] gap-x-2 border-b border-[#253c44] pb-2 text-left text-xs hover:text-teal-200">
          <span className={item.emergency ? "font-semibold text-rose-300" : "font-medium"}>{item.id}</span><span className="font-mono text-slate-300">P{item.priority.toFixed(2)}</span>
          <span className={item.status === "COMPLETED" ? "text-emerald-300" : "text-slate-400"}>{item.status.replaceAll("_", " ")}</span><span className="text-slate-400">{item.assigned_uav ?? "—"}</span>
        </button>)}
        {!Object.keys(state.pois).length && <p className="text-xs text-slate-400">No PoIs in this frame.</p>}
      </div>
    </section>
    <section className={`${panel} p-4`}>
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Shield size={16} className="text-teal-300" /> Coordinator status</h2>
      {coordinator ? <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
        {Object.entries(coordinator).map(([key, value]) => <div key={key}><dt className="text-slate-400">{key.replaceAll("_", " ")}</dt><dd>{value ?? "Unavailable"}</dd></div>)}
      </dl> : <p className="mt-2 text-xs text-slate-400">Coordinator and standby telemetry unavailable.</p>}
    </section>
  </aside>;
}

function RecoveryTimeline({ events, state, frames }: { events: EventLogEntry[]; state: SwarmState; frames: readonly SwarmState[] }) {
  const [incidentsOnly, setIncidentsOnly] = useState(false);
  const rows = incidentsOnly ? events.filter(event => event.category !== "MISSION" || event.event_type === "RELAY_ASSIGNMENT") : events;
  const detections = events.flatMap((event, i) => {
    if (event.event_type !== "UAV_FAILURE_DETECTED") return [];
    const injection = events.slice(0, i).findLast(entry => entry.event_type === "UAV_FAILURE_INJECTED" && entry.source === event.source);
    return injection ? [event.timestamp - injection.timestamp] : [];
  });
  const recoveries = events.flatMap((event, i) => {
    if (event.event_type !== "RECOVERY_COMPLETED") return [];
    const start = events.slice(0, i).findLast(entry => entry.event_type === "RECOVERY_STARTED");
    return start ? [{ timestamp: event.timestamp, duration: event.timestamp - start.timestamp }] : [];
  });
  const firstIncident = events.find(event => incidentTypes.has(event.event_type ?? ""));
  const before = firstIncident ? frames.findLast(frame => frame.timestamp <= firstIncident.timestamp) : undefined;
  const stats = [
    ["Failure detection", detections.length ? `${detections.at(-1)?.toFixed(1)} s` : "—"],
    ["Latest recovery", recoveries.length ? `${recoveries.at(-1)?.duration.toFixed(1)} s` : "—"],
    ["Comm downtime", `${state.metrics.total_downtime_s.toFixed(1)} s`], ["Relay reassignments", state.metrics.relay_reallocations],
  ];
  return <section className={`${panel} p-4`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Activity size={16} className="text-teal-300" /> Failure & recovery timeline</h2>
      <label className="text-xs text-slate-300"><input type="checkbox" className="mr-2 accent-teal-400" checked={incidentsOnly} onChange={event => setIncidentsOnly(event.target.checked)} /> Incidents and relays</label>
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {stats.map(([label, value]) => <div key={label} className="rounded-lg bg-[#14252d] p-3">
        <dt className="text-[11px] text-slate-400">{label}</dt><dd className="mt-1.5 font-mono text-sm text-slate-100">{value}</dd></div>)}
    </dl>
    {before && <p className="mt-3 text-xs text-slate-300">Survey completion at first incident · <strong>{before.metrics.mission_completion_rate.toFixed(1)}%</strong> → <strong>{state.metrics.mission_completion_rate.toFixed(1)}%</strong> at this frame</p>}
    <ol className="mt-4 max-h-[610px] space-y-2 overflow-auto" aria-label="Recorded mission events">
      {rows.map((event, i) => <li key={event.seq ?? i} className="grid grid-cols-[4.4rem_1fr] gap-3 rounded-md border border-[#263c44] bg-[#12222a] p-3">
        <time className="font-mono text-[11px] text-slate-400">T+{event.timestamp.toFixed(1)}s</time>
        <div>
          <span className={`text-xs font-semibold ${event.severity === "danger" ? "text-rose-300" : event.severity === "warning" ? "text-amber-200" : event.severity === "success" ? "text-emerald-300" : "text-teal-100"}`}>
            {event.title.replaceAll("_", " ")}
          </span>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">{event.description}</p>
        </div>
      </li>)}
    </ol>
    {!rows.length && <p className="mt-4 text-xs text-slate-400">No matching events recorded through this frame.</p>}
  </section>;
}

export default function MissionCommandCenter() {
  const { frame: live, history, status } = useSwarmWebSocket();
  const [tab, setTab] = useState<(typeof nav)[number]["id"]>("map");
  const [selection, setSelection] = useState<{ kind: "uav" | "poi"; id: string } | null>(null);
  const [inspectedLink, setInspectedLink] = useState<LinkMetrics | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [index, setIndex] = useState(0);
  const replay = !!recording;
  const frame = recording?.frames[index] ?? live;
  const frames = useMemo(() => recording ? recording.frames.slice(0, index + 1) : history, [history, recording, index]);
  const events = useMemo(() => {
    const unique = new Map<number | string, EventLogEntry>();
    for (const sample of frames) for (const event of sample.events) {
      unique.set(event.seq ?? `${event.timestamp}/${event.title}/${event.description}`, event);
    }
    return [...unique.values()].sort((a, b) => a.timestamp - b.timestamp || (a.seq ?? 0) - (b.seq ?? 0));
  }, [frames]);
  const uavId = selection?.kind === "uav" ? selection.id : null;
  const poiId = selection?.kind === "poi" ? selection.id : null;
  const selectUav = (id: string | null) => setSelection(id ? { kind: "uav", id } : null);
  const selectPoi = (id: string | null) => setSelection(id ? { kind: "poi", id } : null);
  const latestAlert = events.findLast(event => event.severity === "danger" || event.category === "PRIORITY");
  const lastDisturbance = events.findLast(event => incidentTypes.has(event.event_type ?? ""));
  const before = lastDisturbance ? frames.findLast(item => item.timestamp <= lastDisturbance.timestamp) : undefined;
  const link = inspectedLink && frame?.links.find(item => item.uav_a === inspectedLink.uav_a && item.uav_b === inspectedLink.uav_b);
  const canControl = status === "live" && live?.mode === "simulation";

  return (
    <div className="min-h-screen bg-[#0b151c] text-[#e7f4f5]">
      <header className="border-b border-[#263c44] bg-[#101c23]">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-4 lg:px-7">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-lg border border-teal-400/30 bg-teal-800/25 text-teal-200"><Radio size={21} /></div>
            <div><div className="font-mono text-base font-bold leading-tight tracking-[.16em] text-white">ARES-X</div>
              <div className="text-xs text-[#abc0c7]">Ground Control Station</div></div>
          </div>
          <nav className="order-last flex w-full gap-1 overflow-x-auto md:order-0 md:w-auto" aria-label="Mission views">
            {nav.map(item => <button key={item.id} onClick={() => setTab(item.id)} aria-current={tab === item.id ? "page" : undefined}
              className={`flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium ${tab === item.id ? "border-teal-500/35 bg-[#19363b] text-teal-100" : "border-transparent text-[#b1c2c8] hover:bg-[#1b3038] hover:text-white"}`}>
              <item.icon size={14} />{item.title}
            </button>)}
          </nav>
          <div className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wide ${replay ? "border-violet-500/50 text-violet-200" : status === "live" ? "border-teal-500/40 text-teal-200" : "border-amber-500/40 text-amber-200"}`}>
            <CircleDot size={13} />{replay ? "Recorded simulation" : status === "live" ? (frame?.mode === "hardware" ? "Hardware telemetry" : "Backend simulation") : status === "stale" ? "Reconnecting" : "Connecting"}
          </div>
        </div>
      </header>
      {!frame || !live ? (
        <main className="mx-auto max-w-[1680px] px-4 py-12 lg:px-7">
          <section className={`${panel} grid min-h-[420px] place-content-center gap-3 p-6 text-center`}>
            <Antenna className="mx-auto text-teal-300" size={30} />
            <h1 className="text-2xl font-semibold">{status === "stale" ? "Waiting for simulation backend" : "Connecting to mission telemetry"}</h1>
            <p className="text-sm text-slate-300">Start the local ARES-X backend to load the mission environment.</p>
            <code className="rounded bg-[#0b171e] p-2 text-xs text-teal-100">python dashboard/serve.py</code>
          </section>
        </main>
      ) : (
        <main className="mx-auto flex max-w-[1680px] flex-col gap-4 px-4 py-5 lg:px-7">
          <section className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className={small}>Stage 2 / {replay ? "Run playback" : "Mission overview"}</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white capitalize sm:text-3xl">{(frame.mission_name ?? frame.scenario).replaceAll("_", " ")}</h1>
              <p className="mt-1.5 font-mono text-xs text-[#aabdc5]">{frame.scenario} · seed {frame.seed ?? "—"} · {frame.flight_controller ?? "—"}</p>
            </div>
            <span className="font-mono text-xs text-[#aabdc5]">Run {frame.metrics.session_id.slice(0, 8)} · T+{frame.timestamp.toFixed(1)} s</span>
          </section>
          {!replay && status === "stale" && <p role="status" className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-950/50 p-3 text-xs text-amber-200"><AlertTriangle size={15} /> Connection lost. Showing the last confirmed telemetry frame while reconnecting.</p>}
          <MissionStats state={frame} />
          {latestAlert && <div className="flex items-center gap-2 rounded-lg border border-amber-500/25 bg-[#2b2321] px-3 py-2.5 text-xs text-amber-100">
            <TriangleAlert size={15} className="shrink-0 text-amber-300" /> <span className="font-mono text-amber-200">T+{latestAlert.timestamp.toFixed(1)}s</span><span>{latestAlert.title.replaceAll("_", " ")}</span>
            <button type="button" onClick={() => setTab("control")} className="ml-auto shrink-0 text-amber-200 hover:underline">View timeline</button>
          </div>}
          {(tab === "map" || tab === "network") && <>
            <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_19.5rem]">
              {tab === "map" ? <TacticalMap3D swarmState={frame} selectedUavId={uavId} selectedPoiId={poiId} onSelectUav={selectUav}
                onSelectPoi={selectPoi} onSelectLink={setInspectedLink} history={frames} className="h-[min(65vh,720px)] min-h-[460px]" />
                : <NetworkGraphView swarmState={frame} selectedUavId={uavId} onSelectUav={selectUav} onSelectLink={setInspectedLink} previous={before} />}
              <Inspector state={frame} uavId={uavId} poiId={poiId} onUav={selectUav} onPoi={selectPoi} />
            </div>
            <FleetPanel state={frame} selected={uavId} onSelect={selectUav} />
          </>}
          {tab === "control" && <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <ScenarioControlPanel key={live.metrics.session_id} state={live} enabled={canControl && !replay} />
            <RecoveryTimeline events={events} state={frame} frames={frames} />
          </div>}
          {tab === "analytics" && <ExperimentAnalytics frames={frames} state={frame} archived={replay} />}
          {tab === "engineering" && <div className="grid gap-3 lg:grid-cols-2">
            <TelemetryScope selectedUavId={uavId} uavs={frame.uavs} events={frame.events} onSelectUav={selectUav} className="min-h-[560px]" />
            <ComparisonView swarmState={frame} selectedUavId={uavId} onSelectUav={selectUav} className="min-h-[560px]" />
          </div>}
          <ReplayScrubber live={live} canSave={canControl} recording={recording} onRecording={setRecording} index={index} onIndex={setIndex} />
        </main>
      )}
      <LinkDetailModal link={link ?? null} onClose={() => setInspectedLink(null)} />
    </div>
  );
}

"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Activity, Clock3, Crosshair, Pause, Play, RotateCcw, Square, Trash2 } from "lucide-react";
import { backendRequest } from "@/hooks/useSwarmWebSocket";
import type { SwarmState } from "@/types/swarm";

type ScenarioInfo = { id: string; name: string; uav_count?: number; seed?: number };
type DisturbanceType = "UAV_FAILURE" | "LINK_OUTAGE" | "LINK_DEGRADATION" | "NEW_PRIORITY_POI" | "DYNAMICS_CHANGE";
type Disturbance = { type: DisturbanceType; time?: number; uav_id?: string; link?: string[]; duration?: number;
  packet_loss?: number; delay_ms?: number; poi_id?: string; position?: number[]; priority?: number;
  alpha?: number; mass?: number; drag_coeff?: number };
const names: Record<DisturbanceType, string> = {
  UAV_FAILURE: "UAV failure", LINK_OUTAGE: "Link outage", LINK_DEGRADATION: "Packet loss / delay", NEW_PRIORITY_POI: "Emergency PoI",
  DYNAMICS_CHANGE: "Flight perturbation",
};
const perturbations: Record<string, Partial<Disturbance>> = {
  thrust: { alpha: 0.75 }, payload: { mass: 1.25 }, combined: { alpha: 0.70, mass: 1.30, drag_coeff: 0.18 },
};
const field = "mt-1.5 w-full min-w-0 rounded-md border border-[#31464e] bg-[#101f25] px-2.5 py-2 text-xs text-slate-100";
const button = "inline-flex items-center justify-center gap-2 rounded-md border border-[#34505a] px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#253940] disabled:opacity-45";
const label = "block text-[11px] text-slate-400";

export default function ScenarioControlPanel({ state, enabled }: { state: SwarmState; enabled: boolean }) {
  const [scenarios, setScenarios] = useState<ScenarioInfo[]>([]);
  const [scenario, setScenario] = useState(state.scenario);
  const [seed, setSeed] = useState(state.seed?.toString() ?? "");
  const [type, setType] = useState<DisturbanceType>("LINK_OUTAGE");
  const [draft, setDraft] = useState<Disturbance[]>([]);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const runId = state.metrics.session_id;
  const runClosed = state.mission_status === "FINISHED" || state.mission_status === "STOPPED";
  const uavs = Object.keys(state.uavs);
  const nodes = ["__gcs__", ...uavs];

  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    backendRequest<{ scenarios: ScenarioInfo[] }>("/api/scenarios", undefined, abort.signal)
      .then(data => setScenarios(data.scenarios))
      .catch(err => { if (!abort.signal.aborted) setError(err.message); });
    return () => abort.abort();
  }, [enabled]);

  async function request<T>(path: string, body: unknown, success?: (data: T) => void) {
    setPending(true);
    setError("");
    setFeedback("");
    try {
      const data = await backendRequest<T>(path, body);
      success?.(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setPending(false);
    }
  }

  function stage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? "");
    const time = value("time") === "" ? undefined : Number(value("time"));
    let effect: Disturbance = { type, time };
    if (type === "UAV_FAILURE") {
      effect = { ...effect, uav_id: value("uav") };
    } else if (type === "DYNAMICS_CHANGE") {
      effect = { ...effect, uav_id: value("uav"), ...perturbations[value("perturbation")] };
    } else if (type === "NEW_PRIORITY_POI") {
      effect = { ...effect, poi_id: value("id"), position: ["x", "y", "z"].map(axis => Number(value(axis))), priority: Number(value("priority")) };
    } else {
      const endpoints = [value("a"), value("b")];
      if (endpoints[0] === endpoints[1]) {
        setError("Choose two different link endpoints.");
        return;
      }
      effect = { ...effect, link: endpoints, duration: Number(value("duration")) };
      if (type === "LINK_DEGRADATION") {
        effect.packet_loss = Number(value("loss")) / 100;
        effect.delay_ms = Number(value("delay"));
      }
    }
    setDraft(previous => [...previous, effect]);
    setError("");
    setFeedback("");
  }

  const disabled = !enabled || pending;
  return (
    <section className="rounded-xl border border-[#2b424b] bg-[#101c23] p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Activity size={16} className="text-teal-300" /> Scenario control</h2>
        <span className="text-[10px] font-mono uppercase tracking-widest text-teal-300">Simulator</span>
      </div>
      <form className="mt-4 grid grid-cols-[minmax(0,1fr)_5rem] gap-2" onSubmit={event => {
        event.preventDefault();
        void request("/api/scenarios/select", { scenario, seed: seed === "" ? null : Number(seed) });
      }}>
        <label className={label}>Scenario
          <select className={field} value={scenario} disabled={disabled} onChange={event => {
            setScenario(event.target.value);
            setSeed(scenarios.find(item => item.id === event.target.value)?.seed?.toString() ?? "");
          }}>
            {!scenarios.some(item => item.id === scenario) && <option>{scenario}</option>}
            {scenarios.map(item => <option key={item.id} value={item.id}>{item.name.replaceAll("_", " ")}{item.uav_count ? ` · ${item.uav_count} UAVs` : ""}</option>)}
          </select>
        </label>
        <label className={label}>Seed<input className={field} type="number" min="0" max="4294967295" value={seed}
          onChange={event => setSeed(event.target.value)} placeholder="Default" disabled={disabled} /></label>
        <button className={`${button} col-span-2 border-teal-600/60 bg-teal-900/40 text-teal-100`} disabled={disabled}><Play size={14} /> Start scenario</button>
      </form>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <button className={button} disabled={disabled || runClosed} onClick={() => void request("/api/sim/playback", { action: state.is_paused ? "RESUME" : "PAUSE" })}>
          {state.is_paused ? <Play size={13} /> : <Pause size={13} />}{state.is_paused ? "Resume" : "Pause"}
        </button>
        <button className={button} disabled={disabled || runClosed} onClick={() => void request("/api/sim/playback", { action: "STOP" })}><Square size={12} /> Stop</button>
        <button className={button} disabled={disabled} onClick={() => void request("/api/sim/playback", { action: "RESET" })}><RotateCcw size={12} /> Reset</button>
      </div>
      <label className={`${label} mt-3`}>Flight controller
        <select className={field} disabled={disabled} value={state.flight_controller ?? "kinematic"}
          onChange={event => void request("/api/sim/controller", { controller: event.target.value })}>
          <option value="kinematic">Kinematic</option><option value="nominal">Nominal</option>
          <option value="adaptive">Adaptive</option><option value="oracle">Oracle</option>
        </select>
      </label>
      <div className="mt-4 border-t border-[#2b424b] pt-4">
        <h3 className="flex items-center gap-2 text-xs font-semibold text-white"><Crosshair size={14} className="text-amber-300" /> Disturbance queue</h3>
        <form onSubmit={stage} className="mt-3">
          <fieldset disabled={disabled || runClosed} className="grid min-w-0 grid-cols-2 gap-2 disabled:opacity-55">
            <label className={label}>Disturbance<select className={field} value={type} onChange={event => setType(event.target.value as DisturbanceType)}>
              {Object.entries(names).map(([id, name]) => <option key={id} value={id}
                disabled={id === "DYNAMICS_CHANGE" && state.flight_controller === "kinematic"}>{name}</option>)}
            </select></label>
            <label className={label}>At mission second<input name="time" className={field} type="number" step="0.1" min="0"
              max={state.duration_seconds} placeholder="Next tick" /></label>
            {type === "UAV_FAILURE" || type === "DYNAMICS_CHANGE" ? (
              <>
                <label className={`${label} ${type === "UAV_FAILURE" ? "col-span-2" : ""}`}>Vehicle<select name="uav" className={field}>
                  {type === "DYNAMICS_CHANGE" && <option value="all">All vehicles</option>}
                  {uavs.map(id => <option key={id}>{id}</option>)}
                </select></label>
                {type === "DYNAMICS_CHANGE" && <label className={label}>Perturbation
                  <select name="perturbation" className={field}><option value="thrust">Thrust loss</option><option value="payload">Payload increase</option><option value="combined">Combined</option></select>
                </label>}
              </>
            ) : type === "NEW_PRIORITY_POI" ? (
              <>
                <label className={label}>PoI ID<input name="id" className={field} required pattern="[a-zA-Z0-9_\-]+" maxLength={48} placeholder="emergency_02" /></label>
                <label className={label}>Priority<input name="priority" className={field} type="number" min="0" max="1" step="0.01" defaultValue="1" required /></label>
                <div className="col-span-2 grid grid-cols-3 gap-2">
                  {["x", "y", "z"].map((axis, index) => <label key={axis} className={label}>{axis.toUpperCase()} (m)
                    <input name={axis} className={field} type="number" min={state.geofence?.min[index]} max={state.geofence?.max[index]}
                      step="any" defaultValue={index === 2 ? (state.geofence ? (state.geofence.min[2] + state.geofence.max[2]) / 2 : 30) : state.gcs.position[index]} required />
                  </label>)}
                </div>
              </>
            ) : (
              <>
                {["a", "b"].map((name, i) => <label key={name} className={label}>Endpoint {name.toUpperCase()}
                  <select name={name} className={field} defaultValue={nodes[i]}>
                    {nodes.map(id => <option value={id} key={id}>{id === "__gcs__" ? "Ground station" : id}</option>)}
                  </select>
                </label>)}
                <label className={`${label} ${type === "LINK_OUTAGE" ? "col-span-2" : ""}`}>Duration (s)<input name="duration" className={field} type="number" min="0.1" max="3600" step="0.1" defaultValue="15" required /></label>
                {type === "LINK_DEGRADATION" && <>
                  <label className={label}>Packet loss (%)<input name="loss" className={field} type="number" min="0" max="100" step="1" defaultValue="65" required /></label>
                  <label className={`${label} col-span-2`}>Added latency (ms)<input name="delay" className={field} type="number" min="0" max="60000" defaultValue="40" required /></label>
                </>}
              </>
            )}
            <button type="submit" className={`${button} col-span-2`} disabled={draft.length >= 20}>Add to queue</button>
          </fieldset>
        </form>
        {draft.length > 0 && (
          <ul className="mt-2 max-h-36 space-y-1 overflow-auto" aria-label="Queued disturbances">
            {draft.map((effect, i) => <li key={i} className="flex items-center justify-between gap-2 rounded bg-[#192a30] px-2 py-1.5 text-xs">
              <span>{names[effect.type]} · {effect.uav_id ?? effect.link?.join(" ↔ ") ?? effect.poi_id} · {effect.time ?? "next tick"}</span>
              <button aria-label={`Remove queued disturbance ${i + 1}`} disabled={pending}
                onClick={() => setDraft(previous => previous.filter((_, index) => index !== i))}><Trash2 size={13} /></button>
            </li>)}
          </ul>
        )}
        <button className={`${button} mt-2 w-full border-amber-600/60 bg-amber-950/35 text-amber-100`} disabled={disabled || runClosed || !draft.length}
          onClick={() => void request<{ scheduled: number[] }>("/api/disturbances/inject", { run_id: runId, events: draft }, data => {
            setDraft([]);
            setFeedback(`Queued for ${data.scheduled.map(time => `T+${time.toFixed(1)}s`).join(", ")}. Watch the event timeline for execution.`);
          })}><Clock3 size={14} /> Schedule batch</button>
      </div>
      {error && <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p>}
      {feedback && <p role="status" className="mt-3 text-xs text-teal-200">{feedback}</p>}
      {!enabled && <p className="mt-3 text-xs text-amber-200">Controls require current simulation telemetry.</p>}
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Download, Film, Pause, Play, Save, X } from "lucide-react";
import { backendRequest } from "@/hooks/useSwarmWebSocket";
import type { SwarmState } from "@/types/swarm";

type RunMeta = {
  session_id: string; scenario: string; seed: number; frames: number;
  first_ts: number; last_ts: number; source_revision: string | null; flight_controller: string;
};
export type Recording = { meta: RunMeta; frames: SwarmState[]; events: unknown[]; schedule: unknown[] };

export function downloadFile(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const button = "inline-flex items-center justify-center gap-2 rounded-md border border-[#38515a] px-3 py-2 text-xs text-slate-100 hover:bg-[#253940] disabled:opacity-40";

export default function ReplayScrubber({ live, canSave, recording, onRecording, index, onIndex }: {
  live: SwarmState; canSave: boolean; recording: Recording | null;
  onRecording: (run: Recording | null) => void; index: number; onIndex: (index: number) => void;
}) {
  const [runs, setRuns] = useState<RunMeta[]>([]);
  const [selected, setSelected] = useState("");
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const frames = recording?.frames;
  const current = frames?.[index] ?? live;
  const next = frames?.[index + 1];

  useEffect(() => {
    if (!canSave) return;
    const abort = new AbortController();
    backendRequest<{ runs: RunMeta[] }>("/api/runs", undefined, abort.signal)
      .then(result => setRuns(result.runs))
      .catch(error => { if (!abort.signal.aborted) setMessage(error.message); });
    return () => abort.abort();
  }, [canSave]);

  useEffect(() => {
    if (!playing || !next) return;
    const timer = setTimeout(() => onIndex(index + 1), Math.max(16, (next.timestamp - current.timestamp) * 1000 / speed));
    return () => clearTimeout(timer);
  }, [playing, next, current.timestamp, index, onIndex, speed]);

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const meta = await backendRequest<RunMeta>("/api/runs/save", { run_id: live.metrics.session_id });
      setRuns(previous => [meta, ...previous.filter(run => run.session_id !== meta.session_id)]);
      setSelected(meta.session_id);
      setMessage(`Saved ${meta.frames} telemetry frames through T+${meta.last_ts.toFixed(1)}s.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save recording.");
    } finally {
      setBusy(false);
    }
  }

  async function load() {
    setBusy(true);
    setMessage("");
    setPlaying(false);
    try {
      const run = await backendRequest<Recording>(`/api/runs/${encodeURIComponent(selected)}`);
      if (!run.frames?.length) throw new Error("The recording contains no frames.");
      onIndex(0);
      onRecording(run);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load recording.");
    } finally {
      setBusy(false);
    }
  }

  function exportRun() {
    if (!recording) return;
    downloadFile(`ares-${recording.meta.session_id}.json`, JSON.stringify(recording), "application/json");
  }

  return (
    <section className="rounded-xl border border-[#2b424b] bg-[#101c23] p-4" aria-label="Simulation replay">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><Film size={16} className="text-teal-300" /> Recorded runs</h2>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={!canSave || busy || !!recording} onClick={() => void save()}><Save size={14} /> Save current run</button>
          <select aria-label="Saved run" className="max-w-64 rounded-md border border-[#38515a] bg-[#14252d] px-2 py-1 text-xs" value={selected}
            disabled={busy} onChange={event => setSelected(event.target.value)}>
            <option value="">Select recording</option>
            {runs.map(run => <option key={run.session_id} value={run.session_id}>{run.scenario} · seed {run.seed} · {run.last_ts.toFixed(1)}s · {run.session_id.slice(0, 7)}</option>)}
          </select>
          <button className={button} disabled={!selected || busy} onClick={() => void load()}>Load replay</button>
        </div>
      </div>
      {recording && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[#2b424b] pt-3">
          <button className={button} onClick={() => {
            if (!next) { onIndex(0); setPlaying(true); } else setPlaying(!playing);
          }}>{playing && next ? <Pause size={14} /> : <Play size={14} />}{playing && next ? "Pause" : "Play"}</button>
          <span className="min-w-20 font-mono text-xs text-teal-200">T+{current.timestamp.toFixed(1)}s</span>
          <input type="range" aria-label="Replay frame" min="0" max={recording.frames.length - 1} value={index} className="min-w-28 flex-1 accent-teal-400"
            onChange={event => { setPlaying(false); onIndex(Number(event.target.value)); }} />
          <select aria-label="Playback speed" className="rounded border border-[#38515a] bg-[#14252d] p-1.5 text-xs" value={speed}
            onChange={event => setSpeed(Number(event.target.value))}>
            {[0.25, 0.5, 1, 2, 4].map(value => <option key={value} value={value}>{value}×</option>)}
          </select>
          <button className={button} onClick={exportRun}><Download size={14} /> Run JSON</button>
          <button className={button} onClick={() => { setPlaying(false); onRecording(null); }}><X size={14} /> Exit replay</button>
          <p className="basis-full text-xs text-slate-400">Seed {recording.meta.seed} · {recording.meta.flight_controller} · source {recording.meta.source_revision?.slice(0, 8) ?? "unavailable"}</p>
        </div>
      )}
      {message && <p role="status" className="mt-2 text-xs text-slate-300">{message}</p>}
    </section>
  );
}

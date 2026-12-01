"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Zap,
  Save,
  Download,
  FolderOpen,
  ChevronUp,
  X,
  AlertTriangle,
  Trash2,
  Clock3,
} from "lucide-react";
import { backendRequest } from "@/hooks/useSwarmWebSocket";
import { STATUS_COLORS } from "@/lib/status";
import type { SwarmState, EventLogEntry } from "@/types/swarm";
import { Kbd } from "@/components/ui";

export type RunMeta = {
  session_id: string;
  scenario: string;
  seed: number;
  frames: number;
  first_ts: number;
  last_ts: number;
  source_revision: string | null;
  flight_controller: string;
};

export type Recording = {
  meta: RunMeta;
  frames: SwarmState[];
  events: unknown[];
  schedule: unknown[];
};

interface ScenarioInfo {
  id: string;
  name: string;
  uav_count?: number;
  seed?: number;
}

interface BottomDockProps {
  live: SwarmState;
  frames: readonly SwarmState[];
  events: EventLogEntry[];
  canControl: boolean;
  incidentActive?: boolean;
  recording: Recording | null;
  onRecording: (rec: Recording | null) => void;
  replayIndex: number;
  onReplayIndex: (index: number) => void;
  onInject: (type: string, target?: string, params?: Record<string, unknown>) => void;
  onSetFlight: (mode: "kinematic" | "nominal" | "adaptive" | "oracle") => void;
  onSelectScenario: (scenario: string, seed?: number | null) => void;
  onPause: () => void;
  onResume: () => void;
  onStop?: () => void;
  onReset: () => void;
}

export function downloadJsonFile(name: string, data: string) {
  const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BottomDock({
  live,
  frames,
  events,
  canControl,
  incidentActive = false,
  recording,
  onRecording,
  replayIndex,
  onReplayIndex,
  onInject,
  onSetFlight,
  onSelectScenario,
  onPause,
  onResume,
  onStop,
  onReset,
}: BottomDockProps) {
  // Scrubber & Playback state
  const [speed, setSpeed] = useState<number>(1);
  const [playing, setPlaying] = useState<boolean>(false);
  const isReplay = !!recording;

  // Popover menus state
  const [injectOpen, setInjectOpen] = useState(false);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  const [runsList, setRunsList] = useState<RunMeta[]>([]);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [scenariosList, setScenariosList] = useState<ScenarioInfo[]>([]);

  // Inject Presets local form states
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [selectedUav, setSelectedUav] = useState<string>("uav_01");
  const [linkA, setLinkA] = useState<string>("__gcs__");
  const [linkB, setLinkB] = useState<string>("uav_01");
  const [poiPriority, setPoiPriority] = useState<number>(0.9);
  const [flightTarget, setFlightTarget] = useState<"kinematic" | "nominal" | "adaptive" | "oracle">("adaptive");
  const [flightConfirm, setFlightConfirm] = useState(false);
  const [seedInput, setSeedInput] = useState<string>(live.seed?.toString() ?? "42");
  const [advancedMode, setAdvancedMode] = useState(false);
  const [advType, setAdvType] = useState<"UAV_FAILURE" | "LINK_OUTAGE" | "LINK_DEGRADATION" | "NEW_PRIORITY_POI" | "DYNAMICS_CHANGE">("LINK_OUTAGE");
  const [advTime, setAdvTime] = useState("");
  const [advQueue, setAdvQueue] = useState<Array<Record<string, unknown>>>([]);
  const [advFeedback, setAdvFeedback] = useState("");

  const uavIds = Object.keys(live.uavs);
  const nodeOptions = ["__gcs__", ...uavIds];

  // Fetch scenarios and runs on load
  useEffect(() => {
    if (!canControl) return;
    const abort = new AbortController();
    backendRequest<{ scenarios: ScenarioInfo[] }>("/api/scenarios", undefined, abort.signal)
      .then((data) => setScenariosList(data.scenarios))
      .catch(() => { });
    backendRequest<{ runs: RunMeta[] }>("/api/runs", undefined, abort.signal)
      .then((data) => setRunsList(data.runs))
      .catch(() => { });
    return () => abort.abort();
  }, [canControl]);

  // Replay frame ticker
  useEffect(() => {
    if (!playing || !recording) return;
    const nextIdx = replayIndex + 1;
    if (nextIdx >= recording.frames.length) {
      const endTimer = setTimeout(() => setPlaying(false), 0);
      return () => clearTimeout(endTimer);
    }
    const currT = recording.frames[replayIndex].timestamp;
    const nextT = recording.frames[nextIdx].timestamp;
    const delay = Math.max(16, ((nextT - currT) * 1000) / speed);
    const timer = setTimeout(() => onReplayIndex(nextIdx), delay);
    return () => clearTimeout(timer);
  }, [playing, recording, replayIndex, speed, onReplayIndex]);

  // Global hotkeys: Space = play/pause, I = toggle inject
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        if (isReplay) {
          setPlaying((p) => !p);
        } else {
          live.is_paused ? onResume() : onPause();
        }
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        setInjectOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isReplay, live.is_paused, onPause, onResume]);

  // Calculate timeline track metrics
  const minTime = frames.length ? frames[0].timestamp : 0;
  const maxTime = frames.length ? frames[frames.length - 1].timestamp : Math.max(1, live.timestamp);
  const currentTime = isReplay && recording ? recording.frames[replayIndex]?.timestamp ?? 0 : live.timestamp;
  const duration = Math.max(1, maxTime - minTime);
  const playheadPct = Math.min(100, Math.max(0, ((currentTime - minTime) / duration) * 100));

  const handleScrubberClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const pct = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = minTime + pct * duration;

    // If live, convert frames history to recording to enter replay
    if (!recording) {
      const rec: Recording = {
        meta: {
          session_id: live.metrics.session_id,
          scenario: live.scenario,
          seed: live.seed ?? 0,
          frames: frames.length,
          first_ts: minTime,
          last_ts: maxTime,
          source_revision: null,
          flight_controller: live.flight_controller ?? "nominal",
        },
        frames: [...frames],
        events: [...events],
        schedule: [],
      };
      onRecording(rec);
      // find nearest frame index
      let bestIdx = 0;
      let minDiff = Infinity;
      frames.forEach((f, idx) => {
        const diff = Math.abs(f.timestamp - targetTime);
        if (diff < minDiff) {
          minDiff = diff;
          bestIdx = idx;
        }
      });
      onReplayIndex(bestIdx);
    } else {
      let bestIdx = 0;
      let minDiff = Infinity;
      recording.frames.forEach((f, idx) => {
        const diff = Math.abs(f.timestamp - targetTime);
        if (diff < minDiff) {
          minDiff = diff;
          bestIdx = idx;
        }
      });
      onReplayIndex(bestIdx);
    }
  };

  const handleExitReplay = () => {
    setPlaying(false);
    onRecording(null);
  };

  const handleSaveRun = async () => {
    try {
      const meta = await backendRequest<RunMeta>("/api/runs/save", {
        run_id: live.metrics.session_id,
      });
      setRunsList((prev) => [meta, ...prev.filter((r) => r.session_id !== meta.session_id)]);
      setSelectedRunId(meta.session_id);
    } catch { }
  };

  const handleLoadRun = async () => {
    if (!selectedRunId) return;
    try {
      const run = await backendRequest<Recording>(`/api/runs/${encodeURIComponent(selectedRunId)}`);
      if (run.frames?.length) {
        onReplayIndex(0);
        onRecording(run);
        setRunsOpen(false);
      }
    } catch { }
  };

  const handleExportJson = () => {
    if (!recording) return;
    downloadJsonFile(
      `ares-${recording.meta.session_id}.json`,
      JSON.stringify(recording, null, 2)
    );
  };

  return (
    <footer
      className={`w-full h-14 shrink-0 border-t border-rule bg-bg px-4 flex items-center justify-between gap-3 select-none z-20 text-xs font-mono transition-opacity duration-500 ${
        incidentActive ? "opacity-45" : "opacity-100"
      }`}
    >
      {/* 1. Left Controls: Simulation Play/Pause, Stop, Reset, Inject, Scenarios */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={() => {
            if (isReplay) {
              setPlaying((p) => !p);
            } else {
              live.is_paused ? onResume() : onPause();
            }
          }}
          className={`h-7 px-2 rounded-[2px] border border-rule flex items-center gap-1 text-fg hover:bg-white/5 transition-colors cursor-pointer ${(!isReplay && !live.is_paused) || (isReplay && playing) ? "border-healthy text-healthy" : ""
            }`}
          title="Play / Pause [Space]"
          aria-label="Play or Pause"
        >
          {(!isReplay && !live.is_paused) || (isReplay && playing) ? (
            <>
              <Pause size={12} /> <span className="text-xs font-sans">Pause</span>
            </>
          ) : (
            <>
              <Play size={12} /> <span className="text-xs font-sans">Play</span>
            </>
          )}
        </button>

        {onStop && (
          <button
            onClick={onStop}
            disabled={!canControl || isReplay || live.mission_status === "FINISHED" || live.mission_status === "STOPPED"}
            className="h-7 px-2 rounded-[2px] border border-rule text-dim hover:text-fg hover:bg-white/5 flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40"
            title="Stop Simulation"
            aria-label="Stop simulation"
          >
            <Square size={12} />
          </button>
        )}

        <button
          onClick={onReset}
          className="h-7 px-2 rounded-[2px] border border-rule text-dim hover:text-fg hover:bg-white/5 flex items-center gap-1 cursor-pointer transition-colors"
          title="Reset Simulation"
          aria-label="Reset simulation"
        >
          <RotateCcw size={12} />
        </button>

        {/* INJECT POPOVER */}
        <div className="relative">
          <button
            onClick={() => setInjectOpen((v) => !v)}
            className={`h-7 px-2.5 rounded-[2px] border flex items-center gap-1.5 transition-colors cursor-pointer ${injectOpen
              ? "border-hot bg-hot/10 text-hot font-semibold"
              : "border-rule text-fg hover:bg-white/5"
              }`}
            title="Inject Disturbance [I]"
            aria-label="Inject disturbance"
          >
            <Zap size={12} className="text-hot" />
            <span className="font-sans text-[11px]">Inject</span>
            <Kbd className="text-[9px] py-0 px-1 border-none bg-white/10">I</Kbd>
          </button>

          {injectOpen && (
            <div className="absolute bottom-full left-0 mb-2 w-80 rounded-[3px] border border-rule bg-bg p-3 shadow-2xl z-50 space-y-2.5 font-sans max-h-[75vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-rule pb-2">
                <span className="font-mono text-xs font-bold text-hot uppercase">
                  Inject Disturbance
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setAdvancedMode((v) => !v);
                      setAdvFeedback("");
                    }}
                    className="text-xs font-mono text-dim hover:text-fg underline cursor-pointer"
                  >
                    {advancedMode ? "Presets" : "Advanced…"}
                  </button>
                  <button
                    onClick={() => setInjectOpen(false)}
                    className="text-dim hover:text-fg cursor-pointer"
                    aria-label="Close inject popover"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {advancedMode ? (
                <div className="space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={advType}
                      onChange={(e) => setAdvType(e.target.value as typeof advType)}
                      className="rounded-[2px] border border-rule bg-bg px-2 py-1 font-mono text-xs text-fg"
                    >
                      <option value="UAV_FAILURE">UAV failure</option>
                      <option value="LINK_OUTAGE">Link outage</option>
                      <option value="LINK_DEGRADATION">Degrade link</option>
                      <option value="NEW_PRIORITY_POI">Emergency PoI</option>
                      <option value="DYNAMICS_CHANGE">Perturbation</option>
                    </select>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      placeholder="T+s (next)"
                      value={advTime}
                      onChange={(e) => setAdvTime(e.target.value)}
                      className="rounded-[2px] border border-rule bg-bg px-2 py-1 font-mono text-xs text-fg"
                    />
                  </div>

                  {(advType === "UAV_FAILURE" || advType === "DYNAMICS_CHANGE") && (
                    <select
                      value={selectedUav}
                      onChange={(e) => setSelectedUav(e.target.value)}
                      className="w-full rounded-[2px] border border-rule bg-bg px-2 py-1 font-mono text-xs text-fg"
                    >
                      {uavIds.map((id) => (
                        <option key={id} value={id}>
                          {id.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  )}

                  {(advType === "LINK_OUTAGE" || advType === "LINK_DEGRADATION") && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={linkA}
                        onChange={(e) => setLinkA(e.target.value)}
                        className="rounded-[2px] border border-rule bg-bg px-1.5 py-1 font-mono text-xs text-fg"
                      >
                        {nodeOptions.map((n) => (
                          <option key={n} value={n}>{n.toUpperCase()}</option>
                        ))}
                      </select>
                      <select
                        value={linkB}
                        onChange={(e) => setLinkB(e.target.value)}
                        className="rounded-[2px] border border-rule bg-bg px-1.5 py-1 font-mono text-xs text-fg"
                      >
                        {nodeOptions.map((n) => (
                          <option key={n} value={n}>{n.toUpperCase()}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    onClick={() => {
                      const t = advTime === "" ? undefined : Number(advTime);
                      const ev: Record<string, unknown> = { type: advType, ...(t !== undefined ? { time: t } : {}) };
                      if (advType === "UAV_FAILURE") ev.uav_id = selectedUav;
                      else if (advType === "DYNAMICS_CHANGE") { ev.uav_id = selectedUav; ev.alpha = 0.75; }
                      else if (advType === "NEW_PRIORITY_POI") {
                        ev.poi_id = `poi_em_${Math.floor(Math.random() * 90 + 10)}`;
                        ev.position = [200, 200, 40];
                        ev.priority = poiPriority;
                      } else {
                        if (linkA === linkB) return;
                        ev.link = [linkA, linkB];
                        ev.duration = 20;
                        if (advType === "LINK_DEGRADATION") { ev.packet_loss = 0.65; ev.delay_ms = 40; }
                      }
                      setAdvQueue((q) => [...q, ev]);
                    }}
                    className="w-full py-1 border border-rule hover:border-hot text-xs text-fg rounded-[2px]"
                  >
                    Add to Batch Queue ({advQueue.length})
                  </button>

                  {advQueue.length > 0 && (
                    <ul className="max-h-24 overflow-y-auto space-y-1">
                      {advQueue.map((item, idx) => (
                        <li key={idx} className="flex items-center justify-between px-2 py-1 border border-rule/60 rounded-[2px] text-xs font-mono">
                          <span className="truncate">{String(item.type)} · {String(item.uav_id ?? (Array.isArray(item.link) ? item.link.join("↔") : item.poi_id ?? ""))}</span>
                          <button onClick={() => setAdvQueue((q) => q.filter((_, i) => i !== idx))} aria-label="Remove queued event">
                            <Trash2 size={12} className="text-dim hover:text-fg" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <button
                    disabled={!advQueue.length || !canControl}
                    onClick={async () => {
                      try {
                        const res = await backendRequest<{ scheduled: number[] }>("/api/disturbances/inject", {
                          run_id: live.metrics.session_id,
                          events: advQueue,
                        });
                        setAdvQueue([]);
                        setAdvFeedback(`Scheduled ${res.scheduled.length} event(s)`);
                      } catch { }
                    }}
                    className="w-full py-1.5 bg-hot text-bg font-semibold text-xs rounded-[2px] flex items-center justify-center gap-1 disabled:opacity-40"
                  >
                    <Clock3 size={12} /> Schedule Batch
                  </button>
                  {advFeedback && <p className="text-xs font-mono text-healthy">{advFeedback}</p>}
                </div>
              ) : (
                <>
                  {/* Preset 1: Kill UAV */}
                  <div className="p-2 border border-rule rounded-[2px] space-y-1.5 bg-white/[0.01]">
                    <span className="text-xs font-semibold text-fg block">Kill a UAV</span>
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedUav}
                        onChange={(e) => setSelectedUav(e.target.value)}
                        className="flex-1 rounded-[2px] border border-rule bg-bg px-2 py-1 text-xs font-mono text-fg"
                      >
                        {uavIds.map((id) => (
                          <option key={id} value={id}>
                            {id.toUpperCase()}
                          </option>
                        ))}
                      </select>
                      {confirmAction === `kill_${selectedUav}` ? (
                        <button
                          onClick={() => {
                            onInject("UAV_FAILURE", selectedUav);
                            setConfirmAction(null);
                            setInjectOpen(false);
                          }}
                          className="px-2 py-1 bg-danger text-bg text-xs font-semibold rounded-[2px]"
                        >
                          Confirm Kill
                        </button>
                      ) : (
                        <button
                          onClick={() => setConfirmAction(`kill_${selectedUav}`)}
                          className="px-2 py-1 border border-rule hover:border-danger text-xs text-dim hover:text-danger rounded-[2px]"
                        >
                          Inject
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Preset 2: Cut / Degrade RF Link */}
                  <div className="p-2 border border-rule rounded-[2px] space-y-1.5 bg-white/[0.01]">
                    <span className="text-xs font-semibold text-fg block">Cut or Degrade RF Link</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={linkA}
                        onChange={(e) => setLinkA(e.target.value)}
                        className="rounded-[2px] border border-rule bg-bg px-1.5 py-1 text-xs font-mono text-fg"
                      >
                        {nodeOptions.map((n) => (
                          <option key={n} value={n}>
                            {n.toUpperCase()}
                          </option>
                        ))}
                      </select>
                      <select
                        value={linkB}
                        onChange={(e) => setLinkB(e.target.value)}
                        className="rounded-[2px] border border-rule bg-bg px-1.5 py-1 text-xs font-mono text-fg"
                      >
                        {nodeOptions.map((n) => (
                          <option key={n} value={n}>
                            {n.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => {
                          if (linkA === linkB) return;
                          onInject("LINK_OUTAGE", undefined, { link: [linkA, linkB], duration: 30 });
                          setInjectOpen(false);
                        }}
                        className="py-1 border border-rule hover:border-danger text-xs text-dim hover:text-fg rounded-[2px]"
                      >
                        Cut Link (30s)
                      </button>
                      <button
                        onClick={() => {
                          if (linkA === linkB) return;
                          onInject("LINK_DEGRADATION", undefined, {
                            link: [linkA, linkB],
                            duration: 30,
                            packet_loss: 0.65,
                            delay_ms: 40,
                          });
                          setInjectOpen(false);
                        }}
                        className="py-1 border border-rule hover:border-degraded text-xs text-dim hover:text-fg rounded-[2px]"
                      >
                        Degrade (65% loss)
                      </button>
                    </div>
                  </div>

                  {/* Preset 3: Emergency PoI */}
                  <div className="p-2 border border-rule rounded-[2px] space-y-1.5 bg-white/[0.01]">
                    <span className="text-xs font-semibold text-fg block">Emergency Survivor PoI</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-dim">Priority:</span>
                      <input
                        type="range"
                        min="0.5"
                        max="1.0"
                        step="0.05"
                        value={poiPriority}
                        onChange={(e) => setPoiPriority(Number(e.target.value))}
                        className="flex-1 accent-hot"
                      />
                      <span className="font-mono text-xs text-hot">{poiPriority.toFixed(2)}</span>
                    </div>
                    <button
                      onClick={() => {
                        const rndX = 150 + Math.random() * 200;
                        const rndY = 150 + Math.random() * 200;
                        onInject("NEW_PRIORITY_POI", undefined, {
                          poi_id: `poi_em_${Math.floor(Math.random() * 90 + 10)}`,
                          position: [rndX, rndY, 40],
                          priority: poiPriority,
                        });
                        setInjectOpen(false);
                      }}
                      className="w-full py-1 border border-rule hover:border-hot text-xs text-dim hover:text-fg rounded-[2px]"
                    >
                      Spawn Priority PoI
                    </button>
                  </div>

                  {/* Preset 4: Flight Perturbation */}
                  <div className="p-2 border border-rule rounded-[2px] space-y-1.5 bg-white/[0.01]">
                    <span className="text-xs font-semibold text-fg block">Adaptive Perturbation</span>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        onClick={() => {
                          onInject("DYNAMICS_CHANGE", selectedUav, { alpha: 0.75 });
                          setInjectOpen(false);
                        }}
                        className="py-1 border border-rule rounded-[2px] text-xs hover:text-hot"
                      >
                        Thrust
                      </button>
                      <button
                        onClick={() => {
                          onInject("DYNAMICS_CHANGE", selectedUav, { mass: 1.25 });
                          setInjectOpen(false);
                        }}
                        className="py-1 border border-rule rounded-[2px] text-xs hover:text-hot"
                      >
                        Payload
                      </button>
                      <button
                        onClick={() => {
                          onInject("DYNAMICS_CHANGE", selectedUav, { alpha: 0.7, mass: 1.3, drag_coeff: 0.18 });
                          setInjectOpen(false);
                        }}
                        className="py-1 border border-rule rounded-[2px] text-xs hover:text-hot"
                      >
                        Severe
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* SCENARIO & CONTROLLER POPOVER */}
        <div className="relative">
          <button
            onClick={() => setScenarioOpen((v) => !v)}
            className="h-7 px-2 rounded-[2px] border border-rule text-dim hover:text-fg hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            title="Scenario & Controller"
          >
            <span className="font-sans text-[11px]">Scenario</span>
            <ChevronUp size={11} />
          </button>

          {scenarioOpen && (
            <div className="absolute bottom-full left-0 mb-2 w-72 rounded-[3px] border border-rule bg-bg p-3 shadow-2xl z-50 space-y-3 font-sans">
              <div className="flex items-center justify-between border-b border-rule pb-2">
                <span className="font-mono text-xs font-bold text-fg uppercase">
                  Environment & Flight Model
                </span>
                <button
                  onClick={() => setScenarioOpen(false)}
                  className="text-dim hover:text-fg cursor-pointer"
                  aria-label="Close scenario popover"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-dim">Scenario Selection:</span>
                  <label className="flex items-center gap-1 text-xs text-dim font-mono">
                    Seed
                    <input
                      type="number"
                      min={0}
                      max={4294967295}
                      value={seedInput}
                      onChange={(e) => setSeedInput(e.target.value)}
                      className="w-16 rounded-[2px] border border-rule bg-bg px-1.5 py-0.5 text-xs font-mono text-fg"
                    />
                  </label>
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {scenariosList.map((sc) => (
                    <button
                      key={sc.id}
                      onClick={() => {
                        const parsedSeed = seedInput.trim() === "" ? sc.seed ?? null : Number(seedInput);
                        onSelectScenario(sc.id, Number.isFinite(parsedSeed) ? parsedSeed : sc.seed ?? null);
                        setScenarioOpen(false);
                      }}
                      className={`w-full text-left px-2 py-1 rounded-[2px] border text-xs flex justify-between ${live.scenario === sc.id
                        ? "border-hot bg-hot/10 text-hot font-medium"
                        : "border-rule/60 text-dim hover:text-fg hover:bg-white/5"
                        }`}
                    >
                      <span>{sc.name}</span>
                      <span className="font-mono text-xs text-dim">s:{sc.seed ?? 42}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Controller Switch with Confirmation */}
              <div className="space-y-1.5 pt-2 border-t border-rule">
                <span className="text-xs text-dim block">Flight Controller Switch:</span>
                <div className="grid grid-cols-2 gap-1 font-mono text-xs">
                  {(["kinematic", "nominal", "adaptive", "oracle"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        setFlightTarget(m);
                        setFlightConfirm(true);
                      }}
                      className={`py-1 rounded-[2px] border ${live.flight_controller === m
                        ? "border-healthy bg-healthy/10 text-healthy"
                        : "border-rule text-dim hover:text-fg"
                        }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                {flightConfirm && (
                  <div className="mt-2 p-2 border border-hot/60 bg-hot/10 rounded-[2px] space-y-1.5">
                    <span className="text-xs text-hot font-medium flex items-center gap-1">
                      <AlertTriangle size={12} /> Switch to {flightTarget}? (Resets Sim)
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          onSetFlight(flightTarget);
                          setFlightConfirm(false);
                          setScenarioOpen(false);
                        }}
                        className="px-2 py-0.5 bg-hot text-bg font-bold rounded-[2px] text-xs"
                      >
                        Confirm
                      </button>
                      <button
                        onClick={() => setFlightConfirm(false)}
                        className="px-2 py-0.5 border border-rule text-dim text-xs rounded-[2px]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Center: Scrubbing Timeline Track with Event Markers */}
      <div className="flex-1 min-w-[200px] flex items-center gap-3">
        <span className="text-[11px] font-mono text-dim shrink-0">
          T+{currentTime.toFixed(1)}s
        </span>

        <div
          onClick={handleScrubberClick}
          className="relative flex-1 h-6 flex items-center cursor-pointer group"
          title="Click to seek / enter replay buffer"
        >
          {/* Track background: hairline in dim token color, no orange fill */}
          <div className="w-full h-[1px] bg-dim/40 group-hover:bg-dim/70 transition-colors relative" />

          {/* Event Ticks on Track (only 4 marker types, coalesced within 1s) */}
          {(() => {
            const MARKER_MAP: Record<string, { color: string; label: string }> = {
              UAV_FAILURE_INJECTED: { color: STATUS_COLORS.danger, label: "Fault" },
              UAV_FAILURE_DETECTED: { color: STATUS_COLORS.danger, label: "Fault" },
              LINK_OUTAGE: { color: STATUS_COLORS.danger, label: "Outage" },
              LINK_DEGRADED: { color: STATUS_COLORS.degraded, label: "Degraded" },
              RECOVERY_COMPLETED: { color: STATUS_COLORS.healthy, label: "Recovered" },
              PRIORITY_ESCALATED: { color: STATUS_COLORS.backupRelay, label: "Emergency PoI" },
              NEW_PRIORITY_POI: { color: STATUS_COLORS.backupRelay, label: "Emergency PoI" },
            };
            const coalesced: Array<{ timestamp: number; color: string; titles: string[]; key: string | number }> = [];
            for (const evt of events) {
              const m = MARKER_MAP[evt.event_type ?? ""];
              if (!m) continue;
              const prev = coalesced.at(-1);
              if (prev && Math.abs(evt.timestamp - prev.timestamp) < 1.0) {
                prev.titles.push(`T+${evt.timestamp.toFixed(1)}s: ${evt.title.replaceAll("_", " ")}`);
              } else {
                coalesced.push({
                  timestamp: evt.timestamp,
                  color: m.color,
                  titles: [`T+${evt.timestamp.toFixed(1)}s: ${evt.title.replaceAll("_", " ")}`],
                  key: evt.seq ?? evt.timestamp,
                });
              }
            }
            return coalesced.map((mk) => {
              const posPct = Math.min(100, Math.max(0, ((mk.timestamp - minTime) / duration) * 100));
              return (
                <span
                  key={mk.key}
                  style={{ left: `${posPct}%`, backgroundColor: mk.color }}
                  title={mk.titles.join("\n")}
                  className="absolute top-1.5 bottom-1.5 w-[2px] pointer-events-auto hover:scale-y-125 transition-transform"
                />
              );
            });
          })()}

          {/* Bright Playhead thumb */}
          <span
            style={{ left: `${playheadPct}%` }}
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-1.5 rounded-[1px] bg-fg shadow-md pointer-events-none"
          />
        </div>

        <span className="text-[11px] font-mono text-dim shrink-0">
          T+{maxTime.toFixed(1)}s
        </span>
      </div>

      {/* 3. Right: Speed, Replay Exit, and Runs Popover */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Speed selector */}
        {isReplay && (
          <div className="flex items-center gap-1 border border-rule rounded-[2px] p-0.5">
            {[0.25, 0.5, 1, 2, 4].map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={`px-1.5 py-0.5 text-xs rounded-[1px] ${speed === s ? "bg-white/15 text-fg font-bold" : "text-dim hover:text-fg"
                  }`}
              >
                {s}x
              </button>
            ))}
          </div>
        )}

        {/* Exit Replay Button */}
        {isReplay ? (
          <button
            onClick={handleExitReplay}
            className="h-7 px-2 rounded-[2px] border border-fg/40 bg-white/5 text-fg hover:bg-white/10 text-xs font-sans flex items-center gap-1 cursor-pointer"
          >
            <X size={12} /> Exit Replay
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-healthy/40 bg-healthy/10 text-healthy text-xs font-mono font-bold tracking-wider">
            <span className="h-1.5 w-1.5 rounded-full bg-healthy animate-pulse" /> LIVE
          </span>
        )}

        {/* RUNS POPOVER (Save / Load / Export JSON) */}
        <div className="relative">
          <button
            onClick={() => setRunsOpen((v) => !v)}
            className="h-7 px-2 rounded-[2px] border border-rule text-dim hover:text-fg hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            title="Runs & Recordings"
            aria-label="Runs management"
          >
            <FolderOpen size={12} />
            <span className="font-sans text-[11px]">Runs</span>
          </button>

          {runsOpen && (
            <div className="absolute bottom-full right-0 mb-2 w-80 rounded-[3px] border border-rule bg-bg p-3 shadow-2xl z-50 space-y-3 font-sans">
              <div className="flex items-center justify-between border-b border-rule pb-2">
                <span className="font-mono text-xs font-bold text-fg uppercase">
                  Run Telemetry Archives
                </span>
                <button
                  onClick={() => setRunsOpen(false)}
                  className="text-dim hover:text-fg cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveRun}
                  disabled={!canControl || isReplay}
                  className="flex-1 py-1.5 rounded-[2px] border border-rule bg-white/[0.03] hover:bg-white/10 text-xs text-fg flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <Save size={13} /> Save Current Run
                </button>
                {isReplay && (
                  <button
                    onClick={handleExportJson}
                    className="flex-1 py-1.5 rounded-[2px] border border-rule bg-white/[0.03] hover:bg-white/10 text-xs text-fg flex items-center justify-center gap-1"
                  >
                    <Download size={13} /> Export JSON
                  </button>
                )}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-rule">
                <span className="text-[11px] text-dim block">Load Saved Telemetry:</span>
                <select
                  value={selectedRunId}
                  onChange={(e) => setSelectedRunId(e.target.value)}
                  className="w-full rounded-[2px] border border-rule bg-bg px-2 py-1 text-xs font-mono text-fg"
                >
                  <option value="">Select archived run...</option>
                  {runsList.map((r) => (
                    <option key={r.session_id} value={r.session_id}>
                      {r.scenario} · s:{r.seed} · T+{r.last_ts.toFixed(0)}s ({r.session_id.slice(0, 6)})
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleLoadRun}
                  disabled={!selectedRunId}
                  className="w-full py-1 bg-white/10 hover:bg-white/15 text-xs text-fg font-medium rounded-[2px] disabled:opacity-40"
                >
                  Load into Replay Scrubber
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}

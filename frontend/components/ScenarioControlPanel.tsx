"use client";

import React, { useState } from "react";
import { Play, Pause, RotateCcw, ShieldAlert, WifiOff, Siren, Zap } from "lucide-react";

interface ScenarioControlProps {
  isPaused: boolean;
  isConnected: boolean;
  mode: "LIVE_WS" | "INTERNAL_SIM";
  currentScenario?: string;
  onPause: () => void;
  onResume: () => void;
  onReset: () => void;
  onSelectScenario?: (scenario: string) => void;
  onInject: (type: string, target?: string, params?: Record<string, unknown>) => void;
}

export default function ScenarioControlPanel({
  isPaused,
  isConnected,
  mode,
  currentScenario,
  onPause,
  onResume,
  onReset,
  onSelectScenario,
  onInject
}: ScenarioControlProps) {
  const [selectedUavToCrash, setSelectedUavToCrash] = useState("uav_03");

  return (
    <div className="w-full bg-slate-950 rounded-xl border border-slate-800 p-4 flex flex-col gap-3.5">
      {/* Header & Status Indicator */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <Zap className="text-amber-400" size={17} />
          <h4 className="text-xs font-bold text-slate-100 uppercase tracking-wider font-mono">
            Mission & Disturbance Control
          </h4>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              isConnected ? "bg-emerald-400 animate-pulse shadow-[0_0_8px_#10b981]" : "bg-amber-400"
            }`}
          />
          <span className="text-[11px] font-mono text-slate-400">
            {mode === "LIVE_WS" ? (isConnected ? "LIVE BACKEND (10Hz)" : "CONNECTING...") : "INTERNAL SIM ACTIVE"}
          </span>
        </div>
      </div>

      {/* Scenario Selector */}
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider whitespace-nowrap">
          Scenario:
        </span>
        <select
          value={currentScenario || "baseline"}
          onChange={e => onSelectScenario && onSelectScenario(e.target.value)}
          className="flex-1 bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-cyan-500"
        >
          <option value="baseline">Baseline Earthquake (8 UAVs)</option>
          <option value="emergency">Cascading Emergency (9 UAVs)</option>
          <option value="failure">Multi-Failure Stress (10 UAVs)</option>
          <option value="outage">Comms Outage Region (8 UAVs)</option>
          <option value="wide_gap_multihop">Wide Gap Multi-Hop (20 UAVs)</option>
        </select>
      </div>


      {/* Playback Controls */}
      <div className="flex items-center gap-2">
        {isPaused ? (
          <button
            onClick={onResume}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold transition shadow-[0_0_10px_rgba(16,185,129,0.3)]"
          >
            <Play size={14} /> Resume Sim
          </button>
        ) : (
          <button
            onClick={onPause}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono text-xs font-semibold transition border border-slate-700"
          >
            <Pause size={14} /> Pause Sim
          </button>
        )}

        <button
          onClick={onReset}
          className="flex items-center justify-center gap-1.5 py-2 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono text-xs font-semibold transition border border-slate-700"
          title="Reset Scenario"
        >
          <RotateCcw size={14} /> Reset
        </button>
      </div>

      {/* Manual Disturbance Injection Section */}
      <div className="space-y-2">
        <div className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
          Inject Disturbance (Live Resilience Test)
        </div>

        {/* Action 1: Crash Specific UAV */}
        <div className="flex items-center gap-2">
          <select
            value={selectedUavToCrash}
            onChange={e => setSelectedUavToCrash(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-red-500"
          >
            {Array.from({ length: 10 }, (_, i) => {
              const uid = `uav_${(i + 1).toString().padStart(2, "0")}`;
              return (
                <option key={uid} value={uid}>
                  {uid.toUpperCase()} {i < 3 ? "(Relay)" : i === 9 ? "(Backup)" : "(Survey)"}
                </option>
              );
            })}
          </select>
          <button
            onClick={() => onInject("UAV_FAILURE", selectedUavToCrash, { reason: "Manual motor blowout injected by test operator." })}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-red-950/60 hover:bg-red-900/80 border border-red-700 text-red-300 text-xs font-mono font-bold transition"
          >
            <ShieldAlert size={14} /> Inject UAV Crash
          </button>
        </div>

        {/* Action 2: Degrade RF Zone */}
        <button
          onClick={() =>
            onInject("PACKET_LOSS", undefined, {
              center: [1100, 900, 40],
              radius: 400,
              loss_rate: 0.65
            })
          }
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-amber-950/50 hover:bg-amber-900/70 border border-amber-700 text-amber-300 text-xs font-mono font-bold transition"
        >
          <WifiOff size={14} /> Inject RF Packet-Loss Zone
        </button>

        {/* Action 3: Spawn Emergency PoI */}
        <button
          onClick={() =>
            onInject("EMERGENCY_POI", undefined, {
              id: `POI_SOS_${Math.floor(Math.random() * 900 + 100)}`,
              name: "Survivor Flash Beacon Detected",
              position: [1550, 1250, 30],
              priority: 1.0
            })
          }
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-purple-950/50 hover:bg-purple-900/70 border border-purple-700 text-purple-300 text-xs font-mono font-bold transition"
        >
          <Siren size={14} /> Spawn Critical SOS PoI (P=1.0)
        </button>
      </div>
    </div>
  );
}

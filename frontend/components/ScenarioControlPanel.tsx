"use client";

import React, { useState } from "react";
import { Play, Pause, RotateCcw, ShieldAlert, WifiOff, Siren, Zap } from "lucide-react";

interface ScenarioControlProps {
  isPaused: boolean;
  isConnected: boolean;
  mode: "LIVE_WS" | "INTERNAL_SIM";
  currentScenario?: string;
  flightController?: "kinematic" | "nominal" | "adaptive" | "oracle";
  onPause: () => void;
  onResume: () => void;
  onReset: () => void;
  onSelectScenario?: (scenario: string) => void;
  onSetFlight?: (controller: "kinematic" | "nominal" | "adaptive" | "oracle") => void;
  onInject: (type: string, target?: string, params?: Record<string, unknown>) => void;
}

export default function ScenarioControlPanel({
  isPaused,
  isConnected,
  mode,
  currentScenario,
  flightController = "adaptive",
  onPause,
  onResume,
  onReset,
  onSelectScenario,
  onSetFlight,
  onInject
}: ScenarioControlProps) {
  const [selectedUavToCrash, setSelectedUavToCrash] = useState("uav_03");
  const [selectedUavToDegrade, setSelectedUavToDegrade] = useState("uav_01");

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

      {/* Flight Autonomy Controller Selector (Section 4.5) */}
      <div className="space-y-1.5 pt-1 border-t border-slate-800">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
            Flight Controller
          </span>
          <span className="text-[9px] font-mono text-cyan-400 font-semibold">
            {flightController.toUpperCase()}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
          {(["kinematic", "nominal", "adaptive", "oracle"] as const).map(modeKey => {
            const isActive = flightController === modeKey;
            return (
              <button
                key={modeKey}
                onClick={() => onSetFlight && onSetFlight(modeKey)}
                className={`py-1 px-1 rounded text-center border font-bold capitalize transition ${
                  isActive
                    ? "bg-cyan-950 border-cyan-500 text-cyan-300 shadow-[0_0_8px_rgba(6,182,212,0.3)]"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                }`}
                title={`Switch to ${modeKey} controller mode`}
              >
                {modeKey}
              </button>
            );
          })}
        </div>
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

        {/* Action 4: Degrade Vehicle Dynamics (Section 4.5) */}
        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
            <span className="uppercase tracking-wider">Degrade Vehicle Dynamics</span>
            <select
              value={selectedUavToDegrade}
              onChange={e => setSelectedUavToDegrade(e.target.value)}
              className="bg-slate-900 border border-slate-700 text-slate-200 text-[10px] font-mono rounded px-1.5 py-0.5"
            >
              <option value="all">ALL UAVs (Fleet)</option>
              {Array.from({ length: 10 }, (_, i) => {
                const uid = `uav_${(i + 1).toString().padStart(2, "0")}`;
                return <option key={uid} value={uid}>{uid.toUpperCase()}</option>;
              })}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              onClick={() => onInject("DYNAMICS_CHANGE", selectedUavToDegrade, { alpha: 0.75 })}
              className="py-1.5 px-1.5 rounded bg-amber-950/60 hover:bg-amber-900/80 border border-amber-600 text-amber-300 text-[10px] font-mono font-bold transition text-center"
              title="Inject -25% thrust loss (alpha=0.75)"
            >
              Thrust Loss<br /><span className="text-[8px] font-normal text-amber-400/80">&alpha; = 0.75</span>
            </button>

            <button
              onClick={() => onInject("DYNAMICS_CHANGE", selectedUavToDegrade, { mass: 1.25 })}
              className="py-1.5 px-1.5 rounded bg-blue-950/60 hover:bg-blue-900/80 border border-blue-600 text-blue-300 text-[10px] font-mono font-bold transition text-center"
              title="Inject extra payload (+25% mass)"
            >
              Payload<br /><span className="text-[8px] font-normal text-blue-400/80">mass = 1.25</span>
            </button>

            <button
              onClick={() => onInject("DYNAMICS_CHANGE", selectedUavToDegrade, { alpha: 0.70, mass: 1.30, drag_coeff: 0.18 })}
              className="py-1.5 px-1.5 rounded bg-red-950/60 hover:bg-red-900/80 border border-red-600 text-red-300 text-[10px] font-mono font-bold transition text-center"
              title="Inject severe perturbation (alpha=0.7, mass=1.3, Cd=0.18)"
            >
              Severe<br /><span className="text-[8px] font-normal text-red-400/80">&alpha;=0.7, m=1.3</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import React, { useState, useEffect } from "react";
import { useSwarmWebSocket } from "@/hooks/useSwarmWebSocket";
import TacticalMap3D from "@/components/TacticalMap3D";
import NetworkGraphView from "@/components/NetworkGraphView";
import DigitalTwinHUD from "@/components/DigitalTwinHUD";
import MetricsPanel from "@/components/MetricsPanel";
import EventAuditLog from "@/components/EventAuditLog";
import ScenarioControlPanel from "@/components/ScenarioControlPanel";
import ReplayScrubber from "@/components/ReplayScrubber";
import LinkDetailModal from "@/components/LinkDetailModal";
import TelemetryScope from "@/components/TelemetryScope";
import ComparisonView from "@/components/ComparisonView";
import { LinkMetrics, SwarmState } from "@/types/swarm";
import { Shield, Radio, Map, Network, Cpu, AlertCircle, Wifi, Activity, GitCompare } from "lucide-react";

export default function MissionCommandCenter() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const {
    swarmState,
    isConnected,
    mode,
    pause,
    resume,
    reset,
    setFlight,
    selectScenario,
    injectDisturbance
  } = useSwarmWebSocket();

  const [activeTab, setActiveTab] = useState<"MAP_3D" | "NETWORK_GRAPH" | "OSCILLOSCOPE" | "COMPARISON">("MAP_3D");
  const [flightController, setFlightController] = useState<"kinematic" | "nominal" | "adaptive" | "oracle">("adaptive");
  const [selectedUavId, setSelectedUavId] = useState<string | null>(null);
  const [inspectedLink, setInspectedLink] = useState<LinkMetrics | null>(null);
  const [replayFrame, setReplayFrame] = useState<SwarmState | null>(null);
  const displayState = replayFrame ?? swarmState;

  const handleSetFlight = (mode: "kinematic" | "nominal" | "adaptive" | "oracle") => {
    setFlightController(mode);
    setFlight(mode);
  };

  // Network state pill style
  const STATE_BADGES = {
    HEALTHY: "bg-emerald-950/60 text-emerald-400 border-emerald-500/50 shadow-[0_0_10px_rgba(16,185,129,0.2)]",
    DEGRADED: "bg-amber-950/60 text-amber-400 border-amber-500/50 shadow-[0_0_10px_rgba(245,158,11,0.2)]",
    CRITICAL: "bg-red-950/80 text-red-400 border-red-500/70 shadow-[0_0_15px_rgba(239,68,68,0.3)] animate-pulse",
    RECOVERING: "bg-purple-950/80 text-purple-300 border-purple-500/60 shadow-[0_0_12px_rgba(168,85,247,0.3)]"
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center gap-4 font-mono select-none">
        <div className="p-3 rounded-xl bg-cyan-950/80 border border-cyan-500/50 text-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.3)] animate-pulse">
          <Radio size={32} />
        </div>
        <div className="text-center">
          <h1 className="text-sm font-bold tracking-widest uppercase text-slate-200">
            ARES-X GCS MISSION CONTROL
          </h1>
          <p className="text-xs text-slate-500 mt-1">Initializing tactical telemetry...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col p-3 sm:p-4 gap-3 select-none font-sans">

      {/* Fabricated-data disclosure banner: mode === "INTERNAL_SIM" means the
          backend WebSocket is unreachable and every number below (positions,
          PDR, score, events) is generated client-side, not measured autonomy
          telemetry. This must stay impossible to miss, not a corner label -
          the project's stated principle is no faked outcomes presented as real. */}
      {mode === "INTERNAL_SIM" && (
        <div className="w-full bg-amber-950/90 border border-amber-500/60 rounded-xl px-4 py-2 flex items-center gap-2 text-amber-300 font-mono text-xs font-bold uppercase tracking-wider shadow-[0_0_15px_rgba(245,158,11,0.2)]">
          <AlertCircle size={16} className="shrink-0" />
          Backend disconnected — showing simulated demo data, not live autonomy telemetry
        </div>
      )}

      {/* Top Mission Control Header */}
      <header className="w-full bg-slate-900/90 backdrop-blur-md rounded-xl border border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-cyan-950/80 border border-cyan-500/50 text-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.25)]">
            <Radio size={22} className="animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-black tracking-wider text-slate-100 uppercase font-mono">
                ARES-X <span className="text-cyan-400">GCS MISSION CONTROL</span>
              </h1>
              <span className="text-[10px] px-2 py-0.5 rounded font-mono font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                STAGE 1 SITL
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              UAV-X Resilient BVLOS Swarm Challenge &bull; PUSHPAK Grand Challenge 2026 &bull; Techfest IIT Bombay
            </p>
          </div>
        </div>

        {/* Center: Multi Mode View Selector Tabs */}
        <div className="flex items-center bg-slate-950 p-1 rounded-lg border border-slate-800 gap-1 overflow-x-auto">
          <button
            onClick={() => setActiveTab("MAP_3D")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono font-bold transition whitespace-nowrap ${activeTab === "MAP_3D"
                ? "bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                : "text-slate-400 hover:text-slate-200"
              }`}
          >
            <Map size={14} /> 3D Tactical Map
          </button>
          <button
            onClick={() => setActiveTab("NETWORK_GRAPH")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono font-bold transition whitespace-nowrap ${activeTab === "NETWORK_GRAPH"
                ? "bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                : "text-slate-400 hover:text-slate-200"
              }`}
          >
            <Network size={14} /> Mesh Topology
          </button>
          <button
            onClick={() => setActiveTab("OSCILLOSCOPE")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono font-bold transition whitespace-nowrap ${activeTab === "OSCILLOSCOPE"
                ? "bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                : "text-slate-400 hover:text-slate-200"
              }`}
          >
            <Activity size={14} /> Oscilloscope
          </button>
          <button
            onClick={() => setActiveTab("COMPARISON")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono font-bold transition whitespace-nowrap ${activeTab === "COMPARISON"
                ? "bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.4)]"
                : "text-slate-400 hover:text-slate-200"
              }`}
          >
            <GitCompare size={14} /> Comparison View
          </button>
        </div>

        {/* Right: Network State Indicator */}
        <div className="flex items-center gap-3">
          <div className="text-right hidden md:block">
            <div className="text-[10px] uppercase font-mono text-slate-400">Mesh State</div>
            <div className={`text-xs font-mono font-bold px-2.5 py-0.5 rounded border ${STATE_BADGES[displayState.global_network_state]}`}>
              {displayState.global_network_state}{replayFrame ? " · REPLAY" : ""}{mode === "INTERNAL_SIM" ? " · SIMULATED" : ""}
            </div>
          </div>

          <div className="text-right pl-3 border-l border-slate-800">
            <div className="text-[10px] uppercase font-mono text-slate-400">
              Challenge Score{mode === "INTERNAL_SIM" ? " (simulated)" : ""}
            </div>
            <div className={`text-sm font-black font-mono ${mode === "INTERNAL_SIM" ? "text-slate-500" : "text-amber-400"}`}>
              {displayState.metrics.overall_score.toFixed(1)} / 100
            </div>
          </div>
        </div>
      </header>

      {/* Main Command Center Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Visualizer Column (Map or Topology Graph) */}
        <main className="lg:col-span-8 flex flex-col min-h-[560px] lg:min-h-[660px]">
          <div className="w-full h-full flex-1 flex flex-col">
            {activeTab === "MAP_3D" ? (
              <TacticalMap3D
                swarmState={displayState}
                selectedUavId={selectedUavId}
                onSelectUav={setSelectedUavId}
                onSelectLink={setInspectedLink}
                className="w-full h-full min-h-[560px] lg:min-h-[660px]"
              />
            ) : activeTab === "NETWORK_GRAPH" ? (
              <NetworkGraphView
                swarmState={displayState}
                selectedUavId={selectedUavId}
                onSelectUav={setSelectedUavId}
                onSelectLink={setInspectedLink}
                className="w-full h-full min-h-[560px] lg:min-h-[660px]"
              />
            ) : activeTab === "OSCILLOSCOPE" ? (
              <TelemetryScope
                selectedUavId={selectedUavId}
                uavs={displayState.uavs}
                events={displayState.events}
                onSelectUav={setSelectedUavId}
                className="w-full h-full min-h-[560px] lg:min-h-[660px]"
              />
            ) : (
              <ComparisonView
                swarmState={displayState}
                selectedUavId={selectedUavId}
                onSelectUav={setSelectedUavId}
                className="w-full h-full min-h-[560px] lg:min-h-[660px]"
              />
            )}
          </div>
        </main>


        {/* Sidebar Controls Column */}
        <aside className="lg:col-span-4 flex flex-col gap-3">
          <ScenarioControlPanel
            isPaused={swarmState.is_paused}
            isConnected={isConnected}
            mode={mode}
            currentScenario={swarmState.scenario}
            flightController={flightController}
            onPause={pause}
            onResume={resume}
            onReset={reset}
            onSelectScenario={selectScenario}
            onSetFlight={handleSetFlight}
            onInject={injectDisturbance}
          />
        </aside>
      </div>

      {/* Row Below Map: Competition Score HUD & Autonomous Event Audit Logs */}
      <section className="w-full grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch">
        <MetricsPanel metrics={displayState.metrics} />
        <EventAuditLog events={displayState.events} />
      </section>

      {/* Bottom Swarm Digital Twin HUD */}
      <section className="w-full">
        <DigitalTwinHUD
          uavs={displayState.uavs}
          selectedUavId={selectedUavId}
          onSelectUav={setSelectedUavId}
        />
      </section>

      {/* Replay Timeline Scrubber */}
      <footer className="w-full">
        <ReplayScrubber
          currentTime={swarmState.timestamp}
          duration={600}
          isPaused={swarmState.is_paused}
          onTogglePause={swarmState.is_paused ? resume : pause}
          replayFrame={replayFrame}
          onFrame={setReplayFrame}
        />
      </footer>

      {/* RF Link Detail Modal */}
      <LinkDetailModal
        link={inspectedLink}
        onClose={() => setInspectedLink(null)}
      />
    </div>
  );
}

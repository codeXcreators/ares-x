"use client";

import React, { useState } from "react";
import { SwarmState, LinkMetrics, UAVRole } from "@/types/swarm";
import { Radio, Wifi, Zap, ArrowRight, ShieldAlert, Cpu } from "lucide-react";

interface NetworkGraphProps {
  swarmState: SwarmState;
  selectedUavId: string | null;
  onSelectUav: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics) => void;
  className?: string;
}

const ROLE_BADGE_STYLE: Record<UAVRole, string> = {
  RELAY: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  SURVEYOR: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
  BACKUP_RELAY: "bg-purple-500/20 text-purple-300 border-purple-500/40",
  EMERGENCY: "bg-red-500/20 text-red-300 border-red-500/40",
  RTB: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  FAILED: "bg-red-950 text-red-400 border-red-600",
  IDLE: "bg-slate-700/30 text-slate-400 border-slate-600"
};

export default function NetworkGraphView({
  swarmState,
  selectedUavId,
  onSelectUav,
  onSelectLink,
  className
}: NetworkGraphProps) {
  const [filterActiveOnly, setFilterActiveOnly] = useState(true);

  // Group nodes by topology layer
  const gcs = swarmState.gcs;
  const relays = Object.values(swarmState.uavs).filter(u => u.role === "RELAY" || u.role === "BACKUP_RELAY");
  const surveyors = Object.values(swarmState.uavs).filter(u => u.role === "SURVEYOR" || u.role === "EMERGENCY" || u.role === "RTB");
  const failed = Object.values(swarmState.uavs).filter(u => u.role === "FAILED");

  return (
    <div className={`w-full ${className || "h-[540px] sm:h-[600px] lg:h-full min-h-[520px] lg:min-h-[640px]"} bg-slate-950 rounded-xl border border-slate-800 p-4 flex flex-col gap-4 overflow-y-auto`}>
      {/* Header bar */}

      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Wifi className="text-cyan-400" size={18} />
          <h3 className="text-sm font-semibold text-slate-100 uppercase tracking-wider">
            Multi-Hop Dynamic Mesh Topology
          </h3>
          <span className="text-xs px-2 py-0.5 rounded bg-cyan-950/60 text-cyan-300 border border-cyan-800/60">
            {swarmState.links.filter(l => l.active).length} Active Links
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-400">PDR Legend:</span>
          <span className="flex items-center gap-1 text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span> &ge;90%
          </span>
          <span className="flex items-center gap-1 text-amber-400">
            <span className="w-2 h-2 rounded-full bg-amber-400"></span> 70-89%
          </span>
          <span className="flex items-center gap-1 text-red-400">
            <span className="w-2 h-2 rounded-full bg-red-400"></span> &lt;70%
          </span>
        </div>
      </div>

      {/* Layer 1: Ground Control Station */}
      <div className="flex flex-col items-center">
        <span className="text-[10px] uppercase font-mono tracking-wider text-slate-500 mb-1">Root Gateway</span>
        <div className="px-5 py-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.15)] flex items-center gap-3">
          <Radio className="text-emerald-400 animate-pulse" size={20} />
          <div>
            <div className="font-bold text-sm text-emerald-300">{gcs.id}</div>
            <div className="text-[10px] text-slate-400 font-mono">BVLOS Master Antenna (28 dBm)</div>
          </div>
        </div>
        <div className="w-px h-6 bg-slate-700"></div>
      </div>

      {/* Layer 2: Relays (Backbone Layer) */}
      <div className="flex flex-col items-center">
        <span className="text-[10px] uppercase font-mono tracking-wider text-slate-500 mb-2">Backbone Relays</span>
        <div className="flex flex-wrap justify-center gap-3 w-full">
          {relays.map(uav => {
            const isSelected = selectedUavId === uav.id;
            return (
              <button
                key={uav.id}
                onClick={() => onSelectUav(isSelected ? null : uav.id)}
                className={`flex flex-col gap-1 p-3 rounded-lg border text-left transition-all ${isSelected
                    ? "bg-amber-950/60 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.3)]"
                    : "bg-slate-900/80 border-slate-800 hover:border-slate-700"
                  }`}
              >
                <div className="flex items-center justify-between gap-4">
                  <span className="font-mono font-bold text-xs text-slate-200">{uav.id.toUpperCase()}</span>
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border ${ROLE_BADGE_STYLE[uav.role]}`}>
                    {uav.role}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between gap-4">
                  <span>Bat: {uav.battery}%</span>
                  <span className="text-emerald-400">PDR: {(uav.end_to_end_pdr * 100).toFixed(0)}%</span>
                </div>
                <div className="text-[10px] text-slate-500 font-mono truncate max-w-[140px]">
                  Path: {uav.path_to_gcs.join(" > ") || "Partitioned"}
                </div>
              </button>
            );
          })}
        </div>
        <div className="w-px h-6 bg-slate-700 mt-2"></div>
      </div>

      {/* Layer 3: Surveyors & Mission Tasks */}
      <div className="flex flex-col items-center">
        <span className="text-[10px] uppercase font-mono tracking-wider text-slate-500 mb-2">Survey Edge Nodes</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 w-full">
          {surveyors.map(uav => {
            const isSelected = selectedUavId === uav.id;
            return (
              <button
                key={uav.id}
                onClick={() => onSelectUav(isSelected ? null : uav.id)}
                className={`p-2.5 rounded-lg border text-left transition-all ${isSelected
                    ? "bg-cyan-950/60 border-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.3)]"
                    : "bg-slate-900/60 border-slate-800 hover:border-slate-700"
                  }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-xs text-slate-200">{uav.id.toUpperCase()}</span>
                  <span className={`text-[9px] px-1 py-0.5 rounded border ${ROLE_BADGE_STYLE[uav.role]}`}>
                    {uav.role}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-1 flex justify-between">
                  <span>Bat: {uav.battery}%</span>
                  <span className={uav.end_to_end_pdr > 0.8 ? "text-cyan-400" : "text-amber-400"}>
                    {(uav.end_to_end_pdr * 100).toFixed(0)}% PDR
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 font-mono mt-1 truncate">
                  Task: {uav.current_task || "Idle Search"}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Layer 4: Isolated / Failed Nodes (if any) */}
      {failed.length > 0 && (
        <div className="border-t border-red-900/40 pt-3">
          <div className="flex items-center gap-2 mb-2 text-red-400 text-xs font-semibold">
            <ShieldAlert size={14} />
            <span>Failed / Severed Nodes ({failed.length})</span>
          </div>
          <div className="flex gap-2">
            {failed.map(uav => (
              <div key={uav.id} className="px-3 py-1.5 rounded bg-red-950/50 border border-red-800 text-xs font-mono text-red-300">
                {uav.id.toUpperCase()} - Motor/Comm Failure
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edge Links Table / Quick Inspector */}
      <div className="mt-auto border-t border-slate-800 pt-3">
        <div className="text-xs font-mono text-slate-400 mb-2 flex items-center justify-between">
          <span>Active RF Link Inspector (Click any link to inspect)</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-36 overflow-y-auto">
          {swarmState.links.slice(0, 12).map((l, idx) => (
            <button
              key={idx}
              onClick={() => onSelectLink(l)}
              className="p-1.5 rounded bg-slate-900/70 border border-slate-800 hover:border-cyan-700 text-left font-mono text-[11px] text-slate-300 transition"
            >
              <div className="flex items-center justify-between text-slate-400 text-[10px]">
                <span>{l.uav_a} &harr; {l.uav_b}</span>
                <span className={l.pdr >= 0.9 ? "text-emerald-400" : "text-amber-400"}>
                  {(l.pdr * 100).toFixed(0)}%
                </span>
              </div>
              <div className="text-[10px] text-slate-500 flex justify-between mt-0.5">
                <span>{l.distance_m}m</span>
                <span>{l.latency_ms}ms</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

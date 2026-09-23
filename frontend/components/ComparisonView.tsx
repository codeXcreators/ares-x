"use client";

import React from "react";
import { SwarmState, UAVState } from "@/types/swarm";
import { GitCompare, CheckCircle2, AlertTriangle, ArrowRight, ShieldCheck, Cpu } from "lucide-react";

interface ComparisonViewProps {
  swarmState: SwarmState;
  selectedUavId: string | null;
  onSelectUav: (id: string | null) => void;
  className?: string;
}

export default function ComparisonView({
  swarmState,
  selectedUavId,
  onSelectUav,
  className
}: ComparisonViewProps) {
  const twin = swarmState.twin;
  const liveUavs = swarmState.uavs;
  const twinUavs = twin?.uavs || {};
  const uavIds = Object.keys(liveUavs);

  // Compute aggregate statistics
  let totalNominalSag = 0;
  let totalAdaptiveSag = 0;
  let totalNominalHorizErr = 0;
  let totalAdaptiveHorizErr = 0;
  let countWithTarget = 0;

  uavIds.forEach(id => {
    const live = liveUavs[id];
    const nom = twinUavs[id];
    if (!live || !live.target_position) return;
    countWithTarget++;

    const targetZ = live.target_position[2];
    const liveSag = Math.abs(targetZ - live.position[2]);
    totalAdaptiveSag += liveSag;

    if (nom) {
      const nomSag = Math.abs(targetZ - nom.position[2]);
      totalNominalSag += nomSag;
      const nomHoriz = Math.hypot(nom.position[0] - live.target_position[0], nom.position[1] - live.target_position[1]);
      totalNominalHorizErr += nomHoriz;
    }

    const liveHoriz = Math.hypot(live.position[0] - live.target_position[0], live.position[1] - live.target_position[1]);
    totalAdaptiveHorizErr += liveHoriz;
  });

  const meanNominalSag = countWithTarget > 0 ? (totalNominalSag / countWithTarget) : 0;
  const meanAdaptiveSag = countWithTarget > 0 ? (totalAdaptiveSag / countWithTarget) : 0;
  const meanNominalHoriz = countWithTarget > 0 ? (totalNominalHorizErr / countWithTarget) : 0;
  const meanAdaptiveHoriz = countWithTarget > 0 ? (totalAdaptiveHorizErr / countWithTarget) : 0;

  const completedPois = Object.values(swarmState.pois).filter(p => p.status === "COMPLETED").length;
  const totalPois = Object.values(swarmState.pois).length;

  return (
    <div className={`w-full bg-slate-950 rounded-xl border border-slate-800 p-4 flex flex-col gap-3.5 ${className || ""}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <GitCompare className="text-cyan-400" size={18} />
          <h3 className="text-xs font-bold text-slate-100 uppercase tracking-wider font-mono">
            Flight Autonomy Dual-Twin Comparison (Nominal PD vs. Adaptive L1)
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
            Lockstep Evaluation Twin &bull; 10 Hz
          </span>
        </div>
      </div>

      {/* Headline Metric Comparison Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono">
        {/* Metric 1: Altitude Sag Error */}
        <div className="bg-slate-900/60 p-3 rounded-lg border border-slate-800 flex flex-col justify-between">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider">
            Mean Altitude Sag Error
          </span>
          <div className="flex items-baseline justify-between mt-2">
            <div>
              <span className="text-[10px] text-slate-500 block">Nominal PD</span>
              <span className={`text-lg font-bold ${meanNominalSag > 0.5 ? "text-red-400" : "text-slate-300"}`}>
                {meanNominalSag.toFixed(2)} m
              </span>
            </div>
            <ArrowRight size={14} className="text-slate-600" />
            <div className="text-right">
              <span className="text-[10px] text-cyan-400 block">Adaptive L1</span>
              <span className="text-lg font-bold text-emerald-400">
                {meanAdaptiveSag.toFixed(2)} m
              </span>
            </div>
          </div>
          <span className="text-[9px] text-slate-500 mt-1">
            {meanNominalSag > meanAdaptiveSag
              ? `${Math.round(((meanNominalSag - meanAdaptiveSag) / Math.max(0.01, meanNominalSag)) * 100)}% altitude error reduction`
              : "Holding altitude within tolerance"}
          </span>
        </div>

        {/* Metric 2: Horizontal Tracking Margin */}
        <div className="bg-slate-900/60 p-3 rounded-lg border border-slate-800 flex flex-col justify-between">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider">
            Waypoint Distance Margin
          </span>
          <div className="flex items-baseline justify-between mt-2">
            <div>
              <span className="text-[10px] text-slate-500 block">Nominal PD</span>
              <span className="text-lg font-bold text-slate-300">
                {meanNominalHoriz.toFixed(1)} m
              </span>
            </div>
            <ArrowRight size={14} className="text-slate-600" />
            <div className="text-right">
              <span className="text-[10px] text-cyan-400 block">Adaptive L1</span>
              <span className="text-lg font-bold text-cyan-400">
                {meanAdaptiveHoriz.toFixed(1)} m
              </span>
            </div>
          </div>
          <span className="text-[9px] text-slate-500 mt-1">
            Distance to assigned survey/relay waypoint
          </span>
        </div>

        {/* Metric 3: PoI Survey Completions */}
        <div className="bg-slate-900/60 p-3 rounded-lg border border-slate-800 flex flex-col justify-between">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider">
            Completed Survey Tasks
          </span>
          <div className="flex items-baseline justify-between mt-2">
            <div>
              <span className="text-[10px] text-slate-500 block">Surveyed</span>
              <span className="text-lg font-bold text-amber-400">
                {completedPois} / {totalPois}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-emerald-400 block">Autonomy Score</span>
              <span className="text-lg font-bold text-emerald-400">
                {swarmState.metrics.overall_score.toFixed(1)}
              </span>
            </div>
          </div>
          <span className="text-[9px] text-slate-500 mt-1">
            Tight survey precision (arrival tolerance 0.75m)
          </span>
        </div>
      </div>

      {/* Side-by-Side Fleet Table */}
      <div className="w-full overflow-x-auto rounded-lg border border-slate-800">
        <table className="w-full text-left text-xs font-mono">
          <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800 text-[10px] uppercase">
            <tr>
              <th className="p-2.5">Agent</th>
              <th className="p-2.5">Role</th>
              <th className="p-2.5">Target Alt</th>
              <th className="p-2.5 text-slate-400">Nominal Twin Alt (Z)</th>
              <th className="p-2.5 text-cyan-400">Adaptive Live Alt (Z)</th>
              <th className="p-2.5">Thrust Gain (k)</th>
              <th className="p-2.5">Sag Error Delta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 bg-slate-950">
            {uavIds.map(uid => {
              const live = liveUavs[uid];
              const nom = twinUavs[uid];
              const isSelected = selectedUavId === uid;
              const targetZ = live.target_position[2];
              const liveZ = live.position[2];
              const nomZ = nom ? nom.position[2] : liveZ;
              const nomSag = targetZ - nomZ;
              const liveSag = targetZ - liveZ;
              const gain = live.param_estimate?.gain;

              return (
                <tr
                  key={uid}
                  onClick={() => onSelectUav(isSelected ? null : uid)}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? "bg-cyan-950/40" : "hover:bg-slate-900/60"
                  }`}
                >
                  <td className="p-2.5 font-bold text-slate-200">
                    {uid.toUpperCase()}
                  </td>
                  <td className="p-2.5 text-slate-400 text-[11px]">
                    {live.role}
                  </td>
                  <td className="p-2.5 text-slate-300">
                    {targetZ.toFixed(1)}m
                  </td>
                  <td className="p-2.5 text-slate-400 font-semibold">
                    {nomZ.toFixed(1)}m
                    {Math.abs(nomSag) > 0.4 && (
                      <span className="text-[10px] text-red-400 ml-1">
                        ({nomSag > 0 ? `-${nomSag.toFixed(1)}m` : `+${Math.abs(nomSag).toFixed(1)}m`})
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 text-cyan-300 font-bold">
                    {liveZ.toFixed(1)}m
                    {Math.abs(liveSag) > 0.4 && (
                      <span className="text-[10px] text-amber-400 ml-1">
                        ({liveSag > 0 ? `-${liveSag.toFixed(1)}m` : `+${Math.abs(liveSag).toFixed(1)}m`})
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 font-bold">
                    {gain !== undefined ? (
                      <span className={gain < 0.85 ? "text-amber-400" : "text-emerald-400"}>
                        {gain.toFixed(2)}
                      </span>
                    ) : (
                      <span className="text-slate-500">1.00</span>
                    )}
                  </td>
                  <td className="p-2.5">
                    {nom ? (
                      <span className={`text-[11px] font-semibold ${Math.abs(nomSag) > Math.abs(liveSag) ? "text-emerald-400" : "text-slate-400"}`}>
                        {Math.abs(nomSag) > Math.abs(liveSag)
                          ? `+${(Math.abs(nomSag) - Math.abs(liveSag)).toFixed(2)}m recovered`
                          : "Nominal tracking"}
                      </span>
                    ) : (
                      <span className="text-slate-500">Active</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

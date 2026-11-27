"use client";

import React from "react";
import { SwarmState } from "@/types/swarm";
import { GitCompare, ArrowRight } from "lucide-react";
import { STATUS_COLORS } from "@/lib/status";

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
    <div className={`w-full bg-bg p-3 flex flex-col gap-3.5 ${className || ""}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
        <div className="flex items-center gap-2">
          <GitCompare className="text-fg" size={16} />
          <h3 className="text-xs font-bold text-fg uppercase tracking-wider font-mono">
            Dual-Twin Comparison (Nominal PD vs. Adaptive L1)
          </h3>
        </div>
        <span className="text-xs font-mono text-dim">
          Lockstep Twin · 10 Hz
        </span>
      </div>

      {/* Headline Metric Comparison Row (no card chrome, hairline dividers) */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-rule border border-rule rounded-[2px] font-mono">
        {/* Metric 1: Altitude Sag Error */}
        <div className="p-3 flex flex-col justify-between">
          <span className="text-xs text-dim uppercase tracking-wider">
            Mean Altitude Sag
          </span>
          <div className="flex items-baseline justify-between mt-2">
            <div>
              <span className="text-xs text-dim block">Nominal PD</span>
              <span
                className="text-lg font-bold"
                style={{ color: meanNominalSag > 0.5 ? STATUS_COLORS.danger : STATUS_COLORS.dim }}
              >
                {meanNominalSag.toFixed(2)} m
              </span>
            </div>
            <ArrowRight size={14} className="text-dim" />
            <div className="text-right">
              <span className="text-xs text-dim block">Adaptive L1</span>
              <span className="text-lg font-bold text-healthy">
                {meanAdaptiveSag.toFixed(2)} m
              </span>
            </div>
          </div>
          <span className="text-xs text-dim mt-1">
            {meanNominalSag > meanAdaptiveSag
              ? `${Math.round(((meanNominalSag - meanAdaptiveSag) / Math.max(0.01, meanNominalSag)) * 100)}% error reduction`
              : "Within tolerance"}
          </span>
        </div>

        {/* Metric 2: Horizontal Tracking Margin */}
        <div className="p-3 flex flex-col justify-between">
          <span className="text-xs text-dim uppercase tracking-wider">
            Waypoint Margin
          </span>
          <div className="flex items-baseline justify-between mt-2">
            <div>
              <span className="text-xs text-dim block">Nominal PD</span>
              <span className="text-lg font-bold text-dim">
                {meanNominalHoriz.toFixed(1)} m
              </span>
            </div>
            <ArrowRight size={14} className="text-dim" />
            <div className="text-right">
              <span className="text-xs text-dim block">Adaptive L1</span>
              <span className="text-lg font-bold text-fg">
                {meanAdaptiveHoriz.toFixed(1)} m
              </span>
            </div>
          </div>
          <span className="text-xs text-dim mt-1">
            Distance to assigned waypoint
          </span>
        </div>

        {/* Metric 3: PoI Survey Completions */}
        <div className="p-3 flex flex-col justify-between">
          <span className="text-xs text-dim uppercase tracking-wider">
            Survey & Score
          </span>
          <div className="flex items-baseline justify-between mt-2">
            <div>
              <span className="text-xs text-dim block">Surveyed</span>
              <span className="text-lg font-bold text-hot">
                {completedPois} / {totalPois}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-dim block">Composite</span>
              <span className="text-lg font-bold text-healthy">
                {swarmState.metrics.overall_score.toFixed(1)}
              </span>
            </div>
          </div>
          <span className="text-xs text-dim mt-1">
            Arrival tolerance 0.75 m
          </span>
        </div>
      </div>

      {/* Side-by-Side Fleet Table */}
      <div className="w-full overflow-x-auto border border-rule rounded-[2px]">
        <table className="w-full min-w-[540px] text-left text-xs font-mono whitespace-nowrap">
          <thead className="bg-white/[0.02] text-dim border-b border-rule uppercase">
            <tr>
              <th className="px-2.5 py-2 font-normal">Agent</th>
              <th className="px-2.5 py-2 font-normal">Role</th>
              <th className="px-2.5 py-2 font-normal">Target Z</th>
              <th className="px-2.5 py-2 font-normal">Nominal Z</th>
              <th className="px-2.5 py-2 font-normal text-fg">Adaptive Z</th>
              <th className="px-2.5 py-2 font-normal">Gain (k)</th>
              <th className="px-2.5 py-2 font-normal">Sag Delta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule/60 bg-bg">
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
                    isSelected ? "bg-hot/10" : "hover:bg-white/[0.03]"
                  }`}
                >
                  <td className="p-2.5 font-bold text-fg">
                    {uid.toUpperCase()}
                  </td>
                  <td className="p-2.5 text-dim">
                    {live.role}
                  </td>
                  <td className="p-2.5 text-fg">
                    {targetZ.toFixed(1)}m
                  </td>
                  <td className="p-2.5 text-dim">
                    {nomZ.toFixed(1)}m
                    {Math.abs(nomSag) > 0.4 && (
                      <span className="text-danger ml-1">
                        ({nomSag > 0 ? `-${nomSag.toFixed(1)}m` : `+${Math.abs(nomSag).toFixed(1)}m`})
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 text-fg font-semibold">
                    {liveZ.toFixed(1)}m
                    {Math.abs(liveSag) > 0.4 && (
                      <span className="text-degraded ml-1">
                        ({liveSag > 0 ? `-${liveSag.toFixed(1)}m` : `+${Math.abs(liveSag).toFixed(1)}m`})
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 font-semibold">
                    {gain !== undefined ? (
                      <span className={gain < 0.85 ? "text-degraded" : "text-healthy"}>
                        {gain.toFixed(2)}
                      </span>
                    ) : (
                      <span className="text-dim">1.00</span>
                    )}
                  </td>
                  <td className="p-2.5">
                    {nom ? (
                      <span className={Math.abs(nomSag) > Math.abs(liveSag) ? "text-healthy font-semibold" : "text-dim"}>
                        {Math.abs(nomSag) > Math.abs(liveSag)
                          ? `+${(Math.abs(nomSag) - Math.abs(liveSag)).toFixed(2)}m recovered`
                          : "Nominal tracking"}
                      </span>
                    ) : (
                      <span className="text-dim">Active</span>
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

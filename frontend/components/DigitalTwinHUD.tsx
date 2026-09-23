"use client";

import React from "react";
import { SwarmState, UAVState, UAVRole } from "@/types/swarm";
import { Battery, BatteryCharging, Wifi, Activity, AlertTriangle, ShieldCheck } from "lucide-react";

interface DigitalTwinHUDProps {
  uavs: Record<string, UAVState>;
  selectedUavId: string | null;
  onSelectUav: (id: string | null) => void;
}

const ROLE_COLORS: Record<UAVRole, { bg: string; text: string; border: string }> = {
  RELAY: { bg: "bg-amber-950/40", text: "text-amber-400", border: "border-amber-600/50" },
  SURVEYOR: { bg: "bg-cyan-950/40", text: "text-cyan-400", border: "border-cyan-600/50" },
  BACKUP_RELAY: { bg: "bg-purple-950/40", text: "text-purple-400", border: "border-purple-600/50" },
  EMERGENCY: { bg: "bg-red-950/40", text: "text-red-400", border: "border-red-600/50" },
  RTB: { bg: "bg-orange-950/40", text: "text-orange-400", border: "border-orange-600/50" },
  FAILED: { bg: "bg-red-950", text: "text-red-500", border: "border-red-600" },
  IDLE: { bg: "bg-slate-900/40", text: "text-slate-400", border: "border-slate-700" }
};

export default function DigitalTwinHUD({
  uavs,
  selectedUavId,
  onSelectUav
}: DigitalTwinHUDProps) {
  const uavList = Object.values(uavs);
  const selectedUav = selectedUavId ? uavs[selectedUavId] : null;

  // Derive adaptation status & metrics
  const hasLatent = Boolean(selectedUav?.latent_z && selectedUav.latent_z.length > 0);
  const hasParamEst = Boolean(selectedUav?.param_estimate);

  let adaptationStatus = {
    label: "NOMINAL CONTROLLER",
    badge: "bg-slate-800 text-slate-400 border-slate-700"
  };
  if (hasParamEst) {
    adaptationStatus = {
      label: "ADAPTED (L1 Active)",
      badge: "bg-emerald-950/80 text-emerald-400 border-emerald-600 shadow-[0_0_10px_rgba(16,185,129,0.3)]"
    };
  } else if (hasLatent) {
    adaptationStatus = {
      label: "ADAPTING (Filling History)",
      badge: "bg-amber-950/80 text-amber-300 border-amber-500 animate-pulse shadow-[0_0_10px_rgba(245,158,11,0.3)]"
    };
  }

  const gainVal = selectedUav?.param_estimate?.gain ?? 1.0;
  const biasZVal = selectedUav?.param_estimate?.bias_z ?? 0.0;
  const dragVal = selectedUav?.param_estimate?.drag ?? 0.0;
  const accel = selectedUav?.command_accel ?? [0, 0, 0];

  let gainColorClass = "text-emerald-400";
  let gainBarBg = "bg-emerald-400";
  if (gainVal < 0.75 || gainVal > 1.3) {
    gainColorClass = "text-red-400";
    gainBarBg = "bg-red-500";
  } else if (gainVal < 0.9 || gainVal > 1.1) {
    gainColorClass = "text-amber-400";
    gainBarBg = "bg-amber-400";
  }

  return (
    <div className="w-full bg-slate-950 rounded-xl border border-slate-800 p-3.5 flex flex-col gap-2.5">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <Activity size={16} className="text-cyan-400" />
          <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider font-mono">
            Swarm Digital Twin Telemetry (10 Agents)
          </h4>
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          Operational:{" "}
          <span className="text-emerald-400 font-bold">
            {uavList.filter(u => u.role !== "FAILED").length} / {uavList.length}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 md:grid-cols-10 gap-2">
        {uavList.map(uav => {
          const isSelected = selectedUavId === uav.id;
          const isFailed = uav.role === "FAILED";
          const roleStyle = ROLE_COLORS[uav.role] || ROLE_COLORS.IDLE;
          const batteryLow = uav.battery < 25;

          return (
            <button
              key={uav.id}
              onClick={() => onSelectUav(isSelected ? null : uav.id)}
              className={`p-2 rounded-lg border text-left flex flex-col justify-between transition-all duration-150 ${
                isSelected
                  ? "bg-slate-800 border-cyan-400 shadow-[0_0_12px_rgba(6,182,212,0.35)]"
                  : isFailed
                  ? "bg-red-950/40 border-red-800 opacity-70"
                  : "bg-slate-900/70 border-slate-800 hover:border-slate-700"
              }`}
            >
              {/* Top Row: ID & Role */}
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono font-bold text-[11px] text-slate-200">
                  {uav.id.replace("uav_", "U")}
                </span>
                <span className={`text-[8px] font-bold px-1 py-0.5 rounded border ${roleStyle.bg} ${roleStyle.text} ${roleStyle.border}`}>
                  {uav.role.substring(0, 3)}
                </span>
              </div>

              {/* Middle: Battery bar */}
              <div className="my-1">
                <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 mb-0.5">
                  <span className="flex items-center gap-0.5">
                    <Battery size={10} className={batteryLow ? "text-red-400" : "text-emerald-400"} />
                    {uav.battery.toFixed(0)}%
                  </span>
                  <span className={uav.end_to_end_pdr >= 0.85 ? "text-emerald-400" : (uav.end_to_end_pdr > 0 ? "text-amber-400" : "text-red-400")}>
                    {(uav.end_to_end_pdr * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="w-full bg-slate-800 h-1 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      batteryLow ? "bg-red-500" : uav.battery < 50 ? "bg-amber-400" : "bg-emerald-400"
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, uav.battery))}%` }}
                  />
                </div>
              </div>

              {/* Bottom: Altitude & Task */}
              <div className="text-[8px] font-mono text-slate-400 flex items-center justify-between mt-1 pt-1 border-t border-slate-800/60">
                <span>Z: {uav.position[2].toFixed(0)}m</span>
                <span className="text-slate-500 truncate max-w-[40px]">
                  {uav.current_task ? uav.current_task.replace("POI_", "P") : "IDLE"}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected UAV Adaptation & Flight Control Panel (Section 4.1) */}
      {selectedUav && (
        <div className="mt-2 pt-3 border-t border-slate-800/80 flex flex-col gap-3 bg-slate-900/50 p-3 rounded-lg border border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-xs text-cyan-300">
                {selectedUav.id.toUpperCase()} ADAPTIVE FLIGHT TELEMETRY
              </span>
              <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold uppercase tracking-wider bg-slate-800 text-slate-400 border border-slate-700">
                Simulation (Point-Mass)
              </span>
            </div>

            {/* Adaptation Status Pill */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-slate-400">Status:</span>
              <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${adaptationStatus.badge}`}>
                {adaptationStatus.label}
              </span>
            </div>
          </div>

          {/* Telemetry Metrics & Gauges */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* 1. Thrust Gain Gauge (Headline Number, R²=0.98) */}
            <div className="bg-slate-950/80 p-2.5 rounded-lg border border-slate-800 flex flex-col justify-between">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-slate-300 font-semibold">Thrust Gain (k = T/mg)</span>
                <span className={`font-bold ${gainColorClass}`}>
                  {gainVal.toFixed(2)}
                  <span className="text-[9px] font-normal text-slate-400 ml-1">
                    {gainVal < 0.9 ? `(-${Math.round((1 - gainVal) * 100)}% loss)` : gainVal > 1.1 ? `(+${Math.round((gainVal - 1) * 100)}% load)` : "(nominal)"}
                  </span>
                </span>
              </div>

              {/* Gauge Bar with 1.0 nominal marker */}
              <div className="relative w-full bg-slate-800 h-2.5 rounded-full mt-2 overflow-hidden">
                {/* Nominal 1.0 Tick */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-400 z-10"
                  style={{ left: "50%" }}
                  title="Nominal 1.0 Reference"
                />
                {/* Active Bar: 0.5 to 1.5 mapped to 0% - 100% */}
                <div
                  className={`h-full transition-all duration-300 ${gainBarBg}`}
                  style={{ width: `${Math.max(0, Math.min(100, ((gainVal - 0.5) / 1.0) * 100))}%` }}
                />
              </div>
              <div className="flex justify-between text-[8px] font-mono text-slate-500 mt-1">
                <span>0.5 (loss)</span>
                <span className="text-slate-400">1.0 (nominal)</span>
                <span>1.5 (heavy)</span>
              </div>
            </div>

            {/* 2. Vertical Bias & Drag (Sag Compensation) */}
            <div className="bg-slate-950/80 p-2.5 rounded-lg border border-slate-800 flex flex-col justify-between">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-slate-300 font-semibold">Vertical Bias (b_z)</span>
                <span className="font-bold text-slate-200">
                  {biasZVal > 0 ? `+${biasZVal.toFixed(2)}` : biasZVal.toFixed(2)} m/s²
                </span>
              </div>
              <div className="relative w-full bg-slate-800 h-2 rounded-full mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-300"
                  style={{ width: `${Math.max(0, Math.min(100, ((biasZVal + 3.0) / 6.0) * 100))}%` }}
                />
              </div>

              {/* Drag bar with low-confidence dashed border */}
              <div className="mt-2 pt-1 border-t border-slate-800/60 flex items-center justify-between text-[9px] font-mono">
                <span className="text-slate-400 flex items-center gap-1">
                  Drag Coeff <span className="text-[8px] text-slate-500 border border-dashed border-slate-600 px-1 rounded">moderate conf.</span>
                </span>
                <span className="font-semibold text-slate-300">{dragVal.toFixed(3)}</span>
              </div>
            </div>

            {/* 3. Horizontal Wind Note & Commanded Accel */}
            <div className="bg-slate-950/80 p-2.5 rounded-lg border border-slate-800 flex flex-col justify-between text-[10px] font-mono">
              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span className="text-slate-400">Command Accel (u):</span>
                  <span className="font-bold text-cyan-300 font-mono">
                    [{accel[0].toFixed(1)}, {accel[1].toFixed(1)}, {accel[2].toFixed(1)}] m/s²
                  </span>
                </div>
                <div className="flex justify-between text-slate-400 text-[9px]">
                  <span>Tracking Error:</span>
                  <span className="text-slate-300">
                    {Math.hypot(selectedUav.target_position[0] - selectedUav.position[0], selectedUav.target_position[1] - selectedUav.position[1]).toFixed(1)}m horiz &bull; {Math.abs(selectedUav.target_position[2] - selectedUav.position[2]).toFixed(1)}m alt
                  </span>
                </div>
              </div>
              <div className="text-[9px] text-slate-500 mt-1 italic">
                Wind b_x, b_y: [{selectedUav.param_estimate?.bias_x?.toFixed(1) ?? "0.0"}, {selectedUav.param_estimate?.bias_y?.toFixed(1) ?? "0.0"}] m/s² (weak estimate)
              </div>
            </div>
          </div>

          {/* 4. 8-Channel Learned Adaptation Latent z */}
          <div className="bg-slate-950/70 p-2.5 rounded-lg border border-slate-800 flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-semibold text-slate-300">
                Adaptation Latent State (8 channels, learned representation &bull; z &isin; [-1, +1])
              </span>
              <span className="text-[9px] font-mono text-slate-500">
                Abstract latent vector, not physical sensor units
              </span>
            </div>

            <div className="grid grid-cols-8 gap-1.5">
              {Array.from({ length: 8 }).map((_, idx) => {
                const val = selectedUav.latent_z ? selectedUav.latent_z[idx] ?? 0 : null;
                const hasVal = val !== null;
                // Color ramp: -1 -> Cyan/Blue, 0 -> Dark Slate, +1 -> Orange/Amber
                let bgColor = "bg-slate-800";
                let textColor = "text-slate-500";
                if (hasVal) {
                  if (val > 0.05) {
                    bgColor = val > 0.6 ? "bg-orange-600" : val > 0.3 ? "bg-amber-600/80" : "bg-amber-800/50";
                    textColor = "text-amber-100";
                  } else if (val < -0.05) {
                    bgColor = val < -0.6 ? "bg-cyan-600" : val < -0.3 ? "bg-cyan-700/80" : "bg-cyan-900/50";
                    textColor = "text-cyan-100";
                  } else {
                    bgColor = "bg-slate-800";
                    textColor = "text-slate-400";
                  }
                }

                return (
                  <div
                    key={idx}
                    className={`flex flex-col items-center justify-center p-1 rounded border border-slate-700/60 transition-all ${bgColor}`}
                    title={`Latent channel ${idx}: ${hasVal ? val.toFixed(3) : "N/A"}`}
                  >
                    <span className="text-[8px] font-mono text-slate-400/80">z[{idx}]</span>
                    <span className={`text-[10px] font-mono font-bold ${textColor}`}>
                      {hasVal ? (val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2)) : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

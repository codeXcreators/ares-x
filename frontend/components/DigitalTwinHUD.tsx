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
    </div>
  );
}

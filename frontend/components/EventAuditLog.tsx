"use client";

import React from "react";
import { EventLogEntry } from "@/types/swarm";
import { Terminal, AlertCircle, CheckCircle2, AlertTriangle, Info } from "lucide-react";

interface EventAuditLogProps {
  events: EventLogEntry[];
}

const SEVERITY_ICONS = {
  info: <Info size={14} className="text-cyan-400 mt-0.5 shrink-0" />,
  warning: <AlertTriangle size={14} className="text-amber-400 mt-0.5 shrink-0" />,
  danger: <AlertCircle size={14} className="text-red-500 mt-0.5 shrink-0" />,
  success: <CheckCircle2 size={14} className="text-emerald-400 mt-0.5 shrink-0" />
};

const SEVERITY_BG = {
  info: "border-cyan-900/40 bg-cyan-950/20",
  warning: "border-amber-900/40 bg-amber-950/20",
  danger: "border-red-900/40 bg-red-950/30",
  success: "border-emerald-900/40 bg-emerald-950/20"
};

export default function EventAuditLog({ events }: EventAuditLogProps) {
  const reversedEvents = [...events].reverse();

  return (
    <div className="w-full h-full bg-slate-950 rounded-xl border border-slate-800 p-4 flex flex-col gap-2.5">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <Terminal size={16} className="text-cyan-400" />
          <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider font-mono">
            Autonomous Event Audit Log
          </h4>
        </div>
        <span className="text-[10px] font-mono text-slate-400">
          {events.length} Recorded Incidents
        </span>
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-[300px] max-h-[480px]">
        {reversedEvents.length === 0 ? (
          <div className="text-xs text-slate-500 font-mono text-center py-6">
            Listening for swarm state transitions...
          </div>
        ) : (
          reversedEvents.map((evt, idx) => (
            <div
              key={idx}
              className={`p-2 rounded-lg border text-left flex gap-2 font-mono transition-all ${SEVERITY_BG[evt.severity] || "border-slate-800 bg-slate-900/40"
                }`}
            >
              {SEVERITY_ICONS[evt.severity] || SEVERITY_ICONS.info}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-200 truncate">{evt.title}</span>
                  <span className="text-[10px] text-slate-400 shrink-0">T+{evt.timestamp.toFixed(1)}s</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{evt.description}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

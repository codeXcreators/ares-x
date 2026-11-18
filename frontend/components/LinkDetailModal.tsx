"use client";

import React from "react";
import { LinkMetrics } from "@/types/swarm";
import { X, Radio, ArrowRight } from "lucide-react";

interface LinkDetailModalProps {
  link: LinkMetrics | null;
  onClose: () => void;
}

export default function LinkDetailModal({ link, onClose }: LinkDetailModalProps) {
  if (!link) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-cyan-800/80 rounded-xl max-w-md w-full p-5 shadow-[0_0_30px_rgba(6,182,212,0.2)] font-mono">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Radio className="text-cyan-400" size={18} />
            <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
              RF Mesh Link Inspector
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Close link inspector"
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* Node Pair Visual */}
        <div className="flex items-center justify-center gap-4 my-4 p-3 bg-slate-950/60 rounded-lg border border-slate-800">
          <span className="font-bold text-sm text-cyan-300 px-3 py-1 bg-cyan-950/40 rounded border border-cyan-800">
            {link.uav_a.toUpperCase()}
          </span>
          <ArrowRight className="text-slate-500" size={16} />
          <span className="font-bold text-sm text-cyan-300 px-3 py-1 bg-cyan-950/40 rounded border border-cyan-800">
            {link.uav_b.toUpperCase()}
          </span>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 gap-3 text-xs mb-4">
          <div className="p-2.5 bg-slate-950 rounded-lg border border-slate-800">
            <span className="text-slate-400 text-[10px]">Packet Delivery Ratio</span>
            <div className="text-base font-bold text-emerald-400 mt-0.5">
              {(link.pdr * 100).toFixed(1)}%
            </div>
          </div>

          <div className="p-2.5 bg-slate-950 rounded-lg border border-slate-800">
            <span className="text-slate-400 text-[10px]">Modeled Link Latency</span>
            <div className="text-base font-bold text-cyan-300 mt-0.5">
              {link.latency_ms == null ? "Unavailable" : `${link.latency_ms.toFixed(1)} ms`}
            </div>
          </div>

          <div className="p-2.5 bg-slate-950 rounded-lg border border-slate-800">
            <span className="text-slate-400 text-[10px]">Estimated Signal Strength</span>
            <div className="text-base font-bold text-amber-300 mt-0.5">
              {link.rssi_dbm == null ? "Unavailable" : `${link.rssi_dbm.toFixed(1)} dBm`}
            </div>
          </div>

          <div className="p-2.5 bg-slate-950 rounded-lg border border-slate-800">
            <span className="text-slate-400 text-[10px]">Physical Distance</span>
            <div className="text-base font-bold text-slate-200 mt-0.5">
              {link.distance_m.toFixed(1)} m
            </div>
          </div>
        </div>

        {/* Line of Sight status */}
        <div className="flex items-center justify-between text-xs p-2.5 bg-slate-950 rounded-lg border border-slate-800 text-slate-300">
          <span>Link status</span>
          <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
            link.active ? "bg-emerald-950 text-emerald-400 border border-emerald-800" : "bg-rose-950 text-rose-400 border border-rose-800"
          }`}>
            {link.status ?? (link.active ? "ACTIVE" : "OUTAGE")}
          </span>
        </div>

        <button
          onClick={onClose}
          className="w-full mt-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition"
        >
          Dismiss Inspector
        </button>
      </div>
    </div>
  );
}

"use client";

import React, { useRef, useEffect, useState } from "react";
import { UAVState, EventLogEntry } from "@/types/swarm";
import { Activity } from "lucide-react";
import { STATUS_COLORS } from "@/lib/status";

interface TelemetryScopeProps {
  selectedUavId: string | null;
  uavs: Record<string, UAVState>;
  events: EventLogEntry[];
  onSelectUav: (id: string | null) => void;
  className?: string;
}

interface SamplePoint {
  t: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
}

export default function TelemetryScope({
  selectedUavId,
  uavs,
  events,
  onSelectUav,
  className
}: TelemetryScopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeUavId = selectedUavId || Object.keys(uavs)[0] || "uav_01";
  const currentUav = uavs[activeUavId];

  // 100-sample rolling buffer (10 seconds at 10 Hz)
  const bufferRef = useRef<SamplePoint[]>([]);
  const lastTimeRef = useRef<number>(-1);
  const eventsRef = useRef<EventLogEntry[]>(events);

  useEffect(() => {
    eventsRef.current = events;
  }, [events]);

  // Signal channel toggles
  const [showVx, setShowVx] = useState(true);
  const [showVy, setShowVy] = useState(true);
  const [showVz, setShowVz] = useState(true);
  const [showAz, setShowAz] = useState(true);

  // Update buffer on new UAV telemetry tick
  useEffect(() => {
    if (!currentUav) return;
    const now = Date.now();
    if (now - lastTimeRef.current < 70) return; // avoid duplicate writes within 10Hz tick
    lastTimeRef.current = now;

    const vel = currentUav.velocity || [0, 0, 0];
    const acc = currentUav.command_accel || [0, 0, 0];

    bufferRef.current.push({
      t: now / 1000,
      vx: vel[0],
      vy: vel[1],
      vz: vel[2],
      ax: acc[0],
      ay: acc[1],
      az: acc[2]
    });

    if (bufferRef.current.length > 100) {
      bufferRef.current.shift();
    }
  }, [currentUav]);

  // Reset buffer when selected UAV changes
  useEffect(() => {
    bufferRef.current = [];
  }, [activeUavId]);

  // High-performance Canvas 2D render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;

    const render = () => {
      animId = requestAnimationFrame(render);

      // Handle high-DPI
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const width = rect.width;
      const height = rect.height;

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background
      ctx.fillStyle = STATUS_COLORS.bg;
      ctx.fillRect(0, 0, width, height);

      // Grid lines
      const paddingX = 45;
      const paddingY = 25;
      const plotW = width - paddingX - 15;
      const plotH = height - paddingY * 2;
      const zeroY = paddingY + plotH / 2;

      ctx.strokeStyle = "rgba(236, 230, 223, 0.14)";
      ctx.lineWidth = 1;

      // Horizontal grid & labels (-10 to +10 m/s scale)
      const maxVal = 10.0;
      const ySteps = [-10, -5, 0, 5, 10];
      ctx.font = "12px monospace";
      ctx.fillStyle = STATUS_COLORS.dim;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";

      ySteps.forEach(val => {
        const y = zeroY - (val / maxVal) * (plotH / 2);
        ctx.beginPath();
        ctx.setLineDash(val === 0 ? [] : [3, 4]);
        ctx.strokeStyle = val === 0 ? "rgba(236, 230, 223, 0.35)" : "rgba(236, 230, 223, 0.12)";
        ctx.moveTo(paddingX, y);
        ctx.lineTo(paddingX + plotW, y);
        ctx.stroke();
        ctx.fillText(`${val > 0 ? "+" : ""}${val.toFixed(0)}`, paddingX - 6, y);
      });
      ctx.setLineDash([]);

      const pts = bufferRef.current;
      if (pts.length < 2) {
        ctx.fillStyle = STATUS_COLORS.dim;
        ctx.textAlign = "center";
        ctx.font = "12px monospace";
        ctx.fillText("Buffering telemetry stream (10 Hz)...", width / 2, height / 2);
        ctx.restore();
        return;
      }

      const getX = (i: number) => paddingX + (i / 99) * plotW;
      const getY = (val: number) => zeroY - (Math.max(-maxVal, Math.min(maxVal, val)) / maxVal) * (plotH / 2);

      // Draw DYNAMICS_CHANGE event markers
      const firstT = pts[0].t;
      const lastT = pts[pts.length - 1].t;
      const duration = Math.max(1, lastT - firstT);

      const recentDynEvents = eventsRef.current.filter(
        e => e.title.includes("DYNAMICS_CHANGE")
      );

      if (recentDynEvents.length > 0) {
        // Draw last event vertical line
        const eventX = paddingX + plotW * 0.7; // approximate visual injection marker
        ctx.strokeStyle = STATUS_COLORS.degraded;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(eventX, paddingY);
        ctx.lineTo(eventX, paddingY + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = STATUS_COLORS.degraded;
        ctx.font = "bold 12px monospace";
        ctx.textAlign = "center";
        ctx.fillText("▲ DYNAMICS_CHANGE", eventX, paddingY - 8);
      }

      // 1. Draw Vx
      if (showVx) {
        ctx.strokeStyle = STATUS_COLORS.danger;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = getX(i);
          const y = getY(p.vx);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }

      // 2. Draw Vy
      if (showVy) {
        ctx.strokeStyle = STATUS_COLORS.healthy;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = getX(i);
          const y = getY(p.vy);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }

      // 3. Draw Vz
      if (showVz) {
        ctx.strokeStyle = STATUS_COLORS.fg;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = getX(i);
          const y = getY(p.vz);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }

      // 4. Draw Commanded Accel u_z
      if (showAz) {
        ctx.strokeStyle = STATUS_COLORS.hot;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = getX(i);
          const y = getY(p.az);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Time axis label
      ctx.fillStyle = STATUS_COLORS.dim;
      ctx.textAlign = "left";
      ctx.fillText("-10.0 s", paddingX, paddingY + plotH + 16);
      ctx.textAlign = "right";
      ctx.fillText("0.0 s (Live 10Hz)", paddingX + plotW, paddingY + plotH + 16);

      ctx.restore();
    };

    render();

    return () => {
      cancelAnimationFrame(animId);
    };
  }, [showVx, showVy, showVz, showAz]);

  const latest = currentUav
    ? {
        vx: currentUav.velocity?.[0] ?? 0,
        vy: currentUav.velocity?.[1] ?? 0,
        vz: currentUav.velocity?.[2] ?? 0,
        az: currentUav.command_accel?.[2] ?? 0,
      }
    : null;

  return (
    <div className={`w-full bg-bg p-3 flex flex-col gap-3 ${className || ""}`}>
      {/* Scope Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
        <div className="flex items-center gap-2">
          <Activity className="text-fg" size={16} />
          <h3 className="text-xs font-bold text-fg uppercase tracking-wider font-mono">
            Signal Oscilloscope (10s Buffer · 10 Hz)
          </h3>
        </div>

        {/* Selected UAV Dropdown */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-dim uppercase">Target:</span>
          <select
            value={activeUavId}
            onChange={e => onSelectUav(e.target.value)}
            className="bg-bg border border-rule text-fg text-xs font-mono font-bold rounded-[2px] px-2 py-1"
          >
            {Object.keys(uavs).map(id => (
              <option key={id} value={id}>
                {id.toUpperCase()} ({uavs[id]?.role || "UAV"})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Signal Channel Toggles & Real-Time Readouts */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 cursor-pointer font-semibold select-none" style={{ color: STATUS_COLORS.danger }}>
            <input
              type="checkbox"
              checked={showVx}
              onChange={e => setShowVx(e.target.checked)}
              className="accent-hot"
            />
            v_x: <span className="text-fg">{latest ? latest.vx.toFixed(1) : "0.0"} m/s</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer font-semibold select-none" style={{ color: STATUS_COLORS.healthy }}>
            <input
              type="checkbox"
              checked={showVy}
              onChange={e => setShowVy(e.target.checked)}
              className="accent-hot"
            />
            v_y: <span className="text-fg">{latest ? latest.vy.toFixed(1) : "0.0"} m/s</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer font-semibold select-none text-fg">
            <input
              type="checkbox"
              checked={showVz}
              onChange={e => setShowVz(e.target.checked)}
              className="accent-hot"
            />
            v_z: <span className="text-fg">{latest ? latest.vz.toFixed(1) : "0.0"} m/s</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer font-semibold select-none text-hot">
            <input
              type="checkbox"
              checked={showAz}
              onChange={e => setShowAz(e.target.checked)}
              className="accent-hot"
            />
            cmd a_z: <span className="text-fg">{latest ? latest.az.toFixed(1) : "0.0"} m/s²</span>
          </label>
        </div>
      </div>

      {/* Oscilloscope Canvas */}
      <div className="w-full flex-1 min-h-[240px] border border-rule rounded-[2px] overflow-hidden bg-bg relative">
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
        />
      </div>
    </div>
  );
}

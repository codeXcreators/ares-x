"use client";

import React, { useState, useRef, useEffect } from "react";
import { Chip, Segmented, Popover } from "@/components/ui";
import { NETWORK_STATE_MAP, STATUS_COLORS } from "@/lib/status";
import type { SwarmState, NetworkState } from "@/types/swarm";
import type { ViewMode, OverlayMode, IncidentAnalysis } from "./useDashboardState";

interface TopBarProps {
  frame: SwarmState;
  status: "idle" | "connecting" | "live" | "stale";
  replay: boolean;
  incident?: IncidentAnalysis | null;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  overlayMode: OverlayMode;
  onOverlayModeChange: (mode: OverlayMode) => void;
  onToggleFleet: () => void;
  fleetDrawerOpen: boolean;
}

const formatClock = (s: number) => {
  const m = Math.floor(s / 60).toString().padStart(2, "0");
  const sec = Math.floor(s % 60).toString().padStart(2, "0");
  return `T+${m}:${sec}`;
};

export function TopBar({
  frame,
  status,
  replay,
  incident = null,
  viewMode,
  onViewModeChange,
  overlayMode,
  onOverlayModeChange,
  onToggleFleet,
  fleetDrawerOpen,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  let networkState = (frame.global_network_state ?? "HEALTHY") as NetworkState;
  if (incident?.active) {
    if (incident.recovered) {
      networkState = "HEALTHY";
    } else if (incident.relayed) {
      networkState = "RECOVERING";
    } else if (incident.injectedTitle.includes("DEGRADED")) {
      networkState = "DEGRADED";
    } else {
      networkState = "CRITICAL";
    }
  }
  const netVisual = NETWORK_STATE_MAP[networkState] ?? NETWORK_STATE_MAP.HEALTHY;
  const missionName = (frame.mission_name ?? frame.scenario).replaceAll("_", " ");
  const executionMode = frame.mode === "hardware" ? "HW" : "SIM";

  return (
    <header className="h-[44px] shrink-0 border-b border-rule bg-bg px-4 flex items-center justify-between gap-4 select-none z-30">
      {/* Left: Brand + Mission info */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onToggleFleet}
          className={`flex items-center justify-center h-6 px-1.5 rounded-[2px] border border-rule text-[11px] font-mono uppercase tracking-wider transition-colors cursor-pointer ${
            fleetDrawerOpen
              ? "bg-[rgba(236,230,223,0.12)] text-fg"
              : "text-dim hover:text-fg hover:bg-white/5"
          }`}
          title="Toggle Fleet Strip [F]"
          aria-label="Toggle Fleet Drawer"
        >
          Fleet
        </button>

        <div className="flex items-baseline gap-2 min-w-0">
          <span className="big text-xl tracking-wider text-fg leading-none shrink-0">
            ARES-X
          </span>
          <span className="text-dim text-xs truncate max-w-[140px] sm:max-w-[200px] capitalize font-medium">
            {missionName}
          </span>
          <span className="hidden md:inline font-mono text-[11px] text-dim/80 truncate">
            {frame.scenario} · s:{frame.seed ?? 0} · {frame.flight_controller ?? "nominal"}
          </span>
        </div>
      </div>

      {/* Center: View Switcher (Map vs Network) */}
      <div className="hidden sm:flex items-center">
        <Segmented<ViewMode>
          size="sm"
          options={[
            { value: "map", label: "Map" },
            { value: "network", label: "Network" },
          ]}
          value={overlayMode ? ("" as ViewMode) : viewMode}
          onChange={(val) => {
            onViewModeChange(val);
            if (overlayMode) onOverlayModeChange(null);
          }}
        />
      </div>

      {/* Right: Mesh Status + Clock + Live Chip + Tools Menu */}
      <div className="flex items-center gap-2.5 shrink-0">
        {/* Mesh Status Chip */}
        <Chip
          label={networkState}
          color={netVisual.color}
          shape={netVisual.shape}
          className="hidden xs:inline-flex text-[11px] py-0 px-1.5"
        />

        {/* Mission Clock */}
        <span className="font-mono text-xs font-semibold tracking-tight text-fg">
          {formatClock(frame.timestamp)}
        </span>

        {/* Live / Replay / Sim status */}
        <span
          className={`inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 font-mono text-xs uppercase tracking-wider ${
            replay
              ? "border-hot/50 bg-hot/10 text-hot"
              : status === "live"
              ? "border-healthy/40 bg-healthy/10 text-healthy"
              : "border-degraded/50 bg-degraded/10 text-degraded"
          }`}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: replay
                ? "var(--color-status-backup-relay)"
                : status === "live"
                ? "var(--color-status-healthy)"
                : "var(--color-status-degraded)",
            }}
          />
          {replay ? "REPLAY" : status === "live" ? `LIVE · ${executionMode}` : "RECONNECTING"}
        </span>

        {/* Secondary Views Menu (Review / Engineering overlays) */}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Modes and Tools"
            className={`h-6 px-2 rounded-[2px] border border-rule text-xs font-medium transition-colors cursor-pointer ${
              overlayMode
                ? "bg-white/10 text-fg font-semibold border-fg/40"
                : "text-dim hover:text-fg hover:bg-white/5"
            }`}
          >
            {overlayMode === "review"
              ? "Review ▾"
              : overlayMode === "engineering"
              ? "Engineering ▾"
              : "Tools ▾"}
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1 w-44 rounded-[3px] border border-rule bg-bg p-1 shadow-2xl z-50 text-xs">
              <button
                onClick={() => {
                  onOverlayModeChange(null);
                  setMenuOpen(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-[2px] transition-colors cursor-pointer ${
                  overlayMode === null ? "text-fg bg-white/10" : "text-dim hover:text-fg hover:bg-white/5"
                }`}
              >
                Primary GCS Stage
              </button>
              <button
                onClick={() => {
                  onOverlayModeChange(overlayMode === "review" ? null : "review");
                  setMenuOpen(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-[2px] transition-colors cursor-pointer ${
                  overlayMode === "review" ? "text-fg font-medium bg-white/10" : "text-dim hover:text-fg hover:bg-white/5"
                }`}
              >
                Review & Analytics
              </button>
              <button
                onClick={() => {
                  onOverlayModeChange(overlayMode === "engineering" ? null : "engineering");
                  setMenuOpen(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-[2px] transition-colors cursor-pointer ${
                  overlayMode === "engineering" ? "text-fg font-medium bg-white/10" : "text-dim hover:text-fg hover:bg-white/5"
                }`}
              >
                Flight Engineering & Twins
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

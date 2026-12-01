"use client";

import React, { useEffect } from "react";
import {
  useDashboardState,
  TopBar,
  Stage,
  FleetDrawer,
  RightRail,
  BottomDock,
} from "@/components/dashboard";

export default function MissionCommandCenter() {
  const state = useDashboardState();

  // Keyboard shortcut: Press 'F' to toggle fleet strip, 'Esc' to close drawers / overlays
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === "f" || e.key === "F") {
        state.setFleetDrawerOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        if (state.overlayMode) state.setOverlayMode(null);
        if (state.fleetDrawerOpen) state.setFleetDrawerOpen(false);
        if (state.selection || state.inspectedLink) {
          state.selectUav(null);
          state.selectPoi(null);
          state.setInspectedLink(null);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [state]);

  // Restyled Empty / Connecting state
  if (!state.frame || !state.live) {
    return (
      <div className="h-[100dvh] w-screen bg-bg text-fg flex flex-col justify-center items-center p-6 select-none">
        <div className="max-w-md w-full border border-rule p-8 rounded-[3px] bg-bg flex flex-col items-center text-center space-y-4">
          <span className="big text-3xl tracking-widest text-fg">ARES-X</span>
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                state.status === "stale"
                  ? "bg-degraded animate-pulse"
                  : "bg-hot animate-ping"
              }`}
            />
            <span className="text-xs font-mono uppercase text-dim">
              {state.status === "stale"
                ? "Telemetry stream interrupted"
                : "Awaiting local simulation backend"}
            </span>
          </div>
          <p className="text-xs text-dim leading-relaxed">
            Connect to the local FastAPI simulation server on port 8000 to stream live multi-hop mesh telemetry.
          </p>
          <div className="w-full bg-white/[0.03] border border-rule p-2 rounded-[2px] font-mono text-xs text-fg select-all">
            python -c &quot;import uvicorn; from ares.server import app; uvicorn.run(app, port=8000)&quot;
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-screen overflow-hidden bg-bg text-fg flex flex-col select-none">
      {/* 1. TopBar (44px fixed) */}
      <TopBar
        frame={state.frame}
        status={state.status}
        replay={state.replay}
        incident={state.incident}
        viewMode={state.viewMode}
        onViewModeChange={state.setViewMode}
        overlayMode={state.overlayMode}
        onOverlayModeChange={state.setOverlayMode}
        fleetDrawerOpen={state.fleetDrawerOpen}
        onToggleFleet={() => state.setFleetDrawerOpen((v) => !v)}
      />

      {/* 2. Middle Row: FleetDrawer + Stage + RightRail */}
      <div className="relative flex-1 min-h-0 flex flex-col xl:flex-row overflow-hidden">
        {/* Collapsible Fleet Drawer on left */}
        <FleetDrawer
          state={state.frame}
          frames={state.frames}
          selectedUavId={state.uavId}
          onSelectUav={state.selectUav}
          isOpen={state.fleetDrawerOpen}
          onClose={() => state.setFleetDrawerOpen(false)}
        />

        {/* Primary Stage (3D Map / Network / Full-stage overlays) */}
        <main className="relative flex-1 h-full min-h-0 overflow-hidden">
          <Stage
            frame={state.frame}
            frames={state.frames}
            viewMode={state.viewMode}
            overlayMode={state.overlayMode}
            onCloseOverlay={() => state.setOverlayMode(null)}
            selectedUavId={state.uavId}
            selectedPoiId={state.poiId}
            onSelectUav={state.selectUav}
            onSelectPoi={state.selectPoi}
            onSelectLink={state.setInspectedLink}
            beforeDisturbance={state.beforeDisturbance}
            incident={state.incident}
            replay={state.replay}
          />
        </main>

        {/* Right Rail (360px on desktop >= 1280px, responsive bottom scroll on mobile/tablet) */}
        <RightRail
          state={state.frame}
          frames={state.frames}
          events={state.events}
          incident={state.incident}
          lastRecoveryS={state.lastRecoveryS}
          uavId={state.uavId}
          poiId={state.poiId}
          link={state.activeLink ?? null}
          onSelectUav={state.selectUav}
          onSelectPoi={state.selectPoi}
          onSelectLink={state.setInspectedLink}
        />
      </div>

      {/* 3. Bottom Dock (64px fixed) */}
      <BottomDock
        live={state.live}
        frames={state.frames}
        events={state.events}
        canControl={state.canControl}
        incidentActive={!!state.incident?.active}
        recording={state.recording}
        onRecording={state.setRecording}
        replayIndex={state.replayIndex}
        onReplayIndex={state.setReplayIndex}
        onInject={state.injectDisturbance}
        onSetFlight={state.setFlight}
        onSelectScenario={state.selectScenario}
        onPause={state.pause}
        onResume={state.resume}
        onStop={state.stop}
        onReset={state.reset}
      />
    </div>
  );
}

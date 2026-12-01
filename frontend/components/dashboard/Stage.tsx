"use client";

import React from "react";
import TacticalMap3D from "@/components/TacticalMap3D";
import NetworkGraphView from "@/components/NetworkGraphView";
import TelemetryScope from "@/components/TelemetryScope";
import ComparisonView from "@/components/ComparisonView";
import ExperimentAnalytics from "@/components/ExperimentAnalytics";
import type { SwarmState, LinkMetrics } from "@/types/swarm";
import type { ViewMode, OverlayMode, IncidentAnalysis } from "./useDashboardState";

interface StageProps {
  frame: SwarmState;
  frames: readonly SwarmState[];
  viewMode: ViewMode;
  overlayMode: OverlayMode;
  onCloseOverlay: () => void;
  selectedUavId: string | null;
  selectedPoiId: string | null;
  onSelectUav: (id: string | null) => void;
  onSelectPoi: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics | null) => void;
  beforeDisturbance?: SwarmState;
  incident?: IncidentAnalysis | null;
  replay: boolean;
}

export function Stage({
  frame,
  frames,
  viewMode,
  overlayMode,
  onCloseOverlay,
  selectedUavId,
  selectedPoiId,
  onSelectUav,
  onSelectPoi,
  onSelectLink,
  beforeDisturbance,
  incident,
  replay,
}: StageProps) {
  // If a secondary full-stage mode is selected, render it with a quick return header
  if (overlayMode === "review") {
    return (
      <div className="relative h-full w-full bg-bg overflow-y-auto p-4 z-20">
        <div className="flex items-center justify-between border-b border-rule pb-2 mb-4">
          <span className="text-xs uppercase tracking-wider font-semibold text-fg">
            Mission Review & Batch Analytics
          </span>
          <button
            onClick={onCloseOverlay}
            className="text-xs font-mono uppercase text-dim hover:text-fg px-2 py-1 border border-rule rounded-[2px]"
          >
            Back to GCS Stage [Esc]
          </button>
        </div>
        <ExperimentAnalytics
          frames={frames}
          state={frame}
          archived={replay}
          selectedUavId={selectedUavId}
        />
      </div>
    );
  }

  if (overlayMode === "engineering") {
    return (
      <div className="relative h-full w-full bg-bg overflow-y-auto p-4 z-20">
        <div className="flex items-center justify-between border-b border-rule pb-2 mb-4">
          <div className="flex items-center gap-3">
            <span className="text-xs uppercase tracking-wider font-semibold text-fg">
              Engineering Diagnostics
            </span>
            <span className="text-xs font-mono uppercase px-2 py-0.5 border border-degraded/60 text-degraded rounded-[2px]">
              FOR TUNING · NOT FOR DEMO
            </span>
          </div>
          <button
            onClick={onCloseOverlay}
            className="text-xs font-mono uppercase text-dim hover:text-fg px-2 py-1 border border-rule rounded-[2px] cursor-pointer"
          >
            Back to GCS Stage [Esc]
          </button>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-rule border border-rule rounded-[2px]">
          <TelemetryScope
            selectedUavId={selectedUavId}
            uavs={frame.uavs}
            events={frame.events}
            onSelectUav={onSelectUav}
          />
          <ComparisonView
            swarmState={frame}
            selectedUavId={selectedUavId}
            onSelectUav={onSelectUav}
          />
        </div>
      </div>
    );
  }

  // Primary 3D Map or Network Graph
  return (
    <div className="relative h-full w-full overflow-hidden bg-bg">
      {viewMode === "map" ? (
        <TacticalMap3D
          swarmState={frame}
          selectedUavId={selectedUavId}
          selectedPoiId={selectedPoiId}
          onSelectUav={onSelectUav}
          onSelectPoi={onSelectPoi}
          onSelectLink={onSelectLink}
          history={frames}
          incident={incident}
          paused={!!overlayMode}
          className="h-full w-full"
        />
      ) : (
        <NetworkGraphView
          swarmState={frame}
          selectedUavId={selectedUavId}
          onSelectUav={onSelectUav}
          onSelectLink={onSelectLink}
          previous={beforeDisturbance}
        />
      )}

      {/* Top-Center Incident / Recovery Beat Stage Overlay (no box chrome) */}
      {incident?.active && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center text-center">
          {!incident.recovered ? (
            <>
              <span className="font-mono text-xs uppercase tracking-widest text-hot font-semibold">
                LINK LOST · {incident.affectedAsset} failed
              </span>
              <span className="big text-[88px] md:text-[116px] text-hot leading-[0.84] my-1">
                {incident.elapsedSeconds.toFixed(1)}s
              </span>
              <span className="font-mono text-xs text-fg/80">
                {incident.disconnectedCount} UAV{incident.disconnectedCount === 1 ? "" : "s"} without a path to GCS
              </span>
            </>
          ) : (
            <>
              <span className="font-mono text-xs uppercase tracking-widest text-healthy font-semibold">
                Mesh restored
              </span>
              <span className="big text-[88px] md:text-[116px] text-healthy leading-[0.84] my-1">
                {(incident.recoveryTimeS ?? 0).toFixed(1)}s
              </span>
              <span className="font-mono text-xs text-fg">
                {incident.newLifelineText || "GCS"} · {incident.newLifelineHops} hop{incident.newLifelineHops === 1 ? "" : "s"}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

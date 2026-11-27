"use client";

import React, { useState, useMemo } from "react";
import {
  SectionLabel,
  Chip,
  Meter,
  Sparkline,
} from "@/components/ui";
import { ROLE_STATUS_MAP, STATUS_COLORS, getLinkStatus } from "@/lib/status";
import type {
  SwarmState,
  UAVRole,
  Position,
  LinkMetrics,
  EventLogEntry,
} from "@/types/swarm";
import type { IncidentAnalysis } from "./useDashboardState";
import { ArrowLeft } from "lucide-react";

interface RightRailProps {
  state: SwarmState;
  frames: readonly SwarmState[];
  events: EventLogEntry[];
  incident?: IncidentAnalysis | null;
  lastRecoveryS?: number | null;
  uavId: string | null;
  poiId: string | null;
  link: LinkMetrics | null;
  onSelectUav: (id: string | null) => void;
  onSelectPoi: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics | null) => void;
}

const EventFeedRow = React.memo(function EventFeedRow({
  evt,
  count,
  isExpanded,
  onToggle,
}: {
  evt: EventLogEntry;
  count: number;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const dotColor =
    evt.severity === "danger"
      ? STATUS_COLORS.outage
      : evt.severity === "warning"
      ? STATUS_COLORS.degraded
      : evt.severity === "success"
      ? STATUS_COLORS.healthy
      : "var(--color-fg)";

  const normalizedTitle = evt.title
    .replaceAll("_", " ")
    .replace(/uav[_\s-]?(\d+)/gi, (_, n) => `UAV_${n.padStart(2, "0")}`);

  const normalizedDesc = evt.description?.replace(/uav[_\s-]?(\d+)/gi, (_, n) =>
    `UAV_${n.padStart(2, "0")}`
  );

  return (
    <div
      onClick={onToggle}
      className="py-2 hover:bg-white/[0.03] transition-colors cursor-pointer"
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="h-1.5 w-1.5 rounded-full shrink-0"
            style={{ backgroundColor: dotColor }}
          />
          <span className="text-fg font-sans font-medium text-xs truncate">
            {normalizedTitle}
          </span>
          {count > 1 && (
            <span className="px-1 rounded-[2px] border border-rule text-dim font-mono text-xs shrink-0">
              ×{count}
            </span>
          )}
        </div>
        <span className="text-xs text-dim shrink-0">
          T+{evt.timestamp.toFixed(1)}s
        </span>
      </div>
      {isExpanded && normalizedDesc && (
        <p className="mt-1.5 text-xs text-dim font-sans leading-relaxed pl-3">
          {normalizedDesc}
        </p>
      )}
    </div>
  );
});

const nodeName = (id: string) => {
  if (id === "__gcs__" || id === "GCS") return "GCS";
  const num = id.replace(/[^0-9]/g, "");
  return num ? `UAV_${num.padStart(2, "0")}` : id.toUpperCase();
};

const formatPosition = (value: Position) => value.map((axis) => axis.toFixed(1)).join(" / ");

const INCIDENT_START_EVENTS = new Set([
  "UAV_FAILURE_INJECTED",
  "UAV_FAILURE_DETECTED",
  "LINK_OUTAGE",
  "LINK_DEGRADED",
  "PRIORITY_ESCALATED",
  "RECOVERY_STARTED",
]);

export function RightRail({
  state,
  frames,
  events,
  incident = null,
  lastRecoveryS = null,
  uavId,
  poiId,
  link,
  onSelectUav,
  onSelectPoi,
  onSelectLink,
}: RightRailProps) {
  const [expandedEventSeq, setExpandedEventSeq] = useState<number | string | null>(null);

  // 1. Determine active rail state: Inspector > Incident > Mission
  const isInspector = !!uavId || !!poiId || !!link;
  const incidentAnalysis = incident;

  // Derived selected entities
  const uav = uavId ? state.uavs[uavId] : undefined;
  const poi = poiId ? state.pois[poiId] : undefined;

  // Selected UAV history samples for PDR sparkline
  const uavPdrHistory = useMemo(() => {
    if (!uavId) return [];
    return frames
      .slice(-25)
      .flatMap((f) => (f.uavs[uavId] ? [Math.round(f.uavs[uavId].end_to_end_pdr * 100)] : []));
  }, [frames, uavId]);

  const reversedEvents = useMemo(() => {
    const rev = [...events].reverse();
    const coalesced: Array<{ evt: EventLogEntry; count: number }> = [];
    for (const evt of rev) {
      const prev = coalesced.at(-1);
      const sameType = (prev?.evt.event_type ?? prev?.evt.title) === (evt.event_type ?? evt.title);
      const sameSubjects = (prev?.evt.source ?? "") === (evt.source ?? "");
      if (prev && sameType && sameSubjects) {
        prev.count += 1;
      } else {
        coalesced.push({ evt, count: 1 });
      }
      if (coalesced.length >= 50) break;
    }
    return coalesced;
  }, [events]);

  // ----------------------------------------------------
  // STATE C: INSPECTOR MODE
  // ----------------------------------------------------
  if (isInspector) {
    return (
      <aside className="w-full xl:w-[360px] h-full shrink-0 border-l border-rule bg-bg flex flex-col overflow-y-auto select-none p-3 space-y-4">
        {/* Back button header */}
        <div className="flex items-center justify-between border-b border-rule pb-2">
          <button
            onClick={() => {
              onSelectUav(null);
              onSelectPoi(null);
              onSelectLink(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-mono uppercase text-dim hover:text-fg transition-colors cursor-pointer"
          >
            <ArrowLeft size={13} /> Return to Mission
          </button>
          <span className="text-[10px] font-mono uppercase text-dim/70">
            Inspector Active
          </span>
        </div>

        {/* 1. UAV Inspector */}
        {uav && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="big text-2xl text-fg leading-none">
                  {nodeName(uav.id)}
                </span>
                <span className="block text-[11px] font-mono text-dim mt-0.5">
                  Task: {uav.current_task ?? "Autonomous Survey"}
                </span>
              </div>
              <Chip
                label={uav.role}
                color={ROLE_STATUS_MAP[uav.role as UAVRole]?.color}
                shape={ROLE_STATUS_MAP[uav.role as UAVRole]?.shape}
              />
            </div>

            {/* Battery & Health */}
            <div className="border border-rule p-3 rounded-[3px] space-y-2 bg-white/[0.02]">
              <Meter
                value={uav.battery}
                label="Battery Level"
                valueLabel={`${uav.battery.toFixed(1)}%`}
                color="var(--color-fg)"
              />
              <div className="flex justify-between text-xs pt-1">
                <span className="text-dim">Health State:</span>
                <span className="font-mono text-fg">{uav.health_state ?? "Nominal"}</span>
              </div>
            </div>

            {/* Flight Kinematics */}
            <div className="border border-rule p-3 rounded-[3px] grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[11px] text-dim block">Speed</span>
                <span className="big text-xl text-fg font-black">
                  {Math.hypot(...uav.velocity).toFixed(1)}{" "}
                  <span className="text-xs font-mono text-dim font-normal">m/s</span>
                </span>
              </div>
              <div>
                <span className="text-[11px] text-dim block">Altitude</span>
                <span className="big text-xl text-fg font-black">
                  {uav.position[2].toFixed(1)}{" "}
                  <span className="text-xs font-mono text-dim font-normal">m</span>
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-[11px] text-dim block">Position (X / Y / Z)</span>
                <span className="font-mono text-[11px] text-fg">
                  {formatPosition(uav.position)}
                </span>
              </div>
            </div>

            {/* Mesh Connection & PDR Sparkline */}
            <div className="border border-rule p-3 rounded-[3px] space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-dim block">Delivery PDR</span>
                  <span className="font-mono text-xs font-semibold text-fg">
                    {(uav.end_to_end_pdr * 100).toFixed(1)}%
                  </span>
                </div>
                {uavPdrHistory.length > 1 && (
                  <Sparkline
                    data={uavPdrHistory}
                    width={90}
                    height={22}
                    strokeColor="var(--color-fg)"
                    fill
                  />
                )}
              </div>

              <div className="pt-2 border-t border-rule/60">
                <span className="text-[11px] text-dim block mb-1">
                  Active Multi-Hop Route ({uav.path_to_gcs.length > 1 ? `${uav.path_to_gcs.length - 1} hops` : "None"})
                </span>
                <span className="font-mono text-xs text-hot break-words">
                  {uav.path_to_gcs.length > 1
                    ? uav.path_to_gcs.map(nodeName).join(" → ")
                    : "No Route to GCS (Mesh Outage)"}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 2. PoI Inspector */}
        {poi && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="big text-2xl text-fg leading-none">
                  {poi.id.toUpperCase()}
                </span>
                <span className="block text-[11px] font-mono text-dim mt-0.5">
                  Point of Interest
                </span>
              </div>
              <Chip
                label={`Priority ${poi.priority.toFixed(2)}`}
                color={poi.emergency ? STATUS_COLORS.outage : STATUS_COLORS.relay}
                shape={poi.emergency ? "triangle" : "circle"}
              />
            </div>

            <div className="border border-rule p-3 rounded-[3px] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-dim">Status:</span>
                <span className="font-mono text-fg font-semibold">{poi.status}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-dim">Assigned Vehicle:</span>
                <span className="font-mono text-hot">
                  {poi.assigned_uav ? nodeName(poi.assigned_uav) : "Unassigned"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-dim">Deadline:</span>
                <span className="font-mono text-fg">
                  {poi.deadline != null ? `T+${poi.deadline}s` : "None"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-dim">Coordinates:</span>
                <span className="font-mono text-fg">{formatPosition(poi.position)}</span>
              </div>
            </div>
          </div>
        )}

        {/* 3. Link Inspector (Replaces LinkDetailModal inline) */}
        {link && (
          <div className="space-y-4">
            <div>
              <span className="big text-2xl text-fg leading-none">
                RF Mesh Link
              </span>
              <div className="flex items-center gap-2 mt-1">
                <span className="font-mono text-xs font-bold text-fg">
                  {nodeName(link.uav_a)}
                </span>
                <span className="text-dim">↔</span>
                <span className="font-mono text-xs font-bold text-fg">
                  {nodeName(link.uav_b)}
                </span>
              </div>
            </div>

            <div className="border border-rule p-3 rounded-[3px] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-dim">Link Status:</span>
                <Chip
                  label={getLinkStatus(link.pdr, link.active)}
                  color={
                    !link.active
                      ? STATUS_COLORS.outage
                      : link.pdr < 75
                      ? STATUS_COLORS.degraded
                      : STATUS_COLORS.healthy
                  }
                  shape={!link.active ? "triangle" : link.pdr < 75 ? "square" : "circle"}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-rule/60">
                <div>
                  <span className="text-[11px] text-dim block">Delivery PDR</span>
                  <span className="font-mono text-base font-bold text-fg">
                    {(link.pdr * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-dim block">Distance</span>
                  <span className="font-mono text-base font-bold text-fg">
                    {link.distance_m.toFixed(1)} m
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-dim block">Est. Latency</span>
                  <span className="font-mono text-fg">
                    {link.latency_ms != null ? `${link.latency_ms.toFixed(1)} ms` : "—"}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-dim block">RSSI</span>
                  <span className="font-mono text-fg">
                    {link.rssi_dbm != null ? `${link.rssi_dbm.toFixed(1)} dBm` : "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </aside>
    );
  }

  // ----------------------------------------------------
  // STATE B: INCIDENT MODE (Auto-activates on disturbance)
  // ----------------------------------------------------
  if (incidentAnalysis && incidentAnalysis.active) {
    const inc = incidentAnalysis;
    const allGreen = inc.recovered;
    const fmtRoute = (p: string[] | null) =>
      p && p.length ? p.map(nodeName).join(" → ") : "No path";

    return (
      <aside className="w-full xl:w-[360px] h-full shrink-0 border-l border-rule bg-bg flex flex-col overflow-y-auto select-none p-3 space-y-4">
        {/* Incident Header */}
        <div
          className={`p-3 rounded-[3px] space-y-1 border ${
            allGreen ? "border-healthy/40 bg-healthy/10" : "border-hot/40 bg-hot/10"
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`inline-flex items-center gap-1.5 font-mono text-xs uppercase font-bold tracking-wider ${
                allGreen ? "text-healthy" : "text-hot"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  allGreen ? "bg-healthy" : "bg-hot animate-ping"
                }`}
              />
              {allGreen ? "Mesh Restored" : "Active Disturbance"}
            </span>
            <span className={`font-mono text-xs font-bold ${allGreen ? "text-healthy" : "text-hot"}`}>
              {allGreen && inc.recoveryTimeS !== null
                ? `+${inc.recoveryTimeS.toFixed(1)}s`
                : `T+${inc.injectedAt.toFixed(1)}s`}
            </span>
          </div>
          <span className="big text-xl text-fg font-black tracking-wide block truncate">
            {inc.injectedTitle}
          </span>
          <span className="text-xs text-dim block">
            Target: <span className="font-mono text-fg">{inc.affectedAsset}</span>
          </span>
        </div>

        {/* 4-Step Autonomous Recovery Story (all green on RECOVERY_COMPLETED) */}
        <div className="space-y-2">
          <SectionLabel as="h2">Autonomous Fault Recovery</SectionLabel>
          <div className="border border-rule p-3 rounded-[3px] space-y-3 font-mono text-xs">
            {/* Step 1: Injected */}
            <div className="flex items-start gap-2.5">
              <span
                className="mt-0.5 h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: allGreen ? STATUS_COLORS.healthy : STATUS_COLORS.hot }}
              />
              <div className="flex-1">
                <div className="flex justify-between">
                  <span className="font-semibold text-fg">1. Fault Injected</span>
                  <span className="text-dim">T+{inc.injectedAt.toFixed(1)}s</span>
                </div>
                <p className="text-xs text-dim font-sans mt-0.5">
                  Disruption introduced to {inc.affectedAsset}.
                </p>
              </div>
            </div>

            {/* Step 2: Detected */}
            <div className="flex items-start gap-2.5">
              <span
                className="mt-0.5 h-2 w-2 rounded-full shrink-0"
                style={{
                  backgroundColor: allGreen
                    ? STATUS_COLORS.healthy
                    : inc.detected
                    ? STATUS_COLORS.hot
                    : "rgba(141,136,146,0.3)",
                }}
              />
              <div className="flex-1">
                <div className="flex justify-between">
                  <span className={inc.detected || allGreen ? "font-semibold text-fg" : "text-dim"}>
                    2. Fault Detected
                  </span>
                  <span className="text-dim">
                    {inc.detectionDelta !== null ? `+${inc.detectionDelta}s` : allGreen ? "+0.0s" : "pending"}
                  </span>
                </div>
                <p className="text-xs text-dim font-sans mt-0.5">
                  Topology heartbeat flagged loss.
                </p>
              </div>
            </div>

            {/* Step 3: Relay Reassigned */}
            <div className="flex items-start gap-2.5">
              <span
                className="mt-0.5 h-2 w-2 rounded-full shrink-0"
                style={{
                  backgroundColor: allGreen
                    ? STATUS_COLORS.healthy
                    : inc.relayed
                    ? STATUS_COLORS.backupRelay
                    : "rgba(141,136,146,0.3)",
                }}
              />
              <div className="flex-1">
                <div className="flex justify-between">
                  <span className={inc.relayed || allGreen ? "font-semibold text-fg" : "text-dim"}>
                    3. Relay Reassigned
                  </span>
                  <span className="text-dim">
                    {inc.relayed || allGreen ? "autonomous" : "calculating"}
                  </span>
                </div>
                <p className="text-xs text-dim font-sans mt-0.5">
                  {inc.relayText ?? "Evolving mesh chain to preserve line."}
                </p>
              </div>
            </div>

            {/* Step 4: Recovered */}
            <div className="flex items-start gap-2.5">
              <span
                className="mt-0.5 h-2 w-2 rounded-full shrink-0"
                style={{
                  backgroundColor: inc.recovered ? STATUS_COLORS.healthy : "rgba(141,136,146,0.3)",
                }}
              />
              <div className="flex-1">
                <div className="flex justify-between">
                  <span className={inc.recovered ? "font-semibold text-healthy" : "text-dim"}>
                    4. Swarm Recovered
                  </span>
                  <span className={inc.recovered ? "text-healthy" : "text-dim"}>
                    {inc.recoveryTimeS !== null ? `+${inc.recoveryTimeS.toFixed(1)}s` : "in progress"}
                  </span>
                </div>
                <p className="text-xs text-dim font-sans mt-0.5">
                  Multi-hop continuity re-established.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Before vs After Impact */}
        <div className="space-y-2">
          <SectionLabel as="h2">Mission Resilience Impact</SectionLabel>
          <div className="border border-rule p-3 rounded-[3px] space-y-2 text-xs">
            <div className="flex justify-between items-baseline">
              <span className="text-dim">Overall Score:</span>
              <span className="font-mono text-fg font-semibold">
                {inc.scoreBefore.toFixed(1)} → {inc.scoreNow.toFixed(1)}
              </span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-dim">Fault Recovery Pts:</span>
              <span className="font-mono text-fg font-semibold">
                {inc.faultRecoveryBefore.toFixed(1)} → {inc.faultRecoveryNow.toFixed(1)} / 15
              </span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-dim">Connectivity:</span>
              <span className="font-mono text-fg font-semibold">
                {inc.connectivityBefore.toFixed(1)}% → {inc.connectivityNow.toFixed(1)}%
              </span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-dim">Survey Completion:</span>
              <span className="font-mono text-fg font-semibold">
                {inc.surveyBefore.toFixed(1)}% → {inc.surveyNow.toFixed(1)}%
              </span>
            </div>
            {(inc.pathBefore || inc.pathNow) && (
              <div className="pt-1.5 border-t border-rule/60 space-y-1 font-mono">
                <span className="text-dim block font-sans">Path to GCS (Before → Now):</span>
                <div className="text-dim truncate">{fmtRoute(inc.pathBefore)}</div>
                <div className="text-fg truncate">{fmtRoute(inc.pathNow)}</div>
              </div>
            )}
          </div>
        </div>
      </aside>
    );
  }

  // ----------------------------------------------------
  // STATE A: MISSION MODE (Default)
  // ----------------------------------------------------
  // Calculate exact weighted points (raw 0-100 × weight) so n <= max and sum = overall_score
  const rawSub = state.metrics.subscores ?? {
    mission: state.metrics.mission_completion_rate,
    communication: state.metrics.mean_pdr,
    role_management: 50.0,
    fault_recovery: 95.0,
    safety: Math.max(0, 100 - state.metrics.collision_count * 20),
    innovation: 90.0,
  };

  const weightedPoints = {
    mission: (rawSub.mission ?? 0) * 0.25,
    communication: (rawSub.communication ?? 0) * 0.25,
    role_management: (rawSub.role_management ?? 0) * 0.20,
    fault_recovery: (rawSub.fault_recovery ?? 0) * 0.15,
    safety: (rawSub.safety ?? 0) * 0.10,
    innovation: (rawSub.innovation ?? 0) * 0.05,
  };

  const calculatedSum = (
    weightedPoints.mission +
    weightedPoints.communication +
    weightedPoints.role_management +
    weightedPoints.fault_recovery +
    weightedPoints.safety +
    weightedPoints.innovation
  ).toFixed(1);

  const fleetList = Object.values(state.uavs);
  const activeCount = fleetList.filter(
    (u) => u.role !== "FAILED" && u.role !== "RTB"
  ).length;

  return (
    <aside className="w-full xl:w-[360px] h-full shrink-0 border-l border-rule bg-bg flex flex-col overflow-y-auto select-none p-3 space-y-4">
      {/* 1. Overall Competition Score & Challenge Weights */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between border-b border-rule pb-1.5">
          <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-dim">
            Overall Challenge Score
          </span>
          <span className="font-mono text-xs text-dim">/ 100 max</span>
        </div>

        <div className="flex items-baseline gap-2.5">
          <span className="big text-5xl font-black text-fg leading-none tracking-tight">
            {calculatedSum}
          </span>
          <div className="flex flex-col">
            <span className="text-xs font-mono uppercase font-semibold text-fg">
              {Number(calculatedSum) >= 85
                ? "OPTIMAL"
                : Number(calculatedSum) >= 70
                ? "NOMINAL"
                : Number(calculatedSum) >= 50
                ? "DEGRADED"
                : "CRITICAL"}
            </span>
            <span className="text-xs font-mono text-dim">
              weighted composite
              {lastRecoveryS !== null ? ` · Last recovery: ${lastRecoveryS.toFixed(1)}s` : ""}
            </span>
          </div>
        </div>

        {/* 6 Subscore Meters: All six bars use one neutral token color (var(--color-fg)) */}
        <div className="space-y-2 pt-1">
          <Meter
            value={weightedPoints.mission}
            max={25}
            label="Mission Completion (25%)"
            valueLabel={`${weightedPoints.mission.toFixed(1)}/25`}
            color="var(--color-fg)"
          />
          <Meter
            value={weightedPoints.communication}
            max={25}
            label="Comm Resilience (25%)"
            valueLabel={`${weightedPoints.communication.toFixed(1)}/25`}
            color="var(--color-fg)"
          />
          <Meter
            value={weightedPoints.role_management}
            max={20}
            label="Relay / Role Mgmt (20%)"
            valueLabel={`${weightedPoints.role_management.toFixed(1)}/20`}
            color="var(--color-fg)"
          />
          <Meter
            value={weightedPoints.fault_recovery}
            max={15}
            label="Fault Recovery (15%)"
            valueLabel={`${weightedPoints.fault_recovery.toFixed(1)}/15`}
            color="var(--color-fg)"
          />
          <Meter
            value={weightedPoints.safety}
            max={10}
            label="Safety Boundaries (10%)"
            valueLabel={`${weightedPoints.safety.toFixed(1)}/10`}
            color="var(--color-fg)"
          />
          <Meter
            value={weightedPoints.innovation}
            max={5}
            label="Innovation (5%)"
            valueLabel={`${weightedPoints.innovation.toFixed(1)}/5`}
            color="var(--color-fg)"
          />
        </div>
      </div>

      {/* 2. Three Focused Stats Row: 3-column grid, numeral above label, no overlap at 360px */}
      <div className="grid grid-cols-3 gap-1 border-y border-rule py-3 text-center">
        <div className="flex flex-col items-center">
          <span className="big text-2xl font-black text-fg leading-none">
            {state.metrics.mission_completion_rate.toFixed(0)}%
          </span>
          <span className="text-[10px] uppercase tracking-wider text-dim mt-1 font-sans">
            Survey
          </span>
        </div>
        <div className="flex flex-col items-center border-x border-rule/50">
          <span className="big text-2xl font-black text-fg leading-none">
            {state.metrics.connectivity_availability.toFixed(0)}%
          </span>
          <span className="text-[10px] uppercase tracking-wider text-dim mt-1 font-sans">
            Uptime
          </span>
        </div>
        <div className="flex flex-col items-center">
          <span className="big text-2xl font-black text-fg leading-none">
            {activeCount}/{fleetList.length}
          </span>
          <span className="text-[10px] uppercase tracking-wider text-dim mt-1 font-sans">
            Active Fleet
          </span>
        </div>
      </div>

      {/* 3. Coordinator Standby Status */}
      <div className="border border-rule p-2.5 rounded-[3px] text-xs font-mono bg-white/[0.01] space-y-1">
        <div className="flex justify-between items-center">
          <span className="text-[11px] text-dim font-sans uppercase">Coordinator Leader:</span>
          <span className="text-fg font-semibold">
            {nodeName(state.coordinator?.active_id ?? "UAV_01")} (Epoch {state.coordinator?.epoch ?? 1})
          </span>
        </div>
        <div className="flex justify-between items-center text-dim">
          <span className="text-[11px] font-sans uppercase">Standby Failover:</span>
          <span>{nodeName(state.coordinator?.standby_id ?? "UAV_02")}</span>
        </div>
      </div>

      {/* 4. Live Event Feed (Newest first, coalesced consecutive identical events, severity dot, hairline dividers) */}
      <div className="space-y-2">
        <SectionLabel as="h2">Live Event Feed ({events.length})</SectionLabel>
        <div className="divide-y divide-rule/60 font-mono text-xs">
          {reversedEvents.map(({ evt, count }, idx) => {
            const key = evt.seq ?? idx;
            return (
              <EventFeedRow
                key={key}
                evt={evt}
                count={count}
                isExpanded={expandedEventSeq === key}
                onToggle={() => setExpandedEventSeq(expandedEventSeq === key ? null : key)}
              />
            );
          })}

          {!reversedEvents.length && (
            <div className="p-4 text-center text-xs text-dim">
              No mission events recorded.
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

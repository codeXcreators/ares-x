import { useState, useMemo, useCallback } from "react";
import { useSwarmWebSocket, backendRequest } from "@/hooks/useSwarmWebSocket";
import type { Recording } from "@/components/dashboard/BottomDock";
import type { EventLogEntry, LinkMetrics, SwarmState } from "@/types/swarm";

export type ViewMode = "map" | "network";
export type OverlayMode = null | "review" | "engineering" | "scenarios";

const INCIDENT_START_TYPES = new Set([
  "UAV_FAILURE_INJECTED",
  "UAV_FAILURE_DETECTED",
  "LINK_OUTAGE",
  "LINK_DEGRADED",
  "PRIORITY_ESCALATED",
  "RECOVERY_STARTED",
]);

export interface IncidentAnalysis {
  active: boolean;
  injectedAt: number;
  injectedTitle: string;
  affectedAsset: string;
  affectedRawId: string | null;
  elapsedSeconds: number;
  disconnectedCount: number;
  detected: boolean;
  detectionDelta: string | null;
  relayed: boolean;
  relayText: string | null;
  recovered: boolean;
  recoveredAt: number | null;
  recoveryTimeS: number | null;
  scoreBefore: number;
  scoreNow: number;
  faultRecoveryBefore: number;
  faultRecoveryNow: number;
  connectivityBefore: number;
  connectivityNow: number;
  surveyBefore: number;
  surveyNow: number;
  pathBefore: string[] | null;
  pathNow: string[] | null;
  newLifelineText: string;
  newLifelineHops: number;
}

const fmtNode = (id: string) => {
  if (id === "__gcs__" || id === "GCS") return "GCS";
  const num = id.replace(/[^0-9]/g, "");
  return num ? `UAV_${num.padStart(2, "0")}` : id.toUpperCase();
};

export function useDashboardState() {
  const { frame: live, history, status } = useSwarmWebSocket();

  const [viewMode, setViewMode] = useState<ViewMode>("map");
  const [overlayMode, setOverlayMode] = useState<OverlayMode>(null);
  const [selection, setSelection] = useState<{ kind: "uav" | "poi"; id: string } | null>(null);
  const [inspectedLink, setInspectedLink] = useState<LinkMetrics | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [replayIndex, setReplayIndex] = useState(0);
  const [fleetDrawerOpen, setFleetDrawerOpen] = useState(false);

  const setFlight = useCallback(async (mode: "kinematic" | "nominal" | "adaptive" | "oracle") => {
    try {
      await backendRequest("/api/sim/controller", { controller: mode });
    } catch { }
  }, []);

  const selectScenario = useCallback(async (scenario: string, seed?: number | null) => {
    try {
      await backendRequest("/api/scenarios/select", { scenario, seed: seed ?? null });
    } catch { }
  }, []);

  const injectDisturbance = useCallback(
    async (type: string, target?: string, params?: Record<string, unknown>) => {
      if (!live) return;
      const event: Record<string, unknown> = { type, ...(params ?? {}) };
      if (target) event.uav_id = target;
      try {
        await backendRequest("/api/disturbances/inject", {
          run_id: live.metrics.session_id,
          events: [event],
        });
      } catch { }
    },
    [live]
  );

  const pause = useCallback(async () => {
    try {
      await backendRequest("/api/sim/playback", { action: "PAUSE" });
    } catch { }
  }, []);

  const resume = useCallback(async () => {
    try {
      await backendRequest("/api/sim/playback", { action: "RESUME" });
    } catch { }
  }, []);

  const stop = useCallback(async () => {
    try {
      await backendRequest("/api/sim/playback", { action: "STOP" });
    } catch { }
  }, []);

  const reset = useCallback(async () => {
    try {
      await backendRequest("/api/sim/playback", { action: "RESET" });
    } catch { }
  }, []);

  const replay = !!recording;
  const frame: SwarmState | null = recording ? recording.frames[replayIndex] ?? null : live;

  const frames = useMemo(() => {
    return recording ? recording.frames.slice(0, replayIndex + 1) : history;
  }, [recording, replayIndex, history]);

  const events = useMemo(() => {
    const unique = new Map<number | string, EventLogEntry>();
    for (const sample of frames) {
      for (const event of sample.events) {
        unique.set(
          event.seq ?? `${event.timestamp}/${event.title}/${event.description}`,
          event
        );
      }
    }
    return [...unique.values()].sort(
      (a, b) => a.timestamp - b.timestamp || (a.seq ?? 0) - (b.seq ?? 0)
    );
  }, [frames]);

  const uavId = selection?.kind === "uav" ? selection.id : null;
  const poiId = selection?.kind === "poi" ? selection.id : null;

  const selectUav = (id: string | null) =>
    setSelection(id ? { kind: "uav", id } : null);
  const selectPoi = (id: string | null) =>
    setSelection(id ? { kind: "poi", id } : null);

  const activeLink = inspectedLink && frame?.links.find(
    (item) =>
      (item.uav_a === inspectedLink.uav_a && item.uav_b === inspectedLink.uav_b) ||
      (item.uav_a === inspectedLink.uav_b && item.uav_b === inspectedLink.uav_a)
  );

  const latestAlert = events.findLast(
    (event) => event.severity === "danger" || event.category === "PRIORITY"
  );

  const lastDisturbance = events.findLast((event) =>
    INCIDENT_START_TYPES.has(event.event_type ?? "")
  );
  const beforeDisturbance = lastDisturbance
    ? frames.findLast((item) => item.timestamp <= lastDisturbance.timestamp)
    : undefined;

  const { incident, lastRecoveryS } = useMemo<{
    incident: IncidentAnalysis | null;
    lastRecoveryS: number | null;
  }>(() => {
    if (!frame) return { incident: null, lastRecoveryS: null };

    // Compute last completed recovery time for Mission rail summary
    let computedLastRecovery: number | null = null;
    const latestCompleted = events.findLast((e) => e.event_type === "RECOVERY_COMPLETED");
    if (latestCompleted) {
      const priorFault = events.findLast(
        (e) => INCIDENT_START_TYPES.has(e.event_type ?? "") && e.timestamp <= latestCompleted.timestamp
      );
      if (priorFault) {
        computedLastRecovery = Math.max(0, latestCompleted.timestamp - priorFault.timestamp);
      }
    }

    const lastIncident = events.findLast((e) => INCIDENT_START_TYPES.has(e.event_type ?? ""));
    if (!lastIncident) return { incident: null, lastRecoveryS: computedLastRecovery };

    // Anchor start at the earliest fault in this incident cluster if available
    const clusterFault =
      events.findLast(
        (e) =>
          (e.event_type === "UAV_FAILURE_INJECTED" ||
            e.event_type === "LINK_OUTAGE" ||
            e.event_type === "LINK_DEGRADED" ||
            e.event_type === "PRIORITY_ESCALATED") &&
          e.timestamp >= lastIncident.timestamp - 10
      ) ?? lastIncident;

    const recoveryStarted = events.findLast(
      (e) => e.event_type === "RECOVERY_STARTED" && e.timestamp >= clusterFault.timestamp
    );
    const recoveryCompleted = events.findLast(
      (e) => e.event_type === "RECOVERY_COMPLETED" && e.timestamp >= clusterFault.timestamp
    );

    const isActive = recoveryCompleted
      ? frame.timestamp <= recoveryCompleted.timestamp + 5.0
      : recoveryStarted
        ? true
        : frame.timestamp <= clusterFault.timestamp + 8.0;

    if (!isActive) return { incident: null, lastRecoveryS: computedLastRecovery };

    const injectedAt = clusterFault.timestamp;
    const affectedRawId = clusterFault.source && frame.uavs[clusterFault.source] ? clusterFault.source : null;
    const affectedAsset = fmtNode(clusterFault.source ?? "Fleet");

    const detectionEvent = events.find(
      (e) =>
        e.timestamp >= injectedAt &&
        (e.event_type === "UAV_FAILURE_DETECTED" ||
          e.event_type === "LINK_DEGRADED" ||
          e.title.includes("DETECTED"))
    );
    const detectionDelta = detectionEvent ? (detectionEvent.timestamp - injectedAt).toFixed(1) : null;

    const relayEvent = events.find(
      (e) =>
        e.timestamp >= injectedAt &&
        (e.event_type === "RECOVERY_STARTED" ||
          e.event_type === "RELAY_ASSIGNMENT" ||
          e.event_type === "ROLE_TRANSITION" ||
          e.title.includes("RELAY"))
    );
    const relayText = relayEvent ? relayEvent.title.replaceAll("_", " ") : null;

    const recoveryTimeS = recoveryCompleted
      ? Math.max(0, recoveryCompleted.timestamp - injectedAt)
      : null;

    const beforeFrame = frames.findLast((f) => f.timestamp <= injectedAt) ?? frames[0];
    const disconnectedCount = Object.values(frame.uavs).filter(
      (u) => u.role !== "FAILED" && u.path_to_gcs.length <= 1
    ).length;

    let bestPath: string[] = [];
    for (const u of Object.values(frame.uavs)) {
      if (u.path_to_gcs.length > bestPath.length) {
        bestPath = u.path_to_gcs;
      }
    }

    const scoreBefore = beforeFrame ? beforeFrame.metrics.overall_score : frame.metrics.overall_score;
    const scoreNow = frame.metrics.overall_score;
    const faultRecoveryBefore = ((beforeFrame?.metrics.subscores?.fault_recovery ?? frame.metrics.subscores?.fault_recovery ?? 0) * 0.15);
    const faultRecoveryNow = ((frame.metrics.subscores?.fault_recovery ?? 0) * 0.15);

    return {
      incident: {
        active: true,
        injectedAt,
        injectedTitle: clusterFault.title.replaceAll("_", " "),
        affectedAsset,
        affectedRawId,
        elapsedSeconds: Math.max(0, frame.timestamp - injectedAt),
        disconnectedCount,
        detected: !!detectionEvent,
        detectionDelta,
        relayed: !!relayEvent,
        relayText,
        recovered: !!recoveryCompleted,
        recoveredAt: recoveryCompleted ? recoveryCompleted.timestamp : null,
        recoveryTimeS,
        scoreBefore,
        scoreNow,
        faultRecoveryBefore,
        faultRecoveryNow,
        connectivityBefore: beforeFrame?.metrics.connectivity_availability ?? frame.metrics.connectivity_availability,
        connectivityNow: frame.metrics.connectivity_availability,
        surveyBefore: beforeFrame?.metrics.mission_completion_rate ?? frame.metrics.mission_completion_rate,
        surveyNow: frame.metrics.mission_completion_rate,
        pathBefore: affectedRawId ? beforeFrame?.uavs[affectedRawId]?.path_to_gcs ?? null : null,
        pathNow: affectedRawId ? frame.uavs[affectedRawId]?.path_to_gcs ?? null : null,
        newLifelineText: bestPath.map(fmtNode).join(" → "),
        newLifelineHops: Math.max(0, bestPath.length - 1),
      },
      lastRecoveryS: computedLastRecovery,
    };
  }, [frame, frames, events]);

  const canControl = status === "live" && live?.mode === "simulation";

  return {
    live,
    frame,
    frames,
    events,
    status,
    replay,
    recording,
    replayIndex,
    setRecording,
    setReplayIndex,
    viewMode,
    setViewMode,
    overlayMode,
    setOverlayMode,
    selection,
    uavId,
    poiId,
    selectUav,
    selectPoi,
    inspectedLink,
    setInspectedLink,
    activeLink,
    latestAlert,
    beforeDisturbance,
    incident,
    lastRecoveryS,
    canControl,
    fleetDrawerOpen,
    setFleetDrawerOpen,
    // socket actions
    setFlight,
    selectScenario,
    injectDisturbance,
    pause,
    resume,
    stop,
    reset,
  };
}

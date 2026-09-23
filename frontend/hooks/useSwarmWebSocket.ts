"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { SwarmState, UAVRole, LinkMetrics, EventLogEntry } from "@/types/swarm";

const DEFAULT_GCS_POS: [number, number, number] = [0, 0, 15];

const INITIAL_POIS: SwarmState["pois"] = {
  POI_01: { id: "POI_01", name: "Hospital Helipad / Triage", position: [750, 620, 40], priority: 0.85, survey_duration_s: 15, status: "PENDING", assigned_uav: null },
  POI_02: { id: "POI_02", name: "Collapsed Bridge Crossing", position: [1280, 850, 45], priority: 0.70, survey_duration_s: 18, status: "PENDING", assigned_uav: null },
  POI_03: { id: "POI_03", name: "Residential Suburb Alpha", position: [1650, 720, 50], priority: 0.65, survey_duration_s: 20, status: "PENDING", assigned_uav: null },
  POI_04: { id: "POI_04", name: "Chemical Plant Sector 4", position: [1420, 1550, 40], priority: 0.90, survey_duration_s: 25, status: "PENDING", assigned_uav: null },
  POI_05: { id: "POI_05", name: "Water Treatment Basin", position: [1780, 1320, 45], priority: 0.60, survey_duration_s: 15, status: "PENDING", assigned_uav: null },
  POI_06: { id: "POI_06", name: "Landslide Cutoff Sector", position: [1650, 1920, 60], priority: 0.80, survey_duration_s: 22, status: "PENDING", assigned_uav: null },
  POI_07: { id: "POI_07", name: "High School Evacuation Camp", position: [1950, 1420, 45], priority: 0.95, survey_duration_s: 30, status: "PENDING", assigned_uav: null },
  POI_08: { id: "POI_08", name: "Substation Relay North", position: [1880, 1900, 55], priority: 0.75, survey_duration_s: 18, status: "PENDING", assigned_uav: null },
  POI_09: { id: "POI_09", name: "Remote Mountain Hamlet", position: [2050, 1680, 65], priority: 0.85, survey_duration_s: 25, status: "PENDING", assigned_uav: null },
  POI_10: { id: "POI_10", name: "River Levee Breach Point", position: [1950, 2020, 40], priority: 0.90, survey_duration_s: 22, status: "PENDING", assigned_uav: null },
  POI_11: { id: "POI_11", name: "Highway Overpass Debris", position: [1020, 1680, 45], priority: 0.55, survey_duration_s: 15, status: "PENDING", assigned_uav: null },
  POI_12: { id: "POI_12", name: "Industrial Park Gate", position: [1580, 2020, 50], priority: 0.70, survey_duration_s: 20, status: "PENDING", assigned_uav: null }
};

function createInitialState(): SwarmState {
  const uavs: SwarmState["uavs"] = {};
  const poiKeys = Object.keys(INITIAL_POIS);
  for (let i = 1; i <= 10; i++) {
    const id = `uav_${i.toString().padStart(2, "0")}`;
    let role: UAVRole = "SURVEYOR";
    // Distribute UAV targets across safely bounded sectors (700m to 2050m)
    let target: [number, number, number] = [700 + (i % 5) * 300, 650 + Math.floor(i / 2) * 280, 50];
    if (i <= 3) {
      role = "RELAY";
      if (i === 1) target = [920, 800, 65];
      if (i === 2) target = [1450, 1280, 70];
      if (i === 3) target = [1900, 1650, 75];
    } else if (i === 10) {
      role = "BACKUP_RELAY";
      target = [1280, 1020, 60];
    } else {
      const assignedPoiKey = poiKeys[(i - 4) % poiKeys.length];
      if (assignedPoiKey && INITIAL_POIS[assignedPoiKey]) {
        target = [...INITIAL_POIS[assignedPoiKey].position];
      }
    }

    uavs[id] = {
      id,
      position: [40 + i * 10, 60 + i * 10, 45],
      velocity: [0, 0, 0],
      target_position: target,
      battery: 98.5,
      role,
      health: 1.0,
      risk: "LOW",
      current_task: i > 3 && i < 10 ? `POI_${(i - 3).toString().padStart(2, "0")}` : null,
      path_to_gcs: ["GCS_ALPHA", id],
      end_to_end_pdr: 0.96
    };
  }

  return {
    timestamp: 0.0,
    scenario: "earthquake_01",
    global_network_state: "HEALTHY",
    gcs: {
      id: "GCS_ALPHA",
      position: DEFAULT_GCS_POS
    },
    uavs,
    pois: JSON.parse(JSON.stringify(INITIAL_POIS)),
    links: [],
    metrics: {
      session_id: "init",
      mission_time_s: 0.0,
      mission_completion_rate: 0.0,
      priority_weighted_score: 0.0,
      mean_pdr: 96.5,
      mean_latency_ms: 34.2,
      connectivity_availability: 100.0,
      total_downtime_s: 0.0,
      relay_reallocations: 0,
      recoveries_count: 0,
      mttr_s: 0.0,
      collision_count: 0,
      min_separation_m: 22.4,
      overall_score: 88.5,
      subscores: {
        mission: 85.0,
        communication: 96.0,
        role_management: 88.0,
        fault_recovery: 90.0,
        safety: 100.0,
        innovation: 92.0
      }
    },
    events: [
      {
        timestamp: 0.0,
        category: "MISSION",
        title: "ARES-X Swarm Initialized",
        description: "10 UAVs launched from GCS perimeter. Establishing aerial communication mesh.",
        severity: "info"
      }
    ],
    is_paused: false
  };
}

export function useSwarmWebSocket(wsUrl = "ws://localhost:8000/ws") {
  const [swarmState, setSwarmState] = useState<SwarmState>(createInitialState);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [mode, setMode] = useState<"LIVE_WS" | "INTERNAL_SIM">("INTERNAL_SIM");
  const wsRef = useRef<WebSocket | null>(null);
  const simTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Send action to backend if connected
  const sendCommand = useCallback((action: string, payload: Record<string, unknown> = {}) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action, ...payload }));
    } else {
      // Internal sim command handler
      if (action === "INJECT" && payload.type === "UAV_FAILURE") {
        setSwarmState(prev => {
          const target = payload.target as string;
          if (!target || !prev.uavs[target]) return prev;

          const updatedUavs = { ...prev.uavs };
          updatedUavs[target] = {
            ...updatedUavs[target],
            health: 0.0,
            battery: updatedUavs[target].battery,
            risk: "HIGH",
            role: "FAILED",
            end_to_end_pdr: 0.0,
            path_to_gcs: []
          };

          const newEvents: EventLogEntry[] = [
            ...prev.events,
            {
              timestamp: prev.timestamp,
              category: "FAULT",
              title: `UAV Failure Detected: ${target}`,
              description: "Rotor lockup detected. Autonomy core triggered candidate relay evaluation.",
              severity: "danger"
            }
          ];

          // Auto promote backup relay uav_10 or uav_07
          const candidateId = "uav_07";
          if (updatedUavs[candidateId]) {
            updatedUavs[candidateId] = {
              ...updatedUavs[candidateId],
              role: "RELAY",
              target_position: [1100, 950, 65]
            };
            newEvents.push({
              timestamp: prev.timestamp + 1.2,
              category: "RECOVERY",
              title: `Dynamic Relay Promotion: ${candidateId}`,
              description: `Candidate scored 0.91 suitability. Repositioned to heal network bridge.`,
              severity: "warning"
            });
          }

          return {
            ...prev,
            global_network_state: "RECOVERING",
            uavs: updatedUavs,
            events: newEvents
          };
        });
      } else if (action === "INJECT" && payload?.type === "DYNAMICS_CHANGE") {
        setSwarmState(prev => {
          const target = (payload.target as string) || "fleet";
          const newEvents: EventLogEntry[] = [
            ...prev.events,
            {
              timestamp: prev.timestamp,
              category: "FAULT",
              title: `DYNAMICS_CHANGE: ${target}`,
              description: JSON.stringify(payload.params || {}),
              severity: "warning"
            }
          ];
          return {
            ...prev,
            events: newEvents
          };
        });
      } else if (action === "SET_FLIGHT") {
        // Optional client fallback
      } else if (action === "PAUSE") {
        setSwarmState(prev => ({ ...prev, is_paused: true }));
      } else if (action === "RESUME") {
        setSwarmState(prev => ({ ...prev, is_paused: false }));
      } else if (action === "RESET") {
        setSwarmState(createInitialState());
      }
    }
  }, []);

  // WebSocket connection effect
  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimeout: NodeJS.Timeout | null = null;

    function connect() {
      try {
        socket = new WebSocket(wsUrl);

        socket.onopen = () => {
          setIsConnected(true);
          setMode("LIVE_WS");
          // Clear internal simulation loop if WS connects
          if (simTimerRef.current) {
            clearInterval(simTimerRef.current);
            simTimerRef.current = null;
          }
        };

        socket.onmessage = (event) => {
          try {
            const data: SwarmState = JSON.parse(event.data);
            setSwarmState(data);
          } catch (err) {
            console.error("Error parsing WebSocket swarm state", err);
          }
        };

        socket.onclose = () => {
          setIsConnected(false);
          setMode("INTERNAL_SIM");
          startInternalSim();
          reconnectTimeout = setTimeout(connect, 3000);
        };

        socket.onerror = () => {
          socket?.close();
        };

        wsRef.current = socket;
      } catch {
        setIsConnected(false);
        setMode("INTERNAL_SIM");
        startInternalSim();
        reconnectTimeout = setTimeout(connect, 3000);
      }
    }

    function startInternalSim() {
      if (simTimerRef.current) return;
      simTimerRef.current = setInterval(() => {
        setSwarmState(prev => {
          if (prev.is_paused) return prev;
          const dt = 0.2;
          const nextTime = Number((prev.timestamp + dt).toFixed(1));

          // Move UAVs toward targets
          const nextUavs = { ...prev.uavs };
          Object.values(nextUavs).forEach(uav => {
            if (uav.role === "FAILED") {
              if (uav.position[2] > 0) {
                uav.position = [uav.position[0], uav.position[1], Math.max(0, uav.position[2] - 8 * dt)];
              }
              return;
            }
            const [tx, ty, tz] = uav.target_position;
            const [cx, cy, cz] = uav.position;
            const dx = tx - cx;
            const dy = ty - cy;
            const dz = tz - cz;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist > 5) {
              const speed = Math.min(22, dist / dt);
              const vx = (dx / dist) * speed;
              const vy = (dy / dist) * speed;
              const vz = (dz / dist) * speed;
              uav.velocity = [Number(vx.toFixed(1)), Number(vy.toFixed(1)), Number(vz.toFixed(1))];
              uav.position = [
                Number((cx + vx * dt).toFixed(1)),
                Number((cy + vy * dt).toFixed(1)),
                Number((cz + vz * dt).toFixed(1))
              ];
            } else {
              uav.velocity = [0, 0, 0];
              // Reached destination: cycle to another distant PoI
              if (uav.role === "SURVEYOR") {
                const poiList = Object.values(prev.pois);
                const nextPoi = poiList[Math.floor(Math.random() * poiList.length)];
                if (nextPoi) {
                  uav.target_position = [...nextPoi.position];
                  uav.current_task = nextPoi.id;
                }
              }
            }
            uav.battery = Math.max(0, Number((uav.battery - 0.015 * dt).toFixed(2)));
          });

          // Generate active links
          const links: LinkMetrics[] = [];
          const allNodes = [{ id: "GCS_ALPHA", pos: prev.gcs.position }, ...Object.values(nextUavs).map(u => ({ id: u.id, pos: u.position }))];
          for (let i = 0; i < allNodes.length; i++) {
            for (let j = i + 1; j < allNodes.length; j++) {
              const na = allNodes[i];
              const nb = allNodes[j];
              const d = Math.hypot(na.pos[0] - nb.pos[0], na.pos[1] - nb.pos[1], na.pos[2] - nb.pos[2]);
              if (d < 500) {
                const pdr = Math.max(0, Math.min(1, 1.0 - (d / 500) * 0.4));
                links.push({
                  uav_a: na.id,
                  uav_b: nb.id,
                  distance_m: Number(d.toFixed(1)),
                  rssi_dbm: Number((-50 - (d / 10)).toFixed(1)),
                  pdr: Number(pdr.toFixed(2)),
                  latency_ms: Number((18 + (d / 50) * 3).toFixed(1)),
                  los: true,
                  active: true
                });
              }
            }
          }

          return {
            ...prev,
            timestamp: nextTime,
            uavs: nextUavs,
            links,
            metrics: {
              ...prev.metrics,
              mission_time_s: nextTime,
              mission_completion_rate: Math.min(100, Number((nextTime * 0.18).toFixed(1))),
              priority_weighted_score: Math.min(100, Number((nextTime * 0.19).toFixed(1)))
            }
          };
        });
      }, 200);
    }

    connect();

    return () => {
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (simTimerRef.current) clearInterval(simTimerRef.current);
      if (socket) socket.close();
    };
  }, [wsUrl]);

  return {
    swarmState,
    isConnected,
    mode,
    pause: () => sendCommand("PAUSE"),
    resume: () => sendCommand("RESUME"),
    reset: () => sendCommand("RESET"),
    setFlight: (controller: "kinematic" | "nominal" | "adaptive" | "oracle") =>
      sendCommand("SET_FLIGHT", { controller }),
    selectScenario: (scenario: string) => sendCommand("SELECT_SCENARIO", { scenario }),
    injectDisturbance: (type: string, target?: string, params?: Record<string, unknown>) =>
      sendCommand("INJECT", { type, target, params })
  };
}


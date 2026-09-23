export type UAVRole =
  | "IDLE"
  | "SURVEYOR"
  | "RELAY"
  | "BACKUP_RELAY"
  | "EMERGENCY"
  | "RTB"
  | "FAILED";

export type NetworkState = "HEALTHY" | "DEGRADED" | "CRITICAL" | "RECOVERING";

export interface ParamEstimate {
  gain: number;    // thrust / mass, 1.0 = nominal, < 1 = thrust loss or extra payload
  drag: number;
  bias_x: number;  // wind + hover mismatch, m/s^2
  bias_y: number;
  bias_z: number;  // mainly the hover-thrust mismatch (k - 1) * g
}

export interface UAVState {
  id: string;
  position: [number, number, number];
  velocity: [number, number, number];
  target_position: [number, number, number];
  battery: number;
  role: UAVRole;
  health: number;
  risk: "LOW" | "MEDIUM" | "HIGH";
  current_task: string | null;
  path_to_gcs: string[];
  end_to_end_pdr: number;
  latent_z?: number[];            // length 8, each in [-1, 1]; internal, not physical units
  param_estimate?: ParamEstimate; // adaptive controller only, after 0.5 s
  command_accel?: [number, number, number]; // commanded acceleration
}

export interface LinkMetrics {
  uav_a: string;
  uav_b: string;
  distance_m: number;
  rssi_dbm: number;
  pdr: number;
  latency_ms: number;
  los: boolean;
  active: boolean;
}

export interface PoI {
  id: string;
  name: string;
  position: [number, number, number];
  priority: number;
  survey_duration_s: number;
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED";
  assigned_uav: string | null;
}

export interface ChallengeMetrics {
  session_id: string;
  mission_time_s: number;
  mission_completion_rate: number;
  priority_weighted_score: number;
  mean_pdr: number;
  mean_latency_ms: number;
  connectivity_availability: number;
  total_downtime_s: number;
  relay_reallocations: number;
  recoveries_count: number;
  mttr_s: number;
  collision_count: number;
  min_separation_m: number;
  overall_score: number;
  subscores: {
    mission: number;
    communication: number;
    role_management: number;
    fault_recovery: number;
    safety: number;
    innovation: number;
  };
}

export interface EventLogEntry {
  timestamp: number;
  category: "RECOVERY" | "FAULT" | "COMM_DEGRADE" | "PRIORITY" | "MISSION" | "SAFETY" | "RESTORED";
  title: string;
  description: string;
  severity: "info" | "warning" | "danger" | "success";
}

export interface SwarmState {
  timestamp: number;
  scenario: string;
  global_network_state: NetworkState;
  gcs: {
    id: string;
    position: [number, number, number];
  };
  uavs: Record<string, UAVState>;
  pois: Record<string, PoI>;
  links: LinkMetrics[];
  metrics: ChallengeMetrics;
  events: EventLogEntry[];
  is_paused: boolean;
  twin?: {
    controller: "nominal";
    uavs: Record<string, Pick<UAVState, "id" | "position" | "velocity">>;
  };
}

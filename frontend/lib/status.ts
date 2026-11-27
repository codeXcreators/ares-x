import type { UAVRole, NetworkState } from "@/types/swarm";

export type StatusShape = "circle" | "square" | "diamond" | "triangle" | "ring";

export interface StatusVisual {
  color: string;
  cssVar: string;
  label: string;
  shape: StatusShape;
}

/**
 * Single source of truth status palette as defined in DESIGN.md:
 * - Healthy: #6fcf97
 * - Degraded: #f2c94c
 * - Outage / Failed: #eb5757
 * - Relay: #fcfdbf
 * - Backup Relay: #b39ddb
 * - Surveyor: #ece6df
 * - RTB: rgba(251, 135, 97, 0.7)
 */
export const STATUS_COLORS = {
  bg: "#09090d",
  fg: "#ece6df",
  dim: "#8d8892",
  hot: "#fb8761",
  danger: "#eb5757",
  healthy: "#6fcf97",
  degraded: "#f2c94c",
  outage: "#eb5757",
  failed: "#eb5757",
  relay: "#fcfdbf",
  backupRelay: "#b39ddb",
  surveyor: "#ece6df",
  rtb: "#fb8761",
} as const;

export const ROLE_STATUS_MAP: Record<UAVRole, StatusVisual> = {
  SURVEYOR: {
    color: STATUS_COLORS.surveyor,
    cssVar: "var(--color-status-surveyor)",
    label: "Surveyor",
    shape: "circle",
  },
  RELAY: {
    color: STATUS_COLORS.relay,
    cssVar: "var(--color-status-relay)",
    label: "Active Relay",
    shape: "diamond",
  },
  BACKUP_RELAY: {
    color: STATUS_COLORS.backupRelay,
    cssVar: "var(--color-status-backup-relay)",
    label: "Backup Relay",
    shape: "square",
  },
  EMERGENCY: {
    color: STATUS_COLORS.outage,
    cssVar: "var(--color-status-failed)",
    label: "Emergency Responder",
    shape: "triangle",
  },
  RTB: {
    color: STATUS_COLORS.rtb,
    cssVar: "var(--color-status-rtb)",
    label: "Returning to Base",
    shape: "ring",
  },
  FAILED: {
    color: STATUS_COLORS.failed,
    cssVar: "var(--color-status-failed)",
    label: "Vehicle Failure",
    shape: "triangle",
  },
  IDLE: {
    color: "var(--color-dim)",
    cssVar: "var(--color-dim)",
    label: "Standby / Idle",
    shape: "circle",
  },
};

export const NETWORK_STATE_MAP: Record<NetworkState, StatusVisual> = {
  HEALTHY: {
    color: STATUS_COLORS.healthy,
    cssVar: "var(--color-status-healthy)",
    label: "Mesh Nominal",
    shape: "circle",
  },
  DEGRADED: {
    color: STATUS_COLORS.degraded,
    cssVar: "var(--color-status-degraded)",
    label: "Mesh Degraded",
    shape: "square",
  },
  CRITICAL: {
    color: STATUS_COLORS.outage,
    cssVar: "var(--color-status-outage)",
    label: "Mesh Critical",
    shape: "triangle",
  },
  RECOVERING: {
    color: STATUS_COLORS.backupRelay,
    cssVar: "var(--color-status-backup-relay)",
    label: "Autonomous Rerouting",
    shape: "diamond",
  },
  DISCONNECTED: {
    color: STATUS_COLORS.failed,
    cssVar: "var(--color-status-failed)",
    label: "GCS Disconnected",
    shape: "triangle",
  },
};

export type LinkState = "ACTIVE" | "DEGRADED" | "OUTAGE";

export const LINK_STATE_MAP: Record<LinkState, StatusVisual> = {
  ACTIVE: {
    color: STATUS_COLORS.healthy,
    cssVar: "var(--color-status-healthy)",
    label: "Link Nominal",
    shape: "circle",
  },
  DEGRADED: {
    color: STATUS_COLORS.degraded,
    cssVar: "var(--color-status-degraded)",
    label: "Link Marginal",
    shape: "square",
  },
  OUTAGE: {
    color: STATUS_COLORS.outage,
    cssVar: "var(--color-status-outage)",
    label: "Link Outage",
    shape: "triangle",
  },
};

export function getLinkStatus(pdr: number, active: boolean): LinkState {
  if (!active || pdr === 0) return "OUTAGE";
  if (pdr < 75) return "DEGRADED";
  return "ACTIVE";
}

"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Chip, Meter, SectionLabel, Sparkline } from "@/components/ui";
import { ROLE_STATUS_MAP, STATUS_COLORS } from "@/lib/status";
import type { SwarmState, UAVRole, UAVState } from "@/types/swarm";

interface FleetDrawerProps {
  state: SwarmState;
  frames?: readonly SwarmState[];
  selectedUavId: string | null;
  onSelectUav: (id: string | null) => void;
  isOpen: boolean;
  onClose: () => void;
}

const nodeName = (id: string) => (id === "__gcs__" ? "GCS" : id.toUpperCase());

function sortPriority(uav: UAVState): number {
  if (uav.role === "FAILED") return 0;
  if (uav.path_to_gcs.length <= 1) return 1;
  if (uav.battery < 25) return 2;
  return 3;
}

export function FleetDrawer({
  state,
  frames = [],
  selectedUavId,
  onSelectUav,
  isOpen,
  onClose,
}: FleetDrawerProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const fleet = useMemo(() => {
    return Object.values(state.uavs).sort((a, b) => {
      const pa = sortPriority(a);
      const pb = sortPriority(b);
      if (pa !== pb) return pa - pb;
      return a.id.localeCompare(b.id);
    });
  }, [state.uavs]);

  const pdrSeriesByUav = useMemo(() => {
    const sampleFrames = frames.slice(-24);
    const map: Record<string, number[]> = {};
    for (const uav of fleet) {
      map[uav.id] = sampleFrames.map((f) => (f.uavs[uav.id]?.end_to_end_pdr ?? uav.end_to_end_pdr) * 100);
      if (map[uav.id].length === 0) {
        map[uav.id] = [uav.end_to_end_pdr * 100];
      }
    }
    return map;
  }, [fleet, frames]);

  if (!isOpen) return null;

  const toggleDetails = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside
      className="absolute top-0 bottom-0 left-0 w-84 max-w-[90vw] border-r border-rule bg-bg/95 backdrop-blur-md z-30 flex flex-col shadow-2xl select-none"
      aria-label="Fleet Roster"
    >
      <div className="flex items-center justify-between border-b border-rule px-4 py-3 shrink-0">
        <SectionLabel as="span" className="border-none pb-0">
          Swarm Fleet ({fleet.length})
        </SectionLabel>
        <button
          onClick={onClose}
          className="text-dim hover:text-fg font-mono text-xs uppercase tracking-wider px-2 py-0.5 rounded-[2px] border border-rule cursor-pointer"
        >
          Close [Esc]
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-rule/60">
        {fleet.map((uav) => {
          const isSelected = selectedUavId === uav.id;
          const isExpanded = !!expandedIds[uav.id];
          const roleVisual = ROLE_STATUS_MAP[uav.role as UAVRole] ?? ROLE_STATUS_MAP.SURVEYOR;
          const hasPath = uav.path_to_gcs.length > 1;
          const hopsLabel = hasPath ? `${uav.path_to_gcs.length - 1}h` : "no path";
          const batColor =
            uav.battery < 25 ? STATUS_COLORS.danger : uav.battery < 45 ? STATUS_COLORS.degraded : STATUS_COLORS.fg;
          const speed = Math.hypot(...uav.velocity).toFixed(1);

          return (
            <div
              key={uav.id}
              onClick={() => onSelectUav(isSelected ? null : uav.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectUav(isSelected ? null : uav.id);
                }
              }}
              className={`px-3 py-2.5 transition-colors cursor-pointer space-y-2 focus-visible:outline-2 focus-visible:outline-hot ${
                isSelected ? "bg-hot/10 border-l-2 border-l-hot" : "hover:bg-white/[0.04]"
              }`}
            >
              {/* Row 1: ID + Role Chip + Hop Count */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-xs font-semibold text-fg shrink-0">
                    {nodeName(uav.id)}
                  </span>
                  <Chip
                    label={roleVisual.label}
                    color={roleVisual.color}
                    shape={roleVisual.shape}
                    className="text-xs py-0 px-1.5"
                  />
                </div>
                <span
                  className="font-mono text-xs shrink-0"
                  style={{ color: hasPath ? STATUS_COLORS.fg : STATUS_COLORS.danger }}
                >
                  {hopsLabel}
                </span>
              </div>

              {/* Row 2: Battery Meter + PDR Sparkline + Details toggle */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <Meter
                    value={uav.battery}
                    color={batColor}
                    className="flex-1"
                  />
                  <span
                    className="font-mono text-xs w-9 text-right shrink-0"
                    style={{ color: uav.battery < 25 ? STATUS_COLORS.danger : STATUS_COLORS.dim }}
                  >
                    {uav.battery.toFixed(0)}%
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0" title={`PDR ${(uav.end_to_end_pdr * 100).toFixed(0)}%`}>
                  <Sparkline
                    data={pdrSeriesByUav[uav.id] ?? []}
                    width={46}
                    height={16}
                    strokeColor={hasPath ? STATUS_COLORS.fg : STATUS_COLORS.danger}
                  />
                  <button
                    type="button"
                    onClick={(e) => toggleDetails(uav.id, e)}
                    aria-label={`Toggle details for ${nodeName(uav.id)}`}
                    aria-expanded={isExpanded}
                    className="text-dim hover:text-fg p-0.5 rounded-[2px] cursor-pointer"
                  >
                    {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                </div>
              </div>

              {/* Optional expandable details */}
              {isExpanded && (
                <div className="pt-1.5 border-t border-rule/50 grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-xs text-dim">
                  <div>
                    POS{" "}
                    <span className="text-fg">
                      {uav.position[0].toFixed(0)}, {uav.position[1].toFixed(0)}, {uav.position[2].toFixed(0)}m
                    </span>
                  </div>
                  <div>
                    SPD <span className="text-fg">{speed} m/s</span>
                  </div>
                  <div className="col-span-2 truncate">
                    WPT{" "}
                    <span className="text-fg">
                      {uav.target_position
                        ? `${uav.target_position[0].toFixed(0)}, ${uav.target_position[1].toFixed(0)}, ${uav.target_position[2].toFixed(0)}m`
                        : "Hold / Idle"}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {!fleet.length && (
          <div className="p-6 text-center text-xs text-dim">
            No telemetry received for fleet.
          </div>
        )}
      </div>
    </aside>
  );
}

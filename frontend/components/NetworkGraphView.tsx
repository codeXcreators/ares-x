"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Network } from "lucide-react";
import { Chip, SectionLabel } from "@/components/ui";
import { getLinkStatus, LINK_STATE_MAP, ROLE_STATUS_MAP, STATUS_COLORS } from "@/lib/status";
import type { LinkMetrics, SwarmState, UAVRole } from "@/types/swarm";

interface NetworkGraphViewProps {
  swarmState: SwarmState;
  selectedUavId: string | null;
  onSelectUav: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics) => void;
  previous?: SwarmState;
}

const SVG_W = 860;
const SVG_H = 440;

function RoleMarker({
  shape,
  color,
  selected,
}: {
  shape: string;
  color: string;
  selected: boolean;
}) {
  const strokeWidth = selected ? 3 : 1.75;
  const ring = selected ? (
    <circle r={18} fill="none" stroke={STATUS_COLORS.hot} strokeWidth={1.75} />
  ) : null;

  if (shape === "diamond") {
    return (
      <>
        {ring}
        <polygon points="0,-12 12,0 0,12 -12,0" fill={color} stroke="var(--color-bg)" strokeWidth={1.5} />
      </>
    );
  }
  if (shape === "hollow-diamond") {
    return (
      <>
        {ring}
        <polygon points="0,-12 12,0 0,12 -12,0" fill="var(--color-bg)" stroke={color} strokeWidth={strokeWidth} />
      </>
    );
  }
  if (shape === "triangle") {
    return (
      <>
        {ring}
        <polygon points="0,-12 11,9 -11,9" fill={color} stroke="var(--color-bg)" strokeWidth={1.5} />
      </>
    );
  }
  if (shape === "cross") {
    return (
      <>
        {ring}
        <circle r={11} fill="var(--color-bg)" stroke={color} strokeWidth={1.5} />
        <path d="M -5,-5 L 5,5 M 5,-5 L -5,5" stroke={color} strokeWidth={2.2} strokeLinecap="round" />
      </>
    );
  }
  return (
    <>
      {ring}
      <circle r={10} fill={color} stroke="var(--color-bg)" strokeWidth={1.5} />
    </>
  );
}

export default function NetworkGraphView({
  swarmState: state,
  selectedUavId,
  onSelectUav,
  onSelectLink,
  previous,
}: NetworkGraphViewProps) {
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [linksExpanded, setLinksExpanded] = useState(false);
  const [hoveredLink, setHoveredLink] = useState<LinkMetrics | null>(null);

  const normalize = (id: string) =>
    id === "__gcs__" || id === "GCS" ? state.gcs.id : id;
  const edge = (a: string, b: string) =>
    [normalize(a), normalize(b)].sort().join("/");

  const selected = selectedUavId ? state.uavs[selectedUavId] : undefined;
  const path = selected?.path_to_gcs ?? [];
  const pathEdges = new Set(path.slice(1).map((b, i) => edge(path[i], b)));
  const before = selectedUavId ? previous?.uavs[selectedUavId]?.path_to_gcs : undefined;

  const uavs = Object.values(state.uavs);

  // Compute hop-distance columns from GCS + y mapped from real map y
  const { points, maxHop, hasDisconnected } = useMemo(() => {
    const pts = new Map<string, [number, number]>();
    const allY = [state.gcs.position[1], ...uavs.map((u) => u.position[1])];
    const minY = Math.min(...allY);
    const maxY = Math.max(...allY);
    const spanY = Math.max(10, maxY - minY);
    const mapY = (worldY: number) => 54 + (1 - (worldY - minY) / spanY) * (SVG_H - 108);

    let highestHop = 1;
    let disconnected = false;
    const hopMap = new Map<string, number>();

    for (const uav of uavs) {
      if (uav.path_to_gcs.length > 1) {
        const hop = uav.path_to_gcs.length - 1;
        hopMap.set(uav.id, hop);
        if (hop > highestHop) highestHop = hop;
      } else {
        disconnected = true;
      }
    }

    const colCount = highestHop + (disconnected ? 1 : 0);
    const colSpacing = Math.min(180, (SVG_W - 150) / Math.max(1, colCount));

    pts.set(state.gcs.id, [76, mapY(state.gcs.position[1])]);

    // Slightly separate nodes that land in the same hop column with close y
    const columnBuckets = new Map<number, typeof uavs>();
    for (const uav of uavs) {
      const col = hopMap.get(uav.id) ?? highestHop + 1;
      const list = columnBuckets.get(col) ?? [];
      list.push(uav);
      columnBuckets.set(col, list);
    }

    for (const [col, list] of columnBuckets.entries()) {
      list.sort((a, b) => b.position[1] - a.position[1]);
      const placedY: number[] = [];
      for (const uav of list) {
        let y = mapY(uav.position[1]);
        for (const prevY of placedY) {
          if (Math.abs(y - prevY) < 38) {
            y = prevY + 38;
          }
        }
        y = Math.max(40, Math.min(SVG_H - 40, y));
        placedY.push(y);
        pts.set(uav.id, [76 + col * colSpacing, y]);
      }
    }

    return { points: pts, maxHop: highestHop, hasDisconnected: disconnected };
  }, [state.gcs, uavs]);

  const visibleLinks = state.links.filter(
    (link) =>
      !selectedOnly ||
      pathEdges.has(edge(link.uav_a, link.uav_b)) ||
      link.uav_a === selectedUavId ||
      link.uav_b === selectedUavId
  );

  const labelPath = (route: string[]) =>
    route.length ? route.map((id) => normalize(id).toUpperCase()).join(" → ") : "No GCS path";

  const colCount = maxHop + (hasDisconnected ? 1 : 0);
  const colSpacing = Math.min(180, (SVG_W - 150) / Math.max(1, colCount));

  return (
    <section className="h-full w-full bg-bg flex flex-col overflow-hidden select-none">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-2.5 shrink-0">
        <div className="flex items-center gap-2">
          <Network size={16} className="text-fg" />
          <SectionLabel as="h2" className="border-none pb-0">
            Mesh Topology by Hop Distance
          </SectionLabel>
          {hoveredLink && (
            <span className="ml-2 px-2 py-0.5 rounded-[2px] border border-rule bg-white/[0.03] font-mono text-xs text-fg">
              {normalize(hoveredLink.uav_a).toUpperCase()} ↔ {normalize(hoveredLink.uav_b).toUpperCase()} ·{" "}
              PDR {(hoveredLink.pdr * 100).toFixed(0)}% ·{" "}
              {hoveredLink.latency_ms == null ? "—" : `${hoveredLink.latency_ms.toFixed(0)}ms`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <Chip label="Healthy" color={STATUS_COLORS.healthy} shape="circle" />
          <Chip label="Degraded" color={STATUS_COLORS.degraded} shape="diamond" />
          <Chip label="Outage" color={STATUS_COLORS.danger} shape="triangle" />
          <label className="flex items-center gap-1.5 text-dim hover:text-fg cursor-pointer ml-2">
            <input
              type="checkbox"
              className="accent-hot"
              checked={selectedOnly}
              onChange={(e) => setSelectedOnly(e.target.checked)}
              disabled={!selected}
            />
            <span>Selected route only</span>
          </label>
        </div>
      </div>

      {/* Hop Topology SVG Canvas */}
      <div className="relative flex-1 min-h-0 p-3 flex items-center justify-center">
        <svg
          className="h-full w-full rounded-[2px] border border-rule bg-bg"
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          aria-label="Ground station and UAV communication graph ordered by hop count"
        >
          {/* Hop column guide lines */}
          <text x={76} y={22} textAnchor="middle" fill="var(--color-dim)" fontSize={12} fontFamily="var(--font-mono)">
            GCS
          </text>
          {Array.from({ length: maxHop }, (_, i) => i + 1).map((hop) => (
            <g key={hop}>
              <line
                x1={76 + hop * colSpacing}
                y1={30}
                x2={76 + hop * colSpacing}
                y2={SVG_H - 18}
                stroke="var(--color-rule)"
                strokeDasharray="3 4"
              />
              <text
                x={76 + hop * colSpacing}
                y={22}
                textAnchor="middle"
                fill="var(--color-dim)"
                fontSize={12}
                fontFamily="var(--font-mono)"
              >
                HOP {hop}
              </text>
            </g>
          ))}
          {hasDisconnected && (
            <g>
              <line
                x1={76 + (maxHop + 1) * colSpacing}
                y1={30}
                x2={76 + (maxHop + 1) * colSpacing}
                y2={SVG_H - 18}
                stroke={STATUS_COLORS.danger}
                strokeOpacity={0.35}
                strokeDasharray="3 4"
              />
              <text
                x={76 + (maxHop + 1) * colSpacing}
                y={22}
                textAnchor="middle"
                fill={STATUS_COLORS.danger}
                fontSize={12}
                fontFamily="var(--font-mono)"
              >
                NO PATH
              </text>
            </g>
          )}

          {/* Links */}
          {visibleLinks.map((link) => {
            const a = points.get(normalize(link.uav_a));
            const b = points.get(normalize(link.uav_b));
            if (!a || !b) return null;
            const key = edge(link.uav_a, link.uav_b);
            const highlighted = pathEdges.has(key);
            const linkMeta = LINK_STATE_MAP[getLinkStatus(link.pdr * 100, link.active)];
            const isOutage = !link.active;
            const isDegraded = link.status === "DEGRADED";
            const strokeColor = highlighted ? STATUS_COLORS.hot : linkMeta.color;
            const opacity = highlighted ? 1 : isOutage ? 0.85 : Math.max(0.2, Math.min(0.95, link.pdr));
            const midX = (a[0] + b[0]) / 2;
            const midY = (a[1] + b[1]) / 2;

            return (
              <g
                key={key}
                className="cursor-pointer"
                onClick={() => onSelectLink(link)}
                onMouseEnter={() => setHoveredLink(link)}
                onMouseLeave={() => setHoveredLink(null)}
              >
                {/* Wider invisible hit target */}
                <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="transparent" strokeWidth={12} />
                <line
                  x1={a[0]}
                  y1={a[1]}
                  x2={b[0]}
                  y2={b[1]}
                  stroke={strokeColor}
                  strokeWidth={highlighted ? 3.5 : 1.5}
                  strokeDasharray={isOutage || isDegraded ? "6 4" : undefined}
                  strokeOpacity={opacity}
                />
                {isOutage && (
                  <g transform={`translate(${midX},${midY})`}>
                    <circle r={6} fill="var(--color-bg)" />
                    <path
                      d="M -3.5,-3.5 L 3.5,3.5 M 3.5,-3.5 L -3.5,3.5"
                      stroke={STATUS_COLORS.danger}
                      strokeWidth={1.8}
                    />
                  </g>
                )}
              </g>
            );
          })}

          {/* GCS Node */}
          {(() => {
            const gcsPos = points.get(state.gcs.id);
            if (!gcsPos) return null;
            return (
              <g transform={`translate(${gcsPos[0]},${gcsPos[1]})`}>
                <polygon
                  points="0,-15 13,-7.5 13,7.5 0,15 -13,7.5 -13,-7.5"
                  fill="var(--color-bg)"
                  stroke={STATUS_COLORS.fg}
                  strokeWidth={2}
                />
                <text
                  y={28}
                  textAnchor="middle"
                  fill={STATUS_COLORS.fg}
                  fontSize={12}
                  fontFamily="var(--font-mono)"
                >
                  GCS
                </text>
              </g>
            );
          })()}

          {/* UAV Nodes */}
          {uavs.map((uav) => {
            const pos = points.get(uav.id);
            if (!pos) return null;
            const roleVisual = ROLE_STATUS_MAP[uav.role as UAVRole] ?? ROLE_STATUS_MAP.SURVEYOR;
            const isSelected = selectedUavId === uav.id;

            return (
              <g
                key={uav.id}
                transform={`translate(${pos[0]},${pos[1]})`}
                className="cursor-pointer"
                onClick={() => onSelectUav(isSelected ? null : uav.id)}
              >
                <RoleMarker
                  shape={roleVisual.shape}
                  color={roleVisual.color}
                  selected={isSelected}
                />
                <text
                  y={25}
                  textAnchor="middle"
                  fill={isSelected ? STATUS_COLORS.hot : STATUS_COLORS.fg}
                  fontSize={12}
                  fontFamily="var(--font-mono)"
                >
                  {uav.id.toUpperCase()}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Route Summary */}
      {selected && (
        <div className="mx-3 mb-2 px-3 py-1.5 border border-rule rounded-[2px] bg-white/[0.02] flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <span className={path.length ? "text-fg" : "text-danger"}>
            {selected.id.toUpperCase()} · {labelPath(path)}
          </span>
          {before && previous && (
            <span className="text-dim">
              Before (T+{previous.timestamp.toFixed(1)}s): {labelPath(before)}
            </span>
          )}
        </div>
      )}

      {/* Collapsible Links Panel */}
      <div className="border-t border-rule shrink-0 bg-bg">
        <button
          type="button"
          onClick={() => setLinksExpanded((v) => !v)}
          className="w-full px-4 py-2 flex items-center justify-between text-xs font-mono text-dim hover:text-fg hover:bg-white/[0.02] cursor-pointer"
          aria-expanded={linksExpanded}
        >
          <span>LINKS ({visibleLinks.length})</span>
          {linksExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>

        {linksExpanded && (
          <div className="max-h-48 overflow-y-auto border-t border-rule/60">
            <table className="w-full text-left text-xs font-mono">
              <thead className="sticky top-0 bg-bg text-dim border-b border-rule">
                <tr>
                  <th className="px-4 py-1.5 font-normal">Link</th>
                  <th className="px-3 py-1.5 font-normal">Status</th>
                  <th className="px-3 py-1.5 font-normal">PDR</th>
                  <th className="px-4 py-1.5 font-normal">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule/40">
                {visibleLinks.map((link) => {
                  const linkStatus = LINK_STATE_MAP[getLinkStatus(link.pdr * 100, link.active)];
                  return (
                    <tr
                      key={edge(link.uav_a, link.uav_b)}
                      onClick={() => onSelectLink(link)}
                      className="hover:bg-white/[0.03] cursor-pointer"
                    >
                      <td className="px-4 py-1.5 text-fg">
                        {normalize(link.uav_a).toUpperCase()} ↔ {normalize(link.uav_b).toUpperCase()}
                      </td>
                      <td className="px-3 py-1.5" style={{ color: linkStatus.color }}>
                        {linkStatus.label}
                      </td>
                      <td className="px-3 py-1.5 text-fg">{(100 * link.pdr).toFixed(1)}%</td>
                      <td className="px-4 py-1.5 text-dim">
                        {link.latency_ms == null ? "—" : `${link.latency_ms.toFixed(0)} ms`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!visibleLinks.length && (
              <p className="p-3 text-xs text-dim">No matching links in this frame.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

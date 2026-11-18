"use client";

import { useState } from "react";
import { Network } from "lucide-react";
import type { SwarmState, LinkMetrics } from "@/types/swarm";

export default function NetworkGraphView({ swarmState: state, selectedUavId, onSelectUav, onSelectLink, previous }: {
  swarmState: SwarmState; selectedUavId: string | null; onSelectUav: (id: string | null) => void;
  onSelectLink: (link: LinkMetrics) => void; previous?: SwarmState;
}) {
  const [selectedOnly, setSelectedOnly] = useState(false);
  const normalize = (id: string) => id === "__gcs__" || id === "GCS" ? state.gcs.id : id;
  const edge = (a: string, b: string) => [normalize(a), normalize(b)].sort().join("/");
  const selected = selectedUavId ? state.uavs[selectedUavId] : undefined;
  const path = selected?.path_to_gcs ?? [];
  const pathEdges = new Set(path.slice(1).map((b, i) => edge(path[i], b)));
  const before = selectedUavId ? previous?.uavs[selectedUavId]?.path_to_gcs : undefined;
  const uavs = Object.values(state.uavs);
  const points = new Map<string, [number, number]>([[state.gcs.id, [360, 199]]]);
  uavs.forEach((uav, i) => {
    const angle = Math.PI * 2 * i / uavs.length - Math.PI / 2;
    points.set(uav.id, [360 + Math.cos(angle) * 270, 199 + Math.sin(angle) * 156]);
  });
  const visible = state.links.filter(link => !selectedOnly || pathEdges.has(edge(link.uav_a, link.uav_b)) ||
    link.uav_a === selectedUavId || link.uav_b === selectedUavId);
  const labelPath = (route: string[]) => route.length ? route.map(id => normalize(id)).join(" → ") : "No GCS path";
  return (
    <section className="min-h-[590px] rounded-xl border border-[#2b424b] bg-[#101c23] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Network size={17} className="text-teal-300" /> Mesh topology</h2>
        <div className="flex flex-wrap gap-3 text-xs text-slate-300">
          <span className="text-teal-300">Active</span><span className="text-amber-300">Degraded</span><span className="text-rose-300">Outage</span>
          <label><input type="checkbox" className="mr-1.5 accent-teal-400" checked={selectedOnly} onChange={event => setSelectedOnly(event.target.checked)} disabled={!selected} /> Selected node links</label>
        </div>
      </div>
      <svg className="mx-auto mt-3 max-h-[390px] w-full rounded-lg bg-[#0b171e]" viewBox="0 0 720 398" aria-label="Ground station and UAV communication graph">
        {visible.map(link => {
          const a = points.get(normalize(link.uav_a)), b = points.get(normalize(link.uav_b));
          const key = edge(link.uav_a, link.uav_b);
          if (!a || !b) return null;
          const highlighted = pathEdges.has(key);
          return <line key={key} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={highlighted ? 3.5 : 1.5}
            stroke={highlighted ? "#e8fa99" : !link.active ? "#fc7e89" : link.status === "DEGRADED" ? "#fdc369" : "#63c7cb"}
            strokeDasharray={!link.active || link.status === "DEGRADED" ? "6 5" : undefined}
            opacity={highlighted || !link.active ? 1 : 0.54} className="cursor-pointer hover:opacity-100"
            onClick={() => onSelectLink(link)} />;
        })}
        {[state.gcs.id, ...uavs.map(uav => uav.id)].map(id => {
          const [x, y] = points.get(id)!;
          const uav = state.uavs[id];
          const failed = uav?.role === "FAILED";
          const relay = uav?.role === "RELAY" || uav?.role === "BACKUP_RELAY";
          const color = failed ? "#fb7185" : relay ? "#fcd28b" : !uav ? "#90efb9" : "#85d9ed";
          return <g key={id} transform={`translate(${x},${y})`} className={uav ? "cursor-pointer" : ""}
            onClick={() => uav && onSelectUav(selectedUavId === id ? null : id)}>
            <circle r={uav ? 12 : 18} fill="#16292e" stroke={color} strokeWidth={selectedUavId === id ? 4 : 2}
              strokeDasharray={uav && !uav.path_to_gcs.length ? "2 2" : undefined} />
            <text y={-18} textAnchor="middle" fill={color} fontSize={uav ? 11 : 13} fontFamily="monospace">{uav ? id : "GCS"}</text>
            <text y={4} textAnchor="middle" fill={color} fontSize={11}>{failed ? "×" : relay ? "R" : !uav ? "◆" : "•"}</text>
          </g>;
        })}
      </svg>
      {selected && <div className="mt-3 grid gap-1 rounded-md border border-[#2b424b] p-2 text-xs">
        <span className={path.length ? "text-teal-200" : "text-rose-300"}>{selected.id} · {labelPath(path)}</span>
        {before && previous && <span className="text-slate-400">Before disturbance (T+{previous.timestamp.toFixed(1)}s) · {labelPath(before)}</span>}
      </div>}
      <div className="mt-3 max-h-44 overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-[#101c23] text-slate-400"><tr><th className="p-2">Link</th><th>Status</th><th>PDR</th><th>Latency</th></tr></thead>
          <tbody>{visible.map(link => <tr key={edge(link.uav_a, link.uav_b)} className="border-t border-[#233940]">
            <td className="p-2"><button onClick={() => onSelectLink(link)} className="text-teal-200 hover:underline">{normalize(link.uav_a)} ↔ {normalize(link.uav_b)}</button></td>
            <td>{link.status ?? (link.active ? "ACTIVE" : "OUTAGE")}</td>
            <td>{(100 * link.pdr).toFixed(1)}%</td><td>{link.latency_ms == null ? "—" : `${link.latency_ms} ms`}</td>
          </tr>)}</tbody>
        </table>
        {!visible.length && <p className="p-2 text-xs text-slate-400">No matching links in this frame.</p>}
      </div>
    </section>
  );
}

"use client";

import { useState } from "react";
import {
  Chip,
  Stat,
  Meter,
  Sparkline,
  SectionLabel,
  Segmented,
  Kbd,
  IconButton,
  Popover,
  Sheet,
  Skeleton,
  EmptyState,
} from "@/components/ui";
import {
  ROLE_STATUS_MAP,
  NETWORK_STATE_MAP,
  LINK_STATE_MAP,
  STATUS_COLORS,
} from "@/lib/status";
import type { UAVRole, NetworkState } from "@/types/swarm";

export default function DashboardDevPreview() {
  const [segVal, setSegVal] = useState<string>("map");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [meterVal, setMeterVal] = useState(68);

  const sparkData1 = [45, 52, 58, 62, 59, 70, 78, 85, 92, 94];
  const sparkData2 = [95, 90, 84, 70, 60, 40, 35, 20, 15, 10];

  return (
    <div className="min-h-screen bg-bg text-fg p-8 font-sans selection:bg-hot selection:text-bg">
      <div className="max-w-5xl mx-auto space-y-12">
        <header className="border-b border-rule pb-6 flex items-baseline justify-between">
          <div>
            <h1 className="big text-4xl text-fg tracking-wider">
              ARES-X Design System Primitives
            </h1>
            <p className="text-dim text-sm mt-1">
              Live token & component state preview (<code className="font-mono text-hot">/dashboard/_dev</code>)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-dim">Active Branch:</span>
            <Chip label="main" color={STATUS_COLORS.relay} shape="diamond" />
          </div>
        </header>

        {/* 1. Status Palette & Chips */}
        <section className="space-y-4">
          <SectionLabel as="h2">1. Status Palette & Shapes (Accessible Dot + Label)</SectionLabel>
          <div className="space-y-3">
            <div>
              <p className="text-xs text-dim mb-2 uppercase tracking-wider">UAV Roles (ROLE_STATUS_MAP)</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(ROLE_STATUS_MAP) as UAVRole[]).map((role) => {
                  const item = ROLE_STATUS_MAP[role];
                  return (
                    <Chip
                      key={role}
                      label={`${role}: ${item.label}`}
                      color={item.color}
                      shape={item.shape}
                    />
                  );
                })}
              </div>
            </div>

            <div className="pt-2">
              <p className="text-xs text-dim mb-2 uppercase tracking-wider">Network Health (NETWORK_STATE_MAP)</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(NETWORK_STATE_MAP) as NetworkState[]).map((state) => {
                  const item = NETWORK_STATE_MAP[state];
                  return (
                    <Chip
                      key={state}
                      label={`${state}: ${item.label}`}
                      color={item.color}
                      shape={item.shape}
                    />
                  );
                })}
              </div>
            </div>

            <div className="pt-2">
              <p className="text-xs text-dim mb-2 uppercase tracking-wider">Link States (LINK_STATE_MAP)</p>
              <div className="flex flex-wrap gap-2">
                {(["ACTIVE", "DEGRADED", "OUTAGE"] as const).map((st) => {
                  const item = LINK_STATE_MAP[st];
                  return (
                    <Chip
                      key={st}
                      label={`${st}: ${item.label}`}
                      color={item.color}
                      shape={item.shape}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 2. Numerals & Score Display (Big Shoulders Display) */}
        <section className="space-y-4">
          <SectionLabel as="h2">2. Stat & Numerals (Big Shoulders Display)</SectionLabel>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 border-b border-rule pb-6">
            <Stat
              label="Mission Progress"
              value="84%"
              sublabel="16/19 PoIs Complete"
              delta={{ value: "+4% vs nom", trend: "positive" }}
            />
            <Stat
              label="Overall Score"
              value="91.4"
              sublabel="Max 100 benchmark"
              delta={{ value: "+2.1", trend: "positive" }}
              accent
            />
            <Stat
              label="Mean PDR"
              value="96.2%"
              sublabel="Multi-hop mesh link"
              delta={{ value: "-0.8%", trend: "neutral" }}
            />
            <Stat
              label="Active Faults"
              value="0"
              sublabel="Auto-recovery active"
              delta={{ value: "0 alerts", trend: "positive" }}
            />
          </div>
        </section>

        {/* 3. Meters & Sparklines */}
        <section className="space-y-4">
          <SectionLabel as="h2">3. Meter Bars & Sparklines</SectionLabel>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
            <div className="space-y-4 border border-rule p-4 rounded-[3px]">
              <div className="flex items-center justify-between text-xs text-dim">
                <span>Interactive Meter Test</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => setMeterVal((v) => Math.max(0, v - 10))}
                    className="px-2 py-0.5 border border-rule rounded-[2px] text-xs hover:text-fg"
                  >
                    -10%
                  </button>
                  <button
                    onClick={() => setMeterVal((v) => Math.min(100, v + 10))}
                    className="px-2 py-0.5 border border-rule rounded-[2px] text-xs hover:text-fg"
                  >
                    +10%
                  </button>
                </div>
              </div>
              <Meter
                value={meterVal}
                label="Battery Reserve (Fleet Mean)"
                valueLabel={`${meterVal}%`}
                color={meterVal < 30 ? STATUS_COLORS.outage : STATUS_COLORS.healthy}
              />
              <Meter
                value={94}
                label="Adaptive Thrust Gain"
                valueLabel="0.94 / 1.00"
                color={STATUS_COLORS.relay}
              />
            </div>

            <div className="space-y-4 border border-rule p-4 rounded-[3px]">
              <div className="text-xs text-dim">Inline Sparklines (number[])</div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-dim">Link PDR history:</span>
                <div className="flex items-center gap-3">
                  <Sparkline data={sparkData1} strokeColor={STATUS_COLORS.healthy} fill />
                  <span className="font-mono text-xs text-fg">94%</span>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-dim">Disturbance Sag:</span>
                <div className="flex items-center gap-3">
                  <Sparkline data={sparkData2} strokeColor={STATUS_COLORS.outage} fill />
                  <span className="font-mono text-xs text-fg">1.2m</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Controls & Inputs */}
        <section className="space-y-4">
          <SectionLabel as="h2">4. Controls (Segmented, Kbd, IconButton, Popover, Sheet)</SectionLabel>
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <p className="text-xs text-dim mb-2 uppercase tracking-wider">Segmented Control</p>
              <Segmented
                options={[
                  { value: "map", label: "Tactical Map", badge: "3D" },
                  { value: "network", label: "Network Mesh" },
                  { value: "diagnostics", label: "Diagnostics", badge: "Live" },
                ]}
                value={segVal}
                onChange={setSegVal}
              />
            </div>

            <div>
              <p className="text-xs text-dim mb-2 uppercase tracking-wider">Keyboard Shortcut (Kbd)</p>
              <div className="flex items-center gap-2 text-xs text-dim">
                <span>Hold</span> <Kbd>Space</Kbd> <span>to pause, or press</span> <Kbd>R</Kbd> <span>to reset</span>
              </div>
            </div>

            <div>
              <p className="text-xs text-dim mb-2 uppercase tracking-wider">IconButton & Tooltips</p>
              <div className="flex items-center gap-2">
                <IconButton
                  icon={<span className="font-mono text-xs">▶</span>}
                  label="Play simulation"
                  tooltip="Resume simulation (Space)"
                  variant="outline"
                />
                <IconButton
                  icon={<span className="font-mono text-xs">■</span>}
                  label="Stop simulation"
                  tooltip="Stop run"
                  variant="ghost"
                />
              </div>
            </div>

            <div>
              <p className="text-xs text-dim mb-2 uppercase tracking-wider">Popover / Sheet</p>
              <div className="flex items-center gap-3">
                <Popover
                  trigger={
                    <button className="px-3 py-1 border border-rule rounded-[2px] text-xs text-fg hover:bg-white/5">
                      Open Popover ▾
                    </button>
                  }
                >
                  <div className="space-y-2">
                    <span className="text-xs font-semibold uppercase text-dim">Quick Settings</span>
                    <p className="text-xs text-fg">Flight controller mode: <span className="font-mono text-hot">adaptive</span></p>
                  </div>
                </Popover>

                <button
                  onClick={() => setSheetOpen(true)}
                  className="px-3 py-1 border border-rule rounded-[2px] text-xs text-fg hover:bg-white/5"
                >
                  Open Side Sheet →
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Feedback, Skeleton & Empty States */}
        <section className="space-y-4">
          <SectionLabel as="h2">5. Skeletons & Empty States</SectionLabel>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3 p-4 border border-rule rounded-[3px]">
              <span className="text-xs text-dim uppercase tracking-wider">Loading Skeletons</span>
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-8 w-1/2" />
              <Skeleton className="h-16 w-full" />
            </div>

            <EmptyState
              title="No Active Incident"
              description="Swarm telemetry is operating within nominal safety boundaries. No link outages detected."
              action={
                <button className="px-3 py-1 text-xs border border-rule text-dim hover:text-fg rounded-[2px]">
                  Inject Test Disturbance
                </button>
              }
            />
          </div>
        </section>
      </div>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Vehicle Telemetry Inspector"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-rule pb-2">
            <span className="text-dim">Vehicle ID:</span>
            <span className="font-mono text-fg">UAV-03</span>
          </div>
          <div className="flex items-center justify-between border-b border-rule pb-2">
            <span className="text-dim">Role:</span>
            <Chip label="Active Relay" color={STATUS_COLORS.relay} shape="diamond" />
          </div>
          <div className="flex items-center justify-between border-b border-rule pb-2">
            <span className="text-dim">Position (X/Y/Z):</span>
            <span className="font-mono text-fg">[120.4, 45.2, 30.0]</span>
          </div>
          <Meter value={78} label="Battery" valueLabel="78%" color={STATUS_COLORS.healthy} />
        </div>
      </Sheet>
    </div>
  );
}

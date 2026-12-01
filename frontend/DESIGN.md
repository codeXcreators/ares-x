# ARES-X GCS Dashboard Design Guidelines & Redesign Spec

You are redesigning the ARES-X Ground Control Station dashboard (`frontend/app/dashboard/page.tsx` and `frontend/components/*`).
ARES-X is a drone swarm that keeps a multi-hop radio link to a ground station while surveying disaster sites, and it recovers from UAV and link failures on its own.

### Judging Criteria & Scoring Weights
Judges score based on:
1. **Mission Completion**: 25%
2. **Communication Resilience**: 25%
3. **Relay / Role Management**: 20%
4. **Fault Recovery**: 15%
5. **Safety**: 10%
6. **Innovation**: 5%

### Problem Statement
The current dashboard looks like generic AI-generated SaaS (teal on navy, identical rounded cards, an icon beside every heading, a 4-card KPI row, tiny mono caps labels). Nothing is focused, the score is hidden, and the failure-to-recovery story is split across tabs.

---

### Hard Rules
- **Backend Contracts**: DO NOT change backend contracts: `frontend/types/swarm.ts`, `frontend/hooks/useSwarmWebSocket.ts`, or any `backendRequest` endpoint.
- **Landing Page Protection**: Do NOT touch `frontend/components/landing/*` or `frontend/app/page.tsx`.
- **Preserve All Capabilities**: Keep every existing capability:
  - Scenario select, seed, controller switch.
  - Pause / resume / stop / reset controls.
  - Disturbance injection (UAV failure, packet loss, dynamics change, emergency PoI).
  - Save / load / export runs, replay scrubber.
  - Link detail modal.
  - Analytics import / export CSV.
  - Telemetry scope (oscilloscope).
  - Comparison view (nominal vs adaptive twin).
  - 3D tactical map.
  *Reorganize them for focus and story, never drop them.*
- **Three.js Scene Logic**: Keep the Three.js scene logic in `TacticalMap3D.tsx`; restyle labels, colors, and the UI overlay only.
- **Design Tokens**: No hardcoded hex in components. Everything must come from tokens / CSS variables.
- **Layout Constraint**: No nested scroll containers. No page-level scroll on the main view (`100dvh` app shell).

---

### Visual Identity (Match the Landing Page)
- **Background**: `#09090d`
- **Foreground**: `#ece6df`
- **Dim / Muted Text**: `#8d8892`
- **Hairline Borders**: `rgba(236, 230, 223, 0.16)`
- **Attention Accent**: `#fb8761` (*Used ONLY for selection, focus, and the active incident*)
- **Secondary Accent**: `#b5367a`
- **Typography**:
  - **Big Shoulders Display**: Large numerals, scores, and the wordmark.
  - **Instrument Sans**: UI text (minimum 12px, body 13–14px).
  - **Geist Mono** (loaded via `next/font`): Used ONLY for IDs, coordinates, and timestamps.
- **Geometry & Elevation**: Corner radius 2–4px (`rounded-sm`). Use hairline dividers and intentional whitespace instead of heavy boxed cards.
- **Styling Discipline**: No gradients, no glows, no icon-per-heading, no decorative emoji.

---

### Status Palette (Single Source of Truth)
Used consistently across the map, network graph, tables, and chips:
- **Healthy**: `#6fcf97`
- **Degraded**: `#f2c94c`
- **Outage / Failed**: `#eb5757`
- **Relay**: `#fcfdbf`
- **Backup Relay**: `#b39ddb`
- **Surveyor**: `#ece6df`
- **RTB**: `#fb8761` (dimmed)

*Accessibility requirement: Never use color alone; always pair color with a shape or text label.*

---

### Reporting Requirement
Always report exactly what was changed and what was verified after each change.

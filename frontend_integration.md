# Showing the Adaptive Flight Controller in the Frontend

How to surface the adaptive-control work (`docs/adaptive_control.md`) in the existing
Mission Command Center (`frontend/`, Next.js + Three.js). Status legend used below:
**[exists]** already in the repo, **[backend]** small server/bridge change needed,
**[frontend]** new UI work.

Nothing in this document has been built yet. Section 2 lists exactly what the backend
already sends and what it does not.

## 1. Start from the stack you have (not the SPEC's)

SPEC-02 section 4 assumed a new WebGL app and a WebSocket server on port 8766. The repo
already has both halves, so reuse them:

| SPEC-02 said | What actually exists |
|---|---|
| Three.js dashboard, OrbitControls | **[exists]** `frontend/components/TacticalMap3D.tsx` (Three.js, 650 lines) |
| WebSocket telemetry, port 8766 | **[exists]** FastAPI `ws://localhost:8000/ws`, 10 Hz, `ares/server.py` |
| Trajectory ribbons | **[exists]** per-UAV trail lines (actual path) and destination lines (planned) |
| Latent heatbar, oscilloscope, split-screen | **[frontend]** not built |

Before writing any frontend code read `frontend/AGENTS.md`: this Next.js version (16.x) has breaking
changes and the repo asks you to read `node_modules/next/dist/docs/` first.

## 2. What the backend sends today vs what you need

The stream is `to_frontend_state()` in `ares/bridge.py`, serialised by `ares/server.py` at 10 Hz
(each tick advances the simulation 0.2 s, so playback runs at 2x real time).

| Data | Status |
|---|---|
| `uavs[id].position`, `.velocity`, `.target_position` | **[exists]** |
| `uavs[id].latent_z` (8 numbers in [-1, 1]) | **[exists]**, but only when the simulator runs with the dynamic flight model and the adaptive controller (see 2.1) |
| `uavs[id].param_estimate` `{gain, drag, bias_x, bias_y, bias_z}` | **[exists]**, same condition; absent for the first 0.5 s of simulated time while the history window fills |
| Commanded acceleration `u` per UAV | **[backend]** not sent |
| Tracking error (distance to target, altitude sag) | **[frontend]** derive from `position` and `target_position` |
| A "nominal controller" twin for side-by-side comparison | **[backend]** not present |
| A way to trigger thrust loss / payload change from the UI | **[backend]** no WebSocket action for it yet |
| 50 Hz signals (SPEC's 0.5 s oscilloscope) | **not available**: the stream is 10 Hz; see 4.2 |

### 2.1 Backend changes (all small)

1. **Turn the dynamic model on.** `SimulationManager.load_scenario` and `.reset` in `ares/server.py` build
   `Simulator(self.scenario)`, which is the kinematic simulator, so none of the adaptation fields appear.
   Pass `flight_model="dynamic", flight_controller=<mode>` (read `mode` from an env var such as
   `ARES_FLIGHT`, default `kinematic` so nothing existing changes). Add a WebSocket action
   `SET_FLIGHT` (`{"action":"SET_FLIGHT","controller":"nominal|adaptive|oracle|kinematic"}`) that rebuilds the
   sim like `RESET` does.
2. **Dynamics injection.** Add `inject_dynamics_change(target, params)` next to `inject_uav_failure`, which
   appends a `DYNAMICS_CHANGE` event the same way, and a branch in the `INJECT` handler:
   `{"action":"INJECT","type":"DYNAMICS_CHANGE","target":"uav_03","params":{"alpha":0.75,"mass":1.2,"drag_coeff":0.14,"wind":[0.4,-0.3,0.1]}}`
   (`target` omitted or `"all"` = whole fleet). The simulator already applies the event and logs it, and the
   existing `events` feed will show it.
3. **Optional, for the oscilloscope:** in `bridge.py` add per-UAV `command_accel` (from the flight model's last
   command) and a short `history` of recent `(v, u)` samples; see 4.2.
4. **Optional, for the comparison view:** run a second `Simulator` (nominal controller) in lockstep with the
   same scenario and events, and send its UAV positions as `twin.uavs` in the payload (see 4.4). It doubles
   CPU per tick; a full dynamic run costs about 2 s per 600 simulated seconds, so this is cheap.

Keep every new field optional on the TypeScript side so the kinematic mode still renders unchanged.

### 2.2 Type additions (`frontend/types/swarm.ts`)

```ts
export interface ParamEstimate {
  gain: number;    // thrust / mass, 1.0 = nominal, < 1 = thrust loss or extra payload
  drag: number;
  bias_x: number;  // wind + hover mismatch, m/s^2
  bias_y: number;
  bias_z: number;  // mainly the hover-thrust mismatch (k - 1) * g
}

export interface UAVState {
  // ...existing fields...
  latent_z?: number[];            // length 8, each in [-1, 1]; internal, not physical units
  param_estimate?: ParamEstimate; // adaptive controller only, after 0.5 s
  command_accel?: [number, number, number]; // optional, see 2.1 item 3
}

export interface SwarmState {
  // ...existing fields...
  twin?: { controller: "nominal"; uavs: Record<string, Pick<UAVState, "id" | "position" | "velocity">> };
}
```

## 3. What is safe to show, and what is not

This is the most important part for credibility. The measurements are in `docs/adaptive_control.md`.

| Quantity | Reliability (R^2 on unseen vehicles) | How to display |
|---|---|---|
| Thrust gain `gain` | 0.97-0.98 | Normal gauge. This is the headline number. |
| Vertical bias `bias_z` | 0.98-0.99 | Normal gauge (sag / climb tendency). |
| Drag | 0.70-0.82 | Show, with a "moderate confidence" style (hollow / dashed). |
| Horizontal wind (`bias_x`, `bias_y`) | about 0.5 | **Do not present as a wind measurement.** Hide by default or label "weak estimate". |
| Mass, thrust efficiency separately | not identifiable | **Never show a "mass" estimate.** Only their ratio `gain` is observable. |
| `latent_z` (8 channels) | not physical | Show as an abstract "adaptation state" bar, clearly labelled "learned latent, not a sensor". No axis in physical units. |

Also label the view "Simulation" everywhere it appears: the controller has not been run on PX4/Gazebo or a real
vehicle, and the plant is a point-mass model.

## 4. Components to build (all **[frontend]**)

### 4.1 Adaptation panel (extend `DigitalTwinHUD.tsx`)

When a UAV is selected (the HUD already has selection state), show:

* **Thrust gauge**: `param_estimate.gain` on a 0.5-1.5 scale with a marker at 1.0. Colour: green within
  0.9-1.1, amber 0.75-0.9 or 1.1-1.3, red outside. This is the visual for "thrust loss detected".
* **Vertical bias** and **drag** bars (drag with the low-confidence style from section 3).
* **Latent heatbar**: 8 cells, each coloured from -1 (blue) through 0 (dark) to +1 (orange). Cell order is
  arbitrary, so label it as a whole ("adaptation latent z") rather than per cell.
* A status pill: `ADAPTING` while `param_estimate` is absent (first 0.5 s), `ADAPTED` afterwards,
  `NOMINAL CONTROLLER` when `latent_z` is absent altogether.

### 4.2 Signal oscilloscope (new `TelemetryScope.tsx`)

Show velocity components (and commanded acceleration if 2.1 item 3 is done) for the selected UAV.

* **Client-only version (no backend work):** keep a rolling buffer of `velocity` from the stream. At 10 Hz
  use a 10-second window (100 points), not the SPEC's 0.5 s (which would be 5 points). Draw on a Canvas 2D
  element; do not use React state per sample (write into a ref and redraw in `requestAnimationFrame`).
* **Higher-fidelity version:** have the bridge send the last 25 control-rate samples per UAV
  (`history`, 0.5 s at 50 Hz) and plot those. Only worth it if you want to match the SPEC literally.
* Overlay a vertical marker at each `DYNAMICS_CHANGE` event (they arrive in `events`).

### 4.3 3D stage changes (`TacticalMap3D.tsx`)

The stage already draws actual trails and destination lines; add three things:

* **Planned vs actual ribbons**: reuse the destination line as the "planned" cyan ribbon and the trail as the
  "actual" orange ribbon (SPEC 4.2). Mostly a colour and thickness change.
* **Adaptation halo**: a ring under each UAV coloured by the gain gauge scale. Update it in the existing
  per-frame loop where `g.position.set(sx(u.position[0]), sy(u.position[2]) + 0.6, sz(u.position[1]))` runs.
* **Sag marker**: a short vertical line from the UAV to its target altitude. It makes the difference between
  the nominal controller (visibly under target) and the adaptive one (on target) obvious.

Coordinate reminder: the simulator's `z` is altitude; Three.js `y` is up, so `sy(z)` maps altitude and
`sz(y)` maps the simulator's `y`. Follow the existing `sx/sy/sz` helpers.

### 4.4 Nominal vs adaptive comparison view (new `ComparisonView.tsx`)

The most persuasive demo. Two synchronised 3D panels, or one panel with two colours:

* Left/grey: `twin.uavs` (nominal controller). Right/cyan: `uavs` (adaptive).
* Same scenario, same injected `DYNAMICS_CHANGE`. A small table beneath: mean distance to target, altitude
  error, and count of surveys registered.
* Build it after 4.1-4.3, since it needs backend item 2.1 (4).

### 4.5 Controls (extend `ScenarioControlPanel.tsx`)

Add a "Degrade vehicle" control beside the existing failure / packet-loss / emergency buttons, using the
existing `onInject(type, target, params)` (it already maps to `sendCommand("INJECT", ...)`):

```ts
onInject("DYNAMICS_CHANGE", selectedUav, { alpha: 0.75, mass: 1.2, drag_coeff: 0.14 });
```

Offer three presets: **Thrust loss** (`alpha 0.75`), **Payload** (`mass 1.25`), **Severe** (`alpha 0.7, mass 1.3,
drag_coeff 0.18`). Keep within the trained ranges (thrust 0.7-1.2, mass 0.8-1.3, drag 0-0.2); outside them the
controller has not been evaluated. Add a controller selector (Kinematic / Nominal / Adaptive / Oracle) wired
to `SET_FLIGHT`.

### 4.6 Evidence card (extend `MetricsPanel.tsx`)

A static card with the measured results, so the demo does not rely on a live run alone:

* Single vehicle, +/-15% perturbation: hold error 0.18 m (nominal) to 0.01 m (adaptive); the adaptive
  controller matches the oracle.
* Swarm, 100 scenarios, precision survey (0.75 m arrival radius): PoI coverage 0.85 to 1.00, time to full
  coverage 432 s to 283 s.
* Swarm, standard missions: no difference (say so; it is a strength of the evidence, not a weakness).

Source the numbers from `results/processed/adaptive_control_eval.json` and `adaptive_swarm_sweep.json`
(generated, git-ignored) or hard-code them with a "measured in simulation, date, commit" caption.

## 5. Suggested build order

1. Backend 2.1 (1) and (2): dynamic mode switch and `DYNAMICS_CHANGE` injection. Verify with a WebSocket client
   that `latent_z` and `param_estimate` appear. Add a bridge test for the new fields.
2. Types (2.2) and the adaptation panel (4.1). This alone gives a working "thrust loss detected" demo.
3. Controls (4.5) so the demo can be driven from the UI.
4. 3D halo and sag marker (4.3).
5. Oscilloscope, client-only (4.2).
6. Comparison view (4.4) and evidence card (4.6).

Steps 1-3 are roughly a day of work and already tell the story.

## 6. Demo script

1. Load `baseline`, controller = **Nominal**, all UAVs healthy. Point at a hovering UAV: on target.
2. Click **Thrust loss** on one UAV. The nominal UAV sags below its altitude target; the sag marker grows to
   about a metre. Nothing in the swarm layer notices.
3. Switch to **Adaptive** and repeat. The adaptation panel shows `ADAPTING`, then `ADAPTED` within half a
   second; the thrust gauge drops to about 0.6-0.75 and the UAV holds altitude.
4. Open the comparison view: same event, two outcomes.
5. Show the evidence card. Say plainly: standard missions are unchanged; the benefit appears when survey
   precision is tight; everything is simulation.

Things not to claim: "works on real drones", "estimates wind", "estimates mass", or any swarm-level improvement
on standard missions.

## 7. Pitfalls

* **Optional fields.** `latent_z` and `param_estimate` are absent in kinematic mode and briefly at the start;
  render a neutral state, not `NaN` or a crash.
* **Replay buffer.** `SimulationManager` keeps up to 3000 payloads for the replay scrubber. New fields grow each
  frame slightly; if you add `history` (4.2 higher-fidelity), consider dropping it from recorded frames.
* **Client rendering.** Follow the existing pattern: `"use client"`, Three.js inside effects, per-frame updates
  through refs, not React state, to keep the stage smooth.
* **Playback speed.** One tick is 0.2 s of simulated time at 10 Hz, so anything expressed in "seconds" on screen
  should use `timestamp`, not wall-clock time.
* **Do not describe `latent_z` cells individually.** Its channel order is arbitrary and changes between
  training runs.

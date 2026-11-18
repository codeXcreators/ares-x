# ARES-X Stage 2 Ground Control Station

Run the simulation backend from the repository root.

```powershell
.venv/Scripts/python.exe dashboard/serve.py
```

In a second terminal, start the frontend.

```powershell
cd frontend
npm ci
npm run dev
```

Open [the local dashboard](http://localhost:3000). The app defaults to the
browser hostname on port 8000. Set `NEXT_PUBLIC_ARES_API` before starting
Next.js to use a different backend origin.

`npm run build` uses Next.js’s Webpack build because the Turbopack CSS worker
exited during production builds on the Windows development host.

## Stage 2 demonstration

1. Open **Scenario & recovery**, select **stage2 compound** and seed **42**, and
   start the scenario. The seeded YAML schedule combines a link degradation,
   an outage, a UAV failure and an emergency PoI.
2. Inspect one of the three UAVs in **Mission map**. Drag to orbit, scroll to
   zoom, or use **Overhead**. The scene preserves the backend’s local metre
   coordinate system and geofence. Landscape geometry provides visual context.
3. Use **Network** to inspect the highlighted route, outage edges, and link
   metrics. Use the timeline to read the backend’s injection, expiry and
   recovery events. Recovery durations appear once the backend records a
   completed recovery.
4. Use **Save current run**, choose the saved entry, then **Load replay**.
   Use the scrubber to inspect the recorded fleet and graph. Export a map PNG,
   a run JSON, or a telemetry CSV/SVG from **Analytics**.
5. For policy comparisons, run the batch experiment from the repository root
   and import its `comparison.json` into **Analytics**.

```powershell
.venv/Scripts/python.exe scripts/run_batch_experiment.py --seeds 42 43 44 --out-dir results/processed/stage2
```

The benchmark report contains scenario, policy, seed, source Git HEAD, and
a relative `run_logs/<id>.json` path for each run. The Git HEAD identifies the
checked-out commit. Local modifications may also affect a run.

## API used by the dashboard

| Route | Contract |
| --- | --- |
| `WS /ws` | Simulator snapshot with run ID, seed, mission status, geofence, UAVs, PoIs, edge status, metrics and a recent event window. Paused runs send periodic snapshots. |
| `GET /api/scenarios` | Scenario IDs, names, default seeds and fleet counts. |
| `POST /api/scenarios/select` | `{scenario, seed?}` starts a fresh run. |
| `POST /api/sim/playback` | `{action}` accepts `PAUSE`, `RESUME`, `RESET` and `STOP`. |
| `POST /api/sim/controller` | `{controller}` accepts `kinematic`, `nominal`, `adaptive` and `oracle` and resets the run. |
| `POST /api/disturbances/inject` | `{run_id, events}` atomically queues up to 20 simulator disturbances. Omitting an event’s `time` schedules it at the next eligible tick. |
| `POST /api/runs/save` | `{run_id}` persists the live telemetry buffer, raw event log, and resolved schedule under `results/raw/recordings`. |
| `GET /api/runs` | Saved recording metadata. |
| `GET /api/runs/{id}` | Saved frames, event log and resolved schedule. |

Snapshot and event times are simulation seconds. The live stream typically
advances by 0.2 simulation seconds per tick while the interactive simulator is
running. Disturbance requests return HTTP 202 on scheduling, HTTP 409 for an
inactive or changed run, and HTTP 422 for invalid parameters. Execution appears
in the event timeline after the simulator processes the event.

The dashboard freezes the last received frame during a telemetry interruption.
Scenario controls require a current simulator connection. The coordinator card
shows an unavailable state until a backend supplies the coordinator contract.

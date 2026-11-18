# Scenarios

Scenarios are plain YAML (`config/scenarios/*.yaml`) — no code changes are
ever needed to add a new one, per PROJECT_CONTEXT.md §16/§31's "the
challenge team should be able to create new scenarios without modifying
autonomy source code."

## Schema

```yaml
scenario:
  name: string                 # used as the output-file prefix
  seed: int                    # random seed for reproducibility
  duration_seconds: number
  dt_seconds: number           # simulation tick size
  geofence: { min: [x,y,z], max: [x,y,z] }

gcs:
  position: [x, y, z]

swarm:
  count: int
  battery_percent: number
  max_speed_mps: number
  comm_range_m: number
  battery_drain_rate_pct_per_s: number
  battery_drain_rate_relay_bonus: number   # extra drain while relaying
  battery_reserve_pct: number              # hard safety floor, §12
  home_position: [x, y, z]

pois:
  - id: string
    priority: 0.0-1.0
    position: [x, y, z]
    required_data: [string, ...]
    deadline: number
    risk: 0.0-1.0

events:
  - time: number
    type: UAV_FAILURE | LINK_DEGRADATION | LINK_OUTAGE | NEW_PRIORITY_POI | UAV_RETURN
    # + type-specific fields, see below
```

## Event types (`ares/scenario.py::ScenarioEvent`, applied in `ares/sim.py::_apply_event`)

| type | fields | effect |
|---|---|---|
| `UAV_FAILURE` | `uav_id` | sets `health=FAILED`; role/task released next tick by `FaultDetector` |
| `LINK_DEGRADATION` | `link: [a, b]`, optional `packet_loss`, `delay_ms`, `duration` | multiplies modeled PDR by `1 - packet_loss` and adds `delay_ms` to modeled latency |
| `LINK_OUTAGE` | `link: [a, b]`, optional `duration` | removes an edge from the physical link table until the outage expires |
| `NEW_PRIORITY_POI` | `poi_id`, `position`, `priority`, optional `required_data`/`deadline`/`risk` | injects a new `PoI` mid-run |
| `UAV_RETURN` | `uav_id` | forces that UAV to `RETURN_TO_BASE` immediately, as if recalled |

## Adding a scenario

1. Copy `config/scenarios/baseline.yaml`.
2. Change geometry, UAV count, PoIs, and events — no `ares/` code changes.
3. Run it: `python scripts/run_simulation.py config/scenarios/your_scenario.yaml`
4. Include it in a batch comparison: `python scripts/run_batch_experiment.py --scenario config/scenarios/your_scenario.yaml`
   (or omit `--scenario` to sweep every file in `config/scenarios/`).

## Determinism

Use `time_window: [earliest, latest]` in place of `time` to sample a
uniformly distributed timestamp in simulation seconds. The simulator resolves
the schedule at startup using the scenario seed. Events apply on the first
simulation tick at or after the resolved time.

Use `__gcs__` as the ground-station endpoint. Link disturbance duration
defaults to 60 seconds and starts at the injection tick. Overlapping
degradations multiply delivery probabilities and add delays. Any active outage
suppresses the edge. Each effect expires independently. Expiry is logged even
if the link stays degraded or remains unreachable due to range or UAV failure.

```bash
python scripts/run_simulation.py config/scenarios/stage2_compound.yaml --seed 42 --out-dir results/raw/stage2
```

The metrics JSON stores the scenario ID, seed, and resolved event schedule.
The event JSON and CSV record actual injection and expiry ticks alongside
mission and network events. The network model estimates delivery probability
and latency at each tick.

Set `scenario.repeat_surveys: false` to keep completed PoIs complete when
using the default simulator allocator. The compound scenario uses this
setting so later emergency PoIs can be added to a mission with completed work.

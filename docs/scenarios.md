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
    type: UAV_FAILURE | LINK_DEGRADATION | NEW_PRIORITY_POI | UAV_RETURN
    # + type-specific fields, see below
```

## Event types (`ares/scenario.py::ScenarioEvent`, applied in `ares/sim.py::_apply_event`)

| type | fields | effect |
|---|---|---|
| `UAV_FAILURE` | `uav_id` | sets `health=FAILED`; role/task released next tick by `FaultDetector` |
| `LINK_DEGRADATION` | `link: [a, b]`, `packet_loss`, `duration` | multiplies that link's PDR by `(1 - packet_loss)` until `time + duration` |
| `NEW_PRIORITY_POI` | `poi_id`, `position`, `priority`, optional `required_data`/`deadline`/`risk` | injects a new `PoI` mid-run |
| `UAV_RETURN` | `uav_id` | forces that UAV to `RETURN_TO_BASE` immediately, as if recalled |

## Adding a scenario

1. Copy `config/scenarios/baseline.yaml`.
2. Change geometry, UAV count, PoIs, and events — no `ares/` code changes.
3. Run it: `python scripts/run_simulation.py config/scenarios/your_scenario.yaml`
4. Include it in a batch comparison: `python scripts/run_batch_experiment.py --scenario config/scenarios/your_scenario.yaml`
   (or omit `--scenario` to sweep every file in `config/scenarios/`).

## Determinism

`scenario.seed` seeds `Simulator.rng` (`ares/sim.py`). The current
allocator/relay logic is fully deterministic given fixed UAV ordering and
does not yet consume `rng` for any decision — reproducibility today comes
from the lack of randomness in the pipeline, not from careful seed
threading. If a future allocator introduces randomized tie-breaking or a
learned/stochastic policy, it must draw from `Simulator.rng`, not
`random`/`numpy.random` directly, or determinism breaks silently.

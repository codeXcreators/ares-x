# Adaptive Sim-to-Real Flight Control (Level 2)

Implements the ML half of SPEC-02: an online system-identification (RMA-style)
flight controller that adapts to thrust loss, payload change, drag and wind.
Numpy only; training takes about a minute. This document reports what was
measured, including where the result is weak and one earlier claim that turned
out to be wrong.

## What was built

| Piece | File |
|---|---|
| Point-mass quadrotor plant with parameter mismatch | `ares/dynamics.py` |
| Encoder E, forward-dynamics head f, parameter head, residual policy, three controllers, SPEC-02 `AdaptiveDroneController` | `ares/control/adaptive_controller.py` |
| numpy MLP + Adam (hand-written backprop) | `ares/control/mlp.py` |
| Training pipeline | `ares/control/training.py`, `scripts/train_adaptive_controller.py` |
| Held-out single-vehicle evaluation | `scripts/evaluate_adaptive_controller.py` |
| Opt-in simulator integration | `ares/flight.py`, `Simulator(flight_model="dynamic", ...)` |
| Velocity-aware separation checking | `ares/safety.py` (`SafetySupervisor(velocity_aware=True)`) |
| Multi-seed swarm sweep | `scripts/run_adaptive_swarm_sweep.py` |
| Trained weights | `ares/control/adaptive_weights.json` |

### Plant

The planner commands an acceleration relative to hover, `u`. The true vehicle
responds as

    a = k u + (k - 1) g - d |v| v + w,   k = thrust_scale / mass_ratio,  d = drag_coeff / mass_ratio

The `(k - 1) g` term is the hover-thrust mismatch: with thrust loss a nominal
controller sags. Command magnitude saturates at 10 m/s^2; velocity is observed
with 3 mm/s noise; a ground plane stops a sagging UAV sinking through the floor.

### Controller

* **Encoder** `E`: last 25 transitions (0.5 s at 50 Hz), each `(v, u, observed accel)`, to `z in R^8`.
* **Forward-dynamics head** `f(v, u, z)`: predicts next acceleration; trained jointly with `E` on
  `|| f(v_t, u_t, E(history_t)) - a_{t+1} ||^2` (SPEC-02 3.2), so `z` is grounded in physics.
* **Parameter head** `z -> (gain, drag, bias_x, bias_y, bias_z)`: an auxiliary readout trained with the
  simulator's true parameters. It shapes `z` and gives a *readable* estimate; it plays no part in control.
* **Policy**: nominal velocity-limited PD law plus a learned residual conditioned on `(error, v, a_des, z)`.
  Falls back to plain PD for the first 0.5 s while the window fills.

Training (`ares/control/training.py`): (A) collect data on randomised vehicles driven by an oracle that knows
the true parameters plus exploration noise; (B) fit `E`, `f` and the parameter head; (C) behaviour-clone the
oracle's action into the residual policy with `E` frozen; (D) three DAgger rounds. This is supervised
imitation, not reinforcement learning.

Training ranges: thrust 0.7-1.2, mass 0.8-1.3, drag coeff 0-0.2, wind up to 0.7 m/s^2 horizontal (SPEC-02 3.1),
and **per-vehicle cruise-speed limits from 3 to 12 m/s** on a 160 m arena, so the policy works at the speeds
the simulator asks for (an earlier version was trained at 6 m/s only).

## Single-vehicle results (held-out vehicles, seeds disjoint from training)

Reproduce: `python scripts/train_adaptive_controller.py && python scripts/evaluate_adaptive_controller.py`.
Raw numbers: `results/processed/adaptive_control_eval.json`.

### Forward-dynamics prediction error

| Vehicles | Nominal predictor (`a = u`) | Model | Swapped-in wrong `z` | Noise floor |
|---|---:|---:|---:|---:|
| +/-15% band | 10.60 | 0.050 | 5.45 | 0.045 |
| Full training range | 12.05 | 0.056 | 9.36 | 0.045 |

The model is within 10-25% of the measurement-noise floor, a ~99% error reduction (SPEC-02 asked for >= 40%).
The baseline `a = u` ignores hover mismatch and wind, so it is a weak yardstick, and plant and evaluation come
from the same simulator family: this is sim-to-sim. Giving each sample another vehicle's `z` makes the error
50-100x worse, so the network genuinely uses `z`.

### How readable is `z`?

R^2 of the parameter estimate against the true value, on unseen vehicles (+/-15% band):

| | gain | drag | wind x | wind y | thrust-mismatch bias z |
|---|---:|---:|---:|---:|---:|
| linear probe of `z` | 0.97 | 0.33 | 0.51 | 0.48 | 0.98 |
| **parameter head** | **0.97** | **0.70** | **0.49** | **0.49** | **0.98** |

Over the full training range the parameter head gives gain 0.98, drag 0.82, wind x/y 0.51/0.52, bias z 0.99.

* **Thrust gain (thrust/mass) and vertical bias**: reliable. Use these on a dashboard.
* **Drag**: moderate (R^2 0.7-0.8). Show with a caveat.
* **Horizontal wind**: weak (R^2 ~0.5). A 0.3 m/s^2 wind is hard to tell apart from a small gain error while the
  vehicle is accelerating hard, which is a limit of what 0.5 s of velocity data identifies, not a training bug.
  Do not present it as a wind measurement.
* Mass and thrust efficiency are **not separable**: only their ratio `k` is identifiable from motion, so there
  is no "mass estimate" to show.

Before the parameter head was added, drag and horizontal wind were 0.0-0.3 R^2 by any probe.

### Closed-loop waypoint missions (paired vehicles, 300 per regime)

Three legs (~100 m each) to within 1 m / 1 m/s, then a 5 s hold. Mean leg time (s) / hold error (m):

| Regime | Speed cap | Nominal PD | Adaptive | Oracle bound |
|---|---:|---:|---:|---:|
| Interview case (0.86 thrust, 1.15 mass, 0.14 drag) | 6 | 17.92 / 0.551 | 14.97 / 0.022 | 14.91 / 0.000 |
| | 12 | 12.54 / 0.551 | 12.49 / 0.022 | 12.40 / 0.000 |
| +/-15% band | 6 | 16.61 / 0.177 | 14.71 / 0.010 | 14.77 / 0.000 |
| | 12 | 10.32 / 0.177 | 9.80 / 0.010 | 9.77 / 0.000 |
| Full training range | 6 | 16.96 / 0.346 | 14.85 / 0.017 | 14.84 / 0.000 |
| | 12 | 11.15 / 0.346 | 10.72 / 0.017 | 10.68 / 0.000 |
| Nominal vehicle | 6 / 12 | 14.76 / 8.22 | 14.78 / 8.22 | same |

Mission success is 1.00 for all controllers (0.99 for nominal PD over the full training range). The adaptive
controller closes essentially all of the gap to the oracle: it removes the steady-state offset (0.2-0.55 m to
~2 cm) and is up to ~12% faster at 6 m/s and ~4% faster at 12 m/s. It does not change success rate, because a
1 m tolerance is loose enough that the nominal controller mostly succeeds anyway.

## Swarm-level results (100 generated scenarios, paired, 95% CI)

`Simulator(scenario, flight_model="dynamic", flight_controller="nominal" | "adaptive" | "oracle")` swaps the
straight-line kinematic seek for the plant plus a flight controller. Off by default; every existing result is
unchanged. Scenarios can shift vehicle parameters mid-run with `DYNAMICS_CHANGE` events (`uav_id` or `all`;
`alpha`, `mass`, `drag_coeff`, `wind`) and, optionally, a top-level `dynamics:` block. Each UAV flies at its
scenario `max_speed`, capped at 12 m/s (the top of the trained range).

Reproduce: `python scripts/run_adaptive_swarm_sweep.py --seeds 100` (about 6 minutes, 2000 runs).
Raw rows: `results/processed/adaptive_swarm_sweep.json`. Scenarios come from `ares/scenario_generator.py`
(6-12 UAVs, 4-8 PoIs, seeds 1000-1099, disjoint from all tuning) with dynamics events added at t = 100 s.

Metric note: coverage is computed from the event log (fraction of PoIs surveyed at least once, and the time all
were first covered). End-of-run "completion rate" is unusable here because the allocator re-arms PoIs for a
patrol loop once all are done, so it depends on where in the loop the run stopped.

| Condition | Controller | PoI coverage | Time to full coverage (s) |
|---|---|---:|---:|
| Clean vehicles | nominal / adaptive / oracle | 1.00 / 1.00 / 1.00 | 271.8 / 271.5 / 271.8 |
| Fleet degraded (0.75 thrust, 1.2 mass, drag, wind) | nominal / adaptive / oracle | 1.00 / 1.00 / 1.00 | 281.6 / 282.6 / 282.9 |
| 30% of UAVs degraded | nominal / adaptive / oracle | 1.00 / 1.00 / 1.00 | 272.7 / 273.3 / 272.9 |
| **Precision survey** (fleet degraded, 0.75 m arrival radius) | **nominal** | **0.85 +/- 0.02** | **432 +/- 50** |
| | **adaptive** | **1.00** | **283 +/- 35** |
| | oracle | 1.00 | 284 +/- 35 |

(Scenario-to-scenario spread is +/-35 s, so the ~1 s differences in the first three rows are noise; paired
coverage differences there are exactly zero.)

* **For standard missions the flight controller makes no measurable difference to the swarm.** Vehicle physics
  limits how fast anyone can fly, and the 5 m arrival tolerance hides tracking error.
* **Where precision matters it makes a large one.** With a 0.75 m survey radius, nominal PD (which sags by
  ~0.5-1 m under thrust loss) never registers the survey for 15% of PoIs; adaptive covers all of them
  (paired +0.15 +/- 0.02 coverage, 70 wins / 0 losses / 30 ties) and matches the oracle. This condition is a
  deliberate stress test, not a typical mission.
* Dynamic flight is **not** worse than kinematic flight for coverage (1.00 vs 0.99), and coverage time is
  comparable (272 vs 279 s).

### Correction of an earlier result

An earlier single-scenario comparison reported mission completion falling from 0.86 (kinematic) to 0.14
(dynamic) and concluded the swarm logic was "tuned on instant-stop kinematics". That was largely a
**measurement artifact** of the end-of-run completion metric described above, not a property of the swarm.
It is retracted; the multi-seed event-log metrics above supersede it. (The same comparison's collision result
was also a single-seed observation, addressed next.)

### Safety: velocity-aware separation checking

The supervisor checks separation once per 1 s tick, but two UAVs can close at up to 24 m/s and pass through
each other between ticks. `SafetySupervisor(velocity_aware=True)` adds:

* **Swept detection** - minimum separation over the whole tick from each pair's start/end positions, so a
  fast crossing that ends 12 m apart is still counted.
* **Predictive deconfliction** - a closing pair whose constant-velocity closest approach within 3 s would
  break `min_safe_separation_m` is nudged apart before it gets there (head-on pairs deflect sideways).

It is off by default (kinematic results unchanged) and on by default for the dynamic flight model.

| Condition | Runs with a collision, legacy check | Runs with a collision, velocity-aware | Min separation (m), legacy / velocity-aware |
|---|---:|---:|---:|
| Clean | 25 / 100 | 11 / 100 | 4.58 / 5.81 |
| Fleet degraded | 16 / 100 | 11 / 100 | 4.92 / 5.89 |
| 30% degraded | 25 / 100 | 11 / 100 | 4.59 / 5.86 |
| Precision survey | 17 / 100 | 12 / 100 | 5.01 / 6.03 |

(all with the adaptive controller). The velocity-aware check is *stricter* at detecting collisions, so the
reduction is conservative. Paired clean-condition collisions per run: -0.34 +/- 0.23. It does not eliminate
collisions (about 11% of runs still have at least one), and predictive nudges are position overrides in the
same style as the existing push-apart, not trajectory replanning.

Collisions by controller (clean, velocity-aware): nominal 10/100 runs, adaptive 11/100, oracle 10/100; paired
adaptive-minus-nominal +0.05 +/- 0.08 per run. **No measurable safety difference between controllers**; an
apparent excess for the adaptive controller in the first 20-seed pass did not survive 100 seeds. The
kinematic simulator (unchanged) has collisions in 19/100 of the same scenarios, a pre-existing behaviour.

## Known limitations and deviations from SPEC-02

* Sim-to-sim only. Nothing here was run on PX4/Gazebo or a real vehicle. SPEC-02's 95% gate-success target
  does not apply (this project has no gates) and was replaced by waypoint arrival within 1 m and the
  precision-survey coverage test above.
* The plant is a 3-DoF point mass with a commanded acceleration, not a full attitude/rotor model.
* Battery drain is not coupled to thrust demand; speeds above 12 m/s are outside the trained range.
* Only gain, drag and a 3-axis bias are identifiable from velocity data, so the 8-D `z` is over-parameterised.
* Predictive deconfliction moves positions directly; a real system would replan or command avoidance.
* The frontend part of SPEC-02 (Three.js dashboard) is not implemented. `ares/bridge.py` adds `latent_z` and
  `param_estimate` per UAV when the dynamic flight model with the adaptive controller is on.

## Sensible next steps

1. Validate the plant against one PX4 SITL vehicle's measured thrust/drag response.
2. Replace position-override deconfliction with commanded avoidance so it composes with the flight controller.
3. Couple battery drain to thrust demand (thrust loss should shorten flight time).
4. Extend the plant toward attitude dynamics before claiming anything about real quadrotors.

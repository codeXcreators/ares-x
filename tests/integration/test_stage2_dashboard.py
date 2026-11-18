"""Verify simulator controls and the recording contract used by the dashboard."""
import asyncio

import pytest
from fastapi import HTTPException

from ares import server
from ares.network import GCS_ID


@pytest.fixture
def manager(monkeypatch):
    manager = server.SimulationManager()
    manager.flight_controller = "kinematic"
    assert manager.load_scenario("stage2_compound", seed=43)
    monkeypatch.setattr(server, "sim_mgr", manager)
    return manager


def test_simulator_batch_updates_map_and_timeline(manager):
    req = server.DisturbanceBatch(run_id=manager.session_id, events=[
        server.DisturbanceRequest(type="LINK_OUTAGE", link=(GCS_ID, "uav_01"), duration=2),
        server.DisturbanceRequest(type="UAV_FAILURE", uav_id="uav_02"),
        server.DisturbanceRequest(type="NEW_PRIORITY_POI", poi_id="added_sos", position=(50, 20, 30)),
    ])
    result = asyncio.run(server.schedule_disturbances(req))
    assert result["scheduled"] == [0, 0, 0]
    assert not manager.get_current_state_payload()["events"]

    manager.sim.step()
    frame = manager.get_current_state_payload()
    assert frame["seed"] == 43
    assert frame["geofence"]["min"] == [-100, -100, 0]
    assert frame["uavs"]["uav_02"]["health_state"] == "FAILED"
    assert frame["uavs"]["uav_02"]["path_to_gcs"] == []
    assert frame["pois"]["added_sos"]["emergency"]
    outage = next(link for link in frame["links"] if link["status"] == "OUTAGE")
    assert outage["uav_a"] == GCS_ID
    assert not outage["active"]
    assert outage["latency_ms"] is None
    assert [event["event_type"] for event in frame["events"][:4]] == [
        "LINK_OUTAGE", "UAV_FAILURE_INJECTED", "PRIORITY_ESCALATED", "UAV_FAILURE_DETECTED",
    ]
    for _ in range(2):
        manager.sim.step()
    after = manager.get_current_state_payload()
    assert all(link["status"] != "OUTAGE" for link in after["links"])
    assert any(event["event_type"] == "LINK_DISTURBANCE_EXPIRED" for event in after["events"])


def test_disturbance_batch_rejects_all_events_when_one_is_invalid(manager):
    start_count = len(manager.sim.events)
    req = server.DisturbanceBatch(run_id=manager.session_id, events=[
        server.DisturbanceRequest(type="UAV_FAILURE", uav_id="uav_01"),
        server.DisturbanceRequest(type="NEW_PRIORITY_POI", poi_id="invalid", position=(500, 0, 30)),
    ])
    with pytest.raises(HTTPException) as error:
        asyncio.run(server.schedule_disturbances(req))
    assert error.value.status_code == 422
    assert len(manager.sim.events) == start_count


def test_saved_replay_uses_recorded_telemetry_and_survives_reset(manager, monkeypatch, tmp_path):
    monkeypatch.setattr(server, "RECORDINGS_DIR", tmp_path)
    run_id = manager.session_id
    for _ in range(24):
        manager.sim.step()
        manager.recorded_frames.append(manager.get_current_state_payload())
    manager.playback("STOP")
    meta = asyncio.run(server.save_recording(server.SaveRecordingRequest(run_id=run_id)))
    manager.reset()
    assert manager.session_id != run_id
    assert manager.sim.scenario.seed == 43
    assert server.list_runs() == {"runs": [meta]}
    recording = server.get_run_frames(run_id)
    assert recording["meta"] == meta
    assert recording["frames"][0]["timestamp"] == 0
    assert recording["frames"][-1]["timestamp"] == 24
    assert recording["frames"][-1]["mission_status"] == "STOPPED"
    assert recording["frames"][-1]["uavs"]["uav_02"]["role"] == "FAILED"
    assert any(event["event_type"] == "UAV_FAILURE_DETECTED" for event in recording["events"])
    with pytest.raises(HTTPException) as error:
        server.get_run_frames("stage2_compound")
    assert error.value.status_code == 404

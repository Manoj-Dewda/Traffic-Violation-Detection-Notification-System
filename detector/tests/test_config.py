from __future__ import annotations

import json
from pathlib import Path

import pytest

from tvds_edge.config import (
    DEFAULT_LANES,
    ConfigError,
    Settings,
    StopLine,
    parse_lanes,
)


def test_defaults_without_environment() -> None:
    settings = Settings.from_env({})
    assert settings == Settings()
    assert settings.lanes == DEFAULT_LANES
    assert settings.helmet_model_path is None
    assert settings.heartbeat_interval == 60.0


def test_reads_prefixed_environment_variables() -> None:
    settings = Settings.from_env(
        {
            "TVDS_API_URL": "https://tvds.example.app/",
            "TVDS_CAMERA_KEY": "tvds_live_abc123",
            "TVDS_SOURCE": "rtsp://cam/stream",
            "TVDS_CONF": "0.55",
            "TVDS_FRAME_SKIP": "2",
            "TVDS_SHOW": "yes",
            "TVDS_OUTPUT": "out/annotated.mp4",
            "TVDS_HELMET_VIOLATION_CLASSES": "no_helmet, Without Helmet",
            "TVDS_SIGNAL": "cycle:red=30,green=25,yellow=5",
            "TVDS_LOG_LEVEL": "debug",
        }
    )
    assert settings.api_url == "https://tvds.example.app"  # trailing slash stripped
    assert settings.camera_key == "tvds_live_abc123"
    assert settings.source == "rtsp://cam/stream"
    assert settings.conf == 0.55
    assert settings.frame_skip == 2
    assert settings.show is True
    assert settings.output == Path("out/annotated.mp4")
    assert settings.helmet_violation_classes == ("no_helmet", "Without Helmet")
    assert settings.log_level == "DEBUG"


def test_bare_aliases_for_helmet_model_and_heartbeat() -> None:
    settings = Settings.from_env(
        {"HELMET_MODEL_PATH": "/models/helmet.pt", "HEARTBEAT_INTERVAL": "15"}
    )
    assert settings.helmet_model_path == Path("/models/helmet.pt")
    assert settings.heartbeat_interval == 15.0
    # The prefixed name wins over the alias.
    settings = Settings.from_env({"HEARTBEAT_INTERVAL": "15", "TVDS_HEARTBEAT_INTERVAL": "30"})
    assert settings.heartbeat_interval == 30.0


def test_unrelated_bare_variables_are_ignored() -> None:
    assert Settings.from_env({"SOURCE": "nope", "CONF": "2"}) == Settings()


@pytest.mark.parametrize(
    ("env", "message"),
    [
        ({"TVDS_CONF": "abc"}, "TVDS_CONF"),
        ({"TVDS_CONF": "1.5"}, "conf"),
        ({"TVDS_FRAME_SKIP": "-1"}, "frame_skip"),
        ({"TVDS_SHOW": "maybe"}, "TVDS_SHOW"),
        ({"TVDS_API_URL": "ftp://x"}, "http"),
        ({"TVDS_SIGNAL": "blue"}, "signal"),
        ({"TVDS_LANES": "{not json"}, "TVDS_LANES"),
        ({"TVDS_LOG_LEVEL": "LOUD"}, "log level"),
    ],
)
def test_invalid_values_raise(env: dict[str, str], message: str) -> None:
    with pytest.raises(ConfigError, match=message):
        Settings.from_env(env)


def test_lanes_split_form() -> None:
    lanes = parse_lanes('{"split_x": 0.4, "left": "down", "right": "up"}')
    assert [(lane.name, lane.expected_direction) for lane in lanes] == [
        ("left", "down"),
        ("right", "up"),
    ]
    assert lanes[0].polygon[1] == (0.4, 0.0)


def test_lanes_polygon_form_and_file(tmp_path: Path) -> None:
    spec = [
        {"name": "inbound", "polygon": [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], "direction": "up"},
        {"name": "outbound", "polygon": [[0.5, 0], [1, 0], [1, 1]], "direction": "down"},
    ]
    from_json = parse_lanes(json.dumps(spec))
    path = tmp_path / "lanes.json"
    path.write_text(json.dumps(spec))
    assert parse_lanes(str(path)) == from_json
    assert [lane.name for lane in from_json] == ["inbound", "outbound"]


@pytest.mark.parametrize(
    "raw",
    [
        '[{"polygon": [[0, 0], [1, 0]], "direction": "up"}]',  # too few points
        '[{"polygon": [[0, 0], [1, 0], [1, 1]], "direction": "north"}]',  # bad direction
        '[{"polygon": [[0, 0], [640, 0], [640, 480]], "direction": "up"}]',  # pixels
        '{"split_x": 1.5}',
        "/does/not/exist.json",
    ],
)
def test_invalid_lanes(raw: str) -> None:
    with pytest.raises(ConfigError):
        parse_lanes(raw)


def test_lanes_can_be_disabled() -> None:
    assert Settings.from_env({"TVDS_LANES": "off"}).lanes == ()


def test_stop_line() -> None:
    settings = Settings.from_env(
        {"TVDS_STOP_LINE": '{"line": [[0.1, 0.6], [0.9, 0.6]], "direction": "up"}'}
    )
    assert settings.stop_line == StopLine((0.1, 0.6), (0.9, 0.6), "up")
    with pytest.raises(ConfigError):
        Settings.from_env({"TVDS_STOP_LINE": '{"line": [[0.1, 0.6]], "direction": "up"}'})


def test_cli_overrides_ignore_none_and_validate() -> None:
    base = Settings.from_env({"TVDS_SOURCE": "video.mp4", "TVDS_CONF": "0.5"})
    updated = base.with_overrides(source=None, conf=0.3, api_url="http://localhost:3000/")
    assert updated.source == "video.mp4"
    assert updated.conf == 0.3
    assert updated.api_url == "http://localhost:3000"
    with pytest.raises(ConfigError):
        base.with_overrides(conf=0)
    with pytest.raises(ConfigError, match="Unknown"):
        base.with_overrides(colour="red")


def test_require_api(caplog: pytest.LogCaptureFixture) -> None:
    with pytest.raises(ConfigError, match="TVDS_API_URL, TVDS_CAMERA_KEY"):
        Settings().require_api()
    Settings(api_url="https://x.app", camera_key="tvds_live_ok").require_api()
    assert not caplog.records
    Settings(api_url="https://x.app", camera_key="something-else").require_api()
    assert "tvds_live_" in caplog.text

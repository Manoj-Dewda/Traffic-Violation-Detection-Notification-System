from __future__ import annotations

import pytest
import responses

from tvds_edge.cli import main
from tvds_edge.client import HEARTBEAT_PATH, VIOLATIONS_PATH

BASE = "https://tvds.test"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch, tmp_path):
    for name in ("TVDS_API_URL", "TVDS_CAMERA_KEY", "TVDS_SPOOL_DIR", "HEARTBEAT_INTERVAL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("TVDS_BACKOFF_BASE", "0")  # retry instantly in tests
    monkeypatch.chdir(tmp_path)  # no stray .env, spool lands in tmp


def api_args(*extra: str) -> list[str]:
    return [*extra, "--api-url", BASE, "--camera-key", "tvds_live_x"]


def test_missing_api_settings_is_a_config_error(capsys) -> None:
    assert main(["heartbeat"]) == 2
    assert "TVDS_API_URL" in capsys.readouterr().err


@responses.activate
def test_heartbeat_command(capsys) -> None:
    responses.post(BASE + HEARTBEAT_PATH, json={"ok": True, "camera": {"name": "Gate 1"}})
    assert main(api_args("heartbeat")) == 0
    assert '"Gate 1"' in capsys.readouterr().out


@responses.activate
def test_simulate_then_flush(capsys, tmp_path) -> None:
    responses.post(BASE + VIOLATIONS_PATH, status=503)
    assert main([*api_args("simulate", "--count", "2", "--no-image", "--seed", "1"),
                 "--spool-dir", "q"]) == 1  # fmt: skip
    assert "spooled=2" in capsys.readouterr().out

    responses.replace(responses.POST, BASE + VIOLATIONS_PATH, status=201, json={"id": "v"})
    assert main([*api_args("flush"), "--spool-dir", "q"]) == 0
    assert "sent=2" in capsys.readouterr().out
    assert list((tmp_path / "q").glob("*.json")) == []


def test_env_file_is_loaded(tmp_path, capsys) -> None:
    (tmp_path / "custom.env").write_text("TVDS_CONF=7\n")
    assert main(["--env-file", str(tmp_path / "custom.env"), "heartbeat"]) == 2
    assert "conf" in capsys.readouterr().err

"""Command-line interface: ``tvds-edge {run,simulate,flush,heartbeat}``."""

from __future__ import annotations

import argparse
import logging
import random
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import TYPE_CHECKING

from tvds_edge import __version__
from tvds_edge.config import ConfigError, Settings

if TYPE_CHECKING:
    from tvds_edge.client import ApiClient

logger = logging.getLogger("tvds_edge")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="tvds-edge",
        description="Traffic violation edge detector: detects violations on a video feed "
        "and reports them to the TVDS cloud API.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument(
        "--env-file", type=Path, default=None, help="dotenv file to load (default: ./.env)"
    )
    parser.add_argument(
        "--log-level", default=None, help="DEBUG, INFO, WARNING, ERROR (env: TVDS_LOG_LEVEL)"
    )

    api = argparse.ArgumentParser(add_help=False)
    api.add_argument("--api-url", default=None, help="platform base URL (env: TVDS_API_URL)")
    api.add_argument("--camera-key", default=None, help="camera API key (env: TVDS_CAMERA_KEY)")
    api.add_argument("--spool-dir", type=Path, default=None, help="offline queue directory")

    sub = parser.add_subparsers(dest="command", required=True, metavar="COMMAND")

    run = sub.add_parser("run", parents=[api], help="run detection on a video source")
    run.add_argument("--source", default=None, help="file path, RTSP/HTTP URL or webcam index")
    run.add_argument("--show", action="store_true", default=None, help="show a preview window")
    run.add_argument("--output", type=Path, default=None, help="write annotated video (.mp4)")
    run.add_argument(
        "--frame-skip", type=int, default=None, help="skip N frames between processed frames"
    )
    run.add_argument("--conf", type=float, default=None, help="vehicle detection confidence")
    run.add_argument("--model", dest="model_path", default=None, help="YOLOv8 vehicle weights")
    run.add_argument(
        "--helmet-model",
        dest="helmet_model_path",
        type=Path,
        default=None,
        help="trained helmet model (enables NO_HELMET)",
    )
    run.add_argument("--device", default=None, help="inference device, e.g. cpu, cuda:0")
    run.add_argument(
        "--dry-run", action="store_true", help="log events instead of sending them to the API"
    )

    sim = sub.add_parser("simulate", parents=[api], help="post synthetic violations (no ML)")
    sim.add_argument("--count", type=int, default=10, help="number of violations (default 10)")
    sim.add_argument(
        "--interval", type=float, default=0.0, help="seconds between events (default 0)"
    )
    sim.add_argument("--no-image", action="store_true", help="do not attach evidence images")
    sim.add_argument("--seed", type=int, default=None, help="random seed for reproducible runs")

    flush = sub.add_parser("flush", parents=[api], help="send events spooled while offline")
    flush.add_argument("--limit", type=int, default=None, help="send at most N events")

    sub.add_parser("heartbeat", parents=[api], help="send one heartbeat and print the reply")
    return parser


def _load_settings(args: argparse.Namespace) -> Settings:
    from dotenv import load_dotenv

    env_file = args.env_file or Path(".env")
    if args.env_file and not env_file.is_file():
        raise ConfigError(f"env file not found: {env_file}")
    if env_file.is_file():
        load_dotenv(env_file, override=False)

    overrides = {
        name: getattr(args, name, None)
        for name in (
            "api_url",
            "camera_key",
            "spool_dir",
            "source",
            "show",
            "output",
            "frame_skip",
            "conf",
            "model_path",
            "helmet_model_path",
            "device",
        )
    }
    if args.log_level:
        overrides["log_level"] = args.log_level.upper()
    return Settings.from_env().with_overrides(**overrides)


def _configure_logging(level: str) -> None:
    logging.basicConfig(
        level=level, format="%(asctime)s %(levelname)-7s %(name)s: %(message)s", force=True
    )


def _client(settings: Settings) -> ApiClient:
    from tvds_edge.client import ApiClient

    return ApiClient.from_settings(settings)


def cmd_run(settings: Settings, args: argparse.Namespace) -> int:
    from tvds_edge.pipeline import DryRunSink, Pipeline

    if args.dry_run:
        pipeline = Pipeline(settings, DryRunSink(), client=None)
    else:
        client = _client(settings)
        pipeline = Pipeline(settings, client, client=client)
    stats = pipeline.run()
    print(f"Processed {stats.frames_processed} frames, {stats.events_emitted} violation event(s)")
    return 0


def cmd_simulate(settings: Settings, args: argparse.Namespace) -> int:
    from tvds_edge.simulate import run_simulation

    if args.count < 1:
        raise ConfigError("--count must be >= 1")
    if args.interval < 0:
        raise ConfigError("--interval must be >= 0")
    client = _client(settings)
    results = run_simulation(
        client,
        count=args.count,
        interval=args.interval,
        with_images=not args.no_image,
        rng=random.Random(args.seed),
    )
    tally: dict[str, int] = {}
    for result in results:
        tally[result.outcome.value] = tally.get(result.outcome.value, 0) + 1
    print("Simulation finished: " + ", ".join(f"{k}={v}" for k, v in sorted(tally.items())))
    return 0 if all(r.delivered for r in results) else 1


def cmd_flush(settings: Settings, args: argparse.Namespace) -> int:
    client = _client(settings)
    before = client.queue_size()
    if before == 0:
        print(f"Spool is empty ({settings.spool_dir})")
        return 0
    report = client.flush(limit=args.limit)
    print(
        f"Flushed spool: sent={report.sent} dropped={report.dropped} remaining={report.remaining}"
    )
    return 0 if report.remaining == 0 or args.limit else 1


def cmd_heartbeat(settings: Settings, args: argparse.Namespace) -> int:
    import json

    from tvds_edge.client import heartbeat_payload

    client = _client(settings)
    reply = client.send_heartbeat(heartbeat_payload(0.0, 0, 0.0, client.queue_size()))
    if reply is None:
        print("Heartbeat failed (see log above)", file=sys.stderr)
        return 1
    print(json.dumps(reply, indent=2))
    return 0


COMMANDS = {
    "run": cmd_run,
    "simulate": cmd_simulate,
    "flush": cmd_flush,
    "heartbeat": cmd_heartbeat,
}


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        settings = _load_settings(args)
    except ConfigError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        return 2
    _configure_logging(settings.log_level)
    try:
        return COMMANDS[args.command](settings, args)
    except ConfigError as exc:
        logger.error("Configuration error: %s", exc)
        return 2
    except (RuntimeError, OSError) as exc:
        logger.error("%s", exc)
        return 1
    except KeyboardInterrupt:
        return 130

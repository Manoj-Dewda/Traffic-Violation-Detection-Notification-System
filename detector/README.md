# tvds-edge: edge detection service

`tvds-edge` runs next to a CCTV feed (on an edge box or a laptop). It detects traffic
violations with YOLOv8 + ByteTrack, reads number plates with EasyOCR, and reports each
violation, with an evidence image, to the TVDS web platform's ingest API. It is
offline-first: if the API is unreachable, events are queued on disk and delivered when
connectivity returns.

| Violation    | How it is detected                                                          | Status                                    |
| ------------ | --------------------------------------------------------------------------- | ----------------------------------------- |
| `WRONG_SIDE` | Track centroid moves against its lane's configured direction                | Enabled by default                        |
| `RED_LIGHT`  | Track crosses a configured stop line while the signal state is RED          | Needs `TVDS_STOP_LINE` + `TVDS_SIGNAL`    |
| `NO_HELMET`  | A trained helmet model sees a `no_helmet` class on a motorcycle's rider     | Needs `HELMET_MODEL_PATH`                 |

The stock COCO model has no helmet class, so without `HELMET_MODEL_PATH` helmet
detection is **disabled** and a warning is logged at startup. It is never approximated.

## Quick start: demo the platform without a GPU

`simulate` needs only `requests`. It posts realistic synthetic violations (UP32 plates,
mixed types, confidences 0.55-0.99, recent timestamps) with a generated evidence JPEG.
Simulated events carry `"simulated": true` in their metadata and the image is stamped
`SIMULATED`.

```bash
cd detector
python -m venv .venv && source .venv/bin/activate
pip install -e .                 # core deps only: numpy, requests, python-dotenv
pip install Pillow               # optional: evidence images without OpenCV

export TVDS_API_URL=http://localhost:3000
export TVDS_CAMERA_KEY=tvds_live_xxxxxxxx
tvds-edge heartbeat                       # check connectivity + key
tvds-edge simulate --count 25             # backfill 25 events spread over the last hour
tvds-edge simulate --count 10 --interval 3  # live demo: one event every 3 s
```

## Running detection

```bash
pip install -r requirements.txt && pip install -e . --no-deps
cp .env.example .env   # then edit TVDS_API_URL / TVDS_CAMERA_KEY / lanes

tvds-edge run --source traffic.mp4 --output output/annotated.mp4
tvds-edge run --source rtsp://user:pass@10.0.0.5:554/stream1 --frame-skip 2
tvds-edge run --source 0 --show                # webcam with a preview window
tvds-edge run --source traffic.mp4 --dry-run   # log events instead of sending them
tvds-edge run --source traffic.mp4 --helmet-model models/helmet.pt --conf 0.5
tvds-edge flush                                # deliver events spooled while offline
python -m tvds_edge --help                     # same CLI
```

`--show` needs a GUI build of OpenCV. `opencv-python-headless`, used by
`requirements.txt` and Docker, has no window support. The pipeline logs an error and
carries on without the preview. Install `opencv-python` instead on a desktop.

Live sources (RTSP/HTTP/webcam) reconnect automatically with exponential backoff. File
sources stop at EOF, and violations still waiting for a plate are finalized. `Ctrl+C`,
`q` in the preview window and `SIGTERM` (`docker stop`) all shut down cleanly: queued
events are sent or spooled before exit.

## Architecture

```
            ┌────────────────────────────── main thread ───────────────────────────────┐
 frames ──► │ VideoSource ─► VehicleDetector ─► ViolationEngine ─────────► annotate ──► │ ─► --output / --show
 (file,     │ (reconnect,     (YOLOv8 +         ├ TrackRegistry (per-track history)    │
  RTSP,     │  frame-skip)     ByteTrack IDs)   ├ rules: wrong_side / red_light / helmet
  webcam)   │                                   ├ EventDeduplicator (track + plate)    │
            │                                   └ PlateReader + PlateVoter (OCR votes) │
            └───────────────────────────────────────────┬──────────────────────────────┘
                                                        │ ViolationEvent
                                   ┌────────────────────▼───────────────────┐
                                   │ EventDispatcher thread (bounded queue)  │
                                   │   ApiClient.send_violation              │
                                   │   retry/backoff ─► spool/ on failure    │
                                   └────────────────────┬───────────────────┘
                                   ┌────────────────────▼───────────────────┐
                                   │ Heartbeat thread (every 60 s)           │
                                   │   POST heartbeat; on success flush()    │
                                   └─────────────────────────────────────────┘
```

**Lifecycle of a violation** (`engine.py`):

1. ByteTrack (`model.track(persist=True)`) assigns stable track IDs. Each track keeps a
   bounded history of normalized centroid and bottom-centre positions.
2. Rules run per track. When one fires, `(track_id, type)` is claimed, so one vehicle
   produces at most one event per violation type. The evidence image is rendered from
   that frame: the full frame with the vehicle boxed, compressed to stay under 4 MB.
3. While the violation is pending, the vehicle crop is OCR'd every processed frame.
   Readings are normalized to Indian plate format and voted per track: the plate with the
   highest summed confidence wins. OCR only runs for tracks with a pending violation.
4. The event is emitted when the vote is ready (`TVDS_OCR_MIN_VOTES` agreeing reads, or
   one read with confidence >= 0.9), after `TVDS_PLATE_WAIT_FRAMES`, or when the track
   is lost. A violation with no readable plate is dropped and logged, because the API
   requires a plate.
5. A per-`(plate, type)` cooldown (`TVDS_PLATE_COOLDOWN_S`) suppresses a re-report when
   the tracker loses a vehicle and picks it up again under a new ID.

**Confidence.** `confidence = min(detection_confidence, ocr_confidence)`. An event is
only as trustworthy as its weakest link, and `min` keeps the score on the same scale as
its inputs, where a product would under-report (0.9 × 0.9 = 0.81). Detection confidence
is the track's mean YOLO confidence for wrong-side, the crossing frame's YOLO confidence
for red-light, and the helmet model's mean `no_helmet` confidence for helmet. Both
inputs are included in `metadata`.

**Plate normalization** (`ocr.py`). Strip non-alphanumerics and uppercase, then try every
layout of `^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$` that fits the length. Characters are
repaired by position (`O↔0`, `I↔1`, `S↔5`, `B↔8`, `Z↔2`) and the layout needing the fewest
repairs wins. The state code must be a known Indian state/UT code, which rejects noise
like `12345678 → IZ345678`. Two-row plates are handled by joining OCR fragments in
reading order.

### Rules

* **Wrong side**: the displacement of the track's centroid over its history, projected
  onto the expected direction of the lane containing the vehicle. It needs
  `TVDS_WRONG_SIDE_MIN_FRAMES` observations and at least
  `TVDS_WRONG_SIDE_MIN_DISPLACEMENT` (fraction of the frame) *against* the flow, so jitter
  and parked vehicles never trigger it. Unlike the legacy script, this uses tracker IDs,
  so it works before (and without) a plate read.
* **Red light**: the segment between a track's previous and current bottom-centre points
  intersects the stop line, moving in the stop line's `direction`, while the signal
  provider reports `RED`. `TVDS_SIGNAL` takes a static state (`red`/`green`/`yellow`) or a
  fixed-time plan (`cycle:red=30,green=25,yellow=5,offset=0`, phases RED → GREEN →
  YELLOW, aligned to Unix time minus offset). A real controller integration can pass any
  `Callable[[float], SignalState]` to `RedLightRule`.
* **Helmet**: the motorcycle box is extended upwards to include the riders' heads and
  passed to the helmet model. The violation class (`TVDS_HELMET_VIOLATION_CLASSES`,
  matched case- and separator-insensitively, so `Without Helmet` matches
  `without_helmet`) must be seen on `TVDS_HELMET_MIN_FRAMES` frames of the same track. At
  startup the model's class names are checked against the configured classes.

## Configuration

Settings come from environment variables (a `.env` file in the working directory is
loaded automatically, or use `--env-file`). CLI flags override them. Geometry uses
**normalized** coordinates: `(0,0)` is top-left, `(1,1)` is bottom-right.

| Variable | Default | CLI flag | Description |
| --- | --- | --- | --- |
| `TVDS_API_URL` | (required) | `--api-url` | Platform base URL, e.g. `https://<app>.vercel.app` |
| `TVDS_CAMERA_KEY` | (required) | `--camera-key` | Camera API key (`tvds_live_...`), sent as `Authorization: Bearer` |
| `TVDS_SOURCE` | `0` | `--source` | Video file, `rtsp://`/`http(s)://` URL, or webcam index |
| `TVDS_MODEL_PATH` | `yolov8n.pt` | `--model` | YOLOv8 vehicle weights (COCO classes car/motorcycle/bus/truck) |
| `TVDS_TRACKER` | `bytetrack.yaml` | | Ultralytics tracker config |
| `TVDS_DEVICE` | auto | `--device` | Inference device (`cpu`, `cuda:0`, `mps`) |
| `TVDS_CONF` | `0.4` | `--conf` | Vehicle detection confidence threshold |
| `TVDS_FRAME_SKIP` | `0` | `--frame-skip` | Skip N frames between processed frames |
| `TVDS_SHOW` | `false` | `--show` | Preview window (needs GUI OpenCV) |
| `TVDS_OUTPUT` | (none) | `--output` | Write the annotated video (mp4) |
| `TVDS_LANES` | split at 0.5, left `up`, right `down` | | `off`, `{"split_x":0.5,"left":"up","right":"down"}`, a list of `{"name","polygon":[[x,y],...],"direction"}`, or a path to a JSON file |
| `TVDS_WRONG_SIDE_MIN_FRAMES` | `8` | | Minimum track length before judging direction |
| `TVDS_WRONG_SIDE_MIN_DISPLACEMENT` | `0.08` | | Minimum movement against the flow (fraction of frame) |
| `HELMET_MODEL_PATH` / `TVDS_HELMET_MODEL_PATH` | (none, rule disabled) | `--helmet-model` | Trained helmet detection model |
| `TVDS_HELMET_VIOLATION_CLASSES` | `no_helmet,without_helmet` | | Helmet-model class name(s) meaning "no helmet" |
| `TVDS_HELMET_CONF` | `0.5` | | Helmet model confidence threshold |
| `TVDS_HELMET_MIN_FRAMES` | `3` | | Frames of agreement before reporting |
| `TVDS_STOP_LINE` | (none) | | `{"line":[[x1,y1],[x2,y2]],"direction":"up"}` (JSON or file path) |
| `TVDS_SIGNAL` | (none) | | `red` / `green` / `yellow` / `cycle:red=30,green=25,yellow=5[,offset=0]` |
| `TVDS_OCR_GPU` | `false` | | Run EasyOCR on GPU |
| `TVDS_OCR_MIN_CONF` | `0.3` | | Ignore OCR candidates below this confidence |
| `TVDS_OCR_MIN_VOTES` | `2` | | Agreeing reads needed before emitting early |
| `TVDS_OCR_MODEL_DIR` | EasyOCR default | | Where EasyOCR models are stored |
| `TVDS_PLATE_WAIT_FRAMES` | `45` | | Max processed frames to wait for a plate after a violation |
| `TVDS_PLATE_COOLDOWN_S` | `300` | | Suppress the same plate + violation type for this long |
| `TVDS_TRACK_MAX_MISSING` | `30` | | Processed frames before a vanished track is closed |
| `TVDS_SPOOL_DIR` | `spool` | `--spool-dir` | Offline queue directory |
| `TVDS_MAX_SPOOL_FILES` | `5000` | | Oldest spooled events are discarded beyond this |
| `TVDS_REQUEST_TIMEOUT` | `10` | | HTTP timeout (seconds) |
| `TVDS_MAX_RETRIES` | `4` | | Retries for 5xx / 429 / network errors |
| `TVDS_BACKOFF_BASE` / `TVDS_BACKOFF_MAX` | `1` / `30` | | Exponential backoff (seconds, with jitter) |
| `HEARTBEAT_INTERVAL` / `TVDS_HEARTBEAT_INTERVAL` | `60` | | Seconds between heartbeats during `run` |
| `TVDS_LOG_LEVEL` | `INFO` | `--log-level` | `DEBUG`, `INFO`, `WARNING`, `ERROR` |

Configure lanes for every real camera. The default assumes a camera looking along the
road with keep-left traffic: the left half moves away from the camera (`up`) and the
right half moves towards it (`down`).

## Cloud API contract

`POST {TVDS_API_URL}/api/v1/ingest/violations`, `multipart/form-data`, Bearer auth:

| Field | Value |
| --- | --- |
| `plate_number` | Normalized plate, uppercase alphanumeric |
| `violation_type` | `NO_HELMET` \| `WRONG_SIDE` \| `RED_LIGHT` \| `TRIPLE_RIDING` \| `OVERSPEEDING` \| `NO_SEATBELT` |
| `confidence` | `min(detection, ocr)`, 0..1 |
| `detected_at` | ISO-8601 with timezone (UTC), e.g. `2026-11-28T10:30:00.000+00:00` |
| `vehicle_class` | `car` \| `motorcycle` \| `bus` \| `truck` (omitted if unknown) |
| `metadata` | JSON: `event_id`, `track_id`, `bbox`, `detection_confidence`, `ocr_confidence`, `ocr_votes`, `confidence_method`, `rule`, `detector_version` |
| `image` | Evidence JPEG (`image/jpeg`, kept under 4 MB) |

| Response | Edge behaviour |
| --- | --- |
| `201` | Delivered |
| `200 {"duplicate": true}` | Server-side duplicate; treated as delivered, not spooled |
| `401` / `403` | Error logged ("check `TVDS_CAMERA_KEY`"), not retried, not spooled |
| `422` / other 4xx | Logged with the server's `issues`, dropped, not spooled |
| `429` | Retried, waiting for `Retry-After` (seconds or HTTP date, capped at 300 s) |
| `5xx` / network error | Retried with exponential backoff, then spooled to disk |

`POST {TVDS_API_URL}/api/v1/ingest/heartbeat` with
`{"version", "uptime_s", "frames_processed", "fps", "queue_size"}` is sent every
`HEARTBEAT_INTERVAL` seconds from a background thread during `run`, and once by
`tvds-edge heartbeat`.

**Offline spool.** Each undeliverable event is written as `<timestamp>_<event_id>.json`
plus `.jpg`. The JSON is written atomically and is the commit marker. The heartbeat
thread flushes the spool (oldest first) after every successful heartbeat, and
`tvds-edge flush` does it on demand. A flush stops at the first transient failure, and
on `401` it keeps the remaining files so a fixed key can deliver them later. The
original `event_id` survives in `metadata`, so the platform can recognise replays.

## Docker

```bash
docker build -t tvds-edge .
docker run --rm --env-file .env -v tvds-data:/data tvds-edge run --source rtsp://...
docker run --rm --env-file .env tvds-edge simulate --count 20
```

The image is `python:3.11-slim` with CPU-only torch and headless OpenCV. `yolov8n.pt` and
the EasyOCR English models are baked in, so the box starts without internet access.
Spooled events live in the `/data` volume. Mount a helmet model and set
`HELMET_MODEL_PATH` to enable helmet detection. Note: `--env-file` passes values
verbatim, so write JSON values such as `TVDS_LANES` unquoted.

## Development

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt && pip install -e .
ruff check . && ruff format --check .
pytest
```

The test suite does **not** need torch, ultralytics, easyocr or OpenCV. ML imports are
lazy, and the engine and pipeline are exercised with fake detectors, a fake OCR reader
and a fake `cv2`. HTTP is mocked with `responses`.

```
src/tvds_edge/
  cli.py          argparse entry point (run / simulate / flush / heartbeat)
  config.py       typed Settings from env + CLI overrides, lane / stop-line parsing
  detection.py    YOLOv8 + ByteTrack wrapper, Detection dataclass
  tracking.py     per-track history (normalized positions, class votes)
  engine.py       rules → pending violations → OCR voting → events (no I/O)
  rules/          wrong_side.py, red_light.py, helmet.py, geometry.py
  ocr.py          EasyOCR reader, preprocessing, plate normalization + voting
  events.py       ViolationEvent, confidence policy, de-duplication
  evidence.py     evidence rendering, size-bounded JPEG encoding
  annotate.py     overlay for the preview window / output video
  client.py       API client: retries, backoff, Retry-After, spool + flush, heartbeat
  pipeline.py     video loop, dispatcher thread, heartbeat thread, reconnects
  simulate.py     synthetic violations for demos
```

## Known limitations

* OCR runs on the whole vehicle crop. A dedicated plate detector would improve
  plate reads at distance and is the natural next step.
* `TRIPLE_RIDING`, `OVERSPEEDING` and `NO_SEATBELT` are accepted by the API and produced
  by `simulate`, but there is no detector for them yet. Overspeeding needs camera
  calibration (pixels to metres).
* `BH`-series (Bharat) plates use a different format and are not recognised.

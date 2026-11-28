# Headless edge image for `tvds-edge run` (CPU inference).
#   docker build -t tvds-edge .
#   docker run --rm --env-file .env -v tvds-data:/data tvds-edge run --source rtsp://...
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# libglib2.0-0 / libgl1 are runtime libraries OpenCV links against.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libglib2.0-0 libgl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# CPU-only torch first, so ultralytics/easyocr do not pull the multi-GB CUDA build.
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision

COPY requirements.txt .
# ultralytics depends on the GUI build of OpenCV; swap it for the headless one.
RUN pip install -r requirements.txt \
    && pip uninstall -y opencv-python opencv-python-headless \
    && pip install --no-deps "opencv-python-headless>=4.8"

# Bake the models into the image so the box works without internet on first start.
RUN mkdir -p /models/easyocr \
    && cd /models \
    && python -c "from ultralytics import YOLO; YOLO('yolov8n.pt')" \
    && python -c "import easyocr; easyocr.Reader(['en'], gpu=False, model_storage_directory='/models/easyocr', verbose=False)"

COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-deps .

RUN useradd --create-home --uid 10001 tvds \
    && mkdir -p /data/spool /data/output \
    && chown -R tvds:tvds /data /models
USER tvds

ENV TVDS_MODEL_PATH=/models/yolov8n.pt \
    TVDS_OCR_MODEL_DIR=/models/easyocr \
    TVDS_SPOOL_DIR=/data/spool \
    YOLO_CONFIG_DIR=/home/tvds/.config/Ultralytics

VOLUME ["/data"]
ENTRYPOINT ["tvds-edge"]
CMD ["run"]

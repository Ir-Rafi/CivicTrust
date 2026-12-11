FROM python:3.12-slim

WORKDIR /app
ENV OPENCV_IO_MAX_IMAGE_PIXELS=16000000

RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 libgl1 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY scripts ./scripts

# Bake pinned MIT privacy models into the image at build time.
RUN python scripts/download_models.py

EXPOSE 8001

# At container startup, verify/fetch optional YOLOX weights if ROAD_DAMAGE_MODEL_URL +
# ROAD_DAMAGE_MODEL_SHA256 are configured in Render/Cloud Run, then start FastAPI on $PORT.
CMD ["sh", "-c", "python scripts/download_models.py && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8001}"]

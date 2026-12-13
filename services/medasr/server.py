"""
Loopback-only local MedASR speech-to-text service for F2R Windows demo.
Loads Google's official `google/medasr` model from local Hugging Face cache
and binds strictly to 127.0.0.1 so patient/demo audio never leaves this device.
"""

from contextlib import asynccontextmanager
import io
import os
import re
import time
from typing import Optional

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
import numpy as np
from scipy.signal import resample_poly
import soundfile as sf
import torch
from transformers import AutoModelForCTC, AutoProcessor
import uvicorn

MODEL_ID = "google/medasr"
TARGET_SAMPLE_RATE = 16000
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MiB guard for single voice note
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = int(os.environ.get("MEDASR_PORT", "8765"))

_processor: Optional[AutoProcessor] = None
_model: Optional[AutoModelForCTC] = None
_load_error: Optional[str] = None
_device: str = "cpu"


def clean_medasr_transcript(raw_text: str) -> str:
    """Normalizes MedASR special/punctuation tokens without altering clinical words."""
    text = raw_text
    for token in ("</s>", "<s>", "<epsilon>", "<pad>", "<unk>"):
        text = text.replace(token, " ")

    replacements = {
        "{period}": ".",
        "{comma}": ",",
        "{colon}": ":",
        "{semicolon}": ";",
        "{question mark}": "?",
        "{exclamation mark}": "!",
        "{exclamation point}": "!",
        "{hyphen}": "-",
        "{new paragraph}": " ",
        "{newline}": " ",
    }
    for marker, replacement in replacements.items():
        text = re.sub(re.escape(marker), replacement, text, flags=re.IGNORECASE)

    text = re.sub(r"\s+([.,:;?!])", r"\1", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _ensure_mono_16k(audio: np.ndarray, sample_rate: int) -> np.ndarray:
    if audio.ndim > 1:
        audio = np.mean(audio, axis=1)
    audio = audio.astype(np.float32, copy=False)

    if sample_rate != TARGET_SAMPLE_RATE and sample_rate > 0:
        gcd = int(np.gcd(TARGET_SAMPLE_RATE, sample_rate))
        up = TARGET_SAMPLE_RATE // gcd
        down = sample_rate // gcd
        audio = resample_poly(audio, up, down).astype(np.float32, copy=False)

    return audio


def load_medasr_model() -> None:
    global _processor, _model, _load_error, _device
    if _model is not None and _processor is not None:
        return

    local_only = os.environ.get("MEDASR_LOCAL_FILES_ONLY", "1") != "0"
    try:
        os.environ.setdefault("HF_HUB_OFFLINE", "1" if local_only else "0")
        _processor = AutoProcessor.from_pretrained(MODEL_ID, local_files_only=local_only)
        _model = AutoModelForCTC.from_pretrained(MODEL_ID, local_files_only=local_only)
        _device = "cuda" if torch.cuda.is_available() else "cpu"
        _model.to(_device)
        _model.eval()
        _load_error = None
    except Exception as exc:  # noqa: BLE001
        _load_error = str(exc)
        raise


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        load_medasr_model()
    except Exception:
        # Keep server alive so /health and /transcribe return an explicit error
        pass
    yield


app = FastAPI(title="F2R Local MedASR Service", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    ready = _model is not None and _processor is not None and _load_error is None
    return {
        "status": "ready" if ready else "error",
        "model": MODEL_ID,
        "device": _device,
        "sample_rate": TARGET_SAMPLE_RATE,
        "error": _load_error,
    }


@app.post("/transcribe")
async def transcribe(file: UploadFile = File(...)):
    if _model is None or _processor is None:
        detail = _load_error or "MedASR model is not loaded yet."
        raise HTTPException(status_code=503, detail=detail)

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty audio payload.")
    if len(raw_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio payload exceeds 25 MiB limit.")

    try:
        audio, sample_rate = sf.read(io.BytesIO(raw_bytes), dtype="float32", always_2d=False)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"Unsupported audio format: {exc}") from exc

    mono_16k = _ensure_mono_16k(np.asarray(audio), int(sample_rate))
    if mono_16k.size == 0:
        raise HTTPException(status_code=400, detail="Decoded audio contains no samples.")

    duration_sec = round(float(mono_16k.size) / TARGET_SAMPLE_RATE, 2)
    start = time.perf_counter()

    try:
        inputs = _processor(
            mono_16k,
            sampling_rate=TARGET_SAMPLE_RATE,
            return_tensors="pt",
        )
        inputs = {k: v.to(_device) for k, v in inputs.items()}
        with torch.inference_mode():
            outputs = _model.generate(**inputs)
        raw_text = _processor.batch_decode(outputs, skip_special_tokens=True)[0]
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"MedASR inference failed: {exc}") from exc

    latency_ms = round((time.perf_counter() - start) * 1000)
    text = clean_medasr_transcript(raw_text)

    return {
        "text": text,
        "rawText": raw_text,
        "model": MODEL_ID,
        "latencyMs": latency_ms,
        "durationSec": duration_sec,
    }


if __name__ == "__main__":
    uvicorn.run(app, host=DEFAULT_HOST, port=DEFAULT_PORT)

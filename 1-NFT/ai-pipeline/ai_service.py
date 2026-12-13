r"""Persistent local worker for SentientNodes artwork generation.

Run manually with:
    .venv\Scripts\python -m uvicorn ai_service:app --host 127.0.0.1 --port 8001

The platform starts this worker automatically when its dependencies are present.
It binds only to localhost and accepts output directories only below
platform/data/jobs, so it cannot be used to write elsewhere on the computer.
"""

import asyncio
import pathlib
from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

import generate_nft

APP_ROOT = pathlib.Path(__file__).resolve().parent.parent
JOBS_ROOT = (APP_ROOT / "platform" / "data" / "jobs").resolve()
MODEL = None
MODEL_LOCK = asyncio.Lock()

app = FastAPI(title="SentientNodes local AI worker", docs_url=None, redoc_url=None)


class GenerateRequest(BaseModel):
    jobId: str = Field(pattern=r"^[a-z0-9]{6,40}$")
    name: str = Field(min_length=1, max_length=60)
    nodeClass: Literal["Oracle", "Sentinel", "Scholar", "Architect"]
    coreColor: str = Field(min_length=2, max_length=25, pattern=r"^[A-Za-z][A-Za-z ]+$")
    level: Literal[1, 2, 3]
    achievement: str = Field(min_length=1, max_length=80)
    seed: int = Field(ge=0, le=2_147_483_647)
    outputDir: str


def safe_output_directory(value: str) -> pathlib.Path:
    target = pathlib.Path(value).resolve()
    if target.parent != JOBS_ROOT:
        raise HTTPException(status_code=400, detail="outputDir must be a direct platform job directory")
    return target


@app.get("/health")
async def health():
    return {"ok": True, "modelLoaded": MODEL is not None, "model": generate_nft.MODEL_ID}


@app.post("/generate")
async def generate(request: GenerateRequest):
    global MODEL
    out_dir = safe_output_directory(request.outputDir)
    # SD-Turbo needs exclusive use of this GPU/CPU process. Holding the lock also
    # preserves deterministic, non-overlapping writes to each job directory.
    async with MODEL_LOCK:
        if MODEL is None:
            MODEL = await asyncio.to_thread(generate_nft.load_pipeline)
        try:
            result = await asyncio.to_thread(
                generate_nft.generate_artwork,
                request.jobId, request.name, request.nodeClass, request.coreColor,
                request.level, request.achievement, request.seed, out_dir,
                "Artificial Intelligence", 4, 384, MODEL,
            )
        except Exception as error:
            raise HTTPException(status_code=500, detail=str(error)) from error
    return {"ok": True, "result": result}

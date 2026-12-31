"""FastAPI server for the Handwritten Chess Scoresheet Scanner."""

from __future__ import annotations

import base64
import os
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from autocorrect import autocorrect_moves, build_pgn
from lichess_service import build_analysis_url, import_game_to_lichess, import_pgn_to_study
from ocr_service import scan_scoresheet

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="Chess Scoresheet Scanner")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class ValidateRequest(BaseModel):
    raw_text: str
    white: str = "White"
    black: str = "Black"
    event: str = "Handwritten Game"
    date: str = "????.??.??"
    result: str = "*"


class LichessImportRequest(BaseModel):
    pgn: str
    token: Optional[str] = None
    study_id: Optional[str] = None
    chapter_name: Optional[str] = None


@app.get("/")
def index() -> FileResponse:
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/api/health")
def health() -> dict:
    return {
        "ok": True,
        "has_gemini_key": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
        "has_openai_key": bool(os.environ.get("OPENAI_API_KEY", "").strip()),
        "has_lichess_token": bool(os.environ.get("LICHESS_API_TOKEN", "").strip()),
    }


@app.post("/api/validate")
def validate_moves(req: ValidateRequest) -> dict:
    result_data = autocorrect_moves(req.raw_text)
    sans = [m["san"] for m in result_data["moves"]]
    chosen_result = req.result.strip() if req.result.strip() and req.result.strip() != "*" else result_data["detected_result"]
    pgn = build_pgn(
        sans,
        white=req.white.strip() or "White",
        black=req.black.strip() or "Black",
        event=req.event.strip() or "Handwritten Game",
        date=req.date.strip() or "????.??.??",
        result=chosen_result or "*",
    )
    result_data["pgn"] = pgn
    result_data["analysis_url"] = build_analysis_url(sans)
    return result_data


class ScanRequest(BaseModel):
    image_base64: str
    provider: Optional[str] = None
    api_key: Optional[str] = None
    model: Optional[str] = None


@app.post("/api/scan")
def scan_image(req: ScanRequest) -> dict:
    raw_b64 = req.image_base64.strip()
    if "," in raw_b64 and raw_b64.startswith("data:"):
        raw_b64 = raw_b64.split(",", 1)[1]
    try:
        image_bytes = base64.b64decode(raw_b64)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 image data.") from exc

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")

    try:
        ocr_out = scan_scoresheet(
            image_bytes,
            provider=req.provider,
            api_key=req.api_key,
            model=req.model,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Vision OCR error: {exc}") from exc

    validated = autocorrect_moves(ocr_out["moves_text"])
    sans = [m["san"] for m in validated["moves"]]
    chosen_result = ocr_out.get("result") or validated["detected_result"] or "*"
    pgn = build_pgn(
        sans,
        white=ocr_out.get("white") or "White",
        black=ocr_out.get("black") or "Black",
        event=ocr_out.get("event") or "Handwritten Game",
        date=ocr_out.get("date") or "????.??.??",
        result=chosen_result,
    )
    validated["pgn"] = pgn
    validated["analysis_url"] = build_analysis_url(sans)
    validated["ocr"] = ocr_out
    return validated


@app.post("/api/lichess/import")
def lichess_import(req: LichessImportRequest) -> dict:
    if not req.pgn.strip():
        raise HTTPException(status_code=400, detail="PGN cannot be empty.")
    try:
        if req.study_id and req.study_id.strip():
            return import_pgn_to_study(
                pgn=req.pgn,
                study_id=req.study_id,
                token=req.token,
                chapter_name=req.chapter_name,
            )
        return import_game_to_lichess(pgn=req.pgn, token=req.token)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Lichess request failed: {exc}") from exc


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=False)

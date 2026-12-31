"""Vision OCR service for extracting handwritten chess scoresheets."""

from __future__ import annotations

import base64
import io
import json
import os
import re
from typing import Any, Dict, Optional

import httpx
from PIL import Image, ImageOps

SCORESHEET_PROMPT = """You are reading a photo of a handwritten chess scoresheet.
Carefully transcribe every move in order (White then Black for each move number).

Rules:
1. Scoresheets typically have move numbers 1, 2, 3... with a White column and a Black column (sometimes wrapped across multiple side-by-side columns). Read in strict move-number order.
2. If a move is crossed out and rewritten, transcribe ONLY the final intended move.
3. Preserve standard algebraic notation as best you can (e.g. e4, Nf3, Bb5, O-O, O-O-O, exd5, Qxf7#, e8=Q). If a character is ambiguous, give your best reading (our chess rules engine will auto-correct small handwriting ambiguities).
4. Also extract header fields if visible (White player, Black player, Event/Tournament, Date, Result like 1-0, 0-1, 1/2-1/2).

Return ONLY valid JSON with this exact schema (no markdown fences):
{
  "moves_text": "1. e4 e5 2. Nf3 Nc6 ...",
  "white": "Player name or empty string",
  "black": "Player name or empty string",
  "event": "Event name or empty string",
  "date": "YYYY.MM.DD or empty string",
  "result": "1-0, 0-1, 1/2-1/2, or *",
  "notes": "Brief note if any part of the sheet was illegible or cut off"
}"""


def prepare_image_bytes(image_bytes: bytes, max_dim: int = 2048) -> tuple[bytes, str]:
    """Fix EXIF orientation and resize large phone photos to keep Vision OCR fast and sharp."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        if max(img.size) > max_dim:
            img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        img.save(out, format="JPEG", quality=90)
        return out.getvalue(), "image/jpeg"


def _extract_json_payload(text: str) -> Dict[str, Any]:
    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    else:
        brace_match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(0)
    data = json.loads(cleaned)
    return {
        "moves_text": str(data.get("moves_text", "")).strip(),
        "white": str(data.get("white", "")).strip(),
        "black": str(data.get("black", "")).strip(),
        "event": str(data.get("event", "")).strip(),
        "date": str(data.get("date", "")).strip(),
        "result": str(data.get("result", "*")).strip() or "*",
        "notes": str(data.get("notes", "")).strip(),
    }


def scan_scoresheet_gemini(
    image_bytes: bytes,
    api_key: str,
    model: str = "gemini-2.5-flash",
) -> Dict[str, Any]:
    """Call Gemini Vision API using google-genai SDK."""
    from google import genai
    from google.genai import types

    jpeg_bytes, mime_type = prepare_image_bytes(image_bytes)
    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=model,
        contents=[
            types.Part.from_bytes(data=jpeg_bytes, mime_type=mime_type),
            SCORESHEET_PROMPT,
        ],
        config=types.GenerateContentConfig(
            temperature=0.1,
            response_mime_type="application/json",
        ),
    )
    raw_text = response.text or ""
    return _extract_json_payload(raw_text)


def scan_scoresheet_openai(
    image_bytes: bytes,
    api_key: str,
    model: str = "gpt-4o-mini",
) -> Dict[str, Any]:
    """Call OpenAI Vision Chat Completions endpoint."""
    jpeg_bytes, mime_type = prepare_image_bytes(image_bytes)
    b64 = base64.b64encode(jpeg_bytes).decode("ascii")
    payload = {
        "model": model,
        "temperature": 0.1,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": SCORESHEET_PROMPT},
                    {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{b64}"}},
                ],
            }
        ],
    }
    with httpx.Client(timeout=60.0) as client:
        resp = client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
    return _extract_json_payload(content)


def scan_scoresheet(
    image_bytes: bytes,
    provider: Optional[str] = None,
    api_key: Optional[str] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    """Transcribe a handwritten scoresheet image using the configured Vision AI provider."""
    chosen_provider = (provider or "").strip().lower()
    gemini_key = (api_key if chosen_provider in ("", "gemini") else None) or os.environ.get("GEMINI_API_KEY", "").strip()
    openai_key = (api_key if chosen_provider == "openai" else None) or os.environ.get("OPENAI_API_KEY", "").strip()

    if not chosen_provider:
        if gemini_key:
            chosen_provider = "gemini"
        elif openai_key:
            chosen_provider = "openai"
        else:
            chosen_provider = "gemini"

    if chosen_provider == "gemini":
        if not gemini_key:
            raise ValueError(
                "No Gemini API key found. Add your key in Settings (gear icon) or set GEMINI_API_KEY, "
                "or use 'Try Sample Scoresheet' / 'Paste Moves' to test auto-correct immediately."
            )
        return scan_scoresheet_gemini(image_bytes, gemini_key, model=model or "gemini-2.5-flash")

    if chosen_provider == "openai":
        if not openai_key:
            raise ValueError(
                "No OpenAI API key found. Add your key in Settings (gear icon) or set OPENAI_API_KEY."
            )
        return scan_scoresheet_openai(image_bytes, openai_key, model=model or "gpt-4o-mini")

    raise ValueError(f"Unsupported OCR provider: {chosen_provider}")

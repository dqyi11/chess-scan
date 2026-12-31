"""Lichess API integration for importing PGN games and building replay URLs."""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx

LICHESS_IMPORT_URL = "https://lichess.org/api/import"


def build_analysis_url(sans: List[str]) -> str:
    """Build a direct Lichess analysis board URL without uploading a game."""
    if not sans:
        return "https://lichess.org/analysis"
    parts: List[str] = []
    for idx, san in enumerate(sans):
        if idx % 2 == 0:
            parts.append(f"{idx // 2 + 1}.{san}")
        else:
            parts.append(san)
    encoded = quote("_".join(parts), safe="._+#=")
    return f"https://lichess.org/analysis/pgn/{encoded}"


def import_game_to_lichess(pgn: str, token: Optional[str] = None) -> Dict[str, Any]:
    """POST a PGN to Lichess /api/import and return {id, url}."""
    effective_token = (token or os.environ.get("LICHESS_API_TOKEN", "")).strip()
    headers: Dict[str, str] = {"Accept": "application/json"}
    if effective_token:
        headers["Authorization"] = f"Bearer {effective_token}"

    with httpx.Client(timeout=20.0) as client:
        resp = client.post(LICHESS_IMPORT_URL, headers=headers, data={"pgn": pgn})
        if resp.status_code >= 400:
            detail = resp.text.strip() or f"HTTP {resp.status_code}"
            raise ValueError(f"Lichess import failed ({resp.status_code}): {detail}")
        data = resp.json()
        return {
            "id": data.get("id", ""),
            "url": data.get("url", ""),
        }


def import_pgn_to_study(
    pgn: str,
    study_id: str,
    token: Optional[str] = None,
    chapter_name: Optional[str] = None,
) -> Dict[str, Any]:
    """POST a PGN as a new chapter inside a Lichess Study (requires OAuth2 token)."""
    effective_token = (token or os.environ.get("LICHESS_API_TOKEN", "")).strip()
    if not effective_token:
        raise ValueError("Saving to a Lichess Study requires a Lichess Personal Access Token (study:write scope).")
    clean_study_id = study_id.strip().rstrip("/").split("/")[-1]
    if not clean_study_id:
        raise ValueError("Please provide a valid Lichess Study ID (e.g. from lichess.org/study/<ID>).")

    url = f"https://lichess.org/api/study/{clean_study_id}/import-pgn"
    payload: Dict[str, str] = {"pgn": pgn}
    if chapter_name and chapter_name.strip():
        payload["name"] = chapter_name.strip()

    with httpx.Client(timeout=20.0) as client:
        resp = client.post(
            url,
            headers={
                "Authorization": f"Bearer {effective_token}",
                "Accept": "application/json",
            },
            data=payload,
        )
        if resp.status_code >= 400:
            detail = resp.text.strip() or f"HTTP {resp.status_code}"
            raise ValueError(f"Lichess Study import failed ({resp.status_code}): {detail}")
        data = resp.json()
        chapters = data.get("chapters") or []
        last_chapter_id = chapters[-1].get("id") if chapters else ""
        study_url = f"https://lichess.org/study/{clean_study_id}"
        if last_chapter_id:
            study_url += f"/{last_chapter_id}"
        return {
            "study_id": clean_study_id,
            "url": study_url,
            "chapters_added": len(chapters),
        }

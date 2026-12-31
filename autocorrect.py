"""Handwritten chess notation parser and beam-search auto-corrector."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from chess_engine import Board

# Common visual handwriting confusion groups (symmetric pairs get low substitution cost)
CONFUSION_GROUPS = [
    ("c", "e"),
    ("b", "6", "h"),
    ("a", "d", "o"),
    ("1", "l", "i", "7", "I"),
    ("2", "z", "Z"),
    ("3", "5", "8"),
    ("4", "9", "A"),
    ("5", "s", "S"),
    ("6", "g", "G"),
    ("8", "B"),
    ("N", "W", "M", "H"),
    ("B", "R", "P", "D"),
    ("K", "R"),
    ("Q", "O", "D", "0"),
    ("f", "t"),
    ("x", "+", "*"),
    ("d", "b"),
    ("p", "q"),
]

CONFUSION_MAP: Dict[Tuple[str, str], float] = {}
for group in CONFUSION_GROUPS:
    for a in group:
        for b in group:
            if a != b:
                CONFUSION_MAP[(a, b)] = 0.35
                CONFUSION_MAP[(a.lower(), b.lower())] = 0.35


RESULT_TOKENS = {"1-0", "0-1", "1/2-1/2", "*"}


def strip_annotations(token: str) -> str:
    """Strip trailing annotations (!, ?, !?, ?!) and whitespace."""
    t = token.strip()
    while t and t[-1] in ("!", "?"):
        t = t[:-1]
    return t


def normalize_castling(token: str) -> Optional[str]:
    cleaned = token.upper().replace("0", "O").replace(" ", "")
    if cleaned in ("O-O", "OO"):
        return "O-O"
    if cleaned in ("O-O-O", "OOO"):
        return "O-O-O"
    return None


def canonicalize_san_shape(token: str) -> str:
    """Normalize common handwritten/OCR formatting quirks without altering the intended move."""
    t = strip_annotations(token)
    castling = normalize_castling(t)
    if castling:
        return castling

    # Normalize promotion like e8Q or e8(Q) -> e8=Q
    t = re.sub(r"([a-h][18])[\(/]?([qrnbQRNB])\)?$", lambda m: f"{m.group(1)}={m.group(2).upper()}", t)

    # Fix lowercase piece prefixes:
    # - n, r, q, k at start followed by [a-h1-8x] -> N, R, Q, K
    # - b at start followed by [a-hx] (e.g., bc4, bxf7, bd2) -> B (not b4!)
    if len(t) >= 2:
        first, second = t[0], t[1]
        if first in ("n", "r", "q", "k") and (second in "abcdefgh12345678x"):
            t = first.upper() + t[1:]
        elif first == "b" and (second in "abcdefghx"):
            t = "B" + t[1:]

    # Lowercase destination/file letters after piece letter (e.g. NE5 -> Ne5, BXf7 -> Bxf7)
    if len(t) >= 2 and t[0] in "NBRQK":
        rest = []
        for idx, ch in enumerate(t[1:], start=1):
            # Keep promotion piece uppercase after '='
            if idx >= 2 and t[idx - 1] == "=":
                rest.append(ch.upper())
            elif ch == "X":
                rest.append("x")
            elif ch in "ABCDEFGH":
                rest.append(ch.lower())
            else:
                rest.append(ch)
        t = t[0] + "".join(rest)

    return t


def weighted_edit_distance(src: str, dst: str) -> float:
    """Edit distance tailored to handwritten chess SAN OCR errors."""
    if src == dst:
        return 0.0

    # Handle castling variations specially
    if dst in ("O-O", "O-O-O"):
        norm = normalize_castling(src)
        if norm == dst:
            return 0.05
        if norm is not None:
            return 1.2

    n, m = len(src), len(dst)
    dp = [[0.0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        ch = src[i - 1]
        cost = 0.15 if ch in ("x", "+", "#") else 0.85
        dp[i][0] = dp[i - 1][0] + cost
    for j in range(1, m + 1):
        ch = dst[j - 1]
        cost = 0.15 if ch in ("x", "+", "#", "=") else 0.85
        dp[0][j] = dp[0][j - 1] + cost

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            a, b = src[i - 1], dst[j - 1]
            if a == b:
                sub = 0.0
            elif a.lower() == b.lower():
                sub = 0.08
            elif (a, b) in CONFUSION_MAP:
                sub = CONFUSION_MAP[(a, b)]
            else:
                sub = 1.0

            del_cost = 0.15 if a in ("x", "+", "#") else 0.85
            ins_cost = 0.15 if b in ("x", "+", "#", "=") else 0.85
            dp[i][j] = min(
                dp[i - 1][j] + del_cost,
                dp[i][j - 1] + ins_cost,
                dp[i - 1][j - 1] + sub,
            )

    return dp[n][m]


def score_move_against_san(raw_token: str, legal_san: str) -> Tuple[float, str]:
    """Return (cost, match_kind) between a raw scanned token and a legal SAN move."""
    raw_stripped = strip_annotations(raw_token)
    if raw_stripped == legal_san:
        return 0.0, "exact"

    # Exact match ignoring check/mate symbols (+, #)
    if raw_stripped.rstrip("+#") == legal_san.rstrip("+#"):
        return 0.05, "normalized"

    canon = canonicalize_san_shape(raw_stripped)
    if canon == legal_san:
        return 0.06, "normalized"
    if canon.rstrip("+#") == legal_san.rstrip("+#"):
        return 0.08, "normalized"

    # Missing or extra 'x' capture marker on exact piece/square match
    if canon.replace("x", "").rstrip("+#") == legal_san.replace("x", "").rstrip("+#"):
        return 0.12, "normalized"

    # Visual / OCR weighted edit distance
    dist_raw = weighted_edit_distance(canon, legal_san)
    dist_no_check = weighted_edit_distance(canon.rstrip("+#"), legal_san.rstrip("+#")) + 0.05
    cost = min(dist_raw, dist_no_check)

    if cost <= 0.85:
        return cost, "corrected"
    if cost <= 1.55:
        return cost, "uncertain"
    return cost, "error"


def tokenize_movetext(raw_text: str) -> Tuple[List[str], Optional[str]]:
    """Extract move tokens and optional game result from raw scoresheet or PGN text."""
    # Remove PGN header tags [Tag "Value"] and {comments}
    cleaned = re.sub(r"\[[^\]]*\]", " ", raw_text)
    cleaned = re.sub(r"\{[^}]*\}", " ", cleaned)
    # Remove ; line comments
    cleaned = re.sub(r";[^\n]*", " ", cleaned)
    # Separate move numbers attached to moves like "1.e4" or "12...Nf6"
    cleaned = re.sub(r"(\d+)\.{1,3}", " ", cleaned)
    # Replace common separators
    cleaned = cleaned.replace(",", " ").replace("\t", " ")

    tokens: List[str] = []
    detected_result: Optional[str] = None
    for part in cleaned.split():
        p = part.strip()
        if not p:
            continue
        if p in RESULT_TOKENS:
            detected_result = p
            continue
        # Ignore standalone numbers like "1" or "12)"
        if re.fullmatch(r"\d+\)?", p):
            continue
        tokens.append(p)

    return tokens, detected_result


@dataclass
class BeamStep:
    ply: int
    move_number: int
    color: str
    raw: str
    san: str
    status: str  # exact | normalized | corrected | uncertain | error
    cost: float
    fen_before: str
    fen_after: str
    alternatives: List[Dict[str, object]]


@dataclass
class BeamState:
    board: Board
    total_cost: float
    steps: List[BeamStep]


def autocorrect_moves(
    raw_text: str,
    beam_width: int = 10,
    initial_fen: Optional[str] = None,
) -> Dict[str, object]:
    """Parse raw scanned moves and auto-correct handwriting/OCR errors using beam search."""
    tokens, detected_result = tokenize_movetext(raw_text)
    start_board = Board(initial_fen)

    if not tokens:
        return {
            "moves": [],
            "pgn": build_pgn([], result=detected_result or "*"),
            "final_fen": start_board.to_fen(),
            "detected_result": detected_result or "*",
            "summary": {
                "total": 0,
                "exact": 0,
                "normalized": 0,
                "corrected": 0,
                "uncertain": 0,
                "error": 0,
                "all_valid": True,
            },
        }

    beams: List[BeamState] = [BeamState(board=start_board, total_cost=0.0, steps=[])]

    for ply_idx, raw_tok in enumerate(tokens):
        next_beams: List[BeamState] = []

        for beam in beams:
            legal_map = beam.board.legal_san_map()
            if not legal_map:
                # Game already ended (checkmate/stalemate)
                continue

            fen_before = beam.board.to_fen()
            scored: List[Tuple[float, str, str, Board]] = []
            for san, (_, next_board) in legal_map.items():
                cost, status = score_move_against_san(raw_tok, san)
                scored.append((cost, status, san, next_board))

            scored.sort(key=lambda item: (item[0], item[2]))
            best_cost = scored[0][0]

            # Build top alternatives for UI one-tap picker
            alternatives = [
                {"san": s_san, "cost": round(s_cost, 2), "status": s_status}
                for s_cost, s_status, s_san, _ in scored[:6]
            ]

            # Keep multiple plausible branches when scores are close or uncertain
            branch_window = 0.65 if best_cost <= 1.2 else 0.9
            kept = 0
            for s_cost, s_status, s_san, next_board in scored:
                if s_cost > best_cost + branch_window and kept >= 1:
                    break
                if kept >= 4:
                    break

                move_num = beam.board.fullmove_number
                color = "White" if beam.board.turn == "w" else "Black"
                step = BeamStep(
                    ply=ply_idx + 1,
                    move_number=move_num,
                    color=color,
                    raw=raw_tok,
                    san=s_san,
                    status=s_status,
                    cost=round(s_cost, 3),
                    fen_before=fen_before,
                    fen_after=next_board.to_fen(),
                    alternatives=alternatives,
                )
                next_beams.append(
                    BeamState(
                        board=next_board,
                        total_cost=beam.total_cost + s_cost,
                        steps=beam.steps + [step],
                    )
                )
                kept += 1

        if not next_beams:
            # No legal moves remain; stop extending
            break

        # Deduplicate beams reaching the same FEN, keeping lowest cost
        by_fen: Dict[str, BeamState] = {}
        for b in next_beams:
            f = b.board.to_fen()
            if f not in by_fen or b.total_cost < by_fen[f].total_cost:
                by_fen[f] = b

        beams = sorted(by_fen.values(), key=lambda b: b.total_cost)[:beam_width]

    best_beam = min(beams, key=lambda b: b.total_cost)
    steps_out = [
        {
            "ply": s.ply,
            "move_number": s.move_number,
            "color": s.color,
            "raw": s.raw,
            "san": s.san,
            "status": s.status,
            "cost": s.cost,
            "fen_before": s.fen_before,
            "fen_after": s.fen_after,
            "alternatives": s.alternatives,
        }
        for s in best_beam.steps
    ]

    counts = {"exact": 0, "normalized": 0, "corrected": 0, "uncertain": 0, "error": 0}
    for s in best_beam.steps:
        counts[s.status] = counts.get(s.status, 0) + 1

    # Also detect if extra tokens existed after checkmate/stalemate
    truncated = len(tokens) > len(best_beam.steps)

    pgn = build_pgn([s.san for s in best_beam.steps], result=detected_result or "*")

    return {
        "moves": steps_out,
        "pgn": pgn,
        "final_fen": best_beam.board.to_fen(),
        "detected_result": detected_result or "*",
        "truncated_tokens": tokens[len(best_beam.steps):] if truncated else [],
        "summary": {
            "total": len(best_beam.steps),
            **counts,
            "all_valid": counts["error"] == 0 and not truncated,
        },
    }


def build_pgn(
    sans: List[str],
    white: str = "White",
    black: str = "Black",
    event: str = "Handwritten Game",
    date: str = "????.??.??",
    result: str = "*",
) -> str:
    """Format a validated move list into a clean PGN string."""
    headers = [
        f'[Event "{event}"]',
        '[Site "Scanned Scoresheet"]',
        f'[Date "{date}"]',
        f'[White "{white}"]',
        f'[Black "{black}"]',
        f'[Result "{result}"]',
    ]
    move_parts: List[str] = []
    for idx, san in enumerate(sans):
        if idx % 2 == 0:
            move_parts.append(f"{idx // 2 + 1}. {san}")
        else:
            move_parts.append(san)
    move_parts.append(result)
    return "\n".join(headers) + "\n\n" + " ".join(move_parts)

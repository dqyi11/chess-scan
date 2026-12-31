"""Pure-Python chess rules engine for legal move generation, SAN formatting, FEN, and PGN."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

FILES = "abcdefgh"
RANKS = "12345678"
PIECE_CHARS = {"P", "N", "B", "R", "Q", "K"}

KNIGHT_DELTAS = [(-2, -1), (-2, 1), (-1, -2), (-1, 2), (1, -2), (1, 2), (2, -1), (2, 1)]
KING_DELTAS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
BISHOP_DIRS = [(-1, -1), (-1, 1), (1, -1), (1, 1)]
ROOK_DIRS = [(-1, 0), (1, 0), (0, -1), (0, 1)]
QUEEN_DIRS = BISHOP_DIRS + ROOK_DIRS


def sq_to_coords(sq: str) -> Tuple[int, int]:
    return FILES.index(sq[0]), int(sq[1]) - 1


def coords_to_sq(f: int, r: int) -> str:
    return f"{FILES[f]}{r + 1}"


def in_bounds(f: int, r: int) -> bool:
    return 0 <= f < 8 and 0 <= r < 8


@dataclass(frozen=True)
class Move:
    from_sq: Tuple[int, int]
    to_sq: Tuple[int, int]
    piece: str  # uppercase P, N, B, R, Q, K
    color: str  # 'w' or 'b'
    is_capture: bool = False
    promotion: Optional[str] = None  # uppercase Q, R, B, N
    is_en_passant: bool = False
    is_castling: Optional[str] = None  # 'K' or 'Q'


class Board:
    """Mutable chess board state supporting legal move generation, FEN, and SAN."""

    def __init__(self, fen: Optional[str] = None) -> None:
        self.grid: List[List[Optional[str]]] = [[None] * 8 for _ in range(8)]
        self.turn: str = "w"
        self.castling: str = "KQkq"
        self.ep_square: Optional[Tuple[int, int]] = None
        self.halfmove_clock: int = 0
        self.fullmove_number: int = 1
        if fen:
            self.load_fen(fen)
        else:
            self.load_fen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")

    def clone(self) -> "Board":
        b = Board.__new__(Board)
        b.grid = [row[:] for row in self.grid]
        b.turn = self.turn
        b.castling = self.castling
        b.ep_square = self.ep_square
        b.halfmove_clock = self.halfmove_clock
        b.fullmove_number = self.fullmove_number
        return b

    def load_fen(self, fen: str) -> None:
        parts = fen.strip().split()
        if len(parts) < 4:
            raise ValueError(f"Invalid FEN: {fen}")
        rows = parts[0].split("/")
        if len(rows) != 8:
            raise ValueError(f"Invalid FEN board rows: {fen}")
        self.grid = [[None] * 8 for _ in range(8)]
        for fen_r, row_str in enumerate(rows):
            r = 7 - fen_r
            f = 0
            for ch in row_str:
                if ch.isdigit():
                    f += int(ch)
                else:
                    self.grid[r][f] = ch
                    f += 1
        self.turn = parts[1]
        self.castling = "" if parts[2] == "-" else parts[2]
        self.ep_square = None if parts[3] == "-" else sq_to_coords(parts[3])
        self.halfmove_clock = int(parts[4]) if len(parts) > 4 else 0
        self.fullmove_number = int(parts[5]) if len(parts) > 5 else 1

    def to_fen(self) -> str:
        rows = []
        for r in range(7, -1, -1):
            empty = 0
            row_parts = []
            for f in range(8):
                p = self.grid[r][f]
                if p is None:
                    empty += 1
                else:
                    if empty:
                        row_parts.append(str(empty))
                        empty = 0
                    row_parts.append(p)
            if empty:
                row_parts.append(str(empty))
            rows.append("".join(row_parts))
        castling = self.castling if self.castling else "-"
        ep = coords_to_sq(*self.ep_square) if self.ep_square else "-"
        return f"{'/'.join(rows)} {self.turn} {castling} {ep} {self.halfmove_clock} {self.fullmove_number}"

    @staticmethod
    def piece_color(piece: str) -> str:
        return "w" if piece.isupper() else "b"

    def find_king(self, color: str) -> Optional[Tuple[int, int]]:
        target = "K" if color == "w" else "k"
        for r in range(8):
            for f in range(8):
                if self.grid[r][f] == target:
                    return (f, r)
        return None

    def is_square_attacked(self, f: int, r: int, by_color: str) -> bool:
        # Pawn attacks
        pawn = "P" if by_color == "w" else "p"
        pawn_src_r = r - 1 if by_color == "w" else r + 1
        if 0 <= pawn_src_r < 8:
            for df in (-1, 1):
                sf = f + df
                if 0 <= sf < 8 and self.grid[pawn_src_r][sf] == pawn:
                    return True

        # Knight attacks
        knight = "N" if by_color == "w" else "n"
        for df, dr in KNIGHT_DELTAS:
            nf, nr = f + df, r + dr
            if in_bounds(nf, nr) and self.grid[nr][nf] == knight:
                return True

        # King attacks
        king = "K" if by_color == "w" else "k"
        for df, dr in KING_DELTAS:
            kf, kr = f + df, r + dr
            if in_bounds(kf, kr) and self.grid[kr][kf] == king:
                return True

        # Diagonal sliders (Bishop / Queen)
        bishop = "B" if by_color == "w" else "b"
        queen = "Q" if by_color == "w" else "q"
        for df, dr in BISHOP_DIRS:
            cf, cr = f + df, r + dr
            while in_bounds(cf, cr):
                p = self.grid[cr][cf]
                if p is not None:
                    if p == bishop or p == queen:
                        return True
                    break
                cf += df
                cr += dr

        # Orthogonal sliders (Rook / Queen)
        rook = "R" if by_color == "w" else "r"
        for df, dr in ROOK_DIRS:
            cf, cr = f + df, r + dr
            while in_bounds(cf, cr):
                p = self.grid[cr][cf]
                if p is not None:
                    if p == rook or p == queen:
                        return True
                    break
                cf += df
                cr += dr

        return False

    def is_in_check(self, color: Optional[str] = None) -> bool:
        c = color or self.turn
        king_sq = self.find_king(c)
        if king_sq is None:
            return False
        opp = "b" if c == "w" else "w"
        return self.is_square_attacked(king_sq[0], king_sq[1], opp)

    def _pseudo_legal_moves(self) -> List[Move]:
        moves: List[Move] = []
        color = self.turn
        opp = "b" if color == "w" else "w"
        pawn_dir = 1 if color == "w" else -1
        start_rank = 1 if color == "w" else 6
        promo_rank = 7 if color == "w" else 0

        for r in range(8):
            for f in range(8):
                piece = self.grid[r][f]
                if piece is None or self.piece_color(piece) != color:
                    continue
                kind = piece.upper()

                if kind == "P":
                    nr = r + pawn_dir
                    if 0 <= nr < 8 and self.grid[nr][f] is None:
                        if nr == promo_rank:
                            for promo in ("Q", "R", "B", "N"):
                                moves.append(Move((f, r), (f, nr), "P", color, promotion=promo))
                        else:
                            moves.append(Move((f, r), (f, nr), "P", color))
                            if r == start_rank:
                                nr2 = r + 2 * pawn_dir
                                if self.grid[nr2][f] is None:
                                    moves.append(Move((f, r), (f, nr2), "P", color))
                    for df in (-1, 1):
                        nf = f + df
                        if 0 <= nf < 8 and 0 <= nr < 8:
                            target = self.grid[nr][nf]
                            if target is not None and self.piece_color(target) == opp:
                                if nr == promo_rank:
                                    for promo in ("Q", "R", "B", "N"):
                                        moves.append(
                                            Move((f, r), (nf, nr), "P", color, is_capture=True, promotion=promo)
                                        )
                                else:
                                    moves.append(Move((f, r), (nf, nr), "P", color, is_capture=True))
                            elif self.ep_square == (nf, nr):
                                moves.append(
                                    Move((f, r), (nf, nr), "P", color, is_capture=True, is_en_passant=True)
                                )

                elif kind == "N":
                    for df, dr in KNIGHT_DELTAS:
                        nf, nr = f + df, r + dr
                        if in_bounds(nf, nr):
                            target = self.grid[nr][nf]
                            if target is None:
                                moves.append(Move((f, r), (nf, nr), "N", color))
                            elif self.piece_color(target) == opp:
                                moves.append(Move((f, r), (nf, nr), "N", color, is_capture=True))

                elif kind in ("B", "R", "Q"):
                    dirs = BISHOP_DIRS if kind == "B" else (ROOK_DIRS if kind == "R" else QUEEN_DIRS)
                    for df, dr in dirs:
                        cf, cr = f + df, r + dr
                        while in_bounds(cf, cr):
                            target = self.grid[cr][cf]
                            if target is None:
                                moves.append(Move((f, r), (cf, cr), kind, color))
                            else:
                                if self.piece_color(target) == opp:
                                    moves.append(Move((f, r), (cf, cr), kind, color, is_capture=True))
                                break
                            cf += df
                            cr += dr

                elif kind == "K":
                    for df, dr in KING_DELTAS:
                        nf, nr = f + df, r + dr
                        if in_bounds(nf, nr):
                            target = self.grid[nr][nf]
                            if target is None:
                                moves.append(Move((f, r), (nf, nr), "K", color))
                            elif self.piece_color(target) == opp:
                                moves.append(Move((f, r), (nf, nr), "K", color, is_capture=True))

                    # Castling
                    home_rank = 0 if color == "w" else 7
                    k_char = "K" if color == "w" else "k"
                    q_char = "Q" if color == "w" else "q"
                    rook_expected = "R" if color == "w" else "r"
                    if (f, r) == (4, home_rank) and not self.is_square_attacked(4, home_rank, opp):
                        if (
                            k_char in self.castling
                            and self.grid[home_rank][5] is None
                            and self.grid[home_rank][6] is None
                            and self.grid[home_rank][7] == rook_expected
                            and not self.is_square_attacked(5, home_rank, opp)
                            and not self.is_square_attacked(6, home_rank, opp)
                        ):
                            moves.append(Move((4, home_rank), (6, home_rank), "K", color, is_castling="K"))
                        if (
                            q_char in self.castling
                            and self.grid[home_rank][3] is None
                            and self.grid[home_rank][2] is None
                            and self.grid[home_rank][1] is None
                            and self.grid[home_rank][0] == rook_expected
                            and not self.is_square_attacked(3, home_rank, opp)
                            and not self.is_square_attacked(2, home_rank, opp)
                        ):
                            moves.append(Move((4, home_rank), (2, home_rank), "K", color, is_castling="Q"))

        return moves

    def apply_move_unchecked(self, move: Move) -> "Board":
        nb = self.clone()
        ff, fr = move.from_sq
        tf, tr = move.to_sq
        moving_piece = nb.grid[fr][ff]
        assert moving_piece is not None

        nb.grid[fr][ff] = None
        if move.is_en_passant:
            cap_r = tr - 1 if move.color == "w" else tr + 1
            nb.grid[cap_r][tf] = None

        if move.is_castling == "K":
            home_rank = 0 if move.color == "w" else 7
            nb.grid[home_rank][5] = nb.grid[home_rank][7]
            nb.grid[home_rank][7] = None
        elif move.is_castling == "Q":
            home_rank = 0 if move.color == "w" else 7
            nb.grid[home_rank][3] = nb.grid[home_rank][0]
            nb.grid[home_rank][0] = None

        if move.promotion:
            placed = move.promotion if move.color == "w" else move.promotion.lower()
        else:
            placed = moving_piece
        nb.grid[tr][tf] = placed

        # Update castling rights
        castling = set(nb.castling)
        if move.piece == "K":
            if move.color == "w":
                castling.discard("K")
                castling.discard("Q")
            else:
                castling.discard("k")
                castling.discard("q")
        if (ff, fr) == (0, 0) or (tf, tr) == (0, 0):
            castling.discard("Q")
        if (ff, fr) == (7, 0) or (tf, tr) == (7, 0):
            castling.discard("K")
        if (ff, fr) == (0, 7) or (tf, tr) == (0, 7):
            castling.discard("q")
        if (ff, fr) == (7, 7) or (tf, tr) == (7, 7):
            castling.discard("k")
        nb.castling = "".join(c for c in "KQkq" if c in castling)

        # Update en passant square
        if move.piece == "P" and abs(tr - fr) == 2:
            nb.ep_square = (ff, (fr + tr) // 2)
        else:
            nb.ep_square = None

        # Clocks and turn
        if move.piece == "P" or move.is_capture:
            nb.halfmove_clock = 0
        else:
            nb.halfmove_clock += 1

        if nb.turn == "b":
            nb.fullmove_number += 1
        nb.turn = "b" if nb.turn == "w" else "w"
        return nb

    def legal_moves(self) -> List[Move]:
        legal: List[Move] = []
        color = self.turn
        for m in self._pseudo_legal_moves():
            nb = self.apply_move_unchecked(m)
            if not nb.is_in_check(color):
                legal.append(m)
        return legal

    def move_to_san(self, move: Move, all_legal: Optional[List[Move]] = None) -> str:
        legal = all_legal if all_legal is not None else self.legal_moves()
        if move.is_castling == "K":
            base = "O-O"
        elif move.is_castling == "Q":
            base = "O-O-O"
        elif move.piece == "P":
            dest = coords_to_sq(*move.to_sq)
            if move.is_capture:
                base = f"{FILES[move.from_sq[0]]}x{dest}"
            else:
                base = dest
            if move.promotion:
                base += f"={move.promotion}"
        else:
            dest = coords_to_sq(*move.to_sq)
            same_dest = [
                m
                for m in legal
                if m.piece == move.piece and m.to_sq == move.to_sq and m.from_sq != move.from_sq
            ]
            disambig = ""
            if same_dest:
                same_file = any(m.from_sq[0] == move.from_sq[0] for m in same_dest)
                same_rank = any(m.from_sq[1] == move.from_sq[1] for m in same_dest)
                if not same_file:
                    disambig = FILES[move.from_sq[0]]
                elif not same_rank:
                    disambig = str(move.from_sq[1] + 1)
                else:
                    disambig = coords_to_sq(*move.from_sq)
            cap = "x" if move.is_capture else ""
            base = f"{move.piece}{disambig}{cap}{dest}"

        nb = self.apply_move_unchecked(move)
        if nb.is_in_check(nb.turn):
            if not nb.legal_moves():
                return base + "#"
            return base + "+"
        return base

    def legal_san_map(self) -> Dict[str, Tuple[Move, "Board"]]:
        legal = self.legal_moves()
        out: Dict[str, Tuple[Move, Board]] = {}
        for m in legal:
            san = self.move_to_san(m, legal)
            out[san] = (m, self.apply_move_unchecked(m))
        return out

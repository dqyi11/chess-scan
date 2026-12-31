(function (global) {
  "use strict";

  const FILES = "abcdefgh";
  const KNIGHT_DELTAS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING_DELTAS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const QUEEN_DIRS = BISHOP_DIRS.concat(ROOK_DIRS);

  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  function sqToCoords(sq) {
    return [FILES.indexOf(sq[0]), parseInt(sq[1], 10) - 1];
  }

  function coordsToSq(f, r) {
    return FILES[f] + String(r + 1);
  }

  function inBounds(f, r) {
    return f >= 0 && f < 8 && r >= 0 && r < 8;
  }

  class Board {
    constructor(fen) {
      this.grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      this.turn = "w";
      this.castling = "KQkq";
      this.epSquare = null;
      this.halfmoveClock = 0;
      this.fullmoveNumber = 1;
      this.loadFen(fen || START_FEN);
    }

    clone() {
      const b = Object.create(Board.prototype);
      b.grid = this.grid.map((row) => row.slice());
      b.turn = this.turn;
      b.castling = this.castling;
      b.epSquare = this.epSquare ? [this.epSquare[0], this.epSquare[1]] : null;
      b.halfmoveClock = this.halfmoveClock;
      b.fullmoveNumber = this.fullmoveNumber;
      return b;
    }

    loadFen(fen) {
      const parts = fen.trim().split(/\s+/);
      if (parts.length < 4) throw new Error("Invalid FEN: " + fen);
      const rows = parts[0].split("/");
      if (rows.length !== 8) throw new Error("Invalid FEN board rows: " + fen);
      this.grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      for (let fenR = 0; fenR < 8; fenR++) {
        const r = 7 - fenR;
        let f = 0;
        for (const ch of rows[fenR]) {
          if (/\d/.test(ch)) {
            f += parseInt(ch, 10);
          } else {
            this.grid[r][f] = ch;
            f += 1;
          }
        }
      }
      this.turn = parts[1];
      this.castling = parts[2] === "-" ? "" : parts[2];
      this.epSquare = parts[3] === "-" ? null : sqToCoords(parts[3]);
      this.halfmoveClock = parts.length > 4 ? parseInt(parts[4], 10) : 0;
      this.fullmoveNumber = parts.length > 5 ? parseInt(parts[5], 10) : 1;
    }

    toFen() {
      const rows = [];
      for (let r = 7; r >= 0; r--) {
        let empty = 0;
        let rowStr = "";
        for (let f = 0; f < 8; f++) {
          const p = this.grid[r][f];
          if (p === null) {
            empty += 1;
          } else {
            if (empty > 0) {
              rowStr += String(empty);
              empty = 0;
            }
            rowStr += p;
          }
        }
        if (empty > 0) rowStr += String(empty);
        rows.push(rowStr);
      }
      const castling = this.castling || "-";
      const ep = this.epSquare ? coordsToSq(this.epSquare[0], this.epSquare[1]) : "-";
      return `${rows.join("/")} ${this.turn} ${castling} ${ep} ${this.halfmoveClock} ${this.fullmoveNumber}`;
    }

    static pieceColor(piece) {
      return piece === piece.toUpperCase() ? "w" : "b";
    }

    findKing(color) {
      const target = color === "w" ? "K" : "k";
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          if (this.grid[r][f] === target) return [f, r];
        }
      }
      return null;
    }

    isSquareAttacked(f, r, byColor) {
      const pawn = byColor === "w" ? "P" : "p";
      const pawnSrcR = byColor === "w" ? r - 1 : r + 1;
      if (pawnSrcR >= 0 && pawnSrcR < 8) {
        for (const df of [-1, 1]) {
          const sf = f + df;
          if (sf >= 0 && sf < 8 && this.grid[pawnSrcR][sf] === pawn) return true;
        }
      }

      const knight = byColor === "w" ? "N" : "n";
      for (const [df, dr] of KNIGHT_DELTAS) {
        const nf = f + df;
        const nr = r + dr;
        if (inBounds(nf, nr) && this.grid[nr][nf] === knight) return true;
      }

      const king = byColor === "w" ? "K" : "k";
      for (const [df, dr] of KING_DELTAS) {
        const kf = f + df;
        const kr = r + dr;
        if (inBounds(kf, kr) && this.grid[kr][kf] === king) return true;
      }

      const bishop = byColor === "w" ? "B" : "b";
      const queen = byColor === "w" ? "Q" : "q";
      for (const [df, dr] of BISHOP_DIRS) {
        let cf = f + df;
        let cr = r + dr;
        while (inBounds(cf, cr)) {
          const p = this.grid[cr][cf];
          if (p !== null) {
            if (p === bishop || p === queen) return true;
            break;
          }
          cf += df;
          cr += dr;
        }
      }

      const rook = byColor === "w" ? "R" : "r";
      for (const [df, dr] of ROOK_DIRS) {
        let cf = f + df;
        let cr = r + dr;
        while (inBounds(cf, cr)) {
          const p = this.grid[cr][cf];
          if (p !== null) {
            if (p === rook || p === queen) return true;
            break;
          }
          cf += df;
          cr += dr;
        }
      }

      return false;
    }

    isInCheck(color) {
      const c = color || this.turn;
      const kingSq = this.findKing(c);
      if (!kingSq) return false;
      const opp = c === "w" ? "b" : "w";
      return this.isSquareAttacked(kingSq[0], kingSq[1], opp);
    }

    _pseudoLegalMoves() {
      const moves = [];
      const color = this.turn;
      const opp = color === "w" ? "b" : "w";
      const pawnDir = color === "w" ? 1 : -1;
      const startRank = color === "w" ? 1 : 6;
      const promoRank = color === "w" ? 7 : 0;

      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const piece = this.grid[r][f];
          if (!piece || Board.pieceColor(piece) !== color) continue;
          const kind = piece.toUpperCase();

          if (kind === "P") {
            const nr = r + pawnDir;
            if (nr >= 0 && nr < 8 && this.grid[nr][f] === null) {
              if (nr === promoRank) {
                for (const promo of ["Q", "R", "B", "N"]) {
                  moves.push({ fromSq: [f, r], toSq: [f, nr], piece: "P", color, isCapture: false, promotion: promo });
                }
              } else {
                moves.push({ fromSq: [f, r], toSq: [f, nr], piece: "P", color, isCapture: false });
                if (r === startRank) {
                  const nr2 = r + 2 * pawnDir;
                  if (this.grid[nr2][f] === null) {
                    moves.push({ fromSq: [f, r], toSq: [f, nr2], piece: "P", color, isCapture: false });
                  }
                }
              }
            }
            for (const df of [-1, 1]) {
              const nf = f + df;
              if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
                const target = this.grid[nr][nf];
                if (target !== null && Board.pieceColor(target) === opp) {
                  if (nr === promoRank) {
                    for (const promo of ["Q", "R", "B", "N"]) {
                      moves.push({ fromSq: [f, r], toSq: [nf, nr], piece: "P", color, isCapture: true, promotion: promo });
                    }
                  } else {
                    moves.push({ fromSq: [f, r], toSq: [nf, nr], piece: "P", color, isCapture: true });
                  }
                } else if (this.epSquare && this.epSquare[0] === nf && this.epSquare[1] === nr) {
                  moves.push({ fromSq: [f, r], toSq: [nf, nr], piece: "P", color, isCapture: true, isEnPassant: true });
                }
              }
            }
          } else if (kind === "N") {
            for (const [df, dr] of KNIGHT_DELTAS) {
              const nf = f + df;
              const nr = r + dr;
              if (inBounds(nf, nr)) {
                const target = this.grid[nr][nf];
                if (target === null) {
                  moves.push({ fromSq: [f, r], toSq: [nf, nr], piece: "N", color, isCapture: false });
                } else if (Board.pieceColor(target) === opp) {
                  moves.push({ fromSq: [f, r], toSq: [nf, nr], piece: "N", color, isCapture: true });
                }
              }
            }
          } else if (kind === "B" || kind === "R" || kind === "Q") {
            const dirs = kind === "B" ? BISHOP_DIRS : kind === "R" ? ROOK_DIRS : QUEEN_DIRS;
            for (const [df, dr] of dirs) {
              let cf = f + df;
              let cr = r + dr;
              while (inBounds(cf, cr)) {
                const target = this.grid[cr][cf];
                if (target === null) {
                  moves.push({ fromSq: [f, r], toSq: [cf, cr], piece: kind, color, isCapture: false });
                } else {
                  if (Board.pieceColor(target) === opp) {
                    moves.push({ fromSq: [f, r], toSq: [cf, cr], piece: kind, color, isCapture: true });
                  }
                  break;
                }
                cf += df;
                cr += dr;
              }
            }
          } else if (kind === "K") {
            for (const [df, dr] of KING_DELTAS) {
              const nf = f + df;
              const nr = r + dr;
              if (inBounds(nf, nr)) {
                const target = this.grid[nr][nf];
                if (target === null) {
                  moves.push({ fromSq: [f, r], toSq: [nf, nr], piece: "K", color, isCapture: false });
                } else if (Board.pieceColor(target) === opp) {
                  moves.push({ fromSq: [f, r], toSq: [nf, nr], piece: "K", color, isCapture: true });
                }
              }
            }

            const homeRank = color === "w" ? 0 : 7;
            const kChar = color === "w" ? "K" : "k";
            const qChar = color === "w" ? "Q" : "q";
            const rookExpected = color === "w" ? "R" : "r";
            if (f === 4 && r === homeRank && !this.isSquareAttacked(4, homeRank, opp)) {
              if (
                this.castling.includes(kChar) &&
                this.grid[homeRank][5] === null &&
                this.grid[homeRank][6] === null &&
                this.grid[homeRank][7] === rookExpected &&
                !this.isSquareAttacked(5, homeRank, opp) &&
                !this.isSquareAttacked(6, homeRank, opp)
              ) {
                moves.push({ fromSq: [4, homeRank], toSq: [6, homeRank], piece: "K", color, isCapture: false, isCastling: "K" });
              }
              if (
                this.castling.includes(qChar) &&
                this.grid[homeRank][3] === null &&
                this.grid[homeRank][2] === null &&
                this.grid[homeRank][1] === null &&
                this.grid[homeRank][0] === rookExpected &&
                !this.isSquareAttacked(3, homeRank, opp) &&
                !this.isSquareAttacked(2, homeRank, opp)
              ) {
                moves.push({ fromSq: [4, homeRank], toSq: [2, homeRank], piece: "K", color, isCapture: false, isCastling: "Q" });
              }
            }
          }
        }
      }
      return moves;
    }

    applyMoveUnchecked(move) {
      const nb = this.clone();
      const [ff, fr] = move.fromSq;
      const [tf, tr] = move.toSq;
      const movingPiece = nb.grid[fr][ff];

      nb.grid[fr][ff] = null;
      if (move.isEnPassant) {
        const capR = move.color === "w" ? tr - 1 : tr + 1;
        nb.grid[capR][tf] = null;
      }

      if (move.isCastling === "K") {
        const homeRank = move.color === "w" ? 0 : 7;
        nb.grid[homeRank][5] = nb.grid[homeRank][7];
        nb.grid[homeRank][7] = null;
      } else if (move.isCastling === "Q") {
        const homeRank = move.color === "w" ? 0 : 7;
        nb.grid[homeRank][3] = nb.grid[homeRank][0];
        nb.grid[homeRank][0] = null;
      }

      const placed = move.promotion
        ? (move.color === "w" ? move.promotion : move.promotion.toLowerCase())
        : movingPiece;
      nb.grid[tr][tf] = placed;

      const castling = new Set(nb.castling.split(""));
      if (move.piece === "K") {
        if (move.color === "w") {
          castling.delete("K");
          castling.delete("Q");
        } else {
          castling.delete("k");
          castling.delete("q");
        }
      }
      if ((ff === 0 && fr === 0) || (tf === 0 && tr === 0)) castling.delete("Q");
      if ((ff === 7 && fr === 0) || (tf === 7 && tr === 0)) castling.delete("K");
      if ((ff === 0 && fr === 7) || (tf === 0 && tr === 7)) castling.delete("q");
      if ((ff === 7 && fr === 7) || (tf === 7 && tr === 7)) castling.delete("k");
      nb.castling = ["K", "Q", "k", "q"].filter((c) => castling.has(c)).join("");

      if (move.piece === "P" && Math.abs(tr - fr) === 2) {
        nb.epSquare = [ff, (fr + tr) / 2];
      } else {
        nb.epSquare = null;
      }

      if (move.piece === "P" || move.isCapture) {
        nb.halfmoveClock = 0;
      } else {
        nb.halfmoveClock += 1;
      }

      if (nb.turn === "b") nb.fullmoveNumber += 1;
      nb.turn = nb.turn === "w" ? "b" : "w";
      return nb;
    }

    legalMoves() {
      const color = this.turn;
      const legal = [];
      for (const m of this._pseudoLegalMoves()) {
        const nb = this.applyMoveUnchecked(m);
        if (!nb.isInCheck(color)) legal.push(m);
      }
      return legal;
    }

    moveToSan(move, allLegal) {
      const legal = allLegal || this.legalMoves();
      let base = "";
      if (move.isCastling === "K") {
        base = "O-O";
      } else if (move.isCastling === "Q") {
        base = "O-O-O";
      } else if (move.piece === "P") {
        const dest = coordsToSq(move.toSq[0], move.toSq[1]);
        base = move.isCapture ? `${FILES[move.fromSq[0]]}x${dest}` : dest;
        if (move.promotion) base += `=${move.promotion}`;
      } else {
        const dest = coordsToSq(move.toSq[0], move.toSq[1]);
        const sameDest = legal.filter(
          (m) =>
            m.piece === move.piece &&
            m.toSq[0] === move.toSq[0] &&
            m.toSq[1] === move.toSq[1] &&
            (m.fromSq[0] !== move.fromSq[0] || m.fromSq[1] !== move.fromSq[1])
        );
        let disambig = "";
        if (sameDest.length > 0) {
          const sameFile = sameDest.some((m) => m.fromSq[0] === move.fromSq[0]);
          const sameRank = sameDest.some((m) => m.fromSq[1] === move.fromSq[1]);
          if (!sameFile) disambig = FILES[move.fromSq[0]];
          else if (!sameRank) disambig = String(move.fromSq[1] + 1);
          else disambig = coordsToSq(move.fromSq[0], move.fromSq[1]);
        }
        base = `${move.piece}${disambig}${move.isCapture ? "x" : ""}${dest}`;
      }

      const nb = this.applyMoveUnchecked(move);
      if (nb.isInCheck(nb.turn)) {
        return nb.legalMoves().length === 0 ? `${base}#` : `${base}+`;
      }
      return base;
    }

    legalSanMap() {
      const legal = this.legalMoves();
      const map = new Map();
      for (const m of legal) {
        const san = this.moveToSan(m, legal);
        map.set(san, { move: m, board: this.applyMoveUnchecked(m) });
      }
      return map;
    }
  }

  global.ChessEngine = { Board, START_FEN };
})(typeof window !== "undefined" ? window : globalThis);

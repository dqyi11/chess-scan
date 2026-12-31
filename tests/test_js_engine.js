function assert(cond, msg) {
  if (!cond) throw new Error("ASSERTION FAILED: " + msg);
}

function assertEqual(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${msg}\n  expected: ${e}\n  actual:   ${a}`);
  }
}

load("./docs/chess_engine.js");
load("./docs/autocorrect.js");
load("./docs/ocr_client.js");
load("./docs/lichess_client.js");

const { Board } = globalThis.ChessEngine;
const { autocorrectMoves, canonicalizeSanShape } = globalThis.ChessAutocorrect;
const { extractJsonPayload, WORKER_URL } = globalThis.OcrClient;
const { buildAnalysisUrl } = globalThis.LichessClient;

assertEqual(WORKER_URL, "https://chess-scoresheet-proxy.dqyi11.workers.dev", "Hardcoded family Worker URL");

// 1. Starting moves count
assertEqual(new Board().legalMoves().length, 20, "Starting position should have 20 legal moves");

// 2. En passant & promotion & castling through check
const epBoard = new Board("rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2");
assert(epBoard.legalSanMap().has("exd6"), "En passant exd6 should be legal");

const promoBoard = new Board("4k3/3P4/8/8/8/8/8/4K3 w - - 0 1");
assert(promoBoard.legalSanMap().has("d8=Q+"), "Promotion check d8=Q+ should be legal");

const castleBoard = new Board("4k3/8/8/8/8/5r2/8/R3K2R w KQ - 0 1");
assert(!castleBoard.legalSanMap().has("O-O"), "Cannot castle kingside through check");
assert(castleBoard.legalSanMap().has("O-O-O"), "Can castle queenside");

// 3. Lowercase b-pawn vs Bishop
assertEqual(canonicalizeSanShape("b4"), "b4", "b4 stays pawn move");
assertEqual(canonicalizeSanShape("bc4"), "Bc4", "bc4 becomes Bc4");
assertEqual(canonicalizeSanShape("0-0"), "O-O", "0-0 becomes O-O");

// 4. Direct OCR typos
const messy = autocorrectMoves("1. e4 c5 2. Wf3 Nc6 3. Bb5 g6 4. 0-0 Bg7 5. c3 nf6 6. d4 ed4 7. cxd4 e6");
assertEqual(
  messy.moves.map((m) => m.san),
  ["e4", "c5", "Nf3", "Nc6", "Bb5", "g6", "O-O", "Bg7", "c3", "Nf6", "d4", "cxd4", "cxd4", "e6"],
  "Messy OCR typos should autocorrect cleanly"
);
assertEqual(messy.moves[2].status, "corrected", "Wf3 -> Nf3 status");
assertEqual(messy.moves[11].status, "corrected", "ed4 -> cxd4 status");

// 5. Beam-search lookahead fix (e3 -> c3 because of 6. cxd4)
const lookahead = autocorrectMoves("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. e3 Nf6 5. d4 exd4 6. cxd4");
assertEqual(
  lookahead.moves.map((m) => m.san),
  ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d4", "exd4", "cxd4"],
  "Lookahead beam search should fix e3 -> c3"
);
assertEqual(lookahead.moves[6].raw, "e3", "Raw token recorded");
assertEqual(lookahead.moves[6].san, "c3", "Corrected SAN recorded");

// 6. OCR JSON extractor & Lichess URL
const parsedOcr = extractJsonPayload('```json\n{"moves_text":"1. e4 e5","white":"Leo","result":"1-0"}\n```');
assertEqual(parsedOcr.moves_text, "1. e4 e5", "JSON fence extraction");
assertEqual(buildAnalysisUrl(["e4", "e5", "Nf3"]), "https://lichess.org/analysis/pgn/1.e4_e5_2.Nf3", "Lichess analysis URL");

print("ALL JS TESTS PASSED (6 suites)");

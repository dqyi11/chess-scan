(function (global) {
  "use strict";

  const { Board } = global.ChessEngine;

  const CONFUSION_GROUPS = [
    ["c", "e"],
    ["b", "6", "h"],
    ["a", "d", "o"],
    ["1", "l", "i", "7", "I"],
    ["2", "z", "Z"],
    ["3", "5", "8"],
    ["4", "9", "A"],
    ["5", "s", "S"],
    ["6", "g", "G"],
    ["8", "B"],
    ["N", "W", "M", "H"],
    ["B", "R", "P", "D"],
    ["K", "R"],
    ["Q", "O", "D", "0"],
    ["f", "t"],
    ["x", "+", "*"],
    ["d", "b"],
    ["p", "q"],
  ];

  const CONFUSION_MAP = new Map();
  for (const group of CONFUSION_GROUPS) {
    for (const a of group) {
      for (const b of group) {
        if (a !== b) {
          CONFUSION_MAP.set(`${a}\0${b}`, 0.35);
          CONFUSION_MAP.set(`${a.toLowerCase()}\0${b.toLowerCase()}`, 0.35);
        }
      }
    }
  }

  const RESULT_TOKENS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);

  function stripAnnotations(token) {
    let t = token.trim();
    while (t.length && (t.endsWith("!") || t.endsWith("?"))) {
      t = t.slice(0, -1);
    }
    return t;
  }

  function normalizeCastling(token) {
    const cleaned = token.toUpperCase().replace(/0/g, "O").replace(/\s+/g, "");
    if (cleaned === "O-O" || cleaned === "OO") return "O-O";
    if (cleaned === "O-O-O" || cleaned === "OOO") return "O-O-O";
    return null;
  }

  function canonicalizeSanShape(token) {
    let t = stripAnnotations(token);
    const castling = normalizeCastling(t);
    if (castling) return castling;

    t = t.replace(/([a-h][18])[(/]?([qrnbQRNB])\)?$/, (_, sq, promo) => `${sq}=${promo.toUpperCase()}`);

    if (t.length >= 2) {
      const first = t[0];
      const second = t[1];
      if ("nrqk".includes(first) && "abcdefgh12345678x".includes(second)) {
        t = first.toUpperCase() + t.slice(1);
      } else if (first === "b" && "abcdefghx".includes(second)) {
        t = "B" + t.slice(1);
      }
    }

    if (t.length >= 2 && "NBRQK".includes(t[0])) {
      let rest = "";
      for (let i = 1; i < t.length; i++) {
        const ch = t[i];
        if (i >= 2 && t[i - 1] === "=") rest += ch.toUpperCase();
        else if (ch === "X") rest += "x";
        else if ("ABCDEFGH".includes(ch)) rest += ch.toLowerCase();
        else rest += ch;
      }
      t = t[0] + rest;
    }

    return t;
  }

  function weightedEditDistance(src, dst) {
    if (src === dst) return 0.0;
    if (dst === "O-O" || dst === "O-O-O") {
      const norm = normalizeCastling(src);
      if (norm === dst) return 0.05;
      if (norm !== null) return 1.2;
    }

    const n = src.length;
    const m = dst.length;
    const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) {
      const ch = src[i - 1];
      dp[i][0] = dp[i - 1][0] + ("x+#".includes(ch) ? 0.15 : 0.85);
    }
    for (let j = 1; j <= m; j++) {
      const ch = dst[j - 1];
      dp[0][j] = dp[0][j - 1] + ("x+#=".includes(ch) ? 0.15 : 0.85);
    }

    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const a = src[i - 1];
        const b = dst[j - 1];
        let sub = 1.0;
        if (a === b) sub = 0.0;
        else if (a.toLowerCase() === b.toLowerCase()) sub = 0.08;
        else if (CONFUSION_MAP.has(`${a}\0${b}`)) sub = CONFUSION_MAP.get(`${a}\0${b}`);

        const delCost = "x+#".includes(a) ? 0.15 : 0.85;
        const insCost = "x+#=".includes(b) ? 0.15 : 0.85;
        dp[i][j] = Math.min(dp[i - 1][j] + delCost, dp[i][j - 1] + insCost, dp[i - 1][j - 1] + sub);
      }
    }
    return dp[n][m];
  }

  function scoreMoveAgainstSan(rawToken, legalSan) {
    const rawStripped = stripAnnotations(rawToken);
    if (rawStripped === legalSan) return [0.0, "exact"];
    if (rawStripped.replace(/[+#]+$/, "") === legalSan.replace(/[+#]+$/, "")) return [0.05, "normalized"];

    const canon = canonicalizeSanShape(rawStripped);
    if (canon === legalSan) return [0.06, "normalized"];
    if (canon.replace(/[+#]+$/, "") === legalSan.replace(/[+#]+$/, "")) return [0.08, "normalized"];
    if (canon.replace(/x/g, "").replace(/[+#]+$/, "") === legalSan.replace(/x/g, "").replace(/[+#]+$/, "")) {
      return [0.12, "normalized"];
    }

    const distRaw = weightedEditDistance(canon, legalSan);
    const distNoCheck = weightedEditDistance(canon.replace(/[+#]+$/, ""), legalSan.replace(/[+#]+$/, "")) + 0.05;
    const cost = Math.min(distRaw, distNoCheck);

    if (cost <= 0.85) return [cost, "corrected"];
    if (cost <= 1.55) return [cost, "uncertain"];
    return [cost, "error"];
  }

  function tokenizeMovetext(rawText) {
    let cleaned = String(rawText || "").replace(/\[[^\]]*\]/g, " ");
    cleaned = cleaned.replace(/\{[^}]*\}/g, " ");
    cleaned = cleaned.replace(/;[^\n]*/g, " ");
    cleaned = cleaned.replace(/(\d+)\.{1,3}/g, " ");
    cleaned = cleaned.replace(/[,\t]/g, " ");

    const tokens = [];
    let detectedResult = null;
    for (const part of cleaned.split(/\s+/)) {
      const p = part.trim();
      if (!p) continue;
      if (RESULT_TOKENS.has(p)) {
        detectedResult = p;
        continue;
      }
      if (/^\d+\)?$/.test(p)) continue;
      tokens.push(p);
    }
    return { tokens, detectedResult };
  }

  function buildPgn(sans, meta = {}) {
    const white = (meta.white || "White").trim() || "White";
    const black = (meta.black || "Black").trim() || "Black";
    const event = (meta.event || "Handwritten Game").trim() || "Handwritten Game";
    const date = (meta.date || "????.??.??").trim() || "????.??.??";
    const result = (meta.result || "*").trim() || "*";

    const headers = [
      `[Event "${event}"]`,
      `[Site "Scanned Scoresheet"]`,
      `[Date "${date}"]`,
      `[White "${white}"]`,
      `[Black "${black}"]`,
      `[Result "${result}"]`,
    ];

    const moveParts = [];
    for (let i = 0; i < sans.length; i++) {
      if (i % 2 === 0) moveParts.push(`${Math.floor(i / 2) + 1}. ${sans[i]}`);
      else moveParts.push(sans[i]);
    }
    moveParts.push(result);
    return `${headers.join("\n")}\n\n${moveParts.join(" ")}`;
  }

  function autocorrectMoves(rawText, options = {}) {
    const beamWidth = options.beamWidth || 10;
    const { tokens, detectedResult } = tokenizeMovetext(rawText);
    const startBoard = new Board(options.initialFen);
    const trace = [];

    if (tokens.length === 0) {
      return {
        moves: [],
        pgn: buildPgn([], { ...options.meta, result: (options.meta && options.meta.result) || detectedResult || "*" }),
        final_fen: startBoard.toFen(),
        detected_result: detectedResult || "*",
        truncated_tokens: [],
        trace,
        summary: { total: 0, exact: 0, normalized: 0, corrected: 0, uncertain: 0, error: 0, all_valid: true },
      };
    }

    let beams = [{ board: startBoard, totalCost: 0.0, steps: [] }];

    for (let plyIdx = 0; plyIdx < tokens.length; plyIdx++) {
      const rawTok = tokens[plyIdx];
      const nextBeams = [];

      for (const beam of beams) {
        const legalMap = beam.board.legalSanMap();
        if (legalMap.size === 0) continue;

        const fenBefore = beam.board.toFen();
        const scored = [];
        for (const [san, entry] of legalMap.entries()) {
          const [cost, status] = scoreMoveAgainstSan(rawTok, san);
          scored.push({ cost, status, san, move: entry.move, nextBoard: entry.board });
        }
        scored.sort((a, b) => (a.cost !== b.cost ? a.cost - b.cost : a.san.localeCompare(b.san)));
        const bestCost = scored[0].cost;

        const alternatives = scored.slice(0, 6).map((s) => ({
          san: s.san,
          cost: Math.round(s.cost * 100) / 100,
          status: s.status,
        }));

        const branchWindow = bestCost <= 1.2 ? 0.65 : 0.9;
        let kept = 0;
        for (const s of scored) {
          if (s.cost > bestCost + branchWindow && kept >= 1) break;
          if (kept >= 4) break;

          const step = {
            ply: plyIdx + 1,
            move_number: beam.board.fullmoveNumber,
            color: beam.board.turn === "w" ? "White" : "Black",
            raw: rawTok,
            san: s.san,
            status: s.status,
            cost: Math.round(s.cost * 1000) / 1000,
            from_sq: s.move.fromSq,
            to_sq: s.move.toSq,
            fen_before: fenBefore,
            fen_after: s.nextBoard.toFen(),
            alternatives,
          };
          nextBeams.push({
            board: s.nextBoard,
            totalCost: beam.totalCost + s.cost,
            steps: beam.steps.concat([step]),
          });
          kept += 1;
        }
      }

      if (nextBeams.length === 0) break;

      const byFen = new Map();
      for (const b of nextBeams) {
        const f = b.board.toFen();
        const prev = byFen.get(f);
        if (!prev || b.totalCost < prev.totalCost) byFen.set(f, b);
      }
      beams = Array.from(byFen.values())
        .sort((a, b) => a.totalCost - b.totalCost)
        .slice(0, beamWidth);
    }

    const bestBeam = beams.reduce((best, cur) => (cur.totalCost < best.totalCost ? cur : best), beams[0]);
    const counts = { exact: 0, normalized: 0, corrected: 0, uncertain: 0, error: 0 };
    for (const s of bestBeam.steps) {
      counts[s.status] = (counts[s.status] || 0) + 1;
      if (s.status !== "exact") {
        trace.push({
          ply: s.ply,
          label: `${s.move_number}${s.color === "White" ? "." : "..."}`,
          raw: s.raw,
          chosen: s.san,
          status: s.status,
          cost: s.cost,
          topAlternatives: s.alternatives.slice(0, 4).map((a) => `${a.san} (${a.cost})`),
        });
      }
    }

    const truncated = tokens.length > bestBeam.steps.length;
    const meta = options.meta || {};
    const chosenResult =
      meta.result && meta.result.trim() && meta.result.trim() !== "*"
        ? meta.result.trim()
        : detectedResult || "*";
    const sans = bestBeam.steps.map((s) => s.san);

    return {
      moves: bestBeam.steps,
      pgn: buildPgn(sans, { ...meta, result: chosenResult }),
      final_fen: bestBeam.board.toFen(),
      detected_result: detectedResult || "*",
      truncated_tokens: truncated ? tokens.slice(bestBeam.steps.length) : [],
      trace,
      summary: {
        total: bestBeam.steps.length,
        ...counts,
        all_valid: counts.error === 0 && !truncated,
      },
    };
  }

  global.ChessAutocorrect = {
    autocorrectMoves,
    buildPgn,
    canonicalizeSanShape,
    tokenizeMovetext,
  };
})(typeof window !== "undefined" ? window : globalThis);

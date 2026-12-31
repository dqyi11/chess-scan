(() => {
  "use strict";

  const { START_FEN } = window.ChessEngine;
  const { autocorrectMoves } = window.ChessAutocorrect;
  const { prepareImageDataUrl, scanScoresheetClient, testWorkerConnection } = window.OcrClient;
  const { buildAnalysisUrl, importGameToLichess, importPgnToStudy } = window.LichessClient;

  const SAMPLES = {
    messy: {
      raw_text: "1. e4 c5 2. Wf3 Nc6 3. Bb5 g6 4. 0-0 Bg7 5. c3 nf6 6. d4 ed4 7. cxd4 e6",
      white: "Leo (Age 9)",
      black: "Club Opponent",
      event: "Saturday Junior Rapid",
      result: "*",
    },
    lookahead: {
      raw_text: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. e3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5",
      white: "Leo (Age 9)",
      black: "Maya",
      event: "Practice Game",
      result: "*",
    },
    scholars: {
      raw_text: "1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0",
      white: "Leo (Age 9)",
      black: "Friend",
      event: "Casual Blitz",
      result: "1-0",
    },
  };

  function pieceSvg(piece) {
    const isWhite = piece === piece.toUpperCase();
    const fill = isWhite ? "#ffffff" : "#1f1f1f";
    const stroke = "#1f1f1f";
    const inner = isWhite ? "#1f1f1f" : "#ffffff";
    const kind = piece.toUpperCase();

    const glyphs = {
      P: `<circle cx="22.5" cy="14" r="5" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
          <path d="M17 20c0-2 2.5-3 5.5-3s5.5 1 5.5 3l-2 9h-7l-2-9z" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
          <rect x="12" y="30" width="21" height="5" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
      R: `<path d="M12 10h4v4h4v-4h5v4h4v-4h4v7l-3 3v10l3 3v4H12v-4l3-3V20l-3-3v-7z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M15 20h15M15 30h15" stroke="${inner}" stroke-width="1.4" opacity="0.7"/>`,
      N: `<path d="M14 35h18v-4l-3-3c1-6-1-13-7-17l-2-2-2 3c-4 2-6 5-6 8 0 2 2 3 4 3l3-1c0 3-3 5-5 8v5z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
          <circle cx="17.5" cy="16.5" r="1.3" fill="${inner}"/>`,
      B: `<path d="M22.5 8a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zm-6 18c0-6 3-11 6-13 3 2 6 7 6 13l-2 4h-8l-2-4z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M19.5 18l6 6M25.5 18l-6 6" stroke="${inner}" stroke-width="1.5"/>
          <rect x="12" y="31" width="21" height="4.5" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
      Q: `<circle cx="9" cy="13" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="15.5" cy="10" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="22.5" cy="9" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="29.5" cy="10" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="36" cy="13" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <path d="M10 16l4 13h17l4-13-6 7-6.5-10L16 23l-6-7z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
          <rect x="12" y="30" width="21" height="5" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
      K: `<path d="M22.5 7v7M19 10.5h7" stroke="${stroke}" stroke-width="2" stroke-linecap="round"/>
          <path d="M13 29c-4-4-3-11 2-12 3-1 6 1 7.5 4 1.5-3 4.5-5 7.5-4 5 1 6 8 2 12H13z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
          <rect x="12" y="30" width="21" height="5" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
    };
    return `<svg class="piece-svg" viewBox="0 0 45 45" aria-hidden="true">${glyphs[kind] || ""}</svg>`;
  }

  const state = {
    sourceFile: null,
    preparedImage: null,
    rotationDeg: 0,
    moves: [],
    pgn: "",
    analysisUrl: "",
    currentPly: 0,
    flipped: false,
    playTimer: null,
    debugEntries: [],
    settings: {
      proxyPin: localStorage.getItem("css_proxy_pin") || "",
      model: localStorage.getItem("css_model") || "",
      lichessToken: localStorage.getItem("css_lichess_token") || "",
      studyId: localStorage.getItem("css_study_id") || "",
    },
  };

  const el = {
    tabs: document.querySelectorAll(".tab"),
    tabContents: document.querySelectorAll(".tab-content"),
    cameraInput: document.getElementById("cameraInput"),
    libraryInput: document.getElementById("libraryInput"),
    dropzone: document.getElementById("dropzone"),
    previewBox: document.getElementById("previewBox"),
    imagePreview: document.getElementById("imagePreview"),
    scanOverlay: document.getElementById("scanOverlay"),
    scanStageTitle: document.getElementById("scanStageTitle"),
    scanElapsedText: document.getElementById("scanElapsedText"),
    cancelScanBtn: document.getElementById("cancelScanBtn"),
    scanImageBtn: document.getElementById("scanImageBtn"),
    rotateImageBtn: document.getElementById("rotateImageBtn"),
    clearImageBtn: document.getElementById("clearImageBtn"),
    sampleBtns: document.querySelectorAll(".sample-btn"),
    rawMovesInput: document.getElementById("rawMovesInput"),
    validateTextBtn: document.getElementById("validateTextBtn"),
    statusBanner: document.getElementById("statusBanner"),
    metaWhite: document.getElementById("metaWhite"),
    metaBlack: document.getElementById("metaBlack"),
    metaEvent: document.getElementById("metaEvent"),
    metaDate: document.getElementById("metaDate"),
    metaResult: document.getElementById("metaResult"),
    chessboard: document.getElementById("chessboard"),
    plyCounter: document.getElementById("plyCounter"),
    flipBoardBtn: document.getElementById("flipBoardBtn"),
    firstMoveBtn: document.getElementById("firstMoveBtn"),
    prevMoveBtn: document.getElementById("prevMoveBtn"),
    playPauseBtn: document.getElementById("playPauseBtn"),
    nextMoveBtn: document.getElementById("nextMoveBtn"),
    lastMoveBtn: document.getElementById("lastMoveBtn"),
    moveInspector: document.getElementById("moveInspector"),
    inspectorTitle: document.getElementById("inspectorTitle"),
    inspectorBadge: document.getElementById("inspectorBadge"),
    inspectorSub: document.getElementById("inspectorSub"),
    suggestionPills: document.getElementById("suggestionPills"),
    customMoveInput: document.getElementById("customMoveInput"),
    applyCustomMoveBtn: document.getElementById("applyCustomMoveBtn"),
    deleteMoveBtn: document.getElementById("deleteMoveBtn"),
    summaryPills: document.getElementById("summaryPills"),
    scoresheetWrap: document.getElementById("scoresheetWrap"),
    importLichessBtn: document.getElementById("importLichessBtn"),
    importStudyBtn: document.getElementById("importStudyBtn"),
    directAnalysisLink: document.getElementById("directAnalysisLink"),
    lichessResult: document.getElementById("lichessResult"),
    pgnOutput: document.getElementById("pgnOutput"),
    copyPgnBtn: document.getElementById("copyPgnBtn"),
    downloadPgnBtn: document.getElementById("downloadPgnBtn"),
    debugToggleBtn: document.getElementById("debugToggleBtn"),
    debugCountBadge: document.getElementById("debugCountBadge"),
    debugDrawer: document.getElementById("debugDrawer"),
    debugLogs: document.getElementById("debugLogs"),
    copyDebugBtn: document.getElementById("copyDebugBtn"),
    clearDebugBtn: document.getElementById("clearDebugBtn"),
    closeDebugBtn: document.getElementById("closeDebugBtn"),
    settingsBtn: document.getElementById("settingsBtn"),
    settingsModal: document.getElementById("settingsModal"),
    settingProxyPin: document.getElementById("settingProxyPin"),
    settingModel: document.getElementById("settingModel"),
    settingLichessToken: document.getElementById("settingLichessToken"),
    settingStudyId: document.getElementById("settingStudyId"),
    settingsTestStatus: document.getElementById("settingsTestStatus"),
    testSettingsBtn: document.getElementById("testSettingsBtn"),
    saveSettingsBtn: document.getElementById("saveSettingsBtn"),
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function logDebug(title, detail, isError = false) {
    const time = new Date().toLocaleTimeString();
    const formatted = typeof detail === "string" ? detail : JSON.stringify(detail, null, 2);
    state.debugEntries.unshift({ time, title, detail: formatted, isError });
    if (state.debugEntries.length > 40) state.debugEntries.pop();

    el.debugCountBadge.textContent = String(state.debugEntries.length);
    el.debugLogs.innerHTML = state.debugEntries
      .map(
        (entry) => `
      <div class="debug-entry ${entry.isError ? "is-error" : ""}">
        <div class="debug-entry-head">
          <span>${escapeHtml(entry.title)}</span>
          <span>${escapeHtml(entry.time)}</span>
        </div>
        <pre>${escapeHtml(entry.detail)}</pre>
      </div>`
      )
      .join("");
  }

  function showStatus(msg, type = "info", actionLabel = null, onAction = null) {
    el.statusBanner.innerHTML = "";
    const span = document.createElement("span");
    span.textContent = msg;
    el.statusBanner.appendChild(span);
    if (actionLabel && onAction) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-ghost btn-sm";
      btn.style.marginLeft = "10px";
      btn.textContent = actionLabel;
      btn.addEventListener("click", onAction);
      el.statusBanner.appendChild(btn);
    }
    el.statusBanner.className = `status-banner ${type === "error" ? "error" : type === "success" ? "success" : ""}`;
    el.statusBanner.classList.remove("hidden");
  }

  function hideStatus() {
    el.statusBanner.classList.add("hidden");
  }

  function parseFenGrid(fen) {
    const placement = (fen || START_FEN).split(" ")[0];
    const rows = placement.split("/");
    const grid = [];
    for (let r = 0; r < 8; r++) {
      const row = [];
      for (const ch of rows[r]) {
        if (/\d/.test(ch)) {
          const count = parseInt(ch, 10);
          for (let i = 0; i < count; i++) row.push(null);
        } else {
          row.push(ch);
        }
      }
      grid.push(row);
    }
    return grid;
  }

  function renderBoard() {
    const curMove = state.currentPly > 0 ? state.moves[state.currentPly - 1] : null;
    const fen = curMove ? curMove.fen_after : START_FEN;
    const grid = parseFenGrid(fen);
    const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
    let html = "";

    for (let visualR = 0; visualR < 8; visualR++) {
      for (let visualF = 0; visualF < 8; visualF++) {
        const boardR = state.flipped ? 7 - visualR : visualR; // 0 = rank 8
        const boardF = state.flipped ? 7 - visualF : visualF; // 0 = file a
        const engineR = 7 - boardR; // 0 = rank 1
        const isLight = (boardR + boardF) % 2 === 0;
        const piece = grid[boardR][boardF];

        const isLastMove =
          curMove &&
          ((curMove.from_sq[0] === boardF && curMove.from_sq[1] === engineR) ||
            (curMove.to_sq[0] === boardF && curMove.to_sq[1] === engineR));

        const rankLabel = visualF === 0 ? `<span class="coord-rank">${8 - boardR}</span>` : "";
        const fileLabel = visualR === 7 ? `<span class="coord-file">${files[boardF]}</span>` : "";
        const pieceHtml = piece ? pieceSvg(piece) : "";

        html += `<div class="square ${isLight ? "light" : "dark"} ${isLastMove ? "highlight" : ""}">${rankLabel}${fileLabel}${pieceHtml}</div>`;
      }
    }

    el.chessboard.innerHTML = html;

    if (state.currentPly === 0) {
      el.plyCounter.textContent = "Start";
    } else {
      const m = state.moves[state.currentPly - 1];
      const dots = m.color === "White" ? "." : "...";
      el.plyCounter.textContent = `${m.move_number}${dots} ${m.san}`;
    }
  }

  function renderSummary(summary) {
    if (!summary || summary.total === 0) {
      el.summaryPills.innerHTML = "";
      return;
    }
    const pills = [];
    if (summary.exact) pills.push(`<span class="status-pill status-exact">${summary.exact} exact</span>`);
    if (summary.normalized) pills.push(`<span class="status-pill status-normalized">${summary.normalized} formatted</span>`);
    if (summary.corrected) pills.push(`<span class="status-pill status-corrected">${summary.corrected} auto-fixed</span>`);
    if (summary.uncertain + summary.error > 0) {
      pills.push(`<span class="status-pill status-error">${summary.uncertain + summary.error} review</span>`);
    }
    el.summaryPills.innerHTML = pills.join("");
  }

  function scrollMoveWithinContainer(wrap, btn) {
    if (!wrap || !btn) return;
    const wrapRect = wrap.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const headerOffset = 34; // sticky thead height inside scoresheet-wrap
    if (btnRect.top < wrapRect.top + headerOffset) {
      wrap.scrollTop -= (wrapRect.top + headerOffset) - btnRect.top + 4;
    } else if (btnRect.bottom > wrapRect.bottom) {
      wrap.scrollTop += btnRect.bottom - wrapRect.bottom + 4;
    }
  }

  function updateScoresheetActive() {
    el.scoresheetWrap.querySelectorAll(".move-cell-btn").forEach((btn) => {
      const ply = parseInt(btn.dataset.ply, 10);
      btn.classList.toggle("active", ply === state.currentPly);
    });
    const activeBtn = el.scoresheetWrap.querySelector(".move-cell-btn.active");
    scrollMoveWithinContainer(el.scoresheetWrap, activeBtn);
  }

  function renderScoresheet() {
    if (!state.moves.length) {
      el.scoresheetWrap.innerHTML = `<p class="empty-state">Scan a scoresheet or pick a sample to see validated moves here.</p>`;
      el.moveInspector.classList.add("hidden");
      return;
    }

    const rows = [];
    for (let i = 0; i < state.moves.length; i += 2) {
      rows.push({ num: state.moves[i].move_number, w: state.moves[i], b: state.moves[i + 1] });
    }

    const renderCell = (m) => {
      if (!m) return `<td></td>`;
      const isActive = state.currentPly === m.ply;
      const diff = m.raw !== m.san ? `<span class="raw-diff">${escapeHtml(m.raw)} &rarr;</span>` : "";
      return `<td>
        <button class="move-cell-btn is-${m.status} ${isActive ? "active" : ""}" data-ply="${m.ply}" type="button">
          <span>${diff} ${escapeHtml(m.san)}</span>
        </button>
      </td>`;
    };

    const prevScrollTop = el.scoresheetWrap.scrollTop;
    el.scoresheetWrap.innerHTML = `
      <table class="scoresheet-table">
        <thead><tr><th>#</th><th>White</th><th>Black</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr><td class="move-num">${r.num}.</td>${renderCell(r.w)}${renderCell(r.b)}</tr>`).join("")}
        </tbody>
      </table>
    `;
    el.scoresheetWrap.scrollTop = prevScrollTop;

    el.scoresheetWrap.querySelectorAll(".move-cell-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPlayback();
        goToPly(parseInt(btn.dataset.ply, 10));
      });
    });

    const activeBtn = el.scoresheetWrap.querySelector(".move-cell-btn.active");
    scrollMoveWithinContainer(el.scoresheetWrap, activeBtn);
  }

  function renderInspector() {
    if (state.currentPly === 0 || !state.moves[state.currentPly - 1]) {
      el.moveInspector.classList.add("hidden");
      return;
    }
    const m = state.moves[state.currentPly - 1];
    el.moveInspector.classList.remove("hidden");
    const dots = m.color === "White" ? "." : "...";
    el.inspectorTitle.textContent = `Move ${m.move_number}${dots} ${m.san}`;

    const labels = {
      exact: "Exact Match",
      normalized: "Formatting Fixed",
      corrected: "Auto-Corrected",
      uncertain: "Uncertain — Please Check",
      error: "Illegal / Unmatched",
    };
    el.inspectorBadge.textContent = labels[m.status] || m.status;
    el.inspectorBadge.className = `status-pill status-${m.status}`;
    el.inspectorSub.textContent =
      m.raw !== m.san
        ? `Scanned as "${m.raw}" and resolved to legal move "${m.san}" (cost ${m.cost}).`
        : `Scanned as "${m.raw}" (valid legal move).`;

    el.suggestionPills.innerHTML = (m.alternatives || [])
      .map(
        (alt) =>
          `<button class="suggestion-pill" data-san="${escapeHtml(alt.san)}" type="button">${escapeHtml(alt.san)}</button>`
      )
      .join("");

    el.suggestionPills.querySelectorAll(".suggestion-pill").forEach((pill) => {
      pill.addEventListener("click", () => replaceMoveAtCurrentPly(pill.dataset.san));
    });

    el.customMoveInput.value = m.san;
  }

  function updateExportControls() {
    const hasMoves = state.moves.length > 0;
    el.importLichessBtn.disabled = !hasMoves;
    el.pgnOutput.value = state.pgn || "";

    const hasStudy = Boolean(state.settings.studyId && state.settings.lichessToken);
    el.importStudyBtn.classList.toggle("hidden", !hasStudy);
    el.importStudyBtn.disabled = !hasMoves || !hasStudy;

    if (hasMoves && state.analysisUrl) {
      el.directAnalysisLink.href = state.analysisUrl;
      el.directAnalysisLink.classList.remove("disabled");
    } else {
      el.directAnalysisLink.href = "#";
      el.directAnalysisLink.classList.add("disabled");
    }
  }

  function goToPly(ply, rebuildTable = false) {
    state.currentPly = Math.max(0, Math.min(ply, state.moves.length));
    renderBoard();
    if (rebuildTable || !el.scoresheetWrap.querySelector(".scoresheet-table")) {
      renderScoresheet();
    } else {
      updateScoresheetActive();
    }
    renderInspector();
  }

  function stopPlayback() {
    if (state.playTimer) {
      clearInterval(state.playTimer);
      state.playTimer = null;
      el.playPauseBtn.textContent = "Play";
    }
  }

  function togglePlayback() {
    if (state.playTimer) {
      stopPlayback();
      return;
    }
    if (!state.moves.length) return;
    if (state.currentPly >= state.moves.length) goToPly(0);
    el.playPauseBtn.textContent = "Pause";
    state.playTimer = setInterval(() => {
      if (state.currentPly >= state.moves.length) stopPlayback();
      else goToPly(state.currentPly + 1);
    }, 900);
  }

  function validateRawText(rawText, preservePly = false) {
    hideStatus();
    el.rawMovesInput.value = rawText;
    const t0 = performance.now();
    const data = autocorrectMoves(rawText, {
      meta: {
        white: el.metaWhite.value,
        black: el.metaBlack.value,
        event: el.metaEvent.value,
        date: el.metaDate.value,
        result: el.metaResult.value,
      },
    });
    const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;

    state.moves = data.moves;
    state.pgn = data.pgn;
    state.analysisUrl = buildAnalysisUrl(data.moves.map((m) => m.san));
    el.lichessResult.classList.add("hidden");

    const targetPly = preservePly ? Math.min(state.currentPly, state.moves.length) : state.moves.length;
    renderSummary(data.summary);
    goToPly(targetPly, true);
    updateExportControls();

    logDebug("Autocorrect & Validation", {
      elapsedMs,
      summary: data.summary,
      correctionsTrace: data.trace,
      truncatedTokens: data.truncated_tokens,
    });

    const s = data.summary;
    if (s.total === 0) {
      showStatus("No chess moves were detected in that text.", "error");
    } else if (s.error > 0 || s.uncertain > 0) {
      showStatus(
        `Parsed ${s.total} half-moves (${s.corrected} auto-corrected). ${s.error + s.uncertain} move(s) highlighted in red need a quick check.`,
        "info"
      );
    } else {
      showStatus(
        `All ${s.total} half-moves validated as a legal chess game (${s.corrected} auto-corrected, ${s.normalized} formatted)!`,
        "success"
      );
    }
  }

  function rebuildRawMovesFromState(mutator) {
    const list = state.moves.map((m) => m.san);
    mutator(list);
    const paired = [];
    for (let i = 0; i < list.length; i += 2) {
      const num = i / 2 + 1;
      paired.push(list[i + 1] ? `${num}. ${list[i]} ${list[i + 1]}` : `${num}. ${list[i]}`);
    }
    return paired.join(" ");
  }

  function replaceMoveAtCurrentPly(newSan) {
    if (state.currentPly < 1 || !newSan.trim()) return;
    const idx = state.currentPly - 1;
    const updated = rebuildRawMovesFromState((list) => {
      list[idx] = newSan.trim();
    });
    validateRawText(updated, true);
  }

  function deleteMoveAtCurrentPly() {
    if (state.currentPly < 1) return;
    const idx = state.currentPly - 1;
    const updated = rebuildRawMovesFromState((list) => {
      list.splice(idx, 1);
    });
    validateRawText(updated, true);
  }

  async function loadAndPrepareImage(file, rotationDeg = 0) {
    try {
      state.sourceFile = file;
      state.rotationDeg = rotationDeg;
      const prepared = await prepareImageDataUrl(file, rotationDeg);
      state.preparedImage = prepared;
      el.imagePreview.src = prepared.dataUrl;
      el.previewBox.classList.remove("hidden");
      logDebug("Image Prepared", prepared.stats);
    } catch (err) {
      logDebug("Image Prep Error", err.message, true);
      showStatus(err.message, "error");
    }
  }

  let activeScanController = null;

  async function scanSelectedImage() {
    if (!state.preparedImage) {
      showStatus("Please take or choose a photo of a scoresheet first.", "error");
      return;
    }
    if (activeScanController) return;

    activeScanController = new AbortController();
    el.scanImageBtn.disabled = true;
    el.rotateImageBtn.disabled = true;
    el.clearImageBtn.disabled = true;
    el.scanImageBtn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span> Scanning...`;
    el.scanOverlay.classList.remove("hidden");

    let customStage = null;
    const t0 = performance.now();
    const updateOverlay = () => {
      const sec = (performance.now() - t0) / 1000;
      el.scanElapsedText.textContent = `${sec.toFixed(1)}s`;
      if (customStage) {
        el.scanStageTitle.textContent = customStage;
      } else if (sec < 1.3) {
        const chosen = state.settings.model || "gemini-3.8-flash";
        el.scanStageTitle.textContent = `Sending photo to ${chosen}...`;
      } else if (sec < 4.5) {
        el.scanStageTitle.textContent = "Gemini Vision is reading moves...";
      } else {
        el.scanStageTitle.textContent = "Double-checking tricky columns...";
      }
    };
    updateOverlay();
    const timerId = setInterval(updateOverlay, 100);

    try {
      const { ocr, debug } = await scanScoresheetClient(state.preparedImage, state.settings, {
        signal: activeScanController.signal,
        onStage: (msg) => {
          customStage = msg;
          updateOverlay();
        },
      });
      logDebug("Vision OCR Response", debug);

      customStage = "Validating chess rules & auto-correcting...";
      updateOverlay();

      if (ocr.white) el.metaWhite.value = ocr.white;
      if (ocr.black) el.metaBlack.value = ocr.black;
      if (ocr.event) el.metaEvent.value = ocr.event;
      if (ocr.date) el.metaDate.value = ocr.date;
      if (ocr.result) el.metaResult.value = ocr.result;

      validateRawText(ocr.moves_text || "", false);
      if (ocr.notes) {
        logDebug("OCR Notes", ocr.notes);
      }

      const totalSec = ((performance.now() - t0) / 1000).toFixed(1);
      const count = state.moves.length;
      if (count > 0) {
        const prefix = `Scanned in ${totalSec}s (${debug.model})`;
        const curText = el.statusBanner.textContent;
        const isSuccess = el.statusBanner.classList.contains("success");
        showStatus(
          `${prefix} — ${curText}`,
          isSuccess ? "success" : "info",
          window.innerWidth < 1180 ? "View Board" : null,
          () => document.querySelector(".board-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })
        );
      }
    } catch (err) {
      if (err.name === "AbortError") {
        logDebug("Vision OCR Cancelled", "User cancelled scan.");
        showStatus("Scan cancelled.", "info");
      } else {
        logDebug("Vision OCR Error", err.message, true);
        const needsPin = err.status === 401 || /X-App-Pin|passcode/i.test(err.message);
        showStatus(
          needsPin ? "Invalid or missing Family PIN. Tap Open Settings to enter it." : err.message,
          "error",
          needsPin ? "Open Settings" : null,
          needsPin ? openSettingsModal : null
        );
      }
    } finally {
      clearInterval(timerId);
      activeScanController = null;
      el.scanOverlay.classList.add("hidden");
      el.scanImageBtn.disabled = false;
      el.rotateImageBtn.disabled = false;
      el.clearImageBtn.disabled = false;
      el.scanImageBtn.textContent = "Scan Handwriting & Auto-Fix";
    }
  }

  el.cancelScanBtn.addEventListener("click", () => {
    if (activeScanController) activeScanController.abort();
  });

  async function importToLichess(useStudy = false) {
    if (!state.pgn) return;
    const btn = useStudy ? el.importStudyBtn : el.importLichessBtn;
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Sending to Lichess...";

    try {
      const res = useStudy
        ? await importPgnToStudy(
            state.pgn,
            state.settings.studyId,
            state.settings.lichessToken,
            `${el.metaWhite.value} vs ${el.metaBlack.value}`
          )
        : await importGameToLichess(state.pgn, state.settings.lichessToken);

      logDebug("Lichess API Response", res.debug);
      el.lichessResult.innerHTML = `
        <strong>Loaded into Lichess!</strong><br/>
        <a href="${escapeHtml(res.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(res.url)}</a>
      `;
      el.lichessResult.classList.remove("hidden");
    } catch (err) {
      logDebug("Lichess API Error", err.message, true);
      showStatus(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  // Event wiring
  el.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      el.tabs.forEach((t) => t.classList.remove("active"));
      el.tabContents.forEach((c) => c.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById(tab.dataset.tab).classList.add("active");
    });
  });

  el.cameraInput.addEventListener("change", (e) => {
    if (e.target.files[0]) loadAndPrepareImage(e.target.files[0], 0);
  });
  el.libraryInput.addEventListener("change", (e) => {
    if (e.target.files[0]) loadAndPrepareImage(e.target.files[0], 0);
  });

  el.dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.dropzone.classList.add("dragover");
  });
  el.dropzone.addEventListener("dragleave", () => el.dropzone.classList.remove("dragover"));
  el.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropzone.classList.remove("dragover");
    if (e.dataTransfer.files[0]) loadAndPrepareImage(e.dataTransfer.files[0], 0);
  });

  el.rotateImageBtn.addEventListener("click", () => {
    if (!state.sourceFile) return;
    loadAndPrepareImage(state.sourceFile, (state.rotationDeg + 90) % 360);
  });

  el.clearImageBtn.addEventListener("click", () => {
    state.sourceFile = null;
    state.preparedImage = null;
    state.rotationDeg = 0;
    el.cameraInput.value = "";
    el.libraryInput.value = "";
    el.previewBox.classList.add("hidden");
  });

  el.scanImageBtn.addEventListener("click", scanSelectedImage);
  el.validateTextBtn.addEventListener("click", () => validateRawText(el.rawMovesInput.value, false));

  el.sampleBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const sample = SAMPLES[btn.dataset.sample];
      if (!sample) return;
      el.metaWhite.value = sample.white;
      el.metaBlack.value = sample.black;
      el.metaEvent.value = sample.event;
      el.metaResult.value = sample.result;
      validateRawText(sample.raw_text, false);
    });
  });

  [el.metaWhite, el.metaBlack, el.metaEvent, el.metaDate, el.metaResult].forEach((input) => {
    input.addEventListener("change", () => {
      if (state.moves.length) validateRawText(el.rawMovesInput.value, true);
    });
  });

  el.flipBoardBtn.addEventListener("click", () => {
    state.flipped = !state.flipped;
    renderBoard();
  });

  el.firstMoveBtn.addEventListener("click", () => { stopPlayback(); goToPly(0); });
  el.prevMoveBtn.addEventListener("click", () => { stopPlayback(); goToPly(state.currentPly - 1); });
  el.nextMoveBtn.addEventListener("click", () => { stopPlayback(); goToPly(state.currentPly + 1); });
  el.lastMoveBtn.addEventListener("click", () => { stopPlayback(); goToPly(state.moves.length); });
  el.playPauseBtn.addEventListener("click", togglePlayback);

  document.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.key === "ArrowLeft") { stopPlayback(); goToPly(state.currentPly - 1); }
    if (e.key === "ArrowRight") { stopPlayback(); goToPly(state.currentPly + 1); }
  });

  el.applyCustomMoveBtn.addEventListener("click", () => replaceMoveAtCurrentPly(el.customMoveInput.value));
  el.deleteMoveBtn.addEventListener("click", deleteMoveAtCurrentPly);
  el.importLichessBtn.addEventListener("click", () => importToLichess(false));
  el.importStudyBtn.addEventListener("click", () => importToLichess(true));

  el.copyPgnBtn.addEventListener("click", async () => {
    if (!state.pgn) return;
    await navigator.clipboard.writeText(state.pgn);
    el.copyPgnBtn.textContent = "Copied!";
    setTimeout(() => (el.copyPgnBtn.textContent = "Copy PGN"), 1500);
  });

  el.downloadPgnBtn.addEventListener("click", () => {
    if (!state.pgn) return;
    const blob = new Blob([state.pgn], { type: "application/x-chess-pgn" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "scoresheet-game.pgn";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  const isDebugMode = new URLSearchParams(window.location.search).get("debug") === "1";
  if (isDebugMode) {
    el.debugToggleBtn.classList.remove("hidden");
  }

  // Debug console controls (shown only when ?debug=1)
  el.debugToggleBtn.addEventListener("click", () => {
    el.debugDrawer.classList.toggle("hidden");
    if (!el.debugDrawer.classList.contains("hidden")) {
      el.debugDrawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });
  el.closeDebugBtn.addEventListener("click", () => el.debugDrawer.classList.add("hidden"));
  el.clearDebugBtn.addEventListener("click", () => {
    state.debugEntries = [];
    el.debugCountBadge.textContent = "0";
    el.debugLogs.innerHTML = `<div class="muted">Logs cleared.</div>`;
  });
  el.copyDebugBtn.addEventListener("click", async () => {
    const text = state.debugEntries
      .map((e) => `[${e.time}] ${e.title}\n${e.detail}`)
      .join("\n\n---\n\n");
    await navigator.clipboard.writeText(text || "No debug logs.");
    el.copyDebugBtn.textContent = "Copied!";
    setTimeout(() => (el.copyDebugBtn.textContent = "Copy Log"), 1500);
  });

  // Settings modal (with fallback for browsers where <dialog>.showModal is unavailable)
  function openSettingsModal() {
    el.settingProxyPin.value = state.settings.proxyPin;
    el.settingModel.value = state.settings.model;
    el.settingLichessToken.value = state.settings.lichessToken;
    el.settingStudyId.value = state.settings.studyId;
    el.settingsTestStatus.classList.add("hidden");
    if (typeof el.settingsModal.showModal === "function") {
      if (!el.settingsModal.open) el.settingsModal.showModal();
    } else {
      el.settingsModal.setAttribute("open", "open");
    }
  }

  function closeSettingsModal() {
    if (typeof el.settingsModal.close === "function") {
      el.settingsModal.close();
    } else {
      el.settingsModal.removeAttribute("open");
    }
  }

  el.settingsBtn.addEventListener("click", openSettingsModal);

  const closeSettingsBtn = document.getElementById("closeSettingsBtn");
  if (closeSettingsBtn) {
    closeSettingsBtn.addEventListener("click", (e) => {
      e.preventDefault();
      closeSettingsModal();
    });
  }

  el.testSettingsBtn.addEventListener("click", async () => {
    const proxyPin = el.settingProxyPin.value.trim();
    const model = el.settingModel.value.trim() || "gemini-3.8-flash";

    const showTest = (msg, ok) => {
      el.settingsTestStatus.textContent = msg;
      el.settingsTestStatus.className = `status-banner ${ok ? "success" : "error"}`;
      el.settingsTestStatus.classList.remove("hidden");
    };

    try {
      await testWorkerConnection({ proxyPin, model });
      showTest("Connected to family Worker! PIN & CORS look good.", true);
    } catch (err) {
      showTest(`Connection failed: ${err.message}`, false);
    }
  });

  el.saveSettingsBtn.addEventListener("click", () => {
    state.settings.proxyPin = el.settingProxyPin.value.trim();
    state.settings.model = el.settingModel.value.trim();
    state.settings.lichessToken = el.settingLichessToken.value.trim();
    state.settings.studyId = el.settingStudyId.value.trim();

    localStorage.setItem("css_proxy_pin", state.settings.proxyPin);
    localStorage.setItem("css_model", state.settings.model);
    localStorage.setItem("css_lichess_token", state.settings.lichessToken);
    localStorage.setItem("css_study_id", state.settings.studyId);

    updateExportControls();
    closeSettingsModal();
    logDebug("Settings Saved", {
      hasFamilyPin: Boolean(state.settings.proxyPin),
      model: state.settings.model || "gemini-3.8-flash",
      hasLichessToken: Boolean(state.settings.lichessToken),
      studyId: state.settings.studyId || "(none)",
    });
  });

  window.addEventListener("error", (e) => {
    logDebug("Runtime Error", `${e.message} (${e.filename}:${e.lineno})`, true);
  });

  updateExportControls();
  renderBoard();
})();

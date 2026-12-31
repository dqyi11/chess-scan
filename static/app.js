(() => {
  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  const SAMPLES = {
    messy: {
      label: "Sample 1: Messy Handwriting Typos",
      raw_text: "1. e4 c5 2. Wf3 Nc6 3. Bb5 g6 4. 0-0 Bg7 5. c3 nf6 6. d4 ed4 7. cxd4 e6",
      white: "Leo (Age 9)",
      black: "Club Opponent",
      event: "Saturday Junior Rapid",
      result: "*",
    },
    lookahead: {
      label: "Sample 2: Lookahead Auto-Fix (e3 -> c3)",
      raw_text: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. e3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5",
      white: "Leo (Age 9)",
      black: "Maya",
      event: "Practice Game",
      result: "*",
    },
    scholars: {
      label: "Sample 3: Quick Mate",
      raw_text: "1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0",
      white: "Leo (Age 9)",
      black: "Friend",
      event: "Casual Blitz",
      result: "1-0",
    },
  };

  // Crisp inline SVG chess pieces (Cburnett-inspired clean silhouettes, zero external CDN needed)
  function pieceSvg(piece) {
    const isWhite = piece === piece.toUpperCase();
    const fill = isWhite ? "#ffffff" : "#1f1f1f";
    const stroke = isWhite ? "#1f1f1f" : "#1f1f1f";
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
    selectedFile: null,
    moves: [], // [{ply, move_number, color, raw, san, status, cost, fen_before, fen_after, alternatives}]
    pgn: "",
    analysisUrl: "",
    currentPly: 0, // 0 = starting position, N = after moves[N-1]
    flipped: false,
    playTimer: null,
    settings: {
      provider: localStorage.getItem("css_provider") || "gemini",
      apiKey: localStorage.getItem("css_api_key") || "",
      model: localStorage.getItem("css_model") || "",
      lichessToken: localStorage.getItem("css_lichess_token") || "",
      studyId: localStorage.getItem("css_study_id") || "",
    },
    envStatus: {
      has_gemini_key: false,
      has_openai_key: false,
      has_lichess_token: false,
    },
  };

  // DOM refs
  const el = {
    tabs: document.querySelectorAll(".tab"),
    tabContents: document.querySelectorAll(".tab-content"),
    imageInput: document.getElementById("imageInput"),
    dropzone: document.querySelector(".upload-dropzone"),
    previewBox: document.getElementById("previewBox"),
    imagePreview: document.getElementById("imagePreview"),
    scanImageBtn: document.getElementById("scanImageBtn"),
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
    settingsBtn: document.getElementById("settingsBtn"),
    settingsModal: document.getElementById("settingsModal"),
    settingProvider: document.getElementById("settingProvider"),
    settingApiKey: document.getElementById("settingApiKey"),
    settingModel: document.getElementById("settingModel"),
    settingLichessToken: document.getElementById("settingLichessToken"),
    settingStudyId: document.getElementById("settingStudyId"),
    saveSettingsBtn: document.getElementById("saveSettingsBtn"),
    envKeyHint: document.getElementById("envKeyHint"),
  };

  function showStatus(msg, type = "info") {
    el.statusBanner.textContent = msg;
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
    return grid; // grid[0] is rank 8, grid[7] is rank 1
  }

  function renderBoard() {
    const fen = state.currentPly === 0
      ? START_FEN
      : state.moves[state.currentPly - 1]?.fen_after || START_FEN;

    const grid = parseFenGrid(fen);
    const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
    let html = "";

    for (let visualR = 0; visualR < 8; visualR++) {
      for (let visualF = 0; visualF < 8; visualF++) {
        const boardR = state.flipped ? 7 - visualR : visualR;
        const boardF = state.flipped ? 7 - visualF : visualF;
        const isLight = (boardR + boardF) % 2 === 0;
        const piece = grid[boardR][boardF];

        const rankLabel = visualF === 0 ? `<span class="coord-rank">${8 - boardR}</span>` : "";
        const fileLabel = visualR === 7 ? `<span class="coord-file">${files[boardF]}</span>` : "";
        const pieceHtml = piece ? pieceSvg(piece) : "";

        html += `<div class="square ${isLight ? "light" : "dark"}">${rankLabel}${fileLabel}${pieceHtml}</div>`;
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

  function renderScoresheet() {
    if (!state.moves.length) {
      el.scoresheetWrap.innerHTML = `<p class="empty-state">Scan a scoresheet or pick a sample to see validated moves here.</p>`;
      el.moveInspector.classList.add("hidden");
      return;
    }

    const rows = [];
    for (let i = 0; i < state.moves.length; i += 2) {
      const w = state.moves[i];
      const b = state.moves[i + 1];
      rows.push({ num: w.move_number, w, b });
    }

    const renderCell = (m) => {
      if (!m) return `<td></td>`;
      const isActive = state.currentPly === m.ply;
      const statusCls = `is-${m.status}`;
      const diff = m.raw !== m.san ? `<span class="raw-diff">${escapeHtml(m.raw)} &rarr;</span>` : "";
      return `<td>
        <button class="move-cell-btn ${statusCls} ${isActive ? "active" : ""}" data-ply="${m.ply}" type="button">
          <span>${diff} ${escapeHtml(m.san)}</span>
        </button>
      </td>`;
    };

    el.scoresheetWrap.innerHTML = `
      <table class="scoresheet-table">
        <thead>
          <tr><th>#</th><th>White</th><th>Black</th></tr>
        </thead>
        <tbody>
          ${rows.map((r) => `<tr><td class="move-num">${r.num}.</td>${renderCell(r.w)}${renderCell(r.b)}</tr>`).join("")}
        </tbody>
      </table>
    `;

    el.scoresheetWrap.querySelectorAll(".move-cell-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPlayback();
        goToPly(parseInt(btn.dataset.ply, 10));
      });
    });

    const activeBtn = el.scoresheetWrap.querySelector(".move-cell-btn.active");
    if (activeBtn) {
      activeBtn.scrollIntoView({ block: "nearest" });
    }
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

    if (m.raw !== m.san) {
      el.inspectorSub.textContent = `Scanned as "${m.raw}" and resolved to legal move "${m.san}".`;
    } else {
      el.inspectorSub.textContent = `Scanned as "${m.raw}" (valid legal move).`;
    }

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

    const hasStudy = Boolean(state.settings.studyId && (state.settings.lichessToken || state.envStatus.has_lichess_token));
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

  function goToPly(ply) {
    state.currentPly = Math.max(0, Math.min(ply, state.moves.length));
    renderBoard();
    renderScoresheet();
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
    if (state.currentPly >= state.moves.length) {
      goToPly(0);
    }
    el.playPauseBtn.textContent = "Pause";
    state.playTimer = setInterval(() => {
      if (state.currentPly >= state.moves.length) {
        stopPlayback();
      } else {
        goToPly(state.currentPly + 1);
      }
    }, 900);
  }

  function applyValidationResponse(data, preservePly = false) {
    state.moves = data.moves || [];
    state.pgn = data.pgn || "";
    state.analysisUrl = data.analysis_url || "";
    el.lichessResult.classList.add("hidden");

    const targetPly = preservePly ? Math.min(state.currentPly, state.moves.length) : state.moves.length;
    renderSummary(data.summary);
    goToPly(targetPly);
    updateExportControls();

    const s = data.summary || {};
    if (s.total === 0) {
      showStatus("No chess moves were detected in that text.", "error");
    } else if (s.error > 0 || s.uncertain > 0) {
      showStatus(
        `Parsed ${s.total} half-moves (${s.corrected || 0} auto-corrected). ${s.error + s.uncertain} move(s) highlighted in red need a quick check.`,
        "info"
      );
    } else {
      showStatus(
        `All ${s.total} half-moves validated as a legal chess game (${s.corrected || 0} auto-corrected, ${s.normalized || 0} formatted)!`,
        "success"
      );
    }
  }

  async function validateRawText(rawText, preservePly = false) {
    hideStatus();
    el.rawMovesInput.value = rawText;
    try {
      const resp = await fetch("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          raw_text: rawText,
          white: el.metaWhite.value,
          black: el.metaBlack.value,
          event: el.metaEvent.value,
          date: el.metaDate.value,
          result: el.metaResult.value,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || "Validation failed");
      applyValidationResponse(data, preservePly);
    } catch (err) {
      showStatus(err.message, "error");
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

  async function scanSelectedImage() {
    if (!state.selectedFile || !el.imagePreview.src) {
      showStatus("Please select or take a photo of a scoresheet first.", "error");
      return;
    }
    el.scanImageBtn.disabled = true;
    el.scanImageBtn.textContent = "Scanning handwriting...";
    showStatus("Uploading photo to Vision OCR and validating moves...", "info");

    try {
      const resp = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_base64: el.imagePreview.src,
          provider: state.settings.provider || null,
          api_key: state.settings.apiKey || null,
          model: state.settings.model || null,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || "Scan failed");

      if (data.ocr) {
        el.rawMovesInput.value = data.ocr.moves_text || "";
        if (data.ocr.white) el.metaWhite.value = data.ocr.white;
        if (data.ocr.black) el.metaBlack.value = data.ocr.black;
        if (data.ocr.event) el.metaEvent.value = data.ocr.event;
        if (data.ocr.date) el.metaDate.value = data.ocr.date;
        if (data.ocr.result) el.metaResult.value = data.ocr.result;
      }
      applyValidationResponse(data, false);
    } catch (err) {
      showStatus(err.message, "error");
    } finally {
      el.scanImageBtn.disabled = false;
      el.scanImageBtn.textContent = "Scan Handwriting & Auto-Fix";
    }
  }

  async function importToLichess(useStudy = false) {
    if (!state.pgn) return;
    const btn = useStudy ? el.importStudyBtn : el.importLichessBtn;
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Sending to Lichess...";

    try {
      const payload = {
        pgn: state.pgn,
        token: state.settings.lichessToken || null,
      };
      if (useStudy) {
        payload.study_id = state.settings.studyId;
        payload.chapter_name = `${el.metaWhite.value} vs ${el.metaBlack.value}`;
      }
      const resp = await fetch("/api/lichess/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || "Lichess import failed");

      el.lichessResult.innerHTML = `
        <strong>Loaded into Lichess!</strong><br/>
        <a href="${escapeHtml(data.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(data.url)}</a>
      `;
      el.lichessResult.classList.remove("hidden");
    } catch (err) {
      showStatus(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  function handleFileSelection(file) {
    if (!file) return;
    state.selectedFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      el.imagePreview.src = e.target.result;
      el.previewBox.classList.remove("hidden");
    };
    reader.readAsDataURL(file);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Event listeners
  el.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      el.tabs.forEach((t) => t.classList.remove("active"));
      el.tabContents.forEach((c) => c.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById(tab.dataset.tab).classList.add("active");
    });
  });

  el.imageInput.addEventListener("change", (e) => handleFileSelection(e.target.files[0]));
  el.dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.dropzone.classList.add("dragover");
  });
  el.dropzone.addEventListener("dragleave", () => el.dropzone.classList.remove("dragover"));
  el.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropzone.classList.remove("dragover");
    handleFileSelection(e.dataTransfer.files[0]);
  });

  el.clearImageBtn.addEventListener("click", () => {
    state.selectedFile = null;
    el.imageInput.value = "";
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

  // Settings Modal
  el.settingsBtn.addEventListener("click", () => {
    el.settingProvider.value = state.settings.provider;
    el.settingApiKey.value = state.settings.apiKey;
    el.settingModel.value = state.settings.model;
    el.settingLichessToken.value = state.settings.lichessToken;
    el.settingStudyId.value = state.settings.studyId;
    el.settingsModal.showModal();
  });

  el.saveSettingsBtn.addEventListener("click", () => {
    state.settings.provider = el.settingProvider.value;
    state.settings.apiKey = el.settingApiKey.value.trim();
    state.settings.model = el.settingModel.value.trim();
    state.settings.lichessToken = el.settingLichessToken.value.trim();
    state.settings.studyId = el.settingStudyId.value.trim();

    localStorage.setItem("css_provider", state.settings.provider);
    localStorage.setItem("css_api_key", state.settings.apiKey);
    localStorage.setItem("css_model", state.settings.model);
    localStorage.setItem("css_lichess_token", state.settings.lichessToken);
    localStorage.setItem("css_study_id", state.settings.studyId);

    updateExportControls();
    el.settingsModal.close();
  });

  // Init
  fetch("/api/health")
    .then((r) => r.json())
    .then((info) => {
      state.envStatus = info;
      if (info.has_gemini_key || info.has_openai_key) {
        el.envKeyHint.textContent = "(Server env key detected)";
      }
      updateExportControls();
    })
    .catch(() => {});

  renderBoard();
})();

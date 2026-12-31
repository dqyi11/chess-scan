(function (global) {
  "use strict";

  function buildAnalysisUrl(sans) {
    if (!sans || sans.length === 0) return "https://lichess.org/analysis";
    const parts = [];
    for (let i = 0; i < sans.length; i++) {
      if (i % 2 === 0) parts.push(`${Math.floor(i / 2) + 1}.${sans[i]}`);
      else parts.push(sans[i]);
    }
    const encoded = encodeURIComponent(parts.join("_")).replace(/%2E/g, ".").replace(/%2B/g, "+").replace(/%23/g, "#").replace(/%3D/g, "=");
    return `https://lichess.org/analysis/pgn/${encoded}`;
  }

  async function importGameToLichess(pgn, token) {
    const headers = { Accept: "application/json" };
    if (token && token.trim()) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    const t0 = performance.now();
    const body = new URLSearchParams({ pgn });
    const resp = await fetch("https://lichess.org/api/import", {
      method: "POST",
      headers,
      body,
    });
    const elapsedMs = Math.round(performance.now() - t0);
    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`Lichess /api/import failed (${resp.status}, ${elapsedMs}ms): ${text}`);
    }
    const data = JSON.parse(text);
    return {
      id: data.id || "",
      url: data.url || "",
      debug: { endpoint: "POST https://lichess.org/api/import", status: resp.status, elapsedMs, response: data },
    };
  }

  async function importPgnToStudy(pgn, studyId, token, chapterName) {
    const cleanToken = (token || "").trim();
    if (!cleanToken) {
      throw new Error("Saving to a Lichess Study requires a Lichess Personal Access Token (study:write scope) in Settings.");
    }
    const cleanStudyId = (studyId || "").trim().replace(/\/+$/, "").split("/").pop();
    if (!cleanStudyId) {
      throw new Error("Please enter a valid Lichess Study ID in Settings.");
    }

    const url = `https://lichess.org/api/study/${encodeURIComponent(cleanStudyId)}/import-pgn`;
    const body = new URLSearchParams({ pgn });
    if (chapterName && chapterName.trim()) {
      body.set("name", chapterName.trim());
    }

    const t0 = performance.now();
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: "application/json",
      },
      body,
    });
    const elapsedMs = Math.round(performance.now() - t0);
    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`Lichess Study import failed (${resp.status}, ${elapsedMs}ms): ${text}`);
    }
    const data = JSON.parse(text);
    const chapters = data.chapters || [];
    const lastId = chapters.length ? chapters[chapters.length - 1].id : "";
    const studyUrl = lastId
      ? `https://lichess.org/study/${cleanStudyId}/${lastId}`
      : `https://lichess.org/study/${cleanStudyId}`;

    return {
      study_id: cleanStudyId,
      url: studyUrl,
      chapters_added: chapters.length,
      debug: { endpoint: `POST ${url}`, status: resp.status, elapsedMs, chaptersCount: chapters.length },
    };
  }

  global.LichessClient = {
    buildAnalysisUrl,
    importGameToLichess,
    importPgnToStudy,
  };
})(typeof window !== "undefined" ? window : globalThis);

(function (global) {
  "use strict";

  const WORKER_URL = "https://chess-scoresheet-proxy.dqyi11.workers.dev";

  function extractJsonPayload(text) {
    let cleaned = String(text || "").trim();
    const fenceMatch = cleaned.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
    if (fenceMatch) {
      cleaned = fenceMatch[1];
    } else {
      const braceMatch = cleaned.match(/\{[\s\S]*\}/);
      if (braceMatch) cleaned = braceMatch[0];
    }
    const data = JSON.parse(cleaned);
    return {
      moves_text: String(data.moves_text || "").trim(),
      white: String(data.white || "").trim(),
      black: String(data.black || "").trim(),
      event: String(data.event || "").trim(),
      date: String(data.date || "").trim(),
      result: String(data.result || "*").trim() || "*",
      notes: String(data.notes || "").trim(),
    };
  }

  function prepareImageDataUrl(fileOrDataUrl, rotationDeg = 0, maxDim = 1600) {
    return new Promise((resolve, reject) => {
      const loadSrc = (src, origSize) => {
        const img = new Image();
        img.onload = () => {
          const rad = ((rotationDeg % 360) * Math.PI) / 180;
          const swap = rotationDeg % 180 !== 0;
          const srcW = img.naturalWidth || img.width;
          const srcH = img.naturalHeight || img.height;

          let targetW = swap ? srcH : srcW;
          let targetH = swap ? srcW : srcH;
          if (Math.max(targetW, targetH) > maxDim) {
            const scale = maxDim / Math.max(targetW, targetH);
            targetW = Math.round(targetW * scale);
            targetH = Math.round(targetH * scale);
          }

          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.translate(targetW / 2, targetH / 2);
          ctx.rotate(rad);
          const drawW = swap ? targetH : targetW;
          const drawH = swap ? targetW : targetH;
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

          const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
          const base64 = dataUrl.split(",", 2)[1];
          resolve({
            dataUrl,
            base64,
            mimeType: "image/jpeg",
            stats: {
              origWidth: srcW,
              origHeight: srcH,
              origBytes: origSize || null,
              outWidth: targetW,
              outHeight: targetH,
              outBytes: Math.round((base64.length * 3) / 4),
              rotationDeg,
            },
          });
        };
        img.onerror = () => reject(new Error("Could not decode image in browser."));
        img.src = src;
      };

      if (typeof fileOrDataUrl === "string") {
        loadSrc(fileOrDataUrl, null);
      } else {
        const reader = new FileReader();
        reader.onload = (e) => loadSrc(e.target.result, fileOrDataUrl.size);
        reader.onerror = () => reject(new Error("Failed to read selected image file."));
        reader.readAsDataURL(fileOrDataUrl);
      }
    });
  }

  async function testWorkerConnection(settings = {}) {
    const model = (settings.model || "gemini-3.8-flash").trim();
    const headers = { "Content-Type": "application/json" };
    if (settings.proxyPin && settings.proxyPin.trim()) {
      headers["X-App-Pin"] = settings.proxyPin.trim();
    }
    const resp = await fetch(WORKER_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({ ping: true, model }),
    });
    const text = await resp.text();
    if (resp.ok || (resp.status === 400 && text.includes("Missing imageBase64"))) {
      return { ok: true, status: resp.status, detail: text };
    }
    throw new Error(`HTTP ${resp.status}: ${text}`);
  }

  function abortableSleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const id = setTimeout(() => {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(id);
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  async function scanScoresheetClient(prepared, settings = {}, options = {}) {
    const chosenModel = (settings.model || "gemini-3.8-flash").trim();
    const headers = { "Content-Type": "application/json" };
    if (settings.proxyPin && settings.proxyPin.trim()) {
      headers["X-App-Pin"] = settings.proxyPin.trim();
    }

    const onStage = typeof options.onStage === "function" ? options.onStage : () => {};
    const t0 = performance.now();

    const doRequest = () =>
      fetch(WORKER_URL, {
        method: "POST",
        headers,
        signal: options.signal,
        body: JSON.stringify({
          imageBase64: prepared.base64,
          mimeType: prepared.mimeType,
          model: chosenModel,
        }),
      });

    let resp = await doRequest();

    // If Worker/Gemini is throttled or busy (429/503), wait with backoff and retry the same flow
    const clientBackoffs = [3500, 6500];
    for (let i = 0; i < clientBackoffs.length && (resp.status === 503 || resp.status === 429); i++) {
      const waitSec = (clientBackoffs[i] / 1000).toFixed(1);
      onStage(`Gemini busy (${resp.status}) — waiting ${waitSec}s & retrying...`);
      await abortableSleep(clientBackoffs[i], options.signal);
      onStage(`Retrying ${chosenModel} (attempt ${i + 2})...`);
      resp = await doRequest();
    }

    const elapsedMs = Math.round(performance.now() - t0);
    const respText = await resp.text();
    if (!resp.ok) {
      let friendly = `Worker ${resp.status} (${elapsedMs}ms): ${respText}`;
      try {
        const errJson = JSON.parse(respText);
        const attemptsStr = Array.isArray(errJson.attempts)
          ? ` after ${errJson.attempts.length} attempt(s) [${errJson.attempts.map((a) => `${a.model}:${a.status}`).join(", ")}]`
          : "";
        let innerMsg = errJson.error || `HTTP ${resp.status}`;
        if (errJson.detail) {
          try {
            const inner = JSON.parse(errJson.detail);
            if (inner?.error?.message) innerMsg = inner.error.message;
          } catch {
            // keep outer message
          }
        }
        friendly = `Gemini error (${resp.status})${attemptsStr}: ${innerMsg}`;
      } catch {
        // raw text fallback
      }
      const err = new Error(friendly);
      err.status = resp.status;
      throw err;
    }

    const json = JSON.parse(respText);
    const rawContent = json.rawModelText || "";
    const parsed = extractJsonPayload(rawContent);
    return {
      ocr: parsed,
      debug: {
        workerUrl: WORKER_URL,
        model: json.model || chosenModel,
        status: resp.status,
        elapsedMs,
        upstreamElapsedMs: json.elapsedMs,
        attempts: json.attempts || null,
        imageStats: prepared.stats,
        rawModelText: rawContent,
      },
    };
  }

  global.OcrClient = {
    WORKER_URL,
    prepareImageDataUrl,
    scanScoresheetClient,
    testWorkerConnection,
    extractJsonPayload,
  };
})(typeof window !== "undefined" ? window : globalThis);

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

  function prepareImageDataUrl(fileOrDataUrl, rotationDeg = 0, maxDim = 2048) {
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

          const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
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

  async function scanScoresheetClient(prepared, settings = {}, options = {}) {
    const chosenModel = (settings.model || "gemini-3.8-flash").trim();
    const headers = { "Content-Type": "application/json" };
    if (settings.proxyPin && settings.proxyPin.trim()) {
      headers["X-App-Pin"] = settings.proxyPin.trim();
    }

    const onStage = typeof options.onStage === "function" ? options.onStage : () => {};
    const t0 = performance.now();

    let resp = await fetch(WORKER_URL, {
      method: "POST",
      headers,
      signal: options.signal,
      body: JSON.stringify({
        imageBase64: prepared.base64,
        mimeType: prepared.mimeType,
        model: chosenModel,
      }),
    });

    // Brief client-side retry if Worker/Gemini hits a transient 503
    if (resp.status === 503) {
      onStage("Model busy — retrying with backup Gemini model...");
      await new Promise((r) => setTimeout(r, 900));
      resp = await fetch(WORKER_URL, {
        method: "POST",
        headers,
        signal: options.signal,
        body: JSON.stringify({
          imageBase64: prepared.base64,
          mimeType: prepared.mimeType,
          model: chosenModel,
        }),
      });
    }

    const elapsedMs = Math.round(performance.now() - t0);
    const respText = await resp.text();
    if (!resp.ok) {
      const err = new Error(`Worker ${resp.status} (${elapsedMs}ms): ${respText}`);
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

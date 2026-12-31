(function (global) {
  "use strict";

  const SCORESHEET_PROMPT = `You are reading a photo of a handwritten chess scoresheet.
Carefully transcribe every move in order (White then Black for each move number).

Rules:
1. Scoresheets typically have move numbers 1, 2, 3... with a White column and a Black column (sometimes wrapped across multiple side-by-side columns). Read in strict move-number order.
2. If a move is crossed out and rewritten, transcribe ONLY the final intended move.
3. Preserve standard algebraic notation as best you can (e.g. e4, Nf3, Bb5, O-O, O-O-O, exd5, Qxf7#, e8=Q). If a character is ambiguous, give your best reading (our chess rules engine will auto-correct small handwriting ambiguities).
4. Also extract header fields if visible (White player, Black player, Event/Tournament, Date, Result like 1-0, 0-1, 1/2-1/2).

Return ONLY valid JSON with this exact schema (no markdown fences):
{
  "moves_text": "1. e4 e5 2. Nf3 Nc6 ...",
  "white": "Player name or empty string",
  "black": "Player name or empty string",
  "event": "Event name or empty string",
  "date": "YYYY.MM.DD or empty string",
  "result": "1-0, 0-1, 1/2-1/2, or *",
  "notes": "Brief note if any part of the sheet was illegible or cut off"
}`;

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

  async function scanWithGemini(prepared, apiKey, model) {
    const chosenModel = (model || "gemini-3.8-flash").trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent`;
    const t0 = performance.now();

    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { inline_data: { mime_type: prepared.mimeType, data: prepared.base64 } },
              { text: SCORESHEET_PROMPT },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    const elapsedMs = Math.round(performance.now() - t0);
    const respText = await resp.text();
    if (!resp.ok) {
      throw new Error(`Gemini API ${resp.status} (${elapsedMs}ms): ${respText}`);
    }

    const json = JSON.parse(respText);
    const rawContent = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = extractJsonPayload(rawContent);
    return {
      ocr: parsed,
      debug: {
        provider: "gemini",
        model: chosenModel,
        status: resp.status,
        elapsedMs,
        imageStats: prepared.stats,
        rawModelText: rawContent,
      },
    };
  }

  async function scanWithOpenAI(prepared, apiKey, model) {
    const chosenModel = (model || "gpt-4o-mini").trim();
    const t0 = performance.now();

    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: SCORESHEET_PROMPT },
              { type: "image_url", image_url: { url: prepared.dataUrl } },
            ],
          },
        ],
      }),
    });

    const elapsedMs = Math.round(performance.now() - t0);
    const respText = await resp.text();
    if (!resp.ok) {
      throw new Error(`OpenAI API ${resp.status} (${elapsedMs}ms): ${respText}`);
    }

    const json = JSON.parse(respText);
    const rawContent = json?.choices?.[0]?.message?.content || "";
    const parsed = extractJsonPayload(rawContent);
    return {
      ocr: parsed,
      debug: {
        provider: "openai",
        model: chosenModel,
        status: resp.status,
        elapsedMs,
        imageStats: prepared.stats,
        rawModelText: rawContent,
      },
    };
  }

  async function scanWithProxy(prepared, proxyUrl, appPin, model) {
    const cleanUrl = (proxyUrl || "").trim();
    if (!cleanUrl) {
      throw new Error("Please enter your Cloudflare Worker Proxy URL in Settings (gear icon).");
    }
    const chosenModel = (model || "gemini-3.8-flash").trim();
    const headers = { "Content-Type": "application/json" };
    if (appPin && appPin.trim()) {
      headers["X-App-Pin"] = appPin.trim();
    }

    const t0 = performance.now();
    const resp = await fetch(cleanUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        imageBase64: prepared.base64,
        mimeType: prepared.mimeType,
        model: chosenModel,
      }),
    });

    const elapsedMs = Math.round(performance.now() - t0);
    const respText = await resp.text();
    if (!resp.ok) {
      throw new Error(`Proxy ${resp.status} (${elapsedMs}ms): ${respText}`);
    }

    const json = JSON.parse(respText);
    const rawContent = json.rawModelText || "";
    const parsed = extractJsonPayload(rawContent);
    return {
      ocr: parsed,
      debug: {
        provider: "proxy",
        proxyUrl: cleanUrl,
        model: json.model || chosenModel,
        status: resp.status,
        elapsedMs,
        upstreamElapsedMs: json.elapsedMs,
        imageStats: prepared.stats,
        rawModelText: rawContent,
      },
    };
  }

  async function scanScoresheetClient(prepared, settings = {}) {
    const provider = (settings.provider || "gemini").toLowerCase();
    const apiKey = (settings.apiKey || "").trim();
    const model = (settings.model || "").trim();

    if (provider === "proxy") {
      return scanWithProxy(prepared, settings.proxyUrl, settings.proxyPin, model);
    }

    if (!apiKey) {
      throw new Error(
        `No ${provider === "openai" ? "OpenAI" : "Gemini"} API key set. Tap Settings (gear icon) on your iPad to save your key or Cloudflare Worker URL, or try a Sample Scoresheet.`
      );
    }

    if (provider === "gemini") return scanWithGemini(prepared, apiKey, model);
    if (provider === "openai") return scanWithOpenAI(prepared, apiKey, model);
    throw new Error(`Unsupported provider: ${provider}`);
  }

  global.OcrClient = {
    prepareImageDataUrl,
    scanScoresheetClient,
    extractJsonPayload,
  };
})(typeof window !== "undefined" ? window : globalThis);

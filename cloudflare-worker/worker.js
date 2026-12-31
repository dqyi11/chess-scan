/**
 * Cloudflare Worker proxy for Handwritten Chess Scoresheet OCR.
 *
 * Features:
 * - Keeps GEMINI_API_KEY safely in Cloudflare Secrets.
 * - Uses x-goog-api-key header (required for Google AQ. auth keys).
 * - Waits with exponential backoff + jitter on transient 429/500/503 responses
 *   before falling back across Gemini models.
 * - Optional APP_PIN checked against X-App-Pin header.
 */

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

const ALLOWED_MODELS = new Set([
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-pro-preview",
  "gemini-3-flash-preview",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
]);

const FALLBACK_CHAIN = [
  "gemini-3.8-flash",
  "gemini-2.5-flash",
  "gemini-3.6-flash",
  "gemini-flash-latest",
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffWithJitter(baseMs, retryAfterHeader) {
  const retrySec = Number(retryAfterHeader);
  if (Number.isFinite(retrySec) && retrySec > 0 && retrySec <= 12) {
    return Math.round(retrySec * 1000 + Math.random() * 400);
  }
  return Math.round(baseMs + Math.random() * 500);
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "*";
  const configured = (env.ALLOWED_ORIGINS || "").trim();
  let allowOrigin = "*";

  if (configured) {
    const allowed = configured.split(",").map((s) => s.trim()).filter(Boolean);
    allowOrigin = allowed.includes(origin) ? origin : allowed[0];
  } else if (origin !== "*") {
    allowOrigin = origin;
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-App-Pin",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function jsonResponse(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

async function callGeminiModel(model, imageBase64, mimeType, apiKey) {
  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const t0 = Date.now();
  const resp = await fetch(geminiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { inline_data: { mime_type: mimeType, data: imageBase64 } },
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
  const elapsedMs = Date.now() - t0;
  const rawRespText = await resp.text();
  return {
    ok: resp.ok,
    status: resp.status,
    retryAfter: resp.headers.get("Retry-After"),
    elapsedMs,
    rawRespText,
  };
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed. Use POST." }, 405, cors);
    }
    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: "Server missing GEMINI_API_KEY secret." }, 500, cors);
    }

    if (env.APP_PIN) {
      const providedPin = request.headers.get("X-App-Pin") || "";
      if (providedPin !== env.APP_PIN) {
        return jsonResponse({ error: "Invalid or missing family passcode (X-App-Pin)." }, 401, cors);
      }
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON request body." }, 400, cors);
    }

    const requestedModel = String(body.model || "gemini-3.8-flash").trim();
    const primaryModel = ALLOWED_MODELS.has(requestedModel) ? requestedModel : "gemini-3.8-flash";

    if (body.ping) {
      return jsonResponse({ ok: true, model: primaryModel, pinProtected: Boolean(env.APP_PIN) }, 200, cors);
    }

    const imageBase64 = String(body.imageBase64 || "").trim();
    const mimeType = String(body.mimeType || "image/jpeg").trim();

    if (!imageBase64) {
      return jsonResponse({ error: "Missing imageBase64." }, 400, cors);
    }
    if (imageBase64.length > 10_000_000) {
      return jsonResponse({ error: "Image payload too large." }, 413, cors);
    }

    const modelsToTry = [primaryModel, ...FALLBACK_CHAIN.filter((m) => m !== primaryModel)];
    const attempts = [];
    let finalSuccess = null;
    let lastFailure = null;

    for (let idx = 0; idx < modelsToTry.length; idx++) {
      const model = modelsToTry[idx];
      // Primary model gets two backoff retries (2s, 4.5s) before falling back;
      // fallback models get one 2s retry if throttled/busy.
      const retryDelays = idx === 0 ? [2000, 4500] : [2000];

      let res = await callGeminiModel(model, imageBase64, mimeType, env.GEMINI_API_KEY);
      attempts.push({ model, attempt: 1, status: res.status, elapsedMs: res.elapsedMs });

      for (let r = 0; r < retryDelays.length && !res.ok; r++) {
        if (res.status !== 503 && res.status !== 429 && res.status !== 500) break;
        const waitMs = backoffWithJitter(retryDelays[r], res.retryAfter);
        await sleep(waitMs);
        res = await callGeminiModel(model, imageBase64, mimeType, env.GEMINI_API_KEY);
        attempts.push({ model, attempt: r + 2, waitedMs: waitMs, status: res.status, elapsedMs: res.elapsedMs });
      }

      if (res.ok) {
        finalSuccess = { model, res };
        break;
      }

      lastFailure = { model, res };
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        break;
      }
    }

    if (!finalSuccess) {
      const fail = lastFailure.res;
      return jsonResponse(
        {
          error: `Gemini upstream error (${fail.status})`,
          upstreamStatus: fail.status,
          attempts,
          detail: fail.rawRespText,
        },
        fail.status,
        cors
      );
    }

    let rawModelText = "";
    try {
      const parsedUpstream = JSON.parse(finalSuccess.res.rawRespText);
      rawModelText = parsedUpstream?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    } catch {
      return jsonResponse(
        { error: "Failed to parse Gemini JSON response.", attempts, rawRespText: finalSuccess.res.rawRespText },
        502,
        cors
      );
    }

    return jsonResponse(
      {
        model: finalSuccess.model,
        elapsedMs: finalSuccess.res.elapsedMs,
        attempts,
        rawModelText,
      },
      200,
      cors
    );
  },
};

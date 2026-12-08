// Keep the transport independent of app state so the same path can be tested
// without a real key or sending any book content to a live provider.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_MODELS = [DEFAULT_GEMINI_MODEL, 'gemini-3.1-flash-lite', 'gemini-3.8-flash'];
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TEMPORARY = new Set([408, 500, 502, 503, 504]);
let lastWorkingAutoModel = null;

export function normalizeGeminiModel(value = 'auto') {
  const model = String(value || 'auto').trim().replace(/^models\//, '');
  // The old deployment default is retired. Migrate it even when a Vite
  // environment override still points at it.
  if (!model || model === 'auto' || model === 'gemini-2.5-flash') return 'auto';
  return /^gemini-[a-z0-9][a-z0-9.-]*$/i.test(model) ? model : 'auto';
}

function providerError(status, kind, message, retryAfter = 0) {
  return Object.assign(new Error(message), { status, kind, retryAfter });
}

function httpError(response, payload) {
  const status = response.status;
  // Inspect raw provider messages only for classification. Never surface or
  // log them: they can include project identifiers, request data or secrets.
  const raw = String(payload?.error?.message || '');
  const reasons = Array.isArray(payload?.error?.details) ? payload.error.details.map(d => d?.reason).join(' ') : '';
  const hint = response.headers.get('retry-after');
  const retryInfo = Array.isArray(payload?.error?.details) ? payload.error.details.find(detail => typeof detail.retryDelay === 'string')?.retryDelay : '';
  const bodyDelay = /^\d+(?:\.\d+)?s$/.test(retryInfo || '') ? parseFloat(retryInfo) * 1000 : 0;
  const retryAfter = Math.max(bodyDelay, hint && Number.isFinite(Number(hint)) ? Number(hint) * 1000 : hint ? Math.max(0, Date.parse(hint) - Date.now()) || 0 : 0);
  if (status === 401 || /API_KEY_INVALID|API_KEY_EXPIRED|API_KEY_SERVICE_BLOCKED|API_KEY_HTTP_REFERRER_BLOCKED/.test(reasons) || /api key (?:not valid|is invalid|expired|was reported)/i.test(raw)) {
    return providerError(status, 'auth', `Gemini rejected the API key (HTTP ${status}). Check the key and its Gemini API restrictions in Google AI Studio.`);
  }
  if (status === 403) return providerError(status, 'auth', 'Gemini access denied (HTTP 403). Check project access and API key restrictions in Google AI Studio.');
  if (status === 402) return providerError(status, 'billing', 'Gemini billing or credits required (HTTP 402). Check your project in Google AI Studio.');
  if (status === 404 || (status === 400 && /model.*(?:not found|not supported|unavailable|not enabled)/i.test(raw))) return providerError(status, 'model', `Model unavailable for this request (HTTP ${status}). Choose another Gemini model.`);
  if (status === 429) return providerError(status, 'quota', 'Gemini rate limit or quota reached (HTTP 429). Check project usage and rate limits.', retryAfter);
  if (status === 503) return providerError(status, 'temporary', 'Gemini is temporarily overloaded (HTTP 503). Your API key is not the cause of this status.', retryAfter);
  if (TEMPORARY.has(status)) return providerError(status, 'temporary', `Gemini returned a temporary service error (HTTP ${status}).`, retryAfter);
  if (status === 400) {
    if (/location.*not supported/i.test(raw)) return providerError(status, 'request', 'Gemini is unavailable for this project or region (HTTP 400). Check your Google AI Studio project.');
    return providerError(status, 'request', 'Gemini rejected the request (HTTP 400). Check the selected model and try a shorter section.');
  }
  return providerError(status, 'request', `Gemini request failed (HTTP ${status}).`);
}

/** Request a fixed Google API endpoint; the key is sent only in a header. */
async function requestJson(path, key, { method = 'GET', body = undefined, timeout = 25000, fetchImpl = globalThis.fetch } = {}) {
  if (!key?.trim()) throw providerError(0, 'auth', 'Gemini API key is missing. Add it in Settings.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    let response;
    try {
      response = await fetchImpl(`${BASE}/${path}`, {
        method, headers: { 'x-goog-api-key': key.trim(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) throw providerError(0, 'timeout', 'Gemini request timed out. Try a shorter section or another model.');
      throw providerError(0, 'network', 'Could not reach Gemini. Check your internet connection or browser network restrictions.');
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw httpError(response, payload);
    if (!payload) throw providerError(0, 'response', 'Gemini returned an unreadable response. Try again.');
    return payload;
  } finally { clearTimeout(timer); }
}

// Only list general-purpose, text-producing Flash/Flash-Lite models; do not
// accidentally fall back to audio, image generation, or expensive Pro models.
function compatibleModel(name) {
  return name !== 'gemini-2.5-flash' && /^gemini-(?:\d+(?:\.\d+)?-flash(?:-lite)?(?:-preview(?:-\d{2,4})*)?|flash(?:-lite)?-latest)$/i.test(name);
}

/** @returns {Promise<string[]>} */
export async function listGeminiModels(key, { fetchImpl = globalThis.fetch, timeout = 8000 } = {}) {
  const payload = await requestJson('models?pageSize=1000', key, { fetchImpl, timeout });
  const available = Array.isArray(payload.models) ? payload.models.filter(model => model.supportedGenerationMethods?.includes('generateContent'))
    .map(model => String(model.name || '').replace(/^models\//, '')).filter(compatibleModel) : [];
  return [...new Set([...GEMINI_MODELS.filter(model => available.includes(model)), ...available])];
}

function extractText(payload) {
  const candidate = payload.candidates?.[0];
  const text = Array.isArray(candidate?.content?.parts) ? candidate.content.parts.filter(part => !part.thought && typeof part.text === 'string').map(part => part.text).join('') : '';
  if (candidate?.finishReason === 'MAX_TOKENS') throw providerError(0, 'response', 'Gemini reached the output limit. Try generating from a shorter section.');
  if (!text.trim()) throw providerError(0, 'response', 'Gemini returned no usable text. Try a shorter section or another model.');
  return text;
}

/**
 * Auto mode tries the current low-cost model, backs off once on a definite
 * temporary failure, then tries alternatives using the same Google key.
 * An explicitly selected model stays pinned. No retry on ambiguous network
 * failures/timeouts, rejected credentials, or malformed requests.
 */
export async function generateGemini({ key, model = 'auto', parts, maxOutputTokens = 8192, fetchImpl = globalThis.fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const chosen = normalizeGeminiModel(model);
  // A recent successful fallback should remain the first choice for this
  // session and key so each subsequent activity avoids the overloaded model.
  const recent = lastWorkingAutoModel?.key === key && lastWorkingAutoModel.expires > Date.now() ? lastWorkingAutoModel.model : null;
  let candidates = chosen === 'auto' ? [...new Set([...(recent ? [recent] : []), ...GEMINI_MODELS])] : [chosen];
  const deadline = Date.now() + 65000;
  const failures = [];
  let attempts = 0;
  let discovered = false;
  for (let i = 0; i < candidates.length && attempts < 5; i++) {
    const current = candidates[i];
    for (let retry = 0; retry < 2 && attempts < 5; retry++) {
      if (Date.now() >= deadline) break;
      attempts++;
      try {
        const payload = await requestJson(`models/${encodeURIComponent(current)}:generateContent`, key, {
          method: 'POST', fetchImpl, timeout: Math.min(25000, Math.max(1, deadline - Date.now())),
          body: { contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', maxOutputTokens } },
        });
        const text = extractText(payload);
        if (chosen === 'auto') lastWorkingAutoModel = { key, model: current, expires: Date.now() + 5 * 60 * 1000 };
        return { text, model: current };
      } catch (error) {
        const maySwitch = ['temporary', 'quota', 'model'].includes(error.kind);
        if (!maySwitch) throw error;
        const delay = Math.max(error.retryAfter || 0, 1000 * 2 ** retry + Math.random() * 250);
        if ((error.kind === 'temporary' || (error.kind === 'quota' && error.retryAfter > 0)) && retry === 0 && attempts < 5 && delay <= 5000 && Date.now() + delay < deadline) {
          await sleep(delay);
          continue;
        }
        failures.push({ model: current, error });
        break;
      }
    }
    if (chosen === 'auto' && !discovered && Date.now() + 8000 < deadline && attempts < 5) {
      discovered = true;
      // Refresh the model catalog only after a failure. Keep documented models
      // as a fallback when the catalog itself is unavailable during an outage.
      try {
        const available = await listGeminiModels(key, { fetchImpl, timeout: Math.min(8000, deadline - Date.now()) });
        const tried = candidates.slice(0, i + 1);
        const alternatives = available.filter(name => !tried.includes(name) && !name.endsWith('-latest'));
        if (alternatives.length) candidates = [...tried, ...alternatives.slice(0, 2)];
      } catch { /* Catalog failure must not block known alternatives. */ }
    }
  }
  const last = failures.at(-1)?.error;
  const details = failures.map(({ model: name, error }) => `${name}: HTTP ${error.status}`).join(', ');
  if (last) throw providerError(last.status, last.kind, `${last.message}${details ? ` Tried: ${details}.` : ''} ${chosen === 'auto' ? 'Retry later if Google remains unavailable.' : 'Select Auto in Settings to allow Gemini model fallback.'}`);
  throw providerError(0, 'timeout', 'Gemini generation timed out. Try again or choose a shorter section.');
}

/** Tests real generation (not just the model list), without sending book data. */
export async function testGeminiConnection(key, model = 'auto') {
  const result = await generateGemini({ key, model, parts: [{ text: 'Return only the JSON object {"ok":true}.' }], maxOutputTokens: 1024 });
  let valid = false;
  try { valid = JSON.parse(result.text)?.ok === true; } catch { /* Invalid response. */ }
  if (!valid) throw new Error('Gemini responded, but did not return the expected JSON. Try another model.');
  return result.model;
}

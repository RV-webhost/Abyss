const { setTimeout: wait } = require('node:timers/promises');

function classify(error) {
  const name = error?.constructor?.name;
  if (name === 'APIConnectionTimeoutError') return 'TIMEOUT';
  if (name === 'APIConnectionError') return 'UNAVAILABLE';
  const code = error?.error?.error?.code || error?.error?.code || error?.code;
  if (['model_not_found', 'model_decommissioned'].includes(code) || error?.status === 404)
    return 'MODEL_UNAVAILABLE';
  if ([401, 403].includes(error?.status)) return 'PROVIDER_AUTH';
  if (error?.status === 429) return 'RATE_LIMIT';
  if (error?.status === 408 || /Timeout|Abort/.test(error?.name)) return 'TIMEOUT';
  if (error?.status >= 500 || error?.name === 'APIConnectionError') return 'UNAVAILABLE';
  return 'STREAM_ERROR';
}

const messages = {
  MODEL_UNAVAILABLE: 'The configured AI model is unavailable.',
  PROVIDER_AUTH: 'AI service authorization failed. Contact the administrator.',
  RATE_LIMIT: 'AI request limit reached. Please try again later.',
  TIMEOUT: 'The AI request timed out. Please try again.',
  UNAVAILABLE: 'AI service temporarily unavailable. Try again shortly.',
  STREAM_ERROR: 'The AI response was interrupted. Please retry.',
  SAVE_FAILED: 'Your answer could not be saved. Please retry.',
};

// Retry only while opening a stream. Replaying a partial answer duplicates text.
async function openStream(models, request, signal) {
  let retried = false;
  for (const [index, model] of models.entries()) {
    for (;;) {
      signal?.throwIfAborted();
      try {
        return await request(model);
      } catch (error) {
        const code = classify(error);
        const fallback = index + 1 < models.length;
        if (code === 'MODEL_UNAVAILABLE' && fallback) break;
        if (retried || !['RATE_LIMIT', 'UNAVAILABLE'].includes(code)) throw error;
        const header = error.headers?.get?.('retry-after') ?? error.headers?.['retry-after'];
        const ms = header == null ? 750 : /^\d+(\.\d+)?$/.test(header)
          ? Number(header) * 1000 : Date.parse(header) - Date.now();
        if (!Number.isFinite(ms) || ms > 5000) throw error;
        retried = true;
        await wait(Math.max(0, ms), undefined, { signal });
        if (fallback) break;
      }
    }
  }
}

module.exports = { openStream, classify, messages };

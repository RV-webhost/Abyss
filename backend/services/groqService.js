const Groq = require('groq-sdk');

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// Primary model comes from Render env vars; fallbacks catch deprecations or per-model rate limits
const getModelChain = () => {
  const candidates = [
    process.env.GROQ_MODEL,
    process.env.GROQ_FALLBACK_MODEL,
    'llama-3.1-8b-instant',
  ].filter(Boolean);

  return [...new Set(candidates)];
};

const isRetryableModelError = (error) => {
  const code = error?.error?.error?.code || error?.error?.code || error?.code;
  const status = error?.status;
  return (
    code === 'model_not_found' ||
    status === 404 ||
    status === 429 ||
    status === 503
  );
};

const groqService = {
  /**
   * Generates a streaming response from Groq with automatic model fallback.
   * Preserves the standard chat.completions async-iterable chunk shape.
   */
  generateAnswerStream: async (prompt, isQuiz = false) => {
    const models = getModelChain();
    let lastError;

    for (const model of models) {
      try {
        const stream = await groq.chat.completions.create({
          model,
          messages: [
            {
              role: 'system',
              content: isQuiz
                ? 'You are a strict JSON data generator. Output ONLY a valid raw JSON array. Do not wrap in markdown code fences or include any prose.'
                : 'You are an elite tutor. Output concise markdown.',
            },
            { role: 'user', content: prompt },
          ],
          stream: true,
          temperature: isQuiz ? 0.1 : 0.5,
        });

        return stream;
      } catch (error) {
        lastError = error;
        console.error(`[Groq Service Error] Model "${model}" failed:`, error?.error || error.message);

        if (!isRetryableModelError(error)) {
          throw error; // Don't retry auth (401) or malformed payload errors
        }
      }
    }

    throw lastError;
  },
};

module.exports = groqService;
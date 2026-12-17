const { rateLimit } = require('express-rate-limit');

function limit(name, fallback, byUser = false) {
  const configured = Number(process.env[name]);
  return rateLimit({
    windowMs: 60000,
    limit: Number.isSafeInteger(configured) && configured > 0 ? configured : fallback,
    ...(byUser && { keyGenerator: req => req.user._id.toString() }),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests. Please try again later.' },
  });
}

module.exports = {
  auth: limit('AUTH_PER_MINUTE', 15),
  chat: limit('CHAT_PER_MINUTE', 20, true),
  transcription: limit('TRANSCRIPTION_PER_MINUTE', 5, true),
};

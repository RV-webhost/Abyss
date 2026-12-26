const { createHash } = require('node:crypto');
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

function recoveryLimit(limit, options = {}) {
  return rateLimit({
    windowMs: 15 * 60 * 1000, limit,
    standardHeaders: false, legacyHeaders: false,
    message: { success: false, message: 'Too many attempts. Try again in 15 minutes.' },
    ...options,
  });
}

module.exports = {
  forgot: recoveryLimit(5),
  reset: recoveryLimit(10),
  email: recoveryLimit(3, {
    keyGenerator: req => createHash('sha256').update(req.body.email).digest('hex'),
    handler: (req, res) => res.status(202).json(res.locals.acknowledgement),
  }),
  auth: limit('AUTH_PER_MINUTE', 15),
  chat: limit('CHAT_PER_MINUTE', 20, true),
  transcription: limit('TRANSCRIPTION_PER_MINUTE', 5, true),
};

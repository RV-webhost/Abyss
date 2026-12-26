const recovery = require('../services/passwordResetService');
const mail = require('../services/emailService');
const { isValidEmail, passwordError } = require('../services/authValidation');

function validateEmail(req, res, next) {
  const raw = req.body?.email;
  if (typeof raw !== 'string' || raw.length > 254 || !isValidEmail(raw.trim()))
    return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
  req.body.email = raw.trim().toLowerCase();
  res.locals.acknowledgement = {
    success: true, message: 'If an account exists, a reset link will be sent shortly. Check your inbox and spam folder.',
  };
  next();
}

function request(req, res) {
  let config;
  try {
    config = mail.configuration();
  } catch {
    console.error({ requestId: req.id, stage: 'recovery-configuration' });
    return res.status(503).json({ success: false, message: 'Password recovery is temporarily unavailable.' });
  }
  // Do not make the response time depend on account existence or SMTP latency.
  res.status(202).json(res.locals.acknowledgement);
  recovery.issue(req.body.email, config).catch(() => {
    console.error({ requestId: req.id, stage: 'recovery-delivery' });
  });
}

async function reset(req, res) {
  const { token, password, confirmPassword } = req.body || {};
  const invalid = () => res.status(400).json({
    success: false, code: 'INVALID_LINK', message: 'This link is invalid or expired. Request a new link.',
  });
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return invalid();
  const message = passwordError(password) || (password !== confirmPassword && 'Passwords must match.');
  if (message) return res.status(400).json({ success: false, message });
  if (!await recovery.consume(token, password)) return invalid();
  res.json({ success: true, message: 'Password updated. Sign in with your new password.' });
}

module.exports = { validateEmail, request, reset };

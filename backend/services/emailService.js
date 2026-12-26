const nodemailer = require('nodemailer');

let transport;
function configuration() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_SECURE, FRONTEND_URL } = process.env;
  const origin = new URL(FRONTEND_URL);
  const host = origin.hostname.replace(/\.$/, '');
  const local = /(^|\.)localhost$|^127\.|^0\.0\.0\.0$/.test(host) || ['[::1]', '[::]'].includes(host);
  if (origin.protocol !== 'https:' || local || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash)
    throw new Error('Set FRONTEND_URL to the public HTTPS frontend origin');
  const port = Number(SMTP_PORT);
  const minutes = Number(process.env.PASSWORD_RESET_TTL_MINUTES || 15);
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM || !['true', 'false'].includes(SMTP_SECURE) ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      !Number.isInteger(minutes) || minutes < 1 || minutes > 60)
    throw new Error('Invalid recovery configuration');
  transport ??= nodemailer.createTransport({
    host: SMTP_HOST, port, secure: SMTP_SECURE === 'true', requireTLS: true,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return { origin: origin.origin, minutes, from: SMTP_FROM };
}

async function sendReset(to, token, { origin, minutes, from }) {
  const link = origin + '/reset-password#token=' + token;
  const notice = 'This link expires in ' + minutes + ' minutes. If you did not request a reset, ignore this email.';
  await transport.sendMail({
    from, to, subject: 'Reset your Abyss password',
    text: 'Reset your Abyss password: ' + link + '\n\n' + notice,
    html: `<div style="background:#111827;color:#f9fafb;padding:28px;font:16px/1.6 Arial,sans-serif">
      <strong style="color:#f87171;font-size:24px">ABYSS.</strong>
      <h1 style="font-size:22px">Reset your password</h1>
      <p>Choose a new password to return to your learning workspace.</p>
      <a style="display:inline-block;padding:12px 20px;background:#b91c1c;color:white;border-radius:8px" href="${link}">Reset password</a>
      <p>${notice}</p><p>Or open this link in your browser</p>
      <a style="color:#fca5a5;word-break:break-all" href="${link}">${link}</a></div>`,
  });
}

module.exports = { configuration, sendReset };

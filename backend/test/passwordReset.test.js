const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const jwt = require('jsonwebtoken');
Object.assign(process.env, {
  JWT_SECRET: randomBytes(32).toString('hex'), GROQ_API_KEY: 'test',
  SMTP_HOST: 'example.org', SMTP_USER: 'test', SMTP_PASS: 'test', SMTP_PORT: '587',
  SMTP_FROM: 'sender@example.org', SMTP_SECURE: 'false', FRONTEND_URL: 'https://app.example.org',
  AUTH_PER_MINUTE: '100', PASSWORD_RESET_TTL_MINUTES: '15',
});
const User = require('../models/userModel');
const mail = require('../services/emailService');
const recovery = require('../services/passwordResetService');
const email = 'student@example.org';
const oldPassword = 'existing';
const password = 'Learn42!';
const user = new User({ email, password: oldPassword, name: 'Student' });
let server, url, sent;
const matches = filter => filter.passwordResetTokenHash === user.passwordResetTokenHash &&
  (!filter.passwordResetExpiresAt || user.passwordResetExpiresAt > filter.passwordResetExpiresAt.$gt);

before(async () => {
  user.password = await User.hashPassword(oldPassword);
  User.findOne = async filter => filter.email === email ? user : null;
  User.findById = () => ({ select: () => ({ lean: async () => user }) });
  User.findOneAndUpdate = async (filter, update) => {
    if (filter.email !== email) return null;
    Object.assign(user, update.$set);
    return user;
  };
  User.exists = async filter => matches(filter);
  User.updateOne = async (filter, update) => {
    if (!matches(filter)) return { modifiedCount: 0 };
    Object.assign(user, update.$set);
    for (const key of Object.keys(update.$unset)) user[key] = undefined;
    user.tokenVersion += update.$inc?.tokenVersion || 0;
    return { modifiedCount: 1 };
  };
  require('nodemailer').createTransport = options => {
    assert.equal(options.requireTLS, true);
    assert.equal(options.secure, false);
    return { sendMail: async message => { sent = message; } };
  };
  const app = require('../app');
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  url = 'http://127.0.0.1:' + server.address().port + '/api/v1/';
});
beforeEach(async () => {
  const limits = require('../middleware/limits');
  await limits.reset.resetKey('127.0.0.1');
  await limits.forgot.resetKey('127.0.0.1');
});
after(() => server.close());

async function post(path, body) {
  const response = await fetch(url + 'auth/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return { status: response.status, data: await response.json() };
}

const forgot = email => post('forgot-password', { email });
const reset = (token, value = password, confirmPassword = value) =>
  post('reset-password', { token, password: value, confirmPassword });
const login = password => post('login', { email, password });
const readLink = () => sent.text.split('#token=')[1].slice(0, 64);
const protectedStatus = async token => (await fetch(url + 'doubt/invalid', {
  method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
})).status;

test('generic acknowledgement, normalized address, hashed token, replacement and throttles', async () => {
  const missing = await forgot('other@example.org');
  assert.equal(missing.status, 202);
  assert.equal(sent, undefined);
  assert.deepEqual(await forgot(email.toUpperCase()), missing);
  assert.equal(sent.to, email);
  assert.ok(sent.text.includes('https://app.example.org/reset-password#token='));
  assert.ok(sent.html.includes('href="https://app.example.org/reset-password#token='));
  const first = readLink();
  assert.ok(user.passwordResetTokenHash === createHash('sha256').update(first).digest('hex'));
  assert.ok(user.passwordResetExpiresAt > Date.now() + 14 * 60000);
  await forgot(email);
  assert.equal((await reset(first)).status, 400);
  await forgot(email);
  const latest = sent;
  assert.deepEqual(await forgot(email), missing);
  assert.ok(sent === latest);
  assert.equal((await forgot(email)).status, 429);
});

test('recovery rejects missing, local and malformed frontend origins', t => {
  const original = process.env.FRONTEND_URL;
  t.after(() => { process.env.FRONTEND_URL = original; });
  delete process.env.FRONTEND_URL;
  assert.throws(() => mail.configuration());
  for (const url of ['http://localhost:5173', 'https://localhost', 'https://127.0.0.1',
    'https://[::1]', 'http://app.example.org', 'https://app.example.org/login']) {
    process.env.FRONTEND_URL = url;
    assert.throws(() => mail.configuration());
  }
  process.env.FRONTEND_URL = original + '/';
  assert.equal(mail.configuration().origin, original);
});

test('malformed email and reset attempt limit', async () => {
  assert.equal((await forgot({ $ne: null })).status, 400);
  for (let i = 0; i < 10; i++) assert.equal((await reset('bad')).status, 400);
  assert.equal((await reset('bad')).status, 429);
});

test('invalid, expired, malformed, weak, oversized and mismatched submissions', async () => {
  await recovery.issue(email, mail.configuration());
  const token = readLink();
  for (const value of [{ $ne: null }, 'abc', 'a'.repeat(64)])
    assert.equal((await reset(value)).status, 400);
  for (const value of ['weak!', 'NoSymbols42 ', '😀'.repeat(19)])
    assert.equal((await reset(token, value)).status, 400);
  assert.equal((await reset(token, password, 'wrong')).status, 400);
  user.passwordResetExpiresAt = new Date(0);
  assert.equal((await reset(token)).data.code, 'INVALID_LINK');
  assert.equal(user.tokenVersion, 0);
});

test('atomic consumption, bcrypt login, legacy and versioned JWT revocation', async () => {
  const previous = (await login(oldPassword)).data.token;
  const legacy = jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  // An invalid resource ID returns 400 only after successful authentication.
  assert.equal(await protectedStatus(legacy), 400);
  await recovery.issue(email, mail.configuration());
  const token = readLink();
  const results = await Promise.all([reset(token), reset(token)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  assert.equal(user.tokenVersion, 1);
  assert.equal(user.passwordResetTokenHash, undefined);
  assert.equal(user.passwordResetExpiresAt, undefined);
  assert.equal((await reset(token)).status, 400);
  assert.equal((await login(oldPassword)).status, 401);
  assert.equal(await protectedStatus(legacy), 401);
  assert.equal(await protectedStatus(previous), 401);
  const current = await login(password);
  assert.equal(current.status, 200);
  assert.equal(await protectedStatus(current.data.token), 400);
});

test('failed SMTP clears only the failed token', async t => {
  t.mock.method(mail, 'sendReset', async () => { throw new Error('delivery failed'); });
  await assert.rejects(recovery.issue(email, mail.configuration()));
  assert.equal(user.passwordResetTokenHash, undefined);
});

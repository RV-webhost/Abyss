const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.AUTH_PER_MINUTE = '2';
process.env.CHAT_PER_MINUTE = '20';
process.env.TRANSCRIPTION_PER_MINUTE = '2';
process.env.FRONTEND_URL = 'https://frontend.example/';
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = require('node:crypto').randomBytes(32).toString('hex');
process.env.GROQ_API_KEY = 'test';
const User = require('../models/userModel');
const Session = require('../models/doubtSessionModel');
const groq = require('../services/groqService');
const gemini = require('../services/geminiService');
const { openStream, classify } = require('../services/provider');

const id = '1234567890abcdef12345678';
const token = jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' });
let server, url, saved;
before(async () => {
  User.findById = () => ({ select: () => ({ lean: async () => ({ _id: id }) }) });
  Session.prototype.save = async function () { saved = this; };
  const app = require('../app');
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  url = 'http://127.0.0.1:' + server.address().port + '/api/v1/doubt';
});
after(() => server.close());
function send(body = {}, auth = token) {
  return fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth },
    body: JSON.stringify({ query: 'Hello', timestamp: '0:00', ...body }),
  });
}
const chunks = content => [{ choices: [{ delta: { content } }] }];

test('model fallback handles decommissioning, 429 and 503 before streaming', async () => {
  for (const failure of [{ status: 400, error: { error: { code: 'model_decommissioned' } } },
    { status: 404 }, { status: 429 }, { status: 503 }]) {
    const result = await openStream(['old', 'new'], async model => {
      if (model === 'old') throw { ...failure, headers: { 'retry-after': '0' } };
      return model;
    });
    assert.equal(result, 'new');
  }
  let count = 0;
  await assert.rejects(openStream(['a', 'b'], async () => { count++; throw { status: 401 }; }));
  assert.equal(count, 1);
  assert.equal(classify({ name: 'TimeoutError' }), 'TIMEOUT');
});

test('chat, follow-up and quiz preserve owner and saved history', async t => {
  const question = { question: 'Q', options: ['a','b','c','d'], correctIndex: 0, explanation: 'A' };
  t.mock.method(groq, 'generateAnswerStream', async (_, quiz) =>
    chunks(quiz ? JSON.stringify([question, question]) : 'Answer'));
  const result = await (await send()).text();
  assert.match(result, /"done":true/);
  assert.equal(saved.history[1].text, 'Answer');
  t.mock.method(Session, 'findOne', async filter => {
    assert.deepEqual(filter, { _id: saved.id, userId: id });
    return saved;
  });
  const next = await (await send({ threadId: saved.id, query: 'quiz' })).text();
  assert.match(next, /"isFollowUp":true/);
  assert.match(saved.history[3].text, /\[QUIZ:/);
});

test('long transcript uses Gemini', async t => {
  t.mock.method(gemini, 'generateAnswerStream', async () => [{ text: () => 'Long' }]);
  assert.match(await (await send({ contextText: 'word '.repeat(4001) })).text(), /Long/);
});

test('provider failures are sanitized, persistence failure never signals success', async t => {
  const mock = t.mock.method(groq, 'generateAnswerStream', async () => { throw { status: 401, message: 'secret' }; });
  const result = await (await send()).text();
  assert.match(result, /PROVIDER_AUTH/);
  assert.doesNotMatch(result, /secret|done/);
  mock.mock.mockImplementation(async () => chunks('answer'));
  t.mock.method(Session.prototype, 'save', async () => { throw new Error(); });
  const failed = await (await send()).text();
  assert.match(failed, /SAVE_FAILED/);
  assert.doesNotMatch(failed, /"done"/);
});

test('JWT signature, algorithm, expiration, syntax and current user required', async t => {
  const secret = process.env.JWT_SECRET;
  const invalid = [
    jwt.sign({ id }, 'incorrect', { expiresIn: 30 }),
    jwt.sign({ id }, secret, { expiresIn: -1 }),
    jwt.sign({ id }, secret, { algorithm: 'HS384', expiresIn: 30 }),
    jwt.sign({ id }, secret),
    jwt.sign({ id: {} }, secret, { expiresIn: 30 }),
    'malformed',
  ];
  for (const bad of invalid) assert.equal((await send({}, bad)).status, 401);
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer' } })).status, 401);
  t.mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => null }) }));
  assert.equal((await send()).status, 401);
});

test('invalid input and access to another user’s sessions', async t => {
  for (const body of [{ query: {} }, { threadId: {} }, { contextText: [] }, { timestamp: '' }])
    assert.equal((await send(body)).status, 400);
  const threadId = 'abcdefabcdefabcdefabcdef';
  const scoped = async filter => {
    assert.deepEqual(filter, { _id: threadId, userId: id });
    return null;
  };
  t.mock.method(Session, 'findOne', scoped);
  t.mock.method(Session, 'findOneAndDelete', scoped);
  assert.equal((await send({ threadId })).status, 404);
  assert.equal((await fetch(url + '/' + threadId, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
  })).status, 404);
});

test('CORS preflight, readiness and auth throttling', async () => {
  const origin = 'https://frontend.example';
  const preflight = await fetch(url, { method: 'OPTIONS', headers: { Origin: origin } });
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal((await fetch(new URL('/', url))).status, 503);
  for (const expected of [400, 400, 429]) {
    const response = await fetch(new URL('/api/v1/auth/login', url), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: {}, password: 'test' }),
    });
    assert.equal(response.status, expected);
  }
});

test('temporary token endpoint requires authentication and never returns the permanent key', async t => {
  const endpoint = new URL('/api/v1/transcription/token', url);
  const request = fetch;
  assert.equal((await request(endpoint, { method: 'POST' })).status, 401);
  process.env.DEEPGRAM_API_KEY = 'test-only-key';
  const grant = t.mock.method(global, 'fetch', async (target, options) => {
    assert.equal(target, 'https://api.deepgram.com/v1/auth/grant');
    assert.equal(options.headers.Authorization, 'Token test-only-key');
    return Response.json({ access_token: 'temporary', expires_in: 30, extra: 'test-only-key' });
  });
  const response = await request(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { success: true, access_token: 'temporary', expires_in: 30 });
  grant.mock.mockImplementation(async () => new Response('sensitive', { status: 403 }));
  const options = { method: 'POST', headers: { Authorization: 'Bearer ' + token } };
  const denied = await request(endpoint, options);
  assert.equal(denied.status, 503);
  assert.match((await denied.json()).message, /permission/);
  assert.equal((await request(endpoint, options)).status, 429);
});

test('prompt history bounded, untrusted URLs ignored and invalid quizzes rejected', async t => {
  const history = Array.from({ length: 20 }, () => ({ role: 'Student', text: 'x'.repeat(2000) }));
  t.mock.method(Session, 'findOne', async () => new Session({ history }));
  const stream = t.mock.method(groq, 'generateAnswerStream', async (_, quiz) => chunks(quiz ? '[null]' : 'ok'));
  await (await send({ threadId: id })).text();
  const prompt = JSON.parse(stream.mock.calls[0].arguments[0]);
  assert.equal(prompt.history.length, 6);
  const result = await (await send({ query: 'quiz', url: 'https://example.org/watch?v=FjCgEbD2r4o' })).text();
  assert.match(result, /STREAM_ERROR/);
  assert.equal(JSON.parse(stream.mock.calls[1].arguments[0]).video, 'Live Media Session');
});

test('chat limit applies before provider calls', async t => {
  t.mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => ({ _id: 'abcdefabcdefabcdefabcdef' }) }) }));
  const stream = t.mock.method(groq, 'generateAnswerStream', async () => chunks('ok'));
  let response;
  for (let i = 0; i <= 20; i++) {
    response = await send();
    await response.text();
    if (response.status === 429) break;
  }
  assert.equal(response.status, 429);
  assert.equal(stream.mock.callCount(), 20);
});

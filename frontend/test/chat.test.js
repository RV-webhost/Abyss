import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import { markdownPlugins, parseQuiz } from '../src/services/markdown.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readChat } from '../src/services/chat.js';

function response(text) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
}

test('fragmented Unicode SSE and completion', async () => {
  let answer = '';
  const id = await readChat(response('data: {"text":"🌊"}\r\n\r\ndata: {"done":true,"threadId":"id"}\n\n'), text => { answer += text; });
  assert.equal(id, 'id');
  assert.equal(answer, '🌊');
});

test('invalid, incomplete, failed and unauthorized responses', async () => {
  await assert.rejects(readChat(response('data: {\n\n')), /Invalid/);
  await assert.rejects(readChat(response('')), /closed/);
  await assert.rejects(readChat(response('data: {"error":"busy"}\n\n')), /busy/);
  await assert.rejects(readChat(new Response('', { status: 401 })), /expired/);
});

test('HTML is sanitized and formatting retained', () => {
  const html = renderToStaticMarkup(React.createElement(Markdown, { rehypePlugins: markdownPlugins },
    '<u>example</u> <iframe src="https://example.com"></iframe> **hello**'));
  assert.match(html, /<u>example<\/u>/);
  assert.match(html, /<strong>hello/);
  assert.doesNotMatch(html, /iframe/);
});

test('invalid quiz structures are ignored', () => {
  assert.equal(parseQuiz('[QUIZ: [null]]'), null);
  assert.equal(parseQuiz('[QUIZ: [{}]]'), null);
  const quiz = [{ question: 'Q', options: ['one', 'two'], correctIndex: 1, explanation: 'two' }];
  assert.deepEqual(parseQuiz('[QUIZ: ' + JSON.stringify(quiz) + ']').questions, quiz);
});

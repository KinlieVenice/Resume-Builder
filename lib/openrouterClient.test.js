'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tailorWithOpenRouter } = require('./openrouterClient');

function fakeFetch({ status = 200, body }) {
  const calls = [];
  const fn = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  fn.calls = calls;
  return fn;
}

test('tailorWithOpenRouter sends model+messages and returns message content', async () => {
  const fetchImpl = fakeFetch({
    body: { choices: [{ message: { content: 'RESUME TEXT' } }] },
  });

  const result = await tailorWithOpenRouter({
    apiKey: 'test-key',
    model: 'anthropic/claude-sonnet-5',
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl,
  });

  assert.equal(result, 'RESUME TEXT');
  assert.equal(fetchImpl.calls.length, 1);
  const [{ url, options }] = fetchImpl.calls;
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(options.headers.Authorization, 'Bearer test-key');
  const sentBody = JSON.parse(options.body);
  assert.equal(sentBody.model, 'anthropic/claude-sonnet-5');
  assert.deepEqual(sentBody.messages, [{ role: 'user', content: 'hi' }]);
});

test('tailorWithOpenRouter hits a custom baseUrl when given one', async () => {
  const fetchImpl = fakeFetch({
    body: { choices: [{ message: { content: 'RESUME TEXT' } }] },
  });

  await tailorWithOpenRouter({
    apiKey: 'test-key',
    model: 'cx/gpt-5.6-luna',
    messages: [],
    baseUrl: 'http://localhost:20128/v1/',
    fetchImpl,
  });

  assert.equal(fetchImpl.calls[0].url, 'http://localhost:20128/v1/chat/completions');
});

test('tailorWithOpenRouter throws with status on non-ok response', async () => {
  const fetchImpl = fakeFetch({ status: 401, body: { error: 'bad key' } });
  await assert.rejects(
    () =>
      tailorWithOpenRouter({
        apiKey: 'bad',
        model: 'anthropic/claude-sonnet-5',
        messages: [],
        fetchImpl,
      }),
    /OpenRouter request failed \(401\)/,
  );
});

test('tailorWithOpenRouter parses SSE-streamed responses from gateways that ignore non-streaming requests', async () => {
  const sse = [
    'data: {"choices":[{"delta":{"content":"Hello"}}]}',
    'data: {"choices":[{"delta":{"content":" world"}}]}',
    'data: [DONE]',
    '',
  ].join('\n\n');
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    text: async () => sse,
  });

  const result = await tailorWithOpenRouter({
    apiKey: 'test-key',
    model: 'anthropic/claude-sonnet-5',
    messages: [],
    fetchImpl,
  });

  assert.equal(result, 'Hello world');
});

test('tailorWithOpenRouter throws when response has no message content', async () => {
  const fetchImpl = fakeFetch({ body: { choices: [] } });
  await assert.rejects(
    () =>
      tailorWithOpenRouter({
        apiKey: 'test-key',
        model: 'anthropic/claude-sonnet-5',
        messages: [],
        fetchImpl,
      }),
    /missing message content/,
  );
});

test('tailorWithOpenRouter accepts a JSON body followed by a stream terminator, as 9router sends', async () => {
  const body = `${JSON.stringify({ choices: [{ message: { content: 'hello data: [DONE] there' } }] })}data: [DONE]\n\n`;
  const result = await tailorWithOpenRouter({
    apiKey: 'k', model: 'm', messages: [], fetchImpl: async () => ({ ok: true, text: async () => body }),
  });
  assert.equal(result, 'hello data: [DONE] there');
});

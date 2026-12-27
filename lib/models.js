'use strict';

// 9router's `cc/` models run on a personal Claude subscription login. Anthropic does not
// allow apps to route requests through those logins, so they are never offered here.
// Claude is still available through an Anthropic API key or a provider such as OpenRouter.
// https://code.claude.com/docs/en/legal-and-compliance
function isClaudeSubscriptionModel(id) {
  return /^cc\//i.test(String(id));
}

// Services a person can use directly with their own API key. All speak the OpenAI format.
const KEY_PROVIDERS = {
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1' },
  openai: { baseUrl: 'https://api.openai.com/v1' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1' },
};

async function listModels({ apiKey, baseUrl = 'https://openrouter.ai/api/v1', fetchImpl = fetch }) {
  const res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(30_000),
  });
  if ([400, 401, 403].includes(res.status)) {
    throw new Error('The AI service didn’t accept this key. Check that you copied all of it and picked the right service.');
  }
  if (!res.ok) {
    throw new Error(`Could not load the model list (${res.status})`);
  }
  const body = await res.json();
  return (body.data || [])
    .map((model) => model.id)
    .filter((id) => id && !isClaudeSubscriptionModel(id))
    .sort();
}

module.exports = { KEY_PROVIDERS, listModels, isClaudeSubscriptionModel };

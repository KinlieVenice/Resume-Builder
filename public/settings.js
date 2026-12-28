'use strict';

// 9router's dashboard is only reachable from the computer that runs the app.
const onThisComputer = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

const aiState = { info: null, source: null, models: [] };

function renderAi() {
  const { info, source } = aiState;
  const viaGateway = source === 'gateway';
  const sourceText = { env: 'with the API key in .env', key: 'with your API key', gateway: 'through 9router' };
  const running = Boolean(info.gateway && info.gateway.running);
  el('ai-current').textContent = info.model
    ? `Now using ${info.model} ${sourceText[info.source]}.`
    : 'No AI is set up yet.';
  el('ai-notice').classList.toggle('hidden', Boolean(info.model));
  el('ai-source').querySelector('[value="env"]').hidden = !info.envAvailable;
  el('ai-source').querySelector('[value="gateway"]').hidden = !onThisComputer && source !== 'gateway';
  el('ai-source').value = source;
  el('gateway-steps').classList.toggle('hidden', !viaGateway);
  el('start-gateway-btn').classList.toggle('hidden', running);
  el('gateway-login').classList.toggle('hidden', !running);
  el('key-steps').classList.toggle('hidden', source !== 'key');
  el('key-current').textContent = info.key ? `Saved: ${el('key-provider').querySelector(`[value="${info.key.provider}"]`).textContent}, key ending in ${info.key.ending}.` : '';
  el('remove-key-btn').classList.toggle('hidden', !info.key);
  el('model-picker').classList.toggle('hidden', (viaGateway && !running) || (source === 'key' && !info.key));
  if (running) {
    const { port, password, connections } = info.gateway;
    el('open-gateway-link').href = `http://${window.location.hostname}:${port}/dashboard/providers`;
    el('gateway-password').value = password;
    el('gateway-connections').textContent = connections === null
      ? ''
      : connections ? `${connections} AI account${connections === 1 ? '' : 's'} connected.` : 'No AI account connected yet.';
  }
  renderModels();
}

function renderModels() {
  const select = el('model-select');
  const query = el('model-search').value.trim().toLowerCase();
  const previous = select.value || (aiState.source === aiState.info.source ? aiState.info.model : '');
  const matches = aiState.models.filter((id) => id.toLowerCase().includes(query));
  select.innerHTML = '';
  for (const id of matches) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = id;
    select.append(option);
  }
  if (matches.includes(previous)) select.value = previous;
  el('model-empty').textContent = aiState.models.length ? (matches.length ? '' : 'No model matches your search.') : 'No models yet. Connect an AI account first, then refresh.';
}

async function loadAi() {
  aiState.info = await fetchJson('/api/ai');
  const { source, model } = aiState.info;
  aiState.source = aiState.source || (source === 'gateway' && !model && !onThisComputer ? 'key' : source);
  renderAi();
}

async function loadModels() {
  el('ai-error').textContent = '';
  aiState.models = [];
  try {
    const { key, gateway } = aiState.info;
    if (aiState.source === 'env' || (aiState.source === 'key' ? key : gateway.running)) {
      aiState.models = await fetchJson(`/api/ai/models?source=${aiState.source}`);
    }
  } catch (err) {
    el('ai-error').textContent = err.message;
  }
  renderModels();
}

const refreshAi = async () => {
  await loadAi();
  await loadModels();
};

tabLoaders.settings = withLoading('Loading settings…', async () => {
  renderDefaults();
  await refreshAi();
});
el('ai-notice-btn').addEventListener('click', () => navigate('/settings'));

function renderDefaults() {
  const fill = (id, first, items, chosen) => {
    el(id).replaceChildren(new Option(first, ''), ...items.map((item) => new Option(item.name, String(item.id))));
    el(id).value = items.some((item) => String(item.id) === chosen) ? chosen : '';
  };
  fill('default-person', 'The last one you used', state.people, state.defaults.personId);
  fill('default-skill', 'The last one used for that person', state.skills, state.defaults.skillId);
}

for (const id of ['default-person', 'default-skill']) {
  el(id).addEventListener('change', withLoading('Saving your defaults…', async () => {
    state.defaults = await fetchJson('/api/defaults', {
      method: 'PUT',
      body: { personId: el('default-person').value || null, skillId: el('default-skill').value || null },
    });
    if (!studioDraft()) await showStudio(null);
    showToast('Defaults saved. New applications will start with them.');
  }));
}

el('ai-source').addEventListener('change', withLoading('Loading models…', async () => {
  aiState.source = el('ai-source').value;
  renderAi();
  await loadModels();
}));

el('start-gateway-btn').addEventListener('click', withLoading('Starting 9router…', async () => {
  el('ai-error').textContent = '';
  try {
    await fetchJson('/api/ai/gateway', { method: 'POST' });
    await refreshAi();
  } catch (err) {
    el('ai-error').textContent = err.message;
  }
}));

el('save-key-btn').addEventListener('click', withLoading('Checking your key…', async () => {
  el('ai-error').textContent = '';
  el('ai-status').textContent = '';
  try {
    await fetchJson('/api/ai/key', { method: 'PUT', body: { provider: el('key-provider').value, apiKey: el('key-value').value } });
    el('key-value').value = '';
    await refreshAi();
  } catch (err) {
    el('ai-error').textContent = err.message;
  }
}));

el('remove-key-btn').addEventListener('click', withLoading('Removing your key…', async () => {
  await fetchJson('/api/ai/key', { method: 'DELETE' });
  await refreshAi();
}));

el('password-form').addEventListener('submit', (event) => {
  event.preventDefault();
  withLoading('Changing your password…', async () => {
    el('password-error').textContent = '';
    el('password-status').textContent = '';
    try {
      await fetchJson('/api/account/password', {
        method: 'PUT',
        body: { currentPassword: el('current-password').value, newPassword: el('new-password').value },
      });
      el('password-form').reset();
      el('password-status').textContent = '✅ Password changed.';
    } catch (err) {
      el('password-error').textContent = err.message;
    }
  })();
});

el('copy-password-btn').addEventListener('click', async () => {
  el('gateway-password').select();
  await navigator.clipboard.writeText(el('gateway-password').value);
  el('copy-password-btn').textContent = 'Copied';
  setTimeout(() => { el('copy-password-btn').textContent = 'Copy'; }, 2000);
});

el('refresh-models-btn').addEventListener('click', withLoading('Loading models…', refreshAi));
el('model-search').addEventListener('input', renderModels);

// Pick up new accounts when the person comes back from the 9router tab.
window.addEventListener('focus', () => {
  const waiting = aiState.info && aiState.source === 'gateway' && aiState.info.gateway?.running && !aiState.models.length;
  if (waiting && !el('settings-panel').classList.contains('hidden')) refreshAi().catch(() => {});
});

el('save-ai-btn').addEventListener('click', withLoading('Testing your AI…', async () => {
  el('ai-error').textContent = '';
  el('ai-status').textContent = '';
  const model = el('model-select').value;
  if (!model) {
    el('ai-error').textContent = 'Pick a model first.';
    return;
  }
  try {
    await fetchJson('/api/ai', { method: 'PUT', body: { source: aiState.source, model } });
    await loadAi();
    await fetchJson('/api/ai/test', { method: 'POST' });
    el('ai-status').textContent = `✅ ${model} is working.`;
  } catch (err) {
    el('ai-error').textContent = `Saved, but the test failed: ${err.message}`;
  }
}));

el('restore-input').addEventListener('change', withLoading('Restoring your backup…', async () => {
  const file = el('restore-input').files[0];
  if (!file) return;
  el('backup-error').textContent = '';
  try {
    const backup = JSON.parse(await file.text());
    const answer = await showAlert({ icon: 'warning', titleText: 'Replace everything with this backup?', text: 'All your current people, resume skills and saved jobs will be replaced. Download a backup of them first if you want to keep them.', showCancelButton: true, confirmButtonText: 'Replace everything', focusCancel: true });
    if (!answer.isConfirmed) return;
    const restored = await fetchJson('/api/restore', { method: 'POST', body: backup });
    forgetDrafts();
    await showAlert({ icon: 'success', titleText: 'Backup restored', text: `${restored.people} people, ${restored.jobs} jobs, ${restored.skills} resume skills.` });
    window.location.reload();
  } catch (err) {
    el('backup-error').textContent = err instanceof SyntaxError ? 'This file is not a Tailor backup.' : err.message;
  } finally {
    el('restore-input').value = '';
  }
}));

loadAi().catch((err) => { el('operation-error').textContent = err.message; });

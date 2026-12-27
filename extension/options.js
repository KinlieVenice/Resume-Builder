'use strict';

const DEFAULT_ADDRESS = 'http://localhost:3000';
const input = document.getElementById('address');
const status = document.getElementById('status');

chrome.storage.sync.get('address').then(({ address }) => { input.value = address || DEFAULT_ADDRESS; });

document.getElementById('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const { origin, protocol, hostname } = new URL(input.value);
  // The browser only shows this question straight after a click.
  const allowed = await chrome.permissions.request({ origins: [`${protocol}//${hostname}/*`] });
  if (!allowed) {
    status.textContent = 'Not saved. The extension needs access to that address to hand over the job post.';
    return;
  }
  await chrome.storage.sync.set({ address: origin });
  input.value = origin;
  status.textContent = 'Saved.';
});

'use strict';

const el = (id) => document.getElementById(id);
let options = { firstAccount: false, needsCode: false };
let signingUp = false;

// Back to the page the person asked for, but only if it is one of this app's own.
function nextPage() {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  return /^\/(people|skills|studio|jobs|settings)(\?job=\d+)?$/.test(next) ? next : '/';
}

function render() {
  el('login-title').textContent = signingUp ? 'Create your account' : 'Log in';
  el('login-btn').textContent = signingUp ? 'Create account' : 'Log in';
  el('login-hint').textContent = signingUp
    ? `${options.firstAccount ? 'This is the first account, so it keeps any profiles and jobs already saved in this app. ' : ''}Use at least 8 characters for your password.`
    : 'Your profiles, jobs and AI setup are kept separate from other accounts.';
  el('password').autocomplete = signingUp ? 'new-password' : 'current-password';
  el('code-field').classList.toggle('hidden', !signingUp || !options.needsCode);
  el('switch-text').textContent = signingUp ? 'Already have an account?' : 'New here?';
  el('switch-btn').textContent = signingUp ? 'Log in' : 'Create an account';
  el('login-error').textContent = '';
}

el('switch-btn').addEventListener('click', () => { signingUp = !signingUp; render(); });

el('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  el('login-error').textContent = '';
  el('login-btn').disabled = true;
  try {
    const res = await fetch(`/api/account/${signingUp ? 'signup' : 'login'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: el('username').value, password: el('password').value, code: el('code').value }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    window.location.href = nextPage();
  } catch (err) {
    el('login-error').textContent = err.message;
  } finally {
    el('login-btn').disabled = false;
  }
});

render();
fetch('/api/account/options').then((res) => res.json()).then((loaded) => {
  options = loaded;
  signingUp = options.firstAccount;
  render();
});

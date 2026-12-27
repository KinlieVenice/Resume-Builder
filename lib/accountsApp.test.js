'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openAccounts } = require('./accounts');
const { createAccountsApp } = require('./accountsApp');
const { openDb } = require('./db');
const { createApp } = require('../server');

async function start(options = {}) {
  const accounts = openAccounts(':memory:');
  const createWorkspace = () => createApp({ db: openDb(':memory:') });
  const server = createAccountsApp({ accounts, createWorkspace, ...options }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  // A tiny browser: keeps its own session cookie.
  const browser = () => {
    let cookie = '';
    const visit = async (path, method = 'GET', body) => {
      const res = await fetch(base + path, {
        method,
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: body && JSON.stringify(body),
      });
      const [set] = res.headers.getSetCookie();
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      return { status: res.status, set, location: res.headers.get('location'), body: /json/.test(res.headers.get('content-type')) ? JSON.parse(text) : text };
    };
    visit.cookie = () => cookie;
    visit.useCookie = (value) => { cookie = value; };
    return visit;
  };
  return { server, browser };
}

const ada = { username: 'ada', password: 'correct horse' };
const bob = { username: 'bob', password: 'battery staple' };

test('nothing but the login page is reachable without logging in', async () => {
  const { server, browser } = await start();
  try {
    const visit = browser();
    for (const path of ['/api/people', '/api/backup', '/api/ai', '/api/account']) assert.equal((await visit(path)).status, 401, path);
    assert.equal((await visit('/api/restore', 'POST', {})).status, 401);
    assert.equal((await visit('/')).location, '/login');
    assert.equal((await visit('/index.html')).location, '/login');
    assert.equal((await visit('/jobs?job=3')).location, `/login?next=${encodeURIComponent('/jobs?job=3')}`);
    for (const path of ['/login', '/manifest.webmanifest', '/icons/icon-192.png']) assert.equal((await visit(path)).status, 200, path);
    visit.useCookie('tailor_session=made-up');
    assert.equal((await visit('/api/people')).status, 401);
  } finally {
    server.close();
  }
});

test('each account sees only its own data and AI setup', async () => {
  const { server, browser } = await start();
  try {
    const [first, second] = [browser(), browser()];
    const signup = await first('/api/account/signup', 'POST', ada);
    assert.equal(signup.status, 201);
    assert.match(signup.set, /HttpOnly/);
    assert.match(signup.set, /SameSite=Lax/);
    await second('/api/account/signup', 'POST', bob);

    await first('/api/people', 'POST', { name: 'Ada Lovelace' });
    await first('/api/ai/key', 'PUT', { provider: 'openai', apiKey: 'ada-secret-key' });
    assert.deepEqual((await second('/api/people')).body, []);
    assert.equal((await second('/api/cv/ada-lovelace')).status, 404);
    assert.equal((await second('/api/ai')).body.key, null);
    assert.deepEqual((await second('/api/backup')).body.people, []);
    assert.equal((await first('/api/people')).body.length, 1);
    assert.equal((await second('/api/account')).body.username, 'bob');
  } finally {
    server.close();
  }
});

test('login checks the password, ignores username case, and logout ends the session', async () => {
  const { server, browser } = await start();
  try {
    await browser()('/api/account/signup', 'POST', ada);
    const visit = browser();
    assert.equal((await visit('/api/account/login', 'POST', { ...ada, password: 'wrong' })).status, 401);
    assert.equal((await visit('/api/account/login', 'POST', { ...ada, username: 'nobody' })).status, 401);
    assert.equal((await visit('/api/account/login', 'POST', { ...ada, username: 'ADA' })).status, 200);
    const stolen = visit.cookie();
    assert.equal((await visit('/api/account/logout', 'POST')).status, 204);
    visit.useCookie(stolen);
    assert.equal((await visit('/api/people')).status, 401);
  } finally {
    server.close();
  }
});

test('signup rejects taken usernames, weak passwords, and a wrong invite code', async () => {
  const { server, browser } = await start({ signupCode: 'friends' });
  try {
    const visit = browser();
    assert.equal((await visit('/api/account/signup', 'POST', ada)).status, 403);
    assert.equal((await visit('/api/account/signup', 'POST', { ...ada, code: 'friends', password: 'short' })).status, 400);
    assert.equal((await visit('/api/account/signup', 'POST', { ...ada, code: 'friends' })).status, 201);
    assert.match((await visit('/api/account/signup', 'POST', { ...ada, username: 'Ada', code: 'friends' })).body.error, /taken/);
  } finally {
    server.close();
  }
});

test('repeated wrong passwords are blocked, even if the next one is right', async () => {
  const { server, browser } = await start();
  try {
    const visit = browser();
    await visit('/api/account/signup', 'POST', ada);
    await visit('/api/account/signup', 'POST', bob);
    for (let i = 0; i < 10; i += 1) await visit('/api/account/login', 'POST', { ...ada, password: 'wrong' });
    assert.equal((await visit('/api/account/login', 'POST', ada)).status, 429);
    assert.equal((await visit('/api/account/login', 'POST', bob)).status, 200);
  } finally {
    server.close();
  }
});

test('changing the password signs out other devices and keeps this one', async () => {
  const { server, browser } = await start();
  try {
    const [here, elsewhere] = [browser(), browser()];
    await here('/api/account/signup', 'POST', ada);
    await elsewhere('/api/account/login', 'POST', ada);
    const change = (currentPassword) => here('/api/account/password', 'PUT', { currentPassword, newPassword: 'a new password' });
    assert.equal((await change('wrong')).status, 403);
    assert.equal((await change(ada.password)).status, 200);
    assert.equal((await here('/api/people')).status, 200);
    assert.equal((await elsewhere('/api/people')).status, 401);
    assert.equal((await elsewhere('/api/account/login', 'POST', ada)).status, 401);
  } finally {
    server.close();
  }
});

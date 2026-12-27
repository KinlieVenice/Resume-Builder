'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');

const COOKIE = 'tailor_session';
const PAGE_PATHS = ['/people', '/skills', '/studio', '/jobs', '/settings'];
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

function readCookie(req) {
  const pair = (req.headers.cookie || '').split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  return pair ? pair.slice(COOKIE.length + 1) : null;
}

function sameText(a, b) {
  const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

// Sign-in in front of the workspace. Every account gets its own workspace app, with its
// own database and AI connection, so one account's requests can't touch another's data.
function createAccountsApp({ accounts, createWorkspace, signupCode }) {
  const app = express();
  const publicDir = path.join(__dirname, '..', 'public');
  const workspaces = new Map();
  const failures = new Map();

  function workspaceFor(account) {
    if (!workspaces.has(account.id)) workspaces.set(account.id, createWorkspace(account));
    return workspaces.get(account.id);
  }

  function signIn(req, res, account) {
    res.cookie(COOKIE, accounts.startSession(account.id), {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
      maxAge: accounts.sessionDays * 86_400_000,
    });
  }

  function recentFailures(key) {
    const entry = failures.get(key);
    if (entry && entry.until < Date.now()) failures.delete(key);
    return failures.get(key)?.count || 0;
  }

  function recordFailure(key) {
    for (const [other, entry] of failures) if (entry.until < Date.now()) failures.delete(other);
    failures.set(key, { count: recentFailures(key) + 1, until: Date.now() + FAILURE_WINDOW_MS });
  }

  const json = express.json({ limit: '10kb' });
  const tooMany = { error: 'Too many wrong attempts. Wait 15 minutes and try again.' };

  app.get('/login', (req, res) => res.sendFile(path.join(publicDir, 'login.html')));
  app.use('/icons', express.static(path.join(publicDir, 'icons')));
  for (const file of ['login.js', 'style.css', 'manifest.webmanifest']) {
    app.get(`/${file}`, (req, res) => res.sendFile(path.join(publicDir, file)));
  }

  app.get('/api/account/options', (req, res) => {
    res.json({ firstAccount: accounts.count() === 0, needsCode: Boolean(signupCode) });
  });

  app.post('/api/account/signup', json, async (req, res) => {
    const { username, password, code } = req.body || {};
    const key = `signup:${req.ip}`;
    if (recentFailures(key) >= MAX_FAILURES) return res.status(429).json(tooMany);
    if (signupCode && !sameText(code || '', signupCode)) {
      recordFailure(key);
      return res.status(403).json({ error: 'That invite code isn’t right.' });
    }
    try {
      signIn(req, res, await accounts.create(username, password));
      return res.status(201).json({ ok: true });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/account/login', json, async (req, res) => {
    const { username = '', password = '' } = req.body || {};
    const key = `login:${req.ip}:${String(username).trim().toLowerCase()}`;
    if (recentFailures(key) >= MAX_FAILURES) return res.status(429).json(tooMany);
    const account = await accounts.verify(username, password);
    if (!account) {
      recordFailure(key);
      return res.status(401).json({ error: 'Wrong username or password.' });
    }
    failures.delete(key);
    signIn(req, res, account);
    return res.json({ ok: true });
  });

  app.use((req, res, next) => {
    req.account = accounts.sessionAccount(readCookie(req));
    if (req.account) return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Please log in again.' });
    if (!PAGE_PATHS.includes(req.path)) return res.redirect('/login');
    return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  });

  app.get('/api/account', (req, res) => res.json(req.account));

  app.post('/api/account/logout', (req, res) => {
    accounts.endSession(readCookie(req));
    res.clearCookie(COOKIE);
    res.status(204).end();
  });

  app.put('/api/account/password', json, async (req, res) => {
    const { currentPassword = '', newPassword } = req.body || {};
    const key = `password:${req.account.id}`;
    if (recentFailures(key) >= MAX_FAILURES) return res.status(429).json(tooMany);
    if (!(await accounts.verify(req.account.username, currentPassword))) {
      recordFailure(key);
      return res.status(403).json({ error: 'Your current password isn’t right.' });
    }
    try {
      await accounts.setPassword(req.account.username, newPassword);
      signIn(req, res, req.account);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  app.use((req, res, next) => workspaceFor(req.account)(req, res, next));

  return app;
}

module.exports = { createAccountsApp, PAGE_PATHS };

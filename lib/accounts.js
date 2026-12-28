'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

const scrypt = promisify(crypto.scrypt);
const SCRYPT_OPTIONS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const MIN_PASSWORD_LENGTH = 8;
const SESSION_DAYS = 30;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
`;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 32, SCRYPT_OPTIONS);
  return `${salt.toString('base64')}:${key.toString('base64')}`;
}

async function matchesHash(password, stored) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'base64'));
  return crypto.timingSafeEqual(await scrypt(password, salt, 32, SCRYPT_OPTIONS), key);
}

// Only a hash is stored, so a copy of the database can't be used to sign in.
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function validate(username, password) {
  if (typeof username !== 'string' || !/^\S{3,100}$/.test(username.trim())) {
    throw new Error('Use a username of at least 3 characters, without spaces.');
  }
  validatePassword(password);
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
}

function openAccounts(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  const decoyHash = hashPassword(crypto.randomBytes(16).toString('hex'));

  const find = (username) => db.prepare('SELECT * FROM accounts WHERE username = ?').get(String(username).trim());

  async function create(username, password) {
    validate(username, password);
    const passwordHash = await hashPassword(password);
    try {
      const { lastInsertRowid } = db.prepare('INSERT INTO accounts (username, password_hash, created_at) VALUES (?, ?, ?)')
        .run(username.trim(), passwordHash, new Date().toISOString());
      return { id: Number(lastInsertRowid), username: username.trim() };
    } catch (err) {
      if (/UNIQUE/.test(err.message)) throw new Error('That username is taken.');
      throw err;
    }
  }

  async function verify(username, password) {
    const account = find(username);
    // Does the same work for unknown usernames, so timing doesn't reveal which exist.
    const ok = await matchesHash(String(password), account ? account.password_hash : await decoyHash);
    return account && ok ? { id: account.id, username: account.username } : null;
  }

  // Also signs the account out everywhere.
  async function setPassword(username, password) {
    validatePassword(password);
    const account = find(username);
    if (!account) throw new Error(`No account called "${username}".`);
    db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(await hashPassword(password), account.id);
    db.prepare('DELETE FROM sessions WHERE account_id = ?').run(account.id);
  }

  function startSession(accountId) {
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
      .run(hashToken(token), accountId, Date.now() + SESSION_DAYS * 86_400_000);
    return token;
  }

  function sessionAccount(token) {
    if (!token) return null;
    const row = db.prepare(
      `SELECT accounts.id, accounts.username FROM sessions JOIN accounts ON accounts.id = sessions.account_id
       WHERE token_hash = ? AND expires_at > ?`,
    ).get(hashToken(token), Date.now());
    return row ? { ...row } : null;
  }

  function endSession(token) {
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  const count = () => db.prepare('SELECT COUNT(*) AS total FROM accounts').get().total;

  return { create, verify, setPassword, startSession, sessionAccount, endSession, count, sessionDays: SESSION_DAYS };
}

module.exports = { openAccounts };

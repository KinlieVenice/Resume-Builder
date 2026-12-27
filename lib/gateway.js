'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const START_TIMEOUT_MS = 60_000;
const API_KEY_NAME = 'tailor';

// Runs a private copy of 9router next to this app. People sign in to their AI provider
// in 9router's own dashboard; this app only ever holds a local API key for the gateway.
function createGateway({ dataDir, port = 20129, host = '127.0.0.1' }) {
  const homeDir = path.join(dataDir, '9router');
  const origin = `http://127.0.0.1:${port}`;
  let child = null;
  let starting = null;

  function secret(name, create) {
    const file = path.join(homeDir, name);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
    if (!create) return null;
    const value = create();
    fs.mkdirSync(homeDir, { recursive: true });
    fs.writeFileSync(file, value, { mode: 0o600 });
    return value;
  }

  const password = () => secret('dashboard-password', () => crypto.randomBytes(9).toString('base64url'));

  async function isHealthy() {
    try {
      const res = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(2000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function launch() {
    if (await isHealthy()) {
      throw new Error(`Port ${port} is already in use. Set NINEROUTER_PORT in .env to another number and restart.`);
    }
    // The server is started directly: the `9router` command would also stop any other
    // 9router already running on this computer.
    const serverPath = require.resolve('9router/app/custom-server.js');
    fs.mkdirSync(homeDir, { recursive: true });
    const log = fs.openSync(path.join(homeDir, 'server.log'), 'w');
    // 9router has no need for this app's own secrets.
    const { OPENROUTER_API_KEY, APP_PASSWORD, ...env } = process.env;
    const running = spawn(process.execPath, [serverPath], {
      cwd: path.dirname(serverPath),
      stdio: ['ignore', log, log],
      windowsHide: true,
      env: {
        ...env,
        NODE_ENV: 'production',
        DATA_DIR: homeDir,
        PORT: String(port),
        HOSTNAME: host,
        INITIAL_PASSWORD: password(),
      },
    });
    fs.closeSync(log);
    child = running;
    let failure = null;
    running.once('error', (err) => { failure = err.message; });
    running.once('exit', (code) => {
      failure = failure || `it stopped with code ${code}`;
      if (child === running) child = null;
    });

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (failure) throw new Error(`9router could not start: ${failure}. See data/9router/server.log.`);
      if (await isHealthy()) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    running.kill();
    throw new Error('9router took too long to start. See data/9router/server.log.');
  }

  function start() {
    if (child && !starting) return Promise.resolve();
    if (!starting) {
      starting = launch().finally(() => { starting = null; });
    }
    return starting;
  }

  // Returns null when the person has changed the dashboard password themselves.
  async function login() {
    const res = await fetch(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: password() }),
    });
    if (!res.ok) return null;
    return res.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
  }

  async function getApiKey() {
    const saved = secret('api-key');
    if (saved) return saved;
    const cookie = await login();
    if (!cookie) throw new Error('Could not sign in to 9router to create an API key.');
    const res = await fetch(`${origin}/api/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: API_KEY_NAME }),
    });
    const body = await res.json();
    if (!res.ok || !body.key) throw new Error('9router did not return an API key.');
    return secret('api-key', () => body.key);
  }

  // null means unknown, which happens once the dashboard password has been changed.
  async function countConnections() {
    const cookie = await login();
    if (!cookie) return null;
    const res = await fetch(`${origin}/api/providers`, { headers: { Cookie: cookie } });
    if (!res.ok) return null;
    const { connections = [] } = await res.json();
    return connections.filter((connection) => connection.isActive !== false).length;
  }

  async function connection() {
    await start();
    return { apiKey: await getApiKey(), baseUrl: `${origin}/v1` };
  }

  async function status() {
    const running = Boolean(child) && !starting;
    return {
      running,
      port,
      password: running ? password() : null,
      connections: running ? await countConnections() : null,
    };
  }

  function stop() {
    if (child) child.kill();
  }

  return { start, status, connection, stop };
}

module.exports = { createGateway };

'use strict';

// Keeps unfinished work. Each browser tab holds its own copy, so a refresh brings back
// exactly what was there, and the account holds the latest one for new tabs and devices.

const DRAFT_DELAY_MS = 800;
const RETRY_DELAY_MS = 10_000;
const waitingDrafts = new Map();
let keepingDrafts = false;

const draftKey = (name) => `tailor.draft.${name}.${state.account.id}`;

function setDraftStatus(name, text) {
  const status = el(`${name}-draft-status`);
  if (status) status.textContent = text;
}

// `draft` is null once there is nothing unfinished left.
function keepDraft(name, draft) {
  if (!keepingDrafts) return;
  const text = JSON.stringify(draft);
  try {
    if (sessionStorage.getItem(draftKey(name)) === text) return;
    sessionStorage.setItem(draftKey(name), text);
  } catch {
    // Storage can be blocked or full; the account copy below still works.
  }
  setDraftStatus(name, draft ? 'Saving draft…' : '');
  queueDraft(name, draft, DRAFT_DELAY_MS);
}

function queueDraft(name, draft, delay) {
  clearTimeout(waitingDrafts.get(name)?.timer);
  waitingDrafts.set(name, { draft, timer: setTimeout(() => sendDraft(name), delay) });
}

async function sendDraft(name, options = {}) {
  const { draft, timer } = waitingDrafts.get(name);
  clearTimeout(timer);
  waitingDrafts.delete(name);
  try {
    await fetchJson(`/api/drafts/${name}`, { method: 'PUT', body: { draft }, ...options });
    if (!waitingDrafts.has(name)) setDraftStatus(name, draft ? 'Draft saved' : '');
  } catch {
    if (waitingDrafts.has(name)) return;
    setDraftStatus(name, 'Draft not saved yet. Trying again…');
    queueDraft(name, draft, RETRY_DELAY_MS);
  }
}

const sendDrafts = (options) => Promise.all([...waitingDrafts.keys()].map((name) => sendDraft(name, options)));

function forgetDrafts() {
  keepingDrafts = false;
  for (const { timer } of waitingDrafts.values()) clearTimeout(timer);
  waitingDrafts.clear();
  for (const name of ['studio', 'studioPrevious', 'profile', 'skill']) sessionStorage.removeItem(draftKey(name));
}

async function restoreDrafts() {
  const drafts = await fetchJson('/api/drafts');
  for (const name of Object.keys(drafts)) {
    try {
      const own = sessionStorage.getItem(draftKey(name));
      if (own !== null) drafts[name] = JSON.parse(own);
    } catch {
      // Falls back to the account copy.
    }
  }
  const { profile, skill, studio, studioPrevious } = drafts;
  if (profile) {
    const personId = state.people.some((person) => person.id === profile.personId) ? profile.personId : null;
    showProfile({ ...profile, personId });
    // Half-typed JSON can't be shown as a form.
    if (el('cv-error').textContent) showProfileView('json');
    setDraftStatus('profile', 'Unsaved changes restored');
  }
  if (skill) {
    const id = state.skills.some((other) => other.id === skill.id) ? skill.id : null;
    showSkill({ ...skill, id }, id === null ? undefined : skill.saved);
    if (id === null) state.savedSkill = { name: '', content: '' };
    el('skill-request').value = skill.request;
    setDraftStatus('skill', 'Unsaved changes restored');
  }
  setPreviousStudio(studioPrevious);
  await showStudio(studio);
  if (studio) setDraftStatus('studio', 'Draft restored');
  keepingDrafts = true;
}

// Phones often close pages without warning, so send what's waiting as soon as one is hidden.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return;
  sendDrafts({ keepalive: true });
  saveOpenJob({ keepalive: true });
});

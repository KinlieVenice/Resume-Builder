'use strict';

const onMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = onMac ? '⌘' : 'Ctrl+';

// Quick search

const PALETTE_LIMIT = 12;
const palette = { items: [], shown: [], active: 0 };

function paletteItems(jobs) {
  return [
    ...Object.values(PAGES).map(({ path, title }) => ({ label: title, kind: 'Page', run: () => navigate(path) })),
    { label: 'New application', kind: 'Action', run: async () => { await navigate('/studio'); el('new-application-btn').click(); } },
    { label: 'Add person', kind: 'Action', run: async () => { await navigate('/people'); el('new-person-btn').click(); } },
    { label: 'Import a resume PDF', kind: 'Action', run: async () => { await navigate('/people'); el('upload-pdf-input').click(); } },
    { label: 'New resume skill', kind: 'Action', run: async () => { await navigate('/skills'); el('new-skill-btn').click(); } },
    { label: 'Keyboard shortcuts', kind: 'Action', run: () => el('shortcuts-dialog').showModal() },
    { label: 'Log out', kind: 'Action', run: () => el('logout-btn').click() },
    ...jobs.map((job) => ({ label: jobLabel(job), kind: job.status, run: () => navigate(jobPath(job)) })),
    ...state.people.map((person) => ({ label: person.name, kind: 'Person', run: async () => { await navigate('/people'); await selectPerson(person.id); } })),
    ...state.skills.map((skill) => ({ label: skill.name, kind: 'Resume skill', run: async () => { await navigate('/skills'); await openSkill(skill.id); } })),
  ];
}

async function openPalette() {
  el('palette-input').value = '';
  palette.items = paletteItems([]);
  renderPalette();
  el('palette').showModal();
  try {
    palette.items = paletteItems(await fetchJson('/api/jobs/titles'));
    renderPalette();
  } catch {
    // Everything except jobs can still be found.
  }
}

function renderPalette() {
  const words = el('palette-input').value.toLowerCase().split(/\s+/).filter(Boolean);
  palette.shown = palette.items
    .filter(({ label, kind }) => words.every((word) => `${label} ${kind}`.toLowerCase().includes(word)))
    .slice(0, PALETTE_LIMIT);
  palette.active = 0;
  el('palette-list').replaceChildren(...palette.shown.map((item, index) => {
    const option = document.createElement('li');
    option.id = `palette-option-${index}`;
    option.setAttribute('role', 'option');
    const kind = document.createElement('small');
    kind.textContent = item.kind;
    option.append(item.label, kind);
    option.addEventListener('click', () => runPaletteItem(item));
    return option;
  }));
  el('palette-empty').classList.toggle('hidden', palette.shown.length > 0);
  highlightPaletteItem(0);
}

function highlightPaletteItem(index) {
  const options = [...el('palette-list').children];
  palette.active = options.length ? (index + options.length) % options.length : 0;
  options.forEach((option, position) => option.setAttribute('aria-selected', String(position === palette.active)));
  options[palette.active]?.scrollIntoView({ block: 'nearest' });
  if (options.length) el('palette-input').setAttribute('aria-activedescendant', `palette-option-${palette.active}`);
  else el('palette-input').removeAttribute('aria-activedescendant');
}

function runPaletteItem(item) {
  el('palette').close();
  item.run();
}

el('palette-input').addEventListener('input', renderPalette);
el('palette-input').addEventListener('keydown', (event) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step) {
    event.preventDefault();
    highlightPaletteItem(palette.active + step);
  } else if (event.key === 'Enter' && !event.isComposing && palette.shown.length) {
    event.preventDefault();
    runPaletteItem(palette.shown[palette.active]);
  }
});

for (const id of ['palette', 'shortcuts-dialog']) {
  // A click on the dialog itself, not its contents, is a click outside it.
  el(id).addEventListener('click', (event) => { if (event.target === el(id)) el(id).close(); });
}
el('close-shortcuts-btn').addEventListener('click', () => el('shortcuts-dialog').close());
el('open-shortcuts-btn').addEventListener('click', () => el('shortcuts-dialog').showModal());
el('search-btn').addEventListener('click', openPalette);
for (const key of document.querySelectorAll('.mod-key')) key.textContent = MOD;

// Keys

async function saveCurrent() {
  const tab = tabInAddress();
  if (tab === 'people') {
    el('save-cv-btn').click();
  } else if (tab === 'skills') {
    if (el('save-skill-btn').offsetParent) el('save-skill-btn').click();
  } else if (tab === 'jobs') {
    if (state.openJob && await saveOpenJob()) showToast('All changes saved');
  } else if (tab === 'tailor' && studioDraft()) {
    await sendDrafts();
    showToast('Draft saved. Use Save job to add it to your tracker.');
  }
}

// Only from the fields that ask for something, so it can't replace a document being edited.
function createCurrent(target) {
  if (target.closest('.tailor-controls')) el('tailor-btn').click();
  else if (target.id === 'letter-notes') el('letter-btn').click();
  else if (target.id === 'skill-request') el('generate-skill-btn').click();
}

const isTyping = (target) => target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);

document.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  const key = event.key.toLowerCase();
  const mod = (onMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.altKey && !event.shiftKey;
  const busy = Boolean(document.querySelector('dialog[open], .swal2-container'));

  if (mod && ['k', 's'].includes(key)) {
    event.preventDefault();
    if (event.repeat) return;
    if (key === 'k' && el('palette').open) el('palette').close();
    else if (!busy) (key === 'k' ? openPalette : saveCurrent)();
    return;
  }
  if (busy) return;
  if (mod && key === 'enter') {
    event.preventDefault();
    createCurrent(event.target);
  } else if (mod && key === 'p') {
    if (printDocumentInView()) event.preventDefault();
  } else if (key === 'escape') {
    if (tabInAddress() === 'jobs' && state.openJob && event.target.type !== 'search') closeOpenJob();
  } else if (!event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
    if (key === '?') {
      el('shortcuts-dialog').showModal();
    } else if (key === '/') {
      event.preventDefault();
      if (tabInAddress() === 'jobs') el('jobs-search').focus();
      else navigate('/jobs').then(() => el('jobs-search').focus());
    }
  }
});

'use strict';

marked.setOptions({ breaks: true });

const state = {
  account: null,
  people: [],
  selectedPersonId: null,
  skills: [],
  selectedSkillId: null,
  savedSkill: { name: '', content: '' },
  skillBeforeAi: null,
  // The person and job that the resume and letter on screen were written for.
  application: null,
  // What a "reopen" button can bring back after starting a new application.
  previousStudio: null,
  defaults: { personId: null, skillId: null },
  // The profile JSON the server holds, used to spot unsaved edits.
  savedProfile: '',
  jobs: [],
  openJob: null,
};

const el = (id) => document.getElementById(id);

// When the session has ended, any request sends the person back to the login page.
const browserFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const res = await browserFetch(...args);
  if (res.status === 401) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  return res;
};

let pendingOperations = 0;

function withLoading(message, action) {
  return async (...args) => {
    const dialog = el('loading-dialog');
    if (pendingOperations++ === 0) {
      el('operation-error').textContent = '';
      el('loading-message').textContent = message;
      dialog.showModal();
      document.body.classList.add('is-loading');
    }
    try {
      return await action(...args);
    } catch (error) {
      el('operation-error').textContent = error.message || 'Something went wrong. Please try again.';
    } finally {
      if (--pendingOperations === 0) {
        dialog.close();
        document.body.classList.remove('is-loading');
      }
    }
  };
}

el('loading-dialog').addEventListener('cancel', (event) => event.preventDefault());

async function showAlert(options) {
  const dialog = el('loading-dialog');
  // Native modal dialogs sit above SweetAlert; suspend the loader for the prompt.
  if (dialog.open) dialog.close();
  try {
    return await Swal.fire({
      background: '#fffef9',
      color: '#252b25',
      confirmButtonColor: '#b74726',
      cancelButtonColor: '#536347',
      ...options,
    });
  } finally {
    if (pendingOperations > 0) dialog.showModal();
  }
}

async function confirmDiscard(text) {
  const answer = await showAlert({ icon: 'warning', titleText: 'Discard unsaved changes?', text, showCancelButton: true, confirmButtonText: 'Discard changes', cancelButtonText: 'Keep editing', focusCancel: true });
  return answer.isConfirmed;
}

let toastTimer;

// A short message that doesn't interrupt, with an optional button such as Undo.
function showToast(message, { action, onAction } = {}) {
  const toast = el('toast');
  toast.innerHTML = '';
  toast.append(message);
  if (action) {
    const button = document.createElement('button');
    button.textContent = action;
    button.addEventListener('click', () => { hideToast(); onAction(); });
    toast.append(button);
  }
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 10_000 : 4_000);
}

function hideToast() {
  el('toast').classList.add('hidden');
}

// Every tab has its own address, so Back, refresh, bookmarks and new tabs work.
const PAGES = {
  people: { path: '/people', title: 'People' },
  skills: { path: '/skills', title: 'Resume skills' },
  tailor: { path: '/studio', title: 'Resume studio' },
  jobs: { path: '/jobs', title: 'Job tracker' },
  settings: { path: '/settings', title: 'Settings' },
};
// What a tab needs to load each time it opens.
const tabLoaders = {};

const tabInAddress = () => Object.keys(PAGES).find((tab) => PAGES[tab].path === window.location.pathname) || 'people';

function showTab(tab) {
  for (const name of Object.keys(PAGES)) {
    el(`tab-${name}`).classList.toggle('active', tab === name);
    if (tab === name) el(`tab-${name}`).setAttribute('aria-current', 'page');
    else el(`tab-${name}`).removeAttribute('aria-current');
    el(`${name}-panel`).classList.toggle('hidden', tab !== name);
  }
  document.title = `${PAGES[tab].title} · Tailor`;
}

async function openAddress() {
  const tab = tabInAddress();
  showTab(tab);
  if (tabLoaders[tab]) await tabLoaders[tab]();
}

async function navigate(address) {
  if (address !== window.location.pathname + window.location.search) {
    const fromJobsList = window.location.pathname + window.location.search === PAGES.jobs.path;
    window.history.pushState({ fromJobsList }, '', address);
    window.scrollTo(0, 0);
  }
  await openAddress();
}

// Leaves Ctrl-click and middle-click to the browser, so they open a new browser tab.
function navigateOnClick(link) {
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(link.getAttribute('href'));
  });
}

window.addEventListener('popstate', openAddress);
for (const link of document.querySelectorAll('.brand, .tab-btn')) navigateOnClick(link);

async function loadPeople() {
  return withLoading('Loading profiles…', async () => {
  const res = await fetch('/api/people');
  state.people = await res.json();
  renderPeopleList();
  renderPersonSelect();
  })();
}

function renderPeopleList() {
  const ul = el('people-list');
  ul.innerHTML = '';
  for (const person of state.people) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.className = 'person-button';
    button.textContent = person.name;
    button.setAttribute('aria-pressed', String(person.id === state.selectedPersonId));
    button.addEventListener('click', () => selectPerson(person.id));
    li.appendChild(button);
    li.dataset.id = person.id;
    if (person.id === state.selectedPersonId) li.classList.add('selected');
    ul.appendChild(li);
  }
}

function renderPersonSelect() {
  for (const selectId of ['person-select', 'jobs-person-select']) {
    const select = el(selectId);
    const previous = select.value;
    select.innerHTML = '';
    for (const person of state.people) {
      const opt = document.createElement('option');
      opt.value = person.id;
      opt.textContent = person.name;
      select.appendChild(opt);
    }
    const usual = previous || (selectId === 'jobs-person-select' && readLocal('jobsPerson')) || state.defaults.personId;
    if (state.people.some((person) => person.id === usual)) select.value = usual;
  }
  renderSkillSelect();
}

// Shows a profile in the editor. `saved` is what the server holds, used to spot unsaved edits.
function showProfile({ personId = null, title = 'New person', json = '', saved = json } = {}) {
  state.selectedPersonId = personId;
  state.savedProfile = saved;
  el('cv-editor-title').textContent = title;
  el('cv-error').textContent = '';
  setProfileJson(json);
  renderPeopleList();
  profileChanged();
}

const profileHasUnsavedEdits = () => el('cv-json').value !== state.savedProfile;

function profileChanged() {
  keepDraft('profile', profileHasUnsavedEdits() ? {
    personId: state.selectedPersonId,
    title: el('cv-editor-title').textContent,
    json: el('cv-json').value,
    saved: state.savedProfile,
  } : null);
}

async function confirmLeaveProfile() {
  return !profileHasUnsavedEdits() || confirmDiscard('Your edits to this profile will be lost.');
}

async function selectPerson(id) {
  if (id === state.selectedPersonId || !(await confirmLeaveProfile())) return;
  await withLoading('Loading your profile…', async () => {
    const cv = await fetchJson(`/api/cv/${id}`);
    showProfile({ personId: id, title: cv.name, json: JSON.stringify(cv, null, 2) });
  })();
}

el('cv-json').addEventListener('input', profileChanged);

el('new-person-btn').addEventListener('click', async () => {
  if (!(await confirmLeaveProfile())) return;
  showProfile({ json: JSON.stringify(
    { name: '', contact: '', summary: '', skills: [], experience: [], projects: [], education: [] },
    null,
    2,
  ) });
});

el('upload-pdf-input').addEventListener('change', () => {
  const file = el('upload-pdf-input').files[0];
  if (file) importPdf(file);
});

// A PDF can be dropped anywhere in the window. Other files are stopped too, since
// browsers would otherwise leave the app to open them.
let dropTimer;
window.addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  if (el('loading-dialog').open) return;
  document.body.classList.add('is-dropping');
  clearTimeout(dropTimer);
  dropTimer = setTimeout(() => document.body.classList.remove('is-dropping'), 200);
});
window.addEventListener('drop', async (event) => {
  const [file] = event.dataTransfer.files;
  if (!file) return;
  event.preventDefault();
  if (el('loading-dialog').open) return;
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    showToast('Drop a PDF resume to import it.');
    return;
  }
  await navigate('/people');
  await importPdf(file);
});

const importPdf = withLoading('Extracting your resume…', async (file) => {
  if (!(await confirmLeaveProfile())) {
    el('upload-pdf-input').value = '';
    return;
  }
  el('upload-error').textContent = '';
  const form = new FormData();
  form.append('pdf', file);

  el('upload-status').classList.remove('hidden');
  el('upload-label').classList.add('disabled');
  el('upload-pdf-input').disabled = true;

  try {
    const res = await fetch('/api/extract-cv', { method: 'POST', body: form });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'PDF extraction failed');
    }
    showProfile({ title: `${body.name} (from PDF — review before saving)`, json: JSON.stringify(body, null, 2), saved: '' });
  } catch (err) {
    el('upload-error').textContent = err.message;
  } finally {
    el('upload-pdf-input').value = '';
    el('upload-status').classList.add('hidden');
    el('upload-label').classList.remove('disabled');
    el('upload-pdf-input').disabled = false;
  }
});

el('save-cv-btn').addEventListener('click', withLoading('Saving your profile…', async () => {
  let cv;
  try {
    cv = JSON.parse(el('cv-json').value);
  } catch (err) {
    el('cv-error').textContent = `Invalid JSON: ${err.message}`;
    return;
  }
  if (!cv.name) {
    el('cv-error').textContent = 'name is required';
    return;
  }

  el('cv-error').textContent = '';
  const id = state.selectedPersonId;
  const saved = await fetchJson(id ? `/api/cv/${id}` : '/api/people', { method: id ? 'PUT' : 'POST', body: cv });
  // Stays on the saved profile, so saving halfway through an edit doesn't lose your place.
  state.selectedPersonId = id || saved.id;
  state.savedProfile = el('cv-json').value;
  el('cv-editor-title').textContent = cv.name;
  profileChanged();
  await loadPeople();
  showToast('Profile saved');
}));

el('delete-cv-btn').addEventListener('click', withLoading('Deleting your profile…', async () => {
  if (state.selectedPersonId) {
    const answer = await showAlert({ icon: 'warning', titleText: 'Delete this person?', text: `${el('cv-editor-title').textContent}’s profile and all their saved jobs will be permanently deleted.`, showCancelButton: true, confirmButtonText: 'Delete person', focusCancel: true });
    if (!answer.isConfirmed) return;
    await fetchJson(`/api/cv/${state.selectedPersonId}`, { method: 'DELETE' });
    if (state.application?.personId === state.selectedPersonId) clearStudio();
    showProfile();
    await loadPeople();
    studioChanged();
  } else if (await confirmLeaveProfile()) {
    showProfile();
  }
}));

// Small choices this browser remembers, kept apart per account since people can share one.
function readLocal(name) {
  try {
    return JSON.parse(localStorage.getItem(`tailor.${name}.${state.account.id}`));
  } catch {
    return null;
  }
}

function writeLocal(name, value) {
  try {
    localStorage.setItem(`tailor.${name}.${state.account.id}`, JSON.stringify(value));
  } catch {
    // Storage can be blocked; the choice still applies until the page is closed.
  }
}

// Which skill each person last used, so a new job description reuses it.
const readSkillChoices = () => readLocal('skillByPerson') || {};

function rememberSkillChoice(personId, skillId) {
  if (personId) writeLocal('skillByPerson', { ...readSkillChoices(), [personId]: skillId });
}

function renderSkillSelect() {
  const select = el('skill-select');
  select.innerHTML = '';
  for (const skill of state.skills) {
    const opt = document.createElement('option');
    opt.value = skill.id;
    opt.textContent = skill.name;
    select.appendChild(opt);
  }
  chooseSkill(readSkillChoices()[el('person-select').value], state.defaults.skillId);
}

// Picks the first of these skills that still exists.
function chooseSkill(...ids) {
  const id = ids.find((candidate) => state.skills.some((skill) => String(skill.id) === candidate));
  if (id) el('skill-select').value = id;
}

el('person-select').addEventListener('change', () => {
  renderSkillSelect();
  studioChanged();
});
el('skill-select').addEventListener('change', () => {
  rememberSkillChoice(el('person-select').value, el('skill-select').value);
  studioChanged();
});
el('manage-skills-btn').addEventListener('click', () => navigate('/skills'));

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
    keepalive: options.keepalive,
  });
  const body = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(body.error || 'Something went wrong. Please try again.');
  return body;
}

async function loadSkills() {
  return withLoading('Loading resume skills…', async () => {
    state.skills = await fetchJson('/api/skills');
    renderSkillsList();
    renderSkillSelect();
  })();
}

function renderSkillsList() {
  const ul = el('skills-list');
  ul.innerHTML = '';
  for (const skill of state.skills) {
    const selected = skill.id === state.selectedSkillId;
    const li = document.createElement('li');
    li.classList.toggle('selected', selected);
    const button = document.createElement('button');
    button.className = 'person-button';
    button.textContent = skill.name;
    button.setAttribute('aria-pressed', String(selected));
    button.addEventListener('click', () => openSkill(skill.id));
    li.appendChild(button);
    ul.appendChild(li);
  }
}

// Shows a skill in the editor. `saved` is what the server holds, used to spot unsaved edits.
function showSkill({ id = null, name = '', content = '', builtIn = false }, saved = { name, content }) {
  state.selectedSkillId = id;
  state.savedSkill = { name: saved.name, content: saved.content };
  state.skillBeforeAi = null;
  el('skill-editor-title').textContent = id === null ? 'New skill' : name;
  el('skill-name').value = name;
  el('skill-content').value = content;
  el('skill-name').readOnly = builtIn;
  el('skill-content').readOnly = builtIn;
  el('skill-built-in-tag').classList.toggle('hidden', !builtIn);
  el('skill-ai').classList.toggle('hidden', builtIn);
  el('save-skill-btn').classList.toggle('hidden', builtIn);
  el('copy-skill-btn').classList.toggle('hidden', id === null);
  el('use-skill-btn').classList.toggle('hidden', id === null);
  el('delete-skill-btn').classList.toggle('hidden', builtIn || id === null);
  el('skill-request').value = '';
  for (const errorId of ['skill-error', 'skill-ai-error', 'skill-ai-status']) el(errorId).textContent = '';
  renderSkillAi();
  renderSkillsList();
  skillChanged();
}

function skillChanged() {
  const request = el('skill-request').value;
  keepDraft('skill', skillHasUnsavedEdits() || request.trim() ? {
    id: state.selectedSkillId,
    name: el('skill-name').value,
    content: el('skill-content').value,
    request,
    saved: state.savedSkill,
  } : null);
}

function renderSkillAi() {
  const hasContent = Boolean(el('skill-content').value.trim());
  el('skill-request-label').textContent = hasContent ? 'Ask AI to change this skill' : 'Describe the job or resume you want';
  el('skill-request').placeholder = hasContent
    ? 'e.g. Put certifications first and keep it to one page'
    : 'e.g. Make a resume skill for hospital nurse jobs. You can also paste a job post or your own criteria.';
  el('generate-skill-btn').textContent = hasContent ? 'Update with AI' : 'Draft with AI';
  el('undo-skill-btn').classList.toggle('hidden', !state.skillBeforeAi);
}

function skillHasUnsavedEdits() {
  return el('skill-name').value !== state.savedSkill.name || el('skill-content').value !== state.savedSkill.content;
}

async function confirmLeaveSkill() {
  return !skillHasUnsavedEdits() || confirmDiscard('Your edits to this resume skill will be lost.');
}

async function openSkill(id) {
  if (id === state.selectedSkillId || !(await confirmLeaveSkill())) return;
  await withLoading('Loading the resume skill…', async () => {
    showSkill(await fetchJson(`/api/skills/${id}`));
  })();
}

el('new-skill-btn').addEventListener('click', async () => {
  if (await confirmLeaveSkill()) showSkill({});
});

el('copy-skill-btn').addEventListener('click', () => {
  const copy = { name: `${el('skill-name').value} (copy)`, content: el('skill-content').value };
  showSkill(copy, { name: '', content: '' });
  el('skill-name').focus();
});

el('skill-content').addEventListener('input', renderSkillAi);
for (const id of ['skill-name', 'skill-content', 'skill-request']) el(id).addEventListener('input', skillChanged);

el('generate-skill-btn').addEventListener('click', withLoading('Writing your resume skill…', async () => {
  const request = el('skill-request').value.trim();
  el('skill-ai-error').textContent = '';
  el('skill-ai-status').textContent = '';
  if (!request) {
    el('skill-ai-error').textContent = 'Tell the AI what you want first.';
    return;
  }

  const current = { name: el('skill-name').value, content: el('skill-content').value };
  try {
    const draft = await fetchJson('/api/skills/generate', { method: 'POST', body: { request, current } });
    state.skillBeforeAi = current;
    el('skill-name').value = draft.name;
    el('skill-content').value = draft.content;
    el('skill-request').value = '';
    el('skill-ai-status').textContent = 'Done. Review and edit it below, then save.';
    renderSkillAi();
    skillChanged();
  } catch (err) {
    el('skill-ai-error').textContent = err.message;
  }
}));

el('undo-skill-btn').addEventListener('click', () => {
  el('skill-name').value = state.skillBeforeAi.name;
  el('skill-content').value = state.skillBeforeAi.content;
  state.skillBeforeAi = null;
  el('skill-ai-status').textContent = '';
  renderSkillAi();
  skillChanged();
});

el('save-skill-btn').addEventListener('click', withLoading('Saving your resume skill…', async () => {
  const body = { name: el('skill-name').value.trim(), content: el('skill-content').value.trim() };
  el('skill-error').textContent = '';
  if (!body.name || !body.content) {
    el('skill-error').textContent = 'Give the skill a name and some criteria first.';
    return;
  }
  try {
    const id = state.selectedSkillId;
    const saved = await fetchJson(id === null ? '/api/skills' : `/api/skills/${id}`, { method: id === null ? 'POST' : 'PUT', body });
    showSkill(saved);
    await loadSkills();
    showToast('Resume skill saved');
  } catch (err) {
    el('skill-error').textContent = err.message;
  }
}));

el('delete-skill-btn').addEventListener('click', withLoading('Deleting the resume skill…', async () => {
  const answer = await showAlert({ icon: 'warning', titleText: 'Delete this skill?', text: `${state.savedSkill.name} will be permanently deleted.`, showCancelButton: true, confirmButtonText: 'Delete skill', focusCancel: true });
  if (!answer.isConfirmed) return;
  await fetchJson(`/api/skills/${state.selectedSkillId}`, { method: 'DELETE' });
  showSkill({});
  await loadSkills();
}));

el('use-skill-btn').addEventListener('click', () => {
  if (skillHasUnsavedEdits()) {
    el('skill-error').textContent = 'Save your changes first, so the studio uses them.';
    return;
  }
  el('skill-select').value = String(state.selectedSkillId);
  rememberSkillChoice(el('person-select').value, String(state.selectedSkillId));
  studioChanged();
  navigate('/studio');
});

const writeResume = withLoading('Tailoring your resume…', async () => {
  const personId = el('person-select').value;
  const jobDescription = el('job-description').value.trim();
  el('tailor-error').textContent = '';

  if (!personId || !jobDescription) {
    el('tailor-error').textContent = 'Pick a person and paste a job description first.';
    return;
  }
  if (!(await beginApplication())) return;

  el('tailor-btn').disabled = true;
  el('tailor-btn').textContent = 'Tailoring…';
  try {
    const res = await fetch('/api/tailor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId, jobDescription, skillId: el('skill-select').value || undefined }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Tailoring failed');
    }
    const { matchPercent, matched, unmatched, matchReport } = body;
    replaceDocument('resume', body.resume, { matchPercent, matched, unmatched, matchReport });
    await checkDocument('resume');
    scrollToDocument('resume');
  } catch (err) {
    el('tailor-error').textContent = err.message;
  } finally {
    el('tailor-btn').disabled = false;
    el('tailor-btn').textContent = 'Tailor my resume ↗';
  }
});
el('tailor-btn').addEventListener('click', writeResume);

function showStudioDocument(kind, text, match) {
  setDocument(DOCUMENTS[kind].text, text);
  el(DOCUMENTS[kind].results).classList.toggle('hidden', !text);
  if (kind === 'letter') {
    updateLetterCount();
  } else {
    state.application.match = match;
    el('match-percent').textContent = match ? `${match.matchPercent}% (${match.matched}/${match.matched + match.unmatched} matched)` : '';
    el('match-report').innerHTML = match ? renderMarkdown(match.matchReport) : '';
  }
  studioChanged();
}

const scrollToDocument = (kind) => el(DOCUMENTS[kind].results).scrollIntoView({ block: 'start' });

// Writing a document again replaces any edits, so offer the old one back.
function replaceDocument(kind, text, match) {
  const { application } = state;
  const before = { text: el(DOCUMENTS[kind].text).value, match: application.match };
  showStudioDocument(kind, text, match);
  if (!before.text || before.text === text) return;
  showToast(`Your earlier ${kind === 'resume' ? 'resume' : 'cover letter'} was replaced.`, {
    action: 'Undo',
    onAction: async () => {
      if (state.application !== application) return;
      showStudioDocument(kind, before.text, before.match);
      await checkDocument(kind);
    },
  });
}

// Escapes HTML first: the text comes from an AI and from pasted job posts.
function renderMarkdown(markdown) {
  return marked.parse(markdown.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
}

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function clearStudio() {
  state.application = null;
  setDocument('resume-markdown', '');
  setDocument('letter-text', '');
  for (const id of ['tailor-results', 'letter-results', 'resume-check', 'letter-check']) el(id).classList.add('hidden');
  el('save-job-status').textContent = '';
}

function documentsOnScreen() {
  const documents = {};
  if (el('resume-markdown').value) documents.resume = el('resume-markdown').value;
  if (el('letter-text').value) documents.coverLetter = el('letter-text').value;
  return documents;
}

// Everything in the studio, or null when there is nothing worth keeping.
function studioDraft() {
  const draft = {
    personId: el('person-select').value,
    skillId: el('skill-select').value,
    jobDescription: el('job-description').value,
    link: el('job-link').value,
    notes: el('letter-notes').value,
    application: state.application,
    ...documentsOnScreen(),
  };
  const { jobDescription, link, notes, application } = draft;
  return application || [jobDescription, link, notes].some((text) => text.trim()) ? draft : null;
}

function studioChanged() {
  keepDraft('studio', studioDraft());
}

async function showStudio(draft) {
  clearStudio();
  const { personId, skillId, jobDescription = '', link = '', notes = '', application, resume, coverLetter } = draft || {};
  const personExists = (id) => state.people.some((person) => person.id === id);
  const startWith = [personId, state.defaults.personId].find(personExists);
  if (startWith) el('person-select').value = startWith;
  renderSkillSelect();
  chooseSkill(skillId, state.defaults.skillId);
  el('job-description').value = jobDescription;
  el('job-link').value = link;
  el('letter-notes').value = notes;
  for (const id of ['tailor-error', 'letter-error', 'save-job-error', 'export-error']) el(id).textContent = '';
  if (application && personExists(application.personId)) {
    state.application = application;
    if (resume) showStudioDocument('resume', resume, application.match);
    if (coverLetter) showStudioDocument('letter', coverLetter);
  }
  studioChanged();
  if (resume && state.application) await checkDocument('resume');
  if (coverLetter && state.application) await checkDocument('letter');
}

function setPreviousStudio(draft) {
  state.previousStudio = draft;
  const label = draft && ([draft.application?.jobTitle, draft.application?.company].filter(Boolean).join(' at ') || draft.jobDescription.trim().slice(0, 40));
  el('previous-application-btn').classList.toggle('hidden', !draft);
  el('previous-application-btn').textContent = `Reopen last: ${label || 'draft'}`;
}

// Keeps the current application within reach before another one takes its place.
function setAsideStudio(draft = studioDraft()) {
  if (!draft) return;
  // The documents belong to the job they were written for, not to what was typed since.
  const { personId, jobDescription } = draft.application || draft;
  setPreviousStudio({ ...draft, personId, jobDescription });
  keepDraft('studioPrevious', state.previousStudio);
}

el('new-application-btn').addEventListener('click', async () => {
  setAsideStudio();
  await showStudio(null);
  el('job-description').focus();
});

el('previous-application-btn').addEventListener('click', withLoading('Opening your last application…', async () => {
  const previous = state.previousStudio;
  setPreviousStudio(null);
  keepDraft('studioPrevious', null);
  setAsideStudio();
  await showStudio(previous);
}));

for (const id of ['job-description', 'job-link', 'letter-notes', 'resume-markdown', 'letter-text']) {
  el(id).addEventListener('input', studioChanged);
}

// Called by the browser extension with text selected on another page.
async function receiveClip({ jobDescription, link, create }) {
  await ready;
  setAsideStudio();
  await showStudio({ jobDescription, link });
  if (create.includes('resume')) await writeResume();
  if (create.includes('letter') && !el('tailor-error').textContent) await writeLetter();
  if (create.includes('resume') && state.application?.match) scrollToDocument('resume');
}

// Ties the documents on screen to one person and job, so they can't be mixed up.
async function beginApplication() {
  const personId = el('person-select').value;
  const jobDescription = el('job-description').value.trim();
  const current = state.application;
  if (current && current.personId === personId && current.jobDescription === jobDescription) return true;
  const documents = documentsOnScreen();
  const unsaved = Object.keys(documents).some((key) => documents[key] !== current?.saved?.[key]);
  if (current && unsaved) {
    const answer = await showAlert({ icon: 'question', titleText: 'Start a new application?', text: `The documents on screen are for ${current.personName} and a different person or job post. You can bring them back with “Reopen last”, or save that job first.`, showCancelButton: true, confirmButtonText: 'Clear and start new', cancelButtonText: 'Go back', focusCancel: true });
    if (!answer.isConfirmed) return false;
  }
  if (current) setAsideStudio();
  clearStudio();
  state.application = { personId, personName: el('person-select').selectedOptions[0].textContent, jobDescription };
  return true;
}

function documentName(kind, { personName, company, jobTitle }) {
  return [personName, company, jobTitle, kind]
    .filter(Boolean)
    .map((part) => part.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40))
    .filter(Boolean)
    .join('-');
}

async function downloadWord(body, fileName) {
  const res = await fetch('/api/export-docx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json()).error || 'Export failed');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

const DOCUMENTS = {
  resume: { text: 'resume-markdown', results: 'tailor-results', box: 'resume-check' },
  letter: { text: 'letter-text', results: 'letter-results', box: 'letter-check' },
};

// Lists details that aren't in the profile, so invented ones get noticed before sending.
async function checkDocument(kind) {
  const { text, box: boxId } = DOCUMENTS[kind];
  const { personId, jobDescription } = state.application;
  const context = kind === 'letter' ? `${jobDescription}\n${el('letter-notes').value}` : '';
  const { findings } = await fetchJson('/api/check', { method: 'POST', body: { personId, text: el(text).value, context } });

  const box = el(boxId);
  box.innerHTML = '';
  box.classList.remove('hidden');
  box.classList.toggle('clear', !findings.length);
  const intro = document.createElement('p');
  intro.textContent = findings.length
    ? 'Check these before you send. They don’t appear in the profile, so the AI may have made them up, reworded them, or worked them out:'
    : 'No unfamiliar numbers, dates or names found. This check can miss things, so still read it before you send.';
  box.append(intro);
  if (findings.length) {
    const list = document.createElement('ul');
    for (const finding of findings) {
      const item = document.createElement('li');
      const value = document.createElement('strong');
      value.textContent = finding.value;
      const line = document.createElement('small');
      line.textContent = finding.line;
      item.append(value, line);
      list.append(item);
    }
    box.append(list);
  }
  const again = document.createElement('button');
  again.className = 'small-btn';
  again.textContent = 'Check again';
  again.addEventListener('click', withLoading('Checking…', () => checkDocument(kind)));
  box.append(again);
}

function updateLetterCount() {
  // Count the letter itself, from the greeting to the sign-off.
  const body = el('letter-text').value.replace(/^[\s\S]*?\n(?=Dear )/, '').replace(/\nSincerely,[\s\S]*$/, '');
  const count = (body.match(/\S+/g) || []).length;
  el('letter-count').textContent = `(${count} words${count > 400 ? ', aim for under 400' : ''})`;
}

el('letter-text').addEventListener('input', updateLetterCount);

const writeLetter = withLoading('Writing your cover letter…', async () => {
  el('letter-error').textContent = '';
  if (!el('person-select').value || !el('job-description').value.trim()) {
    el('letter-error').textContent = 'Pick a person and paste a job description first.';
    return;
  }
  if (!(await beginApplication())) return;
  try {
    const { personId, jobDescription } = state.application;
    const { coverLetter } = await fetchJson('/api/cover-letter', {
      method: 'POST',
      body: {
        personId,
        jobDescription,
        resume: el('resume-markdown').value,
        notes: el('letter-notes').value.trim(),
        date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
      },
    });
    replaceDocument('letter', coverLetter);
    await checkDocument('letter');
    scrollToDocument('letter');
  } catch (err) {
    el('letter-error').textContent = err.message;
  }
});
el('letter-btn').addEventListener('click', writeLetter);

el('export-docx-btn').addEventListener('click', withLoading('Preparing your Word document…', async () => {
  el('export-error').textContent = '';
  try {
    await downloadWord({ resume: el('resume-markdown').value }, documentName('Resume', state.application));
  } catch (err) {
    el('export-error').textContent = err.message;
  }
}));

el('letter-docx-btn').addEventListener('click', withLoading('Preparing your Word document…', async () => {
  el('letter-error').textContent = '';
  try {
    await downloadWord({ coverLetter: el('letter-text').value }, documentName('Cover-Letter', state.application));
  } catch (err) {
    el('letter-error').textContent = err.message;
  }
}));

el('save-job-btn').addEventListener('click', withLoading('Saving your opportunity…', async () => {
  el('save-job-error').textContent = '';
  el('save-job-status').textContent = '';
  // Save what the documents were written for, even if the fields above changed since.
  const personId = state.application ? state.application.personId : el('person-select').value;
  const jobDescription = state.application ? state.application.jobDescription : el('job-description').value.trim();
  if (!personId || !jobDescription) {
    el('save-job-error').textContent = 'Pick a person and paste a job description first.';
    return;
  }

  const documents = documentsOnScreen();
  const markSaved = () => {
    if (state.application) state.application.saved = documents;
    studioChanged();
  };
  try {
    const job = await fetchJson('/api/jobs', {
      method: 'POST',
      body: { personId, jobDescription, link: el('job-link').value.trim(), dateApplied: localDate(), ...documents },
    });
    if (state.application) Object.assign(state.application, { company: job.company, jobTitle: job.jobTitle });
    const label = `${job.jobTitle || 'job'}${job.company ? ` at ${job.company}` : ''}`;
    if (!job.alreadySaved) {
      markSaved();
      el('save-job-status').textContent = `✅ Saved — ${label}`;
      return;
    }
    const changed = Object.keys(documents).some((key) => documents[key] !== job[key]);
    if (!changed) {
      markSaved();
      el('save-job-status').textContent = `Already saved — ${label} (${job.status})`;
      return;
    }
    const answer = await showAlert({ icon: 'question', titleText: 'Update the saved documents?', text: `${label} is already in your tracker. Replace its saved documents with the ones on screen?`, showCancelButton: true, confirmButtonText: 'Replace', cancelButtonText: 'Keep the old ones' });
    if (answer.isConfirmed) {
      await fetchJson(`/api/jobs/${job.id}`, { method: 'PUT', body: { ...documents, jobDescription } });
      markSaved();
      el('save-job-status').textContent = `✅ Updated — ${label}`;
    }
  } catch (err) {
    el('save-job-error').textContent = err.message;
  }
}));

el('logout-btn').addEventListener('click', withLoading('Logging out…', async () => {
  await Promise.all([saveOpenJob(), sendDrafts()]);
  await fetchJson('/api/account/logout', { method: 'POST' });
  forgetDrafts();
  window.location.href = '/login';
}));

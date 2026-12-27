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
  openJob: null,
};

const el = (id) => document.getElementById(id);

// When the session has ended, any request sends the person back to the login page.
const browserFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const res = await browserFetch(...args);
  if (res.status === 401) window.location.href = '/login';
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


function showTab(tab) {
  for (const name of ['people', 'skills', 'tailor', 'jobs', 'settings']) {
    el(`tab-${name}`).classList.toggle('active', tab === name);
    el(`tab-${name}`).setAttribute('aria-pressed', String(tab === name));
    el(`${name}-panel`).classList.toggle('hidden', tab !== name);
  }
}

el('tab-people').addEventListener('click', () => showTab('people'));
el('tab-skills').addEventListener('click', () => showTab('skills'));
el('tab-tailor').addEventListener('click', () => showTab('tailor'));
el('tab-jobs').addEventListener('click', () => {
  showTab('jobs');
  loadJobsForSelectedPerson();
});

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
    if (previous && state.people.some((p) => p.id === previous)) {
      select.value = previous;
    }
  }
  renderSkillSelect();
}

async function selectPerson(id) {
  return withLoading('Loading your profile…', async () => {
  state.selectedPersonId = id;
  renderPeopleList();
  const res = await fetch(`/api/cv/${id}`);
  const cv = await res.json();
  el('cv-editor-title').textContent = cv.name;
  setProfileJson(JSON.stringify(cv, null, 2));
  el('cv-error').textContent = '';
  })();
}

el('new-person-btn').addEventListener('click', () => {
  state.selectedPersonId = null;
  renderPeopleList();
  el('cv-editor-title').textContent = 'New person';
  setProfileJson(JSON.stringify(
    { name: '', contact: '', summary: '', skills: [], experience: [], projects: [], education: [] },
    null,
    2,
  ));
  el('cv-error').textContent = '';
});

el('upload-pdf-input').addEventListener('change', withLoading('Extracting your resume…', async () => {
  const file = el('upload-pdf-input').files[0];
  if (!file) return;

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
    state.selectedPersonId = null;
    renderPeopleList();
    el('cv-editor-title').textContent = `${body.name} (from PDF — review before saving)`;
    setProfileJson(JSON.stringify(body, null, 2));
    el('cv-error').textContent = '';
  } catch (err) {
    el('upload-error').textContent = err.message;
  } finally {
    el('upload-pdf-input').value = '';
    el('upload-status').classList.add('hidden');
    el('upload-label').classList.remove('disabled');
    el('upload-pdf-input').disabled = false;
  }
}));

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
  const res = await fetch(state.selectedPersonId ? `/api/cv/${state.selectedPersonId}` : '/api/people', {
    method: state.selectedPersonId ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cv),
  });
  if (!res.ok) {
    const body = await res.json();
    throw new Error(body.error || 'Saving the profile failed');
  }
  state.selectedPersonId = null;
  setProfileJson('');
  el('cv-editor-title').textContent = 'New person';
  renderPeopleList();
  await loadPeople();
  await showAlert({ icon: 'success', titleText: 'Successfully saved' });
}));

el('delete-cv-btn').addEventListener('click', withLoading('Deleting your profile…', async () => {
  if (state.selectedPersonId) {
    const answer = await showAlert({ icon: 'warning', titleText: 'Delete this person?', text: `${el('cv-editor-title').textContent}’s profile and all their saved jobs will be permanently deleted.`, showCancelButton: true, confirmButtonText: 'Delete person', focusCancel: true });
    if (!answer.isConfirmed) return;
    await fetch(`/api/cv/${state.selectedPersonId}`, { method: 'DELETE' });
    state.selectedPersonId = null;
    await loadPeople();
  }
  setProfileJson('');
  el('cv-editor-title').textContent = 'New person';
  el('cv-error').textContent = '';
}));

// Which skill each person last used, so a new job description reuses it.
// Kept apart per account, since people can share a browser.
const skillChoicesKey = () => `tailor.skillByPerson.${state.account.id}`;

function readSkillChoices() {
  try {
    return JSON.parse(localStorage.getItem(skillChoicesKey())) || {};
  } catch {
    return {};
  }
}

function rememberSkillChoice(personId, skillId) {
  if (!personId) return;
  try {
    localStorage.setItem(skillChoicesKey(), JSON.stringify({ ...readSkillChoices(), [personId]: skillId }));
  } catch {
    // Storage can be blocked; the choice still applies to the current selection.
  }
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
  const remembered = readSkillChoices()[el('person-select').value];
  if (state.skills.some((skill) => String(skill.id) === remembered)) {
    select.value = remembered;
  }
}

el('person-select').addEventListener('change', renderSkillSelect);
el('skill-select').addEventListener('change', () => {
  rememberSkillChoice(el('person-select').value, el('skill-select').value);
});
el('manage-skills-btn').addEventListener('click', () => showTab('skills'));

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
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
  if (!skillHasUnsavedEdits()) return true;
  const answer = await showAlert({ icon: 'warning', titleText: 'Discard unsaved changes?', text: 'Your edits to this resume skill will be lost.', showCancelButton: true, confirmButtonText: 'Discard changes', cancelButtonText: 'Keep editing', focusCancel: true });
  return answer.isConfirmed;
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
    await showAlert({ icon: 'success', titleText: 'Successfully saved' });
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
  showTab('tailor');
});

el('tailor-btn').addEventListener('click', withLoading('Tailoring your resume…', async () => {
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
    el('resume-markdown').value = body.resume;
    el('match-percent').textContent = `${body.matchPercent}% (${body.matched}/${body.matched + body.unmatched} matched)`;
    el('match-report').innerHTML = renderMarkdown(body.matchReport);
    el('tailor-results').classList.remove('hidden');
    await checkDocument('resume');
  } catch (err) {
    el('tailor-error').textContent = err.message;
  } finally {
    el('tailor-btn').disabled = false;
    el('tailor-btn').textContent = 'Tailor my resume ↗';
  }
}));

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
  el('resume-markdown').value = '';
  el('letter-text').value = '';
  for (const id of ['tailor-results', 'letter-results', 'resume-check', 'letter-check']) el(id).classList.add('hidden');
  el('save-job-status').textContent = '';
}

function documentsOnScreen() {
  const documents = {};
  if (el('resume-markdown').value) documents.resume = el('resume-markdown').value;
  if (el('letter-text').value) documents.coverLetter = el('letter-text').value;
  return documents;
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
    const answer = await showAlert({ icon: 'question', titleText: 'Start a new application?', text: `The documents on screen are for ${current.personName} and a different person or job post. They will be cleared unless you save that job first.`, showCancelButton: true, confirmButtonText: 'Clear and start new', cancelButtonText: 'Go back', focusCancel: true });
    if (!answer.isConfirmed) return false;
  }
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

function printDocument(markdown, fileName, isLetter = false) {
  el('print-view').innerHTML = renderMarkdown(markdown);
  el('print-view').classList.toggle('letter', isLetter);
  // Browsers suggest the page title as the PDF's file name.
  const title = document.title;
  document.title = fileName;
  window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
  window.print();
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
  resume: { text: 'resume-markdown', box: 'resume-check' },
  letter: { text: 'letter-text', box: 'letter-check' },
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

el('letter-btn').addEventListener('click', withLoading('Writing your cover letter…', async () => {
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
    el('letter-text').value = coverLetter;
    el('letter-results').classList.remove('hidden');
    updateLetterCount();
    await checkDocument('letter');
  } catch (err) {
    el('letter-error').textContent = err.message;
  }
}));

el('print-btn').addEventListener('click', () => printDocument(el('resume-markdown').value, documentName('Resume', state.application)));
el('letter-print-btn').addEventListener('click', () => printDocument(el('letter-text').value, documentName('Cover-Letter', state.application), true));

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
  const markSaved = () => { if (state.application) state.application.saved = documents; };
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

const STATUS_OPTIONS = ['Submitted', 'Called', 'Interviewed', 'Job Offer', 'Rejected'];

async function loadJobsForSelectedPerson() {
  return withLoading('Loading opportunities…', async () => {
  const personId = el('jobs-person-select').value;
  if (!personId) {
    renderJobsTable([]);
    return;
  }
  const res = await fetch(`/api/jobs?personId=${encodeURIComponent(personId)}`);
  const jobs = await res.json();
  renderJobsTable(jobs);
  })();
}

function nextStep(job) {
  const today = localDate();
  if (job.interviewDate && job.interviewDate >= today) return { text: `Interview ${job.interviewDate}` };
  if (job.status !== 'Submitted' || !job.followUpDate) return { text: '' };
  return job.followUpDate <= today ? { text: 'Follow up now', due: true } : { text: `Follow up ${job.followUpDate}` };
}

function renderFollowUps(jobs) {
  const due = jobs.filter((job) => nextStep(job).due).length;
  el('follow-up-summary').classList.toggle('hidden', !due);
  el('follow-up-summary').textContent = `${due} application${due === 1 ? ' has' : 's have'} had no reply and ${due === 1 ? 'is' : 'are'} ready for a follow-up.`;
}

function renderJobsTable(jobs) {
  state.jobs = jobs;
  closeJobDetails();
  renderFollowUps(jobs);
  const tbody = el('jobs-table-body');
  tbody.innerHTML = '';
  if (!jobs.length) {
    const cell = tbody.insertRow().insertCell();
    cell.colSpan = 9;
    cell.textContent = 'Your next opportunity belongs here. Tailor a resume and save the job to start tracking.';
    cell.style.padding = '48px 24px';
  }
  for (const job of jobs) {
    tbody.appendChild(buildJobRow(job));
  }
}

function buildJobRow(job) {
  const tr = document.createElement('tr');
  renderJobRowView(tr, job);
  return tr;
}

function viewCell(value) {
  const td = document.createElement('td');
  td.textContent = value || '';
  td.title = value || '';
  return td;
}

function renderJobRowView(tr, job) {
  tr.innerHTML = '';

  tr.appendChild(viewCell(job.dateApplied));
  tr.appendChild(viewCell(job.jobTitle));
  tr.appendChild(viewCell(job.briefDesc));
  tr.appendChild(viewCell(job.company));
  tr.appendChild(viewCell(job.salary));
  tr.appendChild(viewCell(job.status));
  const step = nextStep(job);
  const stepTd = viewCell(step.text);
  stepTd.classList.toggle('due', Boolean(step.due));
  tr.appendChild(stepTd);

  const linkTd = document.createElement('td');
  if (/^https?:\/\//i.test(job.link || '')) {
    const a = document.createElement('a');
    a.href = job.link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = job.link;
    a.title = job.link;
    linkTd.appendChild(a);
  } else {
    linkTd.textContent = job.link || '';
  }
  tr.appendChild(linkTd);

  const actionsTd = document.createElement('td');
  const openBtn = document.createElement('button');
  openBtn.textContent = 'Open';
  openBtn.addEventListener('click', () => openJobDetails(tr, job));
  actionsTd.appendChild(openBtn);

  const editBtn = document.createElement('button');
  editBtn.textContent = 'Edit';
  editBtn.addEventListener('click', () => renderJobRowEdit(tr, job));
  actionsTd.appendChild(editBtn);

  const deleteBtn = document.createElement('button');
  deleteBtn.textContent = '×';
  deleteBtn.setAttribute('aria-label', 'Delete job');
  deleteBtn.className = 'danger';
  deleteBtn.addEventListener('click', withLoading('Deleting the opportunity…', async () => {
    if (!(await showAlert({ icon: 'warning', titleText: 'Delete this job?', text: `${job.jobTitle || 'This job'} will be permanently deleted.`, showCancelButton: true, confirmButtonText: 'Delete job', focusCancel: true })).isConfirmed) {
      return;
    }
    await fetchJson(`/api/jobs/${job.id}`, { method: 'DELETE' });
    renderJobsTable(state.jobs.filter((other) => other.id !== job.id));
  }));
  actionsTd.appendChild(deleteBtn);
  tr.appendChild(actionsTd);
}

function renderJobRowEdit(tr, job) {
  tr.innerHTML = '';
  closeJobDetails();
  const draft = {};
  for (const field of ['dateApplied', 'jobTitle', 'briefDesc', 'company', 'salary', 'status', 'link']) draft[field] = job[field];

  const textCell = (field) => {
    const td = document.createElement('td');
    const input = document.createElement('input');
    input.type = 'text';
    input.setAttribute('aria-label', field);
    input.value = draft[field] || '';
    input.addEventListener('input', () => { draft[field] = input.value; });
    td.appendChild(input);
    return td;
  };

  tr.appendChild(textCell('dateApplied'));
  tr.appendChild(textCell('jobTitle'));
  tr.appendChild(textCell('briefDesc'));
  tr.appendChild(textCell('company'));
  tr.appendChild(textCell('salary'));

  const statusTd = document.createElement('td');
  const statusSelect = document.createElement('select');
  statusSelect.setAttribute('aria-label', 'Application status');
  for (const opt of STATUS_OPTIONS) {
    const optionEl = document.createElement('option');
    optionEl.value = opt;
    optionEl.textContent = opt;
    if (opt === draft.status) optionEl.selected = true;
    statusSelect.appendChild(optionEl);
  }
  statusSelect.addEventListener('change', () => { draft.status = statusSelect.value; });
  statusTd.appendChild(statusSelect);
  tr.appendChild(statusTd);
  tr.appendChild(viewCell(nextStep(job).text));

  tr.appendChild(textCell('link'));

  const actionsTd = document.createElement('td');
  const saveBtn = document.createElement('button');
  saveBtn.textContent = 'Save';
  saveBtn.addEventListener('click', withLoading('Saving your changes…', async () => {
    if (!(await showAlert({ icon: 'question', titleText: 'Save changes to this job?', showCancelButton: true, confirmButtonText: 'Save changes' })).isConfirmed) {
      return;
    }
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    const res = await fetch(`/api/jobs/${job.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    });
    const updated = await res.json();
    Object.assign(job, updated);
    renderJobRowView(tr, job);
    renderFollowUps(state.jobs);
  }));
  actionsTd.appendChild(saveBtn);

  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', async () => {
    if (!(await showAlert({ icon: 'warning', titleText: 'Discard these changes?', text: 'Your unsaved edits will be lost.', showCancelButton: true, confirmButtonText: 'Discard changes', cancelButtonText: 'Keep editing', focusCancel: true })).isConfirmed) {
      return;
    }
    renderJobRowView(tr, job);
  });
  actionsTd.appendChild(cancelBtn);

  tr.appendChild(actionsTd);
}

const JOB_DETAIL_FIELDS = {
  interviewDate: 'job-interview-date',
  followUpDate: 'job-follow-up-date',
  notes: 'job-notes',
  resume: 'job-resume',
  coverLetter: 'job-letter',
  jobDescription: 'job-post',
};

function closeJobDetails() {
  state.openJob = null;
  el('job-details').classList.add('hidden');
}

function openJobDetails(tr, job) {
  state.openJob = { tr, job };
  el('job-details-title').textContent = [job.jobTitle || 'Job', job.company].filter(Boolean).join(' at ');
  for (const [field, id] of Object.entries(JOB_DETAIL_FIELDS)) el(id).value = job[field] || '';
  el('job-details-error').textContent = '';
  el('job-details').classList.remove('hidden');
  el('job-details').scrollIntoView({ block: 'start' });
  el('job-details-title').focus({ preventScroll: true });
}

function openJobName(kind) {
  const { job } = state.openJob;
  const person = state.people.find((other) => other.id === job.personId);
  return documentName(kind, { ...job, personName: person ? person.name : '' });
}

function withJobDocument(id, action) {
  return withLoading('Preparing your document…', async () => {
    const text = el(id).value.trim();
    el('job-details-error').textContent = text ? '' : 'There is nothing saved here to export.';
    if (text) await action(text);
  });
}

el('job-resume-docx-btn').addEventListener('click', withJobDocument('job-resume', (resume) => downloadWord({ resume }, openJobName('Resume'))));
el('job-letter-docx-btn').addEventListener('click', withJobDocument('job-letter', (coverLetter) => downloadWord({ coverLetter }, openJobName('Cover-Letter'))));
el('job-resume-print-btn').addEventListener('click', withJobDocument('job-resume', (text) => printDocument(text, openJobName('Resume'))));
el('job-letter-print-btn').addEventListener('click', withJobDocument('job-letter', (text) => printDocument(text, openJobName('Cover-Letter'), true)));
el('close-job-btn').addEventListener('click', closeJobDetails);

el('save-details-btn').addEventListener('click', withLoading('Saving the details…', async () => {
  const { tr, job } = state.openJob;
  const body = {};
  for (const [field, id] of Object.entries(JOB_DETAIL_FIELDS)) body[field] = el(id).value || null;
  try {
    Object.assign(job, await fetchJson(`/api/jobs/${job.id}`, { method: 'PUT', body }));
    renderJobRowView(tr, job);
    renderFollowUps(state.jobs);
    await showAlert({ icon: 'success', titleText: 'Successfully saved' });
  } catch (err) {
    el('job-details-error').textContent = err.message;
  }
}));

el('jobs-person-select').addEventListener('change', loadJobsForSelectedPerson);

el('logout-btn').addEventListener('click', withLoading('Logging out…', async () => {
  await fetchJson('/api/account/logout', { method: 'POST' });
  window.location.href = '/login';
}));

showSkill({});
fetchJson('/api/account').then((account) => {
  state.account = account;
  el('account-name').textContent = account.username;
  loadPeople();
  loadSkills();
}).catch((err) => { el('operation-error').textContent = err.message; });

'use strict';

marked.setOptions({ breaks: true });

const state = {
  people: [],
  selectedPersonId: null,
  skills: [],
  selectedSkillId: null,
  savedSkill: { name: '', content: '' },
  skillBeforeAi: null,
};

const el = (id) => document.getElementById(id);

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
  for (const name of ['people', 'skills', 'tailor', 'jobs']) {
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
  el('cv-json').value = JSON.stringify(cv, null, 2);
  el('cv-error').textContent = '';
  })();
}

el('new-person-btn').addEventListener('click', () => {
  state.selectedPersonId = null;
  renderPeopleList();
  el('cv-editor-title').textContent = 'New person';
  el('cv-json').value = JSON.stringify(
    { name: '', contact: '', summary: '', skills: [], experience: [], projects: [], education: [] },
    null,
    2,
  );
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
    el('cv-json').value = JSON.stringify(body, null, 2);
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
  el('cv-json').value = '';
  el('cv-editor-title').textContent = 'New person';
  renderPeopleList();
  await loadPeople();
  await showAlert({ icon: 'success', titleText: 'Successfully saved' });
}));

el('delete-cv-btn').addEventListener('click', withLoading('Deleting your profile…', async () => {
  if (state.selectedPersonId) {
    await fetch(`/api/cv/${state.selectedPersonId}`, { method: 'DELETE' });
    state.selectedPersonId = null;
    await loadPeople();
  }
  el('cv-json').value = '';
  el('cv-editor-title').textContent = 'New person';
  el('cv-error').textContent = '';
}));

// Which skill each person last used, so a new job description reuses it.
const SKILL_CHOICES_KEY = 'tailor.skillByPerson';

function readSkillChoices() {
  try {
    return JSON.parse(localStorage.getItem(SKILL_CHOICES_KEY)) || {};
  } catch {
    return {};
  }
}

function rememberSkillChoice(personId, skillId) {
  if (!personId) return;
  try {
    localStorage.setItem(SKILL_CHOICES_KEY, JSON.stringify({ ...readSkillChoices(), [personId]: skillId }));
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
    el('match-report').innerHTML = marked.parse(body.matchReport);
    el('tailor-results').classList.remove('hidden');
  } catch (err) {
    el('tailor-error').textContent = err.message;
  } finally {
    el('tailor-btn').disabled = false;
    el('tailor-btn').textContent = 'Tailor my resume ↗';
  }
}));

el('print-btn').addEventListener('click', () => {
  const markdown = el('resume-markdown').value;
  el('print-view').innerHTML = marked.parse(markdown);
  window.print();
});

el('export-docx-btn').addEventListener('click', withLoading('Preparing your Word document…', async () => {
  const resume = el('resume-markdown').value;
  el('export-error').textContent = '';
  el('export-docx-btn').disabled = true;
  el('export-docx-btn').textContent = 'Exporting…';

  try {
    const res = await fetch('/api/export-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resume }),
    });
    if (!res.ok) {
      const body = await res.json();
      throw new Error(body.error || 'Export failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'resume.docx';
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    el('export-error').textContent = err.message;
  } finally {
    el('export-docx-btn').disabled = false;
    el('export-docx-btn').textContent = 'Save as Word';
  }
}));

el('save-job-btn').addEventListener('click', withLoading('Saving your opportunity…', async () => {
  const personId = el('person-select').value;
  const jobDescription = el('job-description').value.trim();
  const link = el('job-link').value.trim();
  el('save-job-error').textContent = '';
  el('save-job-status').textContent = '';

  if (!personId || !jobDescription) {
    el('save-job-error').textContent = 'Pick a person and paste a job description first.';
    return;
  }

  el('save-job-btn').disabled = true;
  el('save-job-btn').textContent = 'Saving…';
  try {
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId, jobDescription, link }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Saving the job failed');
    }
    el('save-job-status').textContent = body.alreadySaved
      ? `Already saved — ${body.jobTitle || 'this job'} (${body.status})`
      : `✅ Saved — ${body.jobTitle || 'job'}${body.company ? ' at ' + body.company : ''}`;
  } catch (err) {
    el('save-job-error').textContent = err.message;
  } finally {
    el('save-job-btn').disabled = false;
    el('save-job-btn').textContent = 'Save job';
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

function renderJobsTable(jobs) {
  const tbody = el('jobs-table-body');
  tbody.innerHTML = '';
  if (!jobs.length) {
    const cell = tbody.insertRow().insertCell();
    cell.colSpan = 8;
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

  const linkTd = document.createElement('td');
  if (job.link) {
    const a = document.createElement('a');
    a.href = job.link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = job.link;
    a.title = job.link;
    linkTd.appendChild(a);
  }
  tr.appendChild(linkTd);

  const actionsTd = document.createElement('td');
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
    await fetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
    tr.remove();
  }));
  actionsTd.appendChild(deleteBtn);
  tr.appendChild(actionsTd);
}

function renderJobRowEdit(tr, job) {
  tr.innerHTML = '';
  const draft = { ...job };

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

el('jobs-person-select').addEventListener('change', loadJobsForSelectedPerson);

loadPeople();
loadSkills();
showSkill({});

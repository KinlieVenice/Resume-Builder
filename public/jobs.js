'use strict';

const STATUS_OPTIONS = ['Submitted', 'Called', 'Interviewed', 'Job Offer', 'Rejected'];

const JOB_FIELDS = {
  jobTitle: 'job-title',
  company: 'job-company',
  status: 'job-status',
  dateApplied: 'job-date-applied',
  interviewDate: 'job-interview-date',
  followUpDate: 'job-follow-up-date',
  salary: 'job-salary',
  link: 'job-posting-link',
  briefDesc: 'job-brief-desc',
  notes: 'job-notes',
  resume: 'job-resume',
  coverLetter: 'job-letter',
  jobDescription: 'job-post',
};

const byText = (field) => (a, b) => (a[field] || '').localeCompare(b[field] || '', undefined, { sensitivity: 'base' });
const byNextDate = (a, b) => (nextStep(a).date || '9999').localeCompare(nextStep(b).date || '9999');
const JOB_SORTS = {
  newest: (a, b) => byText('dateApplied')(b, a) || b.id - a.id,
  oldest: (a, b) => byText('dateApplied')(a, b) || a.id - b.id,
  jobTitle: byText('jobTitle'),
  company: byText('company'),
  status: (a, b) => STATUS_OPTIONS.indexOf(a.status) - STATUS_OPTIONS.indexOf(b.status),
  nextStep: byNextDate,
};

const jobPath = (job) => `${PAGES.jobs.path}?job=${job.id}`;
const jobLabel = (job) => [job.jobTitle || 'Job', job.company].filter(Boolean).join(' at ');

function nextStep(job) {
  const today = localDate();
  if (job.interviewDate && job.interviewDate >= today) return { text: `Interview ${job.interviewDate}`, date: job.interviewDate };
  if (job.status !== 'Submitted' || !job.followUpDate) return { text: '' };
  return job.followUpDate <= today
    ? { text: 'Follow up now', date: job.followUpDate, due: true }
    : { text: `Follow up ${job.followUpDate}`, date: job.followUpDate };
}

// Loading

async function loadJobs() {
  const personId = el('jobs-person-select').value;
  state.jobs = personId ? await fetchJson(`/api/jobs?personId=${encodeURIComponent(personId)}`) : [];
  renderJobs();
}

// The address says which job is open, so Back closes it and a refresh reopens it.
tabLoaders.jobs = withLoading('Loading opportunities…', async () => {
  await saveOpenJob();
  hideOpenJob();
  const id = Number(new URLSearchParams(window.location.search).get('job'));
  if (id && !state.jobs.some((job) => job.id === id)) {
    const found = (await fetchJson('/api/jobs/titles')).find((job) => job.id === id);
    if (found) el('jobs-person-select').value = found.personId;
  }
  await loadJobs();
  if (!id) return;
  const job = state.jobs.find((other) => other.id === id);
  if (job) {
    showOpenJob(job);
  } else {
    window.history.replaceState(null, '', PAGES.jobs.path);
    showToast('That job isn’t in your tracker any more.');
  }
});

el('jobs-person-select').addEventListener('change', () => {
  writeLocal('jobsPerson', el('jobs-person-select').value);
  window.history.replaceState(null, '', PAGES.jobs.path);
  tabLoaders.jobs();
});

// List and board

function jobsToShow() {
  const words = el('jobs-search').value.toLowerCase().split(/\s+/).filter(Boolean);
  return state.jobs
    .filter((job) => {
      const text = [job.jobTitle, job.company, job.briefDesc, job.status, job.salary, job.link, job.notes].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(JOB_SORTS[el('jobs-sort').value]);
}

function renderJobs() {
  const focused = document.activeElement?.dataset.focusKey;
  const jobs = jobsToShow();
  const due = state.jobs.filter((job) => nextStep(job).due).length;
  el('follow-up-summary').classList.toggle('hidden', !due);
  el('follow-up-summary').textContent = `${due} application${due === 1 ? ' has' : 's have'} had no reply and ${due === 1 ? 'is' : 'are'} ready for a follow-up.`;

  el('jobs-empty').classList.toggle('hidden', jobs.length > 0);
  el('jobs-empty').textContent = state.jobs.length
    ? 'No job matches your search.'
    : 'Your next opportunity belongs here. Tailor a resume and save the job to start tracking.';

  const board = el('jobs-board-btn').getAttribute('aria-pressed') === 'true';
  el('jobs-list').classList.toggle('hidden', board || !jobs.length);
  el('jobs-board').classList.toggle('hidden', !board || !state.jobs.length);
  for (const button of document.querySelectorAll('#jobs-table [data-sort]')) {
    const { sort } = button.dataset;
    const current = el('jobs-sort').value;
    const direction = current === 'newest' ? 'descending' : 'ascending';
    const active = sort === current || (sort === 'newest' && current === 'oldest');
    if (active) button.closest('th').setAttribute('aria-sort', direction);
    else button.closest('th').removeAttribute('aria-sort');
  }
  el('jobs-table-body').replaceChildren(...(board ? [] : jobs.map(buildJobRow)));
  el('jobs-cards').replaceChildren(...(board ? [] : jobs.map(buildJobCard)));
  el('jobs-board').replaceChildren(...(board ? STATUS_OPTIONS.map((status) => buildBoardColumn(status, jobs)) : []));

  if (focused) [...document.querySelectorAll('[data-focus-key]')].find((item) => item.dataset.focusKey === focused && item.offsetParent)?.focus();
}

function buildJobLink(job, className) {
  const link = document.createElement('a');
  link.href = jobPath(job);
  link.className = className;
  link.textContent = job.jobTitle || 'Untitled job';
  link.draggable = false;
  navigateOnClick(link);
  return link;
}

function buildStatusSelect(job) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', `Status of ${jobLabel(job)}`);
  select.dataset.focusKey = `status-${job.id}`;
  for (const status of STATUS_OPTIONS) select.append(new Option(status, status));
  select.value = job.status;
  select.addEventListener('change', () => moveJob(job, select.value));
  return select;
}

function buildNextStep(job, tag) {
  const step = nextStep(job);
  const item = document.createElement(tag);
  item.textContent = step.text;
  item.classList.toggle('due', Boolean(step.due));
  return item;
}

function buildJobRow(job) {
  const row = document.createElement('tr');
  const cell = (content) => {
    const td = document.createElement('td');
    td.append(content || '');
    if (typeof content === 'string') td.title = content;
    row.append(td);
  };
  cell(job.dateApplied);
  cell(buildJobLink(job, 'job-link'));
  cell(job.briefDesc);
  cell(job.company);
  cell(job.salary);
  cell(buildStatusSelect(job));
  row.append(buildNextStep(job, 'td'));
  cell(buildPostingLink(job));

  const actions = document.createElement('div');
  const open = document.createElement('button');
  open.textContent = 'Open';
  open.addEventListener('click', () => navigate(jobPath(job)));
  const remove = document.createElement('button');
  remove.textContent = '×';
  remove.className = 'danger';
  remove.setAttribute('aria-label', `Delete ${jobLabel(job)}`);
  remove.addEventListener('click', () => removeJob(job));
  actions.append(open, remove);
  cell(actions);
  return row;
}

function buildPostingLink(job) {
  if (!/^https?:\/\//i.test(job.link || '') || !URL.canParse(job.link)) return job.link;
  const link = document.createElement('a');
  link.href = job.link;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = new URL(job.link).hostname.replace(/^www\./, '');
  link.title = job.link;
  return link;
}

function buildJobCard(job) {
  const card = document.createElement('article');
  card.className = 'job-card';
  const company = document.createElement('p');
  company.textContent = job.company || '';
  const applied = document.createElement('p');
  applied.className = 'job-card-date';
  applied.textContent = job.dateApplied ? `Applied ${job.dateApplied}` : '';
  card.append(buildJobLink(job, 'job-card-title'), company, applied, buildNextStep(job, 'p'), buildStatusSelect(job));
  return card;
}

function buildBoardColumn(status, jobs) {
  const inColumn = jobs.filter((job) => job.status === status);
  const column = document.createElement('section');
  column.className = 'board-column';
  const heading = document.createElement('h2');
  heading.textContent = `${status} `;
  const count = document.createElement('span');
  count.textContent = inColumn.length;
  heading.append(count);
  column.append(heading);
  for (const job of inColumn) {
    const card = buildJobCard(job);
    card.draggable = true;
    card.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('text/x-tailor-job', String(job.id));
      event.dataTransfer.effectAllowed = 'move';
    });
    column.append(card);
  }
  column.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes('text/x-tailor-job')) return;
    event.preventDefault();
    column.classList.add('drop-target');
  });
  column.addEventListener('dragleave', (event) => {
    if (!column.contains(event.relatedTarget)) column.classList.remove('drop-target');
  });
  column.addEventListener('drop', (event) => {
    const id = Number(event.dataTransfer.getData('text/x-tailor-job'));
    const job = state.jobs.find((other) => other.id === id);
    if (!job) return;
    event.preventDefault();
    column.classList.remove('drop-target');
    moveJob(job, status);
  });
  return column;
}

el('jobs-search').addEventListener('input', renderJobs);
el('jobs-sort').addEventListener('change', renderJobs);
for (const button of document.querySelectorAll('#jobs-table [data-sort]')) {
  button.addEventListener('click', () => {
    // Clicking the date again flips it, as in other apps.
    const flip = button.dataset.sort === 'newest' && el('jobs-sort').value === 'newest';
    el('jobs-sort').value = flip ? 'oldest' : button.dataset.sort;
    renderJobs();
  });
}

function setJobsView(view) {
  el('jobs-list-btn').setAttribute('aria-pressed', String(view !== 'board'));
  el('jobs-board-btn').setAttribute('aria-pressed', String(view === 'board'));
  renderJobs();
}
for (const view of ['list', 'board']) {
  el(`jobs-${view}-btn`).addEventListener('click', () => {
    writeLocal('jobsView', view);
    setJobsView(view);
  });
}

// Changes. Requests go one at a time, so an older one can't overwrite a newer one.

let jobUpdates = Promise.resolve(true);

function updateJob(job, changes, options = {}) {
  jobUpdates = jobUpdates.then(async () => {
    try {
      Object.assign(job, await fetchJson(`/api/jobs/${job.id}`, { method: 'PUT', body: changes, ...options }));
      renderJobs();
      return true;
    } catch (err) {
      renderJobs();
      showToast(`Couldn’t save ${jobLabel(job)}: ${err.message}`, { action: 'Try again', onAction: () => updateJob(job, changes) });
      return false;
    }
  });
  return jobUpdates;
}

async function moveJob(job, status) {
  const before = job.status;
  if (status === before) return;
  if (!(await updateJob(job, { status }))) return;
  showOpenJobStatus(job);
  showToast(`${jobLabel(job)} moved to ${status}`, {
    action: 'Undo',
    onAction: async () => {
      await updateJob(job, { status: before });
      showOpenJobStatus(job);
    },
  });
}

const removeJob = withLoading('Deleting the opportunity…', async (job) => {
  await saveOpenJob();
  await fetchJson(`/api/jobs/${job.id}`, { method: 'DELETE' });
  if (state.openJob?.job === job) closeOpenJob();
  state.jobs = state.jobs.filter((other) => other !== job);
  renderJobs();
  showToast(`${jobLabel(job)} deleted`, {
    action: 'Undo',
    onAction: withLoading('Bringing it back…', async () => {
      const restored = await fetchJson('/api/jobs/restore', { method: 'POST', body: job });
      if (el('jobs-person-select').value === job.personId) state.jobs.push(restored);
      renderJobs();
    }),
  });
});

// The open job saves itself while you type.

let jobSaveTimer;

for (const status of STATUS_OPTIONS) el('job-status').append(new Option(status, status));

function showOpenJob(job) {
  for (const [field, id] of Object.entries(JOB_FIELDS)) {
    if (DOCUMENT_VIEWS[id]) setDocument(id, job[field] || '');
    else el(id).value = job[field] || '';
  }
  // Compared with what the inputs show, so a value they can't display is never overwritten.
  const shown = Object.fromEntries(Object.entries(JOB_FIELDS).map(([field, id]) => [field, el(id).value]));
  state.openJob = { job, shown };
  el('job-details-title').textContent = jobLabel(job);
  el('job-details-status').textContent = 'Changes save automatically.';
  el('job-details-error').textContent = '';
  el('job-details').classList.remove('hidden');
  el('job-details').scrollIntoView({ block: 'start' });
  el('job-details-title').focus({ preventScroll: true });
}

function showOpenJobStatus(job) {
  if (state.openJob?.job !== job) return;
  el('job-status').value = job.status;
  state.openJob.shown.status = job.status;
}

function hideOpenJob() {
  state.openJob = null;
  el('job-details').classList.add('hidden');
}

function closeOpenJob() {
  if (window.history.state?.fromJobsList) {
    window.history.back();
  } else {
    window.history.replaceState(null, '', PAGES.jobs.path);
    openAddress();
  }
}

async function saveOpenJob(options) {
  clearTimeout(jobSaveTimer);
  const open = state.openJob;
  const changes = {};
  if (open) {
    for (const [field, id] of Object.entries(JOB_FIELDS)) {
      if (el(id).value !== open.shown[field]) changes[field] = el(id).value || null;
    }
  }
  if (!Object.keys(changes).length) return jobUpdates;
  for (const field of Object.keys(changes)) open.shown[field] = el(JOB_FIELDS[field]).value;
  el('job-details-status').textContent = 'Saving…';
  const saved = await updateJob(open.job, changes, options);
  if (state.openJob === open) {
    el('job-details-title').textContent = jobLabel(open.job);
    el('job-details-status').textContent = saved ? 'All changes saved' : 'Not saved yet';
  }
  return saved;
}

for (const id of Object.values(JOB_FIELDS)) {
  el(id).addEventListener('input', () => {
    clearTimeout(jobSaveTimer);
    jobSaveTimer = setTimeout(saveOpenJob, DRAFT_DELAY_MS);
  });
}

el('close-job-btn').addEventListener('click', closeOpenJob);
el('delete-job-btn').addEventListener('click', () => removeJob(state.openJob.job));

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

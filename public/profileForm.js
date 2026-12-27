'use strict';

// A form view over the profile JSON. The #cv-json textarea stays the single source of
// truth: every form edit is written straight back to it, and anything the form doesn't
// understand is left untouched and pointed out, never dropped.

const PROFILE_TEXT_FIELDS = [
  { key: 'name', label: 'Full name' },
  { key: 'contact', label: 'Contact details', placeholder: 'City • phone • email • LinkedIn' },
  { key: 'summary', label: 'About you', rows: 3 },
];

const PROFILE_SECTIONS = [
  { key: 'experience', label: 'Work experience', item: 'job', fields: [['title', 'Job title'], ['company', 'Employer'], ['location', 'Location'], ['dates', 'Dates']], bullets: 'What you did and achieved' },
  { key: 'education', label: 'Education', item: 'school', fields: [['school', 'School'], ['degree', 'Degree or course'], ['location', 'Location'], ['dates', 'Dates']], bullets: 'Honors, thesis, activities' },
  { key: 'projects', label: 'Projects', item: 'project', fields: [['name', 'Project name'], ['description', 'Description']], bullets: 'Details and results' },
];

const PROFILE_LISTS = [
  { key: 'skills', label: 'Skills', rows: 5 },
  { key: 'licenses', label: 'Licenses' },
  { key: 'certifications', label: 'Certifications' },
  { key: 'languages', label: 'Languages' },
  { key: 'awards', label: 'Awards' },
  { key: 'volunteering', label: 'Volunteer work' },
  { key: 'leadership', label: 'Leadership' },
  { key: 'publications', label: 'Publications' },
  { key: 'additional', label: 'Anything else' },
];

const isText = (value) => value === undefined || typeof value === 'string';
const isTextList = (value) => value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string'));

function isEditableSection(value, section) {
  return value === undefined || (Array.isArray(value) && value.every((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
    && section.fields.every(([key]) => isText(entry[key])) && isTextList(entry.bullets)));
}

function parseProfile(json) {
  if (!json.trim()) return {};
  const cv = JSON.parse(json);
  if (!cv || typeof cv !== 'object' || Array.isArray(cv)) throw new Error('A profile must be a JSON object');
  return cv;
}

function setProfileJson(json) {
  el('cv-json').value = json;
  renderProfileForm();
}

function renderProfileForm() {
  const form = el('profile-form');
  let cv;
  try {
    cv = parseProfile(el('cv-json').value);
  } catch (err) {
    el('cv-error').textContent = `Invalid JSON: ${err.message}`;
    return false;
  }
  form.innerHTML = '';
  const sync = () => {
    el('cv-json').value = JSON.stringify(cv, null, 2);
    profileChanged();
  };

  const addField = (parent, { label, value, rows, placeholder, hint }, onInput) => {
    const wrap = document.createElement('label');
    wrap.className = 'form-field';
    wrap.append(label);
    if (hint) {
      const small = document.createElement('small');
      small.textContent = ` ${hint}`;
      wrap.append(small);
    }
    const input = document.createElement(rows ? 'textarea' : 'input');
    if (rows) input.rows = rows; else input.type = 'text';
    if (placeholder) input.placeholder = placeholder;
    input.value = value || '';
    input.addEventListener('input', () => { onInput(input.value); sync(); });
    wrap.append(input);
    parent.append(wrap);
  };

  const addList = (parent, target, key, { label, rows = 2 }) => {
    addField(parent, { label, rows, hint: '(one per line)', value: (target[key] || []).join('\n') }, (value) => {
      const items = value.split('\n').map((line) => line.trim()).filter(Boolean);
      if (items.length) target[key] = items; else delete target[key];
    });
  };

  const skipped = [];

  for (const field of PROFILE_TEXT_FIELDS) {
    if (!isText(cv[field.key])) { skipped.push(field.label); continue; }
    addField(form, { ...field, value: cv[field.key] }, (value) => { cv[field.key] = value; });
  }

  for (const section of PROFILE_SECTIONS) {
    if (!isEditableSection(cv[section.key], section)) { skipped.push(section.label); continue; }
    const box = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = section.label;
    box.append(legend);
    (cv[section.key] || []).forEach((entry, index) => {
      const card = document.createElement('div');
      card.className = 'form-entry';
      const grid = document.createElement('div');
      grid.className = 'form-grid';
      for (const [key, label] of section.fields) {
        addField(grid, { label, value: entry[key] }, (value) => { entry[key] = value; });
      }
      card.append(grid);
      addList(card, entry, 'bullets', { label: section.bullets, rows: 4 });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'danger small-btn';
      remove.textContent = `Remove this ${section.item}`;
      remove.addEventListener('click', async () => {
        const answer = await showAlert({ icon: 'warning', titleText: `Remove this ${section.item}?`, showCancelButton: true, confirmButtonText: 'Remove', focusCancel: true });
        if (!answer.isConfirmed) return;
        cv[section.key].splice(index, 1);
        sync();
        renderProfileForm();
      });
      card.append(remove);
      box.append(card);
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'small-btn';
    add.textContent = `+ Add ${section.item}`;
    add.addEventListener('click', () => {
      cv[section.key] = [...(cv[section.key] || []), {}];
      sync();
      renderProfileForm();
    });
    box.append(add);
    form.append(box);
  }

  for (const list of PROFILE_LISTS) {
    if (!isTextList(cv[list.key])) { skipped.push(list.label); continue; }
    addList(form, cv, list.key, list);
  }

  const known = [...PROFILE_TEXT_FIELDS, ...PROFILE_SECTIONS, ...PROFILE_LISTS].map((field) => field.key);
  skipped.push(...Object.keys(cv).filter((key) => !known.includes(key)));
  if (skipped.length) {
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = `Also saved in this profile, editable in the JSON view: ${skipped.join(', ')}.`;
    form.append(note);
  }
  return true;
}

function showProfileView(view) {
  if (view === 'form' && !renderProfileForm()) return;
  el('cv-error').textContent = '';
  el('profile-form').classList.toggle('hidden', view !== 'form');
  el('profile-json').classList.toggle('hidden', view !== 'json');
  el('view-form-btn').setAttribute('aria-pressed', String(view === 'form'));
  el('view-json-btn').setAttribute('aria-pressed', String(view === 'json'));
}

el('view-form-btn').addEventListener('click', () => showProfileView('form'));
el('view-json-btn').addEventListener('click', () => showProfileView('json'));
showProfileView('form');

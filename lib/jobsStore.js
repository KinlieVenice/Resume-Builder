'use strict';

const FIELD_COLUMN = {
  dateApplied: 'date_applied',
  jobTitle: 'job_title',
  briefDesc: 'brief_desc',
  company: 'company',
  salary: 'salary',
  status: 'status',
  link: 'link',
  jobDescription: 'job_description',
  resume: 'resume',
  coverLetter: 'cover_letter',
  notes: 'notes',
  interviewDate: 'interview_date',
  followUpDate: 'follow_up_date',
};

function rowToJob(row) {
  if (!row) return null;
  const job = { id: row.id, personId: row.person_id };
  for (const [field, column] of Object.entries(FIELD_COLUMN)) job[field] = row[column];
  return job;
}

function listJobs(db, personId) {
  const rows = db
    .prepare('SELECT * FROM jobs WHERE person_id = ? ORDER BY date_applied DESC, id DESC')
    .all(personId);
  return rows.map(rowToJob);
}

// Just enough to find any job by name, without loading the saved documents.
function listJobTitles(db) {
  return db
    .prepare('SELECT id, person_id AS personId, job_title AS jobTitle, company, status FROM jobs ORDER BY date_applied DESC, id DESC')
    .all()
    .map((row) => ({ ...row }));
}

function getJob(db, id) {
  return rowToJob(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id));
}

function findJobByLink(db, personId, link) {
  if (!link) return null;
  return rowToJob(
    db.prepare('SELECT * FROM jobs WHERE person_id = ? AND link = ?').get(personId, link),
  );
}

// Without a link, the same job post text still counts as the same job.
function findSavedJob(db, personId, { link, jobDescription }) {
  return findJobByLink(db, personId, link) || rowToJob(
    db.prepare('SELECT * FROM jobs WHERE person_id = ? AND job_description = ? AND (link IS NULL OR ? IS NULL)')
      .get(personId, jobDescription, link || null),
  );
}

function createJob(db, { personId, ...fields }) {
  const names = Object.keys(FIELD_COLUMN);
  const info = db
    .prepare(
      `INSERT INTO jobs (person_id, ${names.map((name) => FIELD_COLUMN[name]).join(', ')})
       VALUES (?, ${names.map(() => '?').join(', ')})`,
    )
    .run(personId, ...names.map((name) => fields[name] || null));
  return getJob(db, info.lastInsertRowid);
}

function updateJob(db, id, fields) {
  const existing = getJob(db, id);
  if (!existing) {
    throw new Error(`No job found for id ${id}`);
  }

  const columns = Object.keys(fields).filter((k) => FIELD_COLUMN[k]);
  if (columns.length === 0) return existing;

  const setClause = columns.map((k) => `${FIELD_COLUMN[k]} = ?`).join(', ');
  const values = columns.map((k) => fields[k]);
  db.prepare(`UPDATE jobs SET ${setClause} WHERE id = ?`).run(...values, id);
  return getJob(db, id);
}

function deleteJob(db, id) {
  db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
}

function parseJobFields(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  const jsonText = fenced ? fenced[1] : text;

  let fields;
  try {
    fields = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Model response was not valid JSON: ${err.message}`);
  }

  if (!fields || typeof fields !== 'object') {
    throw new Error('Extracted job fields response was not a JSON object');
  }

  return fields;
}

module.exports = { listJobs, listJobTitles, getJob, findJobByLink, findSavedJob, createJob, updateJob, deleteJob, parseJobFields };

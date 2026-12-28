'use strict';
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    cv_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id TEXT NOT NULL,
    date_applied TEXT NOT NULL,
    job_title TEXT,
    brief_desc TEXT,
    company TEXT,
    salary TEXT,
    status TEXT NOT NULL,
    link TEXT
  );
  CREATE TABLE IF NOT EXISTS skills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    content TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

// Columns added after the first release, so existing databases gain them on open.
const ADDED_JOB_COLUMNS = ['job_description', 'resume', 'cover_letter', 'notes', 'interview_date', 'follow_up_date'];

function addMissingJobColumns(db) {
  const existing = new Set(db.prepare('PRAGMA table_info(jobs)').all().map((column) => column.name));
  for (const column of ADDED_JOB_COLUMNS) {
    if (existing.has(column)) continue;
    db.exec(`ALTER TABLE jobs ADD COLUMN ${column} TEXT`);
    if (column === 'follow_up_date') {
      db.exec("UPDATE jobs SET follow_up_date = date(date_applied, '+7 days')");
    }
  }
}

function openDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  addMissingJobColumns(db);
  return db;
}

module.exports = { openDb };

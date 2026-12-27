'use strict';

const FORMAT = 'tailor-backup';
const TABLES = ['people', 'jobs', 'skills'];

const columnsOf = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);

function exportBackup(db) {
  const data = {};
  for (const table of TABLES) data[table] = db.prepare(`SELECT * FROM ${table}`).all().map((row) => ({ ...row }));
  return { format: FORMAT, version: 1, createdAt: new Date().toISOString(), ...data };
}

// Replaces everything, or changes nothing if any row is invalid.
function restoreBackup(db, backup) {
  if (!backup || backup.format !== FORMAT || backup.version !== 1 || TABLES.some((table) => !Array.isArray(backup[table]))) {
    throw new Error('This file is not a Tailor backup.');
  }
  db.exec('BEGIN');
  try {
    for (const table of TABLES) {
      db.exec(`DELETE FROM ${table}`);
      const allowed = columnsOf(db, table);
      for (const row of backup[table]) {
        const columns = Object.keys(row).filter((name) => allowed.includes(name));
        db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
          .run(...columns.map((name) => row[name]));
      }
    }
    for (const person of backup.people) JSON.parse(person.cv_json);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw new Error(`This backup could not be restored, and nothing was changed: ${err.message}`);
  }
  return { people: backup.people.length, jobs: backup.jobs.length, skills: backup.skills.length };
}

module.exports = { exportBackup, restoreBackup };

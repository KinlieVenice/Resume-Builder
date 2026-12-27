'use strict';

function getSkill(db, id) {
  const row = db.prepare('SELECT id, name, content FROM skills WHERE id = ?').get(id);
  if (!row) {
    throw new Error(`No resume skill found for "${id}"`);
  }
  return { ...row };
}

function listSkills(db) {
  return db.prepare('SELECT id, name FROM skills ORDER BY name, id').all().map((row) => ({ ...row }));
}

function createSkill(db, { name, content }) {
  const info = db.prepare('INSERT INTO skills (name, content) VALUES (?, ?)').run(name, content);
  return getSkill(db, info.lastInsertRowid);
}

function updateSkill(db, id, { name, content }) {
  getSkill(db, id);
  db.prepare('UPDATE skills SET name = ?, content = ? WHERE id = ?').run(name, content, id);
  return getSkill(db, id);
}

function deleteSkill(db, id) {
  db.prepare('DELETE FROM skills WHERE id = ?').run(id);
}

module.exports = { getSkill, listSkills, createSkill, updateSkill, deleteSkill };

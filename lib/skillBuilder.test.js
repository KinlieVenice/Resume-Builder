'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { composeSkillText, parseSkillResponse } = require('./skillBuilder');

test('composeSkillText puts the core rules before the skill', () => {
  const text = composeSkillText({ coreText: 'CORE\n', name: 'Nurse', content: 'Licenses first' });
  assert.ok(text.indexOf('CORE') < text.indexOf('RESUME SKILL: Nurse'));
  assert.ok(text.indexOf('RESUME SKILL: Nurse') < text.indexOf('Licenses first'));
});

test('parseSkillResponse unwraps an outer code fence but keeps fences inside the skill', () => {
  const content = '## Sections\n```\n**{Employer}**\n```\nKeep it short';
  const plain = `## SKILL_NAME\nNurse\n\n## SKILL_CONTENT\n${content}`;
  assert.deepEqual(parseSkillResponse(plain), { name: 'Nurse', content });
  assert.deepEqual(parseSkillResponse('```markdown\n' + plain + '\n```'), { name: 'Nurse', content });
});

test('parseSkillResponse throws when a section is missing or empty', () => {
  assert.throws(() => parseSkillResponse('## SKILL_CONTENT\nx'), /missing ## SKILL_NAME/);
  assert.throws(() => parseSkillResponse('## SKILL_NAME\nNurse\n## SKILL_CONTENT\n'), /missing ## SKILL_NAME/);
});

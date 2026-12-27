'use strict';

// The core rules go first and are never user-editable: they hold the no-fabrication
// rule and the output format that parseTailorResponse and the exporters depend on.
function composeSkillText({ coreText, name, content }) {
  return `${coreText.trim()}\n\n---\n\n# RESUME SKILL: ${name}\n\n${content.trim()}\n`;
}

function buildSkillMessages({ builderText, request, current }) {
  const parts = [];
  if (current && current.content) {
    parts.push('CURRENT SKILL:', `Name: ${current.name || '(unnamed)'}`, '', current.content, '', 'REQUESTED CHANGE:');
  } else {
    parts.push('REQUEST:');
  }
  parts.push(request);
  return [
    { role: 'system', content: builderText },
    { role: 'user', content: parts.join('\n') },
  ];
}

function parseSkillResponse(text) {
  // Models sometimes wrap the whole answer in a code fence; drop only that outer fence.
  const fenced = text.trim().match(/^```[a-z]*\n([\s\S]*)\n```$/i);
  const body = fenced ? fenced[1] : text;
  const match = body.match(/^## SKILL_NAME[ \t]*\n([\s\S]*?)^## SKILL_CONTENT[ \t]*\n([\s\S]*)$/m);
  const name = match ? match[1].trim() : '';
  const content = match ? match[2].trim() : '';
  if (!name || !content) {
    throw new Error('Model response missing ## SKILL_NAME / ## SKILL_CONTENT sections');
  }
  return { name, content };
}

module.exports = { composeSkillText, buildSkillMessages, parseSkillResponse };

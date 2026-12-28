'use strict';

function buildCoverLetterMessages({ promptText, cv, jobDescription, resume, notes, date }) {
  const parts = ['MASTER CV (JSON):', JSON.stringify(cv, null, 2), '', 'JOB DESCRIPTION:', jobDescription];
  if (resume) parts.push('', 'TAILORED RESUME BEING SENT WITH THIS LETTER:', resume);
  parts.push('', 'NOTES FROM THE APPLICANT:', notes || '(none given)', '', `TODAY'S DATE: ${date}`);
  return [
    { role: 'system', content: promptText },
    { role: 'user', content: parts.join('\n') },
  ];
}

function parseCoverLetterResponse(text) {
  const marker = '## COVER_LETTER';
  const start = text.indexOf(marker);
  const letter = start === -1 ? '' : text.slice(start + marker.length).replace(/\n```\s*$/, '').trim();
  if (!letter) throw new Error('Model response missing ## COVER_LETTER section');
  return letter;
}

module.exports = { buildCoverLetterMessages, parseCoverLetterResponse };

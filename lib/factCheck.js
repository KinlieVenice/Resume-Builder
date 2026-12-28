'use strict';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

// Capitalized words that say nothing about the person.
const COMMON_WORDS = new Set([
  ...MONTHS, ...MONTHS.map((month) => month.slice(0, 3)), 'sept',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'present', 'current', 'dear', 'hiring', 'manager', 'team', 'sincerely', 'regards', 'mr', 'ms', 'mrs', 'mx', 'dr',
  'i', "i'm", "i've", "i'd", "i'll", 'gpa', 'remote', 'open',
]);

const LETTER_DATE = new RegExp(`^(?:(?:${MONTHS.join('|')}) \\d{1,2},? \\d{4}|\\d{1,2} (?:${MONTHS.join('|')}) \\d{4})$`, 'i');

const normalize = (text) => String(text).toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}+#.']+/gu, ' ').trim();
const joinThousands = (text) => text.replace(/(\d),(?=\d{3}\b)/g, '$1');

function flattenValues(value) {
  if (Array.isArray(value)) return value.map(flattenValues).join('\n');
  if (value && typeof value === 'object') return Object.values(value).map(flattenValues).join('\n');
  return value === null || value === undefined ? '' : String(value);
}

function numbersIn(text) {
  return joinThousands(text).match(/\d+(?:\.\d+)?/g) || [];
}

function hasMonth(source, monthIndex, year) {
  const month = MONTHS[monthIndex];
  const mm = String(monthIndex + 1).padStart(2, '0');
  const names = `(?:${month}|${month.slice(0, 3)}|${month.slice(0, 4)})`;
  return new RegExp(`\\b${names}\\.?,?\\s+(?:\\d{1,2},?\\s+)?${year}\\b`, 'i').test(source)
    || new RegExp(`\\b${year}[-/.]${mm}\\b|\\b0?${monthIndex + 1}[-/.](?:\\d{1,2}[-/.])?${year}\\b`).test(source);
}

// Lists details in a generated document that don't appear in the person's profile.
// It is a prompt to double-check, not proof either way: it matches text, not meaning.
// `context` is text whose names (not numbers) are fine to repeat, such as a job post
// in a cover letter.
function checkFacts({ text, cv, context = '' }) {
  const source = flattenValues(cv);
  // Drop the month and day from dates, so "05/2021" doesn't vouch for "5 years".
  const withoutMonths = source
    .replace(/\b(\d{4})[-/.]\d{1,2}(?:[-/.]\d{1,2})?\b/g, '$1')
    .replace(/\b(?:\d{1,2}[-/.]){1,2}(\d{4})\b/g, '$1');
  const knownNumbers = new Set(numbersIn(withoutMonths).map(Number));
  NUMBER_WORDS.forEach((word, value) => {
    if (new RegExp(`\\b${word}\\b`, 'i').test(source)) knownNumbers.add(value);
  });
  const words = (value) => normalize(value).split(' ').map((word) => word.replace(/^[.']+|[.']+$/g, '').replace(/'s$/, '')).filter(Boolean).join(' ');
  const knownTerms = ` ${words(`${source}\n${context}`)} `;
  const isKnownTerm = (term) => {
    const wanted = words(term);
    return !wanted || COMMON_WORDS.has(wanted)
      || [wanted, `${wanted}s`, wanted.replace(/s$/, '')].some((form) => knownTerms.includes(` ${form} `));
  };

  const findings = new Map();
  const add = (kind, value, line) => {
    const key = `${kind}:${value.toLowerCase()}`;
    if (!findings.has(key)) findings.set(key, { kind, value, line: line.replace(/[*#]/g, '').trim() });
  };

  text.split('\n').forEach((line, index) => {
    if (!line.trim() || /^#/.test(line) || LETTER_DATE.test(line.trim())) return;
    let rest = line;

    for (const match of line.matchAll(new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{4})\\b`, 'gi'))) {
      if (!hasMonth(source, MONTHS.indexOf(match[1].toLowerCase()), match[2])) add('date', match[0], line);
      rest = rest.replace(match[0], ' ');
    }

    for (const match of joinThousands(rest).matchAll(/[$€£₱]?\d+(?:\.\d+)?(?:\s?[%+kKmMbB]\b|[%+])?/g)) {
      if (!knownNumbers.has(Number(match[0].match(/\d+(?:\.\d+)?/)[0]))) add('number', match[0].trim(), line);
    }

    const skills = rest.match(/^\*\*[^*]+:\*\*\s*(.+)$/);
    if (skills) {
      for (const item of skills[1].split(/[,·•;]/)) {
        if (!isKnownTerm(item)) add('term', item.trim(), line);
      }
      return;
    }

    // The tagline under the name is positioning copy, not a claim to look up.
    if (index === 1) return;
    const plain = rest.replace(/https?:\S+|\S+@\S+/g, ' ');
    // Skip the first word of each sentence or bullet; it is capitalized anyway.
    for (const match of plain.matchAll(/(^|[^\n])([\p{L}\p{N}][\p{L}\p{N}+#.'’&/-]*)/gu)) {
      const word = match[2].replace(/[.'’/-]+$/, '');
      if (!/^\p{Lu}/u.test(word) || word.length < 2) continue;
      const before = plain.slice(0, match.index + match[1].length).replace(/[\s*_"“(-]+$/, '');
      if (!before || /[.!?:]$/.test(before)) {
        if (!/^\*/.test(line.trim())) continue;
      }
      const parts = word.split(/[/-]/).filter(Boolean);
      if (!isKnownTerm(word) && !parts.every(isKnownTerm)) add('term', word, line);
    }
  });

  return [...findings.values()];
}

module.exports = { checkFacts };

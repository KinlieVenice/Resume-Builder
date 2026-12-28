'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkFacts } = require('./factCheck');

const cv = {
  name: 'Maria Cruz',
  contact: 'Quezon City / 0917-555-1234',
  skills: ['IV therapy', 'JavaScript'],
  experience: [
    { company: "St. Luke's Medical Center", title: 'Staff Nurse', dates: '2021-06 to present', bullets: ['Up to 8 patients per shift', 'Trained four nurses', 'Saw 1,200 patients'] },
    { company: 'Clinic A', dates: 'Jan 2019 - 05/2021' },
  ],
};
const values = (text, context) => checkFacts({ text, cv, context }).map((finding) => finding.value);

test('accepts facts from the profile in a different format', () => {
  assert.deepEqual(values(`# Maria Cruz
Registered Nurse for Acute Care
Quezon City • 0917-555-1234

## KEY SKILLS
**Clinical:** IV therapy

## PROFESSIONAL EXPERIENCE
**St. Luke’s Medical Center — Quezon City** (June 2021 – Present)
*Staff Nurse*
- Trained 4 nurses and saw 1200 patients
**Clinic A** (January 2019 – May 2021)`), []);
});

test('flags invented numbers, dates, skills and names', () => {
  assert.deepEqual(values(`# Maria Cruz
Nurse

**Clinical:** IV therapy, Ventilator care
**Mercy Clinic** (March 2020 – Present)
- Cut errors 40% using Cerner`), ['Ventilator care', 'March 2020', 'Mercy', '40%', 'Cerner']);
});

test('matches whole words, so Java is not covered by JavaScript', () => {
  assert.deepEqual(values('# M\nx\n**Languages:** JavaScript, Java'), ['Java']);
});

test('a letter may name things from the job post, but its numbers must come from the profile', () => {
  const letter = `Maria Cruz

January 5, 2027

Dear Hiring Manager,

Your team at Makati Med needs calm nurses. I bring 5 years of ICU work.`;
  assert.deepEqual(values(letter, 'Makati Med seeks ICU nurses with 5 years'), ['5']);
});

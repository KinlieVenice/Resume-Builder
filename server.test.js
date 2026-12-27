'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('./lib/db');
const { createApp } = require('./server');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'resume-tailor-test-'));
}

function makeApp({ tailorFn, baseUrl, extractFn, pdfParseImpl, jobExtractFn, skillBuildFn, ...extra } = {}) {
  const db = openDb(':memory:');
  const skillPath = path.join(tmpDir(), 'SKILL.md');
  fs.writeFileSync(skillPath, 'TEST SKILL RULES');
  const extractSkillPath = path.join(tmpDir(), 'EXTRACT.md');
  fs.writeFileSync(extractSkillPath, 'TEST EXTRACT RULES');
  const extractJobSkillPath = path.join(tmpDir(), 'EXTRACT_JOB.md');
  fs.writeFileSync(extractJobSkillPath, 'TEST EXTRACT JOB RULES');
  const promptFile = (name, text) => {
    const file = path.join(tmpDir(), name);
    fs.writeFileSync(file, text);
    return file;
  };
  const app = createApp({
    db,
    skillPath,
    generalSkillPath: promptFile('GENERAL.md', 'TEST GENERAL RULES'),
    coreRulesPath: promptFile('CORE.md', 'TEST CORE RULES'),
    coverLetterPath: promptFile('COVER_LETTER.md', 'TEST LETTER RULES'),
    buildSkillPath: promptFile('BUILD_SKILL.md', 'TEST BUILDER RULES'),
    extractSkillPath,
    extractJobSkillPath,
    apiKey: 'test-key',
    model: 'anthropic/claude-sonnet-5',
    baseUrl,
    tailorFn,
    extractFn,
    pdfParseImpl,
    jobExtractFn,
    skillBuildFn,
    ...extra,
  });
  return { app, db };
}

async function listen(app) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { server, base: `http://127.0.0.1:${port}` };
}

test('POST /api/people creates a person, GET /api/people lists it', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    const createRes = await fetch(`${base}/api/people`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ada Lovelace', skills: ['math'] }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.id, 'ada-lovelace');

    const listRes = await fetch(`${base}/api/people`);
    const people = await listRes.json();
    assert.deepEqual(people, [{ id: 'ada-lovelace', name: 'Ada Lovelace' }]);
  } finally {
    server.close();
  }
});

test('GET/PUT/DELETE /api/cv/:id round-trip a CV', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    await fetch(`${base}/api/people`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alan Turing' }),
    });

    const getRes = await fetch(`${base}/api/cv/alan-turing`);
    assert.equal(getRes.status, 200);
    assert.equal((await getRes.json()).name, 'Alan Turing');

    const putRes = await fetch(`${base}/api/cv/alan-turing`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alan Turing', skills: ['cryptanalysis'] }),
    });
    assert.equal(putRes.status, 200);

    const getRes2 = await fetch(`${base}/api/cv/alan-turing`);
    assert.deepEqual((await getRes2.json()).skills, ['cryptanalysis']);

    const delRes = await fetch(`${base}/api/cv/alan-turing`, { method: 'DELETE' });
    assert.equal(delRes.status, 204);

    const getRes3 = await fetch(`${base}/api/cv/alan-turing`);
    assert.equal(getRes3.status, 404);
  } finally {
    server.close();
  }
});

test('POST /api/tailor returns resume, matchReport, matchPercent from injected tailorFn', async () => {
  const fakeTailor = async ({ messages, baseUrl }) => {
    assert.equal(messages[0].content, 'TEST SKILL RULES');
    assert.equal(baseUrl, 'http://localhost:20128/v1');
    return [
      '## RESUME',
      '# Ada Lovelace',
      '',
      '## MATCH_REPORT',
      '- ✅ Math — has math background',
      '- ❌ Rust — not found in master CV',
    ].join('\n');
  };
  const { app } = makeApp({ tailorFn: fakeTailor, baseUrl: 'http://localhost:20128/v1' });
  const { server, base } = await listen(app);
  try {
    await fetch(`${base}/api/people`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ada Lovelace' }),
    });

    const res = await fetch(`${base}/api/tailor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId: 'ada-lovelace', jobDescription: 'Math role' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.resume.includes('# Ada Lovelace'));
    assert.equal(body.matchPercent, 50);
    assert.equal(body.matched, 1);
    assert.equal(body.unmatched, 1);
  } finally {
    server.close();
  }
});

test('POST /api/tailor returns 502 when the model call fails', async () => {
  const failingTailor = async () => {
    throw new Error('OpenRouter request failed (500): boom');
  };
  const { app } = makeApp({ tailorFn: failingTailor });
  const { server, base } = await listen(app);
  try {
    await fetch(`${base}/api/people`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ada Lovelace' }),
    });
    const res = await fetch(`${base}/api/tailor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId: 'ada-lovelace', jobDescription: 'Math role' }),
    });
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.match(body.error, /OpenRouter request failed/);
  } finally {
    server.close();
  }
});

test('POST /api/tailor 404s for an unknown person', async () => {
  const { app } = makeApp({ tailorFn: async () => 'unused' });
  const { server, base } = await listen(app);
  try {
    const res = await fetch(`${base}/api/tailor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId: 'nobody', jobDescription: 'x' }),
    });
    assert.equal(res.status, 404);
  } finally {
    server.close();
  }
});

test('POST /api/extract-cv returns parsed CV JSON from injected extractFn/pdfParseImpl', async () => {
  const fakePdfParse = async () => ({ text: 'Ada Lovelace resume text' });
  const fakeExtractFn = async ({ messages }) => {
    assert.equal(messages[0].content, 'TEST EXTRACT RULES');
    assert.ok(messages[1].content.includes('Ada Lovelace resume text'));
    return '{"name": "Ada Lovelace", "skills": ["math"]}';
  };
  const { app } = makeApp({ extractFn: fakeExtractFn, pdfParseImpl: fakePdfParse });
  const { server, base } = await listen(app);
  try {
    const form = new FormData();
    form.append('pdf', new Blob([Buffer.from('fake pdf bytes')]), 'resume.pdf');
    const res = await fetch(`${base}/api/extract-cv`, { method: 'POST', body: form });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { name: 'Ada Lovelace', skills: ['math'] });
  } finally {
    server.close();
  }
});

test('POST /api/extract-cv returns 400 when no file is attached', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    const form = new FormData();
    const res = await fetch(`${base}/api/extract-cv`, { method: 'POST', body: form });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('POST /api/extract-cv returns 502 when the model reply is not valid JSON', async () => {
  const fakePdfParse = async () => ({ text: 'garbled text' });
  const fakeExtractFn = async () => 'not json';
  const { app } = makeApp({ extractFn: fakeExtractFn, pdfParseImpl: fakePdfParse });
  const { server, base } = await listen(app);
  try {
    const form = new FormData();
    form.append('pdf', new Blob([Buffer.from('fake pdf bytes')]), 'resume.pdf');
    const res = await fetch(`${base}/api/extract-cv`, { method: 'POST', body: form });
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.match(body.error, /not valid JSON/);
  } finally {
    server.close();
  }
});

test('POST /api/export-docx returns a docx buffer for the given markdown', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    const res = await fetch(`${base}/api/export-docx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resume: '# Ada Lovelace\n\nMathematician' }),
    });
    assert.equal(res.status, 200);
    assert.equal(
      res.headers.get('content-type'),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.slice(0, 4).toString('hex'), '504b0304');
  } finally {
    server.close();
  }
});

test('POST /api/export-docx returns 400 when resume is missing', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    const res = await fetch(`${base}/api/export-docx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('GET /api/jobs requires personId', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    const res = await fetch(`${base}/api/jobs`);
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});

test('POST /api/jobs extracts fields via jobExtractFn and saves with server-set date/status', async () => {
  const fakeJobExtractFn = async ({ messages }) => {
    assert.equal(messages[0].content, 'TEST EXTRACT JOB RULES');
    assert.ok(messages[1].content.includes('We need a Backend Engineer'));
    return '{"jobTitle": "Backend Engineer", "company": "Acme", "briefDesc": "Build APIs", "salary": ""}';
  };
  const { app } = makeApp({ jobExtractFn: fakeJobExtractFn });
  const { server, base } = await listen(app);
  try {
    const res = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personId: 'ada-lovelace',
        jobDescription: 'We need a Backend Engineer at Acme.',
        link: 'https://example.com/job/1',
      }),
    });
    assert.equal(res.status, 201);
    const job = await res.json();
    assert.equal(job.jobTitle, 'Backend Engineer');
    assert.equal(job.company, 'Acme');
    assert.equal(job.status, 'Submitted');
    assert.equal(job.link, 'https://example.com/job/1');
    assert.equal(job.alreadySaved, false);
    assert.match(job.dateApplied, /^\d{4}-\d{2}-\d{2}$/);

    const listRes = await fetch(`${base}/api/jobs?personId=ada-lovelace`);
    const jobs = await listRes.json();
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].id, job.id);
  } finally {
    server.close();
  }
});

test('POST /api/jobs with a link already saved for that person returns alreadySaved without calling jobExtractFn again', async () => {
  let extractCalls = 0;
  const fakeJobExtractFn = async () => {
    extractCalls += 1;
    return '{"jobTitle": "Backend Engineer", "company": "Acme", "briefDesc": "Build APIs", "salary": ""}';
  };
  const { app } = makeApp({ jobExtractFn: fakeJobExtractFn });
  const { server, base } = await listen(app);
  try {
    const body = JSON.stringify({
      personId: 'ada-lovelace',
      jobDescription: 'We need a Backend Engineer at Acme.',
      link: 'https://example.com/job/1',
    });
    const firstRes = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const firstJob = await firstRes.json();
    assert.equal(firstRes.status, 201);
    assert.equal(extractCalls, 1);

    const secondRes = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(secondRes.status, 200);
    const secondJob = await secondRes.json();
    assert.equal(secondJob.id, firstJob.id);
    assert.equal(secondJob.alreadySaved, true);
    assert.equal(extractCalls, 1, 'jobExtractFn should not be called again for a duplicate link');

    const listRes = await fetch(`${base}/api/jobs?personId=ada-lovelace`);
    assert.equal((await listRes.json()).length, 1);
  } finally {
    server.close();
  }
});

test('POST /api/jobs returns 502 when extraction fails', async () => {
  const failingJobExtractFn = async () => { throw new Error('OpenRouter request failed (500): boom'); };
  const { app } = makeApp({ jobExtractFn: failingJobExtractFn });
  const { server, base } = await listen(app);
  try {
    const res = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId: 'ada-lovelace', jobDescription: 'x' }),
    });
    assert.equal(res.status, 502);
  } finally {
    server.close();
  }
});

test('PUT /api/jobs/:id updates a field, e.g. status', async () => {
  const fakeJobExtractFn = async () => '{"jobTitle": "Engineer", "company": "", "briefDesc": "", "salary": ""}';
  const { app } = makeApp({ jobExtractFn: fakeJobExtractFn });
  const { server, base } = await listen(app);
  try {
    const createRes = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId: 'ada-lovelace', jobDescription: 'x' }),
    });
    const job = await createRes.json();

    const putRes = await fetch(`${base}/api/jobs/${job.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Interviewed' }),
    });
    assert.equal(putRes.status, 200);
    assert.equal((await putRes.json()).status, 'Interviewed');
  } finally {
    server.close();
  }
});

test('DELETE /api/jobs/:id removes the row', async () => {
  const fakeJobExtractFn = async () => '{"jobTitle": "Engineer", "company": "", "briefDesc": "", "salary": ""}';
  const { app } = makeApp({ jobExtractFn: fakeJobExtractFn });
  const { server, base } = await listen(app);
  try {
    const createRes = await fetch(`${base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId: 'ada-lovelace', jobDescription: 'x' }),
    });
    const job = await createRes.json();

    const delRes = await fetch(`${base}/api/jobs/${job.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 204);

    const listRes = await fetch(`${base}/api/jobs?personId=ada-lovelace`);
    assert.deepEqual(await listRes.json(), []);
  } finally {
    server.close();
  }
});

async function send(url, method, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

test('skills API lists built-ins first and round-trips a custom skill', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    const created = await send(`${base}/api/skills`, 'POST', { name: ' Nurse ', content: 'Licenses first' });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, 'Nurse');
    const url = `${base}/api/skills/${created.body.id}`;

    const list = await send(`${base}/api/skills`, 'GET');
    assert.deepEqual(list.body.map((s) => [s.name, s.builtIn]), [
      ['Software engineering', true], ['General (any job)', true], ['Nurse', false],
    ]);

    assert.equal((await send(url, 'PUT', { name: 'ICU nurse', content: 'ICU first' })).status, 200);
    assert.deepEqual((await send(url, 'GET')).body, { id: created.body.id, name: 'ICU nurse', content: 'ICU first', builtIn: false });

    assert.equal((await send(url, 'DELETE')).status, 204);
    assert.equal((await send(url, 'GET')).status, 404);
    assert.equal((await send(url, 'PUT', { name: 'x', content: 'y' })).status, 404);
  } finally {
    server.close();
  }
});

test('skills API rejects blank fields and cannot change a built-in', async () => {
  const { app } = makeApp();
  const { server, base } = await listen(app);
  try {
    assert.equal((await send(`${base}/api/skills`, 'POST', { name: 'Nurse', content: '  ' })).status, 400);
    assert.equal((await send(`${base}/api/skills/general`, 'PUT', { name: 'x', content: 'y' })).status, 404);
    await send(`${base}/api/skills/general`, 'DELETE');
    assert.equal((await send(`${base}/api/skills/general`, 'GET')).body.content, 'TEST GENERAL RULES');
  } finally {
    server.close();
  }
});

test('POST /api/tailor uses the chosen skill on top of the core rules', async () => {
  const systems = [];
  const tailorFn = async ({ messages }) => {
    systems.push(messages[0].content);
    return '## RESUME\n# Ada\n\n## MATCH_REPORT\n- ✅ Care — yes';
  };
  const { app } = makeApp({ tailorFn });
  const { server, base } = await listen(app);
  try {
    await send(`${base}/api/people`, 'POST', { name: 'Ada' });
    const { body: skill } = await send(`${base}/api/skills`, 'POST', { name: 'Nurse', content: 'Licenses first' });
    const tailor = (skillId) => send(`${base}/api/tailor`, 'POST', { personId: 'ada', jobDescription: 'Ward', skillId });

    // The browser sends the id as a string, straight from the <select>.
    assert.equal((await tailor(String(skill.id))).status, 200);
    assert.match(systems[0], /^TEST CORE RULES[\s\S]*Nurse[\s\S]*Licenses first/);
    assert.ok(!systems[0].includes('TEST SKILL RULES'));

    await tailor('general');
    assert.match(systems[1], /^TEST CORE RULES[\s\S]*TEST GENERAL RULES/);

    await tailor('software');
    assert.equal(systems[2], 'TEST SKILL RULES');

    assert.equal((await tailor('999')).status, 404);
    assert.equal(systems.length, 3, 'an unknown skill must not fall back to another one');
  } finally {
    server.close();
  }
});

test('POST /api/skills/generate drafts and revises without saving', async () => {
  const calls = [];
  const skillBuildFn = async ({ messages }) => {
    calls.push(messages);
    return '## SKILL_NAME\nNurse\n\n## SKILL_CONTENT\n## Sections\n- Licenses first';
  };
  const { app } = makeApp({ skillBuildFn });
  const { server, base } = await listen(app);
  try {
    const url = `${base}/api/skills/generate`;
    const draft = await send(url, 'POST', { request: 'nurse jobs' });
    assert.deepEqual(draft.body, { name: 'Nurse', content: '## Sections\n- Licenses first' });
    assert.equal(calls[0][0].content, 'TEST BUILDER RULES');
    assert.ok(!calls[0][1].content.includes('CURRENT SKILL'));

    await send(url, 'POST', { request: 'one page', current: draft.body });
    assert.match(calls[1][1].content, /CURRENT SKILL[\s\S]*Licenses first[\s\S]*REQUESTED CHANGE:\none page/);

    assert.equal((await send(url, 'POST', { request: ' ' })).status, 400);
    assert.equal((await send(`${base}/api/skills`, 'GET')).body.length, 2);
  } finally {
    server.close();
  }
});

test('POST /api/skills/generate returns 502 when the model reply is unusable', async () => {
  const { app } = makeApp({ skillBuildFn: async () => 'Sure! What kind of nurse?' });
  const { server, base } = await listen(app);
  try {
    const res = await send(`${base}/api/skills/generate`, 'POST', { request: 'nurse' });
    assert.equal(res.status, 502);
    assert.match(res.body.error, /missing ## SKILL_NAME/);
  } finally {
    server.close();
  }
});

const extractedJob = async () => '{"jobTitle": "Nurse", "company": "Acme", "briefDesc": "", "salary": ""}';

test('POST /api/cover-letter sends the CV, job, resume and notes, and returns the letter', async () => {
  let sent;
  const coverLetterFn = async ({ messages }) => {
    sent = messages;
    return '## COVER_LETTER\nAda\n\nDear Hiring Manager,\n\nHello.\n\nSincerely,\nAda';
  };
  const { app } = makeApp({ coverLetterFn });
  const { server, base } = await listen(app);
  try {
    await send(`${base}/api/people`, 'POST', { name: 'Ada', skills: ['Triage'] });
    const res = await send(`${base}/api/cover-letter`, 'POST', {
      personId: 'ada', jobDescription: 'Ward nurse', resume: '# Ada resume', notes: 'Referred by Bo', date: 'January 5, 2027',
    });
    assert.equal(res.status, 200);
    assert.match(res.body.coverLetter, /^Ada\n[\s\S]*Sincerely,\nAda$/);
    assert.equal(sent[0].content, 'TEST LETTER RULES');
    for (const part of ['Triage', 'Ward nurse', '# Ada resume', 'Referred by Bo', 'January 5, 2027']) {
      assert.ok(sent[1].content.includes(part), part);
    }
    assert.equal((await send(`${base}/api/cover-letter`, 'POST', { personId: 'nobody', jobDescription: 'x' })).status, 404);
  } finally {
    server.close();
  }
});

test('POST /api/jobs keeps the documents, sets a follow-up date, and recognizes the same post without a link', async () => {
  const { app } = makeApp({ jobExtractFn: extractedJob });
  const { server, base } = await listen(app);
  try {
    const body = { personId: 'ada', jobDescription: 'Ward nurse', resume: '# Ada', coverLetter: 'Dear', dateApplied: '2026-12-28' };
    const first = await send(`${base}/api/jobs`, 'POST', body);
    assert.equal(first.status, 201);
    assert.equal(first.body.dateApplied, '2026-12-28');
    assert.equal(first.body.followUpDate, '2027-01-04');
    assert.equal(first.body.resume, '# Ada');
    assert.equal(first.body.coverLetter, 'Dear');
    assert.equal(first.body.jobDescription, 'Ward nurse');

    const again = await send(`${base}/api/jobs`, 'POST', { ...body, resume: '# Changed' });
    assert.equal(again.body.alreadySaved, true);
    assert.equal(again.body.resume, '# Ada', 'saved documents are only replaced on request');

    const cleared = await send(`${base}/api/jobs/${first.body.id}`, 'PUT', { followUpDate: null, notes: 'Call Bo' });
    assert.equal(cleared.body.followUpDate, null);
    assert.equal(cleared.body.notes, 'Call Bo');
    assert.equal(cleared.body.resume, '# Ada');
  } finally {
    server.close();
  }
});

test('the AI in use can be switched to 9router, and nothing falls back silently', async () => {
  const calls = [];
  const gateway = {
    start: async () => {},
    status: async () => ({ running: true, port: 1, password: 'p', connections: 1 }),
    connection: async () => ({ apiKey: 'local-key', baseUrl: 'http://gw/v1' }),
  };
  const testFn = async ({ messages, ...ai }) => { calls.push(ai); return 'ready'; };
  const { app } = makeApp({ gateway, testFn, apiKey: undefined });
  const { server, base } = await listen(app);
  try {
    assert.deepEqual((({ source, model, envAvailable }) => ({ source, model, envAvailable }))((await send(`${base}/api/ai`, 'GET')).body), {
      source: 'gateway', model: null, envAvailable: false,
    });
    const unset = await send(`${base}/api/ai/test`, 'POST');
    assert.equal(unset.status, 502);
    assert.match(unset.body.error, /Open Settings/);

    assert.equal((await send(`${base}/api/ai`, 'PUT', { source: 'gateway', model: 'cc/claude-opus-5-5' })).status, 400);
    assert.equal((await send(`${base}/api/ai`, 'PUT', { source: 'gateway', model: 'gemini/pro' })).status, 200);
    assert.equal((await send(`${base}/api/ai/test`, 'POST')).status, 200);
    assert.deepEqual(calls, [{ apiKey: 'local-key', baseUrl: 'http://gw/v1', model: 'gemini/pro' }]);
  } finally {
    server.close();
  }
});

test('GET /api/ai/models hides the unusable catalog until an account is connected', async () => {
  let connections = 0;
  const gateway = { status: async () => ({ connections }), connection: async () => ({ apiKey: 'k', baseUrl: 'b' }) };
  const { app } = makeApp({ gateway, listModelsFn: async () => ['gemini/pro'] });
  const { server, base } = await listen(app);
  try {
    assert.deepEqual((await send(`${base}/api/ai/models?source=gateway`, 'GET')).body, []);
    connections = 1;
    assert.deepEqual((await send(`${base}/api/ai/models?source=gateway`, 'GET')).body, ['gemini/pro']);
  } finally {
    server.close();
  }
});

test('a backup restores everything, and a bad one changes nothing', async () => {
  const { app } = makeApp({ jobExtractFn: extractedJob });
  const { server, base } = await listen(app);
  try {
    await send(`${base}/api/people`, 'POST', { name: 'Ada' });
    await send(`${base}/api/jobs`, 'POST', { personId: 'ada', jobDescription: 'x', resume: '# Ada' });
    await send(`${base}/api/skills`, 'POST', { name: 'Nurse', content: 'c' });
    const { body: backup } = await send(`${base}/api/backup`, 'GET');

    await send(`${base}/api/cv/ada`, 'DELETE');
    assert.deepEqual((await send(`${base}/api/jobs?personId=ada`, 'GET')).body, [], 'jobs go with the person');

    assert.deepEqual((await send(`${base}/api/restore`, 'POST', backup)).body, { people: 1, jobs: 1, skills: 1 });
    assert.equal((await send(`${base}/api/jobs?personId=ada`, 'GET')).body[0].resume, '# Ada');

    assert.equal((await send(`${base}/api/restore`, 'POST', { people: [] })).status, 400);
    assert.equal((await send(`${base}/api/restore`, 'POST', { ...backup, jobs: [{ id: 1 }] })).status, 400);
    assert.equal((await send(`${base}/api/people`, 'GET')).body.length, 1);
    assert.equal((await send(`${base}/api/jobs?personId=ada`, 'GET')).body.length, 1);
  } finally {
    server.close();
  }
});

test('a person can use their own API key, which is never sent back', async () => {
  const calls = [];
  const testFn = async ({ messages, ...ai }) => { calls.push(ai); return 'ready'; };
  const { app } = makeApp({ testFn, apiKey: undefined });
  const { server, base } = await listen(app);
  try {
    assert.equal((await send(`${base}/api/ai/key`, 'PUT', { provider: 'constructor', apiKey: 'secret-key-1234' })).status, 400);
    assert.equal((await send(`${base}/api/ai/key`, 'PUT', { provider: 'gemini', apiKey: ' secret-key-1234 ' })).status, 200);
    await send(`${base}/api/ai`, 'PUT', { source: 'key', model: 'gemini-pro' });
    assert.equal((await send(`${base}/api/ai/test`, 'POST')).status, 200);
    assert.deepEqual(calls, [{ apiKey: 'secret-key-1234', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-pro' }]);

    const info = (await send(`${base}/api/ai`, 'GET')).body;
    assert.deepEqual(info.key, { provider: 'gemini', ending: '1234' });
    const backup = (await send(`${base}/api/backup`, 'GET')).body;
    assert.ok(!JSON.stringify([info, backup]).includes('secret-key'));

    await send(`${base}/api/ai/key`, 'DELETE');
    assert.equal((await send(`${base}/api/ai/test`, 'POST')).status, 502);
  } finally {
    server.close();
  }
});

test('drafts and defaults are kept, and a restored backup clears the drafts', async () => {
  const { app } = makeApp({});
  const { server, base } = await listen(app);
  try {
    assert.equal((await send(`${base}/api/drafts`, 'GET')).body.studio, null);
    assert.equal((await send(`${base}/api/drafts/studio`, 'PUT', { draft: { jobDescription: 'Nurse' } })).status, 204);
    assert.equal((await send(`${base}/api/drafts/aiKey`, 'PUT', { draft: {} })).status, 400);
    assert.deepEqual((await send(`${base}/api/drafts`, 'GET')).body.studio, { jobDescription: 'Nurse' });

    assert.deepEqual((await send(`${base}/api/defaults`, 'GET')).body, { personId: null, skillId: null });
    assert.equal((await send(`${base}/api/defaults`, 'PUT', { skillId: { odd: 1 } })).status, 400);
    await send(`${base}/api/defaults`, 'PUT', { personId: 'ada', skillId: 'software' });
    assert.deepEqual((await send(`${base}/api/defaults`, 'GET')).body, { personId: 'ada', skillId: 'software' });

    await send(`${base}/api/restore`, 'POST', (await send(`${base}/api/backup`, 'GET')).body);
    assert.equal((await send(`${base}/api/drafts`, 'GET')).body.studio, null);
  } finally {
    server.close();
  }
});

test('a deleted job can be brought back with everything in it, and jobs are listed by title', async () => {
  const { app } = makeApp({ jobExtractFn: async () => '{"jobTitle":"Ward Nurse","company":"Makati Med"}' });
  const { server, base } = await listen(app);
  try {
    const { id: personId } = (await send(`${base}/api/people`, 'POST', { name: 'Ada' })).body;
    const { alreadySaved, ...job } = (await send(`${base}/api/jobs`, 'POST', { personId, jobDescription: 'x', resume: '# Ada' })).body;
    await send(`${base}/api/jobs/${job.id}`, 'DELETE');
    const restored = await send(`${base}/api/jobs/restore`, 'POST', job);
    assert.equal(restored.status, 201);
    assert.deepEqual({ ...restored.body, id: job.id }, job);
    assert.deepEqual((await send(`${base}/api/jobs/titles`, 'GET')).body, [
      { id: restored.body.id, personId, jobTitle: 'Ward Nurse', company: 'Makati Med', status: 'Submitted' },
    ]);
    assert.equal((await send(`${base}/api/jobs/restore`, 'POST', { ...job, personId: 'nobody' })).status, 400);
  } finally {
    server.close();
  }
});

test('every page address serves the app', async () => {
  const { app } = makeApp({});
  const { server, base } = await listen(app);
  try {
    for (const page of ['people', 'skills', 'studio', 'jobs', 'settings']) {
      const res = await fetch(`${base}/${page}`);
      assert.equal(res.status, 200, page);
      assert.match(await res.text(), /id="tab-jobs"/);
    }
    for (const file of ['marked', 'sweetalert2']) assert.equal((await fetch(`${base}/vendor/${file}.js`)).status, 200, file);
    assert.equal((await fetch(`${base}/nowhere`)).status, 404);
  } finally {
    server.close();
  }
});

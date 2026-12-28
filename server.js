'use strict';
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const multer = require('multer');
const { slugify, listPeople, readCV, writeCV, deleteCV } = require('./lib/cvStore');
const { buildTailorMessages, parseTailorResponse } = require('./lib/promptBuilder');
const { tailorWithOpenRouter } = require('./lib/openrouterClient');
const { extractTextFromPdf, buildExtractMessages, parseExtractResponse } = require('./lib/extractCv');
const { renderDocxBuffer, renderLetterDocxBuffer } = require('./lib/exportDocx');
const { buildCoverLetterMessages, parseCoverLetterResponse } = require('./lib/coverLetter');
const { checkFacts } = require('./lib/factCheck');
const { exportBackup, restoreBackup } = require('./lib/backup');
const { getSetting, setSetting } = require('./lib/settingsStore');
const { KEY_PROVIDERS, listModels, isClaudeSubscriptionModel } = require('./lib/models');
const { createGateway } = require('./lib/gateway');
const { openAccounts } = require('./lib/accounts');
const { createAccountsApp, PAGE_PATHS } = require('./lib/accountsApp');
const { listJobs, listJobTitles, findSavedJob, createJob, updateJob, deleteJob, parseJobFields } = require('./lib/jobsStore');
const { getSkill, listSkills, createSkill, updateSkill, deleteSkill } = require('./lib/skillsStore');
const { composeSkillText, buildSkillMessages, parseSkillResponse } = require('./lib/skillBuilder');
const { openDb } = require('./lib/db');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value));

const FOLLOW_UP_DAYS = 7;
const AI_SOURCES = ['env', 'key', 'gateway'];
const DRAFT_NAMES = ['studio', 'studioPrevious', 'profile', 'skill'];

function createApp({
  db,
  skillPath,
  generalSkillPath,
  coreRulesPath,
  buildSkillPath,
  coverLetterPath,
  extractSkillPath,
  extractJobSkillPath,
  apiKey,
  model,
  baseUrl,
  tailorFn = tailorWithOpenRouter,
  extractFn = tailorWithOpenRouter,
  jobExtractFn = tailorWithOpenRouter,
  skillBuildFn = tailorWithOpenRouter,
  coverLetterFn = tailorWithOpenRouter,
  testFn = tailorWithOpenRouter,
  listModelsFn = listModels,
  gateway,
  pdfParseImpl,
}) {
  const app = express();
  app.use('/api/restore', express.json({ limit: '100mb' }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/vendor/marked.js', (req, res) => res.sendFile(require.resolve('marked/marked.min.js')));
  app.get('/vendor/sweetalert2.js', (req, res) => res.sendFile(require.resolve('sweetalert2/dist/sweetalert2.all.min.js')));
  // Every page is the same document; the browser shows the one in the address.
  app.get(PAGE_PATHS, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

  // Which AI to use: the key in .env, a key saved in Settings, or an account connected in 9router.
  function aiChoice() {
    const saved = getSetting(db, 'ai') || {};
    const source = saved.source || (apiKey ? 'env' : 'gateway');
    return { source, model: saved.model || (source === 'env' ? model : null) };
  }

  async function aiConnection(source) {
    if (source === 'env') {
      if (!apiKey) throw new Error('There is no API key in .env. Open Settings to connect an AI.');
      return { apiKey, baseUrl };
    }
    if (source === 'key') {
      const saved = getSetting(db, 'aiKey');
      if (!saved) throw new Error('No API key saved yet. Open Settings to add one.');
      return { apiKey: saved.apiKey, baseUrl: KEY_PROVIDERS[saved.provider].baseUrl };
    }
    if (!gateway) throw new Error('9router is not available.');
    return gateway.connection();
  }

  async function askAi(callFn, messages) {
    const choice = aiChoice();
    if (!choice.model) throw new Error('No AI is set up yet. Open Settings, connect your AI, and pick a model.');
    return callFn({ ...(await aiConnection(choice.source)), model: choice.model, messages });
  }

  // Prompt files are read per request, so edits apply without a restart.
  const builtInSkills = [
    { id: 'software', name: 'Software engineering', file: skillPath },
    { id: 'general', name: 'General (any job)', file: generalSkillPath },
  ];

  function findSkill(id) {
    const builtIn = builtInSkills.find((skill) => skill.id === id);
    if (builtIn) {
      return { id, name: builtIn.name, content: fs.readFileSync(builtIn.file, 'utf8'), builtIn: true };
    }
    return { ...getSkill(db, id), builtIn: false };
  }

  // The software skill file is already a complete prompt; every other skill
  // is guidance that runs on top of the core rules.
  function skillPrompt(id) {
    const skill = findSkill(id);
    if (skill.id === 'software') return skill.content;
    return composeSkillText({ ...skill, coreText: fs.readFileSync(coreRulesPath, 'utf8') });
  }

  function readSkillFields(body) {
    const { name, content } = body || {};
    if (typeof name !== 'string' || typeof content !== 'string' || !name.trim() || !content.trim()) {
      return null;
    }
    return { name: name.trim(), content: content.trim() };
  }

  app.get('/api/people', (req, res) => {
    res.json(listPeople(db));
  });

  app.post('/api/people', (req, res) => {
    const cv = req.body;
    if (!cv || !cv.name) {
      return res.status(400).json({ error: 'name is required' });
    }
    let id = slugify(cv.name);
    let suffix = 2;
    const idTaken = (candidate) => {
      try {
        readCV(db, candidate);
        return true;
      } catch {
        return false;
      }
    };
    while (idTaken(id)) {
      id = `${slugify(cv.name)}-${suffix}`;
      suffix += 1;
    }
    writeCV(db, id, cv);
    res.status(201).json({ ...cv, id });
  });

  app.get('/api/cv/:id', (req, res) => {
    try {
      res.json(readCV(db, req.params.id));
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  app.put('/api/cv/:id', (req, res) => {
    try {
      readCV(db, req.params.id);
    } catch (err) {
      return res.status(404).json({ error: err.message });
    }
    writeCV(db, req.params.id, req.body);
    res.json(req.body);
  });

  app.delete('/api/cv/:id', (req, res) => {
    deleteCV(db, req.params.id);
    res.status(204).end();
  });

  app.post('/api/tailor', async (req, res) => {
    const { personId, jobDescription, skillId = 'software' } = req.body || {};
    if (!personId || !jobDescription) {
      return res.status(400).json({ error: 'personId and jobDescription are required' });
    }

    let cv;
    let skillText;
    try {
      cv = readCV(db, personId);
      skillText = skillPrompt(skillId);
    } catch (err) {
      return res.status(404).json({ error: err.message });
    }

    const messages = buildTailorMessages({ skillText, cv, jobDescription });

    try {
      const raw = await askAi(tailorFn, messages);
      const parsed = parseTailorResponse(raw);
      res.json(parsed);
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/skills', (req, res) => {
    res.json([
      ...builtInSkills.map(({ id, name }) => ({ id, name, builtIn: true })),
      ...listSkills(db).map((skill) => ({ ...skill, builtIn: false })),
    ]);
  });

  app.get('/api/skills/:id', (req, res) => {
    try {
      res.json(findSkill(req.params.id));
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  app.post('/api/skills', (req, res) => {
    const fields = readSkillFields(req.body);
    if (!fields) {
      return res.status(400).json({ error: 'name and content are required' });
    }
    res.status(201).json({ ...createSkill(db, fields), builtIn: false });
  });

  // Drafts or revises a skill with AI. Nothing is saved until the user saves it.
  app.post('/api/skills/generate', async (req, res) => {
    const { request, current } = req.body || {};
    if (typeof request !== 'string' || !request.trim()) {
      return res.status(400).json({ error: 'request is required' });
    }

    try {
      const builderText = fs.readFileSync(buildSkillPath, 'utf8');
      const messages = buildSkillMessages({ builderText, request: request.trim(), current });
      const raw = await askAi(skillBuildFn, messages);
      res.json(parseSkillResponse(raw));
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.put('/api/skills/:id', (req, res) => {
    const fields = readSkillFields(req.body);
    if (!fields) {
      return res.status(400).json({ error: 'name and content are required' });
    }
    try {
      res.json({ ...updateSkill(db, req.params.id, fields), builtIn: false });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  app.delete('/api/skills/:id', (req, res) => {
    deleteSkill(db, req.params.id);
    res.status(204).end();
  });

  app.post('/api/extract-cv', upload.single('pdf'), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'pdf file is required (field name "pdf")' });
    }

    try {
      const resumeText = await extractTextFromPdf(req.file.buffer, pdfParseImpl);
      const skillText = fs.readFileSync(extractSkillPath, 'utf8');
      const messages = buildExtractMessages({ skillText, resumeText });
      const raw = await askAi(extractFn, messages);
      const cv = parseExtractResponse(raw);
      res.json(cv);
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.post('/api/cover-letter', async (req, res) => {
    const { personId, jobDescription, resume, notes, date } = req.body || {};
    if (!personId || !jobDescription) {
      return res.status(400).json({ error: 'personId and jobDescription are required' });
    }

    let cv;
    try {
      cv = readCV(db, personId);
    } catch (err) {
      return res.status(404).json({ error: err.message });
    }

    try {
      const promptText = fs.readFileSync(coverLetterPath, 'utf8');
      const messages = buildCoverLetterMessages({ promptText, cv, jobDescription, resume, notes, date: date || todayDate() });
      res.json({ coverLetter: parseCoverLetterResponse(await askAi(coverLetterFn, messages)) });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.post('/api/check', (req, res) => {
    const { personId, text, context } = req.body || {};
    if (!personId || !text) {
      return res.status(400).json({ error: 'personId and text are required' });
    }
    try {
      res.json({ findings: checkFacts({ text, context, cv: readCV(db, personId) }) });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  app.get('/api/ai', async (req, res) => {
    try {
      const savedKey = getSetting(db, 'aiKey');
      res.json({
        ...aiChoice(),
        envAvailable: Boolean(apiKey),
        // The key itself never leaves the server.
        key: savedKey ? { provider: savedKey.provider, ending: savedKey.apiKey.slice(-4) } : null,
        gateway: gateway ? await gateway.status() : null,
      });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.post('/api/ai/gateway', async (req, res) => {
    try {
      if (!gateway) throw new Error('9router is not available.');
      await gateway.start();
      res.json(await gateway.status());
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/ai/models', async (req, res) => {
    try {
      const source = AI_SOURCES.includes(req.query.source) ? req.query.source : 'gateway';
      const connection = await aiConnection(source);
      // With nothing connected, 9router lists its whole catalog, none of it usable.
      if (source === 'gateway' && (await gateway.status()).connections === 0) return res.json([]);
      res.json(await listModelsFn(connection));
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.put('/api/ai', (req, res) => {
    const { source, model: chosen } = req.body || {};
    if (!AI_SOURCES.includes(source) || typeof chosen !== 'string' || !chosen.trim()) {
      return res.status(400).json({ error: 'source and model are required' });
    }
    if (isClaudeSubscriptionModel(chosen.trim())) {
      return res.status(400).json({ error: 'Claude subscription logins can’t be used in other apps. Use an Anthropic API key or OpenRouter for Claude.' });
    }
    setSetting(db, 'ai', { source, model: chosen.trim() });
    res.json(aiChoice());
  });

  app.put('/api/ai/key', (req, res) => {
    const { provider, apiKey: newKey } = req.body || {};
    if (!Object.hasOwn(KEY_PROVIDERS, provider) || typeof newKey !== 'string' || !/^[\x21-\x7e]{10,500}$/.test(newKey.trim())) {
      return res.status(400).json({ error: 'Pick a service and paste its API key.' });
    }
    setSetting(db, 'aiKey', { provider, apiKey: newKey.trim() });
    // A model from the previous service won't exist on the new one.
    if (aiChoice().source === 'key') setSetting(db, 'ai', { source: 'key', model: null });
    res.json({ ok: true });
  });

  app.delete('/api/ai/key', (req, res) => {
    setSetting(db, 'aiKey', null);
    if (aiChoice().source === 'key') setSetting(db, 'ai', null);
    res.status(204).end();
  });

  app.post('/api/ai/test', async (req, res) => {
    try {
      const reply = await askAi(testFn, [{ role: 'user', content: 'Reply with the single word: ready' }]);
      res.json({ reply: reply.slice(0, 200) });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/backup', (req, res) => {
    res.set('Content-Disposition', `attachment; filename="tailor-backup-${todayDate()}.json"`);
    res.json(exportBackup(db));
  });

  app.post('/api/restore', (req, res) => {
    try {
      const restored = restoreBackup(db, req.body);
      // Unfinished work belongs to the people and jobs that were just replaced.
      for (const name of DRAFT_NAMES) setSetting(db, `draft.${name}`, null);
      res.json(restored);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Unfinished work, so a refresh or another device can pick it up again.
  app.get('/api/drafts', (req, res) => {
    res.json(Object.fromEntries(DRAFT_NAMES.map((name) => [name, getSetting(db, `draft.${name}`)])));
  });

  app.put('/api/drafts/:name', (req, res) => {
    const { draft } = req.body || {};
    if (!DRAFT_NAMES.includes(req.params.name) || typeof draft !== 'object') {
      return res.status(400).json({ error: 'That is not a draft.' });
    }
    setSetting(db, `draft.${req.params.name}`, draft);
    res.status(204).end();
  });

  // The person and resume skill a new application starts with.
  app.get('/api/defaults', (req, res) => {
    res.json(getSetting(db, 'defaults') || { personId: null, skillId: null });
  });

  app.put('/api/defaults', (req, res) => {
    const { personId = null, skillId = null } = req.body || {};
    if ([personId, skillId].some((id) => id !== null && typeof id !== 'string')) {
      return res.status(400).json({ error: 'Pick a person and a resume skill from the lists.' });
    }
    setSetting(db, 'defaults', { personId, skillId });
    res.json({ personId, skillId });
  });

  app.post('/api/export-docx', async (req, res) => {
    const { resume, coverLetter } = req.body || {};
    if (!resume && !coverLetter) {
      return res.status(400).json({ error: 'resume or coverLetter is required' });
    }

    try {
      const buffer = await (coverLetter ? renderLetterDocxBuffer(coverLetter) : renderDocxBuffer(resume));
      res.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': 'attachment; filename="resume.docx"',
      });
      res.send(buffer);
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/jobs', (req, res) => {
    const { personId } = req.query;
    if (!personId) {
      return res.status(400).json({ error: 'personId is required' });
    }
    res.json(listJobs(db, personId));
  });

  app.get('/api/jobs/titles', (req, res) => res.json(listJobTitles(db)));

  // Undoes a delete: the browser sends back the job it just deleted.
  app.post('/api/jobs/restore', (req, res) => {
    const job = req.body || {};
    if (!listPeople(db).some((person) => person.id === job.personId)) {
      return res.status(400).json({ error: 'This job’s person no longer exists.' });
    }
    try {
      res.status(201).json(createJob(db, job));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/jobs', async (req, res) => {
    const { personId, jobDescription, link, resume, coverLetter, dateApplied } = req.body || {};
    if (!personId || !jobDescription) {
      return res.status(400).json({ error: 'personId and jobDescription are required' });
    }

    const existing = findSavedJob(db, personId, { link, jobDescription });
    if (existing) {
      return res.status(200).json({ ...existing, alreadySaved: true });
    }

    const extractJobSkillText = fs.readFileSync(extractJobSkillPath, 'utf8');
    const messages = [
      { role: 'system', content: extractJobSkillText },
      { role: 'user', content: `JOB POSTING TEXT:\n\n${jobDescription}` },
    ];

    try {
      const raw = await askAi(jobExtractFn, messages);
      const fields = parseJobFields(raw);
      // The browser sends its own date; the server's clock may be in another time zone.
      const applied = isIsoDate(dateApplied) ? dateApplied : todayDate();
      const job = createJob(db, {
        personId,
        dateApplied: applied,
        followUpDate: addDays(applied, FOLLOW_UP_DAYS),
        jobTitle: fields.jobTitle || '',
        briefDesc: fields.briefDesc || '',
        company: fields.company || '',
        salary: fields.salary || '',
        status: 'Submitted',
        link: link || '',
        jobDescription,
        resume,
        coverLetter,
      });
      res.status(201).json({ ...job, alreadySaved: false });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.put('/api/jobs/:id', (req, res) => {
    try {
      const job = updateJob(db, Number(req.params.id), req.body || {});
      res.json(job);
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  app.delete('/api/jobs/:id', (req, res) => {
    deleteJob(db, Number(req.params.id));
    res.status(204).end();
  });

  return app;
}

module.exports = { createApp };

if (require.main === module) {
  require('dotenv').config();
  // Local-only unless HOST says otherwise: the app holds personal data.
  const host = process.env.HOST || '127.0.0.1';
  // New data files are readable only by the user running the app.
  process.umask(0o077);
  const dataDir = path.join(__dirname, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const prompt = (name) => path.join(__dirname, 'prompts', name);
  const gateways = [];
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(0));
  process.once('exit', () => gateways.forEach((gateway) => gateway.stop()));

  // The first account keeps the data from before accounts existed, and is the only one
  // that can use the API key in .env, since that key belongs to whoever runs the app.
  const createWorkspace = ({ id }) => {
    const isOwner = id === 1;
    const accountDir = isOwner ? dataDir : path.join(dataDir, 'accounts', String(id));
    fs.mkdirSync(accountDir, { recursive: true, mode: 0o700 });
    const gateway = createGateway({
      dataDir: accountDir,
      host,
      port: (Number(process.env.NINEROUTER_PORT) || 20129) + id - 1,
    });
    gateways.push(gateway);
    // The placeholder from an old .env.example is not a real key.
    const envKey = process.env.OPENROUTER_API_KEY === 'sk-or-...' ? undefined : process.env.OPENROUTER_API_KEY;
    return createApp({
      db: openDb(path.join(accountDir, 'resume-tailor.db')),
      gateway,
      skillPath: prompt('SKILL.md'),
      generalSkillPath: prompt('GENERAL.md'),
      coreRulesPath: prompt('CORE.md'),
      buildSkillPath: prompt('BUILD_SKILL.md'),
      coverLetterPath: prompt('COVER_LETTER.md'),
      extractSkillPath: prompt('EXTRACT.md'),
      extractJobSkillPath: prompt('EXTRACT_JOB.md'),
      apiKey: isOwner ? envKey : undefined,
      model: process.env.OPENROUTER_MODEL || 'anthropic/claude-sonnet-5',
      baseUrl: process.env.OPENROUTER_BASE_URL || undefined,
    });
  };

  const app = createAccountsApp({
    accounts: openAccounts(path.join(dataDir, 'accounts.db')),
    createWorkspace,
    signupCode: process.env.SIGNUP_CODE,
  });
  const port = process.env.PORT || 3000;
  app.listen(port, host, () => console.log(`Resume Tailor running at http://localhost:${port}`));
}

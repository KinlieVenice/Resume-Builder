# Resume Tailor

Tailors a master CV (yours or a friend's) to a pasted job description using Claude via OpenRouter, without inventing content. Shows a compatibility checklist with a computed match %.

Data (people, master CVs, job applications) is stored in `data/resume-tailor.db` (SQLite, via Node's built-in `node:sqlite` — no separate database install needed).

## Setup

1. `npm install`
2. `cp .env.example .env` and fill in `OPENROUTER_API_KEY` — either:
   - an OpenRouter key from https://openrouter.ai/keys, or
   - a key from a local gateway like [9router](https://github.com/decolua/9router), which connects to Claude, GPT, OpenCode, etc. Set `OPENROUTER_BASE_URL` in `.env` to that gateway's local URL (e.g. `http://localhost:20128/v1`) and `OPENROUTER_MODEL` to whatever model slug it exposes.
3. `npm start`
4. Open http://localhost:3000

## Usage

1. **People tab** — add a person two ways:
   - **Upload PDF** — pick an existing resume PDF and it extracts into the JSON editor for you to review (never auto-saved).
   - **+ Add person** — paste their full master CV as JSON by hand (name, contact, summary, skills, experience, projects, education).

   Either way, review/edit the JSON then click Save. Add as many people as you want — not limited to any fixed number.
2. **Resume skills tab** — a resume skill is the set of criteria the AI follows when writing a resume (sections, emphasis, tone, length). Two are built in: **Software engineering** and **General (any job)**. To add your own:
   - click **+ New skill** and write the criteria yourself, or
   - describe the job (or paste a job post) and click **Draft with AI**, then edit it by hand or ask the AI for changes. Nothing is saved until you click Save skill.
   - To customize a built-in, open it and click **Make an editable copy**.
3. **Resume studio tab** — pick a person and a resume skill, paste a job description, click Tailor my resume. The skill you pick is remembered for that person in your browser, so later job descriptions reuse it.
4. Review/edit the generated resume in the textarea — it's built only from facts in that person's master CV, whichever skill you use.
5. Check the Compatibility panel for the match % and which requirements were and weren't found in the master CV.
6. Click "Export as PDF" to save the final resume via your browser's print dialog, or "Save as Word" for a `.docx`.
7. Click "Save job" to add the posting to the **Job tracker tab**. AI fills in Job Title, Company, Brief Desc, and Salary (left blank if the posting doesn't state it) — Date Applied and Status ("Submitted") are set automatically. Rows can be edited and deleted.

## Prompts

Files in `prompts/` are read on every request, so edits apply without a restart:

- `SKILL.md` — the built-in Software engineering skill, a complete prompt on its own
- `GENERAL.md` — the built-in General skill
- `CORE.md` — rules added in front of every skill except Software engineering: no invented facts, plus the output format the app needs. Users can't change these from the UI.
- `BUILD_SKILL.md` — how the AI drafts and revises skills

## Tests

`npm test`

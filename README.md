# Resume Tailor

Tailors a master CV (yours or a friend's) to a pasted job description using Claude via OpenRouter, without inventing content. Shows a compatibility checklist with a computed match %.

Data (people, master CVs, job applications) is stored in `data/resume-tailor.db` (SQLite, via Node's built-in `node:sqlite` — no separate database install needed). 9router keeps its own data, including AI logins, in `data/9router/`.

## Setup

Needs Node.js 22.13 or newer.

1. `npm install`
2. `npm start`
3. Open http://localhost:3000, create your account, go to **Settings**, and connect an AI:
   - **My own AI account (9router)** — click Start 9router, sign in to its dashboard with the password shown, and connect a provider. Then pick a model and click Save and test. [9router](https://github.com/decolua/9router) is installed with the app and runs only while the app runs.
   - **An API key** — paste a key from OpenRouter, OpenAI, Google Gemini or Groq.
   - **API key in .env** (first account only) — `cp .env.example .env`, fill in `OPENROUTER_API_KEY`, and restart. `OPENROUTER_BASE_URL` can point at any other OpenAI-compatible service.

Claude Pro and Max logins are left out of the model list, because [Anthropic doesn't allow them in other apps](https://code.claude.com/docs/en/legal-and-compliance). For Claude, use an Anthropic API key or OpenRouter.

### Docker

`docker compose up --build`, then open http://localhost:3000. Data is kept in `./data`, outside the container.

### Letting other people reach it

By default the app only accepts connections from your own computer. To open it up, set `HOST=0.0.0.0` and a `SIGNUP_CODE` in `.env`, create your own account first, and put HTTPS in front of it, because it holds personal data and passwords. People on other devices should connect their AI with an API key: the 9router dashboard runs on its own port and is meant for use on the same computer.

## Accounts

Everyone creates an account with a username and password. Each account has its own people, resume skills, jobs, backups and AI setup.

- The first account keeps any data from before accounts existed, and is the only one that can use the API key in `.env`.
- Account data is stored in `data/` for the first account and `data/accounts/<number>/` for the rest. It isn't encrypted, so whoever runs the app can read the files, including saved API keys.
- Forgotten password: `npm run reset-password -- <username>` prints a new one.

## Usage

1. **People tab** — add a person two ways:
   - **Upload PDF** — pick an existing resume PDF and it fills in the profile form for you to review (never auto-saved).
   - **+ Add person** — fill in the form, or switch to the JSON view to paste a full master CV.

   Either way, review it, then click Save profile. Add as many people as you want — not limited to any fixed number.
2. **Resume skills tab** — a resume skill is the set of criteria the AI follows when writing a resume (sections, emphasis, tone, length). Two are built in: **Software engineering** and **General (any job)**. To add your own:
   - click **+ New skill** and write the criteria yourself, or
   - describe the job (or paste a job post) and click **Draft with AI**, then edit it by hand or ask the AI for changes. Nothing is saved until you click Save skill.
   - To customize a built-in, open it and click **Make an editable copy**.
3. **Resume studio tab** — pick a person and a resume skill, paste a job description, click Tailor my resume. The skill you pick is remembered for that person in your browser, so later job descriptions reuse it.
4. Review the generated resume. **Preview** shows it as it will print, and **Edit** shows the text. It's built only from facts in that person's master CV, whichever skill you use.
5. Check the Compatibility panel for the match % and which requirements were and weren't found in the master CV.
6. Look at the warnings under the resume. They list numbers, dates, skills and names that aren't in the profile. It's a text comparison and can miss things, so always read the resume yourself.
7. **Cover letter** — add anything only you know (why this job, who referred you), then click Write my cover letter. It uses the profile, the job post and the resume on screen, and gets the same check.
8. Export either one as PDF or Word.
9. Click **Save job** to keep the job post, resume and letter in the **Job tracker tab**. AI fills in Job Title, Company, Brief Desc, and Salary. Open a job to see what you sent, add notes, and change any detail; changes save as you type. Switch to **Board** to drag jobs between stages. Deleting a job can be undone for 10 seconds. A follow-up is suggested 7 days after applying.
10. **Settings → Your data** — download a backup of all people, resume skills and jobs, or restore one.

Unfinished work is kept as a draft, so a refresh or a closed tab doesn't lose it. **New application** clears the studio, and **Reopen last** brings the previous one back.

**Settings → Your defaults** sets the person and resume skill that new applications start with.

### Keyboard shortcuts

On a Mac, use Cmd instead of Ctrl.

| Keys | What it does |
|---|---|
| Ctrl+K | Search and jump to any person, job, skill or page |
| Ctrl+S | Save what you're editing |
| Ctrl+Enter | Create the resume, letter or skill you're describing |
| Ctrl+P | Print the resume or letter on screen |
| `/` | Search your jobs |
| Esc | Close the open job or window |
| `?` | Show the shortcuts |

### On a phone

Open the app's address in the phone's browser, then choose **Add to Home Screen** (or **Install app**). This needs the app to be reachable from the phone over HTTPS; see [Letting other people reach it](#letting-other-people-reach-it).

## Browser extension

Highlight a job post on any page, right-click, and choose **Tailor → Create resume**, **Create cover letter** or **Create both**. The studio opens in a new tab with the job post and its link filled in, and starts writing with the person and resume skill from **Settings → Your defaults**.

To add it to Chrome, Edge or Brave on a computer:

1. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick this project's `extension/` folder.
3. If the app doesn't run at `http://localhost:3000`, open the extension's **Details → Extension options** and set its address.

It reads only the text you highlight, and only when you pick one of its menu items.

## Prompts

Files in `prompts/` are read on every request, so edits apply without a restart:

- `SKILL.md` — the built-in Software engineering skill, a complete prompt on its own
- `GENERAL.md` — the built-in General skill
- `CORE.md` — rules added in front of every skill except Software engineering: no invented facts, plus the output format the app needs. Users can't change these from the UI.
- `COVER_LETTER.md` — how cover letters are written
- `BUILD_SKILL.md` — how the AI drafts and revises skills

## Tests

`npm test`

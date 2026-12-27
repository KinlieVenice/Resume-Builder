'use strict';

// Resumes and letters are edited as text, and shown the way they will print.

const DOCUMENT_VIEWS = {
  'resume-markdown': { letter: false, name: () => documentName('Resume', state.application) },
  'letter-text': { letter: true, name: () => documentName('Cover-Letter', state.application) },
  'job-resume': { letter: false, name: () => openJobName('Resume') },
  'job-letter': { letter: true, name: () => openJobName('Cover-Letter') },
};

for (const [id, view] of Object.entries(DOCUMENT_VIEWS)) {
  const toggle = document.createElement('div');
  toggle.className = 'view-toggle';
  toggle.setAttribute('role', 'group');
  toggle.setAttribute('aria-label', 'Document view');
  view.buttons = {};
  for (const mode of ['Preview', 'Edit']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = mode;
    button.addEventListener('click', () => {
      showDocument(id, mode);
      if (mode === 'Edit') el(id).focus();
    });
    view.buttons[mode] = button;
    toggle.append(button);
  }
  const frame = document.createElement('div');
  frame.className = 'paper-frame';
  view.page = document.createElement('div');
  view.page.className = `paper${view.letter ? ' letter' : ''}`;
  frame.append(view.page);
  view.frame = frame;
  el(id).before(toggle, frame);
  showDocument(id, 'Edit');
}

function showDocument(id, mode) {
  const { page, frame, buttons } = DOCUMENT_VIEWS[id];
  if (mode === 'Preview') page.innerHTML = renderMarkdown(el(id).value);
  frame.classList.toggle('hidden', mode !== 'Preview');
  el(id).classList.toggle('hidden', mode === 'Preview');
  for (const [name, button] of Object.entries(buttons)) button.setAttribute('aria-pressed', String(name === mode));
}

function setDocument(id, text) {
  el(id).value = text;
  showDocument(id, text ? 'Preview' : 'Edit');
}

let printRequested = false;

function preparePrint(markdown, isLetter) {
  document.body.classList.toggle('printing-document', Boolean(markdown));
  el('print-view').innerHTML = renderMarkdown(markdown);
  el('print-view').classList.toggle('letter', isLetter);
}

function printDocument(markdown, fileName, isLetter = false) {
  preparePrint(markdown, isLetter);
  // Browsers suggest the page title as the PDF's file name.
  const title = document.title;
  document.title = fileName;
  window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
  printRequested = true;
  window.print();
  printRequested = false;
}

// The document taking up the most of the screen.
function documentInView() {
  let best = null;
  for (const [id, view] of Object.entries(DOCUMENT_VIEWS)) {
    const box = el(id).closest('.document').getBoundingClientRect();
    const shown = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0);
    if (el(id).value.trim() && box.height && shown > (best ? best.shown : 0)) best = { id, view, shown };
  }
  return best;
}

function printDocumentInView() {
  const found = documentInView();
  if (found) printDocument(el(found.id).value, found.view.name(), found.view.letter);
  return Boolean(found);
}

// Printing from the browser's own menu gets the document too, not the app around it.
window.addEventListener('beforeprint', () => {
  if (printRequested) return;
  const found = documentInView();
  preparePrint(found ? el(found.id).value : '', Boolean(found && found.view.letter));
});

el('print-btn').addEventListener('click', () => printDocument(el('resume-markdown').value, documentName('Resume', state.application)));
el('letter-print-btn').addEventListener('click', () => printDocument(el('letter-text').value, documentName('Cover-Letter', state.application), true));

'use strict';

const DEFAULT_ADDRESS = 'http://localhost:3000';
const MENU = [
  { id: 'resume', title: 'Create resume', create: ['resume'] },
  { id: 'letter', title: 'Create cover letter', create: ['letter'] },
  { id: 'both', title: 'Create both', create: ['resume', 'letter'] },
];

async function appAddress() {
  const { address } = await chrome.storage.sync.get('address');
  return address || DEFAULT_ADDRESS;
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  for (const { id, title } of MENU) chrome.contextMenus.create({ id, title, contexts: ['selection'] });
});

// The text the menu passes along loses its line breaks, so read it from the page when allowed.
async function selectedText(info, tab) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [info.frameId || 0] },
      func: () => window.getSelection().toString(),
    });
    if (result && result.trim()) return result.trim();
  } catch {
    // Some pages, such as PDFs, don't allow it.
  }
  return info.selectionText.trim();
}

async function createFromSelection(info, tab) {
  const { create } = MENU.find((item) => item.id === info.menuItemId);
  const clip = { jobDescription: await selectedText(info, tab), link: info.pageUrl, create };
  const studio = await chrome.tabs.create({ url: `${await appAddress()}/studio`, index: tab.index + 1 });
  await chrome.storage.session.set({ [`clip-${studio.id}`]: clip });
  await deliverClip(studio.id);
}

const delivering = new Set();

// Hands the text to the studio once it has loaded, which may be after the person logs in.
async function deliverClip(tabId) {
  const key = `clip-${tabId}`;
  const { [key]: clip } = await chrome.storage.session.get(key);
  if (!clip || delivering.has(tabId)) return;
  delivering.add(tabId);
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status !== 'complete' || !(tab.url || '').startsWith(`${await appAddress()}/studio`)) return;
    await chrome.storage.session.remove(key);
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (received) => { window.receiveClip(received); },
      args: [clip],
    });
  } finally {
    delivering.delete(tabId);
  }
}

chrome.contextMenus.onClicked.addListener(createFromSelection);
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'complete') deliverClip(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(`clip-${tabId}`));
chrome.action.onClicked.addListener(async () => chrome.tabs.create({ url: await appAddress() }));

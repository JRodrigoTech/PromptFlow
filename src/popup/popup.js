import { DEFAULT_SETTINGS, MESSAGE_TYPES } from '../shared/constants.js';

const list = document.getElementById('list');
const openOptionsButton = document.getElementById('openOptions');

function sendRuntimeMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => resolve(response || { ok: false }));
  });
}

function previewText(shortcut) {
  const description = String(shortcut?.description || '').trim();
  const prompt = String(shortcut?.prompt || '').trim();
  return description || prompt;
}

function createShortcutRow(shortcut, prefix) {
  const row = document.createElement('article');
  row.className = 'shortcut-row';

  const chip = document.createElement('div');
  chip.className = 'chip';
  chip.textContent = `${prefix}${shortcut.key}`;

  const preview = document.createElement('span');
  preview.className = 'preview';
  preview.textContent = previewText(shortcut);

  row.append(chip, preview);
  return row;
}

function renderShortcuts(shortcuts, prefix) {
  list.replaceChildren();

  if (!shortcuts.length) {
    const empty = document.createElement('div');
    empty.className = 'shortcut-row';
    empty.textContent = 'You do not have any shortcuts yet. Click “Manage Prompts” to create your first one.';
    list.append(empty);
    return;
  }

  const rows = shortcuts.slice(0, 8).map((shortcut) => createShortcutRow(shortcut, prefix));
  list.append(...rows);
}

async function loadPopup() {
  const response = await sendRuntimeMessage({ type: MESSAGE_TYPES.getState });
  const shortcuts = response.ok ? response.shortcuts || [] : [];
  const prefix = response.ok ? response.settings?.prefix || DEFAULT_SETTINGS.prefix : DEFAULT_SETTINGS.prefix;
  renderShortcuts(shortcuts, prefix);
}

openOptionsButton.addEventListener('click', () => {
  if (chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
    return;
  }

  chrome.tabs.create({ url: chrome.runtime.getURL('src/options/options.html') });
});

loadPopup();

import { DEFAULT_SETTINGS, MESSAGE_TYPES } from '../shared/constants.js';
import {
  getShortcutTags,
  normalizeShortcutKeyForForm,
  normalizeTagKey,
  normalizeTags,
} from '../shared/normalizers.js';

const PROMPT_PREVIEW_LIMIT = 500;

const elements = {
  key: document.getElementById('shortcutKey'),
  description: document.getElementById('shortcutDescription'),
  tags: document.getElementById('shortcutTags'),
  prompt: document.getElementById('shortcutPrompt'),
  saveButton: document.getElementById('saveBtn'),
  resetButton: document.getElementById('resetBtn'),
  exportButton: document.getElementById('exportBtn'),
  importButton: document.getElementById('importBtn'),
  importMode: document.getElementById('importMode'),
  fileInput: document.getElementById('fileInput'),
  statusCard: document.getElementById('statusCard'),
  status: document.getElementById('status'),
  list: document.getElementById('shortcutList'),
  search: document.getElementById('searchInput'),
  tagCloud: document.getElementById('tagCloud'),
};

const state = {
  editingId: null,
  shortcuts: [],
  prefix: DEFAULT_SETTINGS.prefix,
  selectedTags: [],
};

function sendRuntimeMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => resolve(response || { ok: false }));
  });
}

function setStatus(message, isError = false) {
  const text = String(message || '').trim();
  elements.status.textContent = text;
  elements.status.className = `status ${isError ? 'error' : 'success'}`;
  elements.statusCard.classList.toggle('visible', Boolean(text));
}

function clearForm() {
  state.editingId = null;
  elements.key.value = '';
  elements.description.value = '';
  elements.tags.value = '';
  elements.prompt.value = '';
  elements.saveButton.textContent = 'Save';
}

function fillForm(shortcut) {
  state.editingId = shortcut.id;
  elements.key.value = shortcut.key || '';
  elements.description.value = shortcut.description || '';
  elements.tags.value = normalizeTags(shortcut.tags || []).join(', ');
  elements.prompt.value = shortcut.prompt || '';
  elements.saveButton.textContent = 'Update';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function shortcutTagKeys(shortcut) {
  return getShortcutTags(shortcut).map((tag) => normalizeTagKey(tag));
}

function shortcutMatchesSearch(shortcut, query) {
  if (!query) return true;

  return [shortcut.key, shortcut.description, shortcut.prompt, ...getShortcutTags(shortcut)]
    .map((value) => String(value || '').toLowerCase())
    .some((value) => value.includes(query));
}

function shortcutMatchesSelectedTags(shortcut) {
  const requiredTags = state.selectedTags.map((tag) => normalizeTagKey(tag)).filter(Boolean);
  if (!requiredTags.length) return true;

  const currentTags = shortcutTagKeys(shortcut);
  return requiredTags.every((tag) => currentTags.includes(tag));
}

function filteredShortcuts() {
  const query = String(elements.search.value || '').trim().toLowerCase();
  return state.shortcuts.filter((shortcut) => shortcutMatchesSearch(shortcut, query) && shortcutMatchesSelectedTags(shortcut));
}

function shortcutExists(key) {
  return state.shortcuts.some((shortcut) => shortcut.key === key);
}

function confirmShortcutOverwrite(key) {
  if (state.editingId || !shortcutExists(key)) return true;
  return window.confirm('A prompt with this shortcut already exists. Do you want to overwrite it?');
}

function syncSelectedTags() {
  const canonicalLabels = new Map();

  for (const shortcut of state.shortcuts) {
    for (const tag of getShortcutTags(shortcut)) {
      const key = normalizeTagKey(tag);
      if (key && !canonicalLabels.has(key)) canonicalLabels.set(key, tag);
    }
  }

  const seen = new Set();
  state.selectedTags = state.selectedTags
    .map((tag) => canonicalLabels.get(normalizeTagKey(tag)) || tag)
    .filter((tag) => {
      const key = normalizeTagKey(tag);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function availableTags(items) {
  const selected = new Set(state.selectedTags.map((tag) => normalizeTagKey(tag)));
  const byKey = new Map();

  for (const shortcut of items) {
    for (const tag of getShortcutTags(shortcut)) {
      const key = normalizeTagKey(tag);
      if (!key || selected.has(key) || byKey.has(key)) continue;
      byKey.set(key, tag);
    }
  }

  return [...byKey.entries()].sort((left, right) => left[0].localeCompare(right[0])).map(([, tag]) => tag);
}

function makeButton(label, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function renderTagCloud() {
  syncSelectedTags();

  const visibleShortcuts = filteredShortcuts();
  const tags = availableTags(visibleShortcuts);
  const query = String(elements.search.value || '').trim();

  elements.tagCloud.replaceChildren();

  if (!state.selectedTags.length && !tags.length) {
    const empty = document.createElement('div');
    empty.className = 'tag-cloud-empty';
    empty.textContent = query ? 'No matching tags for the current search.' : 'No tags yet.';
    elements.tagCloud.append(empty);
    return;
  }

  if (state.selectedTags.length) {
    const selectedRow = document.createElement('div');
    selectedRow.className = 'tag-cloud-row';

    for (const tag of state.selectedTags) {
      selectedRow.append(
        makeButton(`${tag} ×`, 'tag-filter active', () => {
          removeSelectedTag(tag);
        }),
      );
    }

    selectedRow.append(makeButton('Clear tag filters', 'tag-filter clear', clearSelectedTags));
    elements.tagCloud.append(selectedRow);
  }

  if (tags.length) {
    const optionsRow = document.createElement('div');
    optionsRow.className = 'tag-cloud-row';

    for (const tag of tags) {
      optionsRow.append(
        makeButton(tag, 'tag-filter', () => {
          addSelectedTag(tag);
        }),
      );
    }

    elements.tagCloud.append(optionsRow);
  }
}

function addSelectedTag(tag) {
  const key = normalizeTagKey(tag);
  if (!key || state.selectedTags.some((current) => normalizeTagKey(current) === key)) return;

  state.selectedTags = [...state.selectedTags, tag];
  renderTagCloud();
  renderList();
}

function removeSelectedTag(tag) {
  const key = normalizeTagKey(tag);
  if (!key) return;

  state.selectedTags = state.selectedTags.filter((current) => normalizeTagKey(current) !== key);
  renderTagCloud();
  renderList();
}

function clearSelectedTags() {
  if (!state.selectedTags.length) return;

  state.selectedTags = [];
  renderTagCloud();
  renderList();
}

function truncatePrompt(prompt) {
  const text = String(prompt || '');
  if (text.length <= PROMPT_PREVIEW_LIMIT) return { text, truncated: false };
  return { text: `${text.slice(0, PROMPT_PREVIEW_LIMIT)}...`, truncated: true };
}

function createContextBlock(label, contentNode) {
  const block = document.createElement('div');
  block.className = 'context';

  const title = document.createElement('div');
  title.className = 'muted';
  title.innerHTML = `<b>${label}</b>`;

  block.append(title, contentNode);
  return block;
}

function createShortcutCard(shortcut) {
  const card = document.createElement('article');
  card.className = 'shortcut-card';

  const header = document.createElement('div');
  header.className = 'shortcut-header';

  const meta = document.createElement('div');
  const chip = document.createElement('div');
  chip.className = 'chip';
  chip.textContent = `${state.prefix}${shortcut.key}`;

  const updated = document.createElement('div');
  updated.className = 'muted';
  updated.textContent = `Updated: ${new Date(shortcut.updatedAt || Date.now()).toLocaleString()}`;
  meta.append(chip, updated);

  const actions = document.createElement('div');
  actions.className = 'shortcut-actions';
  actions.append(
    makeButton('Edit', 'button button-secondary', () => fillForm(shortcut)),
    makeButton('Delete', 'button button-danger', () => {
      if (window.confirm('Delete this prompt? This action cannot be undone.')) {
        deleteShortcutById(shortcut.id);
      }
    }),
  );

  header.append(meta, actions);
  card.append(header);

  const description = String(shortcut.description || '').trim();
  if (description) {
    const descriptionNode = document.createElement('div');
    descriptionNode.className = 'description';
    descriptionNode.textContent = description;
    card.append(createContextBlock('Description', descriptionNode));
  }

  const tags = getShortcutTags(shortcut);
  if (tags.length) {
    const tagRow = document.createElement('div');
    tagRow.className = 'tag-row';

    for (const tag of tags) {
      const tagNode = document.createElement('span');
      tagNode.className = 'item-tag';
      tagNode.textContent = tag;
      tagRow.append(tagNode);
    }

    card.append(createContextBlock('Tags', tagRow));
  }

  const prompt = String(shortcut.prompt || '');
  const preview = truncatePrompt(prompt);
  const promptNode = document.createElement('div');
  promptNode.className = 'prompt';
  promptNode.dataset.expanded = 'false';
  promptNode.textContent = preview.text;

  const promptBlock = createContextBlock('Prompt', promptNode);
  if (preview.truncated) {
    const actionWrap = document.createElement('div');
    actionWrap.className = 'prompt-actions';
    const toggleButton = makeButton('View full prompt', 'link-button', () => {
      const expanded = promptNode.dataset.expanded === 'true';
      promptNode.dataset.expanded = expanded ? 'false' : 'true';
      promptNode.textContent = expanded ? preview.text : prompt;
      toggleButton.textContent = expanded ? 'View full prompt' : 'Show less';
    });
    actionWrap.append(toggleButton);
    promptBlock.append(actionWrap);
  }

  card.append(promptBlock);
  return card;
}

function renderList() {
  const items = filteredShortcuts();
  elements.list.replaceChildren();

  if (!items.length) {
    const card = document.createElement('div');
    card.className = 'shortcut-card';

    const message = document.createElement('div');
    message.className = 'muted';
    message.textContent = state.selectedTags.length
      ? `No prompts found for ${state.selectedTags.join(' + ')} with the current search.`
      : 'No results found.';

    card.append(message);
    elements.list.append(card);
    return;
  }

  elements.list.append(...items.map(createShortcutCard));
}

async function loadState() {
  const response = await sendRuntimeMessage({ type: MESSAGE_TYPES.getState });
  if (!response.ok) {
    setStatus(response.error || 'Could not read the current state.', true);
    return;
  }

  state.shortcuts = response.shortcuts || [];
  state.prefix = response.settings?.prefix || DEFAULT_SETTINGS.prefix;
  renderTagCloud();
  renderList();
}

async function saveShortcut() {
  const key = normalizeShortcutKeyForForm(elements.key.value);
  const description = String(elements.description.value || '').trim();
  const tags = normalizeTags(elements.tags.value);
  const prompt = String(elements.prompt.value || '').trim();

  if (!key) {
    setStatus('Please enter a shortcut.', true);
    return;
  }

  if (!prompt) {
    setStatus('Please enter a prompt.', true);
    return;
  }

  if (!confirmShortcutOverwrite(key)) return;

  const response = await sendRuntimeMessage({
    type: MESSAGE_TYPES.upsertShortcut,
    shortcut: {
      id: state.editingId,
      key,
      description,
      tags,
      prompt,
    },
  });

  if (!response.ok) {
    setStatus(response.error || 'Could not save the shortcut.', true);
    return;
  }

  state.shortcuts = response.shortcuts || [];
  renderTagCloud();
  renderList();
  clearForm();
  setStatus('Prompt saved successfully.');
}

async function deleteShortcutById(id) {
  const response = await sendRuntimeMessage({ type: MESSAGE_TYPES.deleteShortcut, id });
  if (!response.ok) {
    setStatus(response.error || 'Could not delete the prompt.', true);
    return;
  }

  state.shortcuts = response.shortcuts || [];
  if (state.editingId === id) clearForm();
  renderTagCloud();
  renderList();
  setStatus('Prompt deleted.');
}

async function exportShortcuts() {
  const response = await sendRuntimeMessage({ type: MESSAGE_TYPES.exportShortcuts });
  if (!response.ok) {
    setStatus(response.error || 'Could not export your prompts.', true);
    return;
  }

  const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `promptflow-prompts-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  setStatus('JSON exported successfully.');
}

async function importShortcutsFromFile(file) {
  const text = await file.text();
  let payload;

  try {
    payload = JSON.parse(text);
  } catch {
    setStatus('The selected file is not valid JSON.', true);
    return;
  }

  const response = await sendRuntimeMessage({
    type: MESSAGE_TYPES.importShortcuts,
    payload,
    mode: elements.importMode.value,
  });

  if (!response.ok) {
    setStatus(response.error || 'Could not import your prompts.', true);
    return;
  }

  state.shortcuts = response.shortcuts || [];
  clearForm();
  renderTagCloud();
  renderList();
  setStatus(`Import completed. Current total: ${state.shortcuts.length}.`);
}

elements.saveButton.addEventListener('click', saveShortcut);
elements.resetButton.addEventListener('click', () => {
  clearForm();
  setStatus('');
});
elements.exportButton.addEventListener('click', exportShortcuts);
elements.importButton.addEventListener('click', () => elements.fileInput.click());
elements.fileInput.addEventListener('change', async (event) => {
  const [file] = event.target.files || [];
  if (file) await importShortcutsFromFile(file);
  event.target.value = '';
});
elements.key.addEventListener('input', () => {
  const normalized = normalizeShortcutKeyForForm(elements.key.value);
  if (elements.key.value !== normalized) elements.key.value = normalized;
});
elements.tags.addEventListener('blur', () => {
  elements.tags.value = normalizeTags(elements.tags.value).join(', ');
});
elements.search.addEventListener('input', () => {
  renderTagCloud();
  renderList();
});

loadState();

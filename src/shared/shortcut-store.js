import {
  DEFAULT_SETTINGS,
  EXPORT_APP_NAME,
  EXPORT_SCHEMA_VERSION,
  IMPORT_MODES,
  STORAGE_KEYS,
} from './constants.js';
import { normalizeSettings, normalizeStorageShortcutKey, normalizeTags } from './normalizers.js';

export async function readPromptFlowState() {
  const stored = await chrome.storage.local.get([STORAGE_KEYS.shortcuts, STORAGE_KEYS.settings]);

  return {
    shortcuts: Array.isArray(stored[STORAGE_KEYS.shortcuts]) ? stored[STORAGE_KEYS.shortcuts] : [],
    settings: normalizeSettings(stored[STORAGE_KEYS.settings]),
  };
}

export async function ensurePromptFlowDefaults() {
  const { settings } = await readPromptFlowState();
  if (!settings.prefix) {
    await chrome.storage.local.set({
      [STORAGE_KEYS.settings]: {
        ...settings,
        prefix: DEFAULT_SETTINGS.prefix,
      },
    });
  }
}

function makeShortcutRecord(input) {
  const now = new Date().toISOString();

  return {
    id: String(input?.id || crypto.randomUUID()),
    key: normalizeStorageShortcutKey(input?.key),
    description: String(input?.description || ''),
    prompt: String(input?.prompt || ''),
    tags: normalizeTags(input?.tags),
    createdAt: String(input?.createdAt || now),
    updatedAt: String(input?.updatedAt || now),
  };
}

async function persistShortcuts(shortcuts) {
  await chrome.storage.local.set({ [STORAGE_KEYS.shortcuts]: shortcuts });
}

function sortByShortcutKey(shortcuts) {
  return shortcuts.sort((left, right) => String(left.key).localeCompare(String(right.key)));
}

export async function upsertShortcut(input) {
  const candidate = makeShortcutRecord(input);
  if (!candidate.key) throw new Error('The shortcut cannot be empty.');

  const { shortcuts } = await readPromptFlowState();
  const existingIndex = shortcuts.findIndex((item) => item.id === candidate.id || item.key === candidate.key);

  if (existingIndex === -1) {
    shortcuts.push(candidate);
  } else {
    const existing = shortcuts[existingIndex];
    shortcuts[existingIndex] = {
      ...existing,
      ...candidate,
      id: existing.id,
      createdAt: existing.createdAt || candidate.createdAt,
      updatedAt: new Date().toISOString(),
    };
  }

  sortByShortcutKey(shortcuts);
  await persistShortcuts(shortcuts);
  return shortcuts;
}

export async function deleteShortcut(id) {
  const { shortcuts } = await readPromptFlowState();
  const remaining = shortcuts.filter((shortcut) => shortcut.id !== id);
  await persistShortcuts(remaining);
  return remaining;
}

function readImportItems(payload) {
  if (Array.isArray(payload?.shortcuts)) return payload.shortcuts;
  if (Array.isArray(payload)) return payload;
  return [];
}

function normalizeImportMode(mode) {
  if (mode === 'merge') return IMPORT_MODES.mergeUpdate;
  if (mode === 'replace') return IMPORT_MODES.replaceAll;
  return mode || IMPORT_MODES.mergeUpdate;
}

export async function importShortcuts(payload, mode = IMPORT_MODES.mergeUpdate) {
  const incoming = readImportItems(payload)
    .map(makeShortcutRecord)
    .filter((shortcut) => shortcut.key && shortcut.prompt);

  if (!incoming.length) {
    throw new Error('The JSON file does not contain valid prompts.');
  }

  const importMode = normalizeImportMode(mode);
  let nextShortcuts;

  if (importMode === IMPORT_MODES.replaceAll) {
    nextShortcuts = incoming;
  } else {
    const { shortcuts } = await readPromptFlowState();
    const byKey = new Map(shortcuts.map((shortcut) => [shortcut.key, shortcut]));

    for (const imported of incoming) {
      const current = byKey.get(imported.key);

      if (importMode === IMPORT_MODES.addNew) {
        if (!current) byKey.set(imported.key, imported);
        continue;
      }

      byKey.set(
        imported.key,
        current
          ? {
              ...current,
              ...imported,
              id: current.id,
              createdAt: current.createdAt,
              updatedAt: new Date().toISOString(),
            }
          : imported,
      );
    }

    nextShortcuts = [...byKey.values()];
  }

  sortByShortcutKey(nextShortcuts);
  await persistShortcuts(nextShortcuts);
  return nextShortcuts;
}

export async function createExportPayload() {
  const { shortcuts, settings } = await readPromptFlowState();

  return {
    version: EXPORT_SCHEMA_VERSION,
    app: EXPORT_APP_NAME,
    exportedAt: new Date().toISOString(),
    settings,
    shortcuts,
  };
}

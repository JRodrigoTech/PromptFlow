import { DEFAULT_SETTINGS } from './constants.js';

export function normalizeStorageShortcutKey(value) {
  return String(value || '')
    .trim()
    .replace(/^\/\/+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-');
}

export function normalizeShortcutKeyForForm(value) {
  return String(value || '')
    .trim()
    .replace(/^\/\/+/, '')
    .replace(/\//g, '')
    .toLowerCase()
    .replace(/\s+/g, '-');
}

export function normalizeTagKey(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeTags(value) {
  const rawItems = Array.isArray(value) ? value : String(value || '').split(',');
  const seenKeys = new Set();
  const tags = [];

  for (const rawItem of rawItems) {
    const label = String(rawItem || '').trim().replace(/\s+/g, ' ');
    const key = normalizeTagKey(label);
    if (!key || seenKeys.has(key)) continue;

    seenKeys.add(key);
    tags.push(label);
  }

  return tags;
}

export function normalizeSettings(value) {
  if (!value || typeof value !== 'object') return { ...DEFAULT_SETTINGS };
  return value;
}

export function getShortcutTags(shortcut) {
  return normalizeTags(shortcut?.tags || []);
}

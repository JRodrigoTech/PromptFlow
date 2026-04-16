export const STORAGE_KEYS = Object.freeze({
  shortcuts: 'shortcuts',
  settings: 'settings',
});

export const DEFAULT_SETTINGS = Object.freeze({
  prefix: '//',
});

export const MESSAGE_TYPES = Object.freeze({
  installBridge: 'INSTALL_BRIDGE',
  getState: 'GET_STATE',
  upsertShortcut: 'UPSERT_SHORTCUT',
  deleteShortcut: 'DELETE_SHORTCUT',
  importShortcuts: 'IMPORT_SHORTCUTS',
  exportShortcuts: 'EXPORT_SHORTCUTS',
});

export const IMPORT_MODES = Object.freeze({
  mergeUpdate: 'merge_update',
  addNew: 'add_new',
  replaceAll: 'replace_all',
});

export const EXPORT_APP_NAME = 'PromptFlow';
export const EXPORT_SCHEMA_VERSION = 1;

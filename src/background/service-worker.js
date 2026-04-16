import { MESSAGE_TYPES } from '../shared/constants.js';
import {
  createExportPayload,
  deleteShortcut,
  ensurePromptFlowDefaults,
  importShortcuts,
  readPromptFlowState,
  upsertShortcut,
} from '../shared/shortcut-store.js';

chrome.runtime.onInstalled.addListener(() => {
  ensurePromptFlowDefaults().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  ensurePromptFlowDefaults().catch(() => {});
});

async function injectBridge(sender) {
  const tabId = sender?.tab?.id;
  if (!tabId) return { ok: false, error: 'No tabId' };

  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['src/page/editor-runtime.js'],
      world: 'MAIN',
    });
    return { ok: true };
  } catch (primaryError) {
    try {
      const target = { tabId };
      if (sender?.frameId != null) target.frameIds = [sender.frameId];

      await chrome.scripting.executeScript({
        target,
        files: ['src/page/editor-runtime.js'],
        world: 'MAIN',
      });
      return { ok: true };
    } catch (fallbackError) {
      return { ok: false, error: String(fallbackError || primaryError) };
    }
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  (async () => {
    switch (request?.type) {
      case MESSAGE_TYPES.installBridge:
        sendResponse(await injectBridge(sender));
        return;

      case MESSAGE_TYPES.getState:
        sendResponse({ ok: true, ...(await readPromptFlowState()) });
        return;

      case MESSAGE_TYPES.upsertShortcut:
        sendResponse({ ok: true, shortcuts: await upsertShortcut(request.shortcut || {}) });
        return;

      case MESSAGE_TYPES.deleteShortcut:
        sendResponse({ ok: true, shortcuts: await deleteShortcut(String(request.id || '')) });
        return;

      case MESSAGE_TYPES.importShortcuts:
        sendResponse({
          ok: true,
          shortcuts: await importShortcuts(request.payload, request.mode || 'merge_update'),
        });
        return;

      case MESSAGE_TYPES.exportShortcuts:
        sendResponse({ ok: true, data: await createExportPayload() });
        return;

      default:
        sendResponse({ ok: false, error: 'Unsupported message.' });
    }
  })().catch((error) => {
    sendResponse({ ok: false, error: String(error?.message || error) });
  });

  return true;
});

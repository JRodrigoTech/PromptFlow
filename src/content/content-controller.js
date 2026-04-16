(() => {
  const namespace = (globalThis.PromptFlowContent = globalThis.PromptFlowContent || {});

  class PromptFlowContentController {
    constructor() {
      this.shortcuts = [];
      this.prefix = namespace.DEFAULT_PREFIX;
      this.activeEditable = null;
      this.savedRange = null;
      this.startIndex = 0;
      this.cursorPosition = 0;
      this.currentQuery = '';
      this.selectedTagKeys = [];
      this.lastLocalRead = 0;
      this.isComposing = false;
      this.bridgeRequested = false;
      this.bridgeInstalled = false;
      this.boundGlobalListeners = false;
      this.observedShadowRoots = new WeakSet();
      this.suppressEnterKeyupUntil = 0;
      this.commitCooldownUntil = 0;
      this.justInsertedUntil = 0;

      this.overlay = new namespace.SuggestionOverlay(this);
      this.inserter = new namespace.PromptInserter(this);
      this.init();
    }

    async init() {
      await this.readLocalState();
      this.bindDocumentEvents();
      this.observeShadowRoots();
      this.requestBridgeInstall();
      window.addEventListener('localprompts:bridge', (event) => this.handleBridgeContext(event), true);
    }

    async readLocalState() {
      try {
        const data = await chrome.storage.local.get(['shortcuts', 'settings']);
        this.shortcuts = Array.isArray(data.shortcuts) ? data.shortcuts : [];
        if (data.settings?.prefix) this.prefix = data.settings.prefix;
      } catch {
        this.shortcuts = [];
      }
    }

    async refreshLocalStateIfNeeded() {
      const now = Date.now();
      if (now - this.lastLocalRead < namespace.LOCAL_REFRESH_INTERVAL_MS) return;
      this.lastLocalRead = now;
      await this.readLocalState();
    }

    requestBridgeInstall() {
      if (this.bridgeRequested) return;
      this.bridgeRequested = true;

      let fallbackTimer = null;
      const fallback = () => this.injectBridgeScriptTag();

      try {
        fallbackTimer = setTimeout(fallback, 450);
        chrome.runtime.sendMessage({ type: 'INSTALL_BRIDGE' }, (response) => {
          if (fallbackTimer) clearTimeout(fallbackTimer);
          this.bridgeInstalled = Boolean(response?.ok);
          if (!this.bridgeInstalled) fallback();
        });
      } catch {
        if (fallbackTimer) clearTimeout(fallbackTimer);
        fallback();
      }
    }

    injectBridgeScriptTag() {
      try {
        if (document.documentElement?.querySelector('script[data-promptflow-editor-runtime="1"]')) return;

        const script = document.createElement('script');
        script.src = chrome.runtime.getURL('src/page/editor-runtime.js');
        script.async = false;
        script.dataset.promptflowEditorRuntime = '1';
        script.addEventListener(
          'load',
          () => {
            this.bridgeInstalled = true;
            script.remove();
          },
          { once: true },
        );
        script.addEventListener('error', () => script.remove(), { once: true });
        (document.head || document.documentElement || document.body)?.append(script);
      } catch {}
    }

    shortcutKeyBody(key) {
      const value = String(key || '');
      return value.startsWith(this.prefix) ? value.slice(this.prefix.length) : value;
    }

    shortcutMatches(query, requiredTags = this.selectedTagKeys) {
      const normalizedQuery = String(query || '').trim().toLowerCase();
      const tagFilters = Array.isArray(requiredTags)
        ? requiredTags.map((tag) => namespace.normalizeTagKey(tag)).filter(Boolean)
        : [];

      if (!normalizedQuery && !tagFilters.length) return this.shortcuts.slice(0, 50);

      const ranked = [];

      for (const shortcut of this.shortcuts) {
        const key = this.shortcutKeyBody(shortcut.key).toLowerCase();
        const prompt = String(shortcut.prompt || '').toLowerCase();
        const description = String(shortcut.description || '').toLowerCase();
        const tagKeys = namespace.shortcutTags(shortcut).map((tag) => namespace.normalizeTagKey(tag));

        if (tagFilters.length && !tagFilters.every((tag) => tagKeys.includes(tag))) continue;

        let score = -1;
        if (!normalizedQuery) score = 70;
        else if (key === normalizedQuery) score = 100;
        else if (key.startsWith(normalizedQuery)) score = 80;
        else if (key.includes(normalizedQuery)) score = 60;
        else if (tagKeys.some((tag) => tag === normalizedQuery)) score = 50;
        else if (tagKeys.some((tag) => tag.includes(normalizedQuery))) score = 45;
        else if (description.includes(normalizedQuery)) score = 40;
        else if (prompt.includes(normalizedQuery)) score = 30;

        if (score >= 0) ranked.push({ shortcut, score });
      }

      ranked.sort((left, right) => {
        return right.score - left.score || this.shortcutKeyBody(left.shortcut.key).localeCompare(this.shortcutKeyBody(right.shortcut.key));
      });

      return ranked.slice(0, 50).map((item) => item.shortcut);
    }

    visibleTagOptions(shortcuts) {
      if (!Array.isArray(shortcuts) || !shortcuts.length) return [];

      const selected = new Set(this.selectedTagKeys.map((tag) => namespace.normalizeTagKey(tag)));
      const byKey = new Map();

      for (const shortcut of shortcuts) {
        for (const tag of namespace.shortcutTags(shortcut)) {
          const key = namespace.normalizeTagKey(tag);
          if (!key || selected.has(key) || byKey.has(key)) continue;
          byKey.set(key, tag);
        }
      }

      return [...byKey.values()].sort((left, right) => namespace.normalizeTagKey(left).localeCompare(namespace.normalizeTagKey(right)));
    }

    addSelectedTag(tag) {
      const key = namespace.normalizeTagKey(tag);
      if (!key) return;

      if (!this.selectedTagKeys.some((current) => namespace.normalizeTagKey(current) === key)) {
        this.selectedTagKeys = [...this.selectedTagKeys, tag];
      }

      this.overlay.show(this.shortcutMatches(this.currentQuery, this.selectedTagKeys));
    }

    removeSelectedTag(tag) {
      const key = namespace.normalizeTagKey(tag);
      if (!key) return;

      this.selectedTagKeys = this.selectedTagKeys.filter((current) => namespace.normalizeTagKey(current) !== key);
      this.overlay.show(this.shortcutMatches(this.currentQuery, this.selectedTagKeys));
    }

    hideOverlay() {
      this.overlay.hide();
      this.selectedTagKeys = [];
      this.currentQuery = '';
    }

    restoreCaret() {
      this.inserter.restoreCaret();
    }

    markJustInserted() {
      this.justInsertedUntil = Date.now() + 350;
    }

    async handleBridgeContext(event) {
      try {
        const detail = event.detail || {};
        const textBeforeCaret = String(detail.textBefore || '');
        this.bridgeInstalled = true;
        this.refreshLocalStateIfNeeded().catch(() => {});

        if (!textBeforeCaret) return;

        this.activeEditable = document.activeElement;
        this.cursorPosition = textBeforeCaret.length;
        this.startIndex = textBeforeCaret.lastIndexOf(this.prefix);

        if (this.startIndex < 0) {
          this.hideOverlay();
          return;
        }

        const query = textBeforeCaret.slice(this.startIndex + this.prefix.length);
        if (/^\s+$/.test(query)) {
          this.hideOverlay();
          return;
        }

        this.currentQuery = query;
        const matches = this.shortcutMatches(query, this.selectedTagKeys);
        if (query.length > 0 && !matches.length && !this.selectedTagKeys.length) {
          this.hideOverlay();
          return;
        }

        this.overlay.show(matches, detail.rect || null);
      } catch {}
    }

    async handleEditorChange(source) {
      if (Date.now() < this.justInsertedUntil) {
        this.hideOverlay();
        return;
      }

      let editable = namespace.findEditable(source) || source;
      if (!namespace.isEditable(editable)) editable = namespace.editableFromSelection();

      if (!namespace.isEditable(editable)) {
        this.hideOverlay();
        return;
      }

      if (editable.tagName === 'INPUT' && editable.type === 'password') {
        this.hideOverlay();
        return;
      }

      await this.refreshLocalStateIfNeeded();
      this.activeEditable = editable;

      const caretContext = this.readCaretContext(editable);
      if (!caretContext) {
        this.hideOverlay();
        return;
      }

      this.savedRange = caretContext.range || null;
      this.cursorPosition = caretContext.cursorPosition;
      this.startIndex = caretContext.textBeforeCaret.lastIndexOf(this.prefix);

      if (this.startIndex < 0) {
        this.hideOverlay();
        return;
      }

      const query = caretContext.textBeforeCaret.slice(this.startIndex + this.prefix.length);
      if (/^\s+$/.test(query)) {
        this.hideOverlay();
        return;
      }

      this.currentQuery = query;
      const matches = this.shortcutMatches(query, this.selectedTagKeys);
      if (query.length > 0 && !matches.length) {
        this.hideOverlay();
        return;
      }

      this.overlay.show(matches, namespace.caretRect(editable, caretContext.cursorPosition));
    }

    readCaretContext(editable) {
      if (editable.isContentEditable) {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return null;

        const range = selection.getRangeAt(0);
        if (!range.collapsed) return null;

        const beforeCaret = document.createRange();
        beforeCaret.selectNodeContents(editable);
        beforeCaret.setEnd(range.startContainer, range.startOffset);
        const textBeforeCaret = beforeCaret.toString();

        return {
          textBeforeCaret,
          cursorPosition: textBeforeCaret.length,
          range: range.cloneRange(),
        };
      }

      if (editable.selectionStart != null && editable.selectionEnd != null && editable.selectionStart !== editable.selectionEnd) {
        return null;
      }

      const cursorPosition = editable.selectionStart ?? 0;
      return {
        textBeforeCaret: String(editable.value || '').slice(0, cursorPosition),
        cursorPosition,
        range: null,
      };
    }

    async commitSelectedShortcut() {
      const shortcut = this.overlay.selectedShortcut();
      if (!shortcut) return;

      const result = await this.inserter.insert(shortcut.prompt || '');
      if (result.inserted || result.clipboardOnly) this.hideOverlay();
    }

    commitFromPointer(index) {
      if (Date.now() < this.commitCooldownUntil) return;
      this.commitCooldownUntil = Date.now() + 400;
      this.restoreCaret();
      this.overlay.selectedIndex = index;
      this.commitSelectedShortcut();
    }

    onKeyDown(event) {
      if (this.isComposing) return;

      const hasVisibleItems = this.overlay.isVisible() && this.overlay.hasItems();
      if (!hasVisibleItems) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.overlay.moveSelection(1);
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.overlay.moveSelection(-1);
        return;
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        if (event.key === 'Enter') this.suppressEnterKeyupUntil = Date.now() + 400;
        this.commitSelectedShortcut();
        return;
      }

      if (event.key === 'Escape') this.hideOverlay();
    }

    onKeyUp(event, root = document) {
      if (event.key === 'Enter' && Date.now() < this.suppressEnterKeyupUntil) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        this.suppressEnterKeyupUntil = 0;
        return;
      }

      if (['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) return;

      const rawActive = root.activeElement || document.activeElement;
      const editable = namespace.findEditable(rawActive);
      if (editable) this.handleEditorChange(editable);
    }

    suppressCommitKeys(event) {
      if (!this.overlay.isVisible() || !this.overlay.hasItems()) return;
      if (event.key !== 'Enter' && event.key !== 'Tab') return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
    }

    bindEditableEvents(root) {
      const options = { capture: true };

      root.addEventListener('beforeinput', (event) => {
        const editable = namespace.findEditable(namespace.composedTarget(event));
        if (editable) this.handleEditorChange(editable);
      }, options);

      root.addEventListener('input', (event) => {
        const editable = namespace.findEditable(namespace.composedTarget(event));
        if (editable) this.handleEditorChange(editable);
      }, options);

      root.addEventListener('keydown', (event) => this.onKeyDown(event), options);
      root.addEventListener('keyup', (event) => this.onKeyUp(event, root), options);

      try {
        root.addEventListener('selectionchange', () => {
          const editable = namespace.findEditable(root.activeElement || document.activeElement);
          if (editable?.isContentEditable) this.handleEditorChange(editable);
        }, options);
      } catch {}
    }

    bindDocumentEvents() {
      this.bindEditableEvents(document);

      if (!this.boundGlobalListeners) {
        window.addEventListener('keydown', (event) => this.onKeyDown(event), true);
        window.addEventListener('keyup', (event) => this.onKeyUp(event), true);
        window.addEventListener('keypress', (event) => this.suppressCommitKeys(event), true);
        document.addEventListener('keypress', (event) => this.suppressCommitKeys(event), true);
        this.boundGlobalListeners = true;
      }

      document.addEventListener('click', (event) => {
        if (!this.overlay.host) return;
        const path = event.composedPath?.() || [];
        if (!path.includes(this.overlay.host) && !this.overlay.panel?.contains(event.target)) this.hideOverlay();
      }, true);

      document.addEventListener('focusin', (event) => {
        const target = namespace.composedTarget(event);
        const editable = namespace.findEditable(target);
        if (editable) this.activeEditable = editable;

        try {
          const root = target?.getRootNode?.();
          if (root?.host) this.requestBridgeInstall();
        } catch {}
      }, true);

      document.addEventListener('selectionchange', () => {
        if (this.activeEditable?.isContentEditable) this.handleEditorChange(this.activeEditable);
      }, true);

      document.addEventListener('compositionstart', () => {
        this.isComposing = true;
      }, true);

      document.addEventListener('compositionend', () => {
        this.isComposing = false;
        const editable = namespace.findEditable(document.activeElement);
        if (editable) this.handleEditorChange(editable);
      }, true);

      chrome.storage.onChanged?.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (Array.isArray(changes.shortcuts?.newValue)) this.shortcuts = changes.shortcuts.newValue;
        if (changes.settings?.newValue?.prefix) this.prefix = changes.settings.newValue.prefix;
      });

      let frame = 0;
      const scheduleReposition = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!this.overlay.isVisible() || !this.activeEditable) return;
          this.overlay.position(namespace.caretRect(this.activeEditable, this.cursorPosition));
        });
      };

      window.addEventListener('scroll', scheduleReposition, true);
      window.addEventListener('resize', scheduleReposition, true);
    }

    observeShadowRoots() {
      const bindIfShadowRoot = (node) => {
        try {
          const root = node?.shadowRoot;
          if (!root || this.observedShadowRoots.has(root)) return;
          this.observedShadowRoots.add(root);
          this.bindEditableEvents(root);
        } catch {}
      };

      try {
        const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT);
        let element;
        while ((element = walker.nextNode())) bindIfShadowRoot(element);
      } catch {}

      try {
        const observer = new MutationObserver((mutations) => {
          for (const mutation of mutations) {
            for (const added of mutation.addedNodes || []) {
              if (added.nodeType !== Node.ELEMENT_NODE) continue;
              bindIfShadowRoot(added);

              try {
                const walker = document.createTreeWalker(added, NodeFilter.SHOW_ELEMENT);
                let element;
                while ((element = walker.nextNode())) bindIfShadowRoot(element);
              } catch {}
            }
          }
        });

        observer.observe(document.documentElement || document, { childList: true, subtree: true });
      } catch {}
    }
  }

  if (!globalThis.__PROMPTFLOW_CONTENT_ACTIVE__) {
    try {
      Object.defineProperty(globalThis, '__PROMPTFLOW_CONTENT_ACTIVE__', { value: true, configurable: false });
    } catch {
      globalThis.__PROMPTFLOW_CONTENT_ACTIVE__ = true;
    }

    new PromptFlowContentController();
  }
})();

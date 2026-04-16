(() => {
  const namespace = (globalThis.PromptFlowContent = globalThis.PromptFlowContent || {});

  class SuggestionOverlay {
    constructor(controller) {
      this.controller = controller;
      this.host = null;
      this.root = null;
      this.panel = null;
      this.results = null;
      this.tagSection = null;
      this.selectedTags = null;
      this.tagOptions = null;
      this.tagLabel = null;
      this.items = [];
      this.selectedIndex = -1;
    }

    ensureAttached() {
      if (this.host?.isConnected && this.panel) return true;
      if (!document.body) {
        this.attachWhenBodyExists();
        return false;
      }

      const existing = document.querySelector('[data-promptflow-overlay-host="1"]');
      if (existing?.shadowRoot) {
        this.host = existing;
        this.root = existing.shadowRoot;
        this.panel = this.root.getElementById('panel');
        this.results = this.root.getElementById('results');
        this.tagSection = this.root.getElementById('tag-section');
        this.selectedTags = this.root.getElementById('selected-tags');
        this.tagOptions = this.root.getElementById('tag-options');
        this.tagLabel = this.root.getElementById('tag-label');
        return Boolean(this.panel);
      }

      this.host = document.createElement('div');
      this.host.dataset.promptflowOverlayHost = '1';
      this.host.setAttribute('aria-hidden', 'true');
      this.host.style.setProperty('all', 'initial', 'important');
      this.host.style.setProperty('position', 'fixed', 'important');
      this.host.style.setProperty('display', 'none', 'important');
      this.host.style.setProperty('top', '0px', 'important');
      this.host.style.setProperty('left', '0px', 'important');
      this.host.style.setProperty('z-index', '2147483647', 'important');
      this.host.style.setProperty('pointer-events', 'none', 'important');
      this.host.style.setProperty('contain', 'layout style paint', 'important');

      this.root = this.host.attachShadow({ mode: 'open' });
      this.root.append(this.createStyles(), this.createPanel());
      document.body.append(this.host);
      return true;
    }

    attachWhenBodyExists() {
      const attach = () => this.ensureAttached();
      document.addEventListener('DOMContentLoaded', attach, { once: true });

      try {
        const observer = new MutationObserver(() => {
          if (!document.body) return;
          observer.disconnect();
          attach();
        });
        observer.observe(document.documentElement || document, { childList: true, subtree: true });
      } catch {}
    }

    createStyles() {
      const style = document.createElement('style');
      style.textContent = `
        :host { all: initial; }
        #panel {
          box-sizing: border-box;
          min-width: 300px;
          max-width: 440px;
          padding: 6px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          background: #ffffff;
          color: #111827;
          box-shadow: 0 10px 30px rgba(31, 41, 55, 0.18);
          font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          font-size: 13px;
          line-height: 1.35;
          pointer-events: auto;
        }
        #results {
          max-height: 258px;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        #tag-section {
          display: none;
          border-top: 1px solid #e5e7eb;
          padding-top: 8px;
        }
        #selected-tags,
        #tag-options {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        #selected-tags { margin-bottom: 6px; }
        #tag-options {
          max-height: 76px;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding-right: 2px;
        }
        .tag-label {
          margin-bottom: 6px;
          color: #6b7280;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.01em;
        }
        .tag-button {
          border: 1px solid #d1d5db;
          border-radius: 999px;
          padding: 4px 10px;
          background: #ffffff;
          color: #111827;
          cursor: pointer;
          font-size: 12px;
          line-height: 1.3;
        }
        .tag-button.active {
          border-color: #111827;
          background: #111827;
          color: #ffffff;
        }
        .empty-state {
          padding: 10px 12px;
          color: #6b7280;
          font-size: 13px;
        }
        .item {
          display: grid;
          grid-template-columns: auto 1fr;
          gap: 10px;
          align-items: start;
          padding: 8px 10px;
          border-radius: 8px;
          cursor: pointer;
          transition: background-color 120ms ease, transform 80ms ease;
        }
        .item:hover { background: #f9fafb; }
        .item.selected {
          background: #f3f4f6;
          outline: 2px solid rgba(31, 41, 55, 0.06);
        }
        .shortcut {
          padding: 3px 8px;
          border: 1px solid #e5e7eb;
          border-radius: 999px;
          background: #ffffff;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 12px;
          white-space: nowrap;
        }
        .prompt-preview {
          overflow: hidden;
          color: #111827;
          font-size: 13px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      `;
      return style;
    }

    createPanel() {
      this.panel = document.createElement('div');
      this.panel.id = 'panel';
      this.results = document.createElement('div');
      this.results.id = 'results';
      this.tagSection = document.createElement('div');
      this.tagSection.id = 'tag-section';
      this.selectedTags = document.createElement('div');
      this.selectedTags.id = 'selected-tags';
      this.tagLabel = document.createElement('div');
      this.tagLabel.id = 'tag-label';
      this.tagLabel.className = 'tag-label';
      this.tagLabel.textContent = 'Filter by tags';
      this.tagOptions = document.createElement('div');
      this.tagOptions.id = 'tag-options';

      this.tagSection.append(this.selectedTags, this.tagLabel, this.tagOptions);
      this.panel.append(this.results, this.tagSection);
      return this.panel;
    }

    isVisible() {
      return Boolean(this.host && this.host.style.display !== 'none');
    }

    hasItems() {
      return this.items.length > 0;
    }

    show(items, rect) {
      if (!this.ensureAttached()) return;
      this.items = Array.isArray(items) ? items : [];
      this.results.replaceChildren();
      this.selectedTags.replaceChildren();
      this.tagOptions.replaceChildren();
      this.renderResults();
      this.renderTagFilters();
      this.host.style.setProperty('display', 'block', 'important');
      this.position(rect);
    }

    renderResults() {
      if (!this.items.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No prompts found';
        this.results.append(empty);
        this.selectedIndex = -1;
        return;
      }

      this.selectedIndex = this.selectedIndex >= 0 ? Math.min(this.selectedIndex, this.items.length - 1) : 0;

      this.items.forEach((shortcut, index) => {
        const row = document.createElement('div');
        row.className = 'item';
        row.classList.toggle('selected', index === this.selectedIndex);

        const shortcutLabel = document.createElement('span');
        shortcutLabel.className = 'shortcut';
        shortcutLabel.textContent = `${this.controller.prefix}${this.controller.shortcutKeyBody(shortcut.key)}`;

        const preview = document.createElement('span');
        preview.className = 'prompt-preview';
        const previewText = String(shortcut.description || shortcut.prompt || '');
        preview.textContent = previewText.length > 60 ? `${previewText.slice(0, 60)}…` : previewText;

        row.append(shortcutLabel, preview);
        row.addEventListener('mousedown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.controller.commitFromPointer(index);
        });
        this.results.append(row);
      });
    }

    renderTagFilters() {
      for (const tag of this.controller.selectedTagKeys) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'tag-button active';
        chip.textContent = `${tag} ×`;
        chip.addEventListener('mousedown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.controller.restoreCaret();
          this.controller.removeSelectedTag(tag);
        });
        this.selectedTags.append(chip);
      }

      const shouldShowOptions = this.items.length > 6 || this.controller.selectedTagKeys.length > 0;
      const tagOptions = shouldShowOptions ? this.controller.visibleTagOptions(this.items) : [];

      for (const tag of tagOptions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'tag-button';
        button.textContent = tag;
        button.addEventListener('mousedown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.controller.restoreCaret();
          this.controller.addSelectedTag(tag);
        });
        this.tagOptions.append(button);
      }

      const hasSelectedTags = this.controller.selectedTagKeys.length > 0;
      const hasOptions = tagOptions.length > 0;
      this.tagSection.style.display = hasSelectedTags || hasOptions ? 'block' : 'none';
      this.selectedTags.style.display = hasSelectedTags ? 'flex' : 'none';
      this.tagLabel.style.display = hasOptions ? 'block' : 'none';
      this.tagOptions.style.display = hasOptions ? 'flex' : 'none';
    }

    hide() {
      if (this.host) this.host.style.setProperty('display', 'none', 'important');
      this.items = [];
      this.selectedIndex = -1;
      try {
        this.results?.replaceChildren();
        this.selectedTags?.replaceChildren();
        this.tagOptions?.replaceChildren();
        if (this.tagSection) this.tagSection.style.display = 'none';
      } catch {}
    }

    moveSelection(delta) {
      if (!this.items.length) return;
      this.selectedIndex = Math.max(0, Math.min(this.items.length - 1, this.selectedIndex + delta));
      this.syncSelection(true);
    }

    syncSelection(scrollIntoView) {
      const rows = Array.from(this.results?.querySelectorAll('.item') || []);
      rows.forEach((row, index) => row.classList.toggle('selected', index === this.selectedIndex));
      if (scrollIntoView && this.selectedIndex >= 0) rows[this.selectedIndex]?.scrollIntoView?.({ block: 'nearest' });
    }

    selectedShortcut() {
      if (!this.items.length) return null;
      return this.items[Math.max(0, this.selectedIndex)];
    }

    position(rect) {
      if (!this.host || !this.panel) return;
      const anchor = rect || this.controller.activeEditable?.getBoundingClientRect?.();
      if (!anchor) return;

      const padding = 8;
      const panelRect = this.panel.getBoundingClientRect();
      const panelWidth = panelRect.width || this.panel.offsetWidth || 360;
      const panelHeight = panelRect.height || this.panel.offsetHeight || 240;
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;

      let top = anchor.bottom + padding;
      if (top + panelHeight + padding > viewportHeight && anchor.top - panelHeight - padding >= padding) {
        top = anchor.top - panelHeight - padding;
      }

      let left = anchor.left;
      if (left + panelWidth + padding > viewportWidth) left = Math.max(padding, viewportWidth - panelWidth - padding);
      if (left < padding) left = padding;

      const clampedTop = Math.max(padding, Math.min(viewportHeight - panelHeight - padding, top));
      this.host.style.setProperty('top', `${clampedTop}px`, 'important');
      this.host.style.setProperty('left', `${left}px`, 'important');
    }
  }

  namespace.SuggestionOverlay = SuggestionOverlay;
})();

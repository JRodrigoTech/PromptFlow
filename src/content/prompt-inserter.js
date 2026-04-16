(() => {
  const namespace = (globalThis.PromptFlowContent = globalThis.PromptFlowContent || {});

  class PromptInserter {
    constructor(controller) {
      this.controller = controller;
    }

    async insert(prompt) {
      const text = String(prompt || '');
      let inserted = false;
      let clipboardOnly = false;

      if (this.controller.activeEditable?.isContentEditable) {
        inserted = await this.insertIntoContentEditable(text);
      } else if (this.controller.activeEditable) {
        inserted = await this.insertIntoInput(text);
      }

      if (!inserted && this.controller.bridgeInstalled) {
        inserted = await this.insertThroughPageBridge(text);
      }

      if (!inserted) {
        try {
          await navigator.clipboard.writeText(text);
          this.showPasteTipToast();
          clipboardOnly = true;
        } catch {}
      }

      return { inserted, clipboardOnly };
    }

    restoreCaret() {
      const editable = this.controller.activeEditable;
      if (!editable) return;

      editable.focus();

      if (editable.isContentEditable && this.controller.savedRange) {
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(this.controller.savedRange);
        return;
      }

      try {
        editable.setSelectionRange?.(this.controller.cursorPosition, this.controller.cursorPosition);
      } catch {}
    }

    async insertIntoInput(prompt) {
      try {
        const element = this.controller.activeEditable;
        const currentValue = String(element.value || '');
        const before = currentValue.slice(0, this.controller.startIndex);
        const after = currentValue.slice(this.controller.cursorPosition);
        const insertedText = element.tagName === 'TEXTAREA' ? prompt : prompt.replace(/\n/g, ' ');
        const nextValue = before + insertedText + after;

        namespace.setNativeValue(element, nextValue);

        const nextPosition = before.length + insertedText.length;
        try {
          element.setSelectionRange?.(nextPosition, nextPosition);
        } catch {}

        namespace.dispatchTextInput(element, insertedText);
        await namespace.sleep(30);

        if (String(element.value || '') === nextValue) {
          this.controller.markJustInserted();
          return true;
        }

        try {
          await navigator.clipboard.writeText(insertedText);
          element.focus();
          document.execCommand?.('paste');
          await namespace.sleep(60);
          if (String(element.value || '').includes(insertedText)) {
            this.controller.markJustInserted();
            return true;
          }
        } catch {}
      } catch {}

      return false;
    }

    async insertIntoContentEditable(prompt) {
      const root = this.controller.activeEditable;
      if (!root) return false;

      try {
        const previousHtml = root.innerHTML;
        this.replaceContentEditableTrigger(prompt);
        await namespace.sleep(80);

        if (root.innerHTML !== previousHtml) {
          this.controller.markJustInserted();
          return true;
        }

        try {
          await navigator.clipboard.writeText(prompt);
          root.focus();
          document.execCommand?.('paste');
          await namespace.sleep(60);
          if (root.innerHTML !== previousHtml) {
            this.controller.markJustInserted();
            return true;
          }
        } catch {}
      } catch {}

      return false;
    }

    replaceContentEditableTrigger(prompt) {
      const root = this.controller.activeEditable;
      const selection = window.getSelection();

      if (!root || !selection || selection.rangeCount === 0) {
        root.textContent += prompt;
        namespace.dispatchTextInput(root, prompt);
        return;
      }

      const caretOffset = namespace.contentEditableCaretOffset(root);
      const deleteStart = Math.max(0, this.controller.startIndex);
      const deleteEnd = Math.max(deleteStart, caretOffset);
      const startPosition = namespace.positionFromTextOffset(root, deleteStart);
      const endPosition = namespace.positionFromTextOffset(root, deleteEnd);

      try {
        const previousRange = selection.getRangeAt(0).cloneRange();
        const commandRange = document.createRange();
        commandRange.setStart(startPosition.node, startPosition.offset);
        commandRange.setEnd(endPosition.node, endPosition.offset);
        selection.removeAllRanges();
        selection.addRange(commandRange);

        if (document.queryCommandSupported?.('insertText') && document.execCommand('insertText', false, prompt)) {
          return;
        }

        selection.removeAllRanges();
        selection.addRange(previousRange);
      } catch {}

      namespace.dispatchBeforeTextInput(root, prompt);

      const deleteRange = document.createRange();
      deleteRange.setStart(startPosition.node, startPosition.offset);
      deleteRange.setEnd(endPosition.node, endPosition.offset);
      deleteRange.deleteContents();

      const fragment = document.createDocumentFragment();
      let lastInsertedNode = null;

      String(prompt)
        .split('\n')
        .forEach((line, index) => {
          if (index > 0) {
            const breakNode = document.createElement('br');
            fragment.append(breakNode);
            lastInsertedNode = breakNode;
          }

          const textNode = document.createTextNode(line);
          fragment.append(textNode);
          lastInsertedNode = textNode;
        });

      const insertionRange = selection.getRangeAt(0);
      insertionRange.insertNode(fragment);

      const afterInserted = document.createRange();
      if (lastInsertedNode?.nodeType === Node.TEXT_NODE) {
        afterInserted.setStart(lastInsertedNode, lastInsertedNode.textContent.length);
      } else if (lastInsertedNode) {
        afterInserted.setStartAfter(lastInsertedNode);
      } else {
        afterInserted.setStart(root, root.childNodes.length);
      }

      afterInserted.collapse(true);
      selection.removeAllRanges();
      selection.addRange(afterInserted);
      namespace.dispatchTextInput(root, prompt);
    }

    insertThroughPageBridge(prompt) {
      return new Promise((resolve) => {
        let settled = false;

        const finish = (value) => {
          if (settled) return;
          settled = true;
          window.removeEventListener('localprompts:insert:ack', onAck, true);
          resolve(Boolean(value));
        };

        const onAck = (event) => {
          finish(event?.detail?.ok);
        };

        window.addEventListener('localprompts:insert:ack', onAck, true);

        try {
          window.dispatchEvent(
            new CustomEvent('localprompts:insert', {
              detail: {
                prompt,
                startIdx: this.controller.startIndex,
                cursorPos: this.controller.cursorPosition,
              },
              bubbles: true,
              composed: true,
            }),
          );

          setTimeout(() => finish(false), 400);
        } catch {
          finish(false);
        }
      });
    }

    showPasteTipToast() {
      const toast = document.createElement('div');
      toast.textContent = navigator.platform.includes('Mac') ? 'Copied. Press ⌘V to paste.' : 'Copied. Press Ctrl+V to paste.';
      toast.style.position = 'fixed';
      toast.style.bottom = '20px';
      toast.style.left = '20px';
      toast.style.zIndex = '999999';
      toast.style.padding = '10px 14px';
      toast.style.borderRadius = '8px';
      toast.style.background = '#111827';
      toast.style.color = '#ffffff';
      toast.style.boxShadow = '0 4px 12px rgba(0,0,0,0.2)';
      toast.style.fontSize = '12px';
      document.body?.append(toast);
      setTimeout(() => toast.remove(), 3000);
    }
  }

  namespace.PromptInserter = PromptInserter;
})();

(() => {
  try {
    const installedFlag = '__promptflow_editor_runtime_installed__';
    if (window[installedFlag]) return;
    window[installedFlag] = true;

    function throttleWithAnimationFrame(callback) {
      let frame = 0;

      return (...args) => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          callback(...args);
        });
      };
    }

    function plainRect(rect) {
      if (!rect) return null;
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
      };
    }

    function deepestActiveElement() {
      let element = document.activeElement;

      try {
        while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
      } catch {}

      return element;
    }

    function mirrorInputCaretRect(element, position) {
      try {
        const style = getComputedStyle(element);
        const mirror = document.createElement('div');
        const properties = [
          'fontFamily',
          'fontSize',
          'fontWeight',
          'fontStyle',
          'letterSpacing',
          'textTransform',
          'textIndent',
          'textAlign',
          'whiteSpace',
          'wordWrap',
          'wordBreak',
          'lineHeight',
          'paddingTop',
          'paddingRight',
          'paddingBottom',
          'paddingLeft',
          'borderTopWidth',
          'borderRightWidth',
          'borderBottomWidth',
          'borderLeftWidth',
          'boxSizing',
        ];

        for (const property of properties) mirror.style[property] = style[property];

        const elementRect = element.getBoundingClientRect();
        mirror.style.position = 'fixed';
        mirror.style.visibility = 'hidden';
        mirror.style.whiteSpace = 'pre-wrap';
        mirror.style.left = `${elementRect.left}px`;
        mirror.style.top = `${elementRect.top}px`;
        mirror.style.width = `${element.clientWidth}px`;
        mirror.textContent = String(element.value || '').slice(0, position);

        const marker = document.createElement('span');
        marker.textContent = '\u200b';
        mirror.append(marker);
        document.body.append(mirror);
        const markerRect = marker.getBoundingClientRect();
        mirror.remove();
        return markerRect || elementRect;
      } catch {
        return element.getBoundingClientRect();
      }
    }

    function contentEditableRootFromRange(range) {
      let node = range.startContainer;
      while (node && node.nodeType !== Node.ELEMENT_NODE) node = node.parentNode || node.host || null;

      let element = node;
      while (element?.parentElement?.isContentEditable) element = element.parentElement;
      return element?.isContentEditable ? element : null;
    }

    function caretContext() {
      const selection = document.getSelection?.();

      if (selection?.rangeCount) {
        const range = selection.getRangeAt(0);
        const editable = contentEditableRootFromRange(range);

        if (editable) {
          const beforeCaret = document.createRange();
          beforeCaret.selectNodeContents(editable);
          beforeCaret.setEnd(range.startContainer, range.startOffset);

          let rect = null;
          try {
            const rects = range.getClientRects();
            rect = plainRect(rects?.length ? rects[rects.length - 1] : editable.getBoundingClientRect());
          } catch {}

          return {
            textBefore: beforeCaret.toString(),
            rect,
            kind: 'ce',
          };
        }
      }

      const active = deepestActiveElement();
      if (active?.tagName === 'INPUT' || active?.tagName === 'TEXTAREA') {
        const position = active.selectionStart || 0;
        return {
          textBefore: String(active.value || '').slice(0, position),
          rect: plainRect(mirrorInputCaretRect(active, position)),
          kind: 'input',
          pos: position,
        };
      }

      return null;
    }

    const emitCaretContext = throttleWithAnimationFrame(() => {
      try {
        const context = caretContext();
        if (!context) return;
        window.dispatchEvent(new CustomEvent('localprompts:bridge', { detail: context, bubbles: true, composed: true }));
      } catch {}
    });

    function instrumentRoot(root) {
      if (!root || root.__promptflowBridgeInstrumented) return;
      root.__promptflowBridgeInstrumented = true;

      const options = { capture: true };
      root.addEventListener('beforeinput', emitCaretContext, options);
      root.addEventListener('input', emitCaretContext, options);
      root.addEventListener('keydown', emitCaretContext, options);
      root.addEventListener('keyup', emitCaretContext, options);
      root.addEventListener('selectionchange', emitCaretContext, options);
    }

    const nativeAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function attachShadowWithPromptFlow(init) {
      const root = nativeAttachShadow.call(this, init);
      try {
        instrumentRoot(root);
      } catch {}
      return root;
    };

    document.addEventListener(
      'focusin',
      (event) => {
        try {
          const target = event.composedPath ? event.composedPath()[0] : event.target;
          const root = target?.getRootNode?.();
          if (root?.host) instrumentRoot(root);
          emitCaretContext();
        } catch {}
      },
      true,
    );

    document.addEventListener('beforeinput', emitCaretContext, true);
    document.addEventListener('input', emitCaretContext, true);
    document.addEventListener('keyup', emitCaretContext, true);
    document.addEventListener('selectionchange', emitCaretContext, true);

    function textNodes(root) {
      const nodes = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) nodes.push(node);
      return nodes;
    }

    function positionAtTextOffset(root, offset) {
      const nodes = textNodes(root);
      let scanned = 0;

      for (const node of nodes) {
        const length = node.textContent.length;
        if (offset <= scanned + length) {
          return { node, offset: Math.max(0, Math.min(length, offset - scanned)) };
        }
        scanned += length;
      }

      if (nodes.length) {
        const last = nodes[nodes.length - 1];
        return { node: last, offset: last.textContent.length };
      }

      const emptyNode = document.createTextNode('');
      root.append(emptyNode);
      return { node: emptyNode, offset: 0 };
    }

    function insertTextIntoContentEditable(prompt, startIndex, cursorPosition) {
      const selection = document.getSelection();
      if (!selection || selection.rangeCount === 0) return false;

      const range = selection.getRangeAt(0);
      const editable = contentEditableRootFromRange(range);
      if (!editable) return false;

      const beforeCaret = document.createRange();
      beforeCaret.selectNodeContents(editable);
      beforeCaret.setEnd(range.startContainer, range.startOffset);
      const caretOffset = beforeCaret.toString().length;

      const deleteStart = Math.max(0, Math.min(startIndex, caretOffset));
      const deleteEnd = Math.max(deleteStart, Math.min(cursorPosition, caretOffset));
      const start = positionAtTextOffset(editable, deleteStart);
      const end = positionAtTextOffset(editable, deleteEnd);

      try {
        const previousRange = selection.getRangeAt(0).cloneRange();
        const commandRange = document.createRange();
        commandRange.setStart(start.node, start.offset);
        commandRange.setEnd(end.node, end.offset);
        selection.removeAllRanges();
        selection.addRange(commandRange);

        if (document.queryCommandSupported?.('insertText') && document.execCommand('insertText', false, String(prompt))) {
          return true;
        }

        selection.removeAllRanges();
        selection.addRange(previousRange);
      } catch {}

      try {
        const deleteRange = document.createRange();
        deleteRange.setStart(start.node, start.offset);
        deleteRange.setEnd(end.node, end.offset);
        deleteRange.deleteContents();

        const fragment = document.createDocumentFragment();
        let lastNode = null;

        String(prompt)
          .split('\n')
          .forEach((line, index) => {
            if (index > 0) {
              const breakNode = document.createElement('br');
              fragment.append(breakNode);
              lastNode = breakNode;
            }

            const textNode = document.createTextNode(line);
            fragment.append(textNode);
            lastNode = textNode;
          });

        selection.getRangeAt(0).insertNode(fragment);

        const afterPrompt = document.createRange();
        if (lastNode?.nodeType === Node.TEXT_NODE) afterPrompt.setStart(lastNode, lastNode.textContent.length);
        else if (lastNode) afterPrompt.setStartAfter(lastNode);
        else afterPrompt.setStart(editable, editable.childNodes.length);

        afterPrompt.collapse(true);
        selection.removeAllRanges();
        selection.addRange(afterPrompt);

        try {
          editable.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: String(prompt) }));
        } catch {}

        return true;
      } catch {
        return false;
      }
    }

    function insertTextIntoInput(prompt, startIndex, cursorPosition) {
      const element = deepestActiveElement();
      if (!element || (element.tagName !== 'INPUT' && element.tagName !== 'TEXTAREA')) return false;

      const currentValue = String(element.value || '');
      const before = currentValue.slice(0, startIndex);
      const after = currentValue.slice(cursorPosition);
      const insertedText = element.tagName === 'TEXTAREA' ? String(prompt) : String(prompt).replace(/\n/g, ' ');
      element.value = before + insertedText + after;

      const nextPosition = before.length + insertedText.length;
      try {
        element.setSelectionRange?.(nextPosition, nextPosition);
      } catch {}

      try {
        element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: insertedText }));
      } catch {
        try {
          element.dispatchEvent(new Event('input', { bubbles: true }));
        } catch {}
      }

      return true;
    }

    window.addEventListener(
      'localprompts:insert',
      (event) => {
        try {
          const detail = event.detail || {};
          const prompt = String(detail.prompt || '');
          const startIndex = Number(detail.startIdx || 0);
          const cursorPosition = Number(detail.cursorPos || startIndex);
          const context = caretContext();
          const ok = context?.kind === 'input'
            ? insertTextIntoInput(prompt, startIndex, cursorPosition)
            : insertTextIntoContentEditable(prompt, startIndex, cursorPosition);

          window.dispatchEvent(new CustomEvent('localprompts:insert:ack', { detail: { ok } }));
        } catch {
          window.dispatchEvent(new CustomEvent('localprompts:insert:ack', { detail: { ok: false } }));
        }
      },
      true,
    );
  } catch {}
})();

(() => {
  const namespace = (globalThis.PromptFlowContent = globalThis.PromptFlowContent || {});

  namespace.DEFAULT_PREFIX = '//';
  namespace.LOCAL_REFRESH_INTERVAL_MS = 400;

  namespace.sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay));

  namespace.normalizeTagKey = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();

  namespace.shortcutTags = (shortcut) => {
    if (!Array.isArray(shortcut?.tags)) return [];
    return shortcut.tags.map((tag) => String(tag || '').trim()).filter(Boolean);
  };

  namespace.composedTarget = (event) => {
    try {
      const path = event?.composedPath?.();
      if (Array.isArray(path)) {
        const element = path.find((node) => node && node.nodeType === Node.ELEMENT_NODE);
        if (element) return element;
      }
    } catch {}

    return event?.target || null;
  };

  function parentAcrossRoots(node) {
    if (!node) return null;
    if (node.parentNode) return node.parentNode;

    try {
      const root = node.getRootNode?.();
      return root?.host || null;
    } catch {
      return null;
    }
  }

  namespace.parentAcrossRoots = parentAcrossRoots;

  namespace.contentEditableRoot = (element) => {
    let current = element;
    while (current?.parentElement?.isContentEditable) current = current.parentElement;
    return current;
  };

  namespace.findEditable = (node) => {
    let current = node;

    while (current) {
      if (current.nodeType !== Node.ELEMENT_NODE) {
        current = parentAcrossRoots(current);
        continue;
      }

      const element = current;
      if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') return element;
      if (element.isContentEditable) return namespace.contentEditableRoot(element);
      current = parentAcrossRoots(element);
    }

    return null;
  };

  namespace.isEditable = (element) => {
    return Boolean(element && (element.isContentEditable || element.tagName === 'INPUT' || element.tagName === 'TEXTAREA'));
  };

  namespace.editableFromSelection = () => {
    try {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return null;

      let node = selection.getRangeAt(0).startContainer;
      while (node && node.nodeType !== Node.ELEMENT_NODE) node = parentAcrossRoots(node);

      if (node?.isContentEditable) return namespace.contentEditableRoot(node);
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') {
        return document.activeElement;
      }
    } catch {}

    return null;
  };

  namespace.textNodesInside = (root) => {
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let current;
    while ((current = walker.nextNode())) nodes.push(current);
    return nodes;
  };

  namespace.positionFromTextOffset = (root, offset) => {
    const nodes = namespace.textNodesInside(root);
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

    const textNode = document.createTextNode('');
    root.append(textNode);
    return { node: textNode, offset: 0 };
  };

  namespace.contentEditableCaretOffset = (root) => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return 0;

    const caretRange = selection.getRangeAt(0);
    const beforeCaret = document.createRange();
    beforeCaret.selectNodeContents(root);
    beforeCaret.setEnd(caretRange.startContainer, caretRange.startOffset);
    return beforeCaret.toString().length;
  };

  function copyTextInputStyles(source, target) {
    const style = getComputedStyle(source);
    const copiedProperties = [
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

    for (const property of copiedProperties) target.style[property] = style[property];
  }

  namespace.inputCaretRect = (element, position) => {
    try {
      const mirror = document.createElement('div');
      const rect = element.getBoundingClientRect();
      copyTextInputStyles(element, mirror);
      mirror.style.position = 'fixed';
      mirror.style.visibility = 'hidden';
      mirror.style.whiteSpace = 'pre-wrap';
      mirror.style.left = `${rect.left}px`;
      mirror.style.top = `${rect.top}px`;
      mirror.style.width = `${element.clientWidth}px`;
      mirror.textContent = String(element.value || '').slice(0, position);

      const marker = document.createElement('span');
      marker.textContent = '\u200b';
      mirror.append(marker);
      document.body.append(mirror);
      const markerRect = marker.getBoundingClientRect();
      mirror.remove();
      return markerRect || rect;
    } catch {
      return element.getBoundingClientRect();
    }
  };

  namespace.contentEditableCaretRect = (element) => {
    try {
      const selection = window.getSelection();
      if (selection?.rangeCount) {
        const liveRange = selection.getRangeAt(0);
        const rects = liveRange.getClientRects();
        if (rects?.length) return rects[rects.length - 1];
      }
    } catch {}

    try {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return element.getBoundingClientRect();

      const liveRange = selection.getRangeAt(0);
      const markerRange = liveRange.cloneRange();
      markerRange.collapse(true);

      const marker = document.createElement('span');
      marker.textContent = '\u200b';
      marker.style.cssText = 'display:inline-block;width:1px;height:1em;opacity:0;pointer-events:none;user-select:none;';
      markerRange.insertNode(marker);
      const rect = marker.getBoundingClientRect();
      marker.remove();

      try {
        selection.removeAllRanges();
        selection.addRange(liveRange);
      } catch {}

      return rect || element.getBoundingClientRect();
    } catch {
      return element.getBoundingClientRect();
    }
  };

  namespace.caretRect = (element, position) => {
    if (element?.isContentEditable) return namespace.contentEditableCaretRect(element);
    return namespace.inputCaretRect(element, position);
  };

  namespace.setNativeValue = (element, value) => {
    try {
      const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
      descriptor?.set?.call(element, value);
    } catch {
      element.value = value;
    }
  };

  namespace.dispatchTextInput = (element, text) => {
    try {
      element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: String(text) }));
    } catch {
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  namespace.dispatchBeforeTextInput = (element, text) => {
    try {
      element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, inputType: 'insertText', data: String(text) }));
    } catch {}
  };
})();

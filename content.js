(() => {
  'use strict';

  const DEFAULT_LANGUAGE = 'en';
  const STORAGE_KEY = 'language';
  const TRANSLATED_ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt'];
  const BUTTON_INPUT_TYPES = new Set(['button', 'submit', 'reset']);
  const IGNORED_CONTENT_SELECTOR = 'script,style,noscript,textarea,code,pre';
  const IGNORED_ATTRIBUTE_SELECTOR = 'script,style,noscript';
  const HAS_CJK = /[\u4e00-\u9fff]/;

  let dictionary = null;
  let language = null;
  let observer = null;
  let rafId = null;

  const pendingNodes = new Set();
  const pendingTexts = new Set();
  const pendingAttributes = new Map();
  const textOriginals = new Map();
  const attributeOriginals = new Map();

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function splitOuterWhitespace(text) {
    let start = 0;
    let end = text.length;
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    return {
      prefix: text.slice(0, start),
      core: text.slice(start, end),
      suffix: text.slice(end)
    };
  }

  function compileTemplate(source, target) {
    const names = [];
    let pattern = '^';
    let lastIndex = 0;
    for (const match of source.matchAll(/\{\{([^{}]+)\}\}/g)) {
      pattern += escapeRegExp(source.slice(lastIndex, match.index));
      names.push(match[1].trim());
      pattern += '([\\s\\S]+?)';
      lastIndex = match.index + match[0].length;
    }
    pattern += escapeRegExp(source.slice(lastIndex)) + '$';
    return {
      regex: new RegExp(pattern),
      names,
      target,
      length: source.length
    };
  }

  function applyTemplate(template, match) {
    const values = new Map();
    template.names.forEach((name, index) => {
      if (!values.has(name)) values.set(name, match[index + 1]);
    });
    return template.target.replace(/\{\{([^{}]+)\}\}/g, (whole, name) => {
      const key = name.trim();
      return values.has(key) ? values.get(key) : whole;
    });
  }

  async function loadDictionary() {
    const response = await fetch(browser.runtime.getURL('translations.json'));
    if (!response.ok) {
      throw new Error(`Failed to load translations.json: ${response.status}`);
    }
    const data = await response.json();
    const exact = new Map();
    for (const [source, target] of Object.entries(data.exact || {})) {
      if (typeof source !== 'string' || typeof target !== 'string') continue;
      const trimmedSource = source.trim();
      if (!trimmedSource || !target.trim()) continue;
      exact.set(trimmedSource, target);
    }
    const templates = [];
    for (const [source, target] of Object.entries(data.templates || {})) {
      if (typeof source !== 'string' || typeof target !== 'string') continue;
      const trimmedSource = source.trim();
      if (!trimmedSource || !target.trim()) continue;
      templates.push(compileTemplate(trimmedSource, target));
    }
    templates.sort((a, b) => b.length - a.length);
    return { exact, templates };
  }

  function translateCore(core) {
    if (!dictionary || !core) return null;
    const exact = dictionary.exact.get(core);
    if (exact !== undefined) return exact;
    for (const template of dictionary.templates) {
      const match = template.regex.exec(core);
      if (match) return applyTemplate(template, match);
    }
    return null;
  }

  function translateText(text) {
    const { prefix, core, suffix } = splitOuterWhitespace(text);
    if (!core) return null;
    const translated = translateCore(core);
    if (translated === null) return null;
    return prefix + translated + suffix;
  }

  function isContentSkipped(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) return false;
    if (element.isContentEditable) return true;
    if (element.closest(IGNORED_CONTENT_SELECTOR)) return true;
    const editable = element.closest('[contenteditable]');
    return Boolean(editable && editable.getAttribute('contenteditable') !== 'false');
  }

  function isAttributesSkipped(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) return true;
    return Boolean(element.closest(IGNORED_ATTRIBUTE_SELECTOR));
  }

  function translateTextNode(node) {
    if (!dictionary || language !== 'en') return;
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    if (isContentSkipped(node.parentElement)) return;
    const current = node.nodeValue || '';
    const record = textOriginals.get(node);
    if (record) {
      if (current === record.translated) return;
      const next = translateText(current);
      if (next === null) {
        textOriginals.delete(node);
        return;
      }
      record.original = current;
      record.translated = next;
      node.nodeValue = next;
      return;
    }
    const next = translateText(current);
    if (next === null) return;
    textOriginals.set(node, { original: current, translated: next });
    node.nodeValue = next;
  }

  function translateAttribute(element, attribute) {
    if (!dictionary || language !== 'en') return;
    if (!element || element.nodeType !== Node.ELEMENT_NODE) return;
    if (attribute === 'value') {
      if (element.tagName !== 'INPUT') return;
      const type = (element.getAttribute('type') || '').toLowerCase();
      if (!BUTTON_INPUT_TYPES.has(type)) return;
    }
    const current = element.getAttribute(attribute);
    if (current === null) return;
    let records = attributeOriginals.get(element);
    const record = records ? records.get(attribute) : null;
    if (record) {
      if (current === record.translated) return;
      const next = translateText(current);
      if (next === null) {
        records.delete(attribute);
        if (records.size === 0) attributeOriginals.delete(element);
        return;
      }
      record.original = current;
      record.translated = next;
      element.setAttribute(attribute, next);
      return;
    }
    const next = translateText(current);
    if (next === null) return;
    if (!records) {
      records = new Map();
      attributeOriginals.set(element, records);
    }
    records.set(attribute, { original: current, translated: next });
    element.setAttribute(attribute, next);
  }

  function processElementAttributes(element) {
    if (isAttributesSkipped(element)) return;
    for (const attribute of TRANSLATED_ATTRIBUTES) {
      if (element.hasAttribute(attribute)) translateAttribute(element, attribute);
    }
    if (element.tagName === 'INPUT') {
      const type = (element.getAttribute('type') || '').toLowerCase();
      if (BUTTON_INPUT_TYPES.has(type)) translateAttribute(element, 'value');
    }
  }

  function createWalker(root) {
    return document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) {
          if (!node.parentElement || isContentSkipped(node.parentElement)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (isContentSkipped(node)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_SKIP;
      }
    });
  }

  function scanSubtree(root) {
    if (!dictionary || language !== 'en' || !root) return;
    if (root.nodeType === Node.TEXT_NODE) {
      translateTextNode(root);
      return;
    }
    if (root.nodeType === Node.ELEMENT_NODE) {
      processElementAttributes(root);
      if (isContentSkipped(root)) return;
      const walker = createWalker(root);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
        else processElementAttributes(node);
      }
      return;
    }
    if (root.nodeType === Node.DOCUMENT_NODE || root.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
      for (const child of [...root.childNodes]) scanSubtree(child);
    }
  }

  function scheduleFlush() {
    if (rafId !== null) return;
    if (typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(flushPending);
    } else {
      rafId = window.setTimeout(flushPending, 0);
    }
  }

  function enqueueNode(node) {
    if (!node) return;
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.TEXT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    pendingNodes.add(node);
    scheduleFlush();
  }

  function enqueueText(node) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    pendingTexts.add(node);
    scheduleFlush();
  }

  function enqueueAttribute(element, attribute) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE || !attribute) return;
    let attributes = pendingAttributes.get(element);
    if (!attributes) {
      attributes = new Set();
      pendingAttributes.set(element, attributes);
    }
    attributes.add(attribute);
    scheduleFlush();
  }

  function flushPending() {
    rafId = null;
    if (!dictionary || language !== 'en') {
      pendingNodes.clear();
      pendingTexts.clear();
      pendingAttributes.clear();
      return;
    }
    const nodes = [...pendingNodes];
    const texts = [...pendingTexts];
    const attributes = [...pendingAttributes.entries()].map(([element, names]) => [element, [...names]]);
    pendingNodes.clear();
    pendingTexts.clear();
    pendingAttributes.clear();
    for (const node of nodes) {
      if (node.isConnected) scanSubtree(node);
    }
    for (const node of texts) {
      if (node.isConnected) translateTextNode(node);
    }
    for (const [element, names] of attributes) {
      if (!element.isConnected) continue;
      for (const name of names) translateAttribute(element, name);
    }
  }

  function handleMutations(records) {
    if (!dictionary || language !== 'en') return;
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) enqueueNode(node);
      } else if (record.type === 'characterData') {
        enqueueText(record.target);
      } else if (record.type === 'attributes') {
        enqueueAttribute(record.target, record.attributeName);
      }
    }
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(handleMutations);
    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATED_ATTRIBUTES, 'value']
    });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (rafId !== null) {
      if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId);
      else window.clearTimeout(rafId);
      rafId = null;
    }
    pendingNodes.clear();
    pendingTexts.clear();
    pendingAttributes.clear();
  }

  function restoreAll() {
    for (const [node, record] of textOriginals) {
      if (node.isConnected && node.nodeValue === record.translated) {
        node.nodeValue = record.original;
      }
    }
    textOriginals.clear();
    for (const [element, records] of attributeOriginals) {
      if (!element.isConnected) continue;
      for (const [attribute, record] of records) {
        if (element.getAttribute(attribute) === record.translated) {
          element.setAttribute(attribute, record.original);
        }
      }
    }
    attributeOriginals.clear();
  }

  function enableTranslation() {
    if (!dictionary) return;
    startObserver();
    scanSubtree(document.documentElement || document);
  }

  function disableTranslation() {
    stopObserver();
    restoreAll();
  }

  function applyLanguage(nextLanguage) {
    const normalized = nextLanguage === 'zh' ? 'zh' : 'en';
    if (normalized === language) {
      if (normalized === 'en' && dictionary && !observer) enableTranslation();
      return;
    }
    if (language === 'en') disableTranslation();
    language = normalized;
    if (language === 'en') enableTranslation();
  }

  function collectElementAttributes(element, add) {
    if (isAttributesSkipped(element)) return;
    for (const attribute of TRANSLATED_ATTRIBUTES) {
      if (element.hasAttribute(attribute)) add(element.getAttribute(attribute));
    }
    if (element.tagName === 'INPUT') {
      const type = (element.getAttribute('type') || '').toLowerCase();
      if (BUTTON_INPUT_TYPES.has(type) && element.hasAttribute('value')) {
        add(element.getAttribute('value'));
      }
    }
  }

  function collectUntranslated() {
    const found = new Set();
    if (!dictionary || !document.documentElement) return [];
    const add = (value) => {
      if (typeof value !== 'string') return;
      const { core } = splitOuterWhitespace(value);
      if (!core || !HAS_CJK.test(core)) return;
      if (translateCore(core) === null) found.add(core);
    };
    const root = document.documentElement;
    collectElementAttributes(root, add);
    const walker = createWalker(root);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) add(node.nodeValue);
      else collectElementAttributes(node, add);
    }
    return [...found];
  }

  function handleMessage(message) {
    if (!message || typeof message !== 'object') return undefined;
    if (message.type === 'get-status') {
      return Promise.resolve({
        language: language || DEFAULT_LANGUAGE,
        ready: Boolean(dictionary)
      });
    }
    if (message.type === 'collect-untranslated') {
      return Promise.resolve({
        strings: collectUntranslated(),
        ready: Boolean(dictionary)
      });
    }
    return undefined;
  }

  function handleStorageChange(changes, areaName) {
    if (areaName !== 'local' || !changes.language) return;
    applyLanguage(changes.language.newValue);
  }

  async function init() {
    try {
      dictionary = await loadDictionary();
    } catch (error) {
      console.warn('[Hunyuan 3D UI Translator] Failed to load dictionary', error);
      return;
    }
    let storedLanguage = DEFAULT_LANGUAGE;
    try {
      const result = await browser.storage.local.get({ [STORAGE_KEY]: DEFAULT_LANGUAGE });
      storedLanguage = result[STORAGE_KEY] ?? DEFAULT_LANGUAGE;
    } catch (error) {
      console.warn('[Hunyuan 3D UI Translator] Failed to read language preference', error);
    }
    applyLanguage(storedLanguage);
  }

  browser.runtime.onMessage.addListener(handleMessage);
  browser.storage.onChanged.addListener(handleStorageChange);
  init();
})();

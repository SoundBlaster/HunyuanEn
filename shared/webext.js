(() => {
  'use strict';

  const browserApi = typeof browser !== 'undefined' && browser && browser.runtime ? browser : null;
  const chromeApi = typeof chrome !== 'undefined' && chrome && chrome.runtime ? chrome : null;

  if (!browserApi && !chromeApi) return;

  function getLastError() {
    const api = browserApi || chromeApi;
    return api.runtime && api.runtime.lastError ? new Error(api.runtime.lastError.message) : null;
  }

  function callbackPromise(invoke) {
    return new Promise((resolve, reject) => {
      try {
        invoke((result) => {
          const error = getLastError();
          if (error) reject(error);
          else resolve(result);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  globalThis.hunyuanExt = {
    isFirefox: Boolean(browserApi),

    getURL(path) {
      return (browserApi || chromeApi).runtime.getURL(path);
    },

    onMessage(listener) {
      (browserApi || chromeApi).runtime.onMessage.addListener(listener);
    },

    onStorageChanged(listener) {
      (browserApi || chromeApi).storage.onChanged.addListener(listener);
    },

    getLocal(defaults) {
      if (browserApi) return browserApi.storage.local.get(defaults);
      return callbackPromise((callback) => chromeApi.storage.local.get(defaults, callback));
    },

    setLocal(values) {
      if (browserApi) return browserApi.storage.local.set(values);
      return callbackPromise((callback) => chromeApi.storage.local.set(values, callback));
    },

    queryActiveTab() {
      if (browserApi) {
        return browserApi.tabs.query({ active: true, currentWindow: true })
          .then((tabs) => tabs[0] || null);
      }
      return callbackPromise((callback) => chromeApi.tabs.query({ active: true, currentWindow: true }, callback))
        .then((tabs) => tabs[0] || null);
    },

    sendMessage(tabId, message) {
      if (browserApi) return browserApi.tabs.sendMessage(tabId, message);
      return callbackPromise((callback) => chromeApi.tabs.sendMessage(tabId, message, callback));
    }
  };
})();

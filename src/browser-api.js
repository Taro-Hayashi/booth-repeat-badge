(function () {
  "use strict";

  const runtime = typeof browser !== "undefined" ? browser : chrome;

  globalThis.brbBrowser = {
    api: runtime,
    runtime: runtime.runtime,
    tabs: runtime.tabs,
    sendMessage(message) {
      if (typeof browser !== "undefined") {
        return browser.runtime.sendMessage(message);
      }

      return new Promise((resolve, reject) => {
        try {
          chrome.runtime.sendMessage(message, (response) => {
            const error = chrome.runtime.lastError;
            if (error) {
              reject(error);
              return;
            }
            resolve(response);
          });
        } catch (error) {
          reject(error);
        }
      });
    },
    sendTabMessage(tabId, message) {
      if (typeof browser !== "undefined") {
        return browser.tabs.sendMessage(tabId, message);
      }

      return new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tabId, message, (response) => {
          const error = chrome.runtime.lastError;
          if (error) {
            reject(error);
            return;
          }
          resolve(response);
        });
      });
    },
    queryTabs(query) {
      if (typeof browser !== "undefined") {
        return browser.tabs.query(query);
      }

      return new Promise((resolve) => {
        chrome.tabs.query(query, resolve);
      });
    },
    storageGet(keys) {
      if (typeof browser !== "undefined") {
        return browser.storage.local.get(keys);
      }

      return new Promise((resolve) => {
        chrome.storage.local.get(keys, resolve);
      });
    },
    storageSet(items) {
      if (typeof browser !== "undefined") {
        return browser.storage.local.set(items);
      }

      return new Promise((resolve, reject) => {
        chrome.storage.local.set(items, () => {
          const error = chrome.runtime.lastError;
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
    storageRemove(keys) {
      if (typeof browser !== "undefined") {
        return browser.storage.local.remove(keys);
      }

      return new Promise((resolve, reject) => {
        chrome.storage.local.remove(keys, () => {
          const error = chrome.runtime.lastError;
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    }
  };
})();

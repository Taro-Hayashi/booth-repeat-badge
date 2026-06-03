"use strict";

const api = typeof browser !== "undefined" ? browser : chrome;
const CACHE_KEY = "brb:orderCache";
const SETTINGS_KEY = "brb:settings";
const DEFAULT_SETTINGS = {
  autoFetch: true,
  showNewBadge: false
};
const MAX_CONCURRENT = 1;

const queue = [];
const queued = new Set();
let activeCount = 0;

function storageGet(keys) {
  if (typeof browser !== "undefined") {
    return browser.storage.local.get(keys);
  }
  return chrome.storage.local.get(keys);
}

function storageSet(items) {
  if (typeof browser !== "undefined") {
    return browser.storage.local.set(items);
  }
  return chrome.storage.local.set(items);
}

async function storageRemove(keys) {
  if (typeof browser !== "undefined") {
    return browser.storage.local.remove(keys);
  }
  return chrome.storage.local.remove(keys);
}

function tabsQuery(query) {
  if (typeof browser !== "undefined") {
    return browser.tabs.query(query);
  }
  return new Promise((resolve) => {
    chrome.tabs.query(query, resolve);
  });
}

function tabsSendMessage(tabId, message) {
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
}

async function getSettings() {
  const values = await storageGet(SETTINGS_KEY);
  return Object.assign({}, DEFAULT_SETTINGS, values[SETTINGS_KEY] || {});
}

async function setSettings(settings) {
  const current = await getSettings();
  const next = Object.assign({}, current, settings || {});
  await storageSet({ [SETTINGS_KEY]: next });
  return next;
}

async function getCache() {
  const values = await storageGet(CACHE_KEY);
  return values[CACHE_KEY] || {};
}

async function setCache(cache) {
  await storageSet({ [CACHE_KEY]: cache });
}

function orderStatusFromCache(cache, orderId) {
  const item = cache[orderId];
  if (!item) return { state: "unknown" };
  if (item.isRepeat === true) return { state: "repeat", checkedAt: item.checkedAt };
  if (item.isRepeat === false) return { state: "single", checkedAt: item.checkedAt };
  return { state: "error", checkedAt: item.checkedAt, note: item.note };
}

function getAttribute(source, name) {
  const pattern = new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i");
  const match = source.match(pattern);
  return match ? match[1] : null;
}

function stripTags(source) {
  return decodeHtml(source.replace(/<[^>]*>/g, "")).replace(/\s+/g, "");
}

function decodeHtml(source) {
  return source
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function extractLinks(html) {
  const links = [];
  const pattern = /<a\b[^>]*>[\s\S]*?<\/a>/gi;
  let match = pattern.exec(html);

  while (match) {
    const source = match[0];
    const href = getAttribute(source, "href");
    if (href) {
      links.push({
        href: decodeHtml(href),
        text: stripTags(source)
      });
    }
    match = pattern.exec(html);
  }

  return links;
}

function extractOrderIds(html, currentOrderId) {
  const ids = new Set();

  for (const link of extractLinks(html)) {
    const orderId = getOrderIdFromHref(link.href);
    if (orderId && orderId !== currentOrderId) ids.add(orderId);
  }

  const hrefPattern = /href\s*=\s*["'](?:https:\/\/manage\.booth\.pm)?\/orders\/(\d+)(?:[?#][^"']*)?["']/gi;
  let hrefMatch = hrefPattern.exec(html);
  while (hrefMatch) {
    if (hrefMatch[1] !== currentOrderId) ids.add(hrefMatch[1]);
    hrefMatch = hrefPattern.exec(html);
  }

  return Array.from(ids);
}

function getOrderIdFromHref(href) {
  try {
    const url = new URL(href, "https://manage.booth.pm");
    const match = url.pathname.match(/^\/orders\/(\d+)$/);
    return match ? match[1] : null;
  } catch (_error) {
    return null;
  }
}

function findBuyerOrdersUrl(html) {
  const links = extractLinks(html);
  const userOrdersLinks = links.filter((link) => {
    const url = new URL(link.href, "https://manage.booth.pm");
    return url.pathname === "/orders" && url.searchParams.has("user_uuid");
  });
  const candidates = userOrdersLinks.filter((link) => link.text.includes("購入者") && link.text.includes("注文"));
  const link = candidates[0] || userOrdersLinks[0];
  return link ? new URL(link.href, "https://manage.booth.pm").href : null;
}

async function hashUserCode(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function fetchHtml(url) {
  const response = await fetch(url, {
    credentials: "include",
    redirect: "follow"
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.text();
}

async function checkOrder(orderId) {
  const detailUrl = `https://manage.booth.pm/orders/${encodeURIComponent(orderId)}`;
  const detailHtml = await fetchHtml(detailUrl);

  const buyerOrdersUrl = findBuyerOrdersUrl(detailHtml);

  if (!buyerOrdersUrl) {
    throw new Error("buyer_orders_url_not_found");
  }

  const buyerUrl = new URL(buyerOrdersUrl);
  const userCode = await hashUserCode(`${buyerUrl.pathname}${buyerUrl.search}`);
  const buyerOrdersHtml = await fetchHtml(buyerOrdersUrl);

  if (!buyerOrdersHtml.includes("manage-list-table") && !buyerOrdersHtml.includes("注文番号")) {
    throw new Error("buyer_orders_page_not_confirmed");
  }

  const otherOrderIds = extractOrderIds(buyerOrdersHtml, orderId);

  return {
    orderId,
    userCode,
    isRepeat: otherOrderIds.length > 0,
    checkedAt: new Date().toISOString()
  };
}

async function saveResult(result) {
  const cache = await getCache();
  cache[result.orderId] = result;
  await setCache(cache);
}

async function notifyOrderUpdated(orderId) {
  const tabs = await tabsQuery({
    url: "https://manage.booth.pm/orders*"
  });

  for (const tab of tabs) {
    if (tab.id) {
      tabsSendMessage(tab.id, { type: "brb:orderUpdated", orderId }).catch(() => {});
    }
  }
}

function processQueue() {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const orderId = queue.shift();
    queued.delete(orderId);
    activeCount += 1;

    checkOrder(orderId)
      .then(saveResult)
      .catch(async (error) => {
        const cache = await getCache();
        cache[orderId] = {
          orderId,
          isRepeat: null,
          checkedAt: new Date().toISOString(),
          note: String(error)
        };
        await setCache(cache);
      })
      .finally(() => {
        activeCount -= 1;
        notifyOrderUpdated(orderId).catch(() => {});
        processQueue();
      });
  }
}

function queueOrder(orderId) {
  if (!orderId || queued.has(orderId)) return;
  queued.add(orderId);
  queue.push(orderId);
  processQueue();
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "brb:getSettings") {
    getSettings().then((settings) => sendResponse({ settings }));
    return true;
  }

  if (message.type === "brb:setSettings") {
    setSettings(message.settings).then((settings) => sendResponse({ settings }));
    return true;
  }

  if (message.type === "brb:getOrderStatus") {
    getCache().then((cache) => {
      sendResponse({ status: orderStatusFromCache(cache, message.orderId) });
    });
    return true;
  }

  if (message.type === "brb:saveOrderResult") {
    saveResult(message.result).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "brb:queueOrder") {
    queueOrder(message.orderId);
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "brb:clearCache") {
    storageRemove(CACHE_KEY).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "brb:getCacheSummary") {
    getCache().then((cache) => {
      const values = Object.values(cache);
      const errors = values
        .filter((item) => item.isRepeat !== true && item.isRepeat !== false)
        .map((item) => ({
          orderId: item.orderId,
          note: item.note || "unknown_error",
          checkedAt: item.checkedAt
        }))
        .sort((a, b) => String(b.checkedAt || "").localeCompare(String(a.checkedAt || "")));
      sendResponse({
        total: values.length,
        repeat: values.filter((item) => item.isRepeat === true).length,
        single: values.filter((item) => item.isRepeat === false).length,
        error: errors.length,
        errors: errors.slice(0, 3)
      });
    });
    return true;
  }

  return false;
});

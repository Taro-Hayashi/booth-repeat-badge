(function () {
  "use strict";

  const STATE = {
    unknown: "unknown",
    checking: "checking",
    repeat: "repeat",
    single: "single",
    error: "error"
  };

  const pendingOrderIds = new Set();
  const sessionStatuses = new Map();
  const checkQueue = [];
  const CACHE_KEY = "brb:orderCache";
  const CHECK_INTERVAL_MS = 1000;
  let observer = null;
  let scanTimer = 0;
  let processTimer = 0;
  let activeChecks = 0;
  const MAX_CONCURRENT_CHECKS = 1;

  function isOrderListPage() {
    return location.origin === "https://manage.booth.pm" && location.pathname === "/orders";
  }

  function getOrderIdFromHref(href) {
    try {
      const url = new URL(href, location.origin);
      const match = url.pathname.match(/^\/orders\/(\d+)$/);
      return match ? match[1] : null;
    } catch (_error) {
      return null;
    }
  }

  function decodeHtml(source) {
    return source
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
  }

  function getAttribute(source, name) {
    const pattern = new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i");
    const match = source.match(pattern);
    return match ? match[1] : null;
  }

  function stripTags(source) {
    return decodeHtml(source.replace(/<[^>]*>/g, "")).replace(/\s+/g, "");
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

  function findBuyerOrdersUrl(html) {
    const links = extractLinks(html);
    const userOrdersLinks = links.filter((link) => {
      const url = new URL(link.href, location.origin);
      return url.pathname === "/orders" && url.searchParams.has("user_uuid");
    });
    const candidates = userOrdersLinks.filter((link) => link.text.includes("購入者") && link.text.includes("注文"));
    const link = candidates[0] || userOrdersLinks[0];
    return link ? new URL(link.href, location.origin).href : null;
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

  function getRenderedHtmlFromFrame(frame) {
    const documentElement = frame.contentDocument && frame.contentDocument.documentElement;
    return documentElement ? documentElement.outerHTML : "";
  }

  function loadRenderedHtml(url, isReady) {
    return new Promise((resolve, reject) => {
      const frame = document.createElement("iframe");
      const timeoutMs = 12000;
      const startedAt = Date.now();
      let timer = 0;

      function cleanup() {
        window.clearTimeout(timer);
        frame.remove();
      }

      function poll() {
        try {
          const html = getRenderedHtmlFromFrame(frame);
          if (html && isReady(html, frame.contentDocument)) {
            cleanup();
            resolve(html);
            return;
          }

          if (Date.now() - startedAt > timeoutMs) {
            cleanup();
            reject(new Error("rendered_page_timeout"));
            return;
          }
        } catch (error) {
          cleanup();
          reject(error);
          return;
        }

        timer = window.setTimeout(poll, 250);
      }

      frame.style.position = "fixed";
      frame.style.left = "-10000px";
      frame.style.top = "-10000px";
      frame.style.width = "1px";
      frame.style.height = "1px";
      frame.style.opacity = "0";
      frame.style.pointerEvents = "none";
      frame.setAttribute("aria-hidden", "true");
      frame.addEventListener("load", poll);
      frame.src = url;
      document.body.appendChild(frame);
      timer = window.setTimeout(poll, 500);
    });
  }

  async function loadDetailHtml(orderId) {
    const detailUrl = new URL(`/orders/${encodeURIComponent(orderId)}`, location.origin).href;

    try {
      const html = await fetchHtml(detailUrl);
      if (findBuyerOrdersUrl(html)) return html;
    } catch (_error) {
      // Fall through to rendered iframe loading.
    }

    return loadRenderedHtml(detailUrl, (html) => Boolean(findBuyerOrdersUrl(html))).catch((error) => {
      throw new Error(`buyer_orders_url_not_found: ${error.message}`);
    });
  }

  async function loadBuyerOrdersHtml(url) {
    try {
      const html = await fetchHtml(url);
      if (html.includes("manage-list-table") || html.includes("注文番号")) return html;
    } catch (_error) {
      // Fall through to rendered iframe loading.
    }

    return loadRenderedHtml(url, (html) => html.includes("manage-list-table") || html.includes("注文番号")).catch((error) => {
      throw new Error(`buyer_orders_page_not_confirmed: ${error.message}`);
    });
  }

  async function checkOrderInPageContext(orderId) {
    const detailHtml = await loadDetailHtml(orderId);

    const buyerOrdersUrl = findBuyerOrdersUrl(detailHtml);
    if (!buyerOrdersUrl) {
      throw new Error("buyer_orders_url_not_found");
    }

    const buyerUrl = new URL(buyerOrdersUrl);
    const userCode = await hashUserCode(`${buyerUrl.pathname}${buyerUrl.search}`);
    const buyerOrdersHtml = await loadBuyerOrdersHtml(buyerOrdersUrl);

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

  function getOrderIdFromElement(element) {
    const link = element.querySelector('a.link-ext[href*="/orders/"]') || element.querySelector('a[href*="/orders/"]');
    if (!link) return null;
    return getOrderIdFromHref(link.href);
  }

  function findOrderCards() {
    const boothCards = Array.from(document.querySelectorAll(".manage-orders > .manage-list-table"));
    if (boothCards.length > 0) return boothCards;

    const links = Array.from(document.querySelectorAll('a.link-ext[href*="/orders/"], a[href*="/orders/"]'));
    return Array.from(new Set(links.map((link) => link.closest(".manage-list-table")).filter(Boolean)));
  }

  function findPaidLabel(card) {
    const boothLabel = card.querySelector(".badge.paid");
    if (boothLabel && boothLabel.textContent.trim() === "支払済み") return boothLabel;

    const candidates = Array.from(card.querySelectorAll("span, div, p, strong, b"));
    return candidates.find((element) => element.textContent.trim() === "支払済み") || null;
  }

  function ensureBadge(paidLabel, state, note) {
    const labelRow = paidLabel.parentElement || paidLabel;
    const existing = labelRow.querySelector(".brb-repeat-badge");

    if (state !== STATE.repeat && state !== STATE.checking && state !== STATE.single && state !== STATE.error) {
      if (existing) existing.remove();
      return null;
    }

    const badge = existing || document.createElement("span");
    badge.className = "badge m-0 brb-repeat-badge";
    badge.dataset.brbState = state;
    badge.textContent = state === STATE.repeat ? "リピーター" : state === STATE.single ? "新規" : state === STATE.error ? "失敗" : "確認中";
    badge.title = note || "";

    if (!existing) {
      paidLabel.insertAdjacentElement("afterend", badge);
    }

    return badge;
  }

  async function getSettings() {
    const response = await globalThis.brbBrowser.sendMessage({ type: "brb:getSettings" });
    return response && response.settings ? response.settings : { autoFetch: true, showNewBadge: false };
  }

  async function getCachedOrderStatus(orderId) {
    const values = await globalThis.brbBrowser.storageGet(CACHE_KEY);
    const cache = values[CACHE_KEY] || {};
    const item = cache[orderId];
    if (!item) return { state: STATE.unknown };
    if (item.isRepeat === true) return { state: STATE.repeat, checkedAt: item.checkedAt };
    if (item.isRepeat === false) return { state: STATE.single, checkedAt: item.checkedAt };
    return { state: STATE.error, checkedAt: item.checkedAt, note: item.note };
  }

  async function saveOrderResult(result) {
    const values = await globalThis.brbBrowser.storageGet(CACHE_KEY);
    const cache = values[CACHE_KEY] || {};
    cache[result.orderId] = result;
    await globalThis.brbBrowser.storageSet({ [CACHE_KEY]: cache });
  }

  function processCheckQueue() {
    window.clearTimeout(processTimer);
    processTimer = 0;

    while (activeChecks < MAX_CONCURRENT_CHECKS && checkQueue.length > 0) {
      const orderId = checkQueue.shift();
      activeChecks += 1;

      checkOrderInPageContext(orderId)
        .then((result) => {
          sessionStatuses.set(orderId, {
            state: result.isRepeat ? STATE.repeat : STATE.single,
            checkedAt: result.checkedAt
          });
          return saveOrderResult(result);
        })
        .catch((error) => {
          const result = {
            orderId,
            isRepeat: null,
            checkedAt: new Date().toISOString(),
            note: String(error)
          };
          sessionStatuses.set(orderId, {
            state: STATE.error,
            checkedAt: result.checkedAt,
            note: result.note
          });
          return saveOrderResult(result).catch(() => {});
        })
        .finally(() => {
          activeChecks -= 1;
          pendingOrderIds.delete(orderId);
          scheduleScan();
          if (checkQueue.length > 0) {
            processTimer = window.setTimeout(processCheckQueue, CHECK_INTERVAL_MS);
          }
        });
    }
  }

  function enqueueOrderCheck(orderId) {
    if (!orderId || pendingOrderIds.has(orderId) || checkQueue.includes(orderId)) return;
    pendingOrderIds.add(orderId);
    checkQueue.push(orderId);
    if (activeChecks === 0 && !processTimer) {
      processCheckQueue();
    }
  }

  function visibleState(status, showNewBadge) {
    if (status.state === STATE.single && !showNewBadge) {
      return Object.assign({}, status, { state: STATE.unknown });
    }
    return status;
  }

  async function refreshOrder(orderId, paidLabel, autoFetch, forceFetch, showNewBadge) {
    if (forceFetch) {
      sessionStatuses.delete(orderId);
      ensureBadge(paidLabel, STATE.checking);
      enqueueOrderCheck(orderId);
      return;
    }

    const sessionStatus = sessionStatuses.get(orderId);
    if (sessionStatus) {
      const status = visibleState(sessionStatus, showNewBadge);
      ensureBadge(paidLabel, status.state, status.note);
      return;
    }

    if (pendingOrderIds.has(orderId)) {
      ensureBadge(paidLabel, STATE.checking);
      return;
    }

    const status = await getCachedOrderStatus(orderId);

    const visibleStatus = visibleState(status, showNewBadge);
    ensureBadge(paidLabel, visibleStatus.state, visibleStatus.note);

    if (status.state === STATE.unknown && autoFetch && !pendingOrderIds.has(orderId)) {
      ensureBadge(paidLabel, STATE.checking);
      enqueueOrderCheck(orderId);
    }
  }

  async function scanOrders(options = {}) {
    if (!isOrderListPage()) return;

    const settings = await getSettings();
    const autoFetch = options.forceFetch || settings.autoFetch !== false;
    const forceFetch = options.forceFetch === true;
    const showNewBadge = settings.showNewBadge === true;
    const cards = findOrderCards();

    for (const card of cards) {
      const orderId = getOrderIdFromElement(card);
      if (!orderId) continue;

      const paidLabel = findPaidLabel(card);
      if (!paidLabel) continue;

      card.dataset.brbOrderId = orderId;
      await refreshOrder(orderId, paidLabel, autoFetch, forceFetch, showNewBadge);
    }
  }

  function scheduleScan() {
    window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(() => {
      scanOrders().catch(() => {});
    }, 250);
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  globalThis.brbScanOrders = scanOrders;

  globalThis.brbBrowser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "brb:scanCurrentPage") return false;
    scanOrders({ forceFetch: message.forceFetch === true })
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  });

  globalThis.brbBrowser.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "brb:orderUpdated") return;
    pendingOrderIds.delete(message.orderId);
    scheduleScan();
  });

  if (isOrderListPage()) {
    scanOrders().catch(() => {});
    startObserver();
  }
})();

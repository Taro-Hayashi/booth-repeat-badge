(function () {
  "use strict";

  const autoFetch = document.getElementById("autoFetch");
  const showNewBadge = document.getElementById("showNewBadge");
  const scan = document.getElementById("scan");
  const clear = document.getElementById("clear");
  const summary = document.getElementById("summary");
  const status = document.getElementById("status");
  const CACHE_KEY = "brb:orderCache";

  function sendMessage(message) {
    return globalThis.brbBrowser.sendMessage(message);
  }

  async function getActiveOrderListTab() {
    const tabs = await globalThis.brbBrowser.queryTabs({
      active: true,
      currentWindow: true
    });
    return tabs.find((tab) => {
      try {
        const url = new URL(tab.url);
        return url.origin === "https://manage.booth.pm" && url.pathname === "/orders";
      } catch (_error) {
        return false;
      }
    });
  }

  async function loadSummary() {
    const values = await globalThis.brbBrowser.storageGet(CACHE_KEY);
    const cache = values[CACHE_KEY] || {};
    const items = Object.values(cache);
    const repeat = items.filter((item) => item && item.isRepeat === true).length;
    const single = items.filter((item) => item && item.isRepeat === false).length;
    const errors = items
      .filter((item) => !item || (item.isRepeat !== true && item.isRepeat !== false))
      .map((item) => ({
        orderId: item && item.orderId,
        note: item && item.note ? item.note : "unknown_error",
        checkedAt: item && item.checkedAt
      }))
      .sort((a, b) => String(b.checkedAt || "").localeCompare(String(a.checkedAt || "")));

    summary.textContent = `キャッシュ: ${items.length}件 / 新規: ${single}件 / リピーター: ${repeat}件 / 失敗: ${errors.length}件`;

    if (errors.length > 0) {
      const error = errors[0];
      status.textContent = `直近の失敗: ${error.orderId || "-"} / ${error.note || "unknown_error"}`;
    }
  }

  async function loadSettings() {
    const response = await sendMessage({ type: "brb:getSettings" });
    autoFetch.checked = response.settings.autoFetch !== false;
    showNewBadge.checked = response.settings.showNewBadge === true;
  }

  autoFetch.addEventListener("change", async () => {
    await sendMessage({
      type: "brb:setSettings",
      settings: { autoFetch: autoFetch.checked }
    });
    status.textContent = autoFetch.checked ? "自動取得を有効にしました。" : "自動取得を無効にしました。";
  });

  showNewBadge.addEventListener("change", async () => {
    await sendMessage({
      type: "brb:setSettings",
      settings: { showNewBadge: showNewBadge.checked }
    });
    status.textContent = showNewBadge.checked ? "新規バッジを表示します。" : "新規バッジを非表示にしました。";

    const tab = await getActiveOrderListTab();
    if (tab && tab.id) {
      await globalThis.brbBrowser.sendTabMessage(tab.id, { type: "brb:scanCurrentPage", forceFetch: false }).catch(() => {});
    }
  });

  scan.addEventListener("click", async () => {
    const tab = await getActiveOrderListTab();
    if (!tab || !tab.id) {
      status.textContent = "注文一覧ページを開いてから実行してください。";
      return;
    }

    await globalThis.brbBrowser.sendTabMessage(tab.id, { type: "brb:scanCurrentPage", forceFetch: true });
    status.textContent = "未判定注文の取得を開始しました。";
    await new Promise((resolve) => setTimeout(resolve, 500));
    await loadSummary();
  });

  clear.addEventListener("click", async () => {
    await globalThis.brbBrowser.storageRemove(CACHE_KEY);
    status.textContent = "キャッシュを削除しました。";
    await loadSummary();
  });

  Promise.all([loadSettings(), loadSummary()]).catch((error) => {
    status.textContent = String(error);
  });
})();

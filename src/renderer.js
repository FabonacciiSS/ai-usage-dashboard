const STORAGE_KEY = "ai-usage-dashboard-v2";

const els = {
  codexPrimaryLabel: document.querySelector("#codexPrimaryLabel"),
  codexWeekLabel: document.querySelector("#codexWeekLabel"),
  codexH5Used: document.querySelector("#codexH5Used"),
  codexH5Progress: document.querySelector("#codexH5Progress"),
  codexH5Remaining: document.querySelector("#codexH5Remaining"),
  codexWeekUsed: document.querySelector("#codexWeekUsed"),
  codexWeekProgress: document.querySelector("#codexWeekProgress"),
  codexWeekRemaining: document.querySelector("#codexWeekRemaining"),
  car360Used: document.querySelector("#car360Used"),
  car360Progress: document.querySelector("#car360Progress"),
  car360Remaining: document.querySelector("#car360Remaining"),
  deepseekBalance: document.querySelector("#deepseekBalance"),
  deepseekStatus: document.querySelector("#deepseekStatus"),
  zenBalance: document.querySelector("#zenBalance"),
  zenStatus: document.querySelector("#zenStatus"),
  goGithubAccount: document.querySelector("#goGithubAccount"),
  goGithubWindows: document.querySelector("#goGithubWindows"),
  goGithubEmpty: document.querySelector("#goGithubEmpty"),
  goGmailAccount: document.querySelector("#goGmailAccount"),
  goGmailWindows: document.querySelector("#goGmailWindows"),
  goGmailEmpty: document.querySelector("#goGmailEmpty"),
  goGithubReconnect: document.querySelector("#goGithubReconnect"),
  goGmailReconnect: document.querySelector("#goGmailReconnect"),
  codexSourceStatus: document.querySelector("#codexSourceStatus"),
  car360SourceStatus: document.querySelector("#car360SourceStatus"),
  deepseekSourceStatus: document.querySelector("#deepseekSourceStatus"),
  zenSourceStatus: document.querySelector("#zenSourceStatus"),
  goGithubSourceStatus: document.querySelector("#goGithubSourceStatus"),
  goGmailSourceStatus: document.querySelector("#goGmailSourceStatus"),
  updatedAt: document.querySelector("#updatedAt"),
  syncAllButton: document.querySelector("#syncAllButton"),
  themeToggleButton: document.querySelector("#themeToggleButton"),
  codexReconnect: document.querySelector("#codexReconnect"),
  zenReconnect: document.querySelector("#zenReconnect"),
  apiKeyForm: document.querySelector("#apiKeyForm"),
  apiKeyInput: document.querySelector("#apiKeyInput"),
  apiKeySubmit: document.querySelector("#apiKeySubmit"),
  apiKeyMessage: document.querySelector("#apiKeyMessage"),
  customKeysGrid: document.querySelector("#customKeysGrid"),
  customKeysEmpty: document.querySelector("#customKeysEmpty")
};

let state = loadState();

function isSameLocalDay(left, right = new Date()) {
  const date = left ? new Date(left) : null;
  if (!date || Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === right.getFullYear() &&
    date.getMonth() === right.getMonth() &&
    date.getDate() === right.getDate()
  );
}

function localDayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function loadState() {
  try {
    const cached = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    if (!cached.car360?.dataDate || cached.car360.dataDate !== localDayKey()) {
      delete cached.car360;
    }
    return cached;
  } catch {
    return {};
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function formatNumber(value) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value || 0);
}

function formatCompactNumber(value) {
  const n = Number(value) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return formatNumber(n);
}

function formatCompactCurrency(value, currency) {
  const symbol = { USD: "$", CNY: "¥" }[currency] || "";
  return `${symbol}${Number(value).toFixed(2)}`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatDateTime(value) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function tone(percent) {
  if (percent >= 90) return "danger";
  if (percent >= 70) return "warn";
  return "good";
}

function setProgress(element, percent) {
  const value = clamp(Number(percent) || 0, 0, 100);
  element.style.width = `${value}%`;
  element.dataset.tone = tone(value);
}

function codexWindowLabel(window, fallback) {
  const seconds = Number(window?.limit_window_seconds) || 0;
  if (seconds === 18000) return "5 hours";
  if (seconds === 604800) return "weekly";
  if (seconds >= 2592000) return "monthly";
  if (seconds >= 86400) return `${Math.round(seconds / 86400)} days`;
  if (seconds >= 3600) return `${Math.round(seconds / 3600)} hours`;
  return fallback;
}

function renderCodex() {
  const snapshot = state.codex;
  const primary = snapshot?.ok ? snapshot.data?.rate_limit?.primary_window : null;
  const weekly = snapshot?.ok ? snapshot.data?.rate_limit?.secondary_window : null;
  if (els.codexPrimaryLabel) {
    els.codexPrimaryLabel.textContent = `ChatGPT Codex · ${primary ? codexWindowLabel(primary, "5 hours") : "5 hours"}`;
    els.codexWeekLabel.textContent = `ChatGPT Codex · ${weekly ? codexWindowLabel(weekly, "weekly") : "weekly"}`;
  }
  if (!primary) {
    els.codexH5Used.textContent = "--";
    els.codexH5Remaining.textContent = snapshot?.error || "Unavailable";
    setProgress(els.codexH5Progress, 0);
    els.codexWeekUsed.textContent = "--";
    els.codexWeekRemaining.textContent = snapshot?.error || "Unavailable";
    setProgress(els.codexWeekProgress, 0);
    els.codexSourceStatus.textContent = "Unavailable";
    els.codexSourceStatus.className = "status-warn";
    return;
  }
  els.codexH5Used.textContent = `${primary.used_percent || 0}%`;
  els.codexH5Remaining.textContent = `Resets in ${formatDuration(primary.reset_after_seconds)}`;
  setProgress(els.codexH5Progress, primary.used_percent);
  if (weekly) {
    els.codexWeekUsed.textContent = `${weekly.used_percent || 0}%`;
    els.codexWeekRemaining.textContent = `Resets in ${formatDuration(weekly.reset_after_seconds)}`;
    setProgress(els.codexWeekProgress, weekly.used_percent);
  } else {
    els.codexWeekUsed.textContent = "--";
    els.codexWeekRemaining.textContent = "Not available on this plan";
    setProgress(els.codexWeekProgress, 0);
  }
  const plan = snapshot.data?.plan_type ? ` · ${snapshot.data.plan_type} plan` : "";
  els.codexSourceStatus.textContent = snapshot.syncError
    ? `Last sync failed · showing ${formatDateTime(snapshot.generatedAt)}`
    : `Synced ${formatDateTime(snapshot.generatedAt)}${plan}`;
  els.codexSourceStatus.className = snapshot.syncError ? "status-warn" : "status-good";
}

function renderCar360() {
  const snapshot = state.car360;
  const data = snapshot?.ok ? snapshot.data : null;
  if (!data) {
    els.car360Used.textContent = "--";
    setProgress(els.car360Progress, 0);
    els.car360Remaining.textContent = snapshot?.error || "Syncing current day…";
    els.car360SourceStatus.textContent = "Unavailable";
    els.car360SourceStatus.className = "status-warn";
    return;
  }
  const limit = Number(data.subscription?.daily_limit_usd) || 100;
  const used = Number(data.subscription?.daily_usage_usd) || 0;
  const percent = limit > 0 ? (used / limit) * 100 : 0;
  els.car360Used.innerHTML = `<span class="nowrap">${formatCompactCurrency(used, "USD")} <span class="divider">/</span> ${formatCompactCurrency(limit, "USD")}</span>`;
  els.car360Remaining.textContent = `${formatCompactCurrency(data.remaining, "USD")} left · ${formatNumber(data.usage?.today?.requests)} requests`;
  setProgress(els.car360Progress, percent);
  els.car360SourceStatus.textContent = snapshot.syncError
    ? `Last sync failed · showing ${formatDateTime(snapshot.generatedAt)}`
    : `Synced ${formatDateTime(snapshot.generatedAt)}`;
  els.car360SourceStatus.className = snapshot.syncError ? "status-warn" : "status-good";
}

function renderDeepSeek() {
  const snapshot = state.deepseek;
  const info = snapshot?.ok ? snapshot.data?.balance_infos?.[0] : null;
  if (!info) {
    els.deepseekBalance.textContent = "--";
    els.deepseekStatus.textContent = snapshot?.error || "Unavailable";
    els.deepseekSourceStatus.textContent = "Unavailable";
    els.deepseekSourceStatus.className = "status-warn";
    return;
  }
  const currency = info.currency === "CNY" ? "CNY" : info.currency || "USD";
  els.deepseekBalance.innerHTML = `<span class="nowrap">${formatCompactCurrency(info.total_balance, currency)}</span>`;
  els.deepseekStatus.textContent = snapshot.data.is_available ? "API available" : "API unavailable";
  els.deepseekSourceStatus.textContent = snapshot.syncError
    ? `Last sync failed · showing ${formatDateTime(snapshot.generatedAt)}`
    : `Synced ${formatDateTime(snapshot.generatedAt)}`;
  els.deepseekSourceStatus.className = snapshot.syncError || !snapshot.data.is_available ? "status-warn" : "status-good";
}

function renderZen() {
  const snapshot = state.zen;
  if (!snapshot?.ok) {
    els.zenBalance.textContent = "--";
    els.zenStatus.textContent = snapshot?.needsLogin ? "Gmail login needed" : snapshot?.error || "Unavailable";
    els.zenSourceStatus.textContent = snapshot?.needsLogin ? "Login needed" : "Unavailable";
    els.zenSourceStatus.className = "status-warn";
    return;
  }
  els.zenBalance.innerHTML = `<span class="nowrap">${formatCompactCurrency(snapshot.balanceUsd, "USD")}</span>`;
  if (snapshot.syncError) {
    els.zenStatus.textContent = `${snapshot.syncError} · click Reconnect`;
  } else {
    els.zenStatus.textContent = snapshot.mode === "pay-as-you-go" ? "Pay-as-you-go" : "Prepaid balance";
  }
  els.zenSourceStatus.textContent = snapshot.syncError
    ? `Last sync failed · showing ${formatDateTime(snapshot.generatedAt)}`
    : `Synced ${formatDateTime(snapshot.generatedAt)}`;
  els.zenSourceStatus.className = snapshot.syncError ? "status-warn" : "status-good";
}

function renderGoWindow(entry, label) {
  const percent = Number(entry.usagePercent) || 0;
  const resetText =
    entry.resetInSec === null || entry.resetInSec === undefined
      ? "no active window"
      : `resets in ${formatDuration(entry.resetInSec)}`;
  const element = document.createElement("div");
  element.className = "usage-window";
  element.innerHTML = `
    <div class="row-top">
      <span class="row-title">${label}</span>
      <strong>${percent.toFixed(1)}%</strong>
    </div>
    <div class="progress"><span data-tone="${tone(percent)}" style="width:${clamp(percent, 0, 100)}%"></span></div>
    <div class="row-meta"><span class="amount">${formatCompactNumber(entry.usage)}</span> <span class="divider">/</span> <span class="amount">${formatCompactNumber(entry.limit)}</span> · ${resetText}</div>
  `;
  return element;
}

function renderGoAccount(label, snapshot, accountEl, windowsEl, emptyEl, statusEl) {
  windowsEl.innerHTML = "";
  if (!snapshot?.ok) {
    accountEl.textContent = "Not connected";
    accountEl.classList.remove("connected");
    emptyEl.textContent = snapshot?.error || "Session not imported";
    emptyEl.style.display = "grid";
    statusEl.textContent = snapshot?.needsLogin ? "Login needed" : "Unavailable";
    statusEl.className = "status-warn";
    return;
  }
  accountEl.textContent = label;
  accountEl.classList.add("connected");
  emptyEl.style.display = "none";
  windowsEl.append(
    renderGoWindow(snapshot.rolling, "5 hours"),
    renderGoWindow(snapshot.weekly, "Weekly"),
    renderGoWindow(snapshot.monthly, "Monthly")
  );
  statusEl.textContent = `Synced ${formatDateTime(snapshot.generatedAt)}`;
  statusEl.className = "status-good";
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderCustomKeyCard(item) {
  const el = document.createElement("article");
  el.className = "custom-key-card";
  const head = `
    <div class="ck-head">
      <div class="ck-title">
        <span class="ck-provider">${escapeHtml(item.providerName || item.providerId || "API key")}</span>
        <span class="ck-key">${escapeHtml(item.maskedKey || "")}</span>
      </div>
      <button type="button" class="secondary small ck-remove" data-key-id="${escapeHtml(item.id)}">Remove</button>
    </div>
  `;
  let body = "";
  if (item.ok) {
    if (item.kind === "balance") {
      body = `<strong class="ck-value">${formatCompactCurrency(item.balance, item.currency)}</strong>
        <small class="ck-note">${escapeHtml(item.note || "Balance")}</small>`;
    } else if (item.kind === "catalog") {
      body = `<strong class="ck-value">${formatNumber(item.modelCount)} models</strong>
        <small class="ck-note">${escapeHtml(item.note || "Key valid")}</small>`;
    } else {
      body = `<strong class="ck-value">${escapeHtml(item.note || "Available")}</strong>`;
    }
  } else {
    body = `<strong class="ck-value">--</strong>
      <small class="ck-note status-warn">${escapeHtml(item.syncError || item.error || "Unavailable")}</small>`;
  }
  const foot = item.ok
    ? item.syncError
      ? `Last sync failed · showing ${formatDateTime(item.generatedAt)}`
      : `Synced ${formatDateTime(item.generatedAt)}`
    : "";
  el.innerHTML = `${head}${body}<div class="row-meta ck-foot">${escapeHtml(foot)}</div>`;
  return el;
}

function renderCustomKeys() {
  if (!els.customKeysGrid) return;
  const list = Array.isArray(state.customKeys) ? state.customKeys : [];
  els.customKeysGrid.innerHTML = "";
  els.customKeysEmpty.style.display = list.length ? "none" : "grid";
  for (const item of list) els.customKeysGrid.appendChild(renderCustomKeyCard(item));
}

function render() {
  renderCodex();
  renderCar360();
  renderDeepSeek();
  renderZen();
  renderGoAccount("Github", state.goGithub, els.goGithubAccount, els.goGithubWindows, els.goGithubEmpty, els.goGithubSourceStatus);
  renderGoAccount("Gmail", state.goGmail, els.goGmailAccount, els.goGmailWindows, els.goGmailEmpty, els.goGmailSourceStatus);
  renderCustomKeys();
  els.updatedAt.textContent = state.updatedAt ? `Updated ${formatDateTime(state.updatedAt)}` : "Waiting for sync";
}

async function syncAll() {
  if (!window.usageBridge) return;
  els.syncAllButton.disabled = true;
  els.syncAllButton.textContent = "Syncing...";
  try {
    const [codex, car360, deepseek, zen, goGithub, goGmail, customKeysRaw] = await Promise.all([
      window.usageBridge.getCodexUsageSnapshot({ force: true }),
      window.usageBridge.getCar360UsageSnapshot({ force: true }),
      window.usageBridge.getDeepSeekBalance(),
      window.usageBridge.getZenBalance(),
      window.usageBridge.getOpenCodeGoUsage({ label: "github" }),
      window.usageBridge.getOpenCodeGoUsage({ label: "gmail" }),
      window.usageBridge.syncCustomKeys ? window.usageBridge.syncCustomKeys() : Promise.resolve([])
    ]);
    const keepLastSuccess = (previous, next) => {
      if (next?.ok) return next;
      if (previous?.ok) {
        return {
          ...previous,
          syncError: next?.error || "Sync failed",
          lastAttemptAt: new Date().toISOString()
        };
      }
      return next;
    };
    const keepCurrentDayGateway = (previous, next) => {
      if (next?.ok) return next;
      if (previous?.ok && previous.dataDate === localDayKey()) {
        return {
          ...previous,
          syncError: next?.error || "Sync failed",
          lastAttemptAt: new Date().toISOString()
        };
      }
      return next;
    };
    const mergeCustomKeys = (previous, next) => {
      const prevById = new Map((previous || []).map((item) => [item.id, item]));
      return (next || []).map((item) => {
        if (item?.ok) return item;
        const prev = prevById.get(item.id);
        if (prev?.ok) {
          return {
            ...prev,
            providerName: item.providerName || prev.providerName,
            maskedKey: item.maskedKey || prev.maskedKey,
            syncError: item.error || "Sync failed",
            lastAttemptAt: new Date().toISOString()
          };
        }
        return item;
      });
    };

    state = {
      codex: keepLastSuccess(state.codex, codex),
      car360: keepCurrentDayGateway(state.car360, car360),
      deepseek: keepLastSuccess(state.deepseek, deepseek),
      zen: keepLastSuccess(state.zen, zen),
      goGithub,
      goGmail,
      customKeys: mergeCustomKeys(state.customKeys, customKeysRaw),
      updatedAt: new Date().toISOString()
    };
    saveState();
    render();
  } finally {
    els.syncAllButton.disabled = false;
    els.syncAllButton.textContent = "Sync all";
  }
}

els.syncAllButton.addEventListener("click", syncAll);

els.codexReconnect?.addEventListener("click", async () => {
  if (!window.usageBridge?.reconnectCodex) return;
  const button = els.codexReconnect;
  button.disabled = true;
  button.textContent = "Waiting…";
  els.codexSourceStatus.textContent = "Complete sign-in in your browser…";
  els.codexSourceStatus.className = "status-warn";
  try {
    const result = await window.usageBridge.reconnectCodex();
    if (result?.ok) {
      await syncAll();
    } else {
      els.codexSourceStatus.textContent = `Reconnect failed: ${result?.error || "Unknown error"}`;
      els.codexSourceStatus.className = "status-warn";
    }
  } catch (error) {
    els.codexSourceStatus.textContent = `Reconnect failed: ${error.message || error}`;
    els.codexSourceStatus.className = "status-warn";
  } finally {
    button.disabled = false;
    button.textContent = "Reconnect";
  }
});

els.zenReconnect?.addEventListener("click", async () => {
  if (!window.usageBridge?.reconnectOpenCodeGo) return;
  const button = els.zenReconnect;
  button.disabled = true;
  button.textContent = "Waiting…";
  try {
    const result = await window.usageBridge.reconnectOpenCodeGo({ label: "gmail" });
    if (result?.ok) {
      await syncAll();
    } else if (!result?.canceled) {
      els.zenStatus.textContent = result?.error || "Reconnect failed";
    } else {
      renderZen();
    }
  } catch (error) {
    els.zenStatus.textContent = error.message || "Reconnect failed";
  } finally {
    button.disabled = false;
    button.textContent = "Reconnect";
  }
});

els.apiKeyForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = els.apiKeyInput.value.trim();
  if (!key || !window.usageBridge?.addCustomKey) return;
  els.apiKeySubmit.disabled = true;
  els.apiKeySubmit.textContent = "Detecting…";
  els.apiKeyMessage.textContent = "Checking the key…";
  els.apiKeyMessage.className = "row-meta key-message";
  try {
    const result = await window.usageBridge.addCustomKey(key);
    if (result?.ok) {
      els.apiKeyInput.value = "";
      state.customKeys = result.keys || [];
      saveState();
      renderCustomKeys();
      els.apiKeyMessage.textContent = `Added ${result.providerName || "API key"}.`;
      els.apiKeyMessage.className = "row-meta key-message status-good";
    } else {
      els.apiKeyMessage.textContent = result?.error || "Could not recognize this API key.";
      els.apiKeyMessage.className = "row-meta key-message status-warn";
    }
  } catch (error) {
    els.apiKeyMessage.textContent = error.message || "Failed to add key";
    els.apiKeyMessage.className = "row-meta key-message status-warn";
  } finally {
    els.apiKeySubmit.disabled = false;
    els.apiKeySubmit.textContent = "Add key";
  }
});

els.customKeysGrid?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-key-id]");
  if (!button || !window.usageBridge?.removeCustomKey) return;
  button.disabled = true;
  try {
    const result = await window.usageBridge.removeCustomKey(button.dataset.keyId);
    if (result?.keys) {
      state.customKeys = result.keys;
      saveState();
      renderCustomKeys();
    }
  } finally {
    button.disabled = false;
  }
});

async function reconnectAccount(label, button) {
  if (!window.usageBridge?.reconnectOpenCodeGo) return;
  const original = button.textContent;
  button.disabled = true;
  button.textContent = "Waiting for sign-in…";
  try {
    const result = await window.usageBridge.reconnectOpenCodeGo({ label });
    if (result?.ok) await syncAll();
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

els.goGithubReconnect?.addEventListener("click", () => reconnectAccount("github", els.goGithubReconnect));
els.goGmailReconnect?.addEventListener("click", () => reconnectAccount("gmail", els.goGmailReconnect));

const THEME_CYCLE = ["system", "light", "dark"];
let themeMode = "system";

function applyThemeMode(mode, dark) {
  themeMode = mode;
  const label = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" }[mode] || "Theme";
  els.themeToggleButton.textContent = label;
  document.documentElement.dataset.theme =
    mode === "system" ? (dark ? "dark" : "light") : mode;
}

async function initTheme() {
  if (!window.usageBridge || !els.themeToggleButton) return;
  try {
    const theme = await window.usageBridge.getTheme();
    applyThemeMode(theme.mode, theme.dark);
  } catch {
    applyThemeMode("system", window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
}

els.themeToggleButton?.addEventListener("click", async () => {
  const next = THEME_CYCLE[(THEME_CYCLE.indexOf(themeMode) + 1) % THEME_CYCLE.length];
  try {
    const theme = await window.usageBridge.setTheme(next);
    applyThemeMode(theme.mode, theme.dark);
  } catch {
    applyThemeMode(next, window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
});

window.usageBridge?.onThemeChanged?.((dark) => {
  if (themeMode === "system") applyThemeMode("system", dark);
  else applyThemeMode(themeMode, dark);
});

render();
syncAll();
initTheme();
setInterval(syncAll, 5 * 60 * 1000);

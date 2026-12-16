const { app, BrowserWindow, ipcMain, nativeTheme, safeStorage, session } = require("electron");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { execFile } = require("child_process");

// Keep Electron's OS encryption key stable even when a diagnostic entry point is used.
app.setPath("userData", path.join(app.getPath("appData"), "codex-usage-desktop-dashboard"));

const CAR360_BASE_URL = "https://ai.car360.info";
const CAR360_USAGE_URL = `${CAR360_BASE_URL}/v1/usage`;
const OPENCODE_GO_BASE_URL = "https://opencode.ai";

function readDotEnv() {
  const result = {};
  // Merge every candidate so a project .env, a packaged install and a user-level
  // config can all contribute keys. Earlier files win.
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  const candidates = [
    process.env.USAGE_DASHBOARD_ENV_FILE,
    path.join(app.getPath("userData"), ".env"),
    portableDir ? path.join(portableDir, ".env") : null,
    app.isPackaged ? path.join(path.dirname(process.execPath), ".env") : null,
    path.join(os.homedir(), ".env"),
    app.isPackaged ? null : path.join(__dirname, "..", ".env"),
    app.isPackaged ? null : path.join(__dirname, "..", "..", ".env")
  ].filter(Boolean);
  for (const file of candidates) {
    let content;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator < 1) continue;
      const key = trimmed.slice(0, separator).trim();
      if (key in result) continue;
      result[key] = trimmed.slice(separator + 1).trim();
    }
  }
  return result;
}

function sessionStorePath() {
  return path.join(app.getPath("appData"), "codex-usage-desktop-dashboard", "opencode-go-sessions.json");
}

function readSessionStore() {
  try {
    return JSON.parse(fs.readFileSync(sessionStorePath(), "utf8"));
  } catch {
    return {};
  }
}

function writeSessionStore(store) {
  fs.mkdirSync(path.dirname(sessionStorePath()), { recursive: true });
  fs.writeFileSync(sessionStorePath(), JSON.stringify(store, null, 2), "utf8");
}

function importOpenCodeGoSessionFromEnvironment() {
  const label = process.env.OPENCODE_GO_IMPORT_LABEL;
  const workspaceId = process.env.OPENCODE_GO_WORKSPACE_ID;
  const cookieFile = process.env.OPENCODE_GO_COOKIE_FILE;
  if (!label || !workspaceId || !cookieFile) return;
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Windows credential encryption is unavailable");
  }
  const cookie = fs.readFileSync(cookieFile, "utf8").trim();
  const store = readSessionStore();
  store[label] = {
    workspaceId,
    auth: safeStorage.encryptString(cookie).toString("base64"),
    importedAt: new Date().toISOString()
  };
  writeSessionStore(store);
  fs.rmSync(cookieFile, { force: true });
}

function parseGoStatus(data) {
  const meters = data?.access?.meters || {};
  const now = Date.now();
  const pct = (meter) => {
    const limit = Number(meter?.limitMicroCents) || 0;
    const usage = Number(meter?.usedMicroCents) || 0;
    return { usagePercent: limit > 0 ? (usage / limit) * 100 : 0, usage, limit };
  };
  const resetIn = (iso) => {
    if (!iso) return null;
    const diff = Math.round((new Date(iso).getTime() - now) / 1000);
    return diff > 0 ? diff : 0;
  };
  const rolling = pct(meters.fiveHour);
  const weekly = pct(meters.week);
  const monthly = pct(meters.month);
  return {
    rolling: { ...rolling, resetInSec: resetIn(meters.fiveHour?.resetsAt) },
    weekly: { ...weekly, resetInSec: resetIn(meters.week?.resetsAt) },
    monthly: {
      ...monthly,
      resetInSec: resetIn(meters.month?.resetsAt) ?? resetIn(data?.access?.endsAt)
    }
  };
}

function openCodeGoSession(label) {
  return session.fromPartition(`persist:opencode-go-${label}`);
}

// OpenCode Go now exposes usage to service-account API keys directly, so the
// two accounts no longer depend on a browser session.
function readOpenCodeGoApiKey(label) {
  const name = label === "gmail" ? "OPENCODE_GO_API_KEY_2" : "OPENCODE_GO_API_KEY_1";
  return process.env[name] || readDotEnv()[name] || null;
}

async function ensureSessionCookie(label, ses, record) {
  const existing = await ses.cookies.get({ name: "auth" });
  if (!existing.length && record?.auth) {
    try {
      const value = safeStorage.decryptString(Buffer.from(record.auth, "base64"));
      await ses.cookies.set({ url: "https://opencode.ai/", name: "auth", value, httpOnly: true });
    } catch {
      /* request will report login needed */
    }
  }
}

async function getOpenCodeGoUsage(label) {
  const apiKey = readOpenCodeGoApiKey(label);
  if (!apiKey) {
    return {
      ok: false,
      needsLogin: true,
      error: "OpenCode Go API key missing (set OPENCODE_GO_API_KEY_1 / _2)"
    };
  }

  let response;
  try {
    response = await fetch("https://opencode.ai/console/api/go/status", {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }
    });
  } catch (error) {
    return { ok: false, error: `OpenCode Go request failed: ${error.message}` };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, needsLogin: true, error: "OpenCode Go API key invalid or revoked" };
  }
  if (!response.ok) {
    return { ok: false, error: `OpenCode Go request failed (${response.status})` };
  }
  const data = await response.json().catch(() => null);
  if (!data?.access?.meters) {
    return { ok: false, error: "Unexpected Go status response" };
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    ...parseGoStatus(data)
  };
}

// OpenCode Zen is a prepaid balance (pay-as-you-go), like DeepSeek, and shares
// the Gmail account session.
async function getOpenCodeZenBalance() {
  const record = readSessionStore().gmail;
  if (!record?.workspaceId) {
    return { ok: false, needsLogin: true, error: "Gmail account session not available" };
  }
  const ses = openCodeGoSession("gmail");
  await ensureSessionCookie("gmail", ses, record);

  let response;
  try {
    response = await ses.fetch("https://opencode.ai/console/api/billing/status", {
      headers: { Accept: "application/json", "x-org-id": record.workspaceId }
    });
  } catch (error) {
    return { ok: false, error: `Zen balance request failed: ${error.message}` };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, needsLogin: true, error: "Gmail session expired" };
  }
  if (!response.ok) {
    return { ok: false, error: `Zen balance request failed (${response.status})` };
  }
  const data = await response.json().catch(() => null);
  if (!data) return { ok: false, error: "Unexpected Zen balance response" };
  const balanceUsd = Number(data.availableMicroCents || data.balanceMicroCents || 0) / 1e8;
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    balanceUsd,
    mode: data.mode || data.billingMode || null
  };
}

async function verifyOpenCodeSession(ses, workspaceId) {
  try {
    const orgsResponse = await ses.fetch("https://opencode.ai/console/api/orgs", {
      headers: { Accept: "application/json" }
    });
    if (orgsResponse.ok) {
      const list = await orgsResponse.json().catch(() => []);
      const orgs = Array.isArray(list) ? list : list?.orgs || [];
      const match = orgs.find((org) => org?.id === workspaceId) || orgs[0];
      if (match?.id) workspaceId = match.id;
    }
  } catch {
    /* fall back to the known workspace id */
  }

  // A signed-in session can read the workspace billing status; the one used by
  // OpenCode Zen. This is what the reload path actually needs.
  const billing = await ses
    .fetch("https://opencode.ai/console/api/billing/status", {
      headers: { Accept: "application/json", "x-org-id": workspaceId }
    })
    .catch(() => null);
  if (!billing || !billing.ok) return null;

  const sessionInfo = await ses
    .fetch("https://opencode.ai/console/auth/session", { headers: { Accept: "application/json" } })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  return { workspaceId, email: sessionInfo?.user?.email || null };
}

// Opens an in-app login window. Each account uses its own persistent session
// partition so both can stay signed in at the same time, unlike a single browser.
const reconnectWindows = new Map();

function reconnectOpenCodeGo(label) {
  const active = reconnectWindows.get(label);
  if (active && !active.win.isDestroyed()) {
    if (active.win.isMinimized()) active.win.restore();
    active.win.show();
    active.win.focus();
    return active.promise;
  }

  const partition = `persist:opencode-go-${label}`;
  const ses = session.fromPartition(partition);
  const store = readSessionStore();
  const knownWorkspace = store[label]?.workspaceId || null;
  const startUrl = knownWorkspace
    ? `${OPENCODE_GO_BASE_URL}/console/${knownWorkspace}/go`
    : `${OPENCODE_GO_BASE_URL}/console`;

  const win = new BrowserWindow({
    width: 700,
    height: 820,
    show: false,
    title: `Sign in to OpenCode Go · ${label}`,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#111418" : "#f6f7f9",
    webPreferences: { partition, contextIsolation: true, nodeIntegration: false }
  });

  let resolvePromise = null;
  const promise = new Promise((resolve) => {
    resolvePromise = resolve;
  });

  let settled = false;
  let timer = null;
  let shownFallback = null;

  const showWindow = () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  const cleanup = () => {
    if (timer) clearInterval(timer);
    if (shownFallback) clearTimeout(shownFallback);
    reconnectWindows.delete(label);
  };

  const finish = (result) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolvePromise(result);
  };

  async function attempt() {
    if (settled) return;
    try {
      const cookies = await ses.cookies.get({ name: "auth" });
      const auth = cookies.find((cookie) => (cookie.domain || "").endsWith("opencode.ai"));
      if (!auth) return;

      const verified = await verifyOpenCodeSession(ses, knownWorkspace);
      if (!verified) return;
      if (!safeStorage.isEncryptionAvailable()) {
        finish({ ok: false, error: "System credential encryption is unavailable" });
        return;
      }

      const next = readSessionStore();
      next[label] = {
        workspaceId: verified.workspaceId,
        auth: safeStorage.encryptString(auth.value).toString("base64"),
        importedAt: new Date().toISOString()
      };
      writeSessionStore(next);
      finish({ ok: true, workspaceId: verified.workspaceId, email: verified.email });
      if (!win.isDestroyed()) win.close();
    } catch {
      /* keep waiting until the user finishes signing in */
    }
  }

  win.once("ready-to-show", showWindow);
  shownFallback = setTimeout(showWindow, 2500);
  win.loadURL(startUrl).catch(() => {
    /* surfaced through the page itself */
  });

  // OAuth providers (e.g. Google) can drop the connection on an unstable proxy.
  // Retry the navigation a few times before giving up.
  let loadRetries = 0;
  const MAX_LOAD_RETRIES = 4;
  win.webContents.on("did-fail-load", (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || settled) return;
    if (errorCode === -3) return; // ERR_ABORTED: normal navigation cancel
    if (loadRetries >= MAX_LOAD_RETRIES) return;
    loadRetries += 1;
    const target = validatedURL || startUrl;
    setTimeout(() => {
      if (!win.isDestroyed() && !settled) win.loadURL(target).catch(() => {});
    }, 1200 * loadRetries);
  });

  timer = setInterval(attempt, 2000);
  win.webContents.on("did-navigate", () => attempt());
  win.webContents.on("did-navigate-in-page", () => attempt());
  win.webContents.on("did-finish-load", () => attempt());
  win.on("closed", () => {
    cleanup();
    finish({ ok: false, canceled: true });
  });

  reconnectWindows.set(label, { win, promise });
  return promise;
}

async function getDeepSeekBalance() {
  const apiKey = process.env.DEEPSEEK_API_KEY || readDotEnv().DEEPSEEK_API_KEY;
  if (!apiKey) return { ok: false, error: "DeepSeek API key not configured" };
  const response = await fetch("https://api.deepseek.com/user/balance", {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, error: body.error?.message || `DeepSeek balance failed (${response.status})` };
  return { ok: true, generatedAt: new Date().toISOString(), data: body };
}

function findCar360ApiKey() {
  if (process.env.CAR360_API_KEY) return process.env.CAR360_API_KEY;
  const env = readDotEnv();
  if (env.CAR360_API_KEY) return env.CAR360_API_KEY;

  // Legacy opencode/Codex config files that still carry the gateway key.
  for (const legacyOpencode of [
    path.join(app.getPath("userData"), "car360-apikey-for-opencode.json"),
    path.join(__dirname, "..", "..", "car360-apikey-for-opencode.json")
  ]) {
    try {
      const parsed = JSON.parse(fs.readFileSync(legacyOpencode, "utf8").replace(/^\uFEFF/, ""));
      const key = parsed?.provider?.openai?.options?.apiKey;
      if (key) return key;
    } catch {
      /* ignore */
    }
  }

  for (const p of [
    path.join(os.homedir(), ".codex", "auth.json"),
    path.join(os.homedir(), ".codex", "config.toml")
  ]) {
    try {
      const raw = fs.readFileSync(p, "utf8");
      const m = raw.match(/OPENAI_API_KEY\s*[:=]\s*"?((?:sk-)?[A-Za-z0-9]{20,})"?/);
      if (m && m[1]) return m[1];
      if (p.endsWith(".json")) {
        const parsed = JSON.parse(raw);
        if (parsed.OPENAI_API_KEY) return parsed.OPENAI_API_KEY;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

let lastCar360Snapshot = null;

async function getCar360UsageSnapshot({ force }) {
  const now = Date.now();
  if (!force && lastCar360Snapshot && now - lastCar360Snapshot.generatedAtMs < SNAPSHOT_TTL_MS) {
    return lastCar360Snapshot.data;
  }

  const apiKey = findCar360ApiKey();
  if (!apiKey) {
    return {
      ok: false,
      error: "Gateway API key not found. Set CAR360_API_KEY env var or configure it in ~/.codex/auth.json."
    };
  }

  const response = await fetch(`${CAR360_USAGE_URL}?days=1`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: body.detail || body.error?.message || body.message || `Gateway usage request failed (${response.status})`,
      body
    };
  }

  const localNow = new Date();
  const today = `${localNow.getFullYear()}-${String(localNow.getMonth() + 1).padStart(2, "0")}-${String(localNow.getDate()).padStart(2, "0")}`;
  const latestUsageDate = body.daily_usage?.at?.(-1)?.date || null;
  const dailySpend = Number(body.subscription?.daily_usage_usd) || 0;
  // The gateway can briefly serve the previous day's aggregate after midnight.
  // Reject it instead of persisting yesterday's spend under today's fetch time.
  if (latestUsageDate && latestUsageDate !== today && dailySpend > 0) {
    return {
      ok: false,
      stale: true,
      dataDate: latestUsageDate,
      error: `Gateway has not published ${today} usage yet`
    };
  }

  const data = {
    ok: true,
    generatedAt: new Date().toISOString(),
    generatedAtMs: now,
    dataDate: latestUsageDate || today,
    data: body
  };
  lastCar360Snapshot = { generatedAtMs: now, data };
  return data;
}

function findOpenCodeAuthFile() {
  const candidates = [];
  if (process.env.OPENCODE_AUTH_FILE) candidates.push(process.env.OPENCODE_AUTH_FILE);
  candidates.push(
    path.join(os.homedir(), ".local", "share", "opencode", "auth.json"),
    path.join(os.homedir(), "AppData", "Roaming", "opencode", "auth.json")
  );
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}

function codexScriptsDir() {
  return app.isPackaged ? path.join(process.resourcesPath, "scripts") : path.join(__dirname, "..", "scripts");
}

function runCodexHelper(tokens) {
  const dir = codexScriptsDir();
  const env = {
    ...process.env,
    OPENAI_ACCESS_TOKEN: tokens.access,
    OPENAI_REFRESH_TOKEN: tokens.refresh || "",
    OPENAI_TOKEN_EXPIRES: String(tokens.expires || 0)
  };
  const systemRoot = process.env.SystemRoot || "C:\\Windows";
  const powershell = path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

  const pythonRunner = {
    name: "Python helper",
    cmd: process.env.PYTHON || "python",
    args: [path.join(dir, "codex_pyfetch.py")]
  };
  const psRunner = {
    name: "PowerShell helper",
    cmd: fs.existsSync(powershell) ? powershell : "powershell.exe",
    args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(dir, "codex_fetch.ps1")]
  };
  // Packaged builds prefer PowerShell (present on every Windows machine); dev
  // falls back from Python so existing setups keep working.
  const runners = app.isPackaged ? [psRunner, pythonRunner] : [pythonRunner, psRunner];

  return new Promise((resolve) => {
    let index = 0;
    const failures = [];
    const next = () => {
      if (index >= runners.length) {
        resolve({ payload: null, error: failures.join("; ") || "No Codex helper available" });
        return;
      }
      const runner = runners[index++];
      execFile(
        runner.cmd,
        runner.args,
        { encoding: "utf8", timeout: 60000, env, windowsHide: true },
        (error, stdout) => {
          let payload = null;
          try {
            payload = JSON.parse(String(stdout || "").trim().replace(/^\uFEFF/, ""));
          } catch {
            payload = null;
          }
          if (!error && payload) {
            resolve({ payload, error: null });
            return;
          }
          failures.push(`${runner.name}: ${error ? String(error.message).split("\n")[0] : "invalid JSON output"}`);
          next();
        }
      );
    };
    next();
  });
}

let lastCodexSnapshot = null;
const SNAPSHOT_TTL_MS = 60 * 1000;

async function getCodexUsageSnapshot({ force }) {
  const now = Date.now();
  if (!force && lastCodexSnapshot && now - lastCodexSnapshot.generatedAtMs < SNAPSHOT_TTL_MS) {
    return lastCodexSnapshot.data;
  }

  const authFile = findOpenCodeAuthFile();
  if (!authFile) {
    return {
      ok: false,
      error:
        "OpenCode auth.json not found. Install/authenticate opencode (opencode auth login) or run with OPENCODE_AUTH_FILE=<path>."
    };
  }

  let auth;
  try {
    auth = readJsonFile(authFile).openai;
  } catch (error) {
    return { ok: false, error: `Failed to read ${authFile}: ${error.message}` };
  }

  if (!auth || !auth.access) {
    return { ok: false, error: "No OpenAI OAuth credentials found in opencode auth.json." };
  }

  // Token refresh also runs inside a local helper: OpenAI rejects Electron's
  // region on the refresh call, but accepts the same request from Python/PowerShell.
  const { payload, error: helperError } = await runCodexHelper(auth);
  if (!payload) {
    return { ok: false, error: `Codex fetch helper failed: ${helperError}` };
  }

  if (payload.refreshed && payload.access) {
    try {
      const parsed = readJsonFile(authFile);
      parsed.openai = {
        ...parsed.openai,
        access: payload.access,
        refresh: payload.refresh || parsed.openai.refresh,
        expires: payload.expires || parsed.openai.expires
      };
      fs.writeFileSync(authFile, JSON.stringify(parsed, null, 2), "utf8");
    } catch (error) {
      return { ok: false, error: `Token refreshed but failed to persist: ${error.message}` };
    }
  }

  if (!payload.ok) {
    const hint = payload.refreshFailed
      ? " (token refresh failed; run 'opencode auth login' to re-authenticate)"
      : "";
    return {
      ok: false,
      status: payload.status,
      error: `${payload.error || "Codex usage request failed"}${hint}`
    };
  }

  const body = payload.data;
  const data = {
    ok: true,
    generatedAt: new Date().toISOString(),
    generatedAtMs: now,
    refreshed: Boolean(payload.refreshed),
    data: body
  };
  lastCodexSnapshot = { generatedAtMs: now, data };
  return data;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 920,
    minHeight: 640,
    title: "AI Usage Dashboard",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#111418" : "#f6f7f9",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, "index.html"));
}

app.on("nativeTheme", () => {
  const dark = nativeTheme.shouldUseDarkColors;
  for (const win of BrowserWindow.getAllWindows()) {
    win.setBackgroundColor(dark ? "#111418" : "#f6f7f9");
    try {
      win.webContents.send("theme:changed", dark);
    } catch {
      /* window not ready yet */
    }
  }
});

ipcMain.handle("theme:set", (event, mode) => {
  if (["system", "light", "dark"].includes(mode)) nativeTheme.themeSource = mode;
  return { mode: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors };
});
ipcMain.handle("theme:get", () => ({
  mode: nativeTheme.themeSource,
  dark: nativeTheme.shouldUseDarkColors
}));

app.whenReady().then(() => {
  app.setAppUserModelId("com.fabonacciiss.ai-usage-dashboard");
  importOpenCodeGoSessionFromEnvironment();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

function toUnixSeconds(date) {
  return Math.floor(date.getTime() / 1000);
}

async function openaiRequest(endpoint, params) {
  const apiKey = process.env.OPENAI_ADMIN_KEY;
  if (!apiKey) {
    return {
      ok: false,
      status: 401,
      error: "Missing OPENAI_ADMIN_KEY. Usage and cost endpoints require an admin key."
    };
  }

  const url = new URL(`https://api.openai.com/v1/organization/${endpoint}`);
  Object.entries(params).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach((item) => url.searchParams.append(key, String(item)));
    } else if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    }
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: body.error?.message || response.statusText || "OpenAI request failed"
    };
  }

  return { ok: true, status: response.status, data: body };
}

ipcMain.handle("openai:getUsageSnapshot", async () => {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - 30);

  const baseParams = {
    start_time: toUnixSeconds(start),
    end_time: toUnixSeconds(end),
    bucket_width: "1d"
  };

  const [usage, costs] = await Promise.all([
    openaiRequest("usage/completions", { ...baseParams, group_by: ["model"], limit: 31 }),
    openaiRequest("costs", { ...baseParams, limit: 31 })
  ]);

  return {
    generatedAt: new Date().toISOString(),
    usage,
    costs
  };
});

ipcMain.handle("codex:getUsageSnapshot", async (event, payload = {}) => {
  return getCodexUsageSnapshot({ force: Boolean(payload.force) });
});

ipcMain.handle("car360:getUsageSnapshot", async (event, payload = {}) => {
  return getCar360UsageSnapshot({ force: Boolean(payload.force) });
});

ipcMain.handle("deepseek:getBalance", async () => getDeepSeekBalance());

ipcMain.handle("opencode-go:getUsage", async (event, payload = {}) => {
  return getOpenCodeGoUsage(payload.label);
});

ipcMain.handle("zen:getBalance", async () => getOpenCodeZenBalance());

ipcMain.handle("opencode-go:reconnect", async (event, payload = {}) => {
  const label = payload.label;
  if (!["github", "gmail"].includes(label)) {
    return { ok: false, error: "Unknown account label" };
  }
  return reconnectOpenCodeGo(label);
});

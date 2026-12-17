const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("usageBridge", {
  getUsageSnapshot: () => ipcRenderer.invoke("openai:getUsageSnapshot"),
  getCodexUsageSnapshot: (payload) => ipcRenderer.invoke("codex:getUsageSnapshot", payload),
  reconnectCodex: () => ipcRenderer.invoke("codex:reconnect"),
  getCar360UsageSnapshot: (payload) => ipcRenderer.invoke("car360:getUsageSnapshot", payload),
  getDeepSeekBalance: () => ipcRenderer.invoke("deepseek:getBalance"),
  getZenBalance: () => ipcRenderer.invoke("zen:getBalance"),
  getOpenCodeGoUsage: (payload) => ipcRenderer.invoke("opencode-go:getUsage", payload),
  reconnectOpenCodeGo: (payload) => ipcRenderer.invoke("opencode-go:reconnect", payload),
  syncCustomKeys: () => ipcRenderer.invoke("custom-keys:sync"),
  addCustomKey: (key) => ipcRenderer.invoke("custom-keys:add", { key }),
  removeCustomKey: (id) => ipcRenderer.invoke("custom-keys:remove", { id }),
  getTheme: () => ipcRenderer.invoke("theme:get"),
  setTheme: (mode) => ipcRenderer.invoke("theme:set", mode),
  onThemeChanged: (callback) => ipcRenderer.on("theme:changed", (_event, dark) => callback(dark))
});

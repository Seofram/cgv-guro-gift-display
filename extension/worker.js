import { collect } from "./catalog.js";

// A service worker may sleep between polls. Cache product identifiers only
// in the current browser session. Never cache the per-site inventory result.
async function refresh(signal, send) {
  const storage = chrome.storage?.session;
  let cache = new Map();
  try {
    const value = await storage?.get("products");
    if (value?.products) cache = new Map(value.products);
  } catch { /* Optional cache. A cold lookup still works. */ }
  const result = await collect(fetch, signal, send, 1350, cache);
  try { await storage?.set({ products: [...cache] }); } catch { /* quota or policy */ }
  return result;
}

let running = false;
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "guro-v1" || port.sender.id !== chrome.runtime.id ||
      port.sender.url !== "http://127.0.0.1:3210/" || port.sender.frameId !== 0) {
    port.disconnect();
    return;
  }
  if (running) {
    port.postMessage({ kind: "error", reason: "busy" });
    return;
  }
  running = true;
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  const send = (message) => {
    if (!controller.signal.aborted) port.postMessage(message);
  };
  refresh(controller.signal, send)
    .then((result) => send({ kind: "result", ...result }))
    .catch((e) => send({ kind: "error", reason: e.message }))
    .finally(() => { running = false; });
});

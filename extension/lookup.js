import { collect } from "./catalog.js";

// This extension page has no content scripts and accepts only the WebView2 host.
window.lookupState = { kind: "ready" };
chrome.webview.addEventListener("message", async ({data}) => {
  if (window.lookupState.kind !== "ready") return;
  const report = message => { window.lookupState = message; };
  report({ kind: "progress", done: 0 });
  try {
    const cache = new Map(data.products);
    const result = await collect(fetch, new AbortController().signal, report, 1350, cache, data.site);
    window.productCache = [...cache];
    report({ kind: "result", ...result });
  } catch (e) {
    const reason = e.name === "TimeoutError" ? "timeout" :
      e.name === "TypeError" ? "network" : e.message;
    report({ kind: "error", reason });
  }
}, { once: true });

// Only the dedicated local administrator page can start a fixed Guro lookup.
if (location.href === "http://127.0.0.1:3210/") {
  document.addEventListener("guro:request", ({ detail }) => {
    if (!/^[a-f0-9-]{36}$/.test(detail)) return;
    const reply = (result) => document.dispatchEvent(new CustomEvent("guro:" + detail, {
      detail: JSON.stringify(result),
    }));
    try {
      const port = chrome.runtime.connect({ name: "guro-v1" });
      let finished = false;
      port.onMessage.addListener((message) => {
        if (message.kind !== "progress") finished = true;
        reply(message);
        if (finished) port.disconnect();
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (!finished) reply({ kind: "error", reason: "extension" });
      });
      reply({ kind: "progress", done: 0 });
    } catch {
      reply({ kind: "error", reason: "extension" });
    }
  });
}

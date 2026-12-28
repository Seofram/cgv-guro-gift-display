import { GURO, siteName, validSite } from "../extension/site.js";
import { nextUpdatedAt } from "./schedule.mjs";

export function siteCode(input) {
  const code = input.trim().match(/^(?:https:\/\/cgv\.co\.kr\/cnm\/bzplcCgv\/(\d{4})\d{3}\/?(?:[?#].*)?|(\d{4})(?:\d{3})?)$/i);
  return code?.[1] ?? code?.[2] ?? "";
}

export function matchesLocation(location, site) {
  const name = siteName(location);
  return name === siteName(site.name) || name === siteName(site.name) + "점";
}

// Documents without a site were created by v1.7 or earlier. Only Guro had
// linked inventory then. A free-form display label never opts into a new feed.
export function activeSite(data) {
  const site = data.site ?? GURO;
  return validSite(site) && matchesLocation(data.settings?.location, site) ? site : null;
}

export function profileId(data) {
  return data.site?.siteNo ?? (activeSite(data) || data.items.some(i => i?.cgv) ||
    data.guroIgnored?.length ? GURO.siteNo : "local");
}

export function belongsToSite(item, site) {
  return !item.cgv || (!!site && typeof item.cgv.key === "string" && item.cgv.key.startsWith(site.siteNo + ":"));
}

export function validBatch(data, rows, validate) {
  const site = activeSite(data);
  return !!site && Array.isArray(rows) && rows.length > 0 &&
    rows.every(row => validate(row) && row.key.startsWith(site.siteNo + ":")) &&
    new Set(rows.map(row => row.key)).size === rows.length;
}

export function switchSite(data, target) {
  const { profiles = [], ...previous } = data;
  const id = target?.siteNo ?? "local";
  if (target && !validSite(target)) return data;
  const saved = profiles.find(p => profileId(p) === id);
  const current = profileId(previous);
  if (!target && !saved) return data;
  const updatedAt = nextUpdatedAt(data.updatedAt);
  // Adopt a matching pre-sync board only when explicitly selected.
  const adopt = !saved && current === "local" && matchesLocation(previous.settings.location, target);
  const keep = current !== id && !adopt && (current !== "local" ||
    previous.settings.location.trim() || previous.items.length || previous.settings.notices.length ||
    previous.settings.title !== "경품 안내" || previous.settings.pageSeconds !== 8 ||
    !previous.settings.showSoldout || previous.settings.rotateNotices);
  const others = profiles.filter(p => p !== saved);
  if (keep) others.push(previous);
  const board = saved ?? (current === id || adopt ? previous : {
    items: [], settings: { title: "경품 안내", notices: [], pageSeconds: 8,
      showSoldout: true, rotateNotices: false },
  });
  if (!target) return { ...board, profiles: others, updatedAt };
  return { ...board, site: target, settings: { ...board.settings, location: target.name },
    ...(adopt && { guroAuto: false, guroAutoRegister: false }), profiles: others, updatedAt };
}

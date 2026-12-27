import { DATA_LIMITS, validateAppData } from "./data-validation.mjs";
import { isGuro, linkGift, mergeGuro, validSource } from "./guro.mjs";
import { getScheduleState, nextUpdatedAt } from "./schedule.mjs";

const compact = text => text.normalize("NFC").replace(/\s+/gu, "").toUpperCase();

// Never attach an identifier to a staff-created row on a guess. Leave likely
// duplicates in the review list, where staff can link the existing row.
export function needsReview(items, latest) {
  return items.some(i => !i.cgv && compact(i.movie) === compact(latest.movie) &&
    compact(i.gift) === compact(latest.gift) &&
    compact(i.format || "전체") === compact(latest.format || "전체") &&
    i.startDate <= latest.endDate && latest.startDate <= i.endDate);
}

export function applyGuroSync(current, rows, now = new Date()) {
  const unchanged = { data: current, added: 0, full: false };
  if (!isGuro(current.settings.location) || !rows.length || !rows.every(validSource) ||
      new Set(rows.map(row => row.key)).size !== rows.length) return unchanged;
  const updated = mergeGuro(current, rows);
  if (current.guroAutoRegister !== true) return { ...unchanged, data: updated };

  const seen = new Set(current.guroIgnored ?? []);
  for (const item of updated.items) if (item.cgv) seen.add(item.cgv.key);
  const candidates = rows.filter(({key, latest}) => !seen.has(key) &&
    getScheduleState({...latest, days: []}, now).reason !== "expired" &&
    !needsReview(updated.items, latest));

  const room = Math.max(0, DATA_LIMITS.items - updated.items.length);
  const additions = candidates.slice(0, room).map(row => linkGift(row));
  const data = additions.length ? {
    ...updated, items: [...updated.items, ...additions], updatedAt: nextUpdatedAt(current.updatedAt, now),
  } : updated;
  // A large batch must never prevent linked stock from refreshing.
  if (additions.length && validateAppData(data)) return { data: updated, added: 0, full: true };
  return { data, added: additions.length, full: candidates.length > room };
}

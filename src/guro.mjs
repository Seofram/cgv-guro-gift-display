import { nextUpdatedAt, sameAppData, getScheduleState } from "./schedule.mjs";

export const GURO_FIELDS = Object.freeze({
  movie: "영화명", format: "포맷", gift: "경품명", status: "재고", startDate: "시작일", endDate: "종료일",
});
const keys = Object.keys(GURO_FIELDS);
const isKey = k => typeof k === "string" && /^0010:\d{1,32}:\d{1,32}$/.test(k);
export function validSource(row) {
  const f = row?.latest;
  return isKey(row?.key) && !!f && keys.every(k => typeof f[k] === "string" && f[k].length <= 2000)
    && Object.keys(f).length === keys.length && !!f.movie.trim() && !!f.gift.trim()
    && ["available", "depleting", "low", "soldout"].includes(f.status)
    && getScheduleState({ ...f, days: [] }, new Date()).reason !== "invalid";
}
export function validLink(link) {
  return validSource(link) && Array.isArray(link.locks) &&
    link.locks.every(k => keys.includes(k)) && new Set(link.locks).size === link.locks.length;
}
export function validPrefs(data) {
  return (data.guroAuto === undefined || typeof data.guroAuto === "boolean") &&
    (data.guroAutoRegister === undefined || typeof data.guroAutoRegister === "boolean") &&
    (data.guroIgnored === undefined || (Array.isArray(data.guroIgnored) &&
      data.guroIgnored.length <= 2000 && data.guroIgnored.every(isKey)));
}
export function isGuro(location) {
  return /^(?:CGV)?구로(?:점)?$/i.test(location.replace(/\s/g, ""));
}
export function setManualFields(item, patch) {
  const updated = { ...item, ...patch };
  if (!validLink(item.cgv)) return updated;
  const changed = keys.filter(k => updated[k] !== item[k]);
  return { ...updated, cgv: { ...item.cgv, locks: [...new Set([...item.cgv.locks, ...changed])] } };
}
// Older extension versions and saved links may contain an unspecified format.
function withFormat(fields) {
  return fields.format.trim() ? fields : { ...fields, format: "전체" };
}
export function releaseField(item, field) {
  const { latest, locks } = item.cgv;
  return { ...item, [field]: withFormat(latest)[field], cgv: { ...item.cgv, locks: locks.filter(k => k !== field) } };
}
export function linkGift(row, previous) {
  // Preserve any existing staff input on first linking, including a manual sell-out.
  const latest = withFormat(row.latest);
  const locks = previous ? keys.filter(k => previous[k] !== latest[k]) : [];
  const item = previous || { id: crypto.randomUUID(), ...latest, visible: true, days: [0,1,2,3,4,5,6] };
  return { ...item, cgv: { key: row.key, latest, locks } };
}
export function mergeGuro(current, rows) {
  if (!isGuro(current.settings.location)) return current;
  const byKey = new Map(rows.map(r => [r.key, r]));
  if (!rows.length || rows.length !== byKey.size || !rows.every(validSource)) return current;
  let changed = false;
  const items = current.items.map(item => {
    const row = byKey.get(item.cgv?.key);
    if (!row) return item;
    const latest = withFormat(row.latest);
    if (sameAppData(item.cgv.latest, latest)) return item;
    const next = { ...item, cgv: { ...item.cgv, latest } };
    for (const k of keys) if (!item.cgv.locks.includes(k)) next[k] = latest[k];
    changed = true;
    return next;
  });
  return changed ? { ...current, items, updatedAt: nextUpdatedAt(current.updatedAt) } : current;
}
export function scheduleDue(now, last) {
  return !last || now < last || now - last >= 600000;
}

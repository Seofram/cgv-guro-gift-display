import { GURO, siteName, validSite } from "./site.js";

// No arbitrary request URL, browser credentials, or local document leaves the PC.
const BASE = "https://cgv.co.kr/api/v1/content/event/saprm/saprm/searchSaprmEvt";
const statuses = new Map([["green", "available"], ["yellow", "depleting"], ["red", "low"], ["gray", "soldout"]]);
const fallbackCache = new Map();

function requireValid(condition) {
  if (!condition) throw new Error("schema");
}
function numberId(value) {
  requireValid(typeof value === "string" && /^[0-9]{1,32}$/.test(value));
  return value;
}
function date(value) {
  requireValid(typeof value === "string" && /^20\d{6}$/.test(value));
  const iso = value.replace(/^(....)(..)(..)$/, "$1-$2-$3");
  const d = new Date(iso);
  requireValid(Number.isFinite(+d) && d.toISOString().startsWith(iso));
  return iso;
}

function fields(event, product, status) {
  const title = event.evntOnlnExpoNm || event.saprmEvntNm;
  const name = product.onlnExpoNm || product.spmtlProdNm || title;
  requireValid([name, title].every(v => typeof v === "string" && v.trim() && v.length <= 2000));
  const split = /^\[([^\]]+)\]\s*(.*)$/;
  const movie = (title.match(split)?.[1] || title).trim();
  const gift = (name.match(split)?.[2] || name).trim();
  const format = gift.match(/\b(?:SCREENX|IMAX|4DX|ULTRA 4DX|2D|3D)\b/i)?.[0].toUpperCase() || "전체";
  const startDate = date(event.evntStartYmd);
  const endDate = date(event.evntEndYmd);
  requireValid(startDate <= endDate && movie && gift);
  return { movie, gift, format, status, startDate, endDate };
}

export async function collect(request, signal, report, delay = 1350, productCache = fallbackCache, site = GURO) {
  requireValid(validSite(site));
  const { siteNo, name } = site;
  let calls = 0;
  async function get(route, params) {
    if (++calls > 150) throw new Error("limit");
    if (calls > 1 && delay) await new Promise(resolve => setTimeout(resolve, delay));
    signal.throwIfAborted();
    const url = BASE + route + "?" + new URLSearchParams({ coCd: "A420", ...params });
    const r = await request(url, { credentials: "omit", cache: "no-store", redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
    if (!r.ok) throw new Error("http-" + r.status);
    requireValid(r.headers.get("content-type")?.includes("application/json"));
    const body = await r.json();
    requireValid(body.statusCode === 0 && body.data);
    return body.data;
  }

  const events = new Map();
  let total;
  for (let startRow = 0; ; startRow += 10) {
    const page = await get("ListForPage", { siteNo, startRow, listCount: 10 });
    total ??= page.totalCount;
    if (total === 0) throw new Error("empty");
    requireValid(Number.isInteger(total) && total > 0 && total <= 60 && total === page.totalCount &&
      Array.isArray(page.list) && page.list.length === Math.min(total - startRow, 10));
    for (const event of page.list) {
      const id = numberId(event.saprmEvntNo);
      requireValid(event.coCd === "A420" && !events.has(id));
      events.set(id, event);
    }
    if (events.size === total) break;
  }
  for (const id of productCache.keys()) if (!events.has(id)) productCache.delete(id);
  const rows = [];
  let done = 0, skipped = 0;
  for (const [saprmEvntNo, event] of events) {
    report({ kind: "progress", done, total });
    const signature = JSON.stringify([siteNo, event]);
    const cached = productCache.get(saprmEvntNo);
    let products;
    if (cached?.signature === signature && Date.now() < cached.until) {
      products = cached.products;
    } else {
      products = await get("ProdList", { saprmEvntNo });
      requireValid(Array.isArray(products) && products.length > 0);
      // Keep only the names and identifiers needed for the next inventory request.
      const summary = products.map(({ coCd, spmtlNo, onlnExpoNm, spmtlProdNm }) =>
        ({ coCd, spmtlNo, onlnExpoNm, spmtlProdNm }));
      productCache.set(saprmEvntNo, { products: summary, signature, until: Date.now() + 3600000 });
    }
    const seen = new Set();
    for (const product of products) {
      const spmtlNo = numberId(product.spmtlNo);
      requireValid(product.coCd === "A420" && !seen.has(spmtlNo));
      seen.add(spmtlNo);
      const sites = await get("TgtsiteList", { saprmEvntNo, spmtlNo });
      requireValid(Array.isArray(sites));
      const matches = sites.filter(s => s.coCd === "A420" && s.siteNo === siteNo && s.spmtlNo === spmtlNo);
      const status = matches.length === 1 && siteName(matches[0].expoSiteNm) === siteName(name) && statuses.get(matches[0].inventStatus);
      if (!status) {
        skipped++;
        productCache.delete(saprmEvntNo);
        continue;
      }
      rows.push({ key: siteNo + ":" + saprmEvntNo + ":" + spmtlNo, latest: fields(event, product, status) });
    }
    done++;
  }
  if (!rows.length) throw new Error("missing");
  return { rows, skipped, calls };
}

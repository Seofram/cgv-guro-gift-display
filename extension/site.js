// Shared by the admin bundle and the Edge service worker.
export const GURO = Object.freeze({ siteNo: "0010", name: "구로" });
export const siteName = value => typeof value === "string"
  ? value.normalize("NFC").replace(/\s+/gu, "").replace(/^CGV/i, "").toUpperCase() : "";

export function validSite(site) {
  return !!site && typeof site.siteNo === "string" && /^(?!0000)\d{4}$/.test(site.siteNo) &&
    typeof site.name === "string" && site.name.length <= 80 && !!siteName(site.name) &&
    !/[\u0000-\u001f]/.test(site.name) &&
    (site.siteNo === GURO.siteNo) === (siteName(site.name) === GURO.name);
}

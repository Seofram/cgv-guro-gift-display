import assert from "node:assert/strict";
import test from "node:test";
import { GURO, validSite } from "../src/site.js";
import { directory } from "../src/site-directory.mjs";
import { activeSite, siteCode, switchSite } from "../src/sites.mjs";
import { applyGuroSync } from "../src/guro-sync.mjs";
import { linkGift, setManualFields } from "../src/guro.mjs";
import { validateAppData } from "../src/data-validation.mjs";

const gangnam = { siteNo: "0056", name: "강남" };
const now = new Date(2026, 11, 28);
const source = { key: "0010:1:2", latest: { movie: "영화", gift: "포스터", format: "전체",
  status: "available", startDate: "2026-12-20", endDate: "2026-12-31" } };
const original = { items: [setManualFields(linkGift(source), { status: "low" })],
  settings: { location: "CGV 구로점", title: "경품 안내", notices: ["6층"], pageSeconds: 9, showSoldout: true },
  guroAutoRegister: true, guroAuto: true, guroIgnored: ["0010:5:6"], updatedAt: now.toISOString() };

test("directory and detail URL parsing preserve leading zeroes and reject arbitrary origins", () => {
  assert.ok(directory.every(validSite));
  assert.equal(new Set(directory.map(s => s.siteNo)).size, directory.length);
  assert.deepEqual(directory.find(s => s.siteNo === "0056"), gangnam);
  for (const code of ["0056", "0056001", "https://cgv.co.kr/cnm/bzplcCgv/0056001?x=1"]) {
    assert.equal(siteCode(code), "0056");
  }
  for (const code of ["0056foo", "https://example.com/cnm/bzplcCgv/0056001", "56", "00560001"]) {
    assert.equal(siteCode(code), "");
  }
  for (const siteNo of ["0000", "000", "0010", "12345", 56, "0056&x"]) {
    assert.equal(validSite({ ...gangnam, siteNo }), false);
  }
});

test("legacy Guro and new site preserve their own items, overrides, exclusions and options", () => {
  const next = switchSite(original, gangnam);
  assert.equal(validateAppData(next), null);
  assert.deepEqual(next.items, []);
  assert.deepEqual(next.settings.notices, []);
  assert.ok(!next.guroAuto && !next.guroAutoRegister && !next.guroIgnored);
  const batch = [{ ...source, key: "0056:1:2" }];
  const enabled = { ...next, guroAutoRegister: true };
  assert.equal(applyGuroSync(enabled, [source, ...batch], now).data, enabled);
  const result = applyGuroSync(enabled, batch, now).data;
  assert.equal(result.items[0].status, "available");
  const back = switchSite(result, GURO);
  assert.equal(validateAppData(back), null);
  assert.deepEqual(back.items, original.items);
  assert.deepEqual(back.guroIgnored, original.guroIgnored);
  assert.deepEqual(back.settings.notices, ["6층"]);
  assert.ok(back.guroAuto && back.guroAutoRegister);
  assert.deepEqual(switchSite(back, gangnam).items, result.items);
});

test("legacy manual labels require explicit selection and unrelated boards remain accessible", () => {
  const { cgv, ...manual } = original.items[0];
  const old = { settings: { ...original.settings, location: "강남점" }, items: [manual], updatedAt: original.updatedAt };
  assert.equal(activeSite(old), null);
  assert.deepEqual(switchSite(old, gangnam).items, old.items);
  const guro = switchSite(old, GURO);
  assert.deepEqual(guro.items, []);
  const restored = switchSite(guro, null);
  assert.deepEqual(restored.items, old.items);
  assert.equal(validateAppData(restored), null);
});

test("invalid active or inactive boards cannot be saved", () => {
  const board = switchSite(original, gangnam);
  for (const changes of [{items:original.items}, {guroIgnored:original.guroIgnored}, {settings:original.settings},
    {profiles:[original, original]}, {profiles:[{...original,profiles:[]}]},
    {profiles:[{...original,guroIgnored:["0056:1:2"]}]}]) {
    assert.ok(validateAppData({...board,...changes}));
  }
});

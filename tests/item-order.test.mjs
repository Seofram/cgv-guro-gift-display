import assert from "node:assert/strict";
import test from "node:test";

import { stableGroupItemsByMovie, groupItems, paginateGroups, moveToTarget } from "../src/item-order.mjs";

test("groups movies by first appearance without changing order inside groups", () => {
  const items = [
    { id: "a1", movie: "영화 A" },
    { id: "b1", movie: "영화 B" },
    { id: "a2", movie: "영화 A " },
    { id: "c1", movie: "영화 C" },
    { id: "b2", movie: "영화 B" },
  ];

  const sorted = stableGroupItemsByMovie(items);

  assert.deepEqual(
    sorted.map((item) => item.id),
    ["a1", "a2", "b1", "b2", "c1"],
  );
  assert.deepEqual(items.map((item) => item.id), ["a1", "b1", "a2", "c1", "b2"]);
});

test("merge spaced titles across intervening movies, never unrelated drafts or sequels", () => {
  const items = ["듄-파트 3", " ", "듄-파트 2", "듄-파트3", ""].map((movie, id) => ({movie, id}));
  assert.deepEqual(groupItems(items).map(g => g.items.map(i => i.id)), [[0,3],[1],[2],[4]]);
});

test("keep small groups together and repeat the movie cell for more than eight gifts", () => {
  const items = Array.from({length: 20}, (_, id) => ({id, movie: id < 7 ? "A" : id < 9 ? "B" : "C"}));
  const pages = paginateGroups(groupItems(items));
  assert.deepEqual(pages.map(p => p.map(g => [g.movie,g.items.length])), [[["A",7]],[["B",2]],[["C",8]],[["C",3]]]);
  assert.deepEqual(pages.flatMap(p => p.flatMap(g => g.items)), items);
  assert.deepEqual(paginateGroups([]), [[]]);
});

test("moves a row in either direction and ignores stale targets", () => {
  const rows = ["a","b","c"].map(id => ({id}));
  const next = moveToTarget(rows,"a","c");
  assert.deepEqual(next.map(r => r.id), ["b","c","a"]);
  assert.deepEqual(moveToTarget(next,"a","b"), rows);
  assert.equal(moveToTarget(rows,"a","gone"),rows);
});

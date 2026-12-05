import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIndex, parseRef, type Meta } from "./bible";
import { buildGraph, neighbors, thresholdAt } from "./graph";

const meta: Meta = {
  books: [
    { osis: "Gen", usfm: "GEN", name: "Genesis", section: "OT" },
    { osis: "Sir", usfm: "SIR", name: "Sirach", section: "AP" },
    { osis: "1John", usfm: "1JN", name: "1 John", section: "NT" },
    { osis: "John", usfm: "JHN", name: "John", section: "NT" },
  ],
  verses: ["Gen.1.1", "Gen.1.2", "Sir.24.3", "1John.1.1", "John.1.1"],
};
const ix = buildIndex(meta);

test("parseRef handles names, abbreviations, OSIS and numbered books", () => {
  assert.equal(parseRef(ix, "Genesis 1:2"), 1);
  assert.equal(parseRef(ix, "gen 1.1"), 0);
  assert.equal(parseRef(ix, "Sir 24:3"), 2);
  assert.equal(parseRef(ix, "1 John 1:1"), 3);
  assert.equal(parseRef(ix, "John 1:1"), 4); // exact match wins over "1 John" prefix
  assert.equal(parseRef(ix, "John.1.1"), 4);
  assert.equal(parseRef(ix, "Gen 99:1"), null);
});

test("CSR adjacency is undirected and weight-sorted", () => {
  const g = buildGraph(meta, new Int16Array([0, 4, 90, 2, 0, 40, 4, 0, 10, 3, 4, -2]).buffer);
  assert.equal(g.edgeCount, 4);
  assert.equal(g.apStart, 2);
  assert.equal(g.ntStart, 3);
  assert.deepEqual(neighbors(g, 0, 10), [{ id: 4, w: 90 }, { id: 2, w: 40 }]); // 0<->4 twice, deduped
  assert.deepEqual(neighbors(g, 4, 10).map((x) => x.id), [0, 3]);
  assert.equal(thresholdAt(g, 2), 40);
  assert.equal(thresholdAt(g, 999), -2);
});

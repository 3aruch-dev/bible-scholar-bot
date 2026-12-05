import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPrompt, claudeUrl } from "./askClaude";
import type { Meta } from "./bible";
import { buildGraph } from "./graph";

const meta: Meta = {
  books: [
    { osis: "Isa", usfm: "ISA", name: "Isaiah", section: "OT" },
    { osis: "Sir", usfm: "SIR", name: "Sirach", section: "AP" },
    { osis: "1Pet", usfm: "1PE", name: "1 Peter", section: "NT" },
  ],
  verses: ["Isa.53.5", "Sir.24.3", "1Pet.2.24"],
};
// Isa 53:5 <-> 1 Pet 2:24 (252 votes), Isa 53:5 <-> Sir 24:3 (5)
const g = buildGraph(meta, new Int16Array([0, 2, 252, 0, 1, 5]).buffer);

test("single-verse prompt lists focus, section, cross-refs and a default question", () => {
  const p = buildPrompt(g, [0], "");
  assert.match(p, /Focus: Isaiah 53:5 \(Old Testament\)/);
  assert.match(p, /- 1 Peter 2:24 \(252 votes\)\n- Sirach 24:3 \(5 votes\)/);
  assert.match(p, /My question: Explain Isaiah 53:5/);
});

test("edge prompt asks about the link and doesn't list the pair as its own cross-ref", () => {
  const p = buildPrompt(g, [0, 2], "");
  assert.match(p, /Explain the connection between Isaiah 53:5 and 1 Peter 2:24/);
  assert.doesNotMatch(p, /- 1 Peter 2:24 \(/);
  assert.match(p, /1 Peter 2:24 \(New Testament\)/);
});

test("user question is kept and prompt stays within the URL budget", () => {
  const p = buildPrompt(g, [0], "x".repeat(5000));
  assert.ok(p.length <= 3000);
  assert.match(p, /^I'm studying/);
  assert.ok(claudeUrl("a b&c").startsWith("https://claude.ai/new?q=a%20b%26c"));
});

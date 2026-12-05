import { label } from "./bible";
import { neighbors, type Graph } from "./graph";

// Users ask Claude on their own claude.ai account: no AI key or AI bill in this app.
const CLAUDE_NEW_CHAT = "https://claude.ai/new?q=";
const MAX_PROMPT_CHARS = 3000; // keeps the prefill URL well under browser/server URL limits
const REFS_PER_VERSE = 8;

const SECTION_NAME = { OT: "Old Testament", AP: "Apocrypha/Deuterocanon", NT: "New Testament" } as const;

/**
 * A self-contained study prompt: the focus verses, their strongest cross-references from the graph,
 * and the user's question. References only, no licensed translation text.
 */
export function buildPrompt(g: Graph, focus: number[], question: string): string {
  const name = (id: number) => label(g.ix, g.ix.meta.verses[id]);
  const section = (id: number) => SECTION_NAME[g.ix.bookOf.get(g.ix.meta.verses[id].split(".")[0])!.section];
  const ask = question.trim() || (focus.length === 2
    ? `Explain the connection between ${name(focus[0])} and ${name(focus[1])}. What kind of link is it (quotation, allusion, typology, shared theme), and how strong is the case?`
    : `Explain ${focus.map(name).join(" and ")} and how the passages below connect to it.`);

  const head = [
    "I'm studying the Bible with a cross-reference map (Treasury of Scripture Knowledge data via OpenBible.info).",
    "",
    `Focus: ${focus.map((id) => `${name(id)} (${section(id)})`).join("; ")}`,
  ];
  const tail = [
    "",
    `My question: ${ask}`,
    "",
    "Please answer as a careful biblical scholar: use historical-grammatical context, cite chapter and verse for each claim, mark Apocryphal texts as such, and note where Jewish, Catholic, Orthodox and Protestant readings differ.",
  ];

  const refs: string[] = [];
  for (const id of focus) {
    const nb = neighbors(g, id, REFS_PER_VERSE).filter((x) => !focus.includes(x.id));
    if (nb.length) refs.push("", `Strongest cross-references for ${name(id)}:`, ...nb.map((x) => `- ${name(x.id)} (${x.w} votes)`));
  }
  // Drop cross-reference lines from the end until the prompt fits; focus and question always stay.
  while (refs.length && [...head, ...refs, ...tail].join("\n").length > MAX_PROMPT_CHARS) refs.pop();
  return [...head, ...refs, ...tail].join("\n").slice(0, MAX_PROMPT_CHARS);
}

export const claudeUrl = (prompt: string) => CLAUDE_NEW_CHAT + encodeURIComponent(prompt);

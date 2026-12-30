import type { AutomationNode } from "./graph";
import type { Starter } from "./starters";

/** Words a step adds to the ready-mades it is in, so "best moments" finds every one that picks them. */
const STEP_WORDS: Partial<Record<AutomationNode["kind"], string>> = {
  moments: "best moments clips highlights",
  clips: "clips",
  chapters: "chapters show notes",
  carousel: "carousel",
};

/** "Lessons" finds "lesson", "clips" finds "clip". */
const stem = (word: string) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word);

function score(starter: Starter, words: string[]): number {
  const name = starter.name.toLowerCase();
  const keywords = (starter.keywords ?? []).join(" ").toLowerCase();
  const steps = starter.nodes.map((node) => STEP_WORDS[node.kind] ?? "").join(" ");
  const description = starter.description.toLowerCase();
  let total = 0;
  for (const word of words) {
    if (name.includes(word)) total += 4;
    else if (keywords.includes(word)) total += 3;
    else if (steps.includes(word)) total += 2;
    else if (description.includes(word)) total += 1;
  }
  return total;
}

/**
 * The ready-mades that match any word searched for, best first: one that matches more of
 * the words comes first, and a word in its name counts more than one in its description.
 * Ties keep the order given.
 */
export function searchStarters(query: string, starters: readonly Starter[]): Starter[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).map(stem);
  if (words.length === 0) return [...starters];
  return starters
    .map((starter, index) => ({ starter, index, score: score(starter, words) }))
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((each) => each.starter);
}

/**
 * What a team tells us about its business while setting up: what it does, who it is for,
 * what it promises and where to find it. Asked one question per screen, edited later on
 * the Agent page (Knowledge), and read by the agent and the AI steps, so the moments they
 * pick and the titles and calls to action they write fit the business.
 */

export type BusinessKey = "about" | "audience" | "promise" | "links";

export type Business = Partial<Record<BusinessKey, string>>;

export interface BusinessQuestion {
  key: BusinessKey;
  /** The question, as the screen's heading. */
  title: string;
  /** One line under it: what a good answer covers. */
  hint: string;
  /** A made-up answer, shown under the box so people see how much to write. */
  example: string;
  /** How the agent is told it, before the answer. */
  label: string;
}

/** Each answer is kept to this many characters. */
export const BUSINESS_ANSWER_MAX = 2000;

export const BUSINESS_QUESTIONS: BusinessQuestion[] = [
  {
    key: "about",
    title: "What do you do?",
    hint: "Your name, what your business does and what you offer.",
    example:
      "I'm Dana Reyes, a nutrition coach. I run a 12-week online programme for busy parents, one-to-one calls, and a weekly podcast about quick family meals.",
    label: "Who they are and what they offer",
  },
  {
    key: "audience",
    title: "Who is it for?",
    hint: "The people you want to reach: who they are, what gets in their way, what they want.",
    example:
      "Working parents in their 30s and 40s who want to eat better but have no time to plan meals. They follow food accounts on Instagram and listen to podcasts on the school run.",
    label: "Who it is for",
  },
  {
    key: "promise",
    title: "What do you promise?",
    hint: "What people get from you, and what makes you different from others who do the same.",
    example:
      "Healthy dinners in 20 minutes without counting calories. Every plan is built around what kids will actually eat, and I answer questions myself every week.",
    label: "What they promise and what makes them different",
  },
  {
    key: "links",
    title: "Where can people find you?",
    hint: "Your website and any other links, such as a shop, booking page or YouTube channel.",
    example:
      "https://danareyes.example\nhttps://youtube.com/@danareyes\nhttps://danareyes.example/book",
    label: "Their links",
  },
];

/** The answers, tidied: trimmed, each kept short enough, empty ones left out. */
export function cleanBusiness(business: Business): Business {
  const clean: Business = {};
  for (const { key } of BUSINESS_QUESTIONS) {
    const value = (business[key] ?? "").trim().slice(0, BUSINESS_ANSWER_MAX);
    if (value) clean[key] = value;
  }
  return clean;
}

/** The web addresses in the links answer, in order, each once. */
export function businessLinks(links: string | undefined): string[] {
  const found = (links ?? "").match(/(?:https?:\/\/|www\.)[^\s,;<>"')]+/gi) ?? [];
  const urls = found.map((each) =>
    (/^https?:\/\//i.test(each) ? each : `https://${each}`).replace(/[.]+$/, ""),
  );
  return [...new Set(urls)];
}

/** What the agent is told about the business, or undefined when nothing was answered. */
export function businessText(business: Business | null | undefined): string | undefined {
  if (!business) return undefined;
  const clean = cleanBusiness(business);
  const parts = BUSINESS_QUESTIONS.filter(({ key }) => clean[key]).map(
    ({ key, label }) => `${label}: ${clean[key]}`,
  );
  if (parts.length === 0) return undefined;
  return [
    "About the team's business. Use it to pick what matters to their audience and to word titles, hooks and calls to action for them. Spell their names and offers as written here:",
    ...parts,
  ].join("\n");
}

import type { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

/** What the Agent page reads (convex teamAgent.get). */
export type LoadedAgent = NonNullable<FunctionReturnType<typeof api.agent.teamAgent.get>>;

/** A date as the page shows it: "Nov 28". */
export function day(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

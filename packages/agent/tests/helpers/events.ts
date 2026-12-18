import type { AgentControllerEvent } from "@mastra/core/agent-controller";

type EventType = AgentControllerEvent["type"];
type EventOf<T extends EventType> = Extract<AgentControllerEvent, { type: T }>;

/** The events of one type, typed as that event. */
export function eventsOf<T extends EventType>(events: AgentControllerEvent[], type: T) {
  return events.filter((e): e is EventOf<T> => e.type === type);
}

/** The first event of one type; fails the test when there is none. */
export function eventOf<T extends EventType>(events: AgentControllerEvent[], type: T) {
  const found = eventsOf(events, type)[0];
  if (!found) throw new Error(`no ${type} event`);
  return found;
}

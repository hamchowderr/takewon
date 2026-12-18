import { fromAgent } from "../agentToken";

export type AgentBody = {
  body: Record<string, unknown>;
  /** A text field of the body, or "" when it is missing, blank, or longer than `most`. */
  text: (key: string, most?: number) => string;
};

/**
 * The JSON body of a call from the agent server. Only a caller holding MASTRA_JWT_SECRET
 * is answered: anyone else, or a body that is not JSON, gets the answer to send back.
 */
export async function agentBody(request: Request): Promise<AgentBody | Response> {
  if (!(await fromAgent(request))) return new Response("Not the agent server", { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response("Body must be JSON", { status: 400 });
  }
  const text = (key: string, most = 512) => {
    const value = body[key];
    return typeof value === "string" && value.trim() && value.length <= most ? value : "";
  };
  return { body, text };
}

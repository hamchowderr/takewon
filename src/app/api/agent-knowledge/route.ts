import { forward } from "@/lib/mastra-proxy";

// What the agent reads for the team the person has open (packages/agent
// takewon/agent-knowledge.ts), for the Agent page's Knowledge tab, and Add Page.
export async function GET(request: Request) {
  return forward(request, "/takewon/knowledge/agent-pages");
}

export async function POST(request: Request) {
  return forward(request, "/takewon/knowledge/agent-pages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
}

import { readMany } from "@/lib/mastra-proxy";

// GET /api/agent-controller/open → everything the agent panel shows when it opens (the
// conversations, the current goal, learned memory and schedules) in one request, so the
// user is looked up once instead of once per panel.
export async function GET(req: Request) {
  const read = await readMany(req, {
    threads: "/agent-controller/threads",
    goal: "/agent-controller/goal",
    om: "/agent-controller/om",
    schedules: "/agent-controller/schedules",
  });
  if (read instanceof Response) return read;
  return Response.json(read, { headers: { "cache-control": "no-store" } });
}

import { forward } from "@/lib/mastra-proxy";

// What the agent server has switched on (packages/agent takewon/profile.ts), for
// Settings → Agent. Signed as the person, like every other call to the agent.
export async function GET(request: Request) {
  return forward(request, "/takewon/profile");
}

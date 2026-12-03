import { forward } from "@/lib/mastra-proxy";

// The desktop app's page asks the agent for its next job on this computer, and waits up
// to 25 seconds for one (packages/agent takewon/computer-link.ts). Signed as the person,
// so a page only ever gets its own person's jobs.
export const maxDuration = 60;

export async function GET(request: Request) {
  return forward(request, "/takewon/computer/next", { signal: request.signal });
}

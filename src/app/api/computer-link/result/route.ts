import { forward } from "@/lib/mastra-proxy";

// The page's answer to a job it took from GET /api/computer-link/next.
export async function POST(request: Request) {
  return forward(request, "/takewon/computer/result", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
}

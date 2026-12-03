// Lets the desktop app (apps/desktop) tell this dashboard from any other site when
// someone types an address. Public on purpose: it says only which app this is.
export function GET() {
  return Response.json({ app: "takewon" });
}

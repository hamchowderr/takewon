import type { Metadata } from "next";

import { LinkedRoleStart } from "@/components/discord-linked-role/linked-role-start";

export const instant = false;

export const metadata: Metadata = { title: "Connect to Discord" };

// The Discord app's Linked Roles Verification URL. Discord sends people here when they
// connect takewon to a server role; signed out, the app shell signs them in and back.
export default function Page() {
  return <LinkedRoleStart />;
}

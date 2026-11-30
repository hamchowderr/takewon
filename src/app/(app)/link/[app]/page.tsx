import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CHAT_LINK_APPS, type ChatLinkApp } from "@/components/chat-link/chat-link-apps";
import { ChatLinkStart } from "@/components/chat-link/chat-link-start";

export const instant = false;

export const metadata: Metadata = { title: "Connect your account" };

export function generateStaticParams() {
  return CHAT_LINK_APPS.map((app) => ({ app }));
}

// A chat app's bot links here when it doesn't know who wrote to it. Signed out, the app
// shell sends them to sign in and back. Then their account on that app is linked to
// them on the team, with the app's own sign-in, and nobody copies a code.
export default async function Page({ params }: { params: Promise<{ app: string }> }) {
  const { app } = await params;
  if (!CHAT_LINK_APPS.includes(app as ChatLinkApp)) notFound();
  return <ChatLinkStart app={app as ChatLinkApp} />;
}

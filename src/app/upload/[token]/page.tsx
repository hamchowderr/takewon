import type { Metadata } from "next";
import { Suspense } from "react";

import { ChatUploadPage } from "@/components/uploads/chat-upload-page";

// The page the agent sends in a chat app to bring a file in. Nobody signs in here: the
// link is the key, for one person on one team, for an hour.
export const metadata: Metadata = { title: "Send files", robots: { index: false, follow: false } };
export const instant = false;

async function Upload({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ChatUploadPage token={token} />;
}

export default function Page(props: PageProps<"/upload/[token]">) {
  return (
    <Suspense>
      <Upload params={props.params} />
    </Suspense>
  );
}

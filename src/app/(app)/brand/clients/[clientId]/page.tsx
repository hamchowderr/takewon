import type { Id } from "@convex/_generated/dataModel";
import type { Metadata } from "next";
import { Suspense } from "react";

import { KitEditor } from "@/components/brand/kit-editor";

export const metadata: Metadata = { title: "Client Brand Kit" };
export const instant = false;

async function One({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  return <KitEditor clientId={clientId as Id<"clients">} />;
}

export default function Page(props: PageProps<"/brand/clients/[clientId]">) {
  return (
    <Suspense>
      <One params={props.params} />
    </Suspense>
  );
}

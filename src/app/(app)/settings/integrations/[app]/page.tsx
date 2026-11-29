import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { IntegrationSection } from "@/components/settings/settings-section";
import { INTEGRATIONS, integration, settingsPathFor } from "@/components/settings/settings-pages";

export const instant = false;

export function generateStaticParams() {
  return INTEGRATIONS.map((app) => ({ app: app.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ app: string }>;
}): Promise<Metadata> {
  const { app } = await params;
  const found = integration(app);
  return { title: found ? `${found.title} · Integrations` : "Integrations" };
}

export default async function Page({ params }: { params: Promise<{ app: string }> }) {
  const { app } = await params;
  const found = integration(app);
  // Video Links left Integrations for the Library (Site Sign-Ins); old links still land.
  if (!found && app === "video-links") redirect(settingsPathFor(app));
  if (!found) notFound();
  return <IntegrationSection slug={found.slug} />;
}

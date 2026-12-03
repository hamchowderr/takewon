import type { Metadata } from "next";

import { KitEditor } from "@/components/brand/kit-editor";

export const metadata: Metadata = { title: "Team Brand Kit" };
export const instant = false;

export default function Page() {
  return <KitEditor />;
}

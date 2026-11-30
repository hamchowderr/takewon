import type { Metadata } from "next";

import { StyleSetupView } from "@/components/style-setup/style-setup-view";

export const metadata: Metadata = { title: "Style Setup" };
export const instant = false;

export default function Page() {
  return <StyleSetupView />;
}

import type { Metadata } from "next";

import { ToolkitServer } from "@/components/admin/toolkit-server";

export const metadata: Metadata = { title: "Toolkit Server" };

export default function Page() {
  return <ToolkitServer />;
}

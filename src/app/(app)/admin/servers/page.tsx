import type { Metadata } from "next";

import { Servers } from "@/components/admin/servers";

export const metadata: Metadata = { title: "Servers" };

export default function Page() {
  return <Servers />;
}

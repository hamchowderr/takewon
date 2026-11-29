import type { Metadata } from "next";

import { BrandKitsView } from "@/components/brand/brand-kits-view";

export const metadata: Metadata = { title: "Brand" };
export const instant = false;

export default function Page() {
  return <BrandKitsView />;
}

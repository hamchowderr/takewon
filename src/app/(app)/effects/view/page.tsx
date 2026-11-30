import type { Metadata } from "next";
import { Suspense } from "react";

import { EffectView } from "@/components/effects/effect-view";

export const metadata: Metadata = { title: "Effects" };
export const instant = false;

export default function Page() {
  // Which effect is in the address (?id=), only known in the browser.
  return (
    <Suspense>
      <EffectView />
    </Suspense>
  );
}

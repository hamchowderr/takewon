"use client";

import { PageError } from "@/components/errors/page-error";

export default function RootError({ error, reset }: { error: Error; reset: () => void }) {
  return <PageError error={error} reset={reset} />;
}

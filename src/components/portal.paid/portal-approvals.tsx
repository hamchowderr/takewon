"use client";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

type Approval = { _id: string; title: string; at: number };

/** What the team is waiting on the client to approve, each opening its review room. */
export function PortalApprovals({ token, approvals }: { token: string; approvals: Approval[] }) {
  const router = useRouter();
  const openApproval = useMutation(api.paid.portal.openApproval);
  const [opening, setOpening] = useState<string | null>(null);
  if (approvals.length === 0) return null;

  async function open(reviewId: string) {
    setOpening(reviewId);
    try {
      const shareToken = await openApproval({ token, reviewId });
      router.push(`/share/${shareToken}?back=${encodeURIComponent(`/portal/${token}`)}`);
    } catch (caught) {
      toast.error(errorMessage(caught, "It could not be opened. Try again."));
      setOpening(null);
    }
  }

  return (
    <section aria-labelledby="portal-approvals" className="flex flex-col gap-2">
      <h2 id="portal-approvals" className="text-base font-semibold">
        Waiting For Your Approval
      </h2>
      <ul className="flex flex-col gap-2">
        {approvals.map((approval) => (
          <li key={approval._id}>
            <button
              type="button"
              disabled={opening !== null}
              onClick={() => void open(approval._id)}
              className="group hover:bg-muted focus-visible:ring-ring/50 flex w-full items-center gap-4 rounded-xl bg-surface p-3 text-left outline-none transition-colors focus-visible:ring-3 disabled:opacity-60"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium">{approval.title}</span>
                <span className="text-muted-foreground text-sm">
                  Sent {when.format(approval.at)}. Approve it or ask for changes.
                </span>
              </span>
              <ChevronRight
                aria-hidden="true"
                className="text-muted-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

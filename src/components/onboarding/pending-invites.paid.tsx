"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import { FullPageLoader } from "@/components/full-page-loader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

type Invite = { id: string; organizationId: string; organizationName: string; role: string };

/**
 * The first setup step for someone invited to a team who signed up without the link in
 * the invitation: the teams waiting for them, each with a Join button, in place of making a
 * team of their own. With no invitations it shows `otherwise`, the usual team step.
 */
export function PendingInvites({ otherwise }: { otherwise: ReactNode }) {
  const router = useRouter();
  const invites = useQuery(api.paid.invitations.waitingForMe);
  const [joining, setJoining] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (invites === undefined) return <FullPageLoader />;
  if (invites.length === 0) return otherwise;

  async function join(invite: Invite) {
    setProblem(null);
    setJoining(invite.id);
    const result = await authClient.organization.acceptInvitation({ invitationId: invite.id });
    if (result.error) {
      setJoining(null);
      setProblem(result.error.message ?? "The invitation could not be accepted.");
      return;
    }
    await authClient.organization.setActive({ organizationId: invite.organizationId });
    router.replace("/");
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold">
          {invites.length === 1 ? "Join your team" : "Join your teams"}
        </h1>
        <p className="text-muted-foreground">
          {invites.length === 1
            ? "You have been invited to a team on takewon."
            : "You have been invited to these teams on takewon. Join one to start."}
        </p>
      </div>
      <ul aria-label="Teams you are invited to" className="space-y-2">
        {invites.map((invite) => (
          <li
            key={invite.id}
            className="bg-muted/50 flex items-center justify-between gap-3 rounded-lg px-4 py-3"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{invite.organizationName}</p>
              <p className="text-muted-foreground text-sm">
                As {invite.role === "admin" ? "an admin" : `a ${invite.role}`}
              </p>
            </div>
            <Button
              onClick={() => join(invite)}
              disabled={joining !== null}
              aria-label={`Join ${invite.organizationName}`}
            >
              {joining === invite.id ? "Joining" : "Join"}
            </Button>
          </li>
        ))}
      </ul>
      {problem && (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

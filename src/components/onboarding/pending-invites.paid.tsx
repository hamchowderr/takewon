"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

type Invite = { id: string; organizationId: string; organizationName: string; role: string };

/**
 * The teams waiting for the signed-in person, on the first setup step, for someone who was
 * invited but signed up without the link in the invitation. Joining one takes them to it,
 * so they don't make a team of their own by mistake. Shows nothing when there are none.
 */
export function PendingInvites() {
  const router = useRouter();
  const invites = useQuery(api.paid.invitations.waitingForMe) ?? [];
  const [joining, setJoining] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (invites.length === 0) return null;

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
    <div className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">You have been invited</h2>
        <p className="text-muted-foreground text-sm">Join your team instead of making a new one.</p>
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
      <p className="text-muted-foreground pt-2 text-sm">Or make a team of your own below.</p>
    </div>
  );
}

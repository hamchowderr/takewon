"use client";

import type { Member, User } from "better-auth/client";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { EditMemberRolesDialog } from "@/components/auth/organization/edit-member-roles-dialog";
import { RemoveMemberDialog } from "@/components/auth/organization/remove-member-dialog";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { TEAM_MEMBER_WORDS } from "@/lib/auth-words";

import { roleNames } from "./team-card";

export type TeamPerson = {
  id: string;
  userId: string;
  role: string;
  name: string;
  email: string;
  image: string | null;
};

/**
 * Change someone's role or take them off the team, with Better Auth UI's own dialogs.
 * Better Auth decides who may: owners and admins manage people, only owners touch owners or
 * make someone an owner, and a team always keeps one owner. These buttons follow the same
 * rules, so nobody is offered a change that would be refused. Handing a team over is
 * making someone else an owner, then changing your own role.
 */
export function MemberActions({
  person,
  myRole,
  owners,
  organizationId,
}: {
  person: TeamPerson;
  myRole: string | undefined;
  owners: number;
  organizationId: string;
}) {
  const iAmOwner = myRole === "owner";
  if (!iAmOwner && myRole !== "admin") return null;
  if (person.role === "owner" && !iAmOwner) return null;
  return (
    <MemberButtons
      person={person}
      iAmOwner={iAmOwner}
      owners={owners}
      organizationId={organizationId}
    />
  );
}

function MemberButtons({
  person,
  iAmOwner,
  owners,
  organizationId,
}: {
  person: TeamPerson;
  iAmOwner: boolean;
  owners: number;
  organizationId: string;
}) {
  const myId = authClient.useSession().data?.user.id;
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);

  const isOwner = person.role === "owner";
  const isMe = person.userId === myId;
  const onlyOwner = isOwner && owners <= 1;
  const roles = Object.entries(roleNames).filter(([role]) => iAmOwner || role !== "owner");
  const member = {
    id: person.id,
    userId: person.userId,
    organizationId,
    role: person.role,
    createdAt: new Date(0),
    user: { name: person.name, email: person.email, image: person.image },
  } as Member & { user: Partial<User> };

  return (
    <span className="flex shrink-0 items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label={`Change role for ${person.name}`}
        onClick={() => setEditing(true)}
      >
        <Pencil />
      </Button>
      <EditMemberRolesDialog
        member={member}
        open={editing}
        onOpenChange={setEditing}
        organizationId={organizationId}
        roles={roles}
        protectedRole="owner"
        protectedRoleRemovalDisabled={onlyOwner}
      />
      {!isMe && (
        <>
          <Button
            variant="outline"
            size="icon"
            className="text-destructive size-8"
            aria-label={`Remove ${person.name} from the team`}
            disabled={onlyOwner}
            title={onlyOwner ? TEAM_MEMBER_WORDS.onlyOwnerActionDisabled : undefined}
            onClick={() => setRemoving(true)}
          >
            <Trash2 />
          </Button>
          {!onlyOwner && (
            <RemoveMemberDialog member={member} open={removing} onOpenChange={setRemoving} />
          )}
        </>
      )}
    </span>
  );
}

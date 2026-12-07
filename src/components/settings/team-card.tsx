"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { LIST_ROW, LIST_ROWS } from "@/components/ui/item-list";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTeam } from "@/lib/team-context";

import { DeleteTeam } from "./delete-team";
import { MemberActions } from "./member-actions";
import { InviteForm, PendingInvite } from "./team-invites.paid";
import { SettingsSection } from "./settings-shell";

export const roleNames: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

/** "Maya Ortiz" → "MO", for a teammate without a photo. */
function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

/** Who is on the team. Inviting more people is paid (team-invites.paid.tsx). */
export function TeamCard({ canEdit }: { canEdit: boolean }) {
  const team = useActiveTeam();
  const people = useQuery(api.teams.people, { organizationId: team.id });
  const myRole = useQuery(api.teams.mine)?.find((each) => each.id === team.id)?.role;
  const owners = people?.members.filter((person) => person.role === "owner").length ?? 0;

  return (
    <SettingsSection className="gap-6">
      {canEdit && <InviteForm />}

      {people === undefined ? (
        <Skeleton className="h-16 rounded-lg" />
      ) : (
        <ul aria-label="People on the Team" className={`${LIST_ROWS} text-sm`}>
          {people.members.map((person) => (
            <li key={person.id} className={`${LIST_ROW} flex items-center justify-between gap-3`}>
              <span className="flex min-w-0 items-center gap-3">
                <Avatar className="size-8">
                  {person.image && <AvatarImage src={person.image} alt="" />}
                  <AvatarFallback>{initials(person.name)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {person.name}
                    {person.title && (
                      <span className="text-muted-foreground font-normal"> · {person.title}</span>
                    )}
                  </span>
                  <span className="text-muted-foreground block truncate">{person.email}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge variant="secondary">{roleNames[person.role] ?? person.role}</Badge>
                <MemberActions
                  person={person}
                  myRole={myRole}
                  owners={owners}
                  organizationId={team.id}
                />
              </span>
            </li>
          ))}
          {people.invitations.map((invite) => (
            <PendingInvite key={invite.id} invite={invite} canEdit={canEdit} />
          ))}
        </ul>
      )}

      <DeleteTeam />
    </SettingsSection>
  );
}

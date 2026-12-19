import { api } from "@convex/_generated/api";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { AuthUiProvider } from "@/components/auth-ui-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TeamContext } from "@/lib/team-context";
import { answerQuery } from "@/test/convex";
import { TEAM } from "@/test/render";

import { TeamCard } from "./team-card";

/**
 * Settings > Members: owners and admins change someone's role or take them off the team,
 * through Better Auth's organization plugin (updateMemberRole, removeMember).
 */
const auth = vi.hoisted(() => ({
  updateMemberRole: vi.fn(async (body: { memberId: string; role: string[] }) => ({
    id: body.memberId,
    role: body.role.join(","),
  })),
  removeMember: vi.fn(async (_body: { memberIdOrEmail: string }) => ({ member: {} })),
}));

vi.mock("@/lib/auth-client", () => {
  const user = { id: "u1", name: "Maya Ortiz", email: "maya@example.test" };
  const session = { user, session: { id: "s1", userId: "u1", activeOrganizationId: "team_1" } };
  return {
    authClient: {
      useSession: () => ({ isPending: false, data: session }),
      getSession: vi.fn(async () => session),
      organization: {
        updateMemberRole: auth.updateMemberRole,
        removeMember: auth.removeMember,
      },
      $store: { notify: vi.fn(), listen: vi.fn(), atoms: {} },
    },
  };
});

const person = (id: string, name: string, role: string) => ({
  id: `m-${id}`,
  userId: id,
  role,
  name,
  email: `${id}@example.test`,
  image: null,
  title: null,
});

const maya = person("u1", "Maya Ortiz", "owner");
const olu = person("u2", "Olu Bello", "member");
const ada = person("u3", "Ada Park", "owner");

function members(myRole: string, people = [maya, olu]) {
  answerQuery(api.team.settings.get, {
    edition: "hosted",
    trialDays: 0,
    inviteOnly: false,
    signInWith: { google: false },
    emailConfigured: true,
    emailVerification: true,
  });
  answerQuery(api.team.email.status, { configured: true } as never);
  answerQuery(api.team.teams.mine, [{ id: TEAM.id, name: TEAM.name, role: myRole }]);
  answerQuery(api.team.teams.people, { members: people, invitations: [] });
  render(
    <AuthUiProvider>
      <TeamContext.Provider value={TEAM}>
        <TooltipProvider>
          <TeamCard canEdit={myRole !== "member"} />
        </TooltipProvider>
      </TeamContext.Provider>
    </AuthUiProvider>,
  );
}

const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

beforeEach(() => {
  auth.updateMemberRole.mockClear();
  auth.removeMember.mockClear();
});

describe("managing people on the team", () => {
  test("an owner makes a teammate an owner", async () => {
    members("owner");
    fireEvent.click(within(row("Olu Bello")).getByRole("button", { name: /Change role/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: "Member" })).toBeChecked();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Owner" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Save/ }));
    await waitFor(() =>
      expect(auth.updateMemberRole).toHaveBeenCalledWith(
        expect.objectContaining({ memberId: "m-u2", organizationId: TEAM.id, role: ["owner"] }),
      ),
    );
  });

  test("an owner removes someone after confirming", async () => {
    members("owner");
    fireEvent.click(within(row("Olu Bello")).getByRole("button", { name: /Remove Olu Bello/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("They lose access to this team right away.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove From Team" }));
    await waitFor(() =>
      expect(auth.removeMember).toHaveBeenCalledWith(
        expect.objectContaining({ memberIdOrEmail: "m-u2", organizationId: TEAM.id }),
      ),
    );
  });

  test("the only owner can't remove themselves or step down", async () => {
    members("owner");
    const me = row("Maya Ortiz");
    expect(within(me).queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
    fireEvent.click(within(me).getByRole("button", { name: /Change role/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: "Owner" })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: "Admin" })).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: "Member" })).toBeDisabled();
  });

  test("with a second owner, an owner can hand over and step down", async () => {
    members("owner", [maya, ada, olu]);
    fireEvent.click(within(row("Maya Ortiz")).getByRole("button", { name: /Change role/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Admin" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Save/ }));
    await waitFor(() =>
      expect(auth.updateMemberRole).toHaveBeenCalledWith(
        expect.objectContaining({ memberId: "m-u1", role: ["admin"] }),
      ),
    );
    expect(within(row("Ada Park")).getByRole("button", { name: /Remove Ada Park/ })).toBeEnabled();
  });

  test("an admin manages members but not owners, and can't make anyone an owner", async () => {
    members("admin");
    expect(within(row("Maya Ortiz")).queryByRole("button")).not.toBeInTheDocument();
    fireEvent.click(within(row("Olu Bello")).getByRole("button", { name: /Change role/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("radio", { name: "Owner" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: "Admin" })).toBeInTheDocument();
  });

  test("a member sees who is on the team and nothing to change", () => {
    members("member");
    expect(within(row("Olu Bello")).queryByRole("button")).not.toBeInTheDocument();
    expect(within(row("Maya Ortiz")).queryByRole("button")).not.toBeInTheDocument();
  });
});

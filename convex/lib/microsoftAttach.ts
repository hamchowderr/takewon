import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { accessTokenOf, newestAccountOf } from "./accountTokens";
import { MICROSOFT } from "./linkProviders/shared";
import { graphBase, ready } from "./microsoftGraph";
import { grantsIn } from "./microsoftScopes";

/**
 * The Convex side of connecting a Microsoft account, shared by Microsoft 365 recordings
 * and OneDrive files. The member links Microsoft to their own account with Better Auth
 * (one linked account per Microsoft login, provider "microsoft"), and each service's
 * `attach` puts it on the team in its own table.
 */

/** What the linked account lets the dashboard do, as `saveConnection` takes it. */
export const grantsValidator = v.object({
  files: v.boolean(),
  oneDrive: v.boolean(),
  shared: v.boolean(),
  channels: v.boolean(),
});

/** A Microsoft account being put on a team. */
export type MicrosoftConnection = {
  organizationId: string;
  userId: string;
  authAccountId: string;
  msUserId: string;
  email: string;
  name: string;
  grants: ReturnType<typeof grantsIn>;
};

/** Who the linked Microsoft account is, read with its own token. */
async function microsoftProfile(token: string) {
  const response = await fetch(`${graphBase()}/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return (await response.json()) as {
    displayName?: string;
    mail?: string | null;
    userPrincipalName?: string;
  };
}

/**
 * Puts the Microsoft account the member linked most recently on the team, for one
 * service. Returns how it went, for Settings: the service's result, "not_ready",
 * "refused" (nothing linked), "missing_access" (Microsoft did not allow what the service
 * needs), "unreachable", or the service's own refusal.
 */
export async function attachMicrosoft(
  ctx: ActionCtx,
  service: {
    organizationId: string;
    needs: (grants: ReturnType<typeof grantsIn>) => boolean;
    linker: () => Promise<{ userId: string }>;
    save: (args: MicrosoftConnection) => Promise<{ result: string; kept: boolean }>;
  },
): Promise<string> {
  const { userId } = await service.linker();
  if (!ready()) return "not_ready";
  const linked = await newestAccountOf(ctx, userId, MICROSOFT);
  if (!linked) return "refused";
  const letGo = (authAccountId: string) =>
    ctx.scheduler.runAfter(0, internal.integrations.microsoftAccount.letGo, { authAccountId });
  const grants = grantsIn(linked.scope);
  if (!service.needs(grants)) {
    await letGo(linked._id);
    return "missing_access";
  }
  let me: Awaited<ReturnType<typeof microsoftProfile>>;
  try {
    me = await microsoftProfile(await accessTokenOf(ctx, linked._id));
  } catch {
    return "unreachable";
  }
  if (!me) return "unreachable";
  const email = me.mail || me.userPrincipalName || "";
  const saved = await service.save({
    organizationId: service.organizationId,
    userId,
    authAccountId: linked._id,
    msUserId: linked.accountId,
    email,
    name: me.displayName || email || "Microsoft account",
    grants,
  });
  // Refused by the team: let go unless a Microsoft service still uses it. (`save` lets go
  // of an account a reconnect replaced, with its watch.)
  if (!saved.kept) await letGo(linked._id);
  return saved.result;
}

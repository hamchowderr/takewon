import { authClient } from "@/lib/auth-client";

/**
 * Where a service's sign-in starts when a member connects it from Settings: Better Auth
 * links the account to the member (convex/lib/connectionProviders.ts) and sends them back
 * to `page` with `?<param>=linked`, or `=refused` when it did not finish. The card then
 * puts the linked account on the team (see useSignInResult's `attach`). `scopes` asks for
 * more than the provider's own, as Google Meet and Google Drive do on one Google account.
 */
export async function linkAccount(
  provider: "dropbox" | "google-workspace" | "microsoft",
  page: string,
  param: string,
  scopes?: readonly string[],
) {
  const { data, error } = await authClient.linkSocial({
    provider,
    ...(scopes ? { scopes: [...scopes] } : {}),
    callbackURL: `${page}?${param}=linked`,
    errorCallbackURL: `${page}?${param}=refused`,
    disableRedirect: true,
  });
  if (error || !data?.url) throw new Error(error?.message ?? "No sign-in address came back.");
  return data.url;
}

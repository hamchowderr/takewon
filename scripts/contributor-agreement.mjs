// Fails a pull request from anyone but the owner until its description carries the
// contributor licence agreement line (CONTRIBUTOR_LICENSE_AGREEMENT.md). Bots that only
// bump dependencies are let through: they contribute no code of their own.
export const OWNER = "hamchowderr";
export const AGREEMENT = "I agree to the Takewon Contributor Licence Agreement.";

export function needsAgreement(author) {
  return author !== OWNER && !/\[bot\]$/.test(author ?? "");
}

export function checkPullRequest({ author, body }) {
  if (!needsAgreement(author)) return { ok: true, reason: `${author} does not need the agreement` };
  if ((body ?? "").includes(AGREEMENT)) return { ok: true, reason: "agreement line found" };
  return {
    ok: false,
    reason: `Add this line to the pull request description: "${AGREEMENT}" (see CONTRIBUTOR_LICENSE_AGREEMENT.md)`,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = checkPullRequest({ author: process.env.PR_AUTHOR, body: process.env.PR_BODY });
  console.log(result.reason);
  process.exit(result.ok ? 0 : 1);
}

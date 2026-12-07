# Paid Code

Takewon's core is under the Sustainable Use License. A few features are paid: their code is in `.paid.` files, `.paid` folders and folders named `paid`, under the Takewon License ([LICENSE_PAID.md](../LICENSE_PAID.md)). This page says which features those are, where their code lives, and how the core reaches them. See [licensing.md](licensing.md) for the licences themselves.

## Editions

The list of features and editions is one package, `@takewon/license` (`packages/license/src/features.ts`), used by the backend, the web app and, later, the licence keys.

| Edition    | Key               | Includes                                                                                                                 |
| ---------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Community  | none              | Every editing step, automations, webhooks, MCP, the agent. One person per team, one team per person, no limit on people. |
| Registered | free, by email    | Community, plus Automation Folders and Run History Search.                                                               |
| Paid       | one-time paid key | Registered, plus Team Members and Sharing, More Than One Team, Approvals and Client Review.                              |
| Hosted     | a monthly plan    | What the plan includes, on app.takewon.com.                                                                              |

## The gate

`convex/lib/plan.ts` decides what a copy may use, on every call (`planFor(ctx)`). `requireFeature(ctx, "client_review")` refuses a paid feature the copy's edition does not include, with the message "Client Review needs a takewon licence key." The agent and MCP pass that message on as it is. A second team is refused the same way ("More Than One Team needs a takewon licence key."), not with Better Auth's own words.

During the beta nothing is locked: while the Convex setting `LICENSE_GATES` is unset, every feature is on, and the hosted edition keeps every feature on until hosted plans ship. With `LICENSE_GATES=on`, a self-hosted copy runs as what its licence key says, or as Community without a valid key. The key pasted in the app (`convex/licence.ts`, one row in `licenceKey`) wins over the Convex setting `TAKEWON_LICENSE_KEY`. Only the person who runs the copy may change it: the `OPERATOR_EMAILS` people when that is set, otherwise the first account on the copy. The limits on people per team and teams per person come from the edition list, with any numbers the key sets on top (`Plan.quotas`).

## Licence keys

A key is one line, `TKW1.<payload>.<signature>`, signed with Ed25519 (`packages/license/src/key.ts`). The payload names the edition, the features it unlocks, any quota numbers, the holder's name and email, when it was issued and `updatesUntil`: builds released after that date are not covered. The app checks the key against the public keys built into `PUBLIC_KEYS`, with no network and no activation. A key from a newer signing key asks the person to update takewon first.

Each released version carries its release date, the time of the commit it is built from (`BUILD_DATE` in `convex/lib/buildDate.ts`, written by `scripts/stamp-build-date.mjs` in the setup image and by `pnpm deploy:backend`). A version released after the key's `updatesUntil` keeps all its data but runs with Community's features and limits; every version released on or before that day keeps the key's features for good. Its refusals have the code `updates_ended` and say "<Feature> is off in this version of takewon: it came out after your licence key's updates ended on <date>. Install a version released on or before <date>, or renew updates." Plan & Usage and the locked controls say the same, with a link to the versions the key covers (each version's images are tagged `sha-<commit>`). Plan & Usage says when the updates end from 30 days before. Before the setup image or `pnpm deploy:backend` pushes a version the key doesn't cover, `scripts/update-coverage.mjs` prints a warning; the push still goes ahead. A key without `updatesUntil`, and code run straight from a clone (no date), are never locked this way.

A Business key for a paid invoice comes from `issueBusinessKey` (`packages/license/src/issue.ts`): every paid feature, one year of updates from the payment day, and the invoice id as its order. The licence id comes from the invoice and the issue time is the payment time, so the same invoice always signs to the same key. A renewal adds a year to the later of the old end and the payment day. It refuses a private key that doesn't match the trusted public key for its key id. takewon's own backend issues them: `licenceIssuing.issueForInvoice` (`convex/licenceIssuing.ts`) signs the key with `TAKEWON_LICENSE_SIGNING_KEY`, keeps one row per invoice in `issuedLicences` and emails it once, n8n's way: the key, an **Activate Licence Key** button that opens the buyer's copy at `/settings/plan?key=…` when the copy's address is known, and where to paste it otherwise (`licenceKeyEmail` in `@takewon/email`). A deployment without the signing key refuses to issue.

A free Registered key comes from `issueRegisteredKey`: the Registered extras, every version, no order. A copy's backend asks for one with `POST /licence/register` (`{email, copyId, copyUrl}`) on takewon's own backend, as n8n's "Send me a free license key" does. `licenceIssuing.register` refuses malformed and throwaway addresses, allows three requests a day per mailbox and per copy, and keeps one free key per mailbox: asking again re-sends the same key with the newest copy's Activate Licence Key button. A deployment without the signing key answers 404.

A Business key whose payment is refunded in full or disputed is revoked (`convex/licenceRevocations.ts`). The same Stripe webhook also takes `invoice_payment.paid`, which says which payment paid which invoice (kept in `stripeInvoicePayments`), then `charge.refunded` with the charge refunded in full and `charge.dispute.created` set `revokedAt` on that invoice's `issuedLicences` row. A partial refund revokes nothing. `GET /licence/revocations` returns every revoked licence id as a refund list, `TKWR1.<payload>.<signature>` signed with the same key (`signRefundList` and `verifyRefundList` in `packages/license/src/key.ts`). Licence ids carry no personal data, so the list is public. A deployment without the signing key answers 404.

Once a day (`convex/refundList.ts`, cron "check the licence refund list") a copy with `LICENSE_GATES=on` and a licence key in use reads the refund list from the licence service (`TAKEWON_LICENSE_SERVICE_URL`, `GET /licence/revocations`): the ids of keys whose payment was refunded or disputed, signed like a key (`TKWR1`). It keeps the newest list that checks out in `licenceRefundList`; a failed request, a bad signature or an older list changes nothing. A key on the kept list runs as Community, and Plan & Usage says "This licence key's payment was refunded or disputed, so it no longer unlocks paid features." `TAKEWON_LICENSE_ONLINE_CHECKS=off` turns the request off; a copy that never reads the list keeps its key.

## Where each paid feature lives

| Feature                  | Paid code                                                                                                                                                                                                                                                                | State                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client Review            | `convex/paid/` (`portal`, `reviewShares`, `sharedReview`, `sharedPresence`), `convex/lib/clientLinks.paid.ts`, `src/components/portal.paid/`, `src/components/review/shared-review.paid.tsx`, `share-dialog.paid.tsx`, `src/components/clients/portal-settings.paid.tsx` | Moved. Turning on a review link or a client portal goes through the gate.                                                                                                                                           |
| Approvals                | Asking named teammates to approve, with a time limit: `packages/automation-core/src/approval.paid.ts`, `convex/lib/approvals.paid.ts`, `src/components/automations/approval-panel.paid.tsx`, `approval-status.paid.tsx`                                                  | Moved. An Approval step that names reviewers can't be switched on or run without the feature. The Approval step itself (a person approves a run before it goes on), and approving from Slack or Discord, stay core. |
| Team Members and Sharing | `src/components/settings/team-invites.paid.tsx` (inviting, pending invitations), `src/components/auth/accept-invitation.paid.tsx`, `src/components/onboarding/pending-invites.paid.tsx`                                                                                              | Moved. Creating an invitation goes through the gate (`beforeCreateInvitation` in `convex/auth.ts`), and Community allows one person per team.                                                                       |
| More Than One Team       | No code of its own: the same create-team form makes a person's first team.                                                                                                                                                                                               | Gated. Community allows one team per person (`organizationLimit` in `convex/auth.ts`).                                                                                                                              |

Clients and projects inside a team stay core. So do chat review posts, except client feedback.

## Seams

Core code reaches paid code only at these places. ESLint (`no-restricted-imports` in `eslint.config.mjs`) fails on any other import of paid code; a new seam goes in this table and in `SEAMS` there. Tests and generated files are not counted.

| Core file                                                                          | Paid code it uses                               | Why                                                           |
| ---------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| `convex/clients.ts`                                                                | `removePortal` from `convex/paid/portal`        | Deleting a client also removes its portal.                    |
| `convex/mcp.ts`, `convex/runs.ts`                                                  | `approvalView` from `convex/lib/approvals.paid` | Showing who is asked to approve a step.                       |
| `packages/automation-core/src/index.ts`, `logic.ts`, `registry.ts`, `workflows.ts` | `approval.paid`                                 | The Approval step reads its reviewer and time-limit settings. |
| `src/components/automations/node-panel.tsx`, `workflow-bar.tsx`                    | `approval-panel.paid`                           | The reviewer settings of an Approval step.                    |
| `src/components/automations/run-steps.tsx`, `clips-run.tsx`                        | `approval-status.paid`                          | Who a waiting approval is with.                               |
| `src/components/review/review-room.tsx`                                            | `share-dialog.paid`                             | The Share button in a review room.                            |
| `src/components/clients/client-view.tsx`                                           | `portal-settings.paid`                          | The client portal settings on a client's page.                |
| `src/app/share/[token]/page.tsx`                                                   | `shared-review.paid`                            | The page a client opens from a review link.                   |
| `src/app/(auth)/accept-invitation/[invitationId]/page.tsx`                         | `accept-invitation.paid`                        | The page an invited person opens.                             |
| `src/components/settings/team-card.tsx`                                            | `team-invites.paid`                             | Inviting people from the team settings.                       |
| `src/app/onboarding/page.tsx`                                                      | `pending-invites.paid`                          | Joining a team you were invited to, on the first setup step.  |
| `src/app/portal/[token]/page.tsx`, `src/app/portal/[token]/[projectId]/page.tsx`   | `portal.paid/portal-view`                       | The client portal pages.                                      |

## Adding paid code

- Name the file `name.paid.ts(x)`, or put it in a `.paid` folder. Convex function files can have only one dot, so paid Convex functions go in `convex/paid/` and are called as `api.paid.<file>.<name>`.
- Call `requireFeature(...)` in the mutations and actions that turn the feature on.
- In the app, keep the control in view: `useFeatureLock(feature)` (`src/components/plan/locked-feature.tsx`) says whether the copy leaves it out; disable the control and show `<LockedFeature lock={lock} />` under it, which names the feature and links to the pricing page and Plan & Usage for the copy's owner.
- Keep the core working without it: reach it through a seam that hides the paid part, and list the seam above.
- No licence header in paid files; the folder or file name is what puts them under the Takewon License.

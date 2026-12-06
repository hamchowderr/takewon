import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { EDITION_FEATURES, EDITION_QUOTAS } from "@takewon/license";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { TeamApprovalSettings } from "@/components/automations/approval-panel.paid";
import { ShareDialog } from "@/components/review/share-dialog.paid";
import { PLANS_URL } from "@/components/settings/plan-card";
import { InviteForm } from "@/components/settings/team-invites.paid";
import { answerQuery, mutationOf } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { LockedFeature, PLAN_PAGE } from "./locked-feature";

const KEY = { source: null, edition: null, updatesUntil: null, holder: null, problem: null };

/** The plan a Community copy with gates on reports, for its owner or anyone else. */
function community(canChange = true) {
  answerQuery(api.licence.get, {
    gates: true,
    edition: "community",
    features: EDITION_FEATURES.community,
    quotas: EDITION_QUOTAS.community,
    updatesEnded: null,
    lockedByUpdates: [],
    key: KEY,
    canChange,
  });
}

function business() {
  answerQuery(api.licence.get, {
    gates: true,
    edition: "paid",
    features: EDITION_FEATURES.paid,
    quotas: EDITION_QUOTAS.paid,
    updatesEnded: null,
    lockedByUpdates: [],
    key: KEY,
    canChange: true,
  });
}

const members = [
  { userId: "olu", name: "Olu Bello", email: "olu@example.test", role: "owner" },
  { userId: "ana", name: "Ana Reyes", email: "ana@example.test", role: "member" },
];

// Dec 4, 2026, the day the key's updates ended.
const ENDED = Date.UTC(2026, 11, 4) / 1000;

describe("a feature the copy's edition leaves out", () => {
  test("in a version newer than the key's updates, tells the owner to install an older one or renew", () => {
    renderInApp(
      <LockedFeature lock={{ feature: "sharing", canChange: true, updatesEnded: ENDED }} />,
    );
    expect(
      screen.getByText(
        /Team Members and Sharing is off in this version: it came out after the licence key's updates ended on Dec 4, 2026\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Versions It Covers" })).toHaveAttribute(
      "href",
      "https://github.com/hamchowderr/takewon/commits/main/?until=2026-12-04",
    );
    expect(screen.getByRole("link", { name: "Renew Updates" })).toHaveAttribute("href", PLANS_URL);
  });

  test("in a version newer than the key's updates, tells anyone else who can renew", () => {
    renderInApp(
      <LockedFeature lock={{ feature: "sharing", canChange: false, updatesEnded: ENDED }} />,
    );
    expect(screen.getByText(/to renew its updates\./)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  test("the invite form names the ended updates when the key covers inviting", () => {
    answerQuery(api.licence.get, {
      gates: true,
      edition: "paid",
      features: [],
      quotas: EDITION_QUOTAS.community,
      updatesEnded: ENDED,
      lockedByUpdates: EDITION_FEATURES.paid,
      key: { ...KEY, source: "app", edition: "paid", updatesUntil: ENDED },
      canChange: true,
    });
    renderInApp(<InviteForm />);
    expect(screen.getByLabelText("Invite by email")).toBeDisabled();
    expect(screen.getByText(/is off in this version/)).toBeInTheDocument();
  });

  test("tells the copy's owner where to get a key and where to enter it", () => {
    renderInApp(
      <LockedFeature lock={{ feature: "client_review", canChange: true, updatesEnded: null }} />,
    );
    expect(screen.getByText(/Client Review needs a takewon licence key\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a Key" })).toHaveAttribute("href", PLANS_URL);
    expect(screen.getByRole("link", { name: "Enter It" })).toHaveAttribute("href", PLAN_PAGE);
  });

  test("tells anyone else who can add one", () => {
    renderInApp(
      <LockedFeature lock={{ feature: "sharing", canChange: false, updatesEnded: null }} />,
    );
    expect(
      screen.getByText(/Ask the person who runs this copy of takewon to add one\./),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  test("inviting people stays in view but can't be used on Community", () => {
    community();
    renderInApp(<InviteForm />);
    expect(screen.getByLabelText("Invite by email")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();
    expect(screen.getByLabelText("Invite by email")).toHaveAccessibleDescription(
      /Team Members and Sharing needs a takewon licence key/,
    );
  });

  test("inviting people works with a Business key", () => {
    business();
    renderInApp(<InviteForm />);
    expect(screen.getByLabelText("Invite by email")).toBeEnabled();
    expect(screen.queryByText(/needs a takewon licence key/)).toBeNull();
  });

  test("a client link can't be made on Community, and works with a Business key", async () => {
    community(false);
    answerQuery(api.paid.reviewShares.forReview, null);
    const user = userEvent.setup();
    const { unmount } = renderInApp(<ShareDialog reviewId={"rev_1" as Id<"reviews">} />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(screen.getByText(/Client Review needs a takewon licence key/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
    unmount();

    business();
    renderInApp(<ShareDialog reviewId={"rev_1" as Id<"reviews">} />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(screen.queryByText(/needs a takewon licence key/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Create link" }));
    expect(mutationOf(api.paid.reviewShares.set)).toHaveBeenCalled();
  });

  test("an Approval step can't name new reviewers on Community, but can drop one", () => {
    community();
    answerQuery(api.teams.members, members);
    renderInApp(
      <TeamApprovalSettings
        node={{ id: "approval", kind: "approval", input: { reviewers: ["ana"] } }}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText(/Approvals needs a takewon licence key/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Olu Bello/ })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Ana Reyes/ })).toBeEnabled();
  });

  test("off-gate copies (the hosted app, the beta) show no lock", () => {
    answerQuery(api.licence.get, {
      gates: false,
      edition: "paid",
      features: EDITION_FEATURES.paid,
      quotas: EDITION_QUOTAS.paid,
      key: KEY,
      canChange: false,
    });
    renderInApp(<InviteForm />);
    expect(screen.getByLabelText("Invite by email")).toBeEnabled();
  });
});

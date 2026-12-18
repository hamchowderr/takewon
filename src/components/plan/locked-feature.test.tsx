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

import { FEATURE_PITCH } from "./feature-pitch";
import { LockedFeature, PLAN_PAGE } from "./locked-feature";

const KEY = { source: null, edition: null, updatesUntil: null, holder: null, problem: null };

/** The plan a Community copy with gates on reports, for its owner or anyone else. */
function community(canChange = true) {
  answerQuery(api.licence.licence.get, {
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
  answerQuery(api.licence.licence.get, {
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
    answerQuery(api.licence.licence.get, {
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

  test("tells the copy's owner what upgrading gives, with plans and where to enter a key", () => {
    renderInApp(
      <LockedFeature lock={{ feature: "client_review", canChange: true, updatesEnded: null }} />,
    );
    expect(screen.getByText("Upgrade to Send Work for Client Review")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Share a link so a client can watch a clip and approve it or ask for changes.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Plans" })).toHaveAttribute("href", PLANS_URL);
    expect(screen.getByRole("link", { name: "Enter Licence Key" })).toHaveAttribute(
      "href",
      PLAN_PAGE,
    );
    expect(screen.queryByText(/licence key\./i)).toBeNull();
  });

  test("offers a free key, not plans, for a feature registration unlocks", () => {
    renderInApp(
      <LockedFeature
        lock={{ feature: "automation_folders", canChange: true, updatesEnded: null }}
      />,
    );
    expect(screen.getByText("Get a Free Key to Sort Automations into Folders")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a Free Key" })).toHaveAttribute("href", PLANS_URL);
    expect(screen.queryByRole("link", { name: "View Plans" })).toBeNull();
  });

  test("every feature has an action-first title that never mentions a licence key", () => {
    for (const [feature, pitch] of Object.entries(FEATURE_PITCH)) {
      expect(pitch.title, feature).toMatch(/^(Upgrade to|Get a Free Key to) /);
      expect(`${pitch.title} ${pitch.benefit}`, feature).not.toMatch(/licen[cs]e/i);
    }
  });

  test("tells anyone else who can upgrade, with no links", () => {
    renderInApp(
      <LockedFeature lock={{ feature: "sharing", canChange: false, updatesEnded: null }} />,
    );
    expect(screen.getByText("Upgrade to Work as a Team")).toBeInTheDocument();
    expect(
      screen.getByText(/Ask the person who runs this copy of takewon to upgrade it\./),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  test("inviting people stays in view but can't be used on Community", () => {
    community();
    renderInApp(<InviteForm />);
    expect(screen.getByLabelText("Invite by email")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();
    expect(screen.getByLabelText("Invite by email")).toHaveAccessibleDescription(
      "Upgrade to Work as a Team",
    );
  });

  test("inviting people works with a Business key", () => {
    business();
    renderInApp(<InviteForm />);
    expect(screen.getByLabelText("Invite by email")).toBeEnabled();
    expect(screen.queryByText(/^Upgrade to/)).toBeNull();
  });

  test("a client link can't be made on Community, and works with a Business key", async () => {
    community(false);
    answerQuery(api.paid.reviewShares.forReview, null);
    const user = userEvent.setup();
    const { unmount } = renderInApp(<ShareDialog reviewId={"rev_1" as Id<"reviews">} />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(screen.getByText("Upgrade to Send Work for Client Review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
    unmount();

    business();
    renderInApp(<ShareDialog reviewId={"rev_1" as Id<"reviews">} />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(screen.queryByText(/^Upgrade to/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Create link" }));
    expect(mutationOf(api.paid.reviewShares.set)).toHaveBeenCalled();
  });

  test("an Approval step can't name new reviewers on Community, but can drop one", () => {
    community();
    answerQuery(api.team.teams.members, members);
    renderInApp(
      <TeamApprovalSettings
        node={{ id: "approval", kind: "approval", input: { reviewers: ["ana"] } }}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText("Upgrade to Choose Who Approves")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Olu Bello/ })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Ana Reyes/ })).toBeEnabled();
  });

  test("off-gate copies (the hosted app, the beta) show no lock", () => {
    answerQuery(api.licence.licence.get, {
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

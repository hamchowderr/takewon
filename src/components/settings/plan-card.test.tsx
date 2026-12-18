import { api } from "@convex/_generated/api";
import { EDITION_FEATURES, EDITION_QUOTAS } from "@takewon/license";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { answerQuery, mutationOf, place, replaced, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { PLANS_URL, PlanCard, PlanSettings, type PlanView } from "./plan-card";

const KEY = "TKW1.eyJ2IjoxfQ.c2lnbmF0dXJl";

const community: PlanView = {
  gates: true,
  edition: "community",
  features: [],
  quotas: EDITION_QUOTAS.community,
  updatesEnded: null,
  lockedByUpdates: [],
  key: { source: null, edition: null, updatesUntil: null, holder: null, problem: null },
  canChange: true,
};

const business: PlanView = {
  gates: true,
  edition: "paid",
  features: EDITION_FEATURES.paid,
  quotas: EDITION_QUOTAS.paid,
  updatesEnded: null,
  lockedByUpdates: [],
  key: {
    source: "app",
    edition: "paid",
    updatesUntil: Date.UTC(2026, 11, 5, 12) / 1000,
    holder: { name: "Rosa Diaz", email: "rosa@saltwater.test" },
    problem: null,
  },
  canChange: true,
};

describe("Settings, Plan & Usage", () => {
  test("a version released after the key's updates ended says so, with its paid features off", () => {
    const until = Date.UTC(2026, 11, 4, 12) / 1000;
    renderInApp(
      <PlanCard
        plan={{
          ...business,
          features: [],
          quotas: EDITION_QUOTAS.community,
          updatesEnded: until,
          lockedByUpdates: EDITION_FEATURES.paid,
          key: { ...business.key, updatesUntil: until },
        }}
      />,
    );
    expect(screen.getByText("Business")).toBeInTheDocument();
    expect(
      screen.getByText(
        /This version came out after your updates ended on Dec 4, 2026, so its paid/,
      ),
    ).toHaveTextContent(/Your data is untouched\./);
    expect(screen.getByRole("link", { name: "Versions Your Key Covers" })).toHaveAttribute(
      "href",
      "https://github.com/hamchowderr/takewon/commits/main/?until=2026-12-04",
    );
  });

  test("within 30 days of the end, says when updates end and which versions keep the features", () => {
    const soon = Math.floor(Date.now() / 1000) + 10 * 24 * 60 * 60;
    renderInApp(<PlanCard plan={{ ...business, key: { ...business.key, updatesUntil: soon } }} />);
    expect(screen.getByText(/Your updates end on/)).toHaveTextContent(
      /Versions released after that run without paid features/,
    );
    expect(screen.getByRole("link", { name: "Versions Your Key Covers" })).toBeInTheDocument();
  });

  test("further off, or with updates for good, says nothing about it", () => {
    const later = Math.floor(Date.now() / 1000) + 90 * 24 * 60 * 60;
    renderInApp(<PlanCard plan={{ ...business, key: { ...business.key, updatesUntil: later } }} />);
    expect(screen.queryByText(/Your updates end on/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Versions Your Key Covers" })).toBeNull();
  });

  test("a copy with no key runs as Community, with Enter Licence Key and View Plans, as n8n's page", () => {
    renderInApp(<PlanCard plan={community} />);
    expect(screen.getByText("Community")).toBeInTheDocument();
    expect(screen.getByText("No licence key. Paid features are off.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enter Licence Key" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Plans" })).toHaveAttribute("href", PLANS_URL);
    // n8n's Plan & usage has no list of features or limits; neither does this page.
    expect(screen.queryByRole("heading", { name: "Features" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Limits" })).toBeNull();
  });

  test("a copy with no key shows the Unlock line for the free key, as n8n's page", () => {
    answerQuery(api.licence.freeKey.offer, {
      email: "rosa.diaz@example.test",
      prompt: false,
      sentTo: null,
    });
    renderInApp(<PlanCard plan={community} />);
    expect(screen.getByText("Unlock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get a Free Key" })).toBeInTheDocument();
  });

  test("the owner pastes a key, and the page says which edition it now runs as", async () => {
    const user = userEvent.setup();
    mutationOf(api.licence.licence.setKey).mockResolvedValueOnce({ edition: "paid" });
    renderInApp(<PlanCard plan={community} />);
    await user.click(screen.getByRole("button", { name: "Enter Licence Key" }));
    const field = screen.getByLabelText("Licence Key");
    expect(screen.getByRole("button", { name: "Activate" })).toBeDisabled();
    await user.type(field, KEY);
    await user.click(screen.getByRole("button", { name: "Activate" }));
    expect(mutationOf(api.licence.licence.setKey)).toHaveBeenCalledWith({ key: KEY });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "Licence key activated. This copy now runs as Business.",
      ),
    );
    expect(screen.queryByLabelText("Licence Key")).not.toBeInTheDocument();
  });

  test("a key that doesn't check out shows the verifier's words and keeps what was pasted", async () => {
    const user = userEvent.setup();
    mutationOf(api.licence.licence.setKey).mockRejectedValueOnce(
      Object.assign(new Error("invalid"), {
        data: { message: "This licence key isn't valid. Paste it again exactly as it was sent." },
      }),
    );
    renderInApp(<PlanCard plan={community} />);
    await user.click(screen.getByRole("button", { name: "Enter Licence Key" }));
    await user.type(screen.getByLabelText("Licence Key"), KEY);
    await user.click(screen.getByRole("button", { name: "Activate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This licence key isn't valid. Paste it again exactly as it was sent.",
    );
    expect(screen.getByLabelText("Licence Key")).toHaveValue(KEY);
    expect(screen.getByLabelText("Licence Key")).toHaveAttribute("aria-invalid", "true");
  });

  test("a Business key shows its holder and its updates date", async () => {
    const user = userEvent.setup();
    renderInApp(<PlanCard plan={business} />);
    expect(screen.getByText("Business")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Licensed to Rosa Diaz \(rosa@saltwater\.test\)\. Updates until Dec 5, 2026\./,
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove Key" }));
    expect(mutationOf(api.licence.licence.removeKey)).toHaveBeenCalledWith({});
  });

  test("a key set on the server says so and can be replaced here, not removed", () => {
    renderInApp(<PlanCard plan={{ ...business, key: { ...business.key, source: "setting" } }} />);
    expect(screen.getByText(/Set on the server \(TAKEWON_LICENSE_KEY\)\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change Licence Key" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Key" })).not.toBeInTheDocument();
  });

  test("a key the copy refuses says why to its owner", () => {
    renderInApp(
      <PlanCard
        plan={{
          ...community,
          key: {
            ...community.key,
            source: "setting",
            problem:
              "This key is newer than this copy of takewon. Update takewon, then paste it again.",
          },
        }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/Update takewon, then paste it again/);
  });

  test("before gates are on, every feature is on and the page still names the key", () => {
    renderInApp(
      <PlanCard
        plan={{
          ...business,
          gates: false,
          key: { ...business.key, edition: "registered", updatesUntil: null },
        }}
      />,
    );
    expect(
      screen.getByText(
        /Every feature is on during the beta\. Your key is for Community, Registered\..*Updates for good\./,
      ),
    ).toBeInTheDocument();
  });

  test("anyone else sees the plan, but no key controls", () => {
    renderInApp(
      <PlanCard plan={{ ...business, canChange: false, key: { ...business.key, holder: null } }} />,
    );
    expect(screen.queryByRole("button", { name: /Licence Key/ })).not.toBeInTheDocument();
    expect(
      screen.getByText("Only the person who runs this copy of takewon can change its licence key."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Licensed to/)).not.toBeInTheDocument();
  });

  test("the page reads the plan from the backend", () => {
    answerQuery(api.licence.licence.get, community);
    renderInApp(<PlanSettings />);
    expect(screen.getByText("Community")).toBeInTheDocument();
  });
});

describe("a key in the Plan page link, as the key email's Activate Licence Key button sends it", () => {
  const atLink = (key: string) => {
    place.pathname = "/settings/plan";
    place.search = `?key=${encodeURIComponent(key)}`;
  };

  test("a copy with no key turns it on straight away, and the key leaves the address", async () => {
    atLink(KEY);
    mutationOf(api.licence.licence.setKey).mockResolvedValueOnce({ edition: "registered" });
    renderInApp(<PlanCard plan={community} />);
    await waitFor(() =>
      expect(mutationOf(api.licence.licence.setKey)).toHaveBeenCalledWith({ key: KEY }),
    );
    expect(mutationOf(api.licence.licence.setKey)).toHaveBeenCalledTimes(1);
    expect(replaced).toHaveBeenCalledWith("/settings/plan");
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "Licence key activated. This copy now runs as Community, Registered.",
      ),
    );
    expect(screen.queryByLabelText("Licence Key")).not.toBeInTheDocument();
  });

  test("a copy that already has a key opens the form filled in and waits for Activate", async () => {
    const user = userEvent.setup();
    atLink(KEY);
    renderInApp(<PlanCard plan={business} />);
    const field = await screen.findByLabelText("Licence Key");
    expect(field).toHaveValue(KEY);
    expect(mutationOf(api.licence.licence.setKey)).not.toHaveBeenCalled();
    mutationOf(api.licence.licence.setKey).mockResolvedValueOnce({ edition: "paid" });
    await user.click(screen.getByRole("button", { name: "Activate" }));
    expect(mutationOf(api.licence.licence.setKey)).toHaveBeenCalledWith({ key: KEY });
  });

  test("a linked key that doesn't check out stays in the form with the verifier's words", async () => {
    atLink(KEY);
    mutationOf(api.licence.licence.setKey).mockRejectedValueOnce(
      Object.assign(new Error("invalid"), {
        data: { message: "This licence key isn't valid. Paste it again exactly as it was sent." },
      }),
    );
    renderInApp(<PlanCard plan={community} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This licence key isn't valid. Paste it again exactly as it was sent.",
    );
    expect(screen.getByLabelText("Licence Key")).toHaveValue(KEY);
  });

  test("someone who doesn't run the copy never sends the key", async () => {
    atLink(KEY);
    renderInApp(<PlanCard plan={{ ...community, canChange: false }} />);
    await waitFor(() => expect(replaced).toHaveBeenCalledWith("/settings/plan"));
    expect(mutationOf(api.licence.licence.setKey)).not.toHaveBeenCalled();
    expect(
      screen.getByText("Only the person who runs this copy of takewon can change its licence key."),
    ).toBeInTheDocument();
  });
});

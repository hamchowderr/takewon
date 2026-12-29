import { api } from "@convex/_generated/api";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { barTitle } from "@/components/app-shell/app-shell";
import { AppSidebar } from "@/components/app-shell/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TeamContext } from "@/lib/team-context";
import { answerQuery, mutationOf, place, replaced } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { describeBrowser, HelpView } from "./help-view";
import { SupportInbox } from "./support-inbox";

const NOW = Date.now();

const request = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  number: 7,
  subject: "Captions are late",
  status: "open",
  preview: "Fixed now, try again.",
  lastMessageAt: NOW,
  answered: true,
  unread: true,
  category: "results",
  via: null,
  ...over,
});

const messages = [
  {
    id: "m1",
    at: NOW - 60_000,
    from: "customer",
    authorName: "Ana Reyes",
    body: "My captions are a second late.",
    private: false,
  },
  { id: "m2", at: NOW, from: "staff", authorName: "Support", body: "Fixed now.", private: false },
];

beforeEach(() => {
  answerQuery(api.team.support.contact, { email: "support@example.test" });
});

describe("Get Help", () => {
  test("the front page offers the topics, Ask a Question and the other ways in", () => {
    place.pathname = "/help";
    place.search = "from=%2Fruns";
    answerQuery(api.team.support.mine, []);
    renderInApp(<HelpView />);
    expect(screen.getByRole("heading", { name: "Get Help" })).toBeTruthy();
    // No questions yet, so no list of them.
    expect(screen.queryByRole("heading", { name: "Your Questions" })).toBeNull();
    expect(screen.getByRole("heading", { name: "What Do You Need Help With?" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "support@example.test" })).toBeTruthy();
    // The how-to videos play right here, not on another site.
    fireEvent.click(screen.getByRole("button", { name: /Watch the Videos/ }));
    const videos = screen.getByRole("region", { name: "How-To Videos" });
    expect(videos.querySelector("video")?.getAttribute("src")).toBe(
      "https://takewon.com/watch/01-getting-set-up.mp4",
    );
    fireEvent.click(screen.getByRole("button", { name: /Approvals/ }));
    expect(videos.querySelector("video")?.getAttribute("src")).toBe(
      "https://takewon.com/watch/11-approvals.mp4",
    );
    fireEvent.click(screen.getByRole("button", { name: /Uploads and Files/ }));
    expect(replaced).toHaveBeenCalledWith("/help?from=%2Fruns&new=1&topic=files", {
      scroll: false,
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask a Question" }));
    expect(replaced).toHaveBeenCalledWith("/help?from=%2Fruns&new=1", { scroll: false });
  });

  test("a topic picked on the front page starts the form on it", () => {
    place.pathname = "/help";
    place.search = "from=%2Fruns&new=1&topic=billing";
    answerQuery(api.team.support.mine, []);
    renderInApp(<HelpView />);
    expect(
      screen.getByRole("radio", { name: /Plan and Billing/ }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  test("problems with how a page looks have a topic and a choice of their own", () => {
    place.pathname = "/help";
    place.search = "new=1&topic=screens";
    answerQuery(api.team.support.mine, []);
    renderInApp(<HelpView />);
    expect(
      screen.getByRole("radio", { name: /Screens and Design/ }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  test("the form guesses the category from the page, says what goes with it, and sends", async () => {
    place.pathname = "/help";
    place.search = "from=%2Fruns&new=1";
    answerQuery(api.team.support.mine, []);
    const open = mutationOf(api.team.support.open);
    open.mockResolvedValue({ ticketId: "t9", number: 9, address: "/help?ticket=t9" });
    renderInApp(<HelpView />);

    const sent = screen.getByRole("complementary", { name: "Sent with it" });
    expect(sent.textContent).toContain(TEAM.name);
    expect(sent.textContent).toContain("/runs");
    // Came from Runs, so it starts on Automations and runs.
    expect(
      screen.getByRole("radio", { name: /Automations and Runs/ }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /Uploads and Files/ }));
    expect(
      screen.getByRole("radio", { name: /Uploads and Files/ }).getAttribute("aria-checked"),
    ).toBe("true");

    const send = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Export fails" } });
    fireEvent.change(screen.getByLabelText("Details"), {
      target: { value: "The CapCut pack never finishes." },
    });
    fireEvent.click(send);

    await waitFor(() =>
      expect(replaced).toHaveBeenCalledWith("/help?from=%2Fruns&ticket=t9", {
        scroll: false,
      }),
    );
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: TEAM.id,
        category: "files",
        subject: "Export fails",
        body: "The CapCut pack never finishes.",
        page: "/runs",
      }),
    );
  });

  test("with no guess from the page, a category has to be picked before it sends", () => {
    place.pathname = "/help";
    place.search = "new=1";
    answerQuery(api.team.support.mine, []);
    renderInApp(<HelpView />);
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Hi" } });
    fireEvent.change(screen.getByLabelText("Details"), { target: { value: "A question" } });
    const send = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    // Arrow keys move through the choices, like any radio group.
    const first = screen.getByRole("radio", { name: /Automations and Runs/ });
    expect(first.tabIndex).toBe(0);
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(
      screen.getByRole("radio", { name: /Clips, Captions and Edits/ }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(send.disabled).toBe(false);
  });

  test("offers the assistant, which opens beside the page", () => {
    place.pathname = "/help";
    place.search = "";
    answerQuery(api.team.support.mine, []);
    localStorage.removeItem("takewon-agent-open");
    renderInApp(<HelpView />);
    fireEvent.click(screen.getByRole("button", { name: "Ask the Assistant" }));
    expect(localStorage.getItem("takewon-agent-open")).toBe("1");
  });

  test("links the docs and the webhook reference", () => {
    place.pathname = "/help";
    place.search = "";
    answerQuery(api.team.support.mine, []);
    renderInApp(<HelpView />);
    expect(screen.getByRole("link", { name: /Read the Docs/ }).getAttribute("href")).toBe(
      "https://github.com/hamchowderr/takewon/tree/main/docs",
    );
    expect(screen.getByRole("link", { name: /Webhook Reference/ }).getAttribute("href")).toMatch(
      /docs\/webhooks\.md$/,
    );
  });

  test("says takewon runs on your own computer or server, with the guide and the licence", () => {
    place.pathname = "/help";
    place.search = "";
    answerQuery(api.team.support.mine, []);
    renderInApp(<HelpView />);
    const section = screen.getByRole("region", { name: "Running takewon Yourself" });
    expect(within(section).getByRole("link", { name: /Self-Hosting Guide/ })).toHaveAttribute(
      "href",
      "https://github.com/hamchowderr/takewon/blob/main/docs/self-hosting.md",
    );
    expect(within(section).getByRole("link", { name: /The Licence/ })).toHaveAttribute(
      "href",
      "https://github.com/hamchowderr/takewon/blob/main/docs/licensing.md",
    );
  });

  test("lists open questions with where each stands, and solved ones behind Solved", () => {
    place.pathname = "/help";
    place.search = "";
    answerQuery(api.team.support.mine, [
      request(),
      request({ id: "t2", subject: "Old one", status: "closed", unread: false }),
    ]);
    renderInApp(<HelpView />);
    expect(screen.getByRole("heading", { name: "Your Questions" })).toBeTruthy();
    expect(screen.getByText("New Answer")).toBeTruthy();
    expect(screen.getAllByText("Clips, Captions and Edits").length).toBeGreaterThan(0);
    expect(screen.queryByText("Old one")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Solved/ }));
    expect(screen.getByText("Old one")).toBeTruthy();
    expect(screen.getAllByText("Solved").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Old one/ }));
    expect(replaced).toHaveBeenCalledWith("/help?ticket=t2", { scroll: false });
  });

  test("a question opens on its own page with its details, and counts as read", () => {
    place.pathname = "/help";
    place.search = "ticket=t1";
    answerQuery(api.team.support.mine, [request()]);
    answerQuery(api.team.support.conversation, {
      ticket: request({ via: "assistant" }),
      messages,
    });
    const markRead = mutationOf(api.team.support.markRead);
    renderInApp(<HelpView />);

    expect(screen.getByRole("heading", { name: "Captions are late" })).toBeTruthy();
    expect(screen.getByText("Fixed now.")).toBeTruthy();
    expect(markRead).toHaveBeenCalledWith({ ticketId: "t1" });
    const about = screen.getByRole("complementary", { name: "About this question" });
    expect(about.textContent).toContain("#7");
    expect(about.textContent).toContain("Clips, Captions and Edits");
    expect(screen.getByText("Opened by the assistant in chat")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "This Is Solved" }));
    expect(mutationOf(api.team.support.close)).toHaveBeenCalledWith({ ticketId: "t1" });
    // Back to the front page.
    fireEvent.click(screen.getByRole("button", { name: "Get Help" }));
    expect(replaced).toHaveBeenCalledWith("/help", { scroll: false });
  });

  test("writing again sends with Ctrl+Enter", async () => {
    place.pathname = "/help";
    place.search = "ticket=t1";
    answerQuery(api.team.support.mine, [request({ unread: false })]);
    answerQuery(api.team.support.conversation, { ticket: request({ unread: false }), messages });
    renderInApp(<HelpView />);
    const box = screen.getByLabelText("Your message");
    fireEvent.change(box, { target: { value: "Thanks, works now" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    await waitFor(() =>
      expect(mutationOf(api.team.support.reply)).toHaveBeenCalledWith({
        ticketId: "t1",
        body: "Thanks, works now",
      }),
    );
  });

  test("Report a problem opens its own form, starting on automations and runs", () => {
    place.pathname = "/help";
    place.search = "";
    answerQuery(api.team.support.mine, [request({ unread: false })]);
    answerQuery(api.team.support.canReportProblem, true);
    renderInApp(<HelpView />);
    fireEvent.click(screen.getByRole("button", { name: "Report a Problem" }));
    expect(replaced).toHaveBeenCalledWith("/help?new=problem", { scroll: false });
  });

  test("the Report a problem form says what goes with it", () => {
    place.pathname = "/help";
    place.search = "new=problem";
    answerQuery(api.team.support.mine, [request({ unread: false })]);
    answerQuery(api.team.support.canReportProblem, true);
    renderInApp(<HelpView />);
    expect(screen.getByRole("form", { name: "Report a Problem" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Report a Problem" })).toBeTruthy();
    expect(
      screen.getByRole("radio", { name: /Automations and Runs/ }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText(/steps of\s+your latest failed run/)).toBeTruthy();
  });

  test("a team member asks questions but gets no Report a problem button", () => {
    place.pathname = "/help";
    place.search = "";
    answerQuery(api.team.support.mine, [request({ unread: false })]);
    answerQuery(api.team.support.canReportProblem, false);
    renderInApp(<HelpView />);
    expect(screen.getByRole("button", { name: "Ask a Question" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Report a Problem" })).toBeNull();
  });

  test("a team member with no requests yet can still ask, and is never told about problems", () => {
    place.pathname = "/help";
    place.search = "new=1";
    answerQuery(api.team.support.mine, []);
    answerQuery(api.team.support.canReportProblem, false);
    renderInApp(<HelpView />);
    expect(screen.getByRole("form", { name: "Ask a Question" })).toBeTruthy();
    expect(screen.queryByText(/Only a team owner or admin can report a problem/)).toBeNull();
  });

  test("a team member sent to Report a problem is told to ask an owner or admin", () => {
    place.pathname = "/help";
    place.search = "new=problem";
    answerQuery(api.team.support.mine, [request({ unread: false })]);
    answerQuery(api.team.support.canReportProblem, false);
    renderInApp(<HelpView />);
    expect(screen.getByText(/Only a team owner or admin can report a problem/)).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Report a Problem" })).toBeNull();
  });

  test("a request the Factory fixed shows as Fixed to the customer", () => {
    place.pathname = "/help";
    place.search = "";
    answerQuery(api.team.support.mine, [request({ fixed: true, unread: false })]);
    renderInApp(<HelpView />);
    expect(screen.getByText("Fixed")).toBeTruthy();
  });

  test("reads the browser for support", () => {
    expect(
      describeBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0",
      ),
    ).toBe("Firefox 140 on Windows 10");
    expect(describeBrowser("")).toBeUndefined();
  });
});

describe("Support under Admin", () => {
  const row = {
    id: "t1",
    number: 7,
    subject: "Captions are late",
    status: "open",
    requesterName: "Ana Reyes",
    requesterEmail: "ana@example.test",
    team: "Example Studio",
    preview: "My captions are a second late.",
    lastMessageAt: NOW,
    waitingOnUs: true,
    unread: true,
    category: "automations",
    via: "mcp",
    factory: null as null | Record<string, unknown>,
  };

  const inStaffView = (ticket: typeof row, context: Record<string, string> = {}) => {
    place.pathname = "/admin/support";
    place.search = "ticket=t1";
    answerQuery(api.team.operator.me, true);
    answerQuery(api.team.support.inbox, {
      tickets: [ticket],
      counts: { open: 1, unread: 0, byCategory: [] },
    });
    answerQuery(api.team.support.staffConversation, { ticket, context, messages });
    renderInApp(<SupportInbox />);
  };

  test("sends a request to the Factory with the summary the platform admin checked", async () => {
    inStaffView(row, { stepLog: "Weekly clips: failed\n- Cut clips: failed" });
    fireEvent.click(screen.getByRole("button", { name: "Step Log" }));
    expect(screen.getByLabelText("Step log").textContent).toContain("- Cut clips: failed");
    const summary = screen.getByLabelText("Summary for the Factory") as HTMLInputElement;
    // It starts from the subject, for the platform admin to check.
    expect(summary.value).toBe("Captions are late");
    fireEvent.change(summary, { target: { value: "Captions drift by a second" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to Factory" }));
    await waitFor(() =>
      expect(mutationOf(api.team.support.sendToFactory)).toHaveBeenCalledWith({
        ticketId: "t1",
        summary: "Captions drift by a second",
      }),
    );
  });

  test("copies a long page address whole, and folds the details and step log away", async () => {
    const page = `/files/${"00dad41c5f5e2ef9".repeat(6)}/output.mp4`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    inStaffView(row, { page, stepLog: "Weekly clips: failed" });

    fireEvent.click(screen.getByRole("button", { name: "Copy Came from" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(page));

    // The step log starts folded; the details start open and fold away.
    expect(screen.queryByLabelText("Step log")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Step Log" }));
    expect(screen.getByLabelText("Step log")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.queryByText(page)).toBeNull();
  });

  test("shows a sent request as sent, and a fixed one as Fixed", () => {
    const sent = {
      status: "sent",
      summary: "Captions drift by a second",
      sentAt: NOW,
      sentByName: "Chris",
      beadId: null,
      reason: null,
      fixedAt: null,
    };
    inStaffView({ ...row, factory: sent });
    expect(screen.getAllByText("Sent to Factory").length).toBeGreaterThan(0);
    expect(screen.getByText(/Sent to Factory .* by Chris/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to Factory" })).toBeNull();
  });

  test("a fixed request says Fixed with the bead it was filed as", () => {
    inStaffView({
      ...row,
      factory: {
        status: "fixed",
        summary: "Captions drift by a second",
        sentAt: NOW,
        sentByName: "Chris",
        beadId: "dash-abc",
        reason: "Timing fixed in the caption step",
        fixedAt: NOW,
      },
    });
    expect(screen.getAllByText("Fixed").length).toBeGreaterThan(0);
    expect(screen.getByText(/dash-abc/)).toBeTruthy();
    expect(screen.getByText("Timing fixed in the caption step")).toBeTruthy();
    expect(screen.queryByLabelText("Summary for the Factory")).toBeNull();
  });

  test("is only for the operator", () => {
    place.pathname = "/admin/support";
    answerQuery(api.team.operator.me, false);
    renderInApp(<SupportInbox />);
    expect(screen.getByText(/for whoever runs this copy/)).toBeTruthy();
  });

  test("lists questions, shows who asked and from where, and adds a private note", async () => {
    place.pathname = "/admin/support";
    place.search = "ticket=t1";
    answerQuery(api.team.operator.me, true);
    answerQuery(api.team.support.inbox, {
      tickets: [row],
      counts: { open: 1, unread: 1, byCategory: [{ category: "automations", open: 1 }] },
    });
    answerQuery(api.team.support.staffConversation, {
      ticket: row,
      context: { team: "Example Studio", page: "/runs", latestFailedRun: "Weekly clips (r1)" },
      messages: [
        messages[0],
        { ...messages[1], id: "m3", authorName: "Chris", body: "Checked the logs.", private: true },
      ],
    });
    const markRead = mutationOf(api.team.support.staffMarkRead);
    renderInApp(<SupportInbox />);

    expect(screen.getByText("Needs an answer")).toBeTruthy();
    expect(screen.getByText("Private note by Chris")).toBeTruthy();
    expect(screen.getByText("Weekly clips (r1)")).toBeTruthy();
    expect(screen.getByText("Came from")).toBeTruthy();
    expect(screen.getByText("Opened by an AI app")).toBeTruthy();
    expect(markRead).toHaveBeenCalledWith({ ticketId: "t1" });

    fireEvent.click(screen.getByRole("radio", { name: "Private note" }));
    fireEvent.change(screen.getByLabelText("Private note"), {
      target: { value: "Their toolkit timed out." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(mutationOf(api.team.support.answer)).toHaveBeenCalledWith({
        ticketId: "t1",
        body: "Their toolkit timed out.",
        private: true,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(mutationOf(api.team.support.setStatus)).toHaveBeenCalledWith({
      ticketId: "t1",
      status: "closed",
    });
  });

  test("an answer goes out as an answer", async () => {
    place.pathname = "/admin/support";
    place.search = "ticket=t1";
    answerQuery(api.team.operator.me, true);
    answerQuery(api.team.support.inbox, {
      tickets: [row],
      counts: { open: 1, unread: 0, byCategory: [] },
    });
    answerQuery(api.team.support.staffConversation, { ticket: row, context: {}, messages });
    renderInApp(<SupportInbox />);
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Fixed." } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() =>
      expect(mutationOf(api.team.support.answer)).toHaveBeenCalledWith({
        ticketId: "t1",
        body: "Fixed.",
        private: false,
      }),
    );
  });
});

describe("Get Help in the menu", () => {
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  });

  function sidebar() {
    render(
      <TeamContext.Provider value={TEAM}>
        <TooltipProvider>
          <SidebarProvider defaultOpen>
            <AppSidebar
              teamName={TEAM.name}
              edition="Self-hosted"
              user={{ name: "Ana Reyes", email: "ana@example.test", image: null }}
            />
          </SidebarProvider>
        </TooltipProvider>
      </TeamContext.Provider>,
    );
  }

  test("remembers the page it was opened from and counts new answers", () => {
    place.pathname = "/runs";
    answerQuery(api.team.support.unread, 2);
    sidebar();
    const link = screen.getByRole("link", { name: /Get Help/ });
    expect(link.getAttribute("href")).toBe("/help?from=%2Fruns");
    expect(link.textContent).toContain("2");
  });

  test("on Get Help, only Get Help is the page you're on", () => {
    place.pathname = "/help";
    sidebar();
    expect(screen.getByRole("link", { name: /Get Help/ }).getAttribute("data-active")).toBe("true");
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("data-active")).toBe("false");
  });

  test("the operator sees Support with its unread count", () => {
    place.pathname = "/";
    answerQuery(api.team.operator.me, true);
    answerQuery(api.team.support.staffUnread, 3);
    sidebar();
    const link = screen.getByRole("link", { name: /^Support/ });
    expect(link.getAttribute("href")).toBe("/admin/support");
    expect(link.textContent).toContain("3");
  });
});

test("the bar along the top names Get Help and Support", () => {
  expect(barTitle("/help")).toBe("Get Help");
  expect(barTitle("/admin/support")).toBe("Support");
  expect(barTitle("/runs")).toBe("Runs");
});

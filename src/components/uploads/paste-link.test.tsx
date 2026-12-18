import { api } from "@convex/_generated/api";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { NodePanel } from "@/components/automations/node-panel";
import { settingsPathFor } from "@/components/settings/settings-pages";

import { SiteSignIns } from "./site-sign-ins";
import { actionOf, answerQuery, mutationOf, resetConvex, toastSuccess } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { LibraryView } from "@/components/library/library-view";
import { emptyLibrary } from "@/test/library";

/** Pasting a link to a video: on the Library, in the look step, and its Settings page. */

const LINK = "https://www.tiktok.com/@salthouse/video/123";

const link = (overrides: Record<string, unknown> = {}) => ({
  _id: "link_1",
  url: LINK,
  site: "TikTok",
  status: "importing",
  error: null,
  forLook: null,
  uploadId: "up_9",
  at: 0,
  ...overrides,
});

function uploadsPage() {
  answerQuery(api.library.storage.get, {
    bucket: "takewon",
    publicUrl: null,
    baseUrl: "https://t.example",
  });
  answerQuery(api.library.storage.listUploads, []);
  actionOf(api.library.storage.previewLinks).mockResolvedValue([]);
  answerQuery(api.style.looks.list, { canEdit: true, looks: [], study: null });
  // Files are brought in on the Library page; it starts empty here.
  emptyLibrary();
  renderInApp(<LibraryView />);
}

function lookStep() {
  renderInApp(
    <NodePanel
      node={{ id: "step_1", kind: "step", stepId: "recipe-saved-look", input: {} }}
      before={[]}
      startGivesFile
      filled={{}}
      brand={{}}
      music={[]}
      onChange={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
}

describe("a video from a link, on the Library", () => {
  beforeEach(() => resetConvex());

  test("pasting a link brings the video in", async () => {
    answerQuery(api.library.links.recent, []);
    const bringIn = mutationOf(api.library.links.bringIn);
    const user = userEvent.setup();
    uploadsPage();
    // The empty Library's panel: the Link tile opens the field.
    await user.click(screen.getByRole("button", { name: "Link" }));
    const field = screen.getByLabelText("Paste a link to a video");
    expect(screen.getByRole("button", { name: "Bring in" })).toBeDisabled();
    await user.type(field, LINK);
    await user.click(screen.getByRole("button", { name: "Bring in" }));
    expect(bringIn).toHaveBeenCalledWith({ organizationId: TEAM.id, url: LINK, forLook: false });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "On its way. It shows in the Library once it is in.",
        { description: "Follow it on Jobs, where it says why if it can't be brought in." },
      ),
    );
    expect(field).toHaveValue("");
  });

  // Video Links left Settings: its cookies open right beside Paste a link.
  test("Site Sign-Ins opens right under the field, not in Settings", async () => {
    answerQuery(api.library.links.recent, []);
    answerQuery(api.team.teamSettings.get, { siteSignIns: [], canEdit: true });
    const user = userEvent.setup();
    uploadsPage();
    await user.click(screen.getByRole("button", { name: "Link" }));
    await user.click(screen.getByRole("button", { name: "Site Sign-Ins" }));
    const dialog = screen.getByRole("dialog", { name: "Site Sign-Ins" });
    expect(within(dialog).getByLabelText("Cookies")).toBeInTheDocument();
    expect(settingsPathFor("video-links")).toBe("/library?open=site-sign-ins");
  });

  test("the Library shows nothing about links on their way: they are jobs, on Jobs", () => {
    answerQuery(api.library.links.recent, [
      link(),
      link({ _id: "link_2", status: "failed", error: "The site would not hand over this video." }),
    ]);
    uploadsPage();
    expect(document.querySelector("[data-link]")).toBeNull();
    expect(screen.queryByText(/Bringing in the video from/)).toBeNull();
  });
});

describe("a video from a link, to copy its look", () => {
  beforeEach(() => resetConvex());

  test("in the step, with no videos uploaded, a link is pasted to copy its look", async () => {
    answerQuery(api.style.looks.list, { canEdit: true, looks: [], study: null });
    answerQuery(api.library.storage.listUploads, []);
    answerQuery(api.library.links.recent, []);
    const bringIn = mutationOf(api.library.links.bringIn);
    const user = userEvent.setup();
    lookStep();
    expect(screen.queryByLabelText("Copy a look from a video")).toBeNull();
    await user.type(screen.getByLabelText("Or paste a link to a video"), LINK);
    await user.click(
      screen.getByRole("button", { name: "Copy the look of the video at this link" }),
    );
    expect(bringIn).toHaveBeenCalledWith({ organizationId: TEAM.id, url: LINK, forLook: true });
  });

  test("while it comes in the step says so, and a failure offers another link", async () => {
    answerQuery(api.style.looks.list, { canEdit: true, looks: [], study: null });
    answerQuery(api.library.storage.listUploads, []);
    answerQuery(api.library.links.recent, [link({ forLook: "waiting" })]);
    lookStep();
    expect(
      screen.getByText(
        "Bringing in the video from TikTok. Its look is studied as soon as it is in.",
      ),
    ).toBeInTheDocument();
  });

  test("a link that could not be brought in offers another", async () => {
    answerQuery(api.style.looks.list, { canEdit: true, looks: [], study: null });
    answerQuery(api.library.storage.listUploads, []);
    answerQuery(api.library.links.recent, [
      link({
        status: "failed",
        forLook: "failed",
        error: "There is no video or sound at this link. It may be a post of photos.",
      }),
    ]);
    const dismiss = mutationOf(api.library.links.dismiss);
    const user = userEvent.setup();
    lookStep();
    expect(screen.getByText(/It may be a post of photos/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try another link" }));
    expect(dismiss).toHaveBeenCalledWith({ organizationId: TEAM.id, importId: "link_1" });
  });
});

const COOKIES = ".youtube.com\tTRUE\t/\tTRUE\t0\tSID\tabc";

function settings(siteSignIns: { site: string; setAt: number }[], canEdit = true) {
  answerQuery(api.team.teamSettings.get, { siteSignIns, canEdit });
  renderInApp(<SiteSignIns />);
}

describe("Site Sign-Ins", () => {
  beforeEach(() => resetConvex());

  test("an owner pastes their cookies.txt, sees it checked, and it is saved", async () => {
    actionOf(api.integrations.videoCookies.set).mockResolvedValue({
      sites: ["youtube.com"],
      runOut: [],
      skipped: 0,
    });
    const user = userEvent.setup();
    settings([]);
    expect(screen.getByText(/YouTube, Vimeo, Reddit and private posts/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get cookies.txt LOCALLY" })).toBeInTheDocument();
    const field = screen.getByLabelText("Cookies");
    const save = screen.getByRole("button", { name: "Save cookies" });
    expect(save).toBeDisabled();
    await user.click(field);
    await user.paste("hello there");
    expect(screen.getByText(/There are no cookies in that/)).toBeInTheDocument();
    expect(save).toBeDisabled();
    await user.clear(field);
    await user.paste(COOKIES);
    expect(screen.getByText("Ready for youtube.com.")).toBeInTheDocument();
    await user.click(save);
    expect(actionOf(api.integrations.videoCookies.set)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      text: COOKIES,
    });
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "Saved for youtube.com. Links from it now go in signed in.",
      ),
    );
    expect(field).toHaveValue("");
  });

  test("cookies copied as one line only need their site, filled in from the failed link", async () => {
    actionOf(api.integrations.videoCookies.set).mockResolvedValue({
      sites: ["youtube.com"],
      runOut: [],
      skipped: 0,
    });
    const user = userEvent.setup();
    answerQuery(api.team.teamSettings.get, { siteSignIns: [], canEdit: true });
    renderInApp(<SiteSignIns forSite="www.youtube.com" />);
    await user.click(screen.getByLabelText("Cookies"));
    await user.paste("SID=abc; HSID=def");
    expect(screen.getByLabelText("Which site are these for?")).toHaveValue("youtube.com");
    expect(screen.getByText("Ready for youtube.com.")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Which site are these for?"));
    expect(screen.getByText("Type the site these cookies are for.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save cookies" })).toBeDisabled();
    await user.type(screen.getByLabelText("Which site are these for?"), "vimeo.com");
    await user.click(screen.getByRole("button", { name: "Save cookies" }));
    expect(actionOf(api.integrations.videoCookies.set)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      text: "SID=abc; HSID=def",
      site: "vimeo.com",
    });
  });

  test("each site is listed on its own, removed on its own, and another can be added", async () => {
    const user = userEvent.setup();
    settings([
      { site: "vimeo.com", setAt: Date.UTC(2026, 10, 21) },
      { site: "youtube.com", setAt: Date.UTC(2026, 10, 28) },
    ]);
    const list = screen.getByRole("list", { name: "Sites with cookies" });
    expect(list).toHaveTextContent("vimeo.com");
    expect(list).toHaveTextContent("youtube.com");
    expect(screen.getByLabelText("Cookies")).toBeInTheDocument();
    expect(screen.getByText(/Other sites stay as they are/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove the cookies for vimeo.com" }));
    expect(actionOf(api.integrations.videoCookies.remove)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      site: "vimeo.com",
    });
  });

  test("a member sees the sites but cannot change them", () => {
    settings([{ site: "youtube.com", setAt: Date.UTC(2026, 10, 28) }], false);
    expect(screen.getByText("youtube.com")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.queryByLabelText("Cookies")).toBeNull();
  });

  test("a member is told who can add them", () => {
    settings([], false);
    expect(
      screen.getByText("No cookies yet. Only a team owner or admin can add them."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Cookies")).toBeNull();
  });
});

import { api } from "@convex/_generated/api";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BUILT_IN_BY_SHAPE, BUILT_IN_STYLES, NO_CAPTION_SETUP } from "@takewon/automation-core";
import {
  BUILTIN_CAPTION_KITS,
  BUILTIN_CAPTION_STYLES,
  BUILTIN_MORE_CAPTION_STYLES,
} from "@takewon/style-library";
import { describe, expect, test } from "vitest";

import { navMain } from "@/components/app-shell/app-sidebar";
import { BRAND_TOUR } from "@/components/brand/brand-tour";
import { answerQuery, mutationOf, toastSuccess } from "@/test/convex";
import { pick, renderInApp, TEAM } from "@/test/render";
import { missingTourTargets } from "@/test/tours";

import { BrandKitsView } from "./brand-kits-view";
import { KitEditor } from "./kit-editor";

const summary = (over: Record<string, unknown> = {}) => ({
  logo: null,
  colors: ["#112233", "#FACC15"],
  heading: "Archivo",
  filled: 4,
  of: 17,
  ...over,
});

const teamKit = {
  logos: { full: "https://example.com/logo.png" },
  colors: { primary: "#112233", accent: "#FACC15", extra: ["#00FF00"] },
  fonts: { heading: "Archivo", body: "Geist" },
  music: [{ name: "Upbeat", file: "https://example.com/upbeat.mp3" }],
};

function kitPage(over: Record<string, unknown> = {}) {
  return {
    name: "Salt House",
    clientId: null,
    own: teamKit,
    finished: teamKit,
    sources: {},
    team: null,
    mine: false,
    onCamera: null,
    captions: {
      setup: NO_CAPTION_SETUP,
      builtIn: BUILT_IN_STYLES,
      builtInByShape: BUILT_IN_BY_SHAPE,
    },
    canEdit: true,
    ...over,
  };
}

describe("the Brand page", () => {
  test("is in the menu, after Library and Effects", () => {
    const titles = navMain.map((item) => item.title);
    expect(titles.indexOf("Brand")).toBe(titles.indexOf("Effects") + 1);
  });

  test("lists only the team's kit and points to each client's page for theirs", () => {
    answerQuery(api.style.brandKits.list, {
      team: { name: "Salt House", ...summary() },
      mine: null,
      canEditTeam: true,
    });
    renderInApp(<BrandKitsView />);
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByRole("link")).toHaveAttribute("href", "/brand/team");
    expect(within(rows[0]).getByText("4 settings set")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Clients" })).toBeNull();
    expect(screen.getByRole("link", { name: "client page" })).toHaveAttribute("href", "/clients");
  });

  test("a team kit with nothing in it says so", () => {
    answerQuery(api.style.brandKits.list, {
      team: { name: "Salt House", ...summary({ filled: 0, colors: [], heading: null }) },
      mine: null,
      canEditTeam: true,
    });
    renderInApp(<BrandKitsView />);
    expect(screen.getByText("Nothing set yet")).toBeInTheDocument();
  });
});

describe("My Brand Kit", () => {
  test("shows on the Brand page after the team's, used when you pick Brand: Me", () => {
    answerQuery(api.style.brandKits.list, {
      team: { name: "Salt House", ...summary() },
      mine: summary({ filled: 0 }),
      canEditTeam: false,
    });
    renderInApp(<BrandKitsView />);
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[1]).getByRole("link")).toHaveAttribute("href", "/brand/me");
    expect(within(rows[1]).getByText("My Brand Kit")).toBeInTheDocument();
    expect(
      within(rows[1]).getByText("Uses your team's kit. Used when you pick Brand: Me."),
    ).toBeInTheDocument();
  });

  test("is not there on a team of one, which has only the team's kit", () => {
    answerQuery(api.style.brandKits.list, {
      team: { name: "Salt House", ...summary() },
      mine: null,
      canEditTeam: true,
    });
    renderInApp(<BrandKitsView />);
    expect(screen.queryByText("My Brand Kit")).toBeNull();
  });

  test("any member edits it, with who they are on camera, and it saves as theirs", async () => {
    const user = userEvent.setup();
    answerQuery(
      api.style.brandKits.get,
      kitPage({
        name: "My",
        mine: true,
        own: { colors: { primary: "#FF0000" } },
        team: teamKit,
        onCamera: { name: "Dev Patel", title: "Editor", headshot: null },
      }),
    );
    answerQuery(api.library.storage.listUploads, []);
    const save = mutationOf(api.style.brandKits.save);
    renderInApp(<KitEditor mine />);
    expect(screen.getByRole("heading", { name: "My Brand Kit" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Set up my style" })).toBeNull();
    // Left empty, the lower third shows the account name and profile title.
    expect(screen.getByLabelText("Name")).toHaveAttribute("placeholder", "Dev Patel");
    const preview = screen.getByRole("figure", { name: "Preview of my brand kit" });
    expect(within(preview).getAllByText("Dev Patel").length).toBeGreaterThan(0);
    expect(within(preview).getByText("Editor")).toBeInTheDocument();
    expect(screen.getByText("From your team's kit: Upbeat")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Title"), "Host");
    expect(within(preview).getByText("Host")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save brand kit" }));
    expect(save).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      mine: true,
      kit: { colors: { primary: "#FF0000" }, person: { title: "Host" } },
    });
  });
});

describe("a brand kit", () => {
  test("the team's kit saves what was typed, leaving empty settings out", async () => {
    const user = userEvent.setup();
    answerQuery(api.style.brandKits.get, kitPage());
    answerQuery(api.library.storage.listUploads, []);
    const save = mutationOf(api.style.brandKits.save);
    renderInApp(<KitEditor />);
    expect(screen.getByRole("heading", { name: "Salt House Brand Kit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save brand kit" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Set up my style" })).toHaveAttribute(
      "href",
      "/brand/style-setup",
    );

    await user.type(screen.getByLabelText("Background colour"), "#000000");
    await user.clear(screen.getByLabelText("Body font"));
    await user.type(screen.getByLabelText("Caption font"), "Inter");
    await user.click(screen.getByRole("button", { name: "Save brand kit" }));
    expect(save).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      kit: {
        logos: { full: "https://example.com/logo.png" },
        colors: {
          primary: "#112233",
          accent: "#FACC15",
          background: "#000000",
          extra: ["#00FF00"],
        },
        fonts: { heading: "Archivo", captions: "Inter" },
        music: [{ name: "Upbeat", file: "https://example.com/upbeat.mp3" }],
      },
    });
    expect(toastSuccess).toHaveBeenCalledWith("Saved");
  });

  test("the team's kit keeps words to spell right, one per line", async () => {
    const user = userEvent.setup();
    answerQuery(api.style.brandKits.get, kitPage({ own: { ...teamKit, spelling: ["Remotion"] } }));
    answerQuery(api.library.storage.listUploads, []);
    const save = mutationOf(api.style.brandKits.save);
    renderInApp(<KitEditor />);
    const box = screen.getByLabelText("One per line");
    expect(box).toHaveValue("Remotion");
    await user.type(box, "{Enter}{Enter}  Claude Code ");
    await user.click(screen.getByRole("button", { name: "Save brand kit" }));
    expect(save).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      kit: expect.objectContaining({ spelling: ["Remotion", "Claude Code"] }),
    });
  });

  test("undo puts the words to spell right back as saved", async () => {
    const user = userEvent.setup();
    answerQuery(api.style.brandKits.get, kitPage({ own: { ...teamKit, spelling: ["Remotion"] } }));
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<KitEditor />);
    const box = screen.getByLabelText("One per line");
    await user.clear(box);
    await user.type(box, "Cloud Code");
    await user.click(screen.getByRole("button", { name: "Undo changes" }));
    expect(box).toHaveValue("Remotion");
  });

  test("says when the list of words to spell right is too long", async () => {
    const user = userEvent.setup();
    answerQuery(api.style.brandKits.get, kitPage());
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<KitEditor />);
    await user.type(screen.getByLabelText("One per line"), "x".repeat(51));
    expect(screen.getByText("Keep each one to 50 characters.")).toBeInTheDocument();
  });

  test("adds and removes extra colours, up to four", async () => {
    const user = userEvent.setup();
    answerQuery(api.style.brandKits.get, kitPage());
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<KitEditor />);
    for (let n = 0; n < 3; n += 1) {
      await user.click(screen.getByRole("button", { name: "Add a colour" }));
    }
    expect(screen.queryByRole("button", { name: "Add a colour" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Remove colour 1" }));
    expect(screen.getByRole("button", { name: "Add a colour" })).toBeInTheDocument();
  });

  test("a client's kit shows what comes from the team's, and saves to the client", async () => {
    const user = userEvent.setup();
    answerQuery(
      api.style.brandKits.get,
      kitPage({
        name: "Example Studio",
        clientId: "k1",
        own: { colors: { primary: "#FF0000" } },
        finished: { ...teamKit, colors: { ...teamKit.colors, primary: "#FF0000" } },
        team: teamKit,
      }),
    );
    answerQuery(api.library.storage.listUploads, []);
    const save = mutationOf(api.style.brandKits.save);
    renderInApp(<KitEditor clientId={"k1" as never} />);
    expect(screen.getByRole("heading", { name: "Example Studio Brand Kit" })).toBeInTheDocument();
    // Words to spell right are the team's, set on the team's kit only.
    expect(screen.queryByLabelText("One per line")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to client" })).toHaveAttribute(
      "href",
      "/clients/k1",
    );
    const accent = screen.getByLabelText("Accent colour").closest("[data-setting-row]")!;
    expect(within(accent as HTMLElement).getByText(/From your team's kit:/)).toHaveTextContent(
      "#FACC15",
    );
    expect(screen.getByText("From your team's kit: Upbeat")).toBeInTheDocument();
    // Its own main colour shows no team colour under it.
    const main = screen.getByLabelText("Main colour").closest("[data-setting-row]")!;
    expect(within(main as HTMLElement).queryByText(/From your team's kit/)).toBeNull();

    await user.type(screen.getByLabelText("Heading font"), "Playfair Display");
    await user.click(screen.getByRole("button", { name: "Save brand kit" }));
    expect(save).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      clientId: "k1",
      kit: { colors: { primary: "#FF0000" }, fonts: { heading: "Playfair Display" } },
    });
  });

  test("a member sees the team's kit but can't change it", () => {
    answerQuery(api.style.brandKits.get, kitPage({ canEdit: false }));
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<KitEditor />);
    expect(screen.getByLabelText("Main colour")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save brand kit" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Set up my style" })).toBeNull();
    expect(
      screen.getByText("Only a team owner or admin can change your team's kit."),
    ).toBeInTheDocument();
  });

  test("a client that is gone says so", () => {
    answerQuery(api.style.brandKits.get, null);
    renderInApp(<KitEditor clientId={"k9" as never} />);
    expect(screen.getByText(/This client is gone/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to clients" })).toHaveAttribute(
      "href",
      "/clients",
    );
  });

  test("the team's kit has every part the brand tour points at", () => {
    answerQuery(api.style.brandKits.get, kitPage());
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<KitEditor />);
    expect(missingTourTargets(BRAND_TOUR, { includeOptional: true })).toEqual([]);
  });

  test("warns when brand colours make captions and cards hard to read, and offers a fix", () => {
    answerQuery(
      api.style.brandKits.get,
      kitPage({ own: { colors: { primary: "#1E3A8A", background: "#0F172A", text: "#E2E8F0" } } }),
    );
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<KitEditor />);
    const warnings = screen.getByRole("group", { name: "Hard to read" });
    expect(warnings).toHaveTextContent(
      "As the word being said in captions, the main colour (#1E3A8A) disappears on dark video.",
    );
    expect(warnings).toHaveTextContent("Titles in the main colour (#1E3A8A) are hard to read");
    const [fix] = within(warnings).getAllByRole("button", { name: /^Use #/ });
    const shade = fix!.textContent!.replace("Use ", "");
    fireEvent.click(fix!);
    expect(screen.getByLabelText("Main colour")).toHaveValue(shade);
  });

  test("the preview draws the kit: its colours and fonts", () => {
    answerQuery(api.style.brandKits.get, kitPage());
    answerQuery(api.library.storage.listUploads, []);
    renderInApp(<KitEditor />);
    const preview = screen.getByRole("figure", { name: "Preview of Salt House's brand kit" });
    expect(within(preview).getByText("Archivo and Geist")).toBeInTheDocument();
    expect(within(preview).getByTitle("#00FF00")).toBeInTheDocument();
  });
});

const kitEntry = (id: string, name: string, kitKind: string) => ({
  id,
  kind: "kit",
  kitKind,
  name,
  summary: "",
  whenToUse: "",
  whenNotTo: "",
  group: "",
  tags: [],
  owner: { level: "builtin" },
  preview: null,
  status: "approved",
  version: 1,
  body: { items: [] },
});

const library = {
  entries: [
    ...BUILTIN_CAPTION_STYLES,
    ...BUILTIN_MORE_CAPTION_STYLES,
    ...BUILTIN_CAPTION_KITS,
    kitEntry("builtin:kit/titles-news", "News Titles", "titles"),
  ],
  clients: {},
};

describe("captions and titles in a kit", () => {
  test("the team's kit shows the team's one caption look, with a still of each kit", async () => {
    const user = userEvent.setup();
    answerQuery(api.style.brandKits.get, kitPage());
    answerQuery(api.library.storage.listUploads, []);
    answerQuery(api.style.styleLibrary.list, library);
    const save = mutationOf(api.style.brandKits.save);
    renderInApp(<KitEditor />);
    const captions = screen.getByLabelText("Caption kit");
    // The built-in look for each shape matches Short-Form Punch, so that kit shows as picked.
    expect(captions).toHaveTextContent("Short-Form Punch");
    const shapes = screen.getByRole("list", { name: "Captions on each shape" });
    expect(shapes).toHaveTextContent("Vertical: Bold highlight");
    expect(shapes).toHaveTextContent("Wide: Clean");
    await user.click(captions);
    const option = await screen.findByRole("option", { name: "Premium Quiet" });
    expect(option.querySelector("[aria-hidden='true']")).toBeTruthy();
    await user.click(option);
    expect(shapes).toHaveTextContent("Vertical: Quiet");
    expect(shapes).toHaveTextContent("Wide: Arthouse");
    await pick(user, screen.getByLabelText("Titles kit"), "News Titles");
    await user.click(screen.getByRole("button", { name: "Save brand kit" }));
    expect(save).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      kit: {
        ...teamKit,
        kits: { captions: "builtin:kit/caption-premium", titles: "builtin:kit/titles-news" },
      },
    });
  });

  test("a client's kit keeps the team's caption look, or picks its own", async () => {
    const user = userEvent.setup();
    const captions = {
      setup: {
        ...NO_CAPTION_SETUP,
        byShape: { vertical: "Clean", wide: "Clean", square: "Clean" },
      },
      builtIn: BUILT_IN_STYLES,
      builtInByShape: BUILT_IN_BY_SHAPE,
    };
    answerQuery(
      api.style.brandKits.get,
      kitPage({
        name: "Example Studio",
        clientId: "k1",
        own: {},
        finished: teamKit,
        team: teamKit,
        captions,
      }),
    );
    answerQuery(api.library.storage.listUploads, []);
    answerQuery(api.style.styleLibrary.list, library);
    const save = mutationOf(api.style.brandKits.save);
    renderInApp(<KitEditor clientId={"k1" as never} />);
    const picker = screen.getByLabelText("Caption kit");
    expect(picker).toHaveTextContent("Your team's caption look");
    const shapes = screen.getByRole("list", { name: "Captions on each shape" });
    expect(shapes).toHaveTextContent("Vertical: Clean");
    expect(screen.getByLabelText("Titles kit")).toHaveTextContent("Your team's titles");
    await pick(user, picker, "Music");
    expect(shapes).toHaveTextContent("Vertical: Downbeat");
    await user.click(screen.getByRole("button", { name: "Save brand kit" }));
    expect(save).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      clientId: "k1",
      kit: { kits: { captions: "builtin:kit/caption-music" } },
    });
  });
});

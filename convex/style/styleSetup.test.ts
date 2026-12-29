import { afterEach, describe, expect, test, vi } from "vitest";

import { api } from "../_generated/api";
import { brandOfKit, teamKit } from "../lib/brandKits";
import { siteAddress } from "./styleSetup";
import { addPerson, addTeam, backend } from "../test.setup";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function team() {
  const t = backend();
  const id = await addTeam(t, "Example Studio");
  const owner = await addPerson(t, "Maya Ortiz", [id], "owner");
  const member = await addPerson(t, "Dev Patel", [id], "member");
  return { t, id, owner, member };
}

const PAGE = `<html><head><title>Example Studio</title>
<link rel="icon" type="image/svg+xml" href="/icon.svg">
<link rel="stylesheet" href="/site.css"></head>
<body><a href="https://www.tiktok.com/@examplestudio">TikTok</a></body></html>`;
const CSS =
  ":root{--primary:#e4572e;--ink:#111111;--bg:#ffffff} body{font-family:'Lato',sans-serif;color:var(--ink);background:var(--bg)} h1{font-family:Oswald}";

function fakeSite(pages: Record<string, Response | (() => Response)>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const page = pages[url];
    if (!page) return new Response("missing", { status: 404 });
    return typeof page === "function" ? page() : page.clone();
  });
  return asked;
}

describe("reading a website", () => {
  test("proposes a brand from the page and its stylesheet", async () => {
    const { id, owner } = await team();
    fakeSite({
      "https://example.com": new Response(PAGE, { headers: { "content-type": "text/html" } }),
      "https://example.com/site.css": new Response(CSS),
    });
    const read = await owner.as.action(api.style.styleSetup.readWebsite, {
      organizationId: id,
      url: "example.com",
    });
    expect(read.proposal.colors).toMatchObject({
      primary: "#e4572e",
      text: "#111111",
      background: "#ffffff",
    });
    expect(read.proposal.fonts).toEqual({ heading: "Oswald", body: "Lato" });
    expect(read.proposal.logo).toBe("https://example.com/icon.svg");
    expect(read.proposal.handles).toEqual({ tiktok: "examplestudio" });
    expect(read.proposal.sources.colors).toBe("website");
  });

  test("follows a redirect", async () => {
    const { id, owner } = await team();
    fakeSite({
      "https://example.com": new Response(null, {
        status: 301,
        headers: { location: "https://www.example.com/" },
      }),
      "https://www.example.com/": new Response(PAGE),
      "https://www.example.com/site.css": new Response(CSS),
    });
    const read = await owner.as.action(api.style.styleSetup.readWebsite, {
      organizationId: id,
      url: "https://example.com",
    });
    expect(read.url).toBe("https://www.example.com/");
    expect(read.proposal.colors.primary).toBe("#e4572e");
  });

  test("never follows a redirect into a private network where those are refused", async () => {
    vi.stubEnv("OUTBOUND_PRIVATE", "block");
    const { id, owner } = await team();
    const asked = fakeSite({
      "https://example.com": new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest" },
      }),
    });
    await expect(
      owner.as.action(api.style.styleSetup.readWebsite, {
        organizationId: id,
        url: "https://example.com",
      }),
    ).rejects.toThrow(/private network/);
    expect(asked).toEqual(["https://example.com"]);
  });

  test("says plainly when a site can't be opened", async () => {
    const { id, owner } = await team();
    fakeSite({ "https://example.com": new Response("no", { status: 403 }) });
    await expect(
      owner.as.action(api.style.styleSetup.readWebsite, { organizationId: id, url: "example.com" }),
    ).rejects.toThrow(/answered 403/);
  });

  test("a stylesheet that won't load leaves the page to read", async () => {
    const { id, owner } = await team();
    fakeSite({ "https://example.com": new Response(PAGE) });
    const read = await owner.as.action(api.style.styleSetup.readWebsite, {
      organizationId: id,
      url: "example.com",
    });
    expect(read.proposal.name).toBe("Example Studio");
    expect(read.proposal.sources.colors).toBe("default");
  });

  test("only owners and admins can run it", async () => {
    const { id, member } = await team();
    fakeSite({});
    await expect(
      member.as.action(api.style.styleSetup.readWebsite, {
        organizationId: id,
        url: "example.com",
      }),
    ).rejects.toThrow();
  });

  test("an address typed without https gets it", () => {
    expect(siteAddress(" takewon.com ")).toBe("https://takewon.com");
    expect(siteAddress("http://example.com")).toBe("http://example.com");
    expect(() => siteAddress("  ")).toThrow(/address/);
  });
});

describe("saving the style board", () => {
  const look = {
    style: "highlight" as const,
    font_family: "Lato",
    font_size: 90,
    max_words_per_line: 4,
    line_color: "#FFFFFF",
    word_color: "#E4572E",
    outline_color: "#000000",
    outline_width: 3,
    position: "bottom_center" as const,
  };

  test("saves the brand, a caption style for every shape and the motion style", async () => {
    const { t, id, owner } = await team();
    await owner.as.mutation(api.style.brandKits.save, {
      organizationId: id,
      kit: { fonts: { heading: "Old Font" } },
    });
    await owner.as.mutation(api.style.styleSetup.apply, {
      organizationId: id,
      brand: {
        logo: "https://example.com/icon.svg",
        color: "#E4572E",
        accent: "#FFB400",
        background: "#FFFFFF",
        text: "#111111",
        heading: "Oswald",
        body: "Lato",
      },
      captionStyle: { name: "Example Studio brand", look },
      motion: { preset: "bold-hook", busy: "busy", handle: "@examplestudio" },
    });
    const settings = await t.run((ctx) =>
      ctx.db
        .query("teamSettings")
        .withIndex("by_organization", (q) => q.eq("organizationId", id))
        .first(),
    );
    // Into the team's brand kit, which the Brand page and every run read.
    const kit = await t.run((ctx) => teamKit(ctx, id));
    expect(brandOfKit(kit)).toEqual({
      logo: "https://example.com/icon.svg",
      color: "#E4572E",
      font: "Oswald",
    });
    // Every colour and font on the board reaches the kit.
    expect(kit.colors).toEqual({
      primary: "#E4572E",
      accent: "#FFB400",
      background: "#FFFFFF",
      text: "#111111",
    });
    expect(kit.fonts).toEqual({ heading: "Oswald", body: "Lato" });
    expect(settings?.captions?.styles.map((style) => style.name)).toEqual(["Example Studio brand"]);
    expect(settings?.captions?.byShape).toEqual({
      vertical: "Example Studio brand",
      wide: "Example Studio brand",
      square: "Example Studio brand",
    });
    expect(settings?.motion?.preset).toBe("bold-hook");
    expect(settings?.motion?.style.busy).toBe("busy");
    expect(settings?.motion?.handle).toBe("@examplestudio");
  });

  test("saving again replaces the brand's caption style instead of adding a second", async () => {
    const { t, id, owner } = await team();
    for (const color of ["#E4572E", "#5B3DF5"]) {
      await owner.as.mutation(api.style.styleSetup.apply, {
        organizationId: id,
        captionStyle: { name: "Brand", look: { ...look, word_color: color } },
      });
    }
    const settings = await t.run((ctx) =>
      ctx.db
        .query("teamSettings")
        .withIndex("by_organization", (q) => q.eq("organizationId", id))
        .first(),
    );
    expect(settings?.captions?.styles).toHaveLength(1);
    expect(settings?.captions?.styles[0]?.look.word_color).toBe("#5B3DF5");
  });

  test("keeps the parts of the brand it was not sent", async () => {
    const { t, id, owner } = await team();
    await owner.as.mutation(api.style.brandKits.save, {
      organizationId: id,
      kit: {
        colors: { primary: "#112233" },
        fonts: { heading: "Team Font" },
        intro: "https://example.com/intro.mp4",
      },
    });
    await owner.as.mutation(api.style.styleSetup.apply, {
      organizationId: id,
      brand: { color: "#E4572E" },
    });
    const kit = await t.run((ctx) => teamKit(ctx, id));
    expect(brandOfKit(kit)).toEqual({
      color: "#E4572E",
      font: "Team Font",
      intro: "https://example.com/intro.mp4",
    });
  });

  test("refuses a colour or preset it can't use", async () => {
    const { id, owner } = await team();
    await expect(
      owner.as.mutation(api.style.styleSetup.apply, {
        organizationId: id,
        brand: { color: "violet-ish" },
      }),
    ).rejects.toThrow(/colour/);
    await expect(
      owner.as.mutation(api.style.styleSetup.apply, {
        organizationId: id,
        motion: { preset: "nope", busy: "busy", handle: "" },
      }),
    ).rejects.toThrow(/preset/);
  });

  test("members can't change the team's style", async () => {
    const { id, member } = await team();
    await expect(
      member.as.mutation(api.style.styleSetup.apply, {
        organizationId: id,
        brand: { color: "#E4572E" },
      }),
    ).rejects.toThrow();
  });
});

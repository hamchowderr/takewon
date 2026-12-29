import { describe, expect, it } from "vitest";
import {
  captionLookFor,
  captionLookProblem,
  captionStyleName,
  cleanFontName,
  colorProblem,
  firstFont,
  getPreset,
  googleFontsIn,
  handleFromLink,
  normalizeColor,
  proposalFromAnswers,
  proposalFromFindings,
  readGuide,
  readSite,
  readYaml,
  stylesheetLinks,
  proposalFromKit,
  teamChangesOf,
} from "../src";

// A page built the way takewon.com is: Next.js self-hosted fonts, tokens on :root.
const SITE_HTML = `<!doctype html><html><head>
<title>Takewon | Your content, social media ready.</title>
<meta name="description" content="One recording in, a clip for every feed out.">
<meta property="og:site_name" content="Takewon">
<meta name="theme-color" content="#5b3df5">
<link rel="icon" href="/icon.svg?abc" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-icon.png">
<link rel="stylesheet" href="/_next/static/css/site.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&amp;family=Playfair+Display&amp;display=swap">
</head><body>
<a href="https://www.youtube.com/@takewon">YouTube</a>
<a href="https://www.tiktok.com/@takewon.app">TikTok</a>
<a href="https://x.com/intent/tweet?text=hi">Share</a>
<a href="https://www.instagram.com/takewon/">Instagram</a>
<div style="background:#efecff;color:#3d24c4">Hi</div>
</body></html>`;

const SITE_CSS = `
.__variable_archivo{--font-archivo:'__Archivo_5e2a1b', '__Archivo_Fallback_5e2a1b'}
.__variable_geist{--font-geist:'__Geist_9c1d2e', '__Geist_Fallback_9c1d2e'}
:root{--bg:#ffffff;--ink:#0b0b12;--soft:#4f5260;--accent:#5b3df5;--accent-hover:#4a2ee0;--bad:#b42318;
--display:var(--font-archivo), ui-sans-serif, system-ui, sans-serif;
--text:var(--font-geist), ui-sans-serif, system-ui, sans-serif;--r:16px}
body{background:var(--bg);color:var(--ink);font-family:var(--text)}
h1,h2,.display{font-family:var(--display);color:var(--ink)}
.btn{background:var(--accent);color:#fff}
.btn:hover{background:var(--accent-hover)}
.err{color:var(--bad)}
@media (max-width:600px){.btn{background:#5b3df5}}
`;

describe("colours", () => {
  it("reads every way CSS writes a colour", () => {
    expect(normalizeColor("#5B3DF5")).toBe("#5b3df5");
    expect(normalizeColor("#fff")).toBe("#ffffff");
    expect(normalizeColor("rgb(91, 61, 245)")).toBe("#5b3df5");
    expect(normalizeColor("rgb(91 61 245 / 1)")).toBe("#5b3df5");
    expect(normalizeColor("white")).toBe("#ffffff");
  });

  it("leaves out see-through colours", () => {
    expect(normalizeColor("rgba(0,0,0,0.5)")).toBeNull();
    expect(normalizeColor("#00000080")).toBeNull();
    expect(normalizeColor("transparent")).toBeNull();
  });

  it("checks a colour typed in", () => {
    expect(colorProblem("#5B3DF5")).toBeNull();
    expect(colorProblem("violet")).toMatch(/hex/);
  });
});

describe("fonts", () => {
  it("names a font the way people know it", () => {
    expect(cleanFontName("'__Archivo_5e2a1b'")).toBe("Archivo");
    expect(cleanFontName("__Archivo_Fallback_5e2a1b")).toBe("Archivo");
    expect(cleanFontName('"Playfair Display"')).toBe("Playfair Display");
    expect(cleanFontName("Geist Fallback")).toBe("Geist");
    expect(cleanFontName("system-ui")).toBeNull();
    expect(cleanFontName("16px")).toBeNull();
  });

  it("takes the first real font in a stack", () => {
    expect(firstFont("-apple-system, BlinkMacSystemFont, 'Inter', sans-serif")).toBe("Inter");
    expect(firstFont("ui-sans-serif, system-ui")).toBeNull();
  });

  it("reads the families a Google Fonts link loads", () => {
    expect(
      googleFontsIn(
        "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Playfair+Display",
      ),
    ).toEqual(["Inter", "Playfair Display"]);
    expect(googleFontsIn("https://example.com/fonts.css?family=Inter")).toEqual([]);
  });
});

describe("social links", () => {
  it("finds the account in a profile link", () => {
    expect(handleFromLink("https://www.youtube.com/@takewon")).toEqual({
      platform: "youtube",
      handle: "takewon",
    });
    expect(handleFromLink("https://www.linkedin.com/company/example-studio/")).toEqual({
      platform: "linkedin",
      handle: "example-studio",
    });
    expect(handleFromLink("https://twitter.com/examplestudio")).toEqual({
      platform: "x",
      handle: "examplestudio",
    });
  });

  it("skips share buttons and posts", () => {
    expect(handleFromLink("https://x.com/intent/tweet?text=hi")).toBeNull();
    expect(handleFromLink("https://www.instagram.com/p/abc123")).toBeNull();
    expect(handleFromLink("https://www.facebook.com/sharer/sharer.php?u=x")).toBeNull();
  });
});

describe("reading a website", () => {
  const url = "https://takewon.com/";
  const findings = readSite({ html: SITE_HTML, css: [SITE_CSS], url });

  it("lists the stylesheets to fetch", () => {
    expect(stylesheetLinks(SITE_HTML, url)).toEqual([
      "https://takewon.com/_next/static/css/site.css",
      "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Playfair+Display&display=swap",
    ]);
  });

  it("reads the name, description and link", () => {
    expect(findings.name).toBe("Takewon");
    expect(findings.description).toBe("One recording in, a clip for every feed out.");
    expect(findings.link).toBe("https://takewon.com");
  });

  it("finds the brand colours, not the hover or error ones", () => {
    expect(findings.colors.primary).toBe("#5b3df5");
    expect(findings.colors.text).toBe("#0b0b12");
    expect(findings.colors.background).toBe("#ffffff");
    expect(findings.colors.accent).not.toBe("#b42318");
  });

  it("finds the heading and body fonts under the framework's names", () => {
    expect(findings.fonts).toEqual({ heading: "Archivo", body: "Geist" });
  });

  it("puts the SVG icon first among logos", () => {
    expect(findings.logo).toBe("https://takewon.com/icon.svg?abc");
    expect(findings.logoCandidates).toContain("https://takewon.com/apple-icon.png");
  });

  it("finds social accounts and skips share links", () => {
    expect(findings.handles).toEqual({
      youtube: "takewon",
      tiktok: "takewon.app",
      instagram: "takewon",
    });
  });

  it("falls back to counting when a site names nothing", () => {
    const plain = readSite({
      html: "<title>Example Studio — Home</title>",
      css: [
        "body{font-family:'Lato',sans-serif;color:#111111;background:#fafafa} a{color:#e4572e} .b{background:#e4572e} h1{font-family:Oswald}",
      ],
      url: "https://example.com",
    });
    expect(plain.name).toBe("Example Studio");
    expect(plain.colors.primary).toBe("#e4572e");
    expect(plain.fonts).toEqual({ heading: "Oswald", body: "Lato" });
  });

  it("ranks fonts by use when no rule names a heading or body, a Google Fonts link counting twice", () => {
    const counted = readSite({
      html: '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora">',
      css: [".a{font-family:Mulish} .b{font-family:Mulish} .c{font-family:Lora}"],
      url: "https://example.com",
    });
    expect(counted.fonts).toEqual({ body: "Lora", heading: "Mulish" });
    const one = readSite({ html: "", css: [".a{font-family:Mulish}"], url: "https://example.com" });
    expect(one.fonts).toEqual({ body: "Mulish", heading: "Mulish" });
  });

  it("ranks the header logo first, skips customers' logos, and puts the .ico last", () => {
    const logos = readSite({
      html: [
        '<link rel="icon" href="/favicon.ico">',
        '<link rel="mask-icon" href="/mask.svg">',
        '<link rel="icon" href="/icon-32.png">',
        '<link rel="apple-touch-icon" href="/touch.png">',
        '<header><img src="/img/acme-mark.png" alt="Acme"></header>',
        '<main><img src="/img/client-logo.png" alt="Client logo"><img src="/img/acme-logo-footer.png" alt="logo"></main>',
        '<img src="data:image/png;base64,AAAA" alt="acme logo">',
      ].join(""),
      css: [],
      url: "https://www.acme.com",
    });
    expect(logos.logoCandidates).toEqual([
      "https://www.acme.com/img/acme-mark.png",
      "https://www.acme.com/img/acme-logo-footer.png",
      "https://www.acme.com/touch.png",
      "https://www.acme.com/icon-32.png",
      "https://www.acme.com/mask.svg",
      "https://www.acme.com/favicon.ico",
    ]);
  });

  it("finds nothing on an empty page without failing", () => {
    const empty = readSite({ html: "", css: [], url: "https://example.com" });
    expect(empty.colors).toEqual({});
    expect(empty.fonts).toEqual({});
    expect(empty.logo).toBeUndefined();
  });
});

// The block at the end of the Takewon Brand Guide.
const GUIDE = `# Takewon Brand Guide

Some words first.

\`\`\`yaml
name: Takewon
motto: "Your content, social media ready."
logo: https://takewon.com/icon.svg
colors:
  primary: "#5b3df5"
  ink: "#0b0b12"
  soft-ink: "#4f5260"
  paper: "#ffffff"
  panel: "#f4f4f7"
typography:
  display: { fontFamily: Archivo, fontWeight: 700 }
  body: { fontFamily: Geist, fontWeight: 400 }
voice:
  never: [Make, Zapier, "no server required"]
\`\`\`
`;

describe("reading a guide", () => {
  it("reads the YAML a design file uses", () => {
    expect(
      readYaml('a:\n  b: "#fff"\n  c: { d: 1, e: [x, "y z"] }\nlist:\n  - one\n  - two'),
    ).toEqual({
      a: { b: "#fff", c: { d: "1", e: ["x", "y z"] } },
      list: ["one", "two"],
    });
  });

  it("reads Takewon's own guide exactly", () => {
    const findings = readGuide(GUIDE);
    expect(findings.name).toBe("Takewon");
    expect(findings.motto).toBe("Your content, social media ready.");
    expect(findings.logo).toBe("https://takewon.com/icon.svg");
    expect(findings.colors).toMatchObject({
      primary: "#5b3df5",
      text: "#0b0b12",
      background: "#ffffff",
    });
    expect(findings.fonts).toEqual({ heading: "Archivo", body: "Geist" });
    expect(findings.avoid).toEqual(["Make", "Zapier", "no server required"]);
  });

  it("reads a guide's tagline, link, handles and plain fonts, and skips an http logo", () => {
    const guide = [
      "---",
      "name: Salt House",
      "description: A studio for podcasts.",
      "tagline: Small shows, big sound.",
      "logo: http://salthouse.example/logo.png",
      "website: https://salthouse.example",
      "colors:",
      '  primary: "#e4572e"',
      "  note: not a colour",
      "typography:",
      '  title: "Oswald, sans-serif"',
      "  paragraph: { font: Lato }",
      "handles:",
      "  instagram: '@salthouse'",
      "---",
    ].join("\n");
    const findings = readGuide(guide);
    expect(findings).toMatchObject({
      name: "Salt House",
      description: "A studio for podcasts.",
      motto: "Small shows, big sound.",
      link: "https://salthouse.example",
      fonts: { heading: "Oswald", body: "Lato" },
    });
    expect(findings.logo).toBeUndefined();
    expect(findings.colors.primary).toBe("#e4572e");
    expect(findings.handles.instagram).toBe("salthouse");
  });

  it("reads a DESIGN.md front matter", () => {
    const design = `---\nname: Example Studio\ncolors:\n  primary: "#e4572e"\n  primary-hover: "#c94320"\n  ink: "#111111"\ntypography:\n  headline:\n    fontFamily: "Oswald, sans-serif"\n  body:\n    fontFamily: "Lato, sans-serif"\n---\n\n# Design`;
    const findings = readGuide(design);
    expect(findings.colors.primary).toBe("#e4572e");
    expect(findings.colors.text).toBe("#111111");
    expect(findings.fonts).toEqual({ heading: "Oswald", body: "Lato" });
  });

  it("reads a written guide by its hex values and font lines", () => {
    const prose = `# Example Studio Brand Guidelines\n\nPrimary colour: #E4572E\nBackground #FAFAFA\nText colour #111111\nHeading font: Oswald\nBody font: Lato\nFollow us https://www.instagram.com/examplestudio`;
    const findings = readGuide(prose);
    expect(findings.name).toBe("Example Studio");
    expect(findings.colors).toMatchObject({
      primary: "#e4572e",
      background: "#fafafa",
      text: "#111111",
    });
    expect(findings.fonts).toEqual({ heading: "Oswald", body: "Lato" });
    expect(findings.handles.instagram).toBe("examplestudio");
  });
});

describe("the proposal", () => {
  it("fills what a source leaves open with Takewon's choices", () => {
    const proposal = proposalFromFindings(
      readSite({ html: "", css: [], url: "https://example.com" }),
      "website",
    );
    expect(proposal.colors.primary).toBe("#5b3df5");
    expect(proposal.fonts).toEqual({ heading: "Archivo", body: "Geist" });
    expect(proposal.sources.colors).toBe("default");
    expect(proposal.sources.fonts).toBe("default");
  });

  it("says a value came from the website", () => {
    const proposal = proposalFromFindings(
      readSite({ html: SITE_HTML, css: [SITE_CSS], url: "https://takewon.com" }),
      "website",
    );
    expect(proposal.sources).toMatchObject({
      colors: "website",
      fonts: "website",
      logo: "website",
      name: "website",
    });
    expect(proposal.caption.word_color).toBe("#5B3DF5");
    expect(proposal.caption.font_family).toBe("Geist");
  });

  it("turns the four answers into a style", () => {
    const proposal = proposalFromAnswers({
      feel: "bold",
      pace: "fast",
      captions: "one_word",
      color: "#E4572E",
    });
    expect(proposal.colors.primary).toBe("#e4572e");
    expect(proposal.motion).toEqual({
      preset: "bold-hook",
      look: getPreset("bold-hook")!.style.look,
      busy: "busy",
    });
    expect(proposal.caption.style).toBe("word_by_word");
    expect(proposal.sources).toMatchObject({
      colors: "questions",
      caption: "questions",
      motion: "questions",
    });
  });

  it("keeps what was read when answers are added on top", () => {
    const read = proposalFromFindings(readGuide(GUIDE), "guide");
    const proposal = proposalFromAnswers(
      { feel: "calm", pace: "slow", captions: "small", color: "#5b3df5" },
      read,
    );
    expect(proposal.logo).toBe("https://takewon.com/icon.svg");
    expect(proposal.fonts).toEqual({ heading: "Archivo", body: "Geist" });
    expect(proposal.sources.fonts).toBe("guide");
  });

  it("every caption look it makes can be saved", () => {
    for (const size of ["small", "big", "one_word"] as const) {
      expect(captionLookProblem(captionLookFor(size, "#5b3df5", "Geist"))).toBeNull();
    }
  });

  it("every preset an answer picks exists", () => {
    for (const feel of ["calm", "bold", "premium", "playful"] as const) {
      const proposal = proposalFromAnswers({
        feel,
        pace: "medium",
        captions: "big",
        color: "#5b3df5",
      });
      expect(getPreset(proposal.motion.preset)).toBeDefined();
    }
  });

  it("says what saving changes on the team today", () => {
    const proposal = proposalFromFindings(
      readSite({ html: SITE_HTML, css: [SITE_CSS], url: "https://takewon.com" }),
      "website",
    );
    const changes = teamChangesOf(proposal);
    expect(changes.brand).toMatchObject({
      logo: "https://takewon.com/icon.svg?abc",
      color: "#5B3DF5",
      heading: proposal.fonts.heading,
      body: "Geist",
      background: proposal.colors.background.toUpperCase(),
      text: proposal.colors.text.toUpperCase(),
    });
    expect(changes.captionStyle.name).toBe("Takewon brand");
    expect(changes.motion.handle).toBe("@takewon.app");
  });

  it("starts the four questions from what the brand kit already holds", () => {
    const base = proposalFromKit({
      name: "UX Podcast",
      colors: { primary: "#1b3a6b", accent: "#ffcc00" },
      fonts: { heading: "Oswald" },
    });
    expect(base.name).toBe("UX Podcast");
    expect(base.colors).toMatchObject({ primary: "#1b3a6b", accent: "#ffcc00" });
    expect(base.sources).toMatchObject({ colors: "kit", fonts: "kit", name: "kit" });
    expect(proposalFromKit({}).sources).toMatchObject({ colors: "default", fonts: "default" });
  });

  it("keeps caption style names within the limit", () => {
    expect(captionStyleName("A".repeat(60)).length).toBeLessThanOrEqual(40);
    expect(captionStyleName(undefined)).toBe("Brand");
  });
});

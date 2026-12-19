import { describe, expect, test } from "vitest";
import {
  NOTHING_USABLE,
  readCookies,
  siteForLink,
  siteName,
  siteOfHost,
  typedSite,
} from "../lib/cookiesTxt";

const NOW = Date.UTC(2026, 10, 29);
const LATER = Math.floor(NOW / 1000) + 86_400 * 365;
const EARLIER = Math.floor(NOW / 1000) - 86_400;
const HEADER = "# Netscape HTTP Cookie File";
const at = { now: NOW };

describe("reading pasted cookies, fixing what it can", () => {
  test("a cookies.txt file is split by site and written back clean", () => {
    const read = readCookies(
      [
        HEADER,
        "",
        `.youtube.com\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc`,
        `#HttpOnly_www.youtube.com\tFALSE\t/\tTRUE\t${LATER}\tHSID\tdef`,
        `.vimeo.com\tTRUE\t/\tTRUE\t0\tvuid\txyz`,
      ].join("\r\n"),
      at,
    );
    expect(read).toEqual({
      ok: true,
      bySite: {
        "vimeo.com": `${HEADER}\n.vimeo.com\tTRUE\t/\tTRUE\t0\tvuid\txyz\n`,
        "youtube.com": `${HEADER}\n.youtube.com\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc\n#HttpOnly_www.youtube.com\tFALSE\t/\tTRUE\t${LATER}\tHSID\tdef\n`,
      },
      runOut: [],
      skipped: 0,
    });
  });

  test("tabs that turned into spaces are mended", () => {
    const read = readCookies(`.youtube.com  TRUE  /  TRUE  ${LATER}  SID  abc`, at);
    expect(read.ok && read.bySite["youtube.com"]).toBe(
      `${HEADER}\n.youtube.com\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc\n`,
    );
  });

  test("odd parts of a line are filled in, and lines that are not cookies left out", () => {
    const read = readCookies(
      [
        "Here are my cookies:",
        `.youtube.com\tyes\tnope\tmaybe\tsoon\tSID\tabc`,
        "hello there",
        `not a site!\tTRUE\t/\tTRUE\t${LATER}\tX\ty`,
      ].join("\n"),
      at,
    );
    expect(read).toEqual({
      ok: true,
      bySite: { "youtube.com": `${HEADER}\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tabc\n` },
      runOut: [],
      skipped: 3,
    });
  });

  test("the extension's JSON is read, as a list or inside an object", () => {
    const cookies = [
      {
        domain: "www.reddit.com",
        hostOnly: true,
        path: "/",
        secure: true,
        expirationDate: LATER + 0.5,
        name: "token",
        value: "t1",
      },
      {
        domain: ".reddit.com",
        hostOnly: false,
        path: "/",
        secure: false,
        session: true,
        name: "s",
        value: "v",
        httpOnly: true,
      },
      { name: "no site" },
    ];
    const clean = `${HEADER}\nwww.reddit.com\tFALSE\t/\tTRUE\t${LATER}\ttoken\tt1\n#HttpOnly_.reddit.com\tTRUE\t/\tFALSE\t0\ts\tv\n`;
    for (const text of [JSON.stringify(cookies), JSON.stringify({ cookies })]) {
      expect(readCookies(text, at)).toEqual({
        ok: true,
        bySite: { "reddit.com": clean },
        runOut: [],
        skipped: 0,
      });
    }
  });

  test("cookies copied as one header line are kept once their site is known", () => {
    expect(readCookies("Cookie: SID=abc; HSID=d=e;", at)).toMatchObject({
      ok: false,
      needsSite: true,
    });
    expect(
      readCookies("SID=abc; HSID=d=e", { ...at, site: "https://www.YouTube.com/watch" }),
    ).toEqual({
      ok: true,
      bySite: {
        "youtube.com": `${HEADER}\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tabc\n.youtube.com\tTRUE\t/\tTRUE\t0\tHSID\td=e\n`,
      },
      runOut: [],
      skipped: 0,
    });
  });

  test("cookies that have run out are left out, and their site named", () => {
    const read = readCookies(
      `.youtube.com\tTRUE\t/\tTRUE\t${EARLIER}\tSID\told\n.vimeo.com\tTRUE\t/\tTRUE\t${LATER}\tvuid\tnew`,
      at,
    );
    expect(read).toMatchObject({ ok: true, runOut: ["youtube.com"] });
    expect(read.ok && Object.keys(read.bySite)).toEqual(["vimeo.com"]);
    expect(readCookies(`.youtube.com\tTRUE\t/\tTRUE\t${EARLIER}\tSID\told`, at)).toEqual({
      ok: false,
      problem: expect.stringMatching(/have run out\. Sign in to the site again/),
    });
  });

  test("with nothing usable, it says what to do next", () => {
    expect(readCookies("", at)).toEqual({ ok: false, problem: "Paste the cookies first." });
    for (const text of ["hello there", "# just a comment", '[{"name": "a"}]', "{broken"]) {
      expect(readCookies(text, at)).toEqual({ ok: false, problem: NOTHING_USABLE });
    }
  });
});

describe("which site's cookies a link needs", () => {
  test("by site, with short links and old names", () => {
    expect(siteOfHost("m.youtube.com")).toBe("youtube.com");
    expect(siteOfHost(".bbc.co.uk")).toBe("bbc.co.uk");
    expect(siteForLink("https://youtu.be/abc")).toBe("youtube.com");
    expect(siteForLink("https://twitter.com/a/status/1")).toBe("x.com");
    expect(siteForLink("https://player.vimeo.com/video/1")).toBe("vimeo.com");
    expect(siteForLink("not a link")).toBeNull();
    expect(typedSite("YouTube.com")).toBe("youtube.com");
    expect(typedSite("my site")).toBeNull();
  });

  test("names a site as people say it", () => {
    expect(siteName("youtube.com")).toBe("YouTube");
    expect(siteName("tiktok.com")).toBe("TikTok");
    expect(siteName("example.org")).toBe("example.org");
  });
});

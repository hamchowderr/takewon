import { describe, expect, test } from "vitest";
import { readCookies, siteForLink, siteOfHost } from "./lib/cookiesTxt";

const NOW = Date.UTC(2026, 10, 29);
const LATER = Math.floor(NOW / 1000) + 86_400 * 365;
const EARLIER = Math.floor(NOW / 1000) - 86_400;

describe("reading pasted cookies", () => {
  test("a cookies.txt file is split by site and written back clean", () => {
    const read = readCookies(
      [
        "# Netscape HTTP Cookie File",
        "",
        `.youtube.com\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc`,
        `#HttpOnly_www.youtube.com\tFALSE\t/\tTRUE\t${LATER}\tHSID\tdef`,
        `.vimeo.com\tTRUE\t/\tTRUE\t0\tvuid\txyz`,
      ].join("\r\n"),
      NOW,
    );
    expect(read).toEqual({
      ok: true,
      bySite: {
        "vimeo.com": "# Netscape HTTP Cookie File\n.vimeo.com\tTRUE\t/\tTRUE\t0\tvuid\txyz\n",
        "youtube.com": `# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc\n#HttpOnly_www.youtube.com\tFALSE\t/\tTRUE\t${LATER}\tHSID\tdef\n`,
      },
      runOut: [],
    });
  });

  test("tabs that turned into spaces on the way are mended", () => {
    const read = readCookies(`.youtube.com  TRUE  /  TRUE  ${LATER}  SID  abc`, NOW);
    expect(read.ok && read.bySite["youtube.com"]).toContain(
      `.youtube.com\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc`,
    );
  });

  test("the extension's JSON is read too", () => {
    const read = readCookies(
      JSON.stringify([
        {
          domain: "www.reddit.com",
          hostOnly: true,
          path: "/",
          secure: true,
          expirationDate: LATER + 0.5,
          name: "token",
          value: "t1",
          httpOnly: false,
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
      ]),
      NOW,
    );
    expect(read).toEqual({
      ok: true,
      bySite: {
        "reddit.com": `# Netscape HTTP Cookie File\nwww.reddit.com\tFALSE\t/\tTRUE\t${LATER}\ttoken\tt1\n#HttpOnly_.reddit.com\tTRUE\t/\tFALSE\t0\ts\tv\n`,
      },
      runOut: [],
    });
  });

  test("cookies that have run out are left out, and their site named", () => {
    const read = readCookies(
      `.youtube.com\tTRUE\t/\tTRUE\t${EARLIER}\tSID\told\n.vimeo.com\tTRUE\t/\tTRUE\t${LATER}\tvuid\tnew`,
      NOW,
    );
    expect(read).toMatchObject({ ok: true, runOut: ["youtube.com"] });
    expect(read.ok && Object.keys(read.bySite)).toEqual(["vimeo.com"]);
    expect(readCookies(`.youtube.com\tTRUE\t/\tTRUE\t${EARLIER}\tSID\told`, NOW)).toEqual({
      ok: false,
      problem: expect.stringMatching(/already run out/),
    });
  });

  test("anything else is turned away, saying where and why", () => {
    const problem = (text: string) => {
      const read = readCookies(text, NOW);
      return read.ok ? null : read.problem;
    };
    expect(problem("")).toMatch(/Paste the cookies first/);
    expect(problem("SID=abc; HSID=def")).toMatch(/header string.*Netscape/);
    expect(problem('[{"domain": ')).toMatch(/cut off or broken/);
    expect(problem('[{"name": "a"}]')).toMatch(/Cookie 1 in the JSON has no site/);
    expect(problem("# just a comment")).toMatch(/no cookies in it/);
    expect(problem(`.youtube.com\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc\nhello there`)).toMatch(
      /^Line 2 is not a cookie: it needs seven parts/,
    );
    expect(problem(`.youtube.com\tYES\t/\tTRUE\t${LATER}\tSID\tabc`)).toMatch(/TRUE or FALSE/);
    expect(problem(`.youtube.com\tTRUE\tnope\tTRUE\t${LATER}\tSID\tabc`)).toMatch(/path/);
    expect(problem(`.youtube.com\tTRUE\t/\tTRUE\tsoon\tSID\tabc`)).toMatch(/runs out, as a number/);
    expect(problem(`not a site!\tTRUE\t/\tTRUE\t${LATER}\tSID\tabc`)).toMatch(/is not a site/);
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
  });
});

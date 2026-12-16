import { afterEach, describe, expect, test, vi } from "vitest";
import { NAME } from "./product";
import { type StackSaved, STEPS } from "./run-api";
import {
  NOTHING,
  DOMAIN,
  MADE,
  fakeApi,
  render,
  flush,
  $,
  fill,
  goTo,
  choose,
} from "./run-test-helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("running it on this computer", () => {
  test("makes the addresses with Cloudflare unless told otherwise", async () => {
    const { root } = await render(fakeApi().api);
    expect($<HTMLInputElement>(root, "[name=way][value=cloudflare]").checked).toBe(true);
    expect($<HTMLElement>(root, ".cloudflare").hidden).toBe(false);
    expect($<HTMLElement>(root, ".own").hidden).toBe(true);
    expect($<HTMLInputElement>(root, "[name=tunnelName]").value).toBe(NAME.toLowerCase());
    const link = $<HTMLAnchorElement>(root, ".cloudflare a");
    expect(link.href).toBe("https://dash.cloudflare.com/profile/api-tokens");
    expect(link.target).toBe("_blank");
    expect(root.textContent).toContain("doesn't keep it");

    choose(root, "own");
    expect($<HTMLElement>(root, ".cloudflare").hidden).toBe(true);
    expect($<HTMLElement>(root, ".own").hidden).toBe(false);
  });

  test("finds the domains, makes the tunnel, then saves and starts with its addresses", async () => {
    const { api, ran } = fakeApi();
    const { root } = await render(api);
    fill(root, { cloudflare: true });
    $<HTMLInputElement>(root, "[name=cfToken]").value = " cf-token ";
    $<HTMLButtonElement>(root, ".find-domains").click();
    await vi.waitFor(() =>
      expect($<HTMLSelectElement>(root, "[name=domain]").disabled).toBe(false),
    );
    expect(api.domains).toHaveBeenCalledWith("cf-token");
    expect([...root.querySelectorAll("[name=domain] option")].map((o) => o.textContent)).toEqual([
      "example.com",
      "other.org",
    ]);
    const name = $<HTMLInputElement>(root, "[name=tunnelName]");
    name.value = "Studio";
    name.dispatchEvent(new Event("input"));
    expect($(root, ".preview").textContent).toContain("studio.example.com for the dashboard");

    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledWith(MADE.dashboard));
    expect(api.tunnel).toHaveBeenCalledWith("cf-token", DOMAIN, "Studio");
    expect(api.save).toHaveBeenCalledWith(
      expect.objectContaining({ addresses: MADE, tunnel: true }),
    );
    expect(ran).toEqual(STEPS.map(({ step }) => step));
  });

  test("asks for the token and a domain before making anything", async () => {
    const { api } = fakeApi();
    const { root } = await render(api);
    fill(root, { cloudflare: true });
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await flush();
    expect($(root, ".settings .error").textContent).toBe(
      "Connect Cloudflare on the Storage step, or enter your Cloudflare token.",
    );
    expect(document.activeElement).toBe($(root, "[name=cfToken]"));

    $<HTMLInputElement>(root, "[name=cfToken]").value = "cf-token";
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await flush();
    expect($(root, ".settings .error").textContent).toBe("Find your domains and pick one.");
    expect(api.tunnel).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  test("Connect Cloudflare makes the bucket, fills its keys, and needs no token for the addresses", async () => {
    const { api, ran } = fakeApi();
    const { root } = await render(api);
    goTo(root, "storage");
    $<HTMLButtonElement>(root, ".connect-cloudflare .cf-connect").click();
    await vi.waitFor(() =>
      expect($(root, ".cf-status").textContent).toBe(
        `Connected. Your bucket ${NAME.toLowerCase()}-videos and its keys are ready.`,
      ),
    );
    expect(api.connectCloudflare).toHaveBeenCalledTimes(1);
    expect(api.cloudflareBucket).toHaveBeenCalledWith(NAME.toLowerCase(), "");
    expect($<HTMLInputElement>(root, "[name=endpoint]").value).toBe(
      "https://acct.r2.cloudflarestorage.com",
    );
    expect($<HTMLInputElement>(root, "[name=accessKey]").value).toBe("token-id");
    expect($<HTMLDetailsElement>(root, ".own-keys").open).toBe(false);
    expect($<HTMLButtonElement>(root, ".connect-cloudflare .cf-connect").textContent).toBe(
      "Connected",
    );
    expect($<HTMLElement>(root, "[name=cfToken]").closest<HTMLElement>(".field")!.hidden).toBe(
      true,
    );

    $<HTMLInputElement>(root, "[name=modelKey]").value = "sk-or-key";
    goTo(root, "addresses");
    $<HTMLButtonElement>(root, ".find-domains").click();
    await vi.waitFor(() =>
      expect($<HTMLSelectElement>(root, "[name=domain]").disabled).toBe(false),
    );
    expect(api.domains).toHaveBeenCalledWith("");
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledWith(MADE.dashboard));
    expect(api.tunnel).toHaveBeenCalledWith("", DOMAIN, NAME.toLowerCase());
    expect(ran).toEqual(STEPS.map(({ step }) => step));
  });

  test("after Connect Cloudflare, the person picks one of their buckets and types nothing", async () => {
    const { api } = fakeApi({ cloudflareBuckets: vi.fn(async () => ["archive", "podcast"]) });
    const { root } = await render(api);
    goTo(root, "storage");
    const connect = $<HTMLButtonElement>(root, ".connect-cloudflare .cf-connect");
    connect.click();
    await vi.waitFor(() => expect(connect.textContent).toBe("Use this bucket"));
    expect(api.cloudflareBucket).not.toHaveBeenCalled();
    expect($<HTMLElement>(root, ".cf-pick").hidden).toBe(false);
    const pick = $<HTMLSelectElement>(root, "[name=cfBucket]");
    expect([...pick.options].map((o) => o.textContent)).toEqual([
      "archive",
      "podcast",
      "Make a new bucket",
    ]);
    pick.value = "podcast";
    connect.click();
    await vi.waitFor(() => expect(connect.textContent).toBe("Connected"));
    expect(api.connectCloudflare).toHaveBeenCalledTimes(1);
    expect(api.cloudflareBucket).toHaveBeenCalledWith(NAME.toLowerCase(), "podcast");
    expect($<HTMLInputElement>(root, "[name=bucket]").value).toBe("podcast");
    expect($<HTMLElement>(root, ".cf-pick").hidden).toBe(true);
  });

  test("Make a new bucket still makes one when the person has others", async () => {
    const { api } = fakeApi({ cloudflareBuckets: vi.fn(async () => ["archive"]) });
    const { root } = await render(api);
    goTo(root, "storage");
    const connect = $<HTMLButtonElement>(root, ".connect-cloudflare .cf-connect");
    connect.click();
    await vi.waitFor(() => expect(connect.textContent).toBe("Use this bucket"));
    $<HTMLSelectElement>(root, "[name=cfBucket]").value = "";
    connect.click();
    await vi.waitFor(() => expect(connect.textContent).toBe("Connected"));
    expect(api.cloudflareBucket).toHaveBeenCalledWith(NAME.toLowerCase(), "");
  });

  test("says why Cloudflare didn't connect and lets the person try again", async () => {
    const { api } = fakeApi({
      cloudflareBucket: vi.fn(async () => {
        throw "Cloudflare didn't make the bucket. Turn on R2 in your Cloudflare dashboard.";
      }),
    });
    const { root } = await render(api);
    goTo(root, "storage");
    const connect = $<HTMLButtonElement>(root, ".connect-cloudflare .cf-connect");
    connect.click();
    await vi.waitFor(() => expect(connect.disabled).toBe(false));
    expect($(root, ".settings .error").textContent).toContain("Turn on R2");
    expect(connect.textContent).toBe("Make the bucket again");
    expect($<HTMLInputElement>(root, "[name=endpoint]").value).toBe("");
  });

  test("says what Cloudflare said, and saves nothing when the tunnel can't be made", async () => {
    const { api } = fakeApi({
      tunnel: vi.fn(async () => {
        throw "studio.example.com already points somewhere else. Pick another name.";
      }),
    });
    const { root } = await render(api);
    fill(root, { cloudflare: true });
    $<HTMLInputElement>(root, "[name=cfToken]").value = "cf-token";
    $<HTMLButtonElement>(root, ".find-domains").click();
    await vi.waitFor(() =>
      expect($<HTMLSelectElement>(root, "[name=domain]").disabled).toBe(false),
    );
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() =>
      expect($(root, ".settings .error").textContent).toContain("already points somewhere else"),
    );
    expect(api.save).not.toHaveBeenCalled();
    expect($<HTMLButtonElement>(root, ".settings button[type=submit]").disabled).toBe(false);
  });

  test("shows why the domains couldn't be found", async () => {
    const { api } = fakeApi({
      domains: vi.fn(async () => {
        throw "Cloudflare didn't allow that with this token.";
      }),
    });
    const { root } = await render(api);
    $<HTMLButtonElement>(root, ".find-domains").click();
    await vi.waitFor(() =>
      expect($(root, ".settings .error").textContent).toContain("didn't allow that"),
    );
  });

  test("starts a tunnel made before again without a new token", async () => {
    const saved: StackSaved = {
      ...NOTHING,
      saved: true,
      addresses: MADE,
      tunnel: { domain: DOMAIN, name: "studio", tunnel: "t1" },
      usesTunnel: true,
    };
    const { api } = fakeApi({ saved: async () => saved });
    const { root } = await render(api);
    expect($<HTMLInputElement>(root, "[name=way][value=cloudflare]").checked).toBe(true);
    expect($<HTMLSelectElement>(root, "[name=domain]").value).toBe("zone1");
    expect($<HTMLInputElement>(root, "[name=tunnelName]").value).toBe("studio");
    expect($<HTMLInputElement>(root, "[name=dashboard]").value).toBe("");
    fill(root, { cloudflare: true });
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledWith(MADE.dashboard));
    expect(api.tunnel).not.toHaveBeenCalled();
    expect(api.save).toHaveBeenCalledWith(
      expect.objectContaining({ addresses: MADE, tunnel: true }),
    );
  });
});

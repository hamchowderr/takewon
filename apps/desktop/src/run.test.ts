import { afterEach, describe, expect, test, vi } from "vitest";

import { startConnect } from "./connect";
import { NAME } from "./product";
import {
  startRun,
  STEPS,
  type Check,
  type Domain,
  type RunApi,
  type StackSaved,
  type Step,
  whenBackedUp,
} from "./run";

const READY: Check = {
  ready: true,
  items: [
    { id: "cores", status: "ok", title: "8 processor cores", detail: "Enough." },
    { id: "docker", status: "ok", title: "Docker 29.1.0 with Compose 2.40.0", detail: "Running." },
  ],
};
const NO_DOCKER: Check = {
  ready: false,
  items: [
    { id: "cores", status: "warn", title: "2 processor cores", detail: "Slow." },
    { id: "docker", status: "fail", title: "Docker isn't running", detail: "Open Docker Desktop." },
  ],
};
const NOTHING: StackSaved = {
  saved: false,
  addresses: { dashboard: "", api: "", site: "", agent: "", toolkit: "" },
  hasAdminKey: false,
  lastBackup: null,
  backups: [],
  backupsFolder: "/Users/me/Documents/Backups",
  tunnel: null,
  usesTunnel: false,
  gateway: null,
  storage: { endpoint: "", bucket: "", accessKey: "", secretKey: "", region: "", publicUrl: "" },
  hasStorageKeys: false,
};
const BUCKET: Record<string, string> = {
  endpoint: "https://acct.r2.cloudflarestorage.com",
  bucket: "videos",
  accessKey: "access",
  secretKey: "secret",
};
const DOMAIN: Domain = { id: "zone1", name: "example.com", account: "acct1" };
const MADE = {
  dashboard: "https://studio.example.com",
  api: "https://studio-api.example.com",
  site: "https://studio-actions.example.com",
  agent: "https://studio-agent.example.com",
  toolkit: "https://studio-toolkit.example.com",
};

function fakeApi(over: Partial<RunApi> = {}) {
  const ran: Step[] = [];
  const api: RunApi = {
    check: vi.fn(async () => READY),
    saved: vi.fn(async () => NOTHING),
    save: vi.fn(async () => {}),
    domains: vi.fn(async () => [DOMAIN, { id: "zone2", name: "other.org", account: "acct1" }]),
    tunnel: vi.fn(async () => MADE),
    backUp: vi.fn(async () => "/Users/me/Documents/Backups/2026-11-22 0518"),
    restore: vi.fn(async () => "/Users/me/Documents/Backups/2026-11-22 0600"),
    step: vi.fn(async (step: Step) => {
      ran.push(step);
    }),
    open: vi.fn(async () => {}),
    connectCloudflare: vi.fn(async () => {}),
    cloudflareBuckets: vi.fn(async (): Promise<string[]> => []),
    cloudflareBucket: vi.fn(async (name: string, existing: string) => ({
      endpoint: "https://acct.r2.cloudflarestorage.com",
      bucket: existing || `${name || "takewon"}-videos`,
      accessKey: "token-id",
      secretKey: "hashed",
      region: "",
      publicUrl: "",
    })),
    ...over,
  };
  return { api, ran };
}

async function render(api: RunApi, back = vi.fn()) {
  const root = document.createElement("main");
  document.body.append(root);
  await startRun(root, api, { back });
  return { root, back };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const $ = <T extends Element>(root: Element, selector: string) => root.querySelector<T>(selector)!;

/** The bucket, the model key, and (unless `cloudflare`) addresses of the person's own. */
function fill(root: Element, { cloudflare = false } = {}) {
  if (!cloudflare) choose(root, "own");
  const values: Record<string, string> = { ...BUCKET, modelKey: "sk-or-key" };
  if (!cloudflare) Object.assign(values, OWN);
  for (const [name, value] of Object.entries(values)) {
    $<HTMLInputElement>(root, `[name=${name}]`).value = value;
  }
  goTo(root, "addresses");
}

/** Presses Next until a step shows, as a person would. */
function goTo(root: Element, step: "check" | "storage" | "model" | "addresses") {
  for (let tries = 0; tries < 4 && $<HTMLElement>(root, `[data-step=${step}]`).hidden; tries++) {
    $<HTMLFormElement>(root, ".settings").requestSubmit();
  }
}

function choose(root: Element, way: "own" | "cloudflare") {
  const radio = $<HTMLInputElement>(root, `[name=way][value=${way}]`);
  radio.checked = true;
  radio.dispatchEvent(new Event("change"));
}

const OWN: Record<string, string> = {
  dashboard: "https://app.example.com",
  api: "https://api.example.com",
  site: "https://site.example.com",
  agent: "https://agent.example.com",
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the setup's layout", () => {
  test("lists its steps beside the form, one on screen at a time", async () => {
    const { root } = await render(fakeApi().api);
    const parts = [...root.querySelectorAll<HTMLElement>(".parts [data-part]")];
    expect(parts.map((part) => part.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "1This computer",
      "2Storage",
      "3AI model",
      "4Addresses",
    ]);
    for (const part of parts) {
      expect(root.querySelector(`#part-${part.dataset.part}`)).not.toBeNull();
    }
    const showing = () =>
      [...root.querySelectorAll<HTMLElement>(".settings .step")]
        .filter((step) => !step.hidden)
        .map((step) => step.dataset.step);
    const current = () => $<HTMLElement>(root, ".part[aria-current=step]").closest("li")!;
    expect(showing()).toEqual(["check"]);
    expect(current().dataset.part).toBe("check");
    expect($<HTMLButtonElement>(root, ".step-back").hidden).toBe(true);
    expect($(root, ".settings button[type=submit]").textContent).toBe("Next");
    // Steps not reached yet can't be skipped to.
    expect($<HTMLButtonElement>(root, "[data-part=addresses] button").disabled).toBe(true);

    goTo(root, "storage");
    expect(showing()).toEqual(["storage"]);
    expect($(root, "[data-step=storage] .step-count").textContent).toBe("Step 2 of 4");
    for (const [name, value] of Object.entries(BUCKET)) {
      $<HTMLInputElement>(root, `[name=${name}]`).value = value;
    }
    goTo(root, "model");
    expect(showing()).toEqual(["model"]);
    expect(current().dataset.part).toBe("model");
    expect($<HTMLButtonElement>(root, ".step-back").hidden).toBe(false);

    $<HTMLInputElement>(root, "[name=modelKey]").value = "sk-or-key";
    goTo(root, "addresses");
    expect(showing()).toEqual(["addresses"]);
    expect($<HTMLElement>(root, "[data-part=model]").dataset.state).toBe("done");
    expect($(root, ".settings button[type=submit]").textContent).toBe("Save and start");

    $<HTMLButtonElement>(root, ".step-back").click();
    expect(showing()).toEqual(["model"]);
    $<HTMLButtonElement>(root, "[data-part=addresses] button").click();
    expect(showing()).toEqual(["addresses"]);
    $<HTMLButtonElement>(root, "[data-part=check] button").click();
    expect(showing()).toEqual(["check"]);
  });

  test("goes on from the model only with its key", async () => {
    const { root } = await render(fakeApi().api);
    for (const [name, value] of Object.entries(BUCKET)) {
      $<HTMLInputElement>(root, `[name=${name}]`).value = value;
    }
    goTo(root, "model");
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    expect($(root, ".settings .error").textContent).toBe("Enter the OpenRouter key.");
    expect($<HTMLElement>(root, "[data-step=model]").hidden).toBe(false);
    expect($<HTMLButtonElement>(root, "[data-part=addresses] button").disabled).toBe(true);
  });

  test("marks the computer check done, or blocked when something is missing", async () => {
    const ready = await render(fakeApi().api);
    expect($<HTMLElement>(ready.root, "[data-part=check]").dataset.state).toBe("done");
    document.body.innerHTML = "";
    const blocked = await render(fakeApi({ check: vi.fn(async () => NO_DOCKER) }).api);
    expect($<HTMLElement>(blocked.root, "[data-part=check]").dataset.state).toBe("blocked");
  });

  test("asks for the bucket the toolkit keeps videos in, and sends it", async () => {
    const { api } = fakeApi();
    const { root } = await render(api);
    goTo(root, "storage");
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    expect($(root, ".settings .error").textContent).toBe("Enter the bucket endpoint.");
    $<HTMLInputElement>(root, "[name=endpoint]").value = BUCKET.endpoint;
    $<HTMLInputElement>(root, "[name=bucket]").value = BUCKET.bucket;
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    expect($(root, ".settings .error").textContent).toBe("Enter the access key.");
    expect($<HTMLElement>(root, "[data-step=storage]").hidden).toBe(false);
    expect($<HTMLInputElement>(root, "[name=secretKey]").type).toBe("password");
    expect($<HTMLElement>(root, ".keys-kept").hidden).toBe(true);

    fill(root);
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() => expect(api.save).toHaveBeenCalled());
    expect(vi.mocked(api.save).mock.calls[0][0].storage).toEqual({
      ...BUCKET,
      region: "",
      publicUrl: "",
    });
  });

  test("puts the save button after every section", async () => {
    const { root } = await render(fakeApi().api);
    const form = $<HTMLFormElement>(root, ".settings");
    expect(form.lastElementChild?.querySelector("button[type=submit]")).not.toBeNull();
  });
});

describe("running it on this computer", () => {
  test("is offered from the Connect screen", async () => {
    const root = document.createElement("main");
    document.body.append(root);
    const onRun = vi.fn();
    await startConnect(
      root,
      { saved: async () => [], open: async () => {}, forget: async () => [] },
      { reopenLast: false, onRun },
    );
    const offer = $<HTMLElement>(root, ".run-here");
    expect(offer.hidden).toBe(false);
    $<HTMLButtonElement>(root, ".run-here-button").click();
    expect(onRun).toHaveBeenCalled();
  });

  test("says what it needs and never promises it runs without a computer that stays on", async () => {
    const { root } = await render(fakeApi().api);
    expect($(root, "h1").textContent).toBe(`Run ${NAME} on this computer`);
    expect(root.textContent).toContain("only run while this computer is on");
    // Docker is only named where the computer check needs it.
    expect($(root, ".lead").textContent).not.toMatch(/docker/i);
    expect(root.textContent).not.toMatch(/no server required/i);
  });

  test("shows the computer check while it looks", async () => {
    let answer: (check: Check) => void = () => {};
    const check = vi.fn(() => new Promise<Check>((resolve) => (answer = resolve)));
    const root = document.createElement("main");
    document.body.append(root);
    const started = startRun(root, fakeApi({ check }).api, { back: vi.fn() });
    await vi.waitFor(() => expect(check).toHaveBeenCalled());
    expect($<HTMLFormElement>(root, ".settings").hidden).toBe(false);
    expect($(root, ".check .items").textContent).toContain("Looking");
    answer(READY);
    await started;
    expect($(root, ".check .items").textContent).toContain("8 processor cores");
  });

  test("shows what is missing and holds the settings back until it's fixed", async () => {
    const check = vi.fn(async () => NO_DOCKER);
    const { root } = await render(fakeApi({ check }).api);
    expect($(root, "[data-id=docker]").textContent).toContain("Open Docker Desktop.");
    expect($(root, "[data-id=docker]").className).toContain("fail");
    const next = $<HTMLButtonElement>(root, ".settings button[type=submit]");
    expect(next.disabled).toBe(true);
    expect($<HTMLButtonElement>(root, "[data-part=model] button").disabled).toBe(true);

    check.mockResolvedValue(READY);
    $<HTMLButtonElement>(root, ".check-again").click();
    await flush();
    expect(next.disabled).toBe(false);
    next.click();
    expect($<HTMLElement>(root, "[data-step=storage]").hidden).toBe(false);
  });

  test("asks for each setting it lacks", async () => {
    const { api } = fakeApi();
    const { root } = await render(api);
    fill(root);
    $<HTMLInputElement>(root, "[name=modelKey]").value = " ";
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await flush();
    expect($(root, ".settings .error").textContent).toBe("Enter the OpenRouter key.");
    expect($<HTMLElement>(root, "[data-step=model]").hidden).toBe(false);
    expect(document.activeElement).toBe($(root, "[name=modelKey]"));
    $<HTMLInputElement>(root, "[name=modelKey]").value = "sk-or-key";
    $<HTMLInputElement>(root, "[name=agent]").value = "";
    goTo(root, "addresses");
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await flush();
    expect($(root, ".settings .error").textContent).toBe("Enter the agent server's address.");
    expect(api.save).not.toHaveBeenCalled();
  });

  test("asks which AI gateway, and names the key it needs", async () => {
    const { api } = fakeApi();
    const { root } = await render(api);
    const select = $<HTMLSelectElement>(root, "[name=gateway]");
    expect([...select.options].map((option) => option.textContent)).toEqual([
      "OpenRouter",
      "Vercel AI Gateway",
      "Mastra Gateway",
      "Requesty",
      "Merge Gateway",
      "Netlify AI Gateway",
      "Neon AI Gateway",
    ]);
    expect(select.value).toBe("openrouter");
    expect($(root, ".model-key span").textContent).toBe("OpenRouter key");
    expect($<HTMLAnchorElement>(root, ".model-key a").href).toBe("https://openrouter.ai/keys");
    expect($<HTMLElement>(root, ".netlify-site").hidden).toBe(true);

    select.value = "vercel";
    select.dispatchEvent(new Event("change"));
    expect($(root, ".model-key span").textContent).toBe("Vercel AI Gateway key");
    fill(root);
    $<HTMLInputElement>(root, "[name=modelKey]").value = "";
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await flush();
    expect($(root, ".settings .error").textContent).toBe("Enter the Vercel AI Gateway key.");

    $<HTMLInputElement>(root, "[name=modelKey]").value = "vck-key";
    goTo(root, "addresses");
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() =>
      expect(api.save).toHaveBeenCalledWith(
        expect.objectContaining({ gateway: "vercel", modelKey: "vck-key" }),
      ),
    );
  });

  test("asks for Netlify's site as well as its token", async () => {
    const { api } = fakeApi();
    const { root } = await render(api);
    const select = $<HTMLSelectElement>(root, "[name=gateway]");
    select.value = "netlify";
    select.dispatchEvent(new Event("change"));
    expect($<HTMLElement>(root, ".netlify-site").hidden).toBe(false);
    fill(root);
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await flush();
    expect($(root, ".settings .error").textContent).toBe("Enter the Netlify site ID.");
    expect(api.save).not.toHaveBeenCalled();
  });

  test("shows the gateway a saved copy uses", async () => {
    const { api } = fakeApi({
      saved: vi.fn(async () => ({
        ...NOTHING,
        saved: true,
        gateway: "requesty" as const,
      })),
    });
    const { root } = await render(api);
    expect($<HTMLSelectElement>(root, "[name=gateway]").value).toBe("requesty");
    expect($(root, ".model-key span").textContent).toBe("Requesty key");
  });

  test("saves, starts each piece in order, then opens the dashboard", async () => {
    const { api, ran } = fakeApi();
    const { root } = await render(api);
    fill(root);
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledWith("https://app.example.com"));
    expect(api.save).toHaveBeenCalledWith(
      expect.objectContaining({
        gateway: "openrouter",
        modelKey: "sk-or-key",
        addresses: expect.objectContaining({ agent: "https://agent.example.com" }),
        tunnel: false,
      }),
    );
    expect(ran).toEqual(STEPS.map(({ step }) => step));
    expect([...root.querySelectorAll(".steps li.done")]).toHaveLength(STEPS.length);
    expect($(root, ".start .awake").textContent).toContain("keeps this computer awake");
    expect($(root, ".start .awake").textContent).toContain("lid closed still sleeps");
  });

  test("a step that fails says why, and trying again goes on", async () => {
    let failing = true;
    const { api, ran } = fakeApi({
      step: vi.fn(async (step: Step) => {
        ran.push(step);
        if (step === "start" && failing) throw "Docker stopped with: port 3000 is already in use";
      }),
    });
    const { root } = await render(api);
    fill(root);
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() =>
      expect($(root, ".start-error").textContent).toContain("port 3000 is already in use"),
    );
    expect($(root, "[data-step=start]").className).toBe("failed");
    expect(api.open).not.toHaveBeenCalled();

    failing = false;
    $<HTMLButtonElement>(root, ".try-again").click();
    await vi.waitFor(() => expect(api.open).toHaveBeenCalled());
  });

  test("fills in what was saved before, but never the keys", async () => {
    const saved: StackSaved = {
      saved: true,
      addresses: {
        dashboard: "https://app.example.com",
        api: "https://api.example.com",
        site: "https://site.example.com",
        agent: "https://agent.example.com",
        toolkit: "https://toolkit.example.com",
      },
      hasAdminKey: false,
      lastBackup: null,
      backups: [],
      backupsFolder: "",
      tunnel: null,
      usesTunnel: false,
      gateway: "openrouter",
      storage: { ...NOTHING.storage, endpoint: BUCKET.endpoint, bucket: "videos", region: "auto" },
      hasStorageKeys: true,
    };
    const { api } = fakeApi({ saved: async () => saved });
    const { root } = await render(api);
    expect($<HTMLInputElement>(root, "[name=way][value=own]").checked).toBe(true);
    expect($<HTMLElement>(root, ".own").hidden).toBe(false);
    expect($<HTMLInputElement>(root, "[name=agent]").value).toBe("https://agent.example.com");
    expect($<HTMLInputElement>(root, "[name=modelKey]").value).toBe("");
    expect($<HTMLInputElement>(root, "[name=bucket]").value).toBe("videos");
    expect($<HTMLInputElement>(root, "[name=secretKey]").value).toBe("");
    // The keys are saved, so they can stay empty.
    expect($<HTMLElement>(root, ".keys-kept").hidden).toBe(false);
    $<HTMLInputElement>(root, "[name=modelKey]").value = "sk-or-key";
    goTo(root, "addresses");
    $<HTMLFormElement>(root, ".settings").requestSubmit();
    await vi.waitFor(() => expect(api.save).toHaveBeenCalled());
    expect(vi.mocked(api.save).mock.calls[0][0].storage.secretKey).toBe("");
  });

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

  test("a copy running here offers opening, updating and backing up, its settings on asking", async () => {
    const saved: StackSaved = {
      ...NOTHING,
      saved: true,
      addresses: MADE,
      hasAdminKey: true,
      lastBackup: "2026-11-21 0300",
      tunnel: { domain: DOMAIN, name: "studio", tunnel: "t1" },
      usesTunnel: true,
    };
    const { api, ran } = fakeApi({ saved: async () => saved });
    const { root } = await render(api);
    expect($<HTMLElement>(root, ".here").hidden).toBe(false);
    expect($<HTMLFormElement>(root, ".settings").hidden).toBe(true);
    const status = $(root, ".here-status").textContent!;
    expect(status).toContain(`runs here at ${MADE.dashboard}`);
    expect(status).toContain("/Users/me/Documents/Backups");
    expect(status).not.toContain("none yet");

    $<HTMLButtonElement>(root, ".open-here").click();
    expect(api.open).toHaveBeenCalledWith(MADE.dashboard);

    $<HTMLButtonElement>(root, ".back-up").click();
    await vi.waitFor(() =>
      expect($(root, ".backup-result").textContent).toBe(
        "Backed up to /Users/me/Documents/Backups/2026-11-22 0518.",
      ),
    );

    $<HTMLButtonElement>(root, ".change").click();
    await vi.waitFor(() => expect($<HTMLFormElement>(root, ".settings").hidden).toBe(false));

    $<HTMLButtonElement>(root, ".update").click();
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledTimes(2));
    expect(api.save).not.toHaveBeenCalled();
    expect(ran).toEqual(STEPS.map(({ step }) => step));
  });

  test("says why a backup failed", async () => {
    const { api } = fakeApi({
      saved: async () => ({ ...NOTHING, saved: true, addresses: MADE, hasAdminKey: true }),
      backUp: vi.fn(async () => {
        throw "The backup stopped with: Docker isn't running";
      }),
    });
    const { root } = await render(api);
    expect($(root, ".here-status").textContent).toContain("Last backup: none yet.");
    $<HTMLButtonElement>(root, ".back-up").click();
    await vi.waitFor(() =>
      expect($(root, ".backup-result").textContent).toContain("Docker isn't running"),
    );
    expect($(root, ".backup-result").className).toContain("error");
  });

  test("brings a backup back only after saying what it replaces", async () => {
    const backups = ["2026-11-21 0300", "2026-11-20 0300"];
    const saved: StackSaved = {
      ...NOTHING,
      saved: true,
      addresses: MADE,
      hasAdminKey: true,
      lastBackup: backups[0]!,
      backups,
    };
    const { api } = fakeApi({ saved: vi.fn(async () => saved) });
    const { root } = await render(api);
    expect($<HTMLElement>(root, ".restore").hidden).toBe(false);
    const options = [...root.querySelectorAll<HTMLOptionElement>("#restore-from option")];
    expect(options.map((option) => option.value)).toEqual(backups);
    expect(options[1]!.textContent).toBe(whenBackedUp("2026-11-20 0300"));

    $<HTMLSelectElement>(root, "#restore-from").value = "2026-11-20 0300";
    $<HTMLButtonElement>(root, ".restore-ask").click();
    expect(api.restore).not.toHaveBeenCalled();
    expect($<HTMLElement>(root, ".restore-confirm").hidden).toBe(false);
    const what = $(root, ".restore-what").textContent!;
    expect(what).toContain(whenBackedUp("2026-11-20 0300"));
    expect(what).toContain("backed up first");
    expect(what).toContain("Videos in your storage stay as they are");

    $<HTMLButtonElement>(root, ".restore-cancel").click();
    expect($<HTMLElement>(root, ".restore-confirm").hidden).toBe(true);
    expect(api.restore).not.toHaveBeenCalled();

    $<HTMLButtonElement>(root, ".restore-ask").click();
    $<HTMLButtonElement>(root, ".restore-go").click();
    expect($<HTMLButtonElement>(root, ".back-up").disabled).toBe(true);
    await vi.waitFor(() =>
      expect($(root, ".restore-result").textContent).toContain(
        "What was there before is backed up in /Users/me/Documents/Backups/2026-11-22 0600.",
      ),
    );
    expect(api.restore).toHaveBeenCalledWith("2026-11-20 0300");
    expect($<HTMLButtonElement>(root, ".back-up").disabled).toBe(false);
  });

  test("offers nothing to bring back before the first backup, and says why one failed", async () => {
    const none = await render(
      fakeApi({
        saved: async () => ({ ...NOTHING, saved: true, addresses: MADE, hasAdminKey: true }),
      }).api,
    );
    expect($<HTMLElement>(none.root, ".restore").hidden).toBe(true);
    none.root.remove();

    const { api } = fakeApi({
      saved: async () => ({
        ...NOTHING,
        saved: true,
        addresses: MADE,
        hasAdminKey: true,
        backups: ["2026-11-21 0300"],
      }),
      restore: vi.fn(async () => {
        throw "Bringing it back stopped with: no space left on device";
      }),
    });
    const { root } = await render(api);
    $<HTMLButtonElement>(root, ".restore-ask").click();
    $<HTMLButtonElement>(root, ".restore-go").click();
    await vi.waitFor(() =>
      expect($(root, ".restore-result").textContent).toContain("no space left on device"),
    );
    expect($(root, ".restore-result").className).toContain("error");
    expect($<HTMLButtonElement>(root, ".restore-ask").disabled).toBe(false);
  });

  test("shows a backup's time in the person's own time", () => {
    const shown = whenBackedUp("2026-11-22 0518");
    expect(shown).toBe(
      new Date("2026-11-22T05:18:00Z").toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
    expect(whenBackedUp("odd")).toBe("odd");
  });

  test("goes back to Connect", async () => {
    const { root, back } = await render(fakeApi().api);
    $<HTMLButtonElement>(root, ".back").click();
    expect(back).toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, test, vi } from "vitest";
import { startConnect } from "./connect";
import { NAME } from "./product";
import { startRun } from "./run";
import { type Check, type StackSaved, type Step, STEPS } from "./run-api";
import {
  READY,
  NO_DOCKER,
  NOTHING,
  BUCKET,
  fakeApi,
  render,
  flush,
  $,
  fill,
  goTo,
} from "./run-test-helpers";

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
});

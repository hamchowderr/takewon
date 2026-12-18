import { NAME } from "./product";
import {
  type Domain,
  type Gateway,
  GATEWAYS,
  type RunApi,
  type Settings,
  type StackSaved,
  STEPS,
} from "./run-api";
import { html, keyHint, PARTS, runPage } from "./run-page";

function message(error: unknown): string {
  if (typeof error === "string" && error) return error;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

/** The name the addresses start with unless the person picks another. */
const DEFAULT_NAME = NAME.toLowerCase().replace(/[^a-z0-9-]/g, "") || "studio";

const MARKS = { ok: "✓", warn: "!", fail: "✕" } as const;

/** A backup's folder name (its time in UTC) in the person's own time. */
export function whenBackedUp(name: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})$/.exec(name);
  if (!match) return name;
  const time = new Date(`${match[1]}T${match[2]}:${match[3]}:00Z`);
  return time.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * Runs the whole of the product on this computer (in Docker, behind the scenes): checks the machine, takes
 * the bucket, the model key and the addresses, then starts everything and opens it.
 */
export async function startRun(
  root: HTMLElement,
  api: RunApi,
  { back }: { back: () => void },
): Promise<void> {
  document.title = NAME;
  root.innerHTML = runPage();

  const items = root.querySelector<HTMLElement>(".items")!;
  const checkAgain = root.querySelector<HTMLButtonElement>(".check-again")!;
  const here = root.querySelector<HTMLElement>(".here")!;
  const backUp = root.querySelector<HTMLButtonElement>(".back-up")!;
  const backupResult = root.querySelector<HTMLElement>(".backup-result")!;
  const restore = root.querySelector<HTMLElement>(".restore")!;
  const restoreFrom = root.querySelector<HTMLSelectElement>("#restore-from")!;
  const restoreAsk = root.querySelector<HTMLButtonElement>(".restore-ask")!;
  const restoreConfirm = root.querySelector<HTMLElement>(".restore-confirm")!;
  const restoreGo = root.querySelector<HTMLButtonElement>(".restore-go")!;
  const restoreResult = root.querySelector<HTMLElement>(".restore-result")!;
  // A copy already running here shows what can be done with it; its settings only on asking.
  let wantForm = true;
  const form = root.querySelector<HTMLFormElement>(".settings")!;
  const formError = form.querySelector<HTMLElement>(".error")!;
  const save = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const start = root.querySelector<HTMLElement>(".start")!;
  const steps = root.querySelector<HTMLElement>(".steps")!;
  const startError = root.querySelector<HTMLElement>(".start-error")!;
  const tryAgain = root.querySelector<HTMLButtonElement>(".try-again")!;
  root.querySelector<HTMLButtonElement>(".back")!.addEventListener("click", back);
  const checkPart = root.querySelector<HTMLElement>("[data-part=check]")!;
  const ORDER = PARTS.map(({ id }) => id);
  type StepId = (typeof ORDER)[number];
  /** The step on screen, and the furthest one reached; earlier steps stay one click away. */
  let step: StepId = "check";
  let reached = 0;
  let ready = false;
  const stepBack = root.querySelector<HTMLButtonElement>(".step-back")!;
  function show(next: StepId) {
    step = next;
    const at = ORDER.indexOf(next);
    reached = Math.max(reached, at);
    for (const section of root.querySelectorAll<HTMLElement>(".settings .step")) {
      section.hidden = section.dataset.step !== next;
      section.querySelector(".step-count")!.textContent = `Step ${at + 1} of ${ORDER.length}`;
    }
    for (const part of root.querySelectorAll<HTMLElement>("[data-part]")) {
      const index = ORDER.indexOf(part.dataset.part as StepId);
      const button = part.querySelector("button")!;
      button.disabled = index > reached;
      if (index === at) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
      if (part.dataset.part !== "check") {
        part.dataset.state = index === at ? "current" : index < reached ? "done" : "";
      }
    }
    stepBack.hidden = at === 0;
    save.textContent = at === ORDER.length - 1 ? "Save and start" : "Next";
    save.disabled = next === "check" && !ready;
    showError(formError, null);
  }
  for (const part of root.querySelectorAll<HTMLElement>("[data-part]")) {
    part.querySelector("button")!.addEventListener("click", () => {
      show(part.dataset.part as StepId);
    });
  }
  stepBack.addEventListener("click", () => show(ORDER[Math.max(0, ORDER.indexOf(step) - 1)]!));

  const input = (name: string) => form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  const cloudflare = form.querySelector<HTMLElement>(".cloudflare")!;
  const own = form.querySelector<HTMLElement>(".own")!;
  const findDomains = form.querySelector<HTMLButtonElement>(".find-domains")!;
  const domainSelect = form.querySelector<HTMLSelectElement>("[name=domain]")!;
  const preview = form.querySelector<HTMLElement>(".preview")!;
  let domains: Domain[] = [];
  let saved: StackSaved | null = null;
  let dashboard = "";

  const way = () =>
    form.querySelector<HTMLInputElement>("[name=way]:checked")?.value === "own"
      ? "own"
      : "cloudflare";
  function showWay() {
    cloudflare.hidden = way() !== "cloudflare";
    own.hidden = way() !== "own";
  }
  const chosenDomain = () => domains.find((domain) => domain.id === domainSelect.value);
  function showPreview() {
    const name = input("tunnelName").value.trim().toLowerCase();
    const domain = chosenDomain();
    preview.textContent =
      name && domain
        ? `${name}.${domain.name} for the dashboard, and ${name}-api, ${name}-actions, ${name}-agent and ${name}-toolkit for the rest.`
        : "";
  }
  function listDomains(list: Domain[], pick?: string) {
    domains = list;
    domainSelect.replaceChildren(
      ...list.map((domain) =>
        Object.assign(document.createElement("option"), {
          value: domain.id,
          textContent: domain.name,
        }),
      ),
    );
    domainSelect.disabled = false;
    if (pick) domainSelect.value = pick;
    showPreview();
  }
  const showError = (where: HTMLElement, text: string | null) => {
    where.textContent = text ?? "";
    where.hidden = !text;
  };

  async function check() {
    checkAgain.disabled = true;
    items.replaceChildren(Object.assign(document.createElement("li"), { textContent: "Looking…" }));
    try {
      const result = await api.check();
      items.replaceChildren(
        ...result.items.map((item) => {
          const row = document.createElement("li");
          row.className = `item ${item.status}`;
          row.dataset.id = item.id;
          row.innerHTML = html`<span class="mark" aria-hidden="true">${MARKS[item.status]}</span>
            <span><strong></strong><br /><span class="detail"></span></span>`;
          row.querySelector("strong")!.textContent = item.title;
          row.querySelector(".detail")!.textContent = item.detail;
          return row;
        }),
      );
      ready = result.ready;
      form.hidden = !wantForm;
      checkPart.dataset.state = result.ready ? "done" : "blocked";
      if (step === "check") save.disabled = !ready;
    } catch (problem) {
      items.replaceChildren(
        Object.assign(document.createElement("li"), {
          className: "item fail",
          textContent: message(problem),
        }),
      );
      ready = false;
      checkPart.dataset.state = "blocked";
      form.hidden = !wantForm;
      if (step === "check") save.disabled = true;
    } finally {
      checkAgain.disabled = false;
    }
  }

  const gatewaySelect = form.querySelector<HTMLSelectElement>("[name=gateway]")!;
  const gateway = () => gatewaySelect.value as Gateway;
  /** Names the key the chosen gateway needs, and asks for Netlify's site. */
  function showGateway() {
    const keyField = form.querySelector(".model-key")!;
    keyField.querySelector("span")!.textContent = GATEWAYS[gateway()].key;
    keyField.querySelector("small")!.innerHTML = keyHint(gateway());
    form.querySelector<HTMLElement>(".netlify-site")!.hidden = gateway() !== "netlify";
  }
  gatewaySelect.addEventListener("change", showGateway);

  function settings(): Settings {
    const value = (name: string) => input(name).value.trim();
    return {
      gateway: gateway(),
      modelKey: value("modelKey"),
      siteId: value("siteId"),
      addresses: {
        dashboard: value("dashboard"),
        api: value("api"),
        site: value("site"),
        agent: value("agent"),
        toolkit: "",
      },
      storage: {
        endpoint: value("endpoint"),
        bucket: value("bucket"),
        accessKey: value("accessKey"),
        secretKey: value("secretKey"),
        region: value("region"),
        publicUrl: value("publicUrl"),
      },
      tunnel: way() === "cloudflare",
    };
  }

  /** The addresses for the way chosen, making the tunnel when it's needed. */
  async function addresses(typed: Settings): Promise<Settings["addresses"] | null> {
    if (way() === "own") {
      const missing = (
        [
          ["dashboard", "the dashboard's address"],
          ["api", "the Convex API address"],
          ["site", "the Convex HTTP actions address"],
          ["agent", "the agent server's address"],
        ] as const
      ).find(([name]) => !input(name).value.trim());
      if (missing) {
        showError(formError, `Enter ${missing[1]}.`);
        input(missing[0]).focus();
        return null;
      }
      return typed.addresses;
    }
    const token = input("cfToken").value.trim();
    const name = input("tunnelName").value.trim();
    const domain = chosenDomain();
    // Made before and unchanged: no token needed to start it again.
    if (
      !token &&
      saved?.usesTunnel &&
      saved.tunnel &&
      domain?.id === saved.tunnel.domain.id &&
      name.toLowerCase() === saved.tunnel.name
    ) {
      return saved.addresses;
    }
    if (!token && !cloudflareConnected) {
      showError(
        formError,
        "Connect Cloudflare on the Storage step, or enter your Cloudflare token.",
      );
      input("cfToken").focus();
      return null;
    }
    if (!domain) {
      showError(formError, "Find your domains and pick one.");
      findDomains.focus();
      return null;
    }
    if (!name) {
      showError(formError, `Enter a name for the addresses, such as ${DEFAULT_NAME}.`);
      input("tunnelName").focus();
      return null;
    }
    save.textContent = "Making the addresses…";
    try {
      return await api.tunnel(token, domain, name);
    } finally {
      save.textContent = "Save and start";
    }
  }

  async function run() {
    start.hidden = false;
    tryAgain.hidden = true;
    showError(startError, null);
    steps.replaceChildren(
      ...STEPS.map(({ step, label }) => {
        const row = document.createElement("li");
        row.dataset.step = step;
        row.textContent = label;
        return row;
      }),
    );
    for (const { step } of STEPS) {
      const row = steps.querySelector<HTMLElement>(`[data-step=${step}]`)!;
      row.className = "doing";
      row.setAttribute("aria-current", "step");
      try {
        await api.step(step);
      } catch (problem) {
        row.className = "failed";
        showError(startError, message(problem));
        tryAgain.hidden = false;
        return;
      }
      row.className = "done";
      row.removeAttribute("aria-current");
    }
    await api.open(dashboard);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError(formError, null);
    if (step === "check") {
      if (ready) show("storage");
      return;
    }
    const typed = settings();
    const keysKept = Boolean(saved?.hasStorageKeys);
    const missingStorage = (
      [
        ["endpoint", "the bucket endpoint"],
        ["bucket", "the bucket name"],
        ...(keysKept
          ? []
          : ([
              ["accessKey", "the access key"],
              ["secretKey", "the secret key"],
            ] as const)),
      ] as const
    ).find(([name]) => !input(name).value.trim());
    if (missingStorage) {
      if (step !== "storage") show("storage");
      showError(formError, `Enter ${missingStorage[1]}.`);
      input(missingStorage[0]).focus();
      return;
    }
    if (step === "storage") {
      show("model");
      return;
    }
    const missing = (
      [
        ["modelKey", `the ${GATEWAYS[typed.gateway].key}`],
        ...(typed.gateway === "netlify" ? ([["siteId", "the Netlify site ID"]] as const) : []),
      ] as const
    ).find(([name]) => !input(name).value.trim());
    if (missing) {
      const at = input(missing[0]).closest<HTMLElement>(".step")!.dataset.step as StepId;
      if (at !== step) show(at);
      showError(formError, `Enter ${missing[1]}.`);
      input(missing[0]).focus();
      return;
    }
    if (step === "model") {
      show("addresses");
      return;
    }
    save.disabled = true;
    try {
      const made = await addresses(typed);
      if (!made) {
        save.disabled = false;
        return;
      }
      await api.save({ ...typed, addresses: made });
      dashboard = made.dashboard;
    } catch (problem) {
      showError(formError, message(problem));
      save.disabled = false;
      return;
    }
    form.hidden = true;
    await run();
  });

  // "Connect Cloudflare": sign in, pick one of the person's buckets or make one, then
  // make its keys and fill in the fields.
  let cloudflareConnected = false;
  const connectButton = form.querySelector<HTMLButtonElement>(".connect-cloudflare .cf-connect")!;
  const cfStatus = form.querySelector<HTMLElement>(".cf-status")!;
  const cfPick = form.querySelector<HTMLElement>(".cf-pick")!;
  const cfBucket = form.querySelector<HTMLSelectElement>("[name=cfBucket]")!;
  const ownKeys = form.querySelector<HTMLDetailsElement>(".own-keys")!;
  connectButton.addEventListener("click", async () => {
    showError(formError, null);
    connectButton.disabled = true;
    try {
      if (!cloudflareConnected) {
        connectButton.textContent = "Waiting for Cloudflare…";
        cfStatus.textContent = "Finish in your browser: sign in and click Allow.";
        await api.connectCloudflare();
        cloudflareConnected = true;
        const theirs = await api.cloudflareBuckets();
        if (theirs.length > 0) {
          cfBucket.replaceChildren(
            ...theirs.map((name) =>
              Object.assign(document.createElement("option"), { value: name, textContent: name }),
            ),
            Object.assign(document.createElement("option"), {
              value: "",
              textContent: "Make a new bucket",
            }),
          );
          cfPick.hidden = false;
          cfStatus.textContent =
            "Connected. Pick the bucket for your videos, or make a new one. Files already in it stay as they are.";
          connectButton.textContent = "Use this bucket";
          connectButton.disabled = false;
          return;
        }
      }
      const existing = cfPick.hidden ? "" : cfBucket.value;
      connectButton.textContent = existing ? "Setting up the bucket…" : "Making the bucket…";
      const made = await api.cloudflareBucket(input("tunnelName").value.trim(), existing);
      input("endpoint").value = made.endpoint;
      input("bucket").value = made.bucket;
      input("region").value = made.region;
      input("accessKey").value = made.accessKey;
      input("secretKey").value = made.secretKey;
      cfStatus.textContent = `Connected. Your bucket ${made.bucket} and its keys are ready.`;
      connectButton.textContent = "Connected";
      connectButton.classList.replace("primary", "secondary");
      cfPick.hidden = true;
      ownKeys.open = false;
      input("cfToken").closest<HTMLElement>(".field")!.hidden = true;
    } catch (problem) {
      showError(formError, message(problem));
      cfStatus.textContent = cloudflareConnected
        ? "Cloudflare is connected, but the bucket isn't ready yet. Fix what it says, then try again."
        : "Cloudflare isn't connected. Try again, or enter the keys yourself.";
      connectButton.textContent = !cloudflareConnected
        ? "Connect Cloudflare"
        : cfPick.hidden
          ? "Make the bucket again"
          : "Use this bucket";
      connectButton.disabled = false;
    }
  });
  findDomains.addEventListener("click", async () => {
    showError(formError, null);
    findDomains.disabled = true;
    try {
      listDomains(await api.domains(input("cfToken").value.trim()));
    } catch (problem) {
      showError(formError, message(problem));
    } finally {
      findDomains.disabled = false;
    }
  });
  domainSelect.addEventListener("change", showPreview);
  input("tunnelName").addEventListener("input", showPreview);
  for (const radio of form.querySelectorAll("[name=way]")) {
    radio.addEventListener("change", showWay);
  }
  root.querySelector(".open-here")!.addEventListener("click", () => {
    if (saved) void api.open(saved.addresses.dashboard);
  });
  root.querySelector(".update")!.addEventListener("click", () => {
    if (!saved) return;
    dashboard = saved.addresses.dashboard;
    here.hidden = true;
    form.hidden = true;
    void run();
  });
  backUp.addEventListener("click", async () => {
    backUp.disabled = true;
    backUp.textContent = "Backing up…";
    backupResult.classList.remove("error");
    try {
      backupResult.textContent = `Backed up to ${await api.backUp()}.`;
    } catch (problem) {
      backupResult.textContent = message(problem);
      backupResult.classList.add("error");
    } finally {
      backUp.disabled = false;
      backUp.textContent = "Back up now";
    }
  });
  const listBackups = (names: string[]) => {
    restore.hidden = names.length === 0;
    restoreFrom.replaceChildren(
      ...names.map((name) => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = whenBackedUp(name);
        return option;
      }),
    );
  };
  restoreAsk.addEventListener("click", () => {
    const when = whenBackedUp(restoreFrom.value);
    root.querySelector(".restore-what")!.textContent =
      `Everything in ${NAME} goes back to how it was on ${when}: automations, uploads, ` +
      `sign-ins, saved keys and the agent's memory. Videos in your storage stay as they are. ` +
      `What's there now is backed up first, so you can bring it back too. ` +
      `${NAME} is unavailable for a few minutes while this runs.`;
    restoreResult.textContent = "";
    restoreConfirm.hidden = false;
    restoreAsk.disabled = true;
  });
  root.querySelector(".restore-cancel")!.addEventListener("click", () => {
    restoreConfirm.hidden = true;
    restoreAsk.disabled = false;
  });
  restoreGo.addEventListener("click", async () => {
    const name = restoreFrom.value;
    const busy = [restoreGo, restoreAsk, restoreFrom, backUp];
    for (const control of busy) control.disabled = true;
    restoreGo.textContent = "Bringing it back…";
    restoreResult.classList.remove("error");
    restoreResult.textContent = "";
    try {
      const before = await api.restore(name);
      restoreResult.textContent =
        `Brought back the backup from ${whenBackedUp(name)}. ` +
        `What was there before is backed up in ${before}.`;
      try {
        listBackups((await api.saved()).backups);
      } catch {
        // The list stays as it was; the restore itself went through.
      }
    } catch (problem) {
      restoreResult.textContent = message(problem);
      restoreResult.classList.add("error");
    } finally {
      restoreConfirm.hidden = true;
      restoreGo.textContent = "Bring it back";
      for (const control of busy) control.disabled = false;
    }
  });
  root.querySelector(".change")!.addEventListener("click", () => {
    wantForm = true;
    here.hidden = true;
    show("check");
    void check();
  });
  tryAgain.addEventListener("click", () => {
    void run();
  });
  checkAgain.addEventListener("click", () => void check());

  try {
    saved = await api.saved();
  } catch {
    saved = null;
  }
  input("tunnelName").value = saved?.tunnel?.name ?? DEFAULT_NAME;
  if (saved?.tunnel) listDomains([saved.tunnel.domain], saved.tunnel.domain.id);
  if (saved?.saved) {
    for (const name of ["endpoint", "bucket", "region", "publicUrl"] as const) {
      input(name).value = saved.storage?.[name] ?? "";
    }
    root.querySelector<HTMLElement>(".keys-kept")!.hidden = !saved.hasStorageKeys;
    // A bucket is saved: show its fields, the way they were entered.
    if (saved.storage?.endpoint) form.querySelector<HTMLDetailsElement>(".own-keys")!.open = true;
    if (saved.gateway) {
      gatewaySelect.value = saved.gateway;
      showGateway();
    }
    if (!saved.usesTunnel) {
      for (const name of ["dashboard", "api", "site", "agent"] as const) {
        input(name).value = saved.addresses[name];
      }
      form.querySelector<HTMLInputElement>("[name=way][value=own]")!.checked = true;
    }
  }
  if (saved?.saved && saved.hasAdminKey) {
    wantForm = false;
    here.hidden = false;
    const last = saved.lastBackup ? whenBackedUp(saved.lastBackup) : "none yet";
    root.querySelector(".here-status")!.textContent =
      `${NAME} runs here at ${saved.addresses.dashboard}. It backs itself up every day while ` +
      `${NAME} is open, keeping the newest 14 in ${saved.backupsFolder}. Last backup: ${last}.`;
    listBackups(saved.backups);
  }
  showWay();
  show("check");
  // The computer check shows while it looks, so "Looking…" is on screen from the start.
  form.hidden = !wantForm;
  await check();
}

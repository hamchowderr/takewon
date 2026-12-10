import mark from "./mark.svg?raw";
import { NAME } from "./product";

/** One line of the machine check (machine.rs). */
export type Item = { id: string; status: "ok" | "warn" | "fail"; title: string; detail: string };
export type Check = { items: Item[]; ready: boolean };

/** A domain on the person's Cloudflare account (tunnel.rs). */
export type Domain = { id: string; name: string; account: string };

/** What the app has saved for the stack on this computer, without its secrets. */
export type StackSaved = {
  saved: boolean;
  addresses: Settings["addresses"];
  hasAdminKey: boolean;
  /** The newest backup's folder name ("2026-11-22 0518", in UTC), and where backups go. */
  lastBackup: string | null;
  /** Every backup there, newest first. */
  backups: string[];
  backupsFolder: string;
  /** The Cloudflare Tunnel made for it, and whether the stack uses it. */
  tunnel: { domain: Domain; name: string; tunnel: string } | null;
  usesTunnel: boolean;
  /** The AI gateway it has a key for. */
  gateway: Gateway | null;
  /** Its bucket, without the keys, and whether the keys are saved. */
  storage: Storage;
  hasStorageKeys: boolean;
};

/** The S3-style bucket the toolkit keeps videos in. A blank field keeps what's saved. */
export type Storage = {
  endpoint: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  region: string;
  publicUrl: string;
};

/** The AI gateways Mastra has built in, which the agent's model runs through (stack.rs). */
export type Gateway =
  "openrouter" | "vercel" | "mastra" | "requesty" | "merge-gateway" | "netlify" | "neon";

export const GATEWAYS: Record<Gateway, { name: string; key: string; site: string; url: string }> = {
  openrouter: {
    name: "OpenRouter",
    key: "OpenRouter key",
    site: "openrouter.ai",
    url: "https://openrouter.ai/keys",
  },
  vercel: {
    name: "Vercel AI Gateway",
    key: "Vercel AI Gateway key",
    site: "vercel.com",
    url: "https://vercel.com/ai-gateway",
  },
  mastra: {
    name: "Mastra Gateway",
    key: "Mastra Gateway key",
    site: "projects.mastra.ai",
    url: "https://projects.mastra.ai",
  },
  requesty: {
    name: "Requesty",
    key: "Requesty key",
    site: "requesty.ai",
    url: "https://requesty.ai",
  },
  "merge-gateway": {
    name: "Merge Gateway",
    key: "Merge Gateway key",
    site: "merge.dev",
    url: "https://docs.merge.dev/merge-gateway",
  },
  netlify: {
    name: "Netlify AI Gateway",
    key: "Netlify token",
    site: "netlify.com",
    url: "https://docs.netlify.com/build/ai-gateway/overview/",
  },
  neon: {
    name: "Neon AI Gateway",
    key: "Neon AI Gateway token",
    site: "neon.com",
    url: "https://neon.com/docs",
  },
};

function keyHint(gateway: Gateway): string {
  const { site, url } = GATEWAYS[gateway];
  return html`One key for Claude, GPT and the rest. From
    <a href="${url}" target="_blank" rel="noreferrer">${site}</a>.`;
}

export type Settings = {
  gateway: Gateway;
  modelKey: string;
  /** Netlify's site, which its gateway needs beside the token. */
  siteId: string;
  addresses: { dashboard: string; api: string; site: string; agent: string; toolkit: string };
  storage: Storage;
  /** Reached through the Cloudflare Tunnel the app made. */
  tunnel: boolean;
};

export type Step = "pull" | "start" | "adminKey" | "setup";

/** What the Run screen asks of the app (stack.rs and machine.rs do the work). */
export type RunApi = {
  check: () => Promise<Check>;
  saved: () => Promise<StackSaved>;
  save: (settings: Settings) => Promise<void>;
  /** Signs in to Cloudflare in the browser and waits for Allow (cloudflare_login.rs). */
  connectCloudflare: () => Promise<void>;
  /** Makes the bucket and its keys on the connected Cloudflare account (r2.rs). */
  cloudflareBucket: (name: string, existing: string) => Promise<Storage>;
  /** The R2 buckets already in the connected Cloudflare account (r2.rs). */
  cloudflareBuckets: () => Promise<string[]>;
  /** The domains a Cloudflare token (or the connected account, when empty) can use. */
  domains: (token: string) => Promise<Domain[]>;
  /** Makes the tunnel and the names, and gives back the addresses. */
  tunnel: (token: string, domain: Domain, name: string) => Promise<Settings["addresses"]>;
  step: (step: Step) => Promise<void>;
  /** Backs up the copy here now and gives back the backup's folder. */
  backUp: () => Promise<string>;
  /**
   * Brings back the backup with this folder name, after backing up what is there now, and
   * gives back that new backup's folder.
   */
  restore: (name: string) => Promise<string>;
  /** Opens the dashboard in the window, as Connect does. */
  open: (address: string) => Promise<void>;
};

export const STEPS: { step: Step; label: string }[] = [
  { step: "pull", label: "Download the programs (about 9 GB the first time)" },
  { step: "start", label: "Start them" },
  { step: "adminKey", label: "Make the database's key" },
  { step: "setup", label: "Set up the backend" },
];

const html = String.raw;

function message(error: unknown): string {
  if (typeof error === "string" && error) return error;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

/** The name the addresses start with unless the person picks another. */
const DEFAULT_NAME = NAME.toLowerCase().replace(/[^a-z0-9-]/g, "") || "studio";

const TOKEN_PAGE = "https://dash.cloudflare.com/profile/api-tokens";

const MARKS = { ok: "✓", warn: "!", fail: "✕" } as const;

/** The setup's parts, listed beside the form; each scrolls to its section. */
const PARTS = [
  { id: "check", label: "This computer" },
  { id: "storage", label: "Storage" },
  { id: "model", label: "AI model" },
  { id: "addresses", label: "Addresses" },
] as const;

/** A backup's folder name (its time in UTC) in the person's own time. */
export function whenBackedUp(name: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})$/.exec(name);
  if (!match) return name;
  const time = new Date(`${match[1]}T${match[2]}:${match[3]}:00Z`);
  return time.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function field(name: string, label: string, hint = "", type = "text") {
  return html`
    <label class="field">
      <span>${label}</span>
      <input name="${name}" type="${type}" spellcheck="false" autocomplete="off" />
      ${hint ? html`<small>${hint}</small>` : ""}
    </label>
  `;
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
  root.innerHTML = html`
    <div class="run">
      <aside class="run-side">
        <div class="brand">${mark}<span>${NAME}</span></div>
        <h1>Run ${NAME} on this computer</h1>
        <p class="lead">
          Everything runs here. Automations only run while this computer is on and awake, so for a
          team an always-on computer, such as a Mac Mini, or a rented server is the better home.
        </p>
        <ol class="parts" aria-label="Setup">
          ${PARTS.map(
            ({ id, label }, index) =>
              html`<li data-part="${id}">
                <button type="button" class="part">
                  <span class="part-mark" aria-hidden="true">${index + 1}</span>${label}
                </button>
              </li>`,
          ).join("")}
        </ol>
        <button type="button" class="link back">Back to Connect</button>
      </aside>

      <div class="run-main">
        <section class="panel here" hidden aria-labelledby="here-title">
          <h2 id="here-title">On this computer</h2>
          <p class="hint here-status"></p>
          <div class="actions">
            <button type="button" class="primary open-here">Open it</button>
            <button type="button" class="secondary update">Update</button>
            <button type="button" class="secondary back-up">Back up now</button>
          </div>
          <p class="hint backup-result" aria-live="polite"></p>
          <div class="restore" hidden>
            <label for="restore-from">Bring back a backup</label>
            <div class="restore-pick">
              <select id="restore-from"></select>
              <button type="button" class="secondary restore-ask">Bring it back</button>
            </div>
            <div class="restore-confirm" hidden>
              <p class="hint restore-what"></p>
              <div class="actions">
                <button type="button" class="primary restore-go">Bring it back</button>
                <button type="button" class="link restore-cancel">Cancel</button>
              </div>
            </div>
            <p class="hint restore-result" aria-live="polite"></p>
          </div>
          <button type="button" class="link change">Change its settings</button>
        </section>

        <form class="settings" novalidate hidden aria-label="Settings">
          <section
            class="panel check step"
            id="part-check"
            data-step="check"
            aria-labelledby="check-title"
          >
            <p class="step-count" aria-hidden="true"></p>
            <h2 id="check-title">This computer</h2>
            <p class="hint">What ${NAME} needs here, checked now.</p>
            <ul class="items" aria-live="polite"></ul>
            <button type="button" class="secondary check-again">Check again</button>
          </section>

          <section
            class="panel step"
            id="part-storage"
            data-step="storage"
            aria-labelledby="storage-title"
            hidden
          >
            <p class="step-count" aria-hidden="true"></p>
            <h2 id="storage-title">Storage</h2>
            <p class="hint">${NAME} works on your videos here and keeps them in your own bucket.</p>
            <div class="connect-cloudflare">
              <label class="field cf-pick" hidden>
                <span>Bucket for your videos</span>
                <select name="cfBucket"></select>
              </label>
              <button type="button" class="primary cf-connect">Connect Cloudflare</button>
              <p class="hint cf-status" role="status">
                Sign in to Cloudflare and click Allow. ${NAME} uses one of your R2 buckets or makes
                one, makes its keys, and later your addresses. R2 needs a card on your Cloudflare
                account, even for the free 10 GB.
              </p>
            </div>
            <details class="own-keys">
              <summary>Enter keys myself</summary>
              <p class="hint">Cloudflare R2, AWS S3, Backblaze B2 or any S3-style storage.</p>
              ${field(
                "endpoint",
                "Bucket endpoint",
                "For R2: https://&lt;account id&gt;.r2.cloudflarestorage.com",
              )}
              <div class="row">
                ${field("bucket", "Bucket name")}
                ${field("region", "Region", "Leave empty for R2.")}
              </div>
              <div class="row">
                ${field("accessKey", "Access key", "", "password")}
                ${field("secretKey", "Secret key", "", "password")}
              </div>
              <p class="hint keys-kept" hidden>
                The keys are saved. Leave them empty to keep them.
              </p>
              ${field("publicUrl", "Public address (optional)", "Such as an R2 custom domain.")}
            </details>
          </section>

          <section
            class="panel step"
            id="part-model"
            data-step="model"
            aria-labelledby="model-title"
            hidden
          >
            <p class="step-count" aria-hidden="true"></p>
            <h2 id="model-title">AI model</h2>
            <p class="hint">The agent's model runs through an AI gateway. One key covers it.</p>
            <div class="row">
              <label class="field">
                <span>AI gateway</span>
                <select name="gateway">
                  ${(Object.keys(GATEWAYS) as Gateway[])
                    .map((id) => html`<option value="${id}">${GATEWAYS[id].name}</option>`)
                    .join("")}
                </select>
              </label>
              <label class="field model-key">
                <span>${GATEWAYS.openrouter.key}</span>
                <input name="modelKey" type="password" spellcheck="false" autocomplete="off" />
                <small>${keyHint("openrouter")}</small>
              </label>
            </div>
            <div class="netlify-site" hidden>${field("siteId", "Netlify site ID")}</div>
          </section>

          <section
            class="panel step"
            id="part-addresses"
            data-step="addresses"
            aria-labelledby="addresses-title"
            hidden
          >
            <p class="step-count" aria-hidden="true"></p>
            <h2 id="addresses-title">Addresses</h2>
            <p class="hint">
              Teammates, phones and webhooks reach this computer at https addresses on your own
              domain.
            </p>
            <fieldset class="ways">
              <legend class="sr-only">How they're made</legend>
              <label class="way">
                <input type="radio" name="way" value="cloudflare" checked />
                <span
                  ><strong>Make them with Cloudflare</strong
                  ><small>A free Cloudflare Tunnel. Nothing to open on your router.</small></span
                >
              </label>
              <label class="way">
                <input type="radio" name="way" value="own" />
                <span
                  ><strong>I have my own</strong
                  ><small>A tunnel or reverse proxy you set up yourself.</small></span
                >
              </label>
            </fieldset>
            <div class="cloudflare">
              <div class="with-button">
                ${field(
                  "cfToken",
                  "Cloudflare token",
                  html`Make one at
                    <a href="${TOKEN_PAGE}" target="_blank" rel="noreferrer">dash.cloudflare.com</a>
                    with Zone: Read, DNS: Edit and Cloudflare Tunnel: Edit. ${NAME} uses it once and
                    doesn't keep it.`,
                  "password",
                )}
                <button type="button" class="secondary find-domains">Find my domains</button>
              </div>
              <div class="row">
                <label class="field">
                  <span>Domain</span>
                  <select name="domain" disabled>
                    <option value="">Find your domains first</option>
                  </select>
                </label>
                ${field("tunnelName", "Name", "The first part of every address.")}
              </div>
              <p class="hint preview" aria-live="polite"></p>
            </div>
            <div class="own" hidden>
              ${field("dashboard", "Dashboard", "Such as https://app.example.com, to port 3000")}
              <div class="row">
                ${field("api", "Convex API", "To port 3210")}
                ${field("site", "Convex HTTP actions", "To port 3211")}
              </div>
              <div class="row">${field("agent", "Agent server", "To port 4111")}</div>
            </div>
          </section>

          <div class="save-bar">
            <p class="error" role="alert" hidden></p>
            <button type="button" class="secondary step-back" hidden>Back</button>
            <button type="submit" class="primary">Next</button>
          </div>
        </form>

        <section class="panel start" hidden aria-labelledby="start-title">
          <h2 id="start-title">Starting ${NAME}</h2>
          <ol class="steps"></ol>
          <p class="hint awake">
            From now on ${NAME} keeps this computer awake and opens when you sign in, so automations
            keep running. Turn either off from its icon in the menu bar or taskbar. A laptop with
            its lid closed still sleeps.
          </p>
          <p class="error start-error" role="alert" hidden></p>
          <button type="button" class="primary try-again" hidden>Try again</button>
        </section>
      </div>
    </div>
  `;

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

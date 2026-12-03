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
  bucketEndpoint: string;
  bucketName: string;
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
  /** Runs its own toolkit here, rather than one the person already has. */
  toolkitHere: boolean;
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
  bucket: {
    endpoint: string;
    accessKey: string;
    secretKey: string;
    name: string;
    region: string;
    publicUrl: string;
  };
  gateway: Gateway;
  modelKey: string;
  /** Netlify's site, which its gateway needs beside the token. */
  siteId: string;
  addresses: { dashboard: string; api: string; site: string; agent: string; toolkit: string };
  /** Reached through the Cloudflare Tunnel the app made. */
  tunnel: boolean;
  /** Runs a toolkit here with the bucket; otherwise the person connects theirs. */
  toolkitHere: boolean;
};

export type Step = "pull" | "start" | "adminKey" | "setup";

/** What the Run screen asks of the app (stack.rs and machine.rs do the work). */
export type RunApi = {
  check: () => Promise<Check>;
  saved: () => Promise<StackSaved>;
  save: (settings: Settings) => Promise<void>;
  /** The domains a Cloudflare token can give addresses on. */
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
  { id: "toolkit", label: "Toolkit" },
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
 * Runs the whole of the product on this computer with Docker: checks the machine, takes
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
          Everything runs here, in Docker. Automations only run while this computer is on and awake,
          so for a team an always-on computer, such as a Mac Mini, or a rented server is the better
          home.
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
        <button type="button" class="link back">Back</button>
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

        <section class="panel check" id="part-check" aria-labelledby="check-title">
          <h2 id="check-title">This computer</h2>
          <p class="hint">What ${NAME} needs here, checked now.</p>
          <ul class="items" aria-live="polite"></ul>
          <button type="button" class="secondary check-again">Check again</button>
        </section>

        <form class="settings" novalidate hidden aria-label="Settings">
          <section class="panel" id="part-toolkit" aria-labelledby="toolkit-title">
            <h2 id="toolkit-title">Toolkit</h2>
            <p class="hint">The toolkit does the video work and keeps the files.</p>
            <fieldset class="ways toolkit-ways">
              <legend class="sr-only">Where the toolkit runs</legend>
              <label class="way">
                <input type="radio" name="toolkitWhere" value="elsewhere" checked />
                <span
                  ><strong>I have a toolkit</strong
                  ><small
                    >Already running with its storage. You connect it when the dashboard
                    opens.</small
                  ></span
                >
              </label>
              <label class="way">
                <input type="radio" name="toolkitWhere" value="here" />
                <span
                  ><strong>Run one on this computer</strong
                  ><small>It needs a bucket to keep the files in.</small></span
                >
              </label>
            </fieldset>
            <div class="bucket" hidden>
              <p class="hint">
                Cloudflare R2, AWS S3, Backblaze B2 or any S3-style storage. Only this computer
                holds its keys.
              </p>
              ${field("endpoint", "Bucket endpoint", "For R2: https://&lt;account id&gt;.r2.cloudflarestorage.com")}
              <div class="row">
                ${field("name", "Bucket name")} ${field("region", "Region", "Leave empty for R2.")}
              </div>
              <div class="row">
                ${field("accessKey", "Access key")}
                ${field("secretKey", "Secret key", "", "password")}
              </div>
              ${field("publicUrl", "Public address (optional)", "Such as an R2 custom domain.")}
            </div>
          </section>

          <section class="panel" id="part-model" aria-labelledby="model-title">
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

          <section class="panel" id="part-addresses" aria-labelledby="addresses-title">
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
              <div class="row">
                ${field("agent", "Agent server", "To port 4111")}
                <div class="toolkit-address" hidden>
                  ${field("toolkit", "Toolkit", "To port 8080")}
                </div>
              </div>
            </div>
          </section>

          <div class="save-bar">
            <p class="error" role="alert" hidden></p>
            <button type="submit" class="primary">Save and start</button>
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
  for (const part of root.querySelectorAll<HTMLElement>("[data-part]")) {
    part.querySelector("button")!.addEventListener("click", () => {
      root.querySelector(`#part-${part.dataset.part}`)?.scrollIntoView({ behavior: "smooth" });
    });
  }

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
  const toolkitHere = () =>
    form.querySelector<HTMLInputElement>("[name=toolkitWhere]:checked")?.value === "here";
  /** The bucket, and the toolkit's own address, only when the toolkit runs here. */
  function showToolkit() {
    form.querySelector<HTMLElement>(".bucket")!.hidden = !toolkitHere();
    form.querySelector<HTMLElement>(".toolkit-address")!.hidden = !toolkitHere();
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
      form.hidden = !result.ready || !wantForm;
      checkPart.dataset.state = result.ready ? "done" : "blocked";
    } catch (problem) {
      items.replaceChildren(
        Object.assign(document.createElement("li"), {
          className: "item fail",
          textContent: message(problem),
        }),
      );
      form.hidden = true;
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
      bucket: {
        endpoint: value("endpoint"),
        accessKey: value("accessKey"),
        secretKey: value("secretKey"),
        name: value("name"),
        region: value("region"),
        publicUrl: value("publicUrl"),
      },
      gateway: gateway(),
      modelKey: value("modelKey"),
      siteId: value("siteId"),
      addresses: {
        dashboard: value("dashboard"),
        api: value("api"),
        site: value("site"),
        agent: value("agent"),
        toolkit: value("toolkit"),
      },
      tunnel: way() === "cloudflare",
      toolkitHere: toolkitHere(),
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
          ...(typed.toolkitHere ? ([["toolkit", "the toolkit's address"]] as const) : []),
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
    if (!token) {
      showError(formError, "Enter your Cloudflare token.");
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
    const typed = settings();
    const missing = (
      [
        ...(typed.toolkitHere
          ? ([
              ["endpoint", "the bucket endpoint"],
              ["name", "the bucket name"],
              ["accessKey", "the access key"],
              ["secretKey", "the secret key"],
            ] as const)
          : []),
        ["modelKey", `the ${GATEWAYS[typed.gateway].key}`],
        ...(typed.gateway === "netlify" ? ([["siteId", "the Netlify site ID"]] as const) : []),
      ] as const
    ).find(([name]) => !input(name).value.trim());
    if (missing) {
      showError(formError, `Enter ${missing[1]}.`);
      input(missing[0]).focus();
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
  for (const radio of form.querySelectorAll("[name=toolkitWhere]")) {
    radio.addEventListener("change", showToolkit);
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
      `sign-ins, saved keys and the agent's memory. Videos in the bucket stay as they are. ` +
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
    if (saved.gateway) {
      gatewaySelect.value = saved.gateway;
      showGateway();
    }
    if (saved.toolkitHere) {
      form.querySelector<HTMLInputElement>("[name=toolkitWhere][value=here]")!.checked = true;
    }
    input("endpoint").value = saved.bucketEndpoint;
    input("name").value = saved.bucketName;
    if (!saved.usesTunnel) {
      for (const [name, value] of Object.entries(saved.addresses)) input(name).value = value;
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
  showToolkit();
  await check();
}

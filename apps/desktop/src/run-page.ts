import mark from "./mark.svg?raw";
import { NAME } from "./product";
import { type Gateway, GATEWAYS } from "./run-api";

export const html = String.raw;

export function keyHint(gateway: Gateway): string {
  const { site, url } = GATEWAYS[gateway];
  return html`One key for Claude, GPT and the rest. From
    <a href="${url}" target="_blank" rel="noreferrer">${site}</a>.`;
}

const TOKEN_PAGE = "https://dash.cloudflare.com/profile/api-tokens";

/** The setup's parts, listed beside the form; each scrolls to its section. */
export const PARTS = [
  { id: "check", label: "This computer" },
  { id: "storage", label: "Storage" },
  { id: "model", label: "AI model" },
  { id: "addresses", label: "Addresses" },
] as const;

function field(name: string, label: string, hint = "", type = "text") {
  return html`
    <label class="field">
      <span>${label}</span>
      <input name="${name}" type="${type}" spellcheck="false" autocomplete="off" />
      ${hint ? html`<small>${hint}</small>` : ""}
    </label>
  `;
}

/** The setup page `startRun` fills in and drives. */
export function runPage(): string {
  return html`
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
}

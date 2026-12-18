import { vi } from "vitest";
import { startRun } from "./run";
import type { Check, Domain, RunApi, StackSaved, Step } from "./run-api";

export const READY: Check = {
  ready: true,
  items: [
    { id: "cores", status: "ok", title: "8 processor cores", detail: "Enough." },
    { id: "docker", status: "ok", title: "Docker 29.1.0 with Compose 2.40.0", detail: "Running." },
  ],
};
export const NO_DOCKER: Check = {
  ready: false,
  items: [
    { id: "cores", status: "warn", title: "2 processor cores", detail: "Slow." },
    { id: "docker", status: "fail", title: "Docker isn't running", detail: "Open Docker Desktop." },
  ],
};
export const NOTHING: StackSaved = {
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
export const BUCKET: Record<string, string> = {
  endpoint: "https://acct.r2.cloudflarestorage.com",
  bucket: "videos",
  accessKey: "access",
  secretKey: "secret",
};
export const DOMAIN: Domain = { id: "zone1", name: "example.com", account: "acct1" };
export const MADE = {
  dashboard: "https://studio.example.com",
  api: "https://studio-api.example.com",
  site: "https://studio-actions.example.com",
  agent: "https://studio-agent.example.com",
  toolkit: "https://studio-toolkit.example.com",
};

export function fakeApi(over: Partial<RunApi> = {}) {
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

export async function render(api: RunApi, back = vi.fn()) {
  const root = document.createElement("main");
  document.body.append(root);
  await startRun(root, api, { back });
  return { root, back };
}

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
export const $ = <T extends Element>(root: Element, selector: string) =>
  root.querySelector<T>(selector)!;

/** The bucket, the model key, and (unless `cloudflare`) addresses of the person's own. */
export function fill(root: Element, { cloudflare = false } = {}) {
  if (!cloudflare) choose(root, "own");
  const values: Record<string, string> = { ...BUCKET, modelKey: "sk-or-key" };
  if (!cloudflare) Object.assign(values, OWN);
  for (const [name, value] of Object.entries(values)) {
    $<HTMLInputElement>(root, `[name=${name}]`).value = value;
  }
  goTo(root, "addresses");
}

/** Presses Next until a step shows, as a person would. */
export function goTo(root: Element, step: "check" | "storage" | "model" | "addresses") {
  for (let tries = 0; tries < 4 && $<HTMLElement>(root, `[data-step=${step}]`).hidden; tries++) {
    $<HTMLFormElement>(root, ".settings").requestSubmit();
  }
}

export function choose(root: Element, way: "own" | "cloudflare") {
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

/** One line of the machine check (machine.rs). */
type Item = { id: string; status: "ok" | "warn" | "fail"; title: string; detail: string };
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
type Storage = {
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

import type { PostHog } from "posthog-js";

/**
 * Product analytics (PostHog), loaded after the page instead of with it.
 *
 * posthog-js is about 120 KB of script. Bundled into every page, it slowed each first
 * visit, so it is fetched in its own chunk once the page has loaded, as PostHog's own
 * lazy client loading does (posthog.com/docs/libraries/nuxt-js, "clientLoading: lazy").
 * The trade-off is the same: clicks and errors before it loads are not recorded, and the
 * first page view is sent when it loads. Calls made before then wait for it.
 *
 * People are known by their account id only: no email address or name is sent.
 */

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;

/** Whether this copy sends analytics at all (both settings are set). */
export const analyticsConfigured = Boolean(token && host);

type Loader = () => Promise<{ default: PostHog }>;

let loader: Loader = () => import("posthog-js");
let client: Promise<PostHog | null> | null = null;

/** Loads and starts PostHog once. Resolves to null when analytics is not set up. */
export function loadAnalytics(): Promise<PostHog | null> {
  if (!token || !host || typeof window === "undefined") return Promise.resolve(null);
  client ??= loader().then(({ default: posthog }) => {
    posthog.init(token, {
      api_host: host,
      defaults: "2026-08-30",
      capture_exceptions: true,
      person_profiles: "identified_only",
      session_recording: { maskAllInputs: true },
      debug: process.env.NODE_ENV === "development",
    });
    return posthog;
  });
  return client;
}

function withClient(use: (posthog: PostHog) => void): void {
  void loadAnalytics().then((posthog) => {
    if (posthog) use(posthog);
  });
}

/** Records one product event. */
export function capture(event: string, properties?: Record<string, unknown>): void {
  withClient((posthog) => posthog.capture(event, properties));
}

/** Records an error a page caught. */
export function captureException(error: unknown): void {
  withClient((posthog) => posthog.captureException(error));
}

/** Ties this browser's events to an account, by its id alone. */
export function identify(userId: string): void {
  withClient((posthog) => posthog.identify(userId));
}

/** Forgets the account on sign-out, so the next person on this browser starts fresh. */
export function resetIdentity(): void {
  withClient((posthog) => posthog.reset());
}

/** Tests only: swaps the posthog-js import and forgets the started client. */
export function setAnalyticsLoaderForTests(next: Loader): void {
  loader = next;
  client = null;
}

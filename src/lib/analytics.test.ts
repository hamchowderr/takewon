import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("analytics", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://us.i.posthog.com");
  });
  afterEach(() => vi.unstubAllEnvs());

  function fakePostHog() {
    return {
      init: vi.fn(),
      capture: vi.fn(),
      captureException: vi.fn(),
      identify: vi.fn(),
      reset: vi.fn(),
    };
  }

  async function load(posthog: ReturnType<typeof fakePostHog>) {
    const analytics = await import("./analytics");
    const loader = vi.fn(async () => ({ default: posthog as never }));
    analytics.setAnalyticsLoaderForTests(loader);
    return { analytics, loader };
  }

  it("loads PostHog once and starts it with page views and masked replays", async () => {
    const posthog = fakePostHog();
    const { analytics, loader } = await load(posthog);
    await Promise.all([analytics.loadAnalytics(), analytics.loadAnalytics()]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(posthog.init).toHaveBeenCalledWith(
      "phc_test",
      expect.objectContaining({
        api_host: "https://us.i.posthog.com",
        defaults: "2026-08-30",
        session_recording: { maskAllInputs: true },
      }),
    );
  });

  it("identifies by account id alone, with no email or name", async () => {
    const posthog = fakePostHog();
    const { analytics } = await load(posthog);
    analytics.identify("user_123");
    await analytics.loadAnalytics();
    await Promise.resolve();
    expect(posthog.identify).toHaveBeenCalledWith("user_123");
    expect(posthog.identify.mock.calls[0]).toHaveLength(1);
  });

  it("sends events made before it loaded once it has", async () => {
    const posthog = fakePostHog();
    const { analytics } = await load(posthog);
    analytics.capture("team_created", { size: 1 });
    analytics.resetIdentity();
    await analytics.loadAnalytics();
    await Promise.resolve();
    expect(posthog.capture).toHaveBeenCalledWith("team_created", { size: 1 });
    expect(posthog.reset).toHaveBeenCalled();
  });

  it("loads nothing when the copy has no PostHog settings", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "");
    const posthog = fakePostHog();
    const { analytics, loader } = await load(posthog);
    expect(analytics.analyticsConfigured).toBe(false);
    analytics.capture("team_created");
    expect(await analytics.loadAnalytics()).toBeNull();
    expect(loader).not.toHaveBeenCalled();
  });
});

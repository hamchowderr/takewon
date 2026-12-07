import { act, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { describe, expect, test, vi } from "vitest";

const received: (string | null | undefined)[] = [];
vi.mock("@convex-dev/better-auth/react", () => ({
  ConvexBetterAuthProvider: ({
    initialToken,
    children,
  }: {
    initialToken?: string | null;
    children: React.ReactNode;
  }) => {
    received.push(initialToken);
    return <>{children}</>;
  },
}));
vi.mock("@/components/auth-ui-provider", () => ({
  AuthUiProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: null, isPending: false }) },
}));

const { Providers } = await import("./providers");

describe("the app's Convex sign-in", () => {
  test("starts with the token the server read for the page", async () => {
    received.length = 0;
    await act(async () => {
      render(
        <Suspense>
          <Providers initialToken={Promise.resolve("server-token")}>
            <p>App</p>
          </Providers>
        </Suspense>,
      );
    });
    expect(screen.getByText("App")).toBeInTheDocument();
    expect(received.at(-1)).toBe("server-token");
  });

  test("a signed-out page starts without one", async () => {
    received.length = 0;
    await act(async () => {
      render(
        <Suspense>
          <Providers initialToken={Promise.resolve(null)}>
            <p>Sign in</p>
          </Providers>
        </Suspense>,
      );
    });
    expect(screen.getByText("Sign in")).toBeInTheDocument();
    expect(received.at(-1)).toBeNull();
  });
});

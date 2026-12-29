"use client";

import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { ConvexReactClient } from "convex/react";
import { use, useEffect, useRef, type ReactNode } from "react";

import { AuthUiProvider } from "@/components/auth-ui-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { analyticsConfigured, identify, loadAnalytics, resetIdentity } from "@/lib/analytics";
import { authClient } from "@/lib/auth-client";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

/**
 * Ties analytics to the signed-in account by its id alone (no email or name), and forgets
 * it on sign-out.
 */
function PostHogIdentity() {
  const session = authClient.useSession();
  const identifiedUserId = useRef<string | null>(null);
  const user = session.data?.user;

  // Analytics starts once the page has loaded and the browser is idle, so its script never
  // competes with the page's own (lib/analytics.ts).
  useEffect(() => {
    if (!analyticsConfigured) return;
    const idle = () =>
      "requestIdleCallback" in window
        ? window.requestIdleCallback(() => void loadAnalytics())
        : setTimeout(() => void loadAnalytics(), 200);
    if (document.readyState === "complete") idle();
    else window.addEventListener("load", idle, { once: true });
  }, []);

  useEffect(() => {
    if (!analyticsConfigured || session.isPending) return;

    if (user) {
      if (identifiedUserId.current && identifiedUserId.current !== user.id) {
        resetIdentity();
      }

      if (identifiedUserId.current !== user.id) {
        identify(user.id);
        identifiedUserId.current = user.id;
      }
      return;
    }

    if (identifiedUserId.current) {
      resetIdentity();
      identifiedUserId.current = null;
    }
  }, [session.isPending, user]);

  return null;
}

/**
 * `initialToken` resolves to the Convex sign-in token the server read for this request
 * (null when signed out). Convex signs in with it at once instead of waiting for the
 * browser to load the session and fetch a token first.
 */
export function Providers({
  children,
  initialToken,
}: {
  children: ReactNode;
  initialToken: Promise<string | null>;
}) {
  const token = use(initialToken);
  return (
    <ConvexBetterAuthProvider client={convex} authClient={authClient} initialToken={token}>
      <PostHogIdentity />
      <AuthUiProvider>
        <TooltipProvider>{children}</TooltipProvider>
      </AuthUiProvider>
      <Toaster />
    </ConvexBetterAuthProvider>
  );
}

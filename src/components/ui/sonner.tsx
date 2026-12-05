"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

import { useDark } from "@/lib/use-dark";
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
} from "lucide-react";

const Toaster = ({ ...props }: ToasterProps) => {
  const dark = useDark();
  return (
    <Sonner
      // Toasts follow the person's own light or dark look, never the phone's setting, which
      // made dark toasts on a light page.
      theme={dark ? "dark" : "light"}
      className="toaster group"
      // In the middle of the top bar, where nothing can be clicked (see globals.css).
      position="top-center"
      offset={{ top: "0.75rem" }}
      // On a phone a toast is as wide as the screen, so it sits just under the top bar
      // (and the notch) instead of over the menu and agent buttons.
      mobileOffset={{
        top: "calc(4.25rem + env(safe-area-inset-top))",
        left: "calc(1rem + env(safe-area-inset-left))",
        right: "calc(1rem + env(safe-area-inset-right))",
      }}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "transparent",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };

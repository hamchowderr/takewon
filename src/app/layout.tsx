import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { PRODUCT_NAME } from "@takewon/automation-core";
import { KeyboardInset } from "@/components/keyboard-inset";
import { OfflinePage } from "@/components/offline-page";
import { Providers } from "@/components/providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: PRODUCT_NAME, template: `%s · ${PRODUCT_NAME}` },
  description: "Content automations that run on your own NCA Toolkit.",
  // Added to an iPhone's home screen, Takewon opens as an app of its own, named Takewon,
  // with the time and battery in dark text over its white top bar.
  appleWebApp: { capable: true, title: PRODUCT_NAME, statusBarStyle: "default" },
  applicationName: PRODUCT_NAME,
};

/**
 * The page fills the whole screen, round corners and notch included (`viewport-fit`), and
 * the shell keeps its bars clear of them with the safe-area insets. Zooming stays allowed.
 * When the keyboard opens on Android, the page shrinks above it rather than going under it.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
        <OfflinePage />
        <KeyboardInset />
      </body>
    </html>
  );
}

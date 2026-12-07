import type { Metadata, Viewport } from "next";
import {
  Geist,
  Geist_Mono,
  Hedvig_Letters_Serif,
  Inter,
  Kumbh_Sans,
  Montserrat,
  Outfit,
  Overpass_Mono,
  Plus_Jakarta_Sans,
  Poppins,
  PT_Sans,
  Roboto,
} from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import "./appearance.css";
import { PRODUCT_NAME } from "@takewon/automation-core";
import { KeyboardInset } from "@/components/keyboard-inset";
import { LOOK_HEAD_SCRIPT } from "@/lib/appearance";
import { OfflinePage } from "@/components/offline-page";
import { Providers } from "@/components/providers";
import { initialConvexToken } from "@/lib/initial-token";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// The fonts a person can pick in the customizer. None is preloaded: a browser only
// downloads one when the page is drawn in it. (next/font wants each in its own const.)
const inter = Inter({ subsets: ["latin"], preload: false, variable: "--font-inter" });
const roboto = Roboto({
  subsets: ["latin"],
  preload: false,
  variable: "--font-roboto",
  weight: ["400", "500", "700"],
});
const poppins = Poppins({
  subsets: ["latin"],
  preload: false,
  variable: "--font-poppins",
  weight: ["400", "500", "600", "700"],
});
const montserrat = Montserrat({
  subsets: ["latin"],
  preload: false,
  variable: "--font-montserrat",
});
const ptSans = PT_Sans({
  subsets: ["latin"],
  preload: false,
  variable: "--font-pt-sans",
  weight: ["400", "700"],
});
const overpassMono = Overpass_Mono({
  subsets: ["latin"],
  preload: false,
  variable: "--font-overpass-mono",
});
const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  preload: false,
  variable: "--font-plus-jakarta-sans",
});
const outfit = Outfit({ subsets: ["latin"], preload: false, variable: "--font-outfit" });
const kumbhSans = Kumbh_Sans({ subsets: ["latin"], preload: false, variable: "--font-kumbh-sans" });
const hedvigLettersSerif = Hedvig_Letters_Serif({
  subsets: ["latin"],
  preload: false,
  variable: "--font-hedvig-letters-serif",
  weight: "400",
});
const lookFonts = [
  inter,
  roboto,
  poppins,
  montserrat,
  ptSans,
  overpassMono,
  plusJakartaSans,
  outfit,
  kumbhSans,
  hedvigLettersSerif,
];

export const metadata: Metadata = {
  title: { default: PRODUCT_NAME, template: `%s · ${PRODUCT_NAME}` },
  description: "Your content, social media ready.",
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
  // Started here, read inside <Suspense>: the static shell streams at once and the app
  // follows as soon as the token is read (cacheComponents keeps request data in Suspense).
  const initialToken = initialConvexToken();
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${lookFonts.map((font) => font.variable).join(" ")} h-full antialiased`}
      // The head script below puts the person's look on <html> before React arrives.
      suppressHydrationWarning
    >
      <head>
        {/* A fixed script, built only from the lists in src/lib/appearance.ts. */}
        <script dangerouslySetInnerHTML={{ __html: LOOK_HEAD_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Suspense>
          <Providers initialToken={initialToken}>{children}</Providers>
        </Suspense>
        <OfflinePage />
        <KeyboardInset />
      </body>
    </html>
  );
}

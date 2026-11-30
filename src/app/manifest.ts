import type { MetadataRoute } from "next";

import { MOTTO, PRODUCT_NAME } from "@takewon/automation-core";

/**
 * What a phone or computer needs to put Takewon on its home screen as an app of its own:
 * it opens without the browser's bars, from the dashboard's Home, in Takewon's colours.
 * Chrome on Android and desktop asks for the name, the start address and a 192 and a 512
 * pixel icon before it offers to install; the maskable icon fills Android's icon shapes.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: PRODUCT_NAME,
    short_name: PRODUCT_NAME,
    description: MOTTO,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["productivity", "photo", "video"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

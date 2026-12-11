import { z } from "zod";
import { defineStep } from "../../define";

export const imageScreenshotWebpage = defineStep({
  id: "image-screenshot-webpage",
  category: "image",
  title: "Screenshot webpage",
  description:
    "Captures a screenshot of a webpage or renders custom HTML to an image using Playwright. Supports full-page, element selector, viewport config, dark mode, JS/CSS injection.",
  endpoint: "/v1/image/screenshot/webpage",
  method: "POST",
  output: "file",
  primaryInput: null,
  input: z.object({
    url: z.string().url().optional().describe("URL of the webpage to screenshot"),
    html: z.string().optional().describe("Custom HTML to render to image"),
    viewport_width: z.number().int().min(1).optional().describe("Browser window width in pixels"),
    viewport_height: z.number().int().min(1).optional().describe("Browser window height in pixels"),
    full_page: z.boolean().optional().describe("Capture full scrollable page (default: false)"),
    format: z.enum(["png", "jpeg"]).optional().describe("Image format (default: png)"),
    delay: z.number().int().min(0).optional().describe("Milliseconds to wait before screenshot"),
    device_scale_factor: z
      .number()
      .min(0.1)
      .optional()
      .describe("Pixel density, such as 2 for a sharp retina picture"),
    user_agent: z.string().optional().describe("Browser name to send to the site"),
    cookies: z
      .array(
        z.object({
          name: z.string().describe("Cookie name"),
          value: z.string().describe("Cookie value"),
          domain: z.string().describe("Site the cookie belongs to, such as example.com"),
          path: z.string().optional().describe("Path the cookie is for, / by default"),
        }),
      )
      .optional()
      .describe("Cookies to set first, such as a sign-in"),
    headers: z.record(z.string(), z.string()).optional().describe("Extra request headers, by name"),
    quality: z.number().int().min(0).max(100).optional().describe("JPEG quality (0-100)"),
    clip: z
      .object({
        x: z.number().describe("Left edge, in pixels"),
        y: z.number().describe("Top edge, in pixels"),
        width: z.number().describe("Width, in pixels"),
        height: z.number().describe("Height, in pixels"),
      })
      .optional()
      .describe("Only this part of the page"),
    timeout: z.number().int().min(100).optional().describe("Timeout in milliseconds"),
    wait_until: z
      .enum(["load", "domcontentloaded", "networkidle", "networkidle2"])
      .optional()
      .describe("When the page counts as loaded (default: load)"),
    wait_for_selector: z
      .string()
      .optional()
      .describe("CSS selector to wait for before the screenshot"),
    emulate: z
      .object({
        color_scheme: z
          .enum(["light", "dark"])
          .optional()
          .describe("Show the page in light or dark mode"),
      })
      .optional()
      .describe("How the browser presents itself"),
    omit_background: z
      .boolean()
      .optional()
      .describe("Leave the background see-through instead of white"),
    selector: z.string().optional().describe("CSS selector to screenshot specific element"),
    js: z.string().optional().describe("JavaScript to inject before screenshot"),
    css: z.string().optional().describe("CSS to inject before screenshot"),
    webhook_url: z.string().url().optional(),
    id: z.string().optional(),
  }),
});

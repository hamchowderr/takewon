import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const PAID = ["**/*.paid.*", "**/*.paid/**", "**/paid/**"];
const TESTS = ["**/*.test.*", "**/test/**", "**/e2e/**"];
// The core files allowed to import paid code (docs/paid-code.md, "Seams").
const SEAMS = [
  "convex/team/clients.ts",
  "convex/lib/mcpViews.ts",
  "convex/automations/runs.ts",
  "packages/automation-core/src/index.ts",
  "packages/automation-core/src/logic.ts",
  "packages/automation-core/src/registry.ts",
  "packages/automation-core/src/workflows.ts",
  "src/components/automations/clips-run.tsx",
  "src/components/automations/node-panel.tsx",
  "src/components/automations/run-steps.tsx",
  "src/components/automations/workflow-bar.tsx",
  "src/components/review/review-room.tsx",
  "src/components/clients/client-view.tsx",
  "src/app/(auth)/accept-invitation/\\[invitationId\\]/page.tsx",
  "src/components/settings/team-card.tsx",
  "src/app/onboarding/page.tsx",
  "src/app/share/\\[token\\]/page.tsx",
  "src/app/portal/\\[token\\]/page.tsx",
  "src/app/portal/\\[token\\]/\\[projectId\\]/page.tsx",
];

// Modules that really need Better Auth itself: sign-in, its HTTP routes, and the bots that call its API.
const MAY_IMPORT_AUTH = [
  "convex/auth.ts",
  "convex/http.ts",
  "convex/integrations/slack.ts",
  "convex/integrations/discord.ts",
  "convex/integrations/telegram.ts",
  "convex/integrations/microsoftTeamsChat.ts",
  "convex/automations/blocks.ts",
  "convex/mcp/mcpHttp.ts",
  "convex/betterAuth/auth.ts",
  "convex/integrations/linkedAccounts.ts",
];
const PAID_IMPORT = {
  regex: "\\.paid(\\.|/|$)|(^|/)paid(/|$)",
  message: "Core code reaches paid code only through a seam listed in docs/paid-code.md.",
};
const AUTH_IMPORT = {
  regex: "^(\\.\\.?/)+auth$",
  message:
    "Get the signed-in person with getCaller (convex/lib/caller.ts); importing Better Auth makes each call slow.",
};
const RECIPES_IMPORT = {
  regex: "/recipes$",
  message: "Paid code doesn't import the recipes (see docs/licensing.md).",
};
const restrict = (...patterns) => ({ "no-restricted-imports": ["error", { patterns }] });

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Paid code (Takewon License): `.paid.` files, `.paid` folders and folders named `paid`.
  // Core code reaches it only through the seams listed in docs/paid-code.md.
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    ignores: [...PAID, ...TESTS, ...SEAMS],
    rules: restrict(PAID_IMPORT),
  },
  // Convex modules other than those that need Better Auth itself stay fast by not importing it.
  {
    files: ["convex/**/*.ts"],
    ignores: [...PAID, ...TESTS, ...SEAMS, ...MAY_IMPORT_AUTH],
    rules: restrict(PAID_IMPORT, AUTH_IMPORT),
  },
  {
    files: SEAMS.filter((file) => file.startsWith("convex/")),
    ignores: MAY_IMPORT_AUTH,
    rules: restrict(AUTH_IMPORT),
  },
  { files: PAID, ignores: TESTS, rules: restrict(RECIPES_IMPORT) },
  {
    files: PAID.map((glob) => `convex/${glob}`),
    ignores: TESTS,
    rules: restrict(RECIPES_IMPORT, AUTH_IMPORT),
  },
  // Keep files small enough to read and review: 600 lines, not counting blank lines and comments.
  // Files already over the limit warn until they are split (epic dash-rqps); new files fail.
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    rules: { "max-lines": ["error", { max: 600, skipBlankLines: true, skipComments: true }] },
  },
  // shadcn/ui components, installed as they ship from the registry.
  { files: ["src/components/ui/**"], rules: { "max-lines": "off" } },
  // The agent server has no React: its `use…ForTests` helpers are test stand-ins, not hooks.
  { files: ["packages/agent/**"], rules: { "react-hooks/rules-of-hooks": "off" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated code and installed agent skills.
    "convex/_generated/**",
    "convex/betterAuth/_generated/**",
    "packages/*/src/component/_generated/**",
    ".agents/**",
    ".claude/**",
    // The desktop app's build output (Rust and the Connect screen's bundle).
    "apps/desktop/src-tauri/target/**",
    "apps/desktop/src-tauri/gen/**",
    "apps/desktop/dist/**",
    // The chat panel, installed as it ships from the mastra-chat-kit registry.
    "src/components/ai-elements/**",
    "src/components/chat/**",
    "src/components/chat-panel/**",
    "src/components/ui/carousel.tsx",
    "src/lib/agent-controller/**",
    "src/lib/mastra-proxy.ts",
    "src/app/api/agent-controller/**",
    "src/app/api/browser/**",
    "src/app/api/workspace/**",
    // The sign-in screens and account cards, installed as they ship from the Better Auth
    // UI registry (better-auth-ui.com). The dashboard's own files beside them are linted.
    "src/components/auth/**",
    "!src/components/auth/accept-invitation.tsx",
    "!src/components/auth/auth-card.tsx",
    "!src/components/auth/auth-view.tsx",
    "!src/components/auth/connect-agent.tsx",
    "!src/components/auth/connect-agent.test.tsx",
    "!src/components/auth/sign-up-note.tsx",
    "!src/components/auth/*.test.tsx",
    "src/lib/auth/**",
  ]),
]);

export default eslintConfig;

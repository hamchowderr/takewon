// Checks how the Convex functions use the step catalog, by bundling each module the way
// a deploy does. A team-scoped function that only checks membership must not load the
// step catalog (it made every such module about 1 MB), and a function that looks up
// steps must load the team's own steps before it does.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const convex = join(root, "convex");

/** The modules Convex deploys from the default runtime. */
function modules() {
  // Function files sit at the root, in paid/ and in the feature folders; lib/ and
  // tables/ hold helpers, and _generated/ and betterAuth/ are not ours to bundle.
  const helpers = new Set(["lib", "tables", "_generated", "betterAuth"]);
  const folders = readdirSync(convex, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !helpers.has(entry.name))
    .map((entry) => entry.name);
  const files = [
    ...readdirSync(convex),
    ...folders.flatMap((folder) =>
      readdirSync(join(convex, folder)).map((file) => `${folder}/${file}`),
    ),
  ];
  return files.filter(
    (file) =>
      file.endsWith(".ts") &&
      !file.endsWith(".test.ts") &&
      !file.endsWith(".d.ts") &&
      !file.split("/").pop().startsWith("_") &&
      file !== "schema.ts" &&
      file !== "test.setup.ts" &&
      !readFileSync(join(convex, file), "utf8").includes('"use node"'),
  );
}

async function bundle(file) {
  const result = await build({
    entryPoints: [join(convex, file)],
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "browser",
    conditions: ["convex", "module"],
    absWorkingDir: root,
    // Built separately in the workspace; not part of what this checks.
    external: ["convex-fair-queue", "convex-fair-queue/*"],
    logLevel: "silent",
  });
  return {
    inputs: Object.keys(result.metafile.inputs),
    // `getStep` and `currentTeamSteps` are the only readers of the team's own steps.
    readsTeamSteps: /teamSteps\d*\.(get|values)\(/.test(result.outputFiles[0].text),
  };
}

const membership = /import \{([^}]*)\} from "(?:\.\.?\/)+lib\/(authz|teamAuthz)"/;

test("the membership check loads nothing from the step catalog", async () => {
  const { inputs } = await bundle("lib/authz.ts");
  assert.deepEqual(
    inputs.filter((input) => input.includes("packages/step-catalog")),
    [],
  );
});

test("functions that look up steps load the team's own steps first", async () => {
  const wrong = [];
  for (const file of modules()) {
    const source = readFileSync(join(convex, file), "utf8");
    const found = source.match(membership);
    if (!found || !/\b(requireMember|isMember|memberOrCaller)\b/.test(found[1])) continue;
    const { readsTeamSteps } = await bundle(file);
    const loadsTeamSteps = found[2] === "teamAuthz";
    if (readsTeamSteps !== loadsTeamSteps) {
      wrong.push(
        `${file}: ${readsTeamSteps ? "looks up steps, so use lib/teamAuthz" : "never looks up steps, so use lib/authz"}`,
      );
    }
  }
  assert.deepEqual(wrong, []);
});

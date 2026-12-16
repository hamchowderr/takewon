import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAuthTables } from "better-auth/db";
import { expect, test } from "vitest";
import { createAuthOptions } from "../auth";
import { pluginTables } from "./pluginTables";

/** Only what survives JSON: the parts the adapter reads (names, unique flags, indexes). */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

/** "oauth-provider" → "oauthProvider": the name of a plugin's file and constant. */
const camel = (id: string) => id.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/**
 * Rewrites pluginTables.ts and one file per plugin beside it (`<plugin>PluginTables.ts`),
 * keeping pluginTables.ts's opening comment.
 */
function writeCopy(real: { id: string; schema: unknown }[]) {
  const path = join(__dirname, "pluginTables.ts");
  const lines = readFileSync(path, "utf8").split("\n");
  const header = lines
    .slice(
      0,
      lines.findIndex((line) => !line.startsWith("//")),
    )
    .join("\n");
  for (const plugin of real) {
    writeFileSync(
      join(__dirname, `${camel(plugin.id)}PluginTables.ts`),
      `// The ${plugin.id} plugin's tables, written by pluginTables.test.ts (see pluginTables.ts).\n` +
        `export const ${camel(plugin.id)}Plugin = ${JSON.stringify(plain(plugin), null, 2)};\n`,
    );
  }
  const imports = real
    .map(
      (plugin) => `import { ${camel(plugin.id)}Plugin } from "./${camel(plugin.id)}PluginTables";`,
    )
    .join("\n");
  const list = real.map((plugin) => `${camel(plugin.id)}Plugin`).join(", ");
  writeFileSync(path, `${header}\n${imports}\n\nexport const pluginTables = [${list}];\n`);
}

test("the adapter's copy of the plugin tables matches the real auth options", () => {
  const options = createAuthOptions({} as never);
  const real = (options.plugins ?? []).map((plugin) => ({
    id: plugin.id,
    schema: "schema" in plugin ? plugin.schema : undefined,
  }));
  if (process.env.UPDATE_PLUGIN_TABLES) writeCopy(real);
  expect(plain(pluginTables)).toEqual(plain(real));
  expect(plain(getAuthTables({ plugins: pluginTables } as never))).toEqual(
    plain(getAuthTables(options)),
  );
});

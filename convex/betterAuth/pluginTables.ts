// The tables Better Auth's plugins add, copied from createAuthOptions in ../auth.ts.
// adapter.ts needs only these, and importing ../auth.ts there would load all of Better
// Auth on every database call it makes. pluginTables.test.ts fails when this copy no
// longer matches; run it with UPDATE_PLUGIN_TABLES=1 to rewrite this file and the
// one file per plugin beside it (<plugin>PluginTables.ts).
import { genericOauthPlugin } from "./genericOauthPluginTables";
import { organizationPlugin } from "./organizationPluginTables";
import { jwtPlugin } from "./jwtPluginTables";
import { oauthProviderPlugin } from "./oauthProviderPluginTables";
import { cimdPlugin } from "./cimdPluginTables";
import { convexPlugin } from "./convexPluginTables";

export const pluginTables = [
  genericOauthPlugin,
  organizationPlugin,
  jwtPlugin,
  oauthProviderPlugin,
  cimdPlugin,
  convexPlugin,
];

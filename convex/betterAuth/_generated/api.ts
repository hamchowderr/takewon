/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adapter from "../adapter.js";
import type * as agents from "../agents.js";
import type * as auth from "../auth.js";
import type * as cimdPluginTables from "../cimdPluginTables.js";
import type * as convexPluginTables from "../convexPluginTables.js";
import type * as deletion from "../deletion.js";
import type * as generatedSchema from "../generatedSchema.js";
import type * as jwtPluginTables from "../jwtPluginTables.js";
import type * as members from "../members.js";
import type * as oauthProviderPluginTables from "../oauthProviderPluginTables.js";
import type * as organizationPluginTables from "../organizationPluginTables.js";
import type * as pluginTables from "../pluginTables.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";
import { anyApi, componentsGeneric } from "convex/server";

const fullApi: ApiFromModules<{
  adapter: typeof adapter;
  agents: typeof agents;
  auth: typeof auth;
  cimdPluginTables: typeof cimdPluginTables;
  convexPluginTables: typeof convexPluginTables;
  deletion: typeof deletion;
  generatedSchema: typeof generatedSchema;
  jwtPluginTables: typeof jwtPluginTables;
  members: typeof members;
  oauthProviderPluginTables: typeof oauthProviderPluginTables;
  organizationPluginTables: typeof organizationPluginTables;
  pluginTables: typeof pluginTables;
}> = anyApi as any;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
> = anyApi as any;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
> = anyApi as any;

export const components = componentsGeneric() as unknown as {};

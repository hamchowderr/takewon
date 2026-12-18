import { MASTRA_RESOURCE_ID_KEY } from "@mastra/core/request-context";

/**
 * The resource id (user) a request is for, or undefined for the one shared user.
 *
 * Mastra's auth middleware sets it on the request context when the server runs with
 * MASTRA_JWT_SECRET: the web proxy signs each request with the signed-in user as the
 * token's `sub`, and `mapUserToResourceId` (lib/auth.ts) turns that into the resource
 * id. Without auth nothing sets it, and every route serves the shared Session.
 */
export function resourceIdOf(c: {
  get(key: "requestContext"): { get(key: string): unknown } | undefined;
}): string | undefined {
  try {
    const id = c.get("requestContext")?.get(MASTRA_RESOURCE_ID_KEY);
    return typeof id === "string" && id ? id : undefined;
  } catch {
    return undefined;
  }
}

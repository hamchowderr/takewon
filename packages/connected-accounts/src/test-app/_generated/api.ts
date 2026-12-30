// What `convex codegen` would write for this test app: typed loosely, as it is only used by tests.
import { anyApi, componentsGeneric } from "convex/server";

import type { ComponentApi } from "../../component/_generated/component.js";

export const api = anyApi;
export const internal = anyApi;
export const components = componentsGeneric() as unknown as { connectedAccounts: ComponentApi };

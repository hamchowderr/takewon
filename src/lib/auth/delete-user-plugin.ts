import { createAuthPlugin } from "@better-auth-ui/core"
import {
  deleteUserPlugin as coreDeleteUserPlugin,
  type DeleteUserPluginOptions
} from "@better-auth-ui/core/plugins/delete-user"
import dynamic from "next/dynamic"

// The plugin is registered for every page (the auth provider wraps the app), but the
// danger zone only shows on Settings > Account. Loading it there keeps the delete-account
// form and its dependencies out of every other page's first download.
const DangerZone = dynamic(() =>
  import("@/components/auth/delete-user/danger-zone").then((zone) => zone.DangerZone)
)

export const deleteUserPlugin = createAuthPlugin(
  coreDeleteUserPlugin.id,
  (options: DeleteUserPluginOptions = {}) => ({
    ...coreDeleteUserPlugin(options),
    securityCards: [DangerZone]
  })
)

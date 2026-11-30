/** The chat apps whose bots send someone they don't know to /link/<app>. */
export const CHAT_LINK_APPS = ["slack", "discord", "telegram", "teams"] as const;
export type ChatLinkApp = (typeof CHAT_LINK_APPS)[number];

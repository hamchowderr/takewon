import type { Feature } from "@takewon/license";

/** What a locked prompt says for each feature: the action first, then what it gives. */
export const FEATURE_PITCH: Record<Feature, { title: string; benefit: string }> = {
  automation_folders: {
    title: "Get a Free Key to Sort Automations into Folders",
    benefit: "Keep automations in folders instead of one long list.",
  },
  run_history_search: {
    title: "Get a Free Key to Search Run History",
    benefit: "Find a past run without scrolling through the whole list.",
  },
  sharing: {
    title: "Upgrade to Work as a Team",
    benefit: "Invite people to your team and share automations and files with them.",
  },
  team_projects: {
    title: "Upgrade to Run More Than One Team",
    benefit: "Keep a separate team for each client or brand, each with its own people and files.",
  },
  approvals: {
    title: "Upgrade to Choose Who Approves",
    benefit: "Name the teammates who check a run before it carries on.",
  },
  client_review: {
    title: "Upgrade to Send Work for Client Review",
    benefit: "Share a link so a client can watch a clip and approve it or ask for changes.",
  },
};

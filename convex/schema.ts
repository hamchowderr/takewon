import { defineSchema } from "convex/server";
import { toolkitTables } from "./tables/toolkit";
import { agentTables } from "./tables/agent";
import { licencesTables } from "./tables/licences";
import { teamsTables } from "./tables/teams";
import { automationsTables } from "./tables/automations";
import { runStepsTables } from "./tables/runSteps";
import { momentsTables } from "./tables/moments";
import { chatAppsTables } from "./tables/chatApps";
import { meetingsTables } from "./tables/meetings";
import { cloudDrivesTables } from "./tables/cloudDrives";
import { messagingTables } from "./tables/messaging";
import { filesTables } from "./tables/files";
import { reviewsTables } from "./tables/reviews";
import { projectsTables } from "./tables/projects";
import { libraryTables } from "./tables/library";
import { stylesTables } from "./tables/styles";

// Each feature's tables live in convex/tables/<feature>.ts; their shared validators
// in convex/tables/validators.ts.
export default defineSchema({
  ...toolkitTables,
  ...agentTables,
  ...licencesTables,
  ...teamsTables,
  ...automationsTables,
  ...runStepsTables,
  ...momentsTables,
  ...chatAppsTables,
  ...meetingsTables,
  ...cloudDrivesTables,
  ...messagingTables,
  ...filesTables,
  ...reviewsTables,
  ...projectsTables,
  ...libraryTables,
  ...stylesTables,
});

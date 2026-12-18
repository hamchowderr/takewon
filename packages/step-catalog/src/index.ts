import { beatRecipes } from "./beats";
import { makeCarousel } from "./carousel";
import { spotifyCanvasStep } from "./canvas";
import { micRecipes } from "./mic";
import type { StepDefinition } from "./define";
import { editingRecipes } from "./editing";
import { hookTitleRecipes } from "./hook-title";
import { progressRecipes } from "./progress";
import { imageThumbnailKit } from "./thumbnails";
import { recipes } from "./recipes";
import { moreRecipes } from "./recipes-more";
import { hideLogoStep } from "./hide-logo";
import { hiddenSteps, steps } from "./steps";
import { colourGradeStep, savedLookStep } from "./looks";
import { variantRecipes } from "./variants";
import { type SavedTeamStep, teamStepDefinition } from "./team-steps";

export * from "./define";
export * from "./client";
export * from "./compose-guard";
export * from "./editing";
export { composeParts, titleFromFileName, wrapLines } from "./editing-parts";
export * from "./hide-logo";
export * from "./recipes";
export { drawtextValue } from "./recipes-parts";
export * from "./recipes-more";
export * from "./steps";
export * from "./team-steps";
export * from "./variants";
export {
  ALL_ENDING_FIELDS,
  ALL_HOOK_FIELDS,
  BASE_CUTS,
  BODY_ONLY,
  endBefore,
  joinRequest,
  keepDisclosures,
  lengthCut,
  lengthCutKeeping,
  mergePieces,
  parseLengths,
  parseStarts,
  snapToPause,
  startCode,
  takesOf,
  variantCodes,
  variantCuts,
  type Piece,
} from "./variants-cuts";
export * from "./disclosure";
export * from "./codes";
export * from "./looks";
export * from "./transitions";
export * from "./beats";
export * from "./ducking";
export * from "./mic";
export * from "./progress";
export * from "./thumbnails";
export * from "./carousel";
export * from "./canvas";
export * from "./hook-title";

/** Every step a person can run: the toolkit's endpoints, then the ready-made recipes. */
export const allSteps: StepDefinition[] = [
  ...steps,
  ...recipes,
  ...moreRecipes,
  hideLogoStep,
  ...editingRecipes,
  ...variantRecipes,
  savedLookStep,
  colourGradeStep,
  ...beatRecipes,
  ...micRecipes,
  ...progressRecipes,
  ...hookTitleRecipes,
  imageThumbnailKit,
  makeCarousel,
  spotifyCanvasStep,
];

// Steps only other steps send, such as the motion graphics render: known by id, not listed.
const byId = new Map<string, StepDefinition>(
  [...allSteps, ...hiddenSteps].map((step) => [step.id, step]),
);

export type StepId = (typeof steps)[number]["id"];

/** The team steps in use right now: the one team whose work is being done. */
let teamSteps = new Map<string, StepDefinition>();

/**
 * Makes these team steps the ones `getStep` knows, replacing any before. Call it with the
 * team's saved steps before working on that team's automations (in Convex, at the start
 * of the function; in the browser, whenever the team's list arrives).
 */
export function setTeamSteps(saved: SavedTeamStep[]): void {
  teamSteps = new Map(
    saved.map((one) => {
      const definition = teamStepDefinition(one);
      return [definition.id, definition];
    }),
  );
}

/** The team steps `setTeamSteps` was given last. */
export function currentTeamSteps(): StepDefinition[] {
  return [...teamSteps.values()];
}

/** Whether a step is one only other steps send, never one a person adds. */
export function isHiddenStep(id: string): boolean {
  return hiddenSteps.some((step) => step.id === id);
}

export function getStep(id: string): StepDefinition | undefined {
  return byId.get(id) ?? teamSteps.get(id);
}

export function stepsByCategory(): Record<string, StepDefinition[]> {
  const grouped: Record<string, StepDefinition[]> = {};
  for (const step of allSteps) (grouped[step.category] ??= []).push(step);
  return grouped;
}

/**
 * The longest a Wait can hold a run (6 days). A link to an uploaded file stops working
 * after a week, so a longer wait would hand the next step a file it can no longer open.
 * An Approval's time limit is held to it too.
 */
export const MAX_WAIT_MS = 6 * 86_400_000;

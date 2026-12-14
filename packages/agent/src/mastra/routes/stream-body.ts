// What POST /agent-controller/stream accepts, checked before anything reaches the
// session. The body comes from the browser, and the server may face the internet.
//
// Attachments are the risky part. sendMessage hands each file to Mastra, and Mastra
// DOWNLOADS any file given as an http(s) URL (`downloadAssetsFromMessages`). An
// unchecked `url` would let a caller make the server fetch an internal address. And media
// never goes in a database. So a file is only a link to one of the team's uploads
// (`takewon-file:<upload id>`), read from the bucket as the person asking at each model
// call (takewon/chat-files.ts), and the route's whole body is capped too.

import type { registerApiRoute } from '@mastra/core/server';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { readConnectorsOff } from '../lib/connectors-off';
import { isTimeZone } from '../lib/time-zone';
import { parseTry } from '../lib/try-it';
import { uploadIdOf } from '../takewon/chat-files';

/** The media types a composer attachment may have: what the models read, and videos. */
export const ATTACHMENT_MEDIA_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;

/** At most this many files per message. */
export const MAX_ATTACHMENTS = 4;

/** The route's body cap: the files are links, so a message is only words. */
export const STREAM_BODY_LIMIT = 1024 * 1024;

/** Mastra's middleware type, from the hono copy @mastra/core uses. */
type RouteMiddleware = Exclude<
  NonNullable<Parameters<typeof registerApiRoute>[1]['middleware']>,
  unknown[]
>;

/**
 * Hono middleware for the route: a bigger body gets a 413 instead of reaching the
 * handler. (Custom API routes don't get Mastra's own `server.bodySizeLimit`, so the
 * route sets its own.)
 *
 * It does NOT bound memory. Mastra's server-wide context middleware runs before any
 * route middleware and reads every JSON POST body in full (it looks for a
 * `requestContext` field), so an oversized body is already in memory when this runs.
 * A server on the internet needs a body-size cap in front of it, at the reverse proxy
 * (README, Deployment).
 *
 * Typed as Mastra's middleware because a project's `hono` can be a different 4.x copy
 * from the one @mastra/core resolves, and the two copies' types never match each other.
 * At runtime it is the same Hono middleware.
 */
export const streamBodyLimit = bodyLimit({
  maxSize: STREAM_BODY_LIMIT,
  onError: (c) => c.json({ error: 'Request body too large' }, 413),
}) as unknown as RouteMiddleware;

/** An optional field: a missing value and an explicit `null` both read as absent. */
const absent = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((v) => v ?? undefined);

const attachment = z.object({
  // Only a link to an upload. No data:, http(s), blob:, file: or any other scheme.
  url: z.string().refine((url) => uploadIdOf(url) !== null, {
    message: 'url must be a link to an upload (takewon-file:<id>)',
  }),
  mediaType: z.enum(ATTACHMENT_MEDIA_TYPES),
  filename: absent(z.string().max(255)),
});

/**
 * The browser's IANA time zone. Optional, and never a reason to refuse a turn: a zone
 * `Intl` doesn't know reads as absent, and the turn falls back to `DEFAULT_TIMEZONE`.
 */
export const timeZone = z
  .unknown()
  .optional()
  .transform((v) => (isTimeZone(v) ? v : undefined));

export const streamBodySchema = z
  .object({
    text: absent(z.string()),
    // null on a new chat: the web hook sends its thread ref as it is, and a new
    // conversation has none yet.
    threadId: absent(z.string()),
    model: absent(z.string()),
    // The composer's Plan toggle: 'plan' | 'chat'. Unknown ids are ignored later.
    mode: absent(z.string()),
    webSearch: absent(z.boolean()),
    // The browser's IANA time zone, for today's date (lib/turn-context.ts).
    timeZone,
    // Connectors the person turned off for this chat (lib/connectors-off.ts). Odd entries
    // are dropped, never a reason to refuse the turn.
    connectorsOff: z.unknown().optional().transform(readConnectorsOff),
    // The composer's attachments (FileUIPart), each already sent to the team's bucket,
    // `url` its link.
    files: absent(z.array(attachment).max(MAX_ATTACHMENTS)),
    // The Agent page's Try It panel: the draft, or a version number (lib/try-it.ts).
    try: z.unknown().optional().transform(parseTry),
  })
  // Whitespace-only text is no text; real text is passed on as typed.
  .transform((body) => ({ ...body, text: body.text?.trim() ? body.text : '' }))
  // An attachment alone is a message too (the composer sends an image with no text).
  .refine((body) => body.text !== '' || (body.files?.length ?? 0) > 0, {
    message: 'text or files is required',
  });

export type StreamBody = z.infer<typeof streamBodySchema>;

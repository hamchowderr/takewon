import { ModelRouterLanguageModel } from "@mastra/core/llm";
import type { RequestContext } from "@mastra/core/request-context";
import { TURN_USER_KEY } from "../lib/turn-user";
import { dash, dashFor } from "./convex";

/**
 * Files attached in the chat live in the team's bucket, as uploads, never in the agent's
 * database. A message keeps only a link to the upload, `takewon-file:<upload id>`.
 *
 * The chat model is wrapped (`withChatFiles`) so that link counts as a URL the model takes:
 * Mastra then leaves it alone instead of trying to download it while it builds the prompt.
 * Just before each model call the wrapper swaps every link in the prompt for the file's
 * bytes, read from the bucket through a fresh signed link the dashboard makes for the
 * person asking (so an upload of another team is refused there). Only that one call's
 * prompt changes; the stored messages, traces and memory keep the link.
 */

export const CHAT_FILE_SCHEME = "takewon-file:";

/** A Convex document id: lowercase letters and digits. */
const UPLOAD_ID = /^[a-z0-9]{10,64}$/;

/** The upload a chat file link points at, or null for anything else. */
export function uploadIdOf(data: unknown): string | null {
  const text = data instanceof URL ? data.href : typeof data === "string" ? data : null;
  if (!text?.startsWith(CHAT_FILE_SCHEME)) return null;
  const id = text.slice(CHAT_FILE_SCHEME.length);
  return UPLOAD_ID.test(id) ? id : null;
}

/** The link a message keeps for an upload. */
export function chatFileLink(uploadId: string): string {
  return `${CHAT_FILE_SCHEME}${uploadId}`;
}

/** Media types the chat models read. Anything else (a video) reaches them as a note. */
const MODEL_READS = /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/(plain|markdown|csv))$/;

/** Reads a team upload's bytes as the person asking. Tests stand in for it. */
export type ReadUpload = (userId: string, uploadId: string) => Promise<Uint8Array>;

const readThroughDashboard: ReadUpload = async (userId, uploadId) => {
  const { client } = dashFor(userId);
  const link: string = await client.action(dash.storage.linkFor, { uploadId });
  const response = await fetch(link);
  if (!response.ok) throw new Error(`The bucket answered ${response.status}.`);
  return new Uint8Array(await response.arrayBuffer());
};

let readUpload: ReadUpload = readThroughDashboard;

/** For tests: read uploads without a dashboard or bucket. Pass nothing to undo. */
export function useReadUploadForTests(read?: ReadUpload): void {
  readUpload = read ?? readThroughDashboard;
  cache.clear();
}

// The same files come back on every step and turn of a chat: keep the last few in memory
// (bytes only, never written anywhere) instead of reading the bucket each time.
const CACHE_BYTES = 64 * 1024 * 1024;
const cache = new Map<string, Uint8Array>();

function remember(key: string, bytes: Uint8Array): void {
  cache.delete(key);
  cache.set(key, bytes);
  let total = 0;
  for (const value of cache.values()) total += value.byteLength;
  for (const [oldest, value] of cache) {
    if (total <= CACHE_BYTES) break;
    cache.delete(oldest);
    total -= value.byteLength;
  }
}

async function bytesOf(userId: string, uploadId: string): Promise<Uint8Array> {
  const key = `${userId}:${uploadId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const bytes = await readUpload(userId, uploadId);
  remember(key, bytes);
  return bytes;
}

type Part = { type: string; data?: unknown; mediaType?: string; filename?: string };
type Message = { role: string; content: unknown };

function note(part: Part, uploadId: string, why: string): Part {
  const name = part.filename ? `"${part.filename}"` : "A file";
  return { type: "text", text: `[${name} (upload ${uploadId}) is in the Library. ${why}]` } as Part;
}

/** The prompt with every chat file link swapped for the file, or a note when it can't be read. */
export async function withFileBytes<P extends readonly Message[]>(
  prompt: P,
  userId: string | undefined,
): Promise<P> {
  const out = await Promise.all(
    prompt.map(async (message) => {
      if (!Array.isArray(message.content)) return message;
      const content = await Promise.all(
        (message.content as Part[]).map(async (part) => {
          if (part.type !== "file") return part;
          const uploadId = uploadIdOf(part.data);
          if (!uploadId) return part;
          if (!MODEL_READS.test(part.mediaType ?? "")) {
            return note(part, uploadId, "Work on it with the Library tools.");
          }
          if (!userId) return note(part, uploadId, "It can't be opened outside takewon.");
          try {
            return { ...part, data: await bytesOf(userId, uploadId) };
          } catch {
            return note(part, uploadId, "It could not be opened: it may have been removed.");
          }
        }),
      );
      return { ...message, content };
    }),
  );
  return out as unknown as P;
}

type CallOptions = { prompt: readonly Message[] };
type Model = {
  readonly specificationVersion: string;
  readonly provider: string;
  readonly modelId: string;
  readonly supportedUrls:
    | Record<string, RegExp[]>
    | PromiseLike<Record<string, RegExp[]>>;
  doGenerate(options: CallOptions): PromiseLike<unknown>;
  doStream(options: CallOptions): PromiseLike<unknown>;
};

/**
 * `model` reading chat file links: it takes them as URLs (so Mastra never downloads one),
 * and each call's prompt gets the files' bytes, read as the turn's person.
 */
export function withChatFiles<M extends Model>(
  model: M,
  requestContext: Pick<RequestContext, "get"> | undefined,
): M {
  const user = requestContext?.get(TURN_USER_KEY);
  const userId = typeof user === "string" ? user : undefined;
  const swap = async <O extends CallOptions>(options: O): Promise<O> => ({
    ...options,
    prompt: await withFileBytes(options.prompt, userId),
  });
  return new Proxy(model, {
    // Read everything else off the model itself, never through the proxy: a model class
    // with private fields (#model) throws when a getter or method runs with the proxy as
    // `this`.
    get(target, property) {
      if (property === "supportedUrls") {
        return Promise.resolve(target.supportedUrls).then((urls) => ({
          ...urls,
          "*/*": [...(urls["*/*"] ?? []), /^takewon-file:/],
        }));
      }
      if (property === "doGenerate" || property === "doStream") {
        return async (options: CallOptions) => target[property](await swap(options));
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** A model id or config, as Mastra's model router takes it, reading chat file links. */
export function chatModel(
  config: ConstructorParameters<typeof ModelRouterLanguageModel>[0],
  requestContext: Pick<RequestContext, "get"> | undefined,
) {
  return withChatFiles(new ModelRouterLanguageModel(config), requestContext);
}

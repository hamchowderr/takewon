// Downloads the local embedding model (fast-bge-small-en-v1.5) while the image is built,
// so the first message after the agent starts doesn't wait ~10 s for it. @mastra/fastembed
// keeps models in ~/.cache/mastra/fastembed-models and downloads one on first use.
// Hugging Face sometimes answers 429 (too many requests) to CI runners, so a failed
// download is tried again after a pause; @mastra/fastembed forgets a failed load.
//   node scripts/warm-embedder.mjs
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** Loads the model up to `attempts` times, waiting pauseMs, then twice that, and so on. */
export async function warmEmbedder({ embed, wait, log, attempts = 5, pauseMs = 15_000 }) {
  for (let attempt = 1; ; attempt++) {
    try {
      const { embeddings } = await embed(["warm up"]);
      if (embeddings[0]?.length !== 384) throw new Error("The embedding model did not load");
      return;
    } catch (error) {
      if (attempt >= attempts) throw error;
      const pause = pauseMs * attempt;
      log(
        `Loading the embedding model failed (try ${attempt} of ${attempts}): ${error?.message}. Trying again in ${pause / 1000} s.`,
      );
      await wait(pause);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { fastembed } = await import("@mastra/fastembed");
  await warmEmbedder({
    embed: (values) => fastembed.doEmbed({ values }),
    wait: (ms) => sleep(ms),
    log: (line) => console.warn(line),
  });
  console.log("Embedding model ready");
}

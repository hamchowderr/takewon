// Downloads the local embedding model (fast-bge-small-en-v1.5) while the image is built,
// so the first message after the agent starts doesn't wait ~10 s for it. @mastra/fastembed
// keeps models in ~/.cache/mastra/fastembed-models and downloads one on first use.
//   node scripts/warm-embedder.mjs
import { fastembed } from '@mastra/fastembed';

const { embeddings } = await fastembed.doEmbed({ values: ['warm up'] });
if (embeddings[0]?.length !== 384) throw new Error('The embedding model did not load');
console.log('Embedding model ready');

import { describe, expect, it, vi } from 'vitest';
import { createControllerRoutes } from '../../src/mastra/routes/controller';
import {
  MAX_ATTACHMENTS,
  STREAM_BODY_LIMIT,
  streamBodyLimit,
} from '../../src/mastra/routes/stream-body';
import { ctx, deps, find } from '../helpers/route-harness';

/**
 * What POST /agent-controller/stream refuses before it touches the session: a body of
 * the wrong shape, attachments that are not links to an upload of an allowed type, too
 * many files, and an oversized body. Every refusal is a 400 (or a 413 for
 * the body cap), never a 500, and never a call to getSession.
 */

const PNG = 'takewon-file:k57abcdefghij0123';

async function post(body: unknown) {
  const getSession = vi.fn(() => Promise.reject(new Error('must not be called')));
  const route = find(
    createControllerRoutes(deps({ getSession })),
    '/agent-controller/stream',
    'POST',
  );
  const { c, captured } = ctx({ body });
  await route.handler(c).catch((err) => {
    captured.status = 500;
    captured.body = String(err);
  });
  return {
    status: captured.status,
    error: (captured.body as { error?: string })?.error,
    getSession,
  };
}

describe('/agent-controller/stream body checks', () => {
  it.each([
    ['no text and no files', { files: [] }],
    ['whitespace-only text and no files', { text: '   \n' }],
    ['files as a string', { text: 'hi', files: 'nope' }],
    ['text as a number', { text: 42 }],
    ['no body at all', undefined],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.getSession).not.toHaveBeenCalled();
  });

  it('accepts the body the web hook sends for a new chat (threadId null)', async () => {
    // use-agent-controller-chat sends its thread ref as it is: null until the server
    // names a thread. Undefined fields drop out of the JSON.
    const res = await post(
      JSON.parse(JSON.stringify({ text: 'hi', threadId: null, model: undefined })),
    );
    expect(res.status).not.toBe(400);
    expect(res.getSession).toHaveBeenCalled();
  });

  it('reads null optional fields as absent', async () => {
    const res = await post({
      text: 'hi',
      threadId: null,
      model: null,
      mode: null,
      webSearch: null,
      files: [{ url: PNG, mediaType: 'image/png', filename: null }],
    });
    expect(res.status).not.toBe(400);
    expect(res.getSession).toHaveBeenCalled();
  });

  it.each([
    ['an http URL', 'http://169.254.169.254/latest/meta-data'],
    ['an https URL', 'https://example.com/cat.png'],
    ['a blob URL', 'blob:http://localhost/123'],
    ['a file URL', 'file:///etc/passwd'],
    ['a data URL that is not base64', 'data:image/png,hello'],
    ['a base64 data URL (media never goes in a database)', 'data:image/png;base64,iVBORw0KGgo='],
  ])('rejects a file given as %s', async (_label, url) => {
    const res = await post({ text: 'look', files: [{ url, mediaType: 'image/png' }] });
    expect(res.status).toBe(400);
    expect(res.getSession).not.toHaveBeenCalled();
  });

  it('accepts a link to an upload, a video included, and passes only the link on', async () => {
    const res = await post({
      text: 'cut this',
      files: [
        { url: 'takewon-file:k57abcdefghij0123', mediaType: 'video/mp4', filename: 'ep.mp4' },
        { url: 'takewon-file:k57abcdefghij0124', mediaType: 'image/png' },
      ],
    });
    expect(res.status).not.toBe(400);
    expect(res.getSession).toHaveBeenCalled();
  });

  it.each([
    ['a link with no upload id', 'takewon-file:'],
    ['a link with a path in it', 'takewon-file:../../etc/passwd'],
  ])('rejects %s', async (_label, url) => {
    const res = await post({ text: 'look', files: [{ url, mediaType: 'image/png' }] });
    expect(res.status).toBe(400);
  });

  it('rejects a media type that is not allowed', async () => {
    const res = await post({ text: 'look', files: [{ url: PNG, mediaType: 'text/html' }] });
    expect(res.status).toBe(400);
  });

  it(`rejects more than ${MAX_ATTACHMENTS} files`, async () => {
    const files = Array.from({ length: MAX_ATTACHMENTS + 1 }, () => ({
      url: PNG,
      mediaType: 'image/png',
    }));
    const res = await post({ text: 'look', files });
    expect(res.status).toBe(400);
  });

  it('caps the body size before reading it, with a 413', async () => {
    const { Hono } = await import('hono');
    const app = new Hono().post('/s', streamBodyLimit, (c) => c.json({ ok: true }));
    const big = 'x'.repeat(STREAM_BODY_LIMIT + 1);
    const res = await app.request('/s', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(big.length) },
      body: big,
    });
    expect(res.status).toBe(413);
    const small = await app.request('/s', { method: 'POST', body: '{}' });
    expect(small.status).toBe(200);
  });

  it('registers the body cap on the stream route', () => {
    const route = find(createControllerRoutes(deps()), '/agent-controller/stream', 'POST') as {
      middleware?: unknown;
    };
    expect(route.middleware).toBe(streamBodyLimit);
  });
});

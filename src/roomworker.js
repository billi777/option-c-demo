// Unpacks the shape file of a detailed room beside the page, so walking does not halt while a room arrives (ADR 0121).
import { unpack } from './roomshapes.js';

self.onmessage = async ({ data: { n, blob, head } }) => {
  try {
    const parts = unpack(new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), head);
    self.postMessage({ n, parts }, parts.flatMap((p) => [p.pos.buffer, p.nor.buffer, p.uv.buffer, p.light.buffer, p.ix.buffer]));
  } catch (e) { self.postMessage({ n, error: String(e?.message ?? e) }); }
};

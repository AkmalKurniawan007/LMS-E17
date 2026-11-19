import 'server-only';
import { processMidtransNotification, type MidtransDependencies } from './midtrans-checkout.server';
const MAX_BYTES = 65536;
/** Bounded entrypoint. Deadline is shortened only by server-side tests. */
export async function handleMidtransWebhook(request: Request, deps: MidtransDependencies & {deadlineMs?: number} = {}): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method Not Allowed', {status:405});
  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = async () => {
    const length = request.headers.get('content-length');
    if (length !== null && !/^\d+$/.test(length)) return new Response('Malformed payload', {status:400});
    if (length !== null && Number(length) > MAX_BYTES) return new Response('Payload too large', {status:413});
    if (!request.body) return new Response('Missing payload', {status:400});
    reader = request.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    try {
      for (;;) {
        if (controller.signal.aborted) throw new Error('Deadline exceeded');
        const part = await reader.read(); if (part.done) break;
        size += part.value.byteLength;
        if (size > MAX_BYTES) { void reader.cancel().catch(() => {}); return new Response('Payload too large', {status:413}); }
        chunks.push(part.value);
      }
    } catch { return new Response('Retry notification', {status:503}); }
    let payload: unknown;
    try {
      payload = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks)));
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Object required');
    } catch { return new Response('Malformed payload', {status:400}); }
    if (controller.signal.aborted) return new Response('Retry notification', {status:503});
    try {
      const result = await processMidtransNotification(payload, {...deps, signal:controller.signal});
      if (controller.signal.aborted) return new Response('Retry notification', {status:503});
      return new Response(result.status === 200 ? 'OK' : 'Invalid notification', {status:result.status});
    } catch { return new Response('Retry notification', {status:503}); }
  };
  const deadline = new Promise<Response>(resolve => {
    timer = setTimeout(() => { controller.abort(); void reader?.cancel().catch(() => {}); resolve(new Response('Retry notification', {status:503})); }, Math.min(10000, Math.max(1, deps.deadlineMs ?? 10000)));
  });
  try { return await Promise.race([work(), deadline]); }
  finally { clearTimeout(timer); controller.abort(); }
}

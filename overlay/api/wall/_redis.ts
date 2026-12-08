/** One Redis command through the stack's REST proxy, for the wall routes' own small keys. */
export async function redis(command: string[]): Promise<unknown> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('redis not configured');
  const resp = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(4000),
  });
  if (!resp.ok) throw new Error(`redis status ${resp.status}`);
  return (await resp.json() as { result?: unknown }).result;
}

/** Constant-time comparison for the token the homelab jobs send. */
export function sameToken(given: string, expected: string): boolean {
  if (!expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < given.length; index += 1) diff |= given.charCodeAt(index) ^ expected.charCodeAt(index);
  return diff === 0;
}

/** Printable text only: these strings come from outside and are shown on the wall as they are. */
export function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/[^\p{L}\p{N}\p{P}\p{Zs}+<>=$€%°]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

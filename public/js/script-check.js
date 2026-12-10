// Ask the server whether pre/post-processor scripts are valid JavaScript (POST
// /api/check-scripts). The page itself cannot compile code: its Content-Security-Policy
// has no eval (server/security-headers.js). The server checks the way the generator does.
//
// scripts: [{ code, post }] → [null | { message, line, column }], one per script, or
// null when the server could not be asked (offline, aborted): then nothing is known.
export async function checkScripts(scripts, { signal } = {}) {
  if (!scripts.some(item => String(item.code || '').trim())) return scripts.map(() => null);
  try {
    const res = await fetch('/api/check-scripts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scripts: scripts.map(item => ({ code: String(item.code || ''), post: !!item.post })) }),
      signal,
    });
    if (!res.ok) return null;
    const { results } = await res.json();
    return Array.isArray(results) && results.length === scripts.length ? results : null;
  } catch {
    return null;
  }
}

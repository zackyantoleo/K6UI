// A scheduled run waits here, before k6 exists: no temp folder, no process, only a timer.
//
// waitForStart(startAt, { signal, onTick }) resolves true once `startAt` (epoch ms) is
// reached and false when `signal` aborts first (the client left). It checks the wall
// clock on every step instead of trusting one long timer, so a machine that slept past
// `startAt` starts at once when it wakes. onTick(remainingMs) is called now and about
// every `tickMs` until then, which also keeps the event stream alive for proxies.
export function waitForStart(startAt, { signal, onTick, tickMs = 1000, now = Date.now } = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    let timer = null;
    const finish = (reached) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(reached);
    };
    const onAbort = () => finish(false);
    signal?.addEventListener("abort", onAbort, { once: true });

    const step = () => {
      const remaining = startAt - now();
      if (remaining <= 0) {
        finish(true);
        return;
      }
      onTick?.(remaining);
      timer = setTimeout(step, Math.min(tickMs, remaining));
    };
    step();
  });
}

// Response headers that keep other web pages from using K6UI's own page.
//
// The API guard (api-guard.js) stops a page on another site from calling the API, but
// K6UI's page shown inside a frame on that site is K6UI's own origin: its requests are
// same-origin and pass. The other site could then lay its own content over the frame
// and trick a click on Run, Send once or New project (clickjacking). So the page may
// not be framed at all: `frame-ancestors 'none'`, and X-Frame-Options for browsers
// that predate it.
//
// The rest of the policy is a second line behind rendering project data and responses
// with textContent: the page runs only K6UI's own script files (no inline script, no
// event handler attributes, no eval), uses only its own style sheets, and talks only to
// its own server. Icons are CSS masks with data: images, hence `img-src data:`.

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function securityHeaders(_req, res, next) {
  res.set({
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
  });
  next();
}

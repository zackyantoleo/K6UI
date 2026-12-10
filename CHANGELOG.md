# Changelog

All notable changes to K6UI are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Syntax check for bodies and scripts:** while you type, the Body tab says whether a JSON
  body is valid, and the Scripts tab whether each pre/post-processor is valid JavaScript.
  A problem shows its line and column in plain words (for example "Remove the comma
  before }"), with **Go to it** to put the cursor there. `{{variables}}` are allowed where a
  JSON value goes. A body counts as JSON when its `Content-Type` says so, when it is a gRPC
  message, or (with no `Content-Type`) when it starts with `{` or `[`. Scripts are checked
  by the server (`POST /api/check-scripts`) the same way the generator checks them.
  "Before you run" and the Run Test window list a body that is not valid JSON (to look at)
  and a script that is not valid JavaScript (a problem: the test cannot start), each with a
  button to the field. Only the syntax is checked, not what the code does when it runs.
- **Line numbers in the body and script editors:** the line of a problem is marked in the
  margin and across the editor, with a mark under its column. Lines no longer wrap in these
  editors (scroll sideways for a long line), so each number matches one line of text.
- An error in a pre/post-processor script now names its line and column.

### Changed

- **Outcomes moved into Checks:** a request's outcome rules are now **Response labels**,
  the last part of the **Checks** tab, under Success statuses and the response checks.
  Everything that judges a response is in one place, and the tab bar is one tab shorter.
  The tabs now read Headers, Body, Extract, Scripts, Checks, Save CSV, Settings.
  The part is one line with **+ Label responses** until it is used. The Checks badge counts
  response checks and labelled rules together. Saved projects do not change.
- **Count a labelled status as a success in one click:** when a label rule names a status
  that still counts as a failed request (a 400 "quota reached", say), a note under the rules
  says so, with **Count 400 as success** to add it to Success statuses. It replaces the
  "Use statuses from outcome rules" button. An empty list starts from 200–399 (2xx,3xx), so
  nothing that counted before stops counting; 5xx is never offered.
- **Shorter on-screen text:** hints and notes across the app are now one short line each.
  The detail they held moved into the **?** buttons and the Glossary; the warnings about
  secrets stay.

### Removed

- The "Make sure this is not production" item of *Before you run* and the Run Test window.
  The target is already shown there (and the base URLs in the Run Test window), so the
  guess from the host name only repeated it.

### Fixed

- On a desktop, a long flow no longer lets the page scroll past the app into blank space.
  Screen-reader-only texts (such as "Enabled" on each request) took their place in the
  scrolled workspace but belonged to the page, which they made taller.

## [1.3.0] - 2026-12-10

Everything since `v1.2.0` (pull requests #65 to #69).

### Upgrade notes

- **Environment variables in scripts:** pre/post-processor scripts no longer see the
  environment K6UI was started with, so `__ENV.NAME` is `undefined` in them. To give
  scripts a variable, name it when you start K6UI:
  `K6UI_SCRIPT_ENV=API_TOKEN,BASE_URL npm start`. Proxy settings, certificates and
  `K6_*` options still reach k6 as before. (#65)

### Added

- **A check before every run:** pressing **Run Test** (the top bar or the results toolbar) now
  opens a window with what is about to be sent: the total number of
  requests, how many endpoints and which base URLs, the load profile (most users at once,
  duration, a chart) and when it starts. **Run test** starts the run; Cancel, Escape or a click
  outside leaves everything as it was. A timed test cannot know its total in advance, so it
  reads *Up to about N* when the users pause between requests and *Not fixed* when they do
  not; iterations and race burst runs show the exact number. Nothing is sent until you confirm,
  and nothing is saved in the project.
  Above its buttons the window lists what *Before you run* would flag (a target that may be
  production, a `{{variable}}` that would be sent as plain text, no pass/fail goal), each with
  its button to the place that fixes it; with a problem among them the button reads **Run
  anyway**. **Run test** under the *Before you run* checklist starts straight away, without
  the window. (#67)
- **A `k6ui` command:** after `npm link` in the cloned folder (or `npm install -g
  github:zackyantoleo/K6UI`), typing `k6ui` in any terminal starts K6UI. `--port`, `--host`,
  `--version` and `--help` work; a port that is taken or a bad option gets a plain message
  and a non-zero exit code. `npm start` and the `PORT` / `HOST` variables work as before. (#68)
- **Start at a set time:** Load & goals has a *When to start* card. Switch on *Wait for a
  set time*, pick a date and time (up to 7 days ahead), press Run Test, and the first
  request goes out at that time. Until then Run & Results shows *Waiting for the start
  time* and no k6 process exists; *Before you run* lists the start time, and Stop cancels
  the wait. K6UI does the waiting, so the tab must stay open. A start time in the past, one
  more than 7 days away, or a server without k6 is refused when you press Run, not at the
  start time. `POST /api/run` takes an optional `startAt` (epoch milliseconds) and sends
  `waiting` events until k6 starts. The time is not saved in the project and the
  generated script is unchanged. (#66)

### Changed

- **No usage statistics:** runs start k6 with `--no-usage-report`, as Send once
  already did, so K6UI no longer sends k6's anonymous usage statistics to Grafana Labs. (#65)
- **Sharing on a network:** the start warning for `HOST=0.0.0.0` and a new README
  section, "Sharing K6UI on a network", say what a shared K6UI does not have: no
  sign-in, no limit on VUs or duration, tests that reach the machine's own loopback
  services and internal network, scripts that read the environment variables named
  in `K6UI_SCRIPT_ENV`, no DNS rebinding check and no HTTPS. (#65)
- **README:** new screenshots of the current interface (request tabs, near-black
  theme, version in the sidebar), a *Check before you run* section with the run
  window and a scheduled start, the request record limit, and the `k6ui` command in
  the feature list and project structure. (#69)

### Security

- **No framing by other sites:** every response sends a `Content-Security-Policy`
  (`frame-ancestors 'none'`; only K6UI's own scripts, styles and server) and
  `X-Frame-Options: DENY`. Before, another site could show K6UI in a frame, where its
  requests count as K6UI's own, and trick a click on Run or Send once. (#65)
- **Scripts no longer read your environment:** k6 starts with
  `--include-system-env-vars=false`, so `__ENV` holds only the variables named in
  `K6UI_SCRIPT_ENV`, in a run and in Send once. Before, the scripts of a project file
  from someone else could read every environment variable of the shell K6UI was
  started from (cloud keys, tokens) and send them anywhere. (#65)

## [1.2.0] - 2026-12-03

Everything since `v1.1.0` (pull requests #61 and #63).

### Upgrade notes

- **Update check:** the K6UI server now asks the GitHub API, at most once a day,
  whether a newer release is out. It is the only call to the internet the server
  makes itself: one GET with `User-Agent: K6UI/<version>`, nothing about your
  projects or tests. Start K6UI with `K6UI_UPDATE_CHECK=0` to turn it off. (#63)

### Added

- **Update notice:** the sidebar shows the running version and, when a newer
  release is out, a notice you can dismiss. The server asks the GitHub API at most
  once a day; `K6UI_UPDATE_CHECK=0` turns it off. (#63)
- **About page:** click the version at the bottom of the sidebar (Simple or
  Advanced) for what K6UI is, who made it, the K6UI and k6 versions, whether an
  update is out, links to the repository, releases and issues, the license and what
  leaves your machine. (#63)
- **License notices:** a `NOTICE` file (copyright, AGPL-3.0-only, commercial
  licenses, the k6 / Grafana trademark note), a `REUSE.toml` that declares the
  copyright and license of every file (with the license text in `LICENSES/`), and a
  `.mailmap` that shows the author's commit identities as one. (#61)

## [1.1.0] - 2026-11-25

Everything since `v1` (pull requests #16–#59).

### Upgrade notes

- **License:** K6UI is licensed under **AGPL-3.0-only**. If you share or host a
  modified version, read the License section of the README. (#56)
- **Local-only server:** the server now listens on `127.0.0.1` and answers only
  requests addressed to `localhost` / `127.0.0.1`. To reach it from other machines on
  purpose, start it with `HOST=0.0.0.0 npm start`, on a trusted network only. (#53)
- **Project files:** projects are saved as schema version 2. Older files open and
  migrate on their own; nothing to do. (#17)
- **Request editor:** it is a tab bar again (Headers, Body, Checks, Extract,
  Save CSV, Outcomes, Scripts, Settings). "Wait after" lives in Settings, and success
  statuses live in Checks. (#59)

### Added

- **Simple and Advanced modes:** one project, two layouts. Advanced adds a request
  outline with groups next to the editor. (#23, #52)
- **Import:** k6 scripts (#25) and JMeter `.jmx` test plans (#26, #27) open as
  editable projects.
- **Test data:** CSV data files that feed one row per iteration, with drag and drop
  onto one Test data page (#27, #46), plus a variables panel with `{{` suggestions
  and "not available yet" warnings (#45).
- **Flow control:** request groups (#22) with "run only if" conditions,
  extraction defaults, and an iterations load mode (#27).
- **Save to CSV:** save values during a run, then download them or use them as
  a data file. (#27)
- **Send once:** send one request and click a JSON value to extract it as
  `{{name}}`. (#49)
- **Outcomes:** label every response with outcome rules (#35), set limits on the
  label counts that become k6 thresholds (#36), and follow the counts live during a
  run (#38). Also expected statuses per request and `{{$outcome}}` (#37).
- **Race burst load mode:** a planned send time per VU, warm-up and late-VU
  tracking (#39), with evidence in the results: per-VU send records, a Race card and
  a Gantt chart (#40).
- **Run & Results:**
  - a check before the run and a verdict in plain words (#48)
  - recorded request payloads and responses (#28)
  - "Hide secrets" for recorded requests (#29)
  - a Requests table you can sort (#31)
  - "Copy as cURL" for a recorded request (#41)
  - a run report download as HTML or JSON (#32)
- **Configurable request record limit:** "Keep the newest N records" (1–10,000,
  default 500) in Before you run. (#59)
- **Guided start:** load presets, starter checks, beginner help and a first-run
  screen (#19, #43, #47, #49).
- **Nothing lost on refresh:** the project is kept in the browser, so a refresh or
  a closed tab loses nothing. (#51)

### Changed

- A UI revamp with near-black surfaces and a k6UI wordmark logo (#28, #58). Text
  contrast now meets WCAG AA (#23).
- Before/After sub-requests are replaced by plain request ordering. Older projects
  convert on their own. (#28)
- CSV data file values and request headers are trimmed. (#30)
- JSON is read with `res.json()`, and request logs are budgeted per VU. (#34)
- The Requests table, live log, browser draft and data files are lighter on memory
  and CPU. (#55)

### Fixed

- **Stop** now stops k6 on the server; before, a run kept going until its duration
  ended. (#23)
- Opening a project resets unused load modes. (#42)
- In generated scripts:
  - a response without a body no longer ends the iteration with a `TypeError`
  - header names use Go's canonical form
  - extraction names the script already uses are rejected, instead of breaking the
    script (#55)
- The k6 output parser keeps request records that hold special characters, and
  keeps UTF-8 text that is split across chunks. (#53)

### Security

- The server is local-only and checks the `Host` header, which blocks DNS
  rebinding. (#53)
- `/api` refuses cross-site requests, allows at most 2 runs at once, and caps
  buffered output. (#55)
- Generated scripts can no longer be broken into by URLs, names or regexes that
  contain code. (#53, #55)
- Express dependencies were updated to clear npm audit advisories. (#24)

## [1.0.0] - 2026-08-28

The first tagged release (`v1`): a web UI that builds and runs k6 load tests without
code. It covers HTTP and gRPC requests, global variables and headers,
pre-processor and post-processor scripts, cURL import, a live log, and a baseline
of characterization tests.

[Unreleased]: https://github.com/zackyantoleo/K6UI/compare/v1.3.0...HEAD
[1.3.0]: https://github.com/zackyantoleo/K6UI/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/zackyantoleo/K6UI/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/zackyantoleo/K6UI/compare/v1...v1.1.0
[1.0.0]: https://github.com/zackyantoleo/K6UI/releases/tag/v1

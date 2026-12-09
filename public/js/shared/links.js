// Every web address K6UI links to, in one place: the About page, the update notice and
// server/update-check.js read them from here. A new link (a donation page, a profile)
// is one entry here and one `data-link` anchor on the About page.
const REPOSITORY = 'https://github.com/zackyantoleo/K6UI';

export const LINKS = Object.freeze({
  creator:       'https://github.com/zackyantoleo',
  repository:    REPOSITORY,
  readme:        `${REPOSITORY}#readme`,
  releases:      `${REPOSITORY}/releases`,
  latestRelease: `${REPOSITORY}/releases/latest`,
  changelog:     `${REPOSITORY}/blob/main/CHANGELOG.md`,
  newIssue:      `${REPOSITORY}/issues/new`,
  license:       `${REPOSITORY}/blob/main/LICENSE`,
});

// A release page of this repository (the update check links only to one of these).
export const RELEASE_PAGE_PREFIX = `${LINKS.releases}/`;
export const isReleasePage = url => typeof url === 'string' && url.startsWith(RELEASE_PAGE_PREFIX);

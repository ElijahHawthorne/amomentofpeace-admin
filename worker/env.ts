export interface Env {
  // Set in wrangler.jsonc "vars"
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_BRANCH: string;
  CONTENT_PATH: string;
  SITE_URL: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;

  // Secret: `npx wrangler secret put CONTENT_REPO_TOKEN`
  CONTENT_REPO_TOKEN: string;

  // Local development only (.dev.vars). Ignored unless the request is to localhost.
  DEV_AUTH_EMAIL?: string;
  // Local testing only: point at a fake GitHub API (see scripts/mock-github.mjs).
  GITHUB_API_URL?: string;
}

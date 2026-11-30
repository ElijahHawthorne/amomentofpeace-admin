# Site Editor for A Moment of Peace

A small content management system that lets a non-technical business owner edit her massage therapy website (business details, services and prices, hours, About text) without touching code.

Live site: https://amomentofpeacespa.com · Editor: `admin.amomentofpeacespa.com` (login required)

## How it works

```
 admin.amomentofpeacespa.com                      GitHub                         Cloudflare
┌─────────────────────────────┐            ┌──────────────────────┐        ┌───────────────────┐
│ Cloudflare Access (login)   │            │ MomMassageWebsite    │  push  │ GitHub Actions    │
│   ↓ signed JWT              │   commit   │   content/site.json  │ ─────▶ │ builds Next.js    │
│ React editor ──▶ Worker API │ ─────────▶ │                      │        │ → deploys site    │
│   (validates with zod)      │  REST API  └──────────────────────┘        └───────────────────┘
└─────────────────────────────┘
```

- **Content lives in Git.** The site's editable content is one JSON file in the site repo. The site is a static Next.js export, so there's no database. Every edit is a commit, which gives a full change history and one-click rollback for free.
- **The editor is a React app plus a Cloudflare Worker,** deployed together on one Worker using static assets. The browser never talks to GitHub directly. The Worker holds a GitHub token scoped to the one repo and commits on the user's behalf.
- **Publishing triggers the site's existing CI/CD.** The commit kicks off the site repo's GitHub Actions workflow, and the change is live in about 2 minutes. If an edit ever broke the build, the deploy wouldn't run and the current site would stay up.

## Features

- A form-based editor for every content field, with nested lists: add, remove and reorder services, each with its own list of prices; hours rows; About paragraphs.
- **One schema, enforced twice.** A single zod schema (`shared/schema.ts`) gives instant inline errors in the form, and the Worker re-validates every save, so malformed content can never reach the build. Unknown keys are rejected too.
- **Optimistic concurrency.** Each save sends the Git blob SHA the edit started from. If the file has changed since (another tab, another person, a direct commit), GitHub rejects the write with `409`, and the editor asks you to reload instead of silently overwriting.
- Unsaved-changes tracking, with a leave-page warning, a Discard button and a clear status (Unpublished changes / Publishing… / Published ✓).
- Accessible and mobile-friendly: labeled fields, `aria-invalid` and `aria-describedby` on errors, focus moves to the first invalid field, keyboard-operable reorder controls, and a layout that works on a phone.

## Security

- **Authentication with Cloudflare Access (Zero Trust).** Only allow-listed emails can reach the subdomain, signing in with an emailed one-time PIN. There is no password storage or login code in this app.
- **Defense in depth.** The Worker doesn't trust that a request came through Access. It verifies the `Cf-Access-Jwt-Assertion` JWT on every API call (RS256 signature against Access's JWKS, plus issuer and audience) using `jose`.
- **No unprotected URLs.** `workers_dev` and `preview_urls` are disabled, so the only way in is the Access-protected custom domain.
- **Least-privilege GitHub token.** A fine-grained personal access token with *Contents: read and write* on a single repo, stored as an encrypted Worker secret.
- Request size limit, strict schema validation, and `Cache-Control: no-store` on API responses.

## Project layout

```
shared/schema.ts        zod schema + API types, used by both the frontend and the Worker
worker/index.ts         API routes: GET/PUT /api/content
worker/auth.ts          Cloudflare Access JWT verification
worker/github.ts        GitHub contents API client (UTF-8-safe base64, SHA-based conflict detection)
src/App.tsx             editor: loading, draft vs. published state, validation, publishing
src/components/         form fields and list editors (services, hours, paragraphs)
scripts/mock-github.mjs local stand-in for the GitHub API, for development without a token
wrangler.jsonc          Worker config: static assets, custom domain, environment vars
```

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars   # defaults to the fake GitHub; nothing real is changed
npm run mock:github              # terminal 1: fake GitHub API on :8788
npm run dev                      # terminal 2: editor + API on http://localhost:5173
```

`DEV_AUTH_EMAIL` in `.dev.vars` skips the Access check, but only for requests to `localhost`. To test against real GitHub, follow the "Option 2" comments in `.dev.vars.example`, which use a scratch `admin-test` branch so the live site isn't touched.

`npm run build` type-checks the frontend, the Worker and the shared schema (TypeScript project references), then bundles both.

## Tests

```bash
npm test            # run once (also runs in CI before every deploy)
npm run test:watch  # re-run on file changes
```

The suite ([Vitest](https://vitest.dev)) calls the Worker's real request handler, with Cloudflare Access and GitHub replaced by in-memory fakes ([test/helpers.ts](test/helpers.ts)), so it runs offline in well under a second:

- **Authentication** ([test/auth.test.ts](test/auth.test.ts)): tests generate their own RSA signing keys and serve the public key as a JWKS, so they can mint genuinely valid Access tokens and specific invalid ones: forged signature, wrong audience, wrong issuer, expired, missing. They also confirm the localhost-only dev bypass can't be used on the real hostname.
- **Content API and concurrency** ([test/content.test.ts](test/content.test.ts)): commits are attributed to the signed-in user and formatted consistently, non-ASCII text survives base64 encoding, and two tabs saving from the same version produce a `409` that preserves the first save instead of overwriting it.
- **Schema** ([test/schema.test.ts](test/schema.test.ts)): field rules (phone, email, https-only links, ZIP), required lists, the announcements limit, and rejection of unknown keys.

Each security check was mutation-tested: removing the audience check, the issuer check, the SHA precondition or server-side validation makes the corresponding test fail.

## One-time setup

### 1. Site repo: move content into JSON
The site repo must have `content/site.json`, imported by `site.config.ts`. This change is already made on the site repo's `devel` branch. Merge it to `main` before using the editor.

### 2. GitHub token
GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
- Repository access: **Only select repositories** → `MomMassageWebsite`
- Permissions: **Contents → Read and write** (nothing else)
- Pick an expiration. When it expires, the editor shows a "GitHub token may have expired" message, and you repeat this step and step 4.

### 3. Cloudflare Access
Do this **before** the first deploy, so the editor is never publicly reachable.

1. Cloudflare dashboard → **Zero Trust**. The first time, choose a team name and the Free plan (up to 50 users).
2. **Access → Applications → Add an application → Self-hosted**
   - Domain: `admin.amomentofpeacespa.com`
   - Policy: action **Allow**, include **Emails** → the people who should be able to edit
   - Login methods: **One-time PIN**
3. Open the application's settings and copy:
   - the **Application Audience (AUD) tag** → `ACCESS_AUD` in `wrangler.jsonc`
   - your team domain, `https://<team-name>.cloudflareaccess.com` → `ACCESS_TEAM_DOMAIN` in `wrangler.jsonc`

### 4. First deploy
```bash
npx wrangler login
npx wrangler secret put CONTENT_REPO_TOKEN   # paste the token from step 2
npm run deploy
```
Because `wrangler.jsonc` marks the route as a `custom_domain`, Cloudflare creates the `admin` DNS record and HTTPS certificate on first deploy. Don't create the DNS record by hand.

### 5. Automatic deploys (optional)
Push this repo to GitHub and add two repository secrets (**Settings → Secrets and variables → Actions**):
- `CLOUDFLARE_API_TOKEN`: create one in Cloudflare → **My Profile → API Tokens** using the *Edit Cloudflare Workers* template
- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page

After that, every push to `main` builds and deploys the editor, and pull requests get a build check.

## Notes

- Edits from the editor are committed straight to the site repo's `main` branch. If you also develop on another branch (for example `devel`), merge `main` into it regularly to pick up content changes.
- To undo an edit, revert its commit in GitHub. Each one is titled *Update site content (via admin, by &lt;email&gt;)*.

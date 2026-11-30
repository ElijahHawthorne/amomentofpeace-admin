import { SiteContentSchema, fieldErrors, type ApiError, type ContentResponse, type SaveResponse } from '../shared/schema';
import { authenticate } from './auth';
import type { Env } from './env';
import { GitHubError, readFile, writeFile } from './github';

// API for the admin app. Static files (the React app) are served by Workers
// static assets; only /api/* reaches this code (see run_worker_first in wrangler.jsonc).
//
//   GET /api/content  → current content/site.json + its SHA
//   PUT /api/content  → validate and commit new content (triggers the site's deploy)

const MAX_BODY_BYTES = 100_000;

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function fail(status: number, code: ApiError['code'], error: string, fields?: ApiError['fields']): Response {
  return json({ error, code, ...(fields ? { fields } : {}) } satisfies ApiError, status);
}

/** Serialize the way a person would format the file, so commit diffs stay readable. */
function serialize(content: unknown): string {
  return JSON.stringify(content, null, 2) + '\n';
}

async function getContent(env: Env, user: string): Promise<Response> {
  const file = await readFile(env);
  const parsed = SiteContentSchema.safeParse(JSON.parse(file.text));
  if (!parsed.success) {
    return fail(
      500,
      'invalid',
      `${env.CONTENT_PATH} in the site repo doesn't match the expected format. Fix it in GitHub first.`,
      fieldErrors(parsed.error),
    );
  }
  return json({ content: parsed.data, sha: file.sha, user } satisfies ContentResponse);
}

async function putContent(request: Request, env: Env, user: string): Promise<Response> {
  // Measure the actual body rather than trusting Content-Length, which a client can omit
  // (e.g. a chunked/streamed upload) to get around the limit.
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return fail(413, 'bad_request', 'Request is too large.');
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, 'bad_request', 'Request body must be JSON.');
  }

  const { content, sha } = (body ?? {}) as { content?: unknown; sha?: unknown };
  if (typeof sha !== 'string' || !sha) {
    return fail(400, 'bad_request', 'Missing "sha" of the version being edited.');
  }

  // Never trust the browser: re-validate everything before it can reach the site build.
  const parsed = SiteContentSchema.safeParse(content);
  if (!parsed.success) {
    return fail(422, 'invalid', 'Some fields need fixing before publishing.', fieldErrors(parsed.error));
  }

  try {
    const result = await writeFile(env, serialize(parsed.data), sha, `Update site content (via admin, by ${user})`, {
      name: user,
      email: user,
    });
    return json(result satisfies SaveResponse);
  } catch (err) {
    // GitHub answers 409 when `sha` is no longer the latest version of the file.
    if (err instanceof GitHubError && err.status === 409) {
      return fail(
        409,
        'conflict',
        'The site content was changed somewhere else since you opened this page. Reload to get the latest version.',
      );
    }
    throw err;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);

    const user = await authenticate(request, env);
    if (!user) return fail(401, 'unauthorized', 'You are not signed in. Reload the page to sign in again.');

    try {
      if (pathname === '/api/content') {
        if (request.method === 'GET') return await getContent(env, user);
        if (request.method === 'PUT') return await putContent(request, env, user);
        return fail(405, 'bad_request', 'Method not allowed.');
      }
      return fail(404, 'not_found', 'Not found.');
    } catch (err) {
      console.error(err);
      const status = err instanceof GitHubError ? err.status : 0;
      const hint =
        status === 401 || status === 403
          ? ' The GitHub token may have expired or lost access.'
          : status === 404
            ? ' The repo, branch or file path may be wrong.'
            : '';
      return fail(502, 'github', `Couldn't reach GitHub.${hint} Try again in a minute.`);
    }
  },
} satisfies ExportedHandler<Env>;

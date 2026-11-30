// A tiny stand-in for the GitHub "repository contents" API, for local development.
// Lets you run the admin app end to end without a token and without committing to the real repo.
//
//   npm run mock:github [path/to/site.json]
//
// Then set GITHUB_API_URL=http://localhost:8788 in .dev.vars and run `npm run dev`.
// State is in memory: restarting the mock resets the content.

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const PORT = 8788;
const seedPath = process.argv[2] ?? new URL('./sample-site.json', import.meta.url);

let text = readFileSync(seedPath, 'utf8');
let sha = blobSha(text);
let commits = 0;

function blobSha(content) {
  return createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0${content}`).digest('hex');
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (!/^\/repos\/[^/]+\/[^/]+\/contents\/.+/.test(url.pathname)) return send(res, 404, { message: 'Not Found' });
  if (!req.headers.authorization) return send(res, 401, { message: 'Requires authentication' });

  if (req.method === 'GET') {
    console.log(`GET  ${url.pathname} (ref=${url.searchParams.get('ref')}) → sha ${sha.slice(0, 7)}`);
    return send(res, 200, { content: Buffer.from(text).toString('base64'), sha, encoding: 'base64' });
  }

  if (req.method === 'PUT') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (body.sha !== sha) {
      console.log(`PUT  rejected: stale sha ${String(body.sha).slice(0, 7)} (current ${sha.slice(0, 7)})`);
      return send(res, 409, { message: `${url.pathname} does not match ${body.sha}` });
    }
    text = Buffer.from(body.content, 'base64').toString('utf8');
    sha = blobSha(text);
    commits += 1;
    console.log(`PUT  commit #${commits} on ${body.branch} by ${body.author?.email}: "${body.message}" → sha ${sha.slice(0, 7)}`);
    return send(res, 200, {
      content: { sha },
      commit: { sha: `mockcommit${commits}`, html_url: `https://github.com/mock/commit/${commits}` },
    });
  }

  send(res, 405, { message: 'Method not allowed' });
}).listen(PORT, () => console.log(`Mock GitHub API on http://localhost:${PORT} (seeded from ${seedPath})`));

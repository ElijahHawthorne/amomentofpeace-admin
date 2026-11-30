import { SignJWT, exportJWK, generateKeyPair, type CryptoKey } from 'jose';
import worker from '../worker/index';
import type { Env } from '../worker/env';
import sample from '../scripts/sample-site.json';

// Test doubles for the two services the Worker talks to:
//   1. Cloudflare Access, which signs login tokens and publishes its public keys (JWKS)
//   2. GitHub's "repository contents" API
// Both are served from an in-memory fetch mock, so tests run offline and never touch real data.

export const TEAM_DOMAIN = 'https://test-team.cloudflareaccess.com';
export const AUD = 'test-application-aud';
export const ADMIN_HOST = 'https://admin.example.com';

export function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    GITHUB_OWNER: 'owner',
    GITHUB_REPO: 'site',
    GITHUB_BRANCH: 'main',
    CONTENT_PATH: 'content/site.json',
    SITE_URL: 'https://example.com',
    ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
    ACCESS_AUD: AUD,
    CONTENT_REPO_TOKEN: 'test-github-token',
    ...overrides,
  };
}

/** A fresh copy of valid site content. */
export function sampleContent() {
  return structuredClone(sample) as typeof sample & { announcements: { title: string; message: string }[] };
}

// ---------- Fake Cloudflare Access ----------

// The "real" Access signing key for these tests. Its public half is served at the JWKS URL.
const accessKeys = await generateKeyPair('RS256');
const accessPublicJwk = { ...(await exportJWK(accessKeys.publicKey)), kid: 'access-key-1', alg: 'RS256', use: 'sig' };

export async function newAttackerKey(): Promise<CryptoKey> {
  return (await generateKeyPair('RS256')).privateKey;
}

export async function signAccessToken(
  opts: { email?: string; issuer?: string; audience?: string; expiresAt?: number; key?: CryptoKey } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email: opts.email ?? 'owner@example.com' })
    .setProtectedHeader({ alg: 'RS256', kid: 'access-key-1' })
    .setIssuer(opts.issuer ?? TEAM_DOMAIN)
    .setAudience(opts.audience ?? AUD)
    .setIssuedAt(now - 60)
    .setExpirationTime(opts.expiresAt ?? now + 3600)
    .sign(opts.key ?? accessKeys.privateKey);
}

// ---------- Fake GitHub ----------

function utf8ToBase64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

interface RecordedPut {
  authorization: string | null;
  body: { message: string; content: string; sha: string; branch: string; author: { name: string; email: string } };
  /** body.content decoded back to text, i.e. the file that would have been committed. */
  fileText: string;
}

export class FakeGitHub {
  text: string;
  sha = 'blob-sha-1';
  puts: RecordedPut[] = [];
  /** Force the next GitHub response to fail with this status (e.g. 401 for a revoked token). */
  failWith?: number;
  private version = 1;

  constructor(content: unknown = sampleContent()) {
    this.text = JSON.stringify(content, null, 2) + '\n';
  }

  /** Simulates someone else committing to the file (e.g. another browser tab). */
  externalCommit(content: unknown) {
    this.text = JSON.stringify(content, null, 2) + '\n';
    this.sha = `blob-sha-${++this.version}`;
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

    if (url.href === `${TEAM_DOMAIN}/cdn-cgi/access/certs`) return json({ keys: [accessPublicJwk] });

    if (url.origin !== 'https://api.github.com') return json({ message: `Unexpected fetch to ${url.href}` }, 500);
    if (this.failWith) return json({ message: 'Forced failure' }, this.failWith);
    if (url.pathname !== '/repos/owner/site/contents/content/site.json') return json({ message: 'Not Found' }, 404);

    if (req.method === 'GET') return json({ content: utf8ToBase64(this.text), sha: this.sha, encoding: 'base64' });

    if (req.method === 'PUT') {
      const body = (await req.json()) as RecordedPut['body'];
      // GitHub's own rule: the write only succeeds if `sha` is the file's current version.
      if (body.sha !== this.sha) return json({ message: `content/site.json does not match ${body.sha}` }, 409);
      const fileText = base64ToUtf8(body.content);
      this.puts.push({ authorization: req.headers.get('Authorization'), body, fileText });
      this.text = fileText;
      this.sha = `blob-sha-${++this.version}`;
      return json({ content: { sha: this.sha }, commit: { html_url: `https://github.com/owner/site/commit/${this.version}` } });
    }

    return json({ message: 'Method not allowed' }, 405);
  };
}

// ---------- Calling the Worker ----------

export async function callApi(
  env: Env,
  opts: { method?: string; path?: string; host?: string; token?: string; body?: unknown; rawBody?: string } = {},
): Promise<Response> {
  const headers = new Headers();
  if (opts.token) headers.set('Cf-Access-Jwt-Assertion', opts.token);
  const body = opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const request = new Request(`${opts.host ?? ADMIN_HOST}${opts.path ?? '/api/content'}`, {
    method: opts.method ?? 'GET',
    headers,
    body,
  });
  // Real incoming requests also carry Cloudflare metadata (request.cf), which the Worker doesn't use.
  return worker.fetch(request as Parameters<typeof worker.fetch>[0], env);
}

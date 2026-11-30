import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeGitHub, callApi, makeEnv, newAttackerKey, sampleContent, signAccessToken } from './helpers';

// Every API request must carry a Cloudflare Access JWT that is correctly signed,
// unexpired, and issued for this specific application.

let github: FakeGitHub;

beforeEach(() => {
  github = new FakeGitHub();
  vi.stubGlobal('fetch', github.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare Access JWT verification', () => {
  it('accepts a valid token and returns the signed-in email', async () => {
    const res = await callApi(makeEnv(), { token: await signAccessToken({ email: 'mom@example.com' }) });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { user: string }).user).toBe('mom@example.com');
  });

  it('rejects a request with no token', async () => {
    const res = await callApi(makeEnv());
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: 'unauthorized' });
  });

  it('rejects a malformed token', async () => {
    const res = await callApi(makeEnv(), { token: 'not-a-jwt' });
    expect(res.status).toBe(401);
  });

  it('rejects a token signed with a key that is not Cloudflare Access', async () => {
    const forged = await signAccessToken({ key: await newAttackerKey() });
    const res = await callApi(makeEnv(), { token: forged });
    expect(res.status).toBe(401);
  });

  it('rejects a token issued for a different Access application (wrong audience)', async () => {
    const res = await callApi(makeEnv(), { token: await signAccessToken({ audience: 'some-other-app' }) });
    expect(res.status).toBe(401);
  });

  it('rejects a token from a different Access team (wrong issuer)', async () => {
    const res = await callApi(makeEnv(), { token: await signAccessToken({ issuer: 'https://evil.cloudflareaccess.com' }) });
    expect(res.status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const expired = await signAccessToken({ expiresAt: Math.floor(Date.now() / 1000) - 10 });
    const res = await callApi(makeEnv(), { token: expired });
    expect(res.status).toBe(401);
  });

  it('never reaches GitHub for an unauthenticated save', async () => {
    const res = await callApi(makeEnv(), { method: 'PUT', body: { content: sampleContent(), sha: github.sha } });
    expect(res.status).toBe(401);
    expect(github.puts).toHaveLength(0);
  });

  it('fails closed when Access is not configured', async () => {
    const env = makeEnv({ ACCESS_AUD: '' });
    const res = await callApi(env, { token: await signAccessToken() });
    expect(res.status).toBe(401);
  });
});

describe('local development bypass', () => {
  it('uses DEV_AUTH_EMAIL for requests to localhost', async () => {
    const env = makeEnv({ DEV_AUTH_EMAIL: 'dev@local.test' });
    const res = await callApi(env, { host: 'http://localhost:5173' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { user: string }).user).toBe('dev@local.test');
  });

  it('ignores DEV_AUTH_EMAIL on any other hostname', async () => {
    const env = makeEnv({ DEV_AUTH_EMAIL: 'dev@local.test' });
    const res = await callApi(env); // admin.example.com, no token
    expect(res.status).toBe(401);
  });

  it('is off on localhost when DEV_AUTH_EMAIL is not set', async () => {
    const res = await callApi(makeEnv(), { host: 'http://localhost:5173' });
    expect(res.status).toBe(401);
  });
});

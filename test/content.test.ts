import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentResponse, SaveResponse } from '../shared/schema';
import { FakeGitHub, callApi, makeEnv, sampleContent, signAccessToken } from './helpers';

const env = makeEnv();
let github: FakeGitHub;
let token: string;

beforeEach(async () => {
  github = new FakeGitHub();
  vi.stubGlobal('fetch', github.fetch);
  token = await signAccessToken({ email: 'mom@example.com' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const load = async () => (await (await callApi(env, { token })).json()) as ContentResponse;
const save = (content: unknown, sha: string) => callApi(env, { method: 'PUT', token, body: { content, sha } });

describe('GET /api/content', () => {
  it('returns the current content and its blob SHA', async () => {
    const data = await load();
    expect(data.content.name).toBe(sampleContent().name);
    expect(data.sha).toBe('blob-sha-1');
  });

  it('defaults optional lists to empty for files saved before those fields existed', async () => {
    const { announcements: _a, servicesStatement: _s, ...oldFormat } = sampleContent();
    github = new FakeGitHub(oldFormat);
    vi.stubGlobal('fetch', github.fetch);
    const data = await load();
    expect(data.content.announcements).toEqual([]);
    expect(data.content.servicesStatement).toEqual([]);
  });

  it('commits a services statement', async () => {
    const { content, sha } = await load();
    content.servicesStatement = ['Every session is tailored to you.', 'All sessions take place in a calm, private space.'];
    expect((await save(content, sha)).status).toBe(200);
    expect(JSON.parse(github.puts[0].fileText).servicesStatement).toEqual(content.servicesStatement);
  });

  it('refuses to serve a file that does not match the schema', async () => {
    github = new FakeGitHub({ ...sampleContent(), services: [] });
    vi.stubGlobal('fetch', github.fetch);
    const res = await callApi(env, { token });
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ code: 'invalid', fields: { services: 'Add at least one service' } });
  });

  it('explains an expired or revoked GitHub token', async () => {
    github.failWith = 401;
    const res = await callApi(env, { token });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toMatch(/token may have expired/);
  });

  it('sends the GitHub token to GitHub only', async () => {
    await load();
    const content = sampleContent();
    content.tagline = 'New tagline';
    await save(content, github.sha);
    expect(github.puts[0].authorization).toBe('Bearer test-github-token');
  });
});

describe('PUT /api/content', () => {
  it('commits valid content to the configured branch, attributed to the signed-in user', async () => {
    const { content, sha } = await load();
    content.services.push({ name: 'Hot Stone Massage', description: 'Warm stones.', prices: [{ length: '75 min', price: '$110' }] });

    const res = await save(content, sha);

    expect(res.status).toBe(200);
    expect(github.puts).toHaveLength(1);
    const put = github.puts[0];
    expect(put.body.branch).toBe('main');
    expect(put.body.sha).toBe(sha);
    expect(put.body.author.email).toBe('mom@example.com');
    expect(put.body.message).toContain('mom@example.com');
    expect(JSON.parse(put.fileText).services.at(-1).name).toBe('Hot Stone Massage');
  });

  it('returns the new SHA so the next save from the same tab succeeds', async () => {
    const { content, sha } = await load();
    content.policies = 'First edit.';
    const first = (await (await save(content, sha)).json()) as SaveResponse;
    expect(first.sha).not.toBe(sha);

    content.policies = 'Second edit.';
    const second = await save(content, first.sha);
    expect(second.status).toBe(200);
    expect(github.puts).toHaveLength(2);
  });

  it('writes readable, consistently formatted JSON', async () => {
    const { content, sha } = await load();
    content.tagline = 'Relax.';
    await save(content, sha);
    expect(github.puts[0].fileText).toBe(JSON.stringify(content, null, 2) + '\n');
  });

  it('keeps non-ASCII characters intact through base64 encoding', async () => {
    const { content, sha } = await load();
    content.announcements = [{ title: 'Fermé — Café', message: 'Closed Dec 24–26 ✨' }];
    await save(content, sha);
    expect(JSON.parse(github.puts[0].fileText).announcements[0]).toEqual({ title: 'Fermé — Café', message: 'Closed Dec 24–26 ✨' });
  });

  it('trims stray whitespace before committing', async () => {
    const { content, sha } = await load();
    content.name = '  A Moment of Peace  ';
    await save(content, sha);
    expect(JSON.parse(github.puts[0].fileText).name).toBe('A Moment of Peace');
  });
});

describe('optimistic concurrency (lost-update protection)', () => {
  it('rejects a save based on an outdated version with 409 instead of overwriting', async () => {
    // Two tabs load the same version.
    const tabA = await load();
    const tabB = await load();

    // Tab A publishes an announcement.
    tabA.content.announcements = [{ title: 'Closed for the holidays', message: 'Dec 24–26' }];
    expect((await save(tabA.content, tabA.sha)).status).toBe(200);

    // Tab B, still holding the old SHA, tries to publish a price change.
    tabB.content.services[0].prices[0].price = '$85';
    const res = await save(tabB.content, tabB.sha);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'conflict' });
    // Tab A's announcement survived.
    expect(JSON.parse(github.text).announcements).toHaveLength(1);
    expect(github.puts).toHaveLength(1);
  });

  it('also protects against a direct commit made outside the editor', async () => {
    const { content, sha } = await load();
    github.externalCommit({ ...sampleContent(), tagline: 'Edited directly in GitHub' });

    content.policies = 'Edited in the admin';
    const res = await save(content, sha);

    expect(res.status).toBe(409);
    expect(JSON.parse(github.text).tagline).toBe('Edited directly in GitHub');
  });
});

describe('request validation', () => {
  it('rejects invalid content with per-field errors and does not commit', async () => {
    const { content, sha } = await load();
    content.services[0].name = '   ';
    content.address.zip = 'abc';
    content.bookingUrl = 'http://not-https.example.com';

    const res = await save(content, sha);

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      code: 'invalid',
      fields: {
        'services.0.name': 'Service name is required',
        'address.zip': 'ZIP must be 5 digits',
        bookingUrl: 'Booking link must be a full link starting with https://',
      },
    });
    expect(github.puts).toHaveLength(0);
  });

  it('rejects unknown fields so a crafted request cannot add data to the file', async () => {
    const { content, sha } = await load();
    const res = await save({ ...content, injected: '<script>' }, sha);
    expect(res.status).toBe(422);
    expect(github.puts).toHaveLength(0);
  });

  it('requires the SHA of the version being edited', async () => {
    const { content } = await load();
    const res = await callApi(env, { method: 'PUT', token, body: { content } });
    expect(res.status).toBe(400);
    expect(github.puts).toHaveLength(0);
  });

  it('rejects a body that is not JSON', async () => {
    const res = await callApi(env, { method: 'PUT', token, rawBody: '{not json' });
    expect(res.status).toBe(400);
  });

  it('rejects oversized requests by actual size, not the Content-Length header', async () => {
    const res = await callApi(env, { method: 'PUT', token, rawBody: JSON.stringify({ padding: 'x'.repeat(150_000) }) });
    expect(res.status).toBe(413);
    expect(github.puts).toHaveLength(0);
  });
});

describe('routing', () => {
  it('returns 404 for unknown API routes', async () => {
    const res = await callApi(env, { token, path: '/api/nope' });
    expect(res.status).toBe(404);
  });

  it('returns 405 for unsupported methods', async () => {
    const res = await callApi(env, { token, method: 'DELETE' });
    expect(res.status).toBe(405);
  });

  it('marks API responses as not cacheable', async () => {
    const res = await callApi(env, { token });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

import type { Env } from './env';

// Minimal client for the GitHub "repository contents" API.
// https://docs.github.com/en/rest/repos/contents

export class GitHubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface FileResult {
  text: string;
  sha: string;
}

interface CommitResult {
  sha: string;
  commitUrl: string;
}

function contentsUrl(env: Env): string {
  const path = env.CONTENT_PATH.split('/').map(encodeURIComponent).join('/');
  const api = env.GITHUB_API_URL || 'https://api.github.com';
  return `${api}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`;
}

async function github(env: Env, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${env.CONTENT_REPO_TOKEN}`,
      'User-Agent': 'massage-site-admin',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new GitHubError(res.status, `GitHub ${init.method ?? 'GET'} failed (${res.status}): ${body.slice(0, 300)}`);
  }
  return res;
}

// GitHub sends file contents as base64. atob/btoa only handle Latin-1, so go
// through bytes to keep characters like "é" or "—" intact.
function base64ToUtf8(b64: string): string {
  const bytes = Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function utf8ToBase64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function readFile(env: Env): Promise<FileResult> {
  const url = `${contentsUrl(env)}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`;
  const data = (await (await github(env, url)).json()) as { content: string; sha: string };
  return { text: base64ToUtf8(data.content), sha: data.sha };
}

/**
 * Commits new file contents. `sha` must be the blob SHA the edit was based on;
 * GitHub rejects the write with 409 if the file has changed since, so two people
 * (or two tabs) can't silently overwrite each other.
 */
export async function writeFile(
  env: Env,
  text: string,
  sha: string,
  message: string,
  author: { name: string; email: string },
): Promise<CommitResult> {
  const res = await github(env, contentsUrl(env), {
    method: 'PUT',
    body: JSON.stringify({
      message,
      content: utf8ToBase64(text),
      sha,
      branch: env.GITHUB_BRANCH,
      author,
    }),
  });
  const data = (await res.json()) as { content: { sha: string }; commit: { html_url: string } };
  return { sha: data.content.sha, commitUrl: data.commit.html_url };
}

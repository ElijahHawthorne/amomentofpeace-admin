import type { ApiError, ContentResponse, SaveRequest, SaveResponse, SiteContent } from '../shared/schema';

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiError,
  ) {
    super(body.error);
  }
}

async function request<T>(method: 'GET' | 'PUT', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/content', {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      // Cloudflare Access redirects expired sessions to its login page; don't follow that from fetch.
      redirect: 'manual',
    });
  } catch {
    throw new ApiRequestError(0, { code: 'github', error: "Couldn't connect. Check your internet connection and try again." });
  }

  if (res.type === 'opaqueredirect') {
    throw new ApiRequestError(401, { code: 'unauthorized', error: 'Your sign-in expired. Reload the page to sign in again.' });
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiRequestError(res.status, data ?? { code: 'github', error: `Something went wrong (${res.status}).` });
  }
  return data as T;
}

export const loadContent = () => request<ContentResponse>('GET');

export const saveContent = (content: SiteContent, sha: string) =>
  request<SaveResponse>('PUT', { content, sha } satisfies SaveRequest);

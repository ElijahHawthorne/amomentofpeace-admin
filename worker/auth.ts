import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Env } from './env';

// Cloudflare Access sits in front of admin.amomentofpeacespa.com and only lets
// approved emails through. On every request it passes along a signed JWT in the
// Cf-Access-Jwt-Assertion header. We verify that signature here so the API can't
// be called by anything that didn't go through Access.
// https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/

const jwksByTeam = new Map<string, JWTVerifyGetKey>();

function jwksFor(teamDomain: string): JWTVerifyGetKey {
  let jwks = jwksByTeam.get(teamDomain);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', teamDomain));
    jwksByTeam.set(teamDomain, jwks);
  }
  return jwks;
}

/** Returns the signed-in user's email, or null if the request isn't authenticated. */
export async function authenticate(request: Request, env: Env): Promise<string | null> {
  const { hostname } = new URL(request.url);
  if (env.DEV_AUTH_EMAIL && (hostname === 'localhost' || hostname === '127.0.0.1')) {
    return env.DEV_AUTH_EMAIL;
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;

  const teamDomain = env.ACCESS_TEAM_DOMAIN.replace(/\/+$/, '');
  try {
    const { payload } = await jwtVerify(token, jwksFor(teamDomain), {
      issuer: teamDomain,
      audience: env.ACCESS_AUD,
    });
    return typeof payload.email === 'string' ? payload.email : null;
  } catch {
    return null;
  }
}

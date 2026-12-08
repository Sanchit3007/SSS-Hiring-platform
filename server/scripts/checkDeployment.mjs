import assert from 'node:assert/strict';

const [frontendArg, apiArg] = process.argv.slice(2);

if (!frontendArg || !apiArg) {
  console.error('Usage: node server/scripts/checkDeployment.mjs <frontend-url> <api-base-url>');
  process.exit(1);
}

async function request(url, options) {
  try {
    return await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000), ...options });
  } catch (error) {
    const reason = error.cause?.message || error.message;
    throw new Error(`Could not reach ${url}: ${reason}`);
  }
}

function checkAllowedOrigin(response, origin) {
  const allowed = response.headers.get('access-control-allow-origin');
  assert.equal(allowed, origin, `The API must allow ${origin}. Set CLIENT_URL on the backend and redeploy.`);
}

try {
  const frontend = new URL(frontendArg);
  const api = new URL(apiArg);
  assert.equal(frontend.protocol, 'https:', 'Use the public HTTPS frontend URL.');
  assert.equal(api.protocol, 'https:', 'Use the public HTTPS API URL.');
  assert.ok(api.pathname.replace(/\/+$/, '').endsWith('/api'), 'Use the API base URL ending in /api.');

  const apiBase = `${api.origin}${api.pathname.replace(/\/+$/, '')}`;
  const loginUrl = `${apiBase}/auth/login`;
  const health = await request(`${apiBase}/health`);
  assert.equal(health.status, 200, `API health returned HTTP ${health.status}. Check the API host and database connection.`);
  assert.match(health.headers.get('content-type') || '', /application\/json/i, 'API health should return JSON. Check the API URL or proxy rule.');
  const { status, database } = await health.json();
  assert.ok(status === 'UP' && database === 'connected', 'The API or database is not ready.');
  console.log('PASS API health and database connection');

  const loginPage = await request(`${frontend.origin}/login`);
  assert.equal(loginPage.status, 200, `The frontend /login route returned HTTP ${loginPage.status}. Check the SPA rewrite.`);
  assert.match(loginPage.headers.get('content-type') || '', /text\/html/i, 'The frontend /login route should return the app HTML.');
  console.log('PASS frontend /login serves HTML');

  const crossOrigin = frontend.origin !== api.origin;
  if (crossOrigin) {
    const preflight = await request(loginUrl, {
      method: 'OPTIONS',
      headers: {
        Origin: frontend.origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization, content-type',
      },
    });
    assert.ok(preflight.ok, `Login preflight returned HTTP ${preflight.status}. Check that the API host allows OPTIONS requests.`);
    checkAllowedOrigin(preflight, frontend.origin);
    const allowedHeaders = (preflight.headers.get('access-control-allow-headers') || '').toLowerCase().split(/\s*,\s*/);
    assert.ok(allowedHeaders.includes('authorization') && allowedHeaders.includes('content-type'), 'The CORS response must allow Authorization and Content-Type.');
    console.log('PASS login CORS preflight');
  }

  const login = await request(loginUrl, {
    method: 'POST',
    headers: { Origin: frontend.origin, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (crossOrigin) {
    checkAllowedOrigin(login, frontend.origin);
  }
  assert.equal(login.status, 400, `The empty login request returned HTTP ${login.status} instead of HTTP 400.`);
  const validation = await login.json();
  assert.ok(validation.errors?.email && validation.errors?.password, 'The API did not return the expected login validation errors.');
  console.log('PASS login POST reaches the API');
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
}

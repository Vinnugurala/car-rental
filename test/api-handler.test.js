const assert = require('node:assert/strict');
const test = require('node:test');
const apiHandler = require('../lib/api-handler');

const configKeys = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];

async function request(method, url, body) {
  const req = { method, url, headers: {}, body };
  const res = {
    writeHead(statusCode, headers) {
      this.statusCode = statusCode;
      this.headers = headers;
      return this;
    },
    end(value) {
      this.body = value;
    }
  };

  await apiHandler(req, res);
  return { ...res, json: JSON.parse(res.body) };
}

async function withoutSupabaseConfig(run) {
  const previous = new Map(configKeys.map(key => [key, process.env[key]]));
  configKeys.forEach(key => delete process.env[key]);
  try {
    await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('health endpoint returns an explicit JSON setup error when Supabase is not configured', async () => {
  await withoutSupabaseConfig(async () => {
    const response = await request('GET', '/api/health');
    assert.equal(response.statusCode, 503);
    assert.equal(response.headers['Content-Type'], 'application/json; charset=utf-8');
    assert.match(response.json.error, /Supabase URL and secret key/);
  });
});

test('health endpoint rejects a Supabase dashboard URL before making a database request', async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_URL = 'https://supabase.com/dashboard/project/example';
  process.env.SUPABASE_SECRET_KEY = 'test-secret-not-used';
  try {
    const response = await request('GET', '/api/health');
    assert.equal(response.statusCode, 503);
    assert.match(response.json.error, /Project URL only/);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previousKey;
  }
});

test('unknown API paths return JSON 404 responses', async () => {
  const response = await request('GET', '/api/not-a-route');
  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.json, { error: 'API endpoint not found.' });
});

test('booking requests cannot return success without Supabase configuration', async () => {
  await withoutSupabaseConfig(async () => {
    const response = await request('POST', '/api/bookings', {
      name: 'Test customer',
      phone: '5550100',
      vehicle: 'innova',
      start: '2026-12-10T10:00',
      end: '2026-12-11T10:00',
      location: 'Test location'
    });
    assert.equal(response.statusCode, 503);
    assert.ok(response.json.error);
    assert.equal(response.json.booking, undefined);
  });
});

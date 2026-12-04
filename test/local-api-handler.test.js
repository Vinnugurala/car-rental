const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `car-rental-local-${process.pid}-`));
process.env.LOCAL_DB_PATH = path.join(tempDir, 'test.db');
const apiHandler = require('../lib/local-api-handler');

async function request(method, url, body, authorization) {
  const req = {
    method,
    url,
    headers: authorization ? { authorization } : {},
    body
  };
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

test.after(() => {
  apiHandler.close();
  delete process.env.LOCAL_DB_PATH;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('local SQLite supports health, public bootstrap, booking, owner login, and status updates', async () => {
  const health = await request('GET', '/api/health');
  assert.equal(health.statusCode, 200);
  assert.deepEqual(health.json, { status: 'healthy', database: 'sqlite-local' });

  const bootstrap = await request('GET', '/api/bootstrap');
  assert.equal(bootstrap.statusCode, 200);
  assert.equal(bootstrap.json.vehicles.length, 4);
  assert.deepEqual(Object.keys(bootstrap.json.bookings[0] || {}).sort(), []);

  const bookingResponse = await request('POST', '/api/bookings', {
    name: 'Local Test',
    phone: 'local-test-phone',
    email: 'local@example.com',
    vehicle: 'innova',
    start: '2027-01-03T10:00',
    end: '2027-01-04T10:00',
    location: 'Local test area',
    notes: ''
  });
  assert.equal(bookingResponse.statusCode, 201);
  assert.equal(bookingResponse.json.booking.status, 'pending');

  const overlapping = await request('POST', '/api/bookings', {
    name: 'Second Test',
    phone: 'local-test-phone-2',
    vehicle: 'innova',
    start: '2027-01-03T12:00',
    end: '2027-01-04T12:00',
    location: 'Local test area'
  });
  assert.equal(overlapping.statusCode, 409);

  const login = await request('POST', '/api/login', {
    email: 'owner@thapallemdrive.demo',
    password: 'demo-access-2026'
  });
  assert.equal(login.statusCode, 200);
  const authorization = `Bearer ${login.json.token}`;

  const bookings = await request('GET', '/api/bookings', undefined, authorization);
  assert.equal(bookings.statusCode, 200);
  assert.equal(bookings.json.bookings.length, 1);
  assert.equal(bookings.json.bookings[0].name, 'Local Test');

  const updated = await request(
    'PATCH',
    `/api/bookings/${bookingResponse.json.booking.id}/status`,
    { status: 'confirmed' },
    authorization
  );
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json.booking.status, 'confirmed');
});

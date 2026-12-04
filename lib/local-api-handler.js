const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(process.env.LOCAL_DB_PATH || path.join(__dirname, '..', 'thapallem-drive.db'));
const sessions = new Map();
const initialVehicles = [
  ['innova', 'Toyota Innova', 'Premium MPV', '[Add registration]', 'https://images.unsplash.com/photo-1551830820-330a71b99659?auto=format&fit=crop&w=900&q=85', 7, 'Diesel', 'Automatic', 'Get price', ['Spacious interior', 'Air conditioning', 'Large luggage capacity']],
  ['dzire', 'Swift Dzire', 'Comfort Sedan', '[Add registration]', 'https://images.unsplash.com/photo-1609521263047-f8f205293f24?auto=format&fit=crop&w=900&q=85', 5, 'Petrol', 'Manual', 'Get price', ['Easy city travel', 'Comfortable seating', 'Efficient ride']],
  ['ertiga', 'Maruti Suzuki Ertiga', 'Family MPV', '[Add registration]', 'https://images.unsplash.com/photo-1606664515524-ed2f786a0bd6?auto=format&fit=crop&w=900&q=85', 7, 'Petrol', 'Manual', 'Get price', ['Family-friendly layout', 'Flexible seating', 'Air conditioning']],
  ['creta', 'Hyundai Creta', 'Premium SUV', '[Add registration]', 'https://images.unsplash.com/photo-1609521263047-f8f205293f24?auto=format&fit=crop&w=900&q=85', 5, 'Petrol', 'Automatic', 'Get price', ['Refined cabin', 'Comfortable drive', 'Ample boot space']]
];

db.exec(`
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS owners (
    id INTEGER PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS vehicles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    vehicle_type TEXT NOT NULL,
    registration_number TEXT,
    image TEXT,
    seats INTEGER NOT NULL,
    fuel TEXT NOT NULL,
    transmission TEXT NOT NULL,
    price_label TEXT NOT NULL,
    features TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
  );
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    email TEXT
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
    pickup_at TEXT NOT NULL,
    return_at TEXT NOT NULL,
    pickup_location TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const hash = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');
if (!db.prepare('SELECT id FROM owners LIMIT 1').get()) {
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO owners (email,password_hash,password_salt) VALUES (?,?,?)')
    .run('owner@thapallemdrive.demo', hash('demo-access-2026', salt), salt);
}
if (!db.prepare('SELECT id FROM vehicles LIMIT 1').get()) {
  const addVehicle = db.prepare(`
    INSERT INTO vehicles
      (id,name,vehicle_type,registration_number,image,seats,fuel,transmission,price_label,features)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `);
  for (const vehicle of initialVehicles) {
    addVehicle.run(...vehicle.slice(0, 9), JSON.stringify(vehicle[9]));
  }
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
      try {
        return JSON.parse(req.body.toString());
      } catch {
        throw Object.assign(new Error('Invalid JSON request body.'), { status: 400 });
      }
    }
    return req.body || {};
  }

  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200000) throw Object.assign(new Error('Request body is too large.'), { status: 413 });
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Invalid JSON request body.'), { status: 400 });
  }
}

function getVehicles() {
  return db.prepare(`
    SELECT id,name,vehicle_type AS type,image,seats,fuel,transmission AS gear,
      price_label AS price,features,status
    FROM vehicles WHERE status != ?
  `).all('disabled').map(vehicle => ({
    ...vehicle,
    features: JSON.parse(vehicle.features)
  }));
}

function getBookings() {
  return db.prepare(`
    SELECT b.id,c.name,c.phone,c.email,b.vehicle_id AS vehicle,
      b.pickup_at AS start,b.return_at AS end,b.pickup_location AS location,
      b.notes,b.status,b.created_at
    FROM bookings b
    JOIN customers c ON c.id=b.customer_id
    ORDER BY b.pickup_at
  `).all();
}

function hasConflict(vehicle, start, end, ignoreId = -1) {
  return Boolean(db.prepare(`
    SELECT id FROM bookings
    WHERE vehicle_id=?
      AND status IN ('confirmed','pending')
      AND id != ?
      AND datetime(?) < datetime(return_at)
      AND datetime(?) > datetime(pickup_at)
    LIMIT 1
  `).get(vehicle, ignoreId, start, end));
}

function authenticated(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const session = sessions.get(token);
  if (!session) return false;
  if (session.expires <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function validDateTime(value) {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value));
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/api/health') {
    db.prepare('SELECT 1').get();
    return send(res, 200, { status: 'healthy', database: 'sqlite-local' });
  }

  if (req.method === 'GET' && url.pathname === '/api/bootstrap') {
    const bookings = db.prepare(`
      SELECT id,vehicle_id AS vehicle,pickup_at AS start,return_at AS end,status
      FROM bookings WHERE status IN ('confirmed','pending')
    `).all();
    return send(res, 200, { vehicles: getVehicles(), bookings });
  }

  if (req.method === 'POST' && url.pathname === '/api/login') {
    const input = await readBody(req);
    const email = String(input.email || '').trim().toLowerCase();
    const owner = db.prepare('SELECT * FROM owners WHERE email=?').get(email);
    const suppliedHash = owner ? hash(String(input.password || ''), owner.password_salt) : '';
    const supplied = Buffer.from(suppliedHash);
    const expected = Buffer.from(owner ? owner.password_hash : '');
    if (!owner || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
      return send(res, 401, { error: 'Invalid email or password.' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { ownerId: owner.id, expires: Date.now() + 8 * 60 * 60 * 1000 });
    return send(res, 200, { token });
  }

  if (req.method === 'POST' && url.pathname === '/api/bookings') {
    const input = await readBody(req);
    const required = ['name', 'phone', 'vehicle', 'start', 'end', 'location'];
    if (required.some(key => !String(input[key] || '').trim())) {
      throw Object.assign(new Error('Please complete all required booking fields.'), { status: 400 });
    }
    if (!validDateTime(input.start) || !validDateTime(input.end) || Date.parse(input.end) <= Date.parse(input.start)) {
      throw Object.assign(new Error('Return must be after pickup. Please enter valid dates and times.'), { status: 400 });
    }
    const vehicle = getVehicles().find(item => item.id === input.vehicle);
    if (!vehicle) throw Object.assign(new Error('Please select an available vehicle.'), { status: 400 });
    if (hasConflict(input.vehicle, input.start, input.end)) {
      throw Object.assign(new Error('This vehicle is unavailable for the selected dates.'), { status: 409 });
    }

    const name = String(input.name).trim();
    const phone = String(input.phone).trim();
    const customer = db.prepare('SELECT id FROM customers WHERE phone=?').get(phone);
    const customerId = customer
      ? customer.id
      : Number(db.prepare('INSERT INTO customers (name,phone,email) VALUES (?,?,?)')
        .run(name, phone, String(input.email || '').trim()).lastInsertRowid);
    const result = db.prepare(`
      INSERT INTO bookings
        (customer_id,vehicle_id,pickup_at,return_at,pickup_location,notes,status)
      VALUES (?,?,?,?,?,?,'pending')
    `).run(
      customerId,
      input.vehicle,
      input.start,
      input.end,
      String(input.location).trim(),
      String(input.notes || '').trim()
    );
    const booking = getBookings().find(item => item.id === Number(result.lastInsertRowid));
    return send(res, 201, { booking });
  }

  if (req.method === 'GET' && url.pathname === '/api/bookings') {
    if (!authenticated(req)) throw Object.assign(new Error('Authentication required.'), { status: 401 });
    return send(res, 200, { bookings: getBookings() });
  }

  const match = url.pathname.match(/^\/api\/bookings\/(\d+)\/status$/);
  if (req.method === 'PATCH' && match) {
    if (!authenticated(req)) throw Object.assign(new Error('Authentication required.'), { status: 401 });
    const input = await readBody(req);
    const booking = db.prepare('SELECT * FROM bookings WHERE id=?').get(Number(match[1]));
    const allowed = ['confirmed', 'rejected', 'cancelled', 'completed'];
    if (!booking || !allowed.includes(input.status)) {
      throw Object.assign(new Error('Invalid booking update.'), { status: 400 });
    }
    if (input.status === 'confirmed'
      && hasConflict(booking.vehicle_id, booking.pickup_at, booking.return_at, booking.id)) {
      throw Object.assign(new Error('Cannot confirm: this vehicle has a conflicting booking.'), { status: 409 });
    }
    db.prepare('UPDATE bookings SET status=? WHERE id=?').run(input.status, booking.id);
    return send(res, 200, {
      booking: getBookings().find(item => item.id === booking.id)
    });
  }

  return send(res, 404, { error: 'API endpoint not found.' });
}

async function apiHandler(req, res) {
  try {
    return await route(req, res);
  } catch (error) {
    if (!error.status) console.error('Local API error:', error);
    return send(res, error.status || 500, {
      error: error.status ? error.message : 'The local server could not complete the request.'
    });
  }
}

apiHandler.close = () => db.close();
module.exports = apiHandler;

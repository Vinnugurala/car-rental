const crypto = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');

const initialVehicles = [
  {
    id: 'innova',
    name: 'Toyota Innova',
    vehicle_type: 'Premium MPV',
    registration_number: '[Add registration]',
    image: 'https://images.unsplash.com/photo-1551830820-330a71b99659?auto=format&fit=crop&w=900&q=85',
    seats: 7,
    fuel: 'Diesel',
    transmission: 'Automatic',
    price_label: 'Get price',
    features: ['Spacious interior', 'Air conditioning', 'Large luggage capacity']
  },
  {
    id: 'dzire',
    name: 'Swift Dzire',
    vehicle_type: 'Comfort Sedan',
    registration_number: '[Add registration]',
    image: 'https://images.unsplash.com/photo-1609521263047-f8f205293f24?auto=format&fit=crop&w=900&q=85',
    seats: 5,
    fuel: 'Petrol',
    transmission: 'Manual',
    price_label: 'Get price',
    features: ['Easy city travel', 'Comfortable seating', 'Efficient ride']
  },
  {
    id: 'ertiga',
    name: 'Maruti Suzuki Ertiga',
    vehicle_type: 'Family MPV',
    registration_number: '[Add registration]',
    image: 'https://images.unsplash.com/photo-1606664515524-ed2f786a0bd6?auto=format&fit=crop&w=900&q=85',
    seats: 7,
    fuel: 'Petrol',
    transmission: 'Manual',
    price_label: 'Get price',
    features: ['Family-friendly layout', 'Flexible seating', 'Air conditioning']
  },
  {
    id: 'creta',
    name: 'Hyundai Creta',
    vehicle_type: 'Premium SUV',
    registration_number: '[Add registration]',
    image: 'https://images.unsplash.com/photo-1609521263047-f8f205293f24?auto=format&fit=crop&w=900&q=85',
    seats: 5,
    fuel: 'Petrol',
    transmission: 'Automatic',
    price_label: 'Get price',
    features: ['Refined cabin', 'Comfortable drive', 'Ample boot space']
  }
];

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let supabase;

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new ApiError(503, 'Booking service is not configured. Add the Supabase URL and secret key in Vercel settings.');
  }
  let projectUrl;
  try {
    projectUrl = new URL(url);
  } catch {
    throw new ApiError(503, 'SUPABASE_URL is invalid. Use the Supabase Project URL, for example https://your-project-ref.supabase.co.');
  }
  if (projectUrl.protocol !== 'https:' || projectUrl.pathname !== '/' || projectUrl.search || projectUrl.hash) {
    throw new ApiError(503, 'SUPABASE_URL must be the Supabase Project URL only, without /dashboard, /rest/v1, or any other path.');
  }
  if (!supabase) supabase = createClient(url, key, { auth: { persistSession: false } });
  return supabase;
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
        throw new ApiError(400, 'Invalid JSON request body.');
      }
    }
    return req.body || {};
  }

  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200000) throw new ApiError(413, 'Request body is too large.');
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'Invalid JSON request body.');
  }
}

function handleDatabaseError(error, message) {
  if (error) {
    console.error(message, {
      code: error.code,
      status: error.status,
      message: String(error.message || '').slice(0, 500)
    });
    if (error.code === '23P01') {
      throw new ApiError(409, 'This vehicle is unavailable for the selected dates.');
    }
    if (error.code === '42P01' || error.code === 'PGRST205') {
      throw new ApiError(503, 'Supabase tables are not set up yet. Run supabase/schema.sql in the Supabase SQL Editor.');
    }
    if (error.code === '42501') {
      throw new ApiError(503, 'Supabase denied database access. Run the GRANT statements at the end of supabase/schema.sql in the Supabase SQL Editor, then try again.');
    }
    const errorMessage = String(error.message || '');
    if (/<!doctype html|<html[\s>]/i.test(errorMessage)) {
      throw new ApiError(503, 'Supabase returned a dashboard/web page instead of its API. Set SUPABASE_URL to the Project URL only (https://your-project-ref.supabase.co).');
    }
    if (error.status === 401 || error.status === 403 || error.code === 'PGRST301') {
      throw new ApiError(503, 'Supabase rejected the API key. Check that SUPABASE_SECRET_KEY is the server-side Secret key from the same project as SUPABASE_URL.');
    }
    throw new ApiError(503, 'The booking database could not complete the request. Check the Supabase project and try again.');
  }
}

async function seedVehicles(client) {
  const { data, error } = await client.from('vehicles').select('id').limit(1);
  handleDatabaseError(error, 'Could not check the vehicle table.');
  if (data.length) return;

  const result = await client.from('vehicles').upsert(initialVehicles, {
    onConflict: 'id',
    ignoreDuplicates: true
  });
  handleDatabaseError(result.error, 'Could not add the initial vehicle list.');
}

function mapVehicle(vehicle) {
  return {
    id: vehicle.id,
    name: vehicle.name,
    type: vehicle.vehicle_type,
    image: vehicle.image,
    seats: vehicle.seats,
    fuel: vehicle.fuel,
    gear: vehicle.transmission,
    price: vehicle.price_label,
    features: vehicle.features,
    status: vehicle.status
  };
}

function mapBooking(booking, customer) {
  return {
    id: Number(booking.id),
    name: customer.name,
    phone: customer.phone,
    email: customer.email || '',
    vehicle: booking.vehicle_id,
    start: String(booking.pickup_at).replace(' ', 'T').slice(0, 16),
    end: String(booking.return_at).replace(' ', 'T').slice(0, 16),
    location: booking.pickup_location,
    notes: booking.notes || '',
    status: booking.status,
    created_at: booking.created_at
  };
}

async function getBookings(client) {
  const { data: bookings, error } = await client
    .from('bookings')
    .select('id,customer_id,vehicle_id,pickup_at,return_at,pickup_location,notes,status,created_at')
    .order('pickup_at', { ascending: true });
  handleDatabaseError(error, 'Could not load bookings.');
  if (!bookings.length) return [];

  const customerIds = [...new Set(bookings.map(booking => booking.customer_id))];
  const { data: customers, error: customerError } = await client
    .from('customers')
    .select('id,name,phone,email')
    .in('id', customerIds);
  handleDatabaseError(customerError, 'Could not load booking customers.');

  const customersById = new Map(customers.map(customer => [customer.id, customer]));
  return bookings.map(booking => mapBooking(booking, customersById.get(booking.customer_id)));
}

async function hasConflict(client, vehicle, start, end, ignoreId) {
  let query = client
    .from('bookings')
    .select('id')
    .eq('vehicle_id', vehicle)
    .in('status', ['confirmed', 'pending'])
    .lt('pickup_at', end)
    .gt('return_at', start)
    .limit(1);
  if (ignoreId !== undefined) query = query.neq('id', ignoreId);
  const { data, error } = await query;
  handleDatabaseError(error, 'Could not check vehicle availability.');
  return data.length > 0;
}

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function tokenSecret() {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new ApiError(503, 'Owner login is not configured.');
  return secret;
}

function createToken(email) {
  const payload = Buffer.from(JSON.stringify({
    email,
    expires: Date.now() + 8 * 60 * 60 * 1000
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', tokenSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function authenticated(req) {
  const authorization = req.headers.authorization || '';
  const [payload, signature] = authorization.replace(/^Bearer\s+/i, '').split('.');
  if (!payload || !signature) return false;
  const expected = crypto.createHmac('sha256', tokenSecret()).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return Boolean(data.email && data.expires > Date.now());
  } catch {
    return false;
  }
}

function parseDateTime(value) {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value));
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/api/health') {
    const client = getSupabase();
    const { error } = await client.from('vehicles').select('id').limit(1);
    handleDatabaseError(error, 'Supabase health check failed.');
    return send(res, 200, { status: 'healthy', database: 'connected' });
  }

  if (req.method === 'GET' && url.pathname === '/api/bootstrap') {
    const client = getSupabase();
    await seedVehicles(client);
    const { data: vehicles, error: vehicleError } = await client
      .from('vehicles')
      .select('id,name,vehicle_type,image,seats,fuel,transmission,price_label,features,status')
      .neq('status', 'disabled')
      .order('name');
    handleDatabaseError(vehicleError, 'Could not load vehicles.');
    const { data: bookings, error: bookingError } = await client
      .from('bookings')
      .select('id,vehicle_id,pickup_at,return_at,status')
      .in('status', ['confirmed', 'pending']);
    handleDatabaseError(bookingError, 'Could not load vehicle availability.');
    return send(res, 200, {
      vehicles: vehicles.map(mapVehicle),
      bookings: bookings.map(booking => ({
        id: Number(booking.id),
        vehicle: booking.vehicle_id,
        start: String(booking.pickup_at).replace(' ', 'T').slice(0, 16),
        end: String(booking.return_at).replace(' ', 'T').slice(0, 16),
        status: booking.status
      }))
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/login') {
    const input = await readBody(req);
    const email = String(process.env.OWNER_EMAIL || '').trim().toLowerCase();
    const password = String(process.env.OWNER_PASSWORD || '');
    if (!email || !password) throw new ApiError(503, 'Owner login is not configured. Add OWNER_EMAIL and OWNER_PASSWORD in Vercel settings.');
    if (!safeEqual(String(input.email || '').trim().toLowerCase(), email)
      || !safeEqual(String(input.password || ''), password)) {
      return send(res, 401, { error: 'Invalid email or password.' });
    }
    return send(res, 200, { token: createToken(email) });
  }

  if (req.method === 'POST' && url.pathname === '/api/bookings') {
    const client = getSupabase();
    await seedVehicles(client);
    const input = await readBody(req);
    const required = ['name', 'phone', 'vehicle', 'start', 'end', 'location'];
    if (required.some(key => !String(input[key] || '').trim())) {
      throw new ApiError(400, 'Please complete all required booking fields.');
    }
    if (!parseDateTime(input.start) || !parseDateTime(input.end) || Date.parse(input.end) <= Date.parse(input.start)) {
      throw new ApiError(400, 'Return must be after pickup. Please enter valid dates and times.');
    }
    const name = String(input.name).trim();
    const phone = String(input.phone).trim();
    const email = String(input.email || '').trim();
    const location = String(input.location).trim();
    if (name.length > 120 || phone.length > 40 || email.length > 254 || location.length > 200) {
      throw new ApiError(400, 'One or more booking fields are too long.');
    }

    const { data: vehicle, error: vehicleError } = await client
      .from('vehicles')
      .select('id')
      .eq('id', String(input.vehicle))
      .neq('status', 'disabled')
      .maybeSingle();
    handleDatabaseError(vehicleError, 'Could not verify the selected vehicle.');
    if (!vehicle) throw new ApiError(400, 'Please select an available vehicle.');
    if (await hasConflict(client, vehicle.id, input.start, input.end)) {
      throw new ApiError(409, 'This vehicle is unavailable for the selected dates.');
    }

    const { data: customer, error: customerError } = await client
      .from('customers')
      .upsert({ name, phone, email }, { onConflict: 'phone' })
      .select('id,name,phone,email')
      .single();
    handleDatabaseError(customerError, 'Could not save customer information.');

    const { data: booking, error: bookingError } = await client
      .from('bookings')
      .insert({
        customer_id: customer.id,
        vehicle_id: vehicle.id,
        pickup_at: input.start,
        return_at: input.end,
        pickup_location: location,
        notes: String(input.notes || '').trim(),
        status: 'pending'
      })
      .select('id,customer_id,vehicle_id,pickup_at,return_at,pickup_location,notes,status,created_at')
      .single();
    handleDatabaseError(bookingError, 'Could not save the booking.');
    return send(res, 201, { booking: mapBooking(booking, customer) });
  }

  if (req.method === 'GET' && url.pathname === '/api/bookings') {
    if (!authenticated(req)) throw new ApiError(401, 'Authentication required.');
    const client = getSupabase();
    return send(res, 200, { bookings: await getBookings(client) });
  }

  const match = url.pathname.match(/^\/api\/bookings\/(\d+)\/status$/);
  if (req.method === 'PATCH' && match) {
    if (!authenticated(req)) throw new ApiError(401, 'Authentication required.');
    const client = getSupabase();
    const input = await readBody(req);
    const allowed = ['confirmed', 'rejected', 'cancelled', 'completed'];
    if (!allowed.includes(input.status)) throw new ApiError(400, 'Invalid booking update.');

    const { data: booking, error: bookingError } = await client
      .from('bookings')
      .select('id,vehicle_id,pickup_at,return_at')
      .eq('id', match[1])
      .maybeSingle();
    handleDatabaseError(bookingError, 'Could not find the booking.');
    if (!booking) throw new ApiError(404, 'Booking not found.');
    if (input.status === 'confirmed'
      && await hasConflict(client, booking.vehicle_id, booking.pickup_at, booking.return_at, booking.id)) {
      throw new ApiError(409, 'Cannot confirm: this vehicle has a conflicting booking.');
    }

    const { error: updateError } = await client
      .from('bookings')
      .update({ status: input.status })
      .eq('id', booking.id);
    handleDatabaseError(updateError, 'Could not update the booking.');
    const updated = (await getBookings(client)).find(item => item.id === Number(booking.id));
    return send(res, 200, { booking: updated });
  }

  return send(res, 404, { error: 'API endpoint not found.' });
}

module.exports = async function apiHandler(req, res) {
  try {
    return await route(req, res);
  } catch (error) {
    if (!(error instanceof ApiError)) console.error('Unhandled API error:', error);
    const status = error instanceof ApiError ? error.status : 500;
    const message = error instanceof ApiError ? error.message : 'The server could not complete the request.';
    return send(res, status, { error: message });
  }
};

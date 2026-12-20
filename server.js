import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-this-secret';
const CURRENCY = 'USD'; // Emilyventures accepts USD only.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
import fs from 'node:fs';
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'emilyventures.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS trips (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, destination TEXT NOT NULL, duration_days INTEGER NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, highlights TEXT NOT NULL, itinerary TEXT NOT NULL, image_url TEXT NOT NULL, price_minor INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'USD', capacity INTEGER NOT NULL DEFAULT 20, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY, booking_code TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id), trip_id INTEGER NOT NULL REFERENCES trips(id), travel_date TEXT NOT NULL, travellers INTEGER NOT NULL, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending_payment', payment_reference TEXT UNIQUE, customer_note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id), reference TEXT NOT NULL UNIQUE, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'initialized', gateway_response TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);

const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase();
if (adminEmail && process.env.ADMIN_PASSWORD) {
  const exists = db.prepare('SELECT id FROM users WHERE email=?').get(adminEmail);
  if (!exists) db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run(process.env.ADMIN_NAME || 'Admin', adminEmail, bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12), 'admin');
}
const tripCount = db.prepare('SELECT COUNT(*) AS n FROM trips').get().n;
if (!tripCount) {
  const itinerary = [
    { day: 1, title: 'Arrival & welcome', detail: 'Arrive, meet your host and check in.' },
    { day: 2, title: 'Coastal city tour', detail: 'Explore local landmarks, markets and beaches.' },
    { day: 3, title: 'Seaside discoveries', detail: 'Visit charming coastal towns and hidden gems.' },
    { day: 4, title: 'A day at your pace', detail: 'Enjoy a flexible day with optional activities.' },
    { day: 5, title: 'Local food experience', detail: 'Taste regional favourites and enjoy sunset views.' },
    { day: 6, title: 'Choose your adventure', detail: 'Select an activity or relax by the ocean.' },
    { day: 7, title: 'Farewell', detail: 'Breakfast, check-out and departure.' }
  ];
  db.prepare(`INSERT INTO trips(slug,title,destination,duration_days,category,description,highlights,itinerary,image_url,price_minor,currency,capacity,active)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)`).run('coastal-escape','Coastal Escape','United States',7,'Solo Explorer Tour','Discover breathtaking coastlines, welcoming seaside towns and memorable local experiences on a thoughtfully paced solo adventure.',JSON.stringify(['Explore coastal towns and beaches','Experience local culture and cuisine','Enjoy flexible solo travel']),JSON.stringify(itinerary),'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1400&q=85',149900,CURRENCY,20);
}

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '100kb', verify: (req, res, buf) => { if (req.originalUrl === '/api/payments/paystack/webhook') req.rawBody = Buffer.from(buf); } }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));
app.use('/api/payments', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));

function safeUser(user) { return { id: user.id, name: user.name, email: user.email, role: user.role }; }
function tokenFor(user) { return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' }); }
function auth(required = true) {
  return (req, res, next) => {
    const token = req.cookies.ev_session || (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!token) return required ? res.status(401).json({ error: 'Please sign in to continue.' }) : next();
    try { req.auth = jwt.verify(token, JWT_SECRET); req.user = db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(req.auth.id); if (!req.user) throw new Error('user missing'); next(); }
    catch { res.clearCookie('ev_session'); return res.status(401).json({ error: 'Your session has expired. Please sign in again.' }); }
  };
}
function admin(req, res, next) { if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' }); next(); }
function cleanTrip(row) { return { ...row, highlights: JSON.parse(row.highlights), itinerary: JSON.parse(row.itinerary), active: !!row.active, price: row.price_minor / 100 }; }
function bookingCode() { return `EV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`; }

app.get('/api/health', (req,res) => res.json({ ok: true, app: 'Emilyventures', paymentsConfigured: !!process.env.PAYSTACK_SECRET_KEY && !process.env.PAYSTACK_SECRET_KEY.includes('replace_me') }));
app.get('/api/config', (req,res) => res.json({ currency: CURRENCY, paystackEnabled: !!process.env.PAYSTACK_SECRET_KEY && !process.env.PAYSTACK_SECRET_KEY.includes('replace_me') }));
app.get('/api/trips', (req,res) => res.json(db.prepare('SELECT * FROM trips WHERE active=1 ORDER BY id DESC').all().map(cleanTrip)));
app.get('/api/trips/:slug', (req,res) => { const trip=db.prepare('SELECT * FROM trips WHERE slug=? AND active=1').get(req.params.slug); if(!trip) return res.status(404).json({error:'Trip not found'}); res.json(cleanTrip(trip)); });

app.post('/api/auth/register', async (req,res) => {
  const { name, email, password } = req.body || {};
  if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '') || typeof password !== 'string' || password.length < 10) return res.status(400).json({error:'Enter your name, a valid email and a password of at least 10 characters.'});
  try { const hash=await bcrypt.hash(password,12); const info=db.prepare('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)').run(name.trim(),email.toLowerCase(),hash); const user=db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(info.lastInsertRowid); res.cookie('ev_session',tokenFor(user),{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:7*86400000}); res.status(201).json({user:safeUser(user)}); }
  catch(e) { if(String(e).includes('UNIQUE')) return res.status(409).json({error:'An account with that email already exists.'}); res.status(500).json({error:'Could not create account.'}); }
});
app.post('/api/auth/login', async (req,res) => { const {email,password}=req.body||{}; const user=db.prepare('SELECT * FROM users WHERE email=?').get((email||'').toLowerCase()); if(!user || !await bcrypt.compare(password||'',user.password_hash)) return res.status(401).json({error:'Email or password is incorrect.'}); res.cookie('ev_session',tokenFor(user),{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:7*86400000}); res.json({user:safeUser(user)}); });
app.post('/api/auth/logout',(req,res)=>{res.clearCookie('ev_session');res.json({ok:true});});
app.get('/api/auth/me',auth(false),(req,res)=>res.json({user:req.user?safeUser(req.user):null}));

app.post('/api/bookings',auth(),(req,res)=>{
  const {tripId,travelDate,travellers,customerNote=''}=req.body||{}; const count=Number(travellers); const trip=db.prepare('SELECT * FROM trips WHERE id=? AND active=1').get(Number(tripId));
  if(!trip) return res.status(404).json({error:'That trip is not available.'});
  if(!/^\d{4}-\d{2}-\d{2}$/.test(travelDate||'') || travelDate < new Date().toISOString().slice(0,10)) return res.status(400).json({error:'Choose a valid future travel date.'});
  if(!Number.isInteger(count)||count<1||count>trip.capacity) return res.status(400).json({error:`Choose between 1 and ${trip.capacity} travellers.`});
  if(trip.price_minor<=0) return res.status(400).json({error:'This trip is not yet open for paid bookings. Please contact us.'});
  const code=bookingCode(); const amount=trip.price_minor*count;
  const info=db.prepare('INSERT INTO bookings(booking_code,user_id,trip_id,travel_date,travellers,amount_minor,currency,customer_note) VALUES(?,?,?,?,?,?,?,?)').run(code,req.user.id,trip.id,travelDate,count,amount,trip.currency,String(customerNote).slice(0,1000));
  res.status(201).json({booking:db.prepare('SELECT b.*,t.title,t.destination FROM bookings b JOIN trips t ON t.id=b.trip_id WHERE b.id=?').get(info.lastInsertRowid)});
});
app.get('/api/bookings/mine',auth(),(req,res)=>res.json(db.prepare('SELECT b.*,t.title,t.destination,t.image_url FROM bookings b JOIN trips t ON t.id=b.trip_id WHERE b.user_id=? ORDER BY b.id DESC').all(req.user.id)));
app.get('/api/bookings/:code',auth(),(req,res)=>{const b=db.prepare('SELECT b.*,t.title,t.destination FROM bookings b JOIN trips t ON t.id=b.trip_id WHERE b.booking_code=? AND (b.user_id=? OR ?=1)').get(req.params.code,req.user.id,req.user.role==='admin'?1:0); if(!b)return res.status(404).json({error:'Booking not found'});res.json(b);});

app.post('/api/payments/paystack/initialize',auth(),async(req,res)=>{
  const {bookingCode:code}=req.body||{}; const booking=db.prepare('SELECT * FROM bookings WHERE booking_code=? AND user_id=?').get(code,req.user.id);
  if(!booking)return res.status(404).json({error:'Booking not found.'}); if(booking.status==='paid')return res.status(409).json({error:'This booking is already paid.'});
  if(!process.env.PAYSTACK_SECRET_KEY || process.env.PAYSTACK_SECRET_KEY.includes('replace_me')) return res.status(503).json({error:'Online payments are not configured yet. The site owner must add Paystack API keys.'});
  const reference=`EV${Date.now()}${crypto.randomBytes(4).toString('hex')}`;
  try {
    const response=await fetch('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:`Bearer ${process.env.PAYSTACK_SECRET_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({email:req.user.email,amount:booking.amount_minor,currency:booking.currency,reference,callback_url:`${BASE_URL}/payment-result.html`,metadata:{booking_code:booking.booking_code,user_id:req.user.id}})});
    const data=await response.json(); if(!response.ok||!data.status) return res.status(502).json({error:data.message||'Payment provider could not start checkout.'});
    db.prepare('INSERT INTO payments(booking_id,reference,amount_minor,currency,status) VALUES(?,?,?,?,?)').run(booking.id,reference,booking.amount_minor,booking.currency,'initialized'); db.prepare('UPDATE bookings SET payment_reference=? WHERE id=?').run(reference,booking.id);
    res.json({authorizationUrl:data.data.authorization_url,reference});
  } catch {res.status(502).json({error:'Could not connect to the payment provider.'});}
});
async function verifyPaystack(reference) {
  const response=await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,{headers:{Authorization:`Bearer ${process.env.PAYSTACK_SECRET_KEY}`}}); const result=await response.json();
  if(!response.ok||!result.status) throw new Error('Payment verification failed'); return result.data;
}
async function applyVerifiedPayment(reference,data) {
  const payment=db.prepare('SELECT * FROM payments WHERE reference=?').get(reference); if(!payment) return false;
  if(data.status!=='success'||Number(data.amount)!==payment.amount_minor||data.currency!==payment.currency) return false;
  const tx=db.transaction(()=>{db.prepare("UPDATE payments SET status='success',gateway_response=? WHERE reference=?").run(JSON.stringify({id:data.id,channel:data.channel,paid_at:data.paid_at}),reference);db.prepare("UPDATE bookings SET status='paid' WHERE id=?").run(payment.booking_id);}); tx(); return true;
}
app.get('/api/payments/paystack/verify/:reference',auth(),async(req,res)=>{try{const payment=db.prepare('SELECT p.*,b.user_id FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE p.reference=?').get(req.params.reference);if(!payment|| (payment.user_id!==req.user.id&&req.user.role!=='admin'))return res.status(404).json({error:'Payment not found.'});const data=await verifyPaystack(req.params.reference);const paid=await applyVerifiedPayment(req.params.reference,data);res.json({paid,status:data.status,reference:data.reference});}catch{res.status(502).json({error:'Unable to verify payment right now.'});}});
app.post('/api/payments/paystack/webhook',(req,res)=>{
  const secret=process.env.PAYSTACK_WEBHOOK_SECRET||process.env.PAYSTACK_SECRET_KEY; const signature=req.get('paystack-signature') || req.get('x-paystack-signature');
  if(!secret||!signature||!req.rawBody)return res.sendStatus(401);
  const expected=crypto.createHmac('sha512',secret).update(req.rawBody).digest('hex'); if(signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return res.sendStatus(401);
  res.sendStatus(200);
  if(req.body?.event==='charge.success'&&req.body?.data?.reference) applyVerifiedPayment(req.body.data.reference,req.body.data).catch(()=>{});
});

app.get('/api/admin/summary',auth(),admin,(req,res)=>{const bookings=db.prepare('SELECT COUNT(*) n FROM bookings').get().n;const paid=db.prepare("SELECT COUNT(*) n FROM bookings WHERE status='paid'").get().n;const revenue=db.prepare("SELECT COALESCE(SUM(amount_minor),0) n FROM bookings WHERE status='paid'").get().n;const customers=db.prepare("SELECT COUNT(*) n FROM users WHERE role='customer'").get().n;res.json({bookings,paid,revenue:revenue/100,customers,currency:CURRENCY});});
app.get('/api/admin/bookings',auth(),admin,(req,res)=>res.json(db.prepare('SELECT b.*,u.name customer_name,u.email,t.title trip_title FROM bookings b JOIN users u ON u.id=b.user_id JOIN trips t ON t.id=b.trip_id ORDER BY b.id DESC').all()));
app.get('/api/admin/trips',auth(),admin,(req,res)=>res.json(db.prepare('SELECT * FROM trips ORDER BY id DESC').all().map(cleanTrip)));
app.post('/api/admin/trips',auth(),admin,(req,res)=>{
 const x=req.body||{}; if(!x.title||!x.destination||!Number.isInteger(Number(x.duration_days))||!Number.isFinite(Number(x.price)))return res.status(400).json({error:'Title, destination, duration and price are required.'});
 const slug=String(x.slug||x.title).toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); const info=db.prepare(`INSERT INTO trips(slug,title,destination,duration_days,category,description,highlights,itinerary,image_url,price_minor,currency,capacity,active) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(slug,x.title,x.destination,Number(x.duration_days),x.category||'Guided Tour',x.description||'',JSON.stringify(Array.isArray(x.highlights)?x.highlights:[]),JSON.stringify(Array.isArray(x.itinerary)?x.itinerary:[]),x.image_url||'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',Math.round(Number(x.price)*100),CURRENCY,Math.max(1,Number(x.capacity)||20),x.active===false?0:1);res.status(201).json({id:info.lastInsertRowid});
});
app.patch('/api/admin/trips/:id',auth(),admin,(req,res)=>{const x=req.body||{};const old=db.prepare('SELECT * FROM trips WHERE id=?').get(Number(req.params.id));if(!old)return res.status(404).json({error:'Trip not found.'});const fields={title:x.title??old.title,destination:x.destination??old.destination,duration_days:Number(x.duration_days??old.duration_days),category:x.category??old.category,description:x.description??old.description,price_minor:x.price===undefined?old.price_minor:Math.round(Number(x.price)*100),currency:CURRENCY,capacity:Number(x.capacity??old.capacity),active:x.active===undefined?old.active:(x.active?1:0),image_url:x.image_url??old.image_url};db.prepare('UPDATE trips SET title=?,destination=?,duration_days=?,category=?,description=?,price_minor=?,currency=?,capacity=?,active=?,image_url=? WHERE id=?').run(fields.title,fields.destination,fields.duration_days,fields.category,fields.description,fields.price_minor,fields.currency,fields.capacity,fields.active,fields.image_url,old.id);res.json({ok:true});});
app.patch('/api/admin/bookings/:id',auth(),admin,(req,res)=>{const allowed=['pending_payment','paid','confirmed','cancelled','refunded'];if(!allowed.includes(req.body?.status))return res.status(400).json({error:'Invalid booking status.'});db.prepare('UPDATE bookings SET status=? WHERE id=?').run(req.body.status,Number(req.params.id));res.json({ok:true});});

app.get('/payment-result.html',(req,res)=>res.sendFile(path.join(__dirname,'public','payment-result.html')));
app.get('/admin',(req,res)=>res.sendFile(path.join(__dirname,'public','admin.html')));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.listen(PORT,()=>console.log(`Emilyventures running at ${BASE_URL}`));

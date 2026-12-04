import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import sharp from 'sharp';
import archiver from 'archiver';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const need = ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'JWT_SECRET', 'ADMIN_USER', 'ADMIN_PASSWORD_HASH'];
for (const k of need) if (!process.env[k]) { console.error(`Falta la variable ${k} (ver .env.example)`); process.exit(1); }

const { SUPABASE_URL, SUPABASE_SERVICE_KEY, JWT_SECRET, ADMIN_USER, ADMIN_PASSWORD_HASH } = process.env;
const BUCKET = process.env.SUPABASE_BUCKET || 'photos';
const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 15);
const PROD = process.env.NODE_ENV === 'production';
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const store = db.storage.from(BUCKET);
const __dir = path.dirname(fileURLToPath(import.meta.url));
const UUID = /^[0-9a-f-]{36}$/i;
const clean = (v, max) => String(v ?? '').trim().slice(0, max);

const app = express();
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"],
    imgSrc: ["'self'", 'data:', 'blob:', 'https://*.supabase.co'],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ['https://fonts.gstatic.com'],
    scriptSrc: ["'self'"], connectSrc: ["'self'"], objectSrc: ["'none'"]
  } }
}));
app.use(express.json({ limit: '50kb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dir, 'public'), { maxAge: PROD ? '1h' : 0 }));

/* ---------- helpers ---------- */
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'Error del servidor' }); });
const url = p => store.getPublicUrl(p).data.publicUrl;
const pub = p => { const { original_path, hash, ...r } = p; return { ...r, thumb_url: url(p.thumb_path), web_url: url(p.web_path) }; };
const fail = (res, where, error) => {
  console.error(`SUPABASE ERROR (${where}):`, error);
  return res.status(500).json({ error: 'No se pudo leer la información', detalle: PROD ? undefined : error?.message });
};

const requireAdmin = (req, res, next) => {
  try { if (jwt.verify(req.cookies.session, JWT_SECRET).role !== 'admin') throw 0; next(); }
  catch { res.status(401).json({ error: 'No autorizado' }); }
};
// Protección extra contra CSRF: las mutaciones solo se aceptan desde el mismo origen
const sameOriginOnly = (req, res, next) => {
  if (req.method === 'GET') return next();
  const o = req.get('origin');
  if (o && new URL(o).host !== req.get('host')) return res.status(403).json({ error: 'Origen no permitido' });
  next();
};

/* ---------- sesión ---------- */
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, message: { error: 'Demasiados intentos. Espera 15 minutos.' } });

app.post('/api/admin/login', sameOriginOnly, loginLimiter, wrap(async (req, res) => {
  const { user = '', password = '' } = req.body || {};
  const okPass = await bcrypt.compare(String(password), ADMIN_PASSWORD_HASH);
  const okUser = String(user).trim().toLowerCase() === ADMIN_USER.trim().toLowerCase();
  if (!okPass || !okUser) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  const token = jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: '8h' });
  res.cookie('session', token, { httpOnly: true, secure: PROD, sameSite: 'strict', maxAge: 8 * 3600 * 1000 });
  res.json({ ok: true });
}));
app.post('/api/admin/logout', (req, res) => { res.clearCookie('session'); res.json({ ok: true }); });
app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ admin: true }));

/* ---------- API pública (solo lectura) ---------- */
app.get('/api/site', wrap(async (req, res) => {
  const { data: s, error } = await db.from('settings').select('*').eq('id', 1).single();
  if (error || !s) return fail(res, 'settings', error);
  let hero = null;
  if (s.hero_photo_id) { const { data: p } = await db.from('photos').select('web_path').eq('id', s.hero_photo_id).single(); if (p) hero = url(p.web_path); }
  res.json({ ...s, hero_url: hero });
}));

app.get('/api/albums', wrap(async (req, res) => {
  const { data: albums, error } = await db.from('albums').select('*').order('position');
  if (error) return fail(res, 'albums', error);
  const { data: photos, error: e2 } = await db.from('photos').select('id,album_id,thumb_path');
  if (e2) return fail(res, 'photos', e2);
  res.json((albums || []).map(a => {
    const mine = (photos || []).filter(p => p.album_id === a.id);
    const cover = mine.find(p => p.id === a.cover_photo_id) || mine[0];
    return { ...a, count: mine.length, cover_url: cover ? url(cover.thumb_path) : null };
  }));
}));

app.get('/api/photos', wrap(async (req, res) => {
  let q = db.from('photos').select('*').order('created_at', { ascending: false }).limit(500);
  if (req.query.album) { if (!UUID.test(req.query.album)) return res.json([]); q = q.eq('album_id', req.query.album); }
  const { data, error } = await q;
  if (error) return fail(res, 'photos', error);
  res.json((data || []).map(pub));
}));

app.get('/api/photos/:id', wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'No existe' });
  const { data } = await db.from('photos').select('*').eq('id', req.params.id).single();
  data ? res.json(pub(data)) : res.status(404).json({ error: 'No existe' });
}));

const fname = (p, i = '') => `${(p.title || 'matheo-agustin').replace(/[^\w\-áéíóúñ ]/gi, '').trim().replace(/\s+/g, '-') || 'foto'}${i}.${p.original_path.split('.').pop()}`;

app.get('/api/photos/:id/download', wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).end();
  const { data: p } = await db.from('photos').select('*').eq('id', req.params.id).single();
  if (!p) return res.status(404).end();
  const { data, error } = await store.download(p.original_path);
  if (error) return res.status(502).json({ error: 'No se pudo descargar' });
  res.set({ 'Content-Type': p.mime, 'Content-Disposition': `attachment; filename="${fname(p)}"` });
  res.send(Buffer.from(await data.arrayBuffer()));
}));

app.get('/api/albums/:id/zip', rateLimit({ windowMs: 60000, limit: 6 }), wrap(async (req, res) => {
  const all = req.params.id === 'todas';
  if (!all && !UUID.test(req.params.id)) return res.status(404).end();
  let q = db.from('photos').select('*').order('created_at').limit(300);
  if (!all) q = q.eq('album_id', req.params.id);
  const { data: photos } = await q;
  if (!photos?.length) return res.status(404).json({ error: 'Álbum vacío' });
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="matheo-agustin-album.zip"' });
  const zip = archiver('zip', { store: true });
  zip.on('error', () => res.end());
  zip.pipe(res);
  for (const [i, p] of photos.entries()) {
    const { data } = await store.download(p.original_path);
    if (data) zip.append(Buffer.from(await data.arrayBuffer()), { name: fname(p, `-${i + 1}`) });
  }
  await zip.finalize();
}));

/* ---------- API de administración ---------- */
const admin = express.Router();
admin.use(sameOriginOnly, requireAdmin);

admin.get('/stats', wrap(async (req, res) => {
  const { data: ph } = await db.from('photos').select('size_bytes');
  const { count: albums } = await db.from('albums').select('*', { count: 'exact', head: true });
  const { data: recent } = await db.from('photos').select('*').order('created_at', { ascending: false }).limit(6);
  res.json({ photos: ph?.length || 0, albums, bytes: (ph || []).reduce((n, p) => n + Number(p.size_bytes), 0), recent: (recent || []).map(pub) });
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 20 } });
const MIME = { jpeg: ['image/jpeg', 'jpg'], png: ['image/png', 'png'], webp: ['image/webp', 'webp'] };

async function putFile(dir, name, buf, type) {
  const { error } = await store.upload(`${dir}/${name}`, buf, { contentType: type, cacheControl: '31536000' });
  if (error) throw error;
  return `${dir}/${name}`;
}
// Valida el contenido real (no la extensión), crea versión web + miniatura y guarda el original intacto
async function ingest(buf) {
  const meta = await sharp(buf).metadata().catch(() => null);
  if (!meta || !MIME[meta.format]) throw new Error('Formato no permitido (solo JPG, PNG o WEBP)');
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  const { data: dup } = await db.from('photos').select('id').eq('hash', hash).maybeSingle();
  if (dup) throw new Error('Foto duplicada');
  const dir = crypto.randomUUID(), [mime, ext] = MIME[meta.format];
  const web = await sharp(buf).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const thumb = await sharp(buf).rotate().resize({ width: 640, withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
  const [original_path, web_path, thumb_path] = await Promise.all([
    putFile(dir, `original.${ext}`, buf, mime), putFile(dir, 'web.webp', web, 'image/webp'), putFile(dir, 'thumb.webp', thumb, 'image/webp')
  ]);
  const swap = meta.orientation >= 5;
  return { original_path, web_path, thumb_path, mime, hash, size_bytes: buf.length, width: swap ? meta.height : meta.width, height: swap ? meta.width : meta.height };
}
const rm = p => store.remove([p.original_path, p.web_path, p.thumb_path]);

admin.post('/photos', upload.array('files', 20), wrap(async (req, res) => {
  const album_id = UUID.test(req.body.album_id || '') ? req.body.album_id : null;
  const done = [], failed = [];
  for (const f of req.files || []) {
    try {
      const row = await ingest(f.buffer);
      const title = clean(f.originalname.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), 120);
      const { data, error } = await db.from('photos').insert({ ...row, album_id, title }).select().single();
      if (error) throw error;
      done.push(pub(data));
    } catch (e) { console.error('UPLOAD ERROR:', e); failed.push({ name: f.originalname, error: e.message }); }
  }
  res.status(done.length ? 201 : 400).json({ done, failed });
}));

admin.use((err, req, res, next) => res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `Máximo ${MAX_MB} MB por foto` : 'Carga inválida' }));

admin.patch('/photos/:id', wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).end();
  const b = req.body || {}, u = {};
  if ('title' in b) u.title = clean(b.title, 120);
  if ('description' in b) u.description = clean(b.description, 500);
  if ('album_id' in b) u.album_id = UUID.test(b.album_id || '') ? b.album_id : null;
  const { data, error } = await db.from('photos').update(u).eq('id', req.params.id).select().single();
  error ? res.status(400).json({ error: 'No se pudo guardar' }) : res.json(pub(data));
}));

admin.put('/photos/:id/file', upload.single('file'), wrap(async (req, res) => {
  if (!UUID.test(req.params.id) || !req.file) return res.status(400).json({ error: 'Falta el archivo' });
  const { data: old } = await db.from('photos').select('*').eq('id', req.params.id).single();
  if (!old) return res.status(404).end();
  try {
    const row = await ingest(req.file.buffer);
    const { data } = await db.from('photos').update(row).eq('id', old.id).select().single();
    await rm(old);
    res.json(pub(data));
  } catch (e) { res.status(400).json({ error: e.message }); }
}));

admin.delete('/photos/:id', wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).end();
  const { data: p } = await db.from('photos').select('*').eq('id', req.params.id).single();
  if (!p) return res.status(404).end();
  await db.from('photos').delete().eq('id', p.id);
  await rm(p);
  res.json({ ok: true });
}));

admin.post('/albums', wrap(async (req, res) => {
  const name = clean(req.body?.name, 60);
  if (!name) return res.status(400).json({ error: 'Escribe un nombre' });
  const { count } = await db.from('albums').select('*', { count: 'exact', head: true });
  const { data } = await db.from('albums').insert({ name, position: count || 0 }).select().single();
  res.status(201).json(data);
}));
admin.patch('/albums/:id', wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).end();
  const b = req.body || {}, u = {};
  if ('name' in b && clean(b.name, 60)) u.name = clean(b.name, 60);
  if ('cover_photo_id' in b) u.cover_photo_id = UUID.test(b.cover_photo_id || '') ? b.cover_photo_id : null;
  const { data, error } = await db.from('albums').update(u).eq('id', req.params.id).select().single();
  error ? res.status(400).json({ error: 'No se pudo guardar' }) : res.json(data);
}));
admin.delete('/albums/:id', wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).end();
  await db.from('albums').delete().eq('id', req.params.id); // las fotos quedan sin álbum, no se borran
  res.json({ ok: true });
}));

admin.put('/settings', wrap(async (req, res) => {
  const b = req.body || {}, u = {};
  if ('baby_name' in b) u.baby_name = clean(b.baby_name, 100);
  if ('welcome' in b) u.welcome = clean(b.welcome, 160);
  if ('extra_info' in b) u.extra_info = clean(b.extra_info, 600);
  if ('birth_date' in b) u.birth_date = /^\d{4}-\d{2}-\d{2}$/.test(b.birth_date) ? b.birth_date : null;
  if ('birth_time' in b) u.birth_time = /^\d{2}:\d{2}$/.test(b.birth_time) ? b.birth_time : null;
  if ('hero_photo_id' in b) u.hero_photo_id = UUID.test(b.hero_photo_id || '') ? b.hero_photo_id : null;
  const { error } = await db.from('settings').update(u).eq('id', 1);
  error ? res.status(400).json({ error: 'No se pudo guardar' }) : res.json({ ok: true });
}));
app.use('/api/admin', admin);

app.use('/api', (req, res) => res.status(404).json({ error: 'No existe' }));
app.get('*', (req, res) => res.sendFile(path.join(__dir, 'public', 'index.html')));

app.listen(process.env.PORT || 3000, () => console.log(`Álbum de Matheo listo en http://localhost:${process.env.PORT || 3000}`));
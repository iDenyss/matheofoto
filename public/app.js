'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const S = { site: null, albums: [], photos: [], album: '', admin: false };

async function api(path, opts = {}) {
  const o = { credentials: 'same-origin', ...opts };
  if (o.body && !(o.body instanceof FormData)) { o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(o.body); }
  const r = await fetch('/api' + path, o);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Algo salió mal. Inténtalo de nuevo.');
  return j;
}
function toast(msg, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
  $('#toasts').append(t); setTimeout(() => t.remove(), 3800);
}
const bytes = n => n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1e6).toFixed(1) + ' MB';

/* ---------- datos de nacimiento ---------- */
function birth(s) {
  if (!s.birth_date) return null;
  const [y, m, d] = s.birth_date.split('-').map(Number);
  const [hh, mm] = (s.birth_time || '00:00').split(':').map(Number);
  const b = new Date(y, m - 1, d, hh, mm), n = new Date();
  let yy = n.getFullYear() - y, mo = n.getMonth() - (m - 1), dd = n.getDate() - d;
  if (dd < 0) { mo--; dd += new Date(n.getFullYear(), n.getMonth(), 0).getDate(); }
  if (mo < 0) { yy--; mo += 12; }
  const p = (v, u, us) => `${v} ${v === 1 ? u : us}`;
  const parts = [];
  if (yy > 0) parts.push(p(yy, 'año', 'años'));
  parts.push(p(mo, 'mes', 'meses'), p(dd, 'día', 'días'));
  const long = new Intl.DateTimeFormat('es-CL', { dateStyle: 'long' }).format(b);
  const wd = new Intl.DateTimeFormat('es-CL', { weekday: 'long' }).format(b);
  return { age: parts.join(', '), long, wd: wd[0].toUpperCase() + wd.slice(1), time: s.birth_time ? s.birth_time + ' h' : null };
}

/* ---------- vista pública ---------- */
const DECOR = `
<svg class="deco" style="top:56px;left:0;width:100%;height:150px" aria-hidden="true"><g class="nube"><ellipse cx="60" cy="40" rx="46" ry="16"/><ellipse cx="90" cy="30" rx="30" ry="18"/></g>
<g class="nube" style="animation-delay:-19s;animation-duration:52s"><ellipse cx="60" cy="105" rx="38" ry="12"/><ellipse cx="82" cy="97" rx="24" ry="14"/></g></svg>
<svg class="deco" style="top:78px;right:7%;width:70px" viewBox="0 0 64 64" aria-hidden="true"><path d="M44 8a26 26 0 1 0 12 40A22 22 0 0 1 44 8z" fill="#f3dca0" stroke="#c4a053" stroke-width="2"/></svg>
${[[12, 30], [26, 12], [78, 20], [88, 52], [8, 70]].map(([x, y], i) => `<svg class="deco" style="left:${x}%;top:${y}%;width:16px" viewBox="0 0 20 20" aria-hidden="true"><path class="estrella" style="animation-delay:${i * .7}s;transform-origin:center;transform-box:fill-box" d="M10 0l2.5 7.5L20 10l-7.5 2.5L10 20l-2.5-7.5L0 10l7.5-2.5z"/></svg>`).join('')}`;

async function renderHome() {
  document.title = (S.site?.baby_name || 'Matheo Agustín') + ' · Álbum digital';
  const s = S.site, b = birth(s);
  const moments = S.albums.find(a => /momentos especiales/i.test(a.name));
  const special = moments ? S.photos.filter(p => p.album_id === moments.id).slice(0, 4) : [];
  app.innerHTML = `
  <header class="hero" id="inicio">${DECOR}
    <div class="top"><span>🌙 ${esc(s.baby_name.split(' ').slice(0, 2).join(' '))}</span><a href="#/admin">Administrar</a></div>
    <div class="wrap">
      <div class="arch">${s.hero_url ? `<img src="${esc(s.hero_url)}" alt="${esc(s.baby_name)}" fetchpriority="high">` : '<div class="vacio">🧸</div>'}</div>
      <h1>${esc(s.baby_name)}</h1>
      <p class="w">${esc(s.welcome)}</p>
      <div class="acts"><a class="btn" href="#galeria" data-go="galeria">Ver galería</a><a class="btn sec" href="/api/albums/todas/zip" download>Descargar fotografías</a></div>
    </div>
  </header>
  <section id="nacimiento"><div class="wrap"><h2>Su llegada</h2><p class="lead">El día en que todo cambió.</p>
    ${b ? `<div class="nac">
      <div class="dato"><small>Día</small><b>${b.wd}</b></div>
      <div class="dato"><small>Fecha</small><b>${b.long}</b></div>
      ${b.time ? `<div class="dato"><small>Hora</small><b>${b.time}</b></div>` : ''}
      <div class="dato"><small>Hoy tiene</small><b>${b.age}</b></div></div>` : '<p class="vacio-txt">Pronto compartiremos su fecha de nacimiento.</p>'}
    ${s.extra_info ? `<p class="extra">${esc(s.extra_info)}</p>` : ''}</div></section>
  <section id="galeria"><div class="wrap"><h2>Galería</h2><p class="lead">Toca una foto para verla en grande y descargarla.</p>
    <div class="chips" id="chips"></div><div class="bar" id="bar"></div><div class="masonry" id="grid"></div></div></section>
  ${special.length ? `<section class="momentos"><div class="wrap"><h2>Momentos especiales</h2><p class="lead">Los que queremos guardar para siempre.</p><div class="masonry" id="special"></div></div></section>` : ''}
  <section id="albumes"><div class="wrap"><h2>Álbumes</h2><p class="lead">Cada etapa en su propio lugar.</p>
    <div class="albums">${S.albums.map(a => `<button class="alb" data-album="${a.id}"><div class="img">${a.cover_url ? `<img loading="lazy" src="${esc(a.cover_url)}" alt="">` : '🧸'}</div><div class="t"><b>${esc(a.name)}</b><br><small>${a.count} ${a.count === 1 ? 'foto' : 'fotos'}</small></div></button>`).join('')}</div></div></section>
  <footer><p>Cada fotografía guarda un recuerdo, cada momento cuenta una historia y cada sonrisa hace nuestro mundo más bonito. Bienvenido al pequeño mundo de ${esc(s.baby_name.split(' ').slice(0, 2).join(' '))}.</p><span>🌙 ⭐ ☁️</span></footer>`;
  drawGallery(); if (special.length) $('#special').innerHTML = special.map((p, i) => card(p, i)).join('');
  app.onclick = e => {
    const go = e.target.closest('[data-go]'); if (go) { e.preventDefault(); $('#' + go.dataset.go).scrollIntoView(); }
    const al = e.target.closest('[data-album]'); if (al) { S.album = al.dataset.album; drawGallery(); $('#galeria').scrollIntoView(); }
    const ch = e.target.closest('[data-chip]'); if (ch) { S.album = ch.dataset.chip; drawGallery(); }
    const c = e.target.closest('[data-photo]'); if (c) openLb(c.closest('#special') ? S.photos.filter(p => p.album_id === moments.id) : visible(), c.dataset.photo);
  };
}
const visible = () => S.photos.filter(p => !S.album || p.album_id === S.album);
const card = p => `<button class="card" data-photo="${p.id}" aria-label="Ver ${esc(p.title || 'foto')}"><img loading="lazy" src="${esc(p.thumb_url)}" alt="${esc(p.title || 'Fotografía')}" ${p.width ? `width="${p.width}" height="${p.height}"` : ''}>${p.title ? `<span class="cap">${esc(p.title)}</span>` : ''}</button>`;
function drawGallery() {
  $('#chips').innerHTML = [{ id: '', name: 'Todas' }, ...S.albums].map(a => `<button class="chip" data-chip="${a.id}" aria-pressed="${a.id === S.album}">${esc(a.name)}</button>`).join('');
  const v = visible();
  $('#bar').innerHTML = `<span>${v.length} ${v.length === 1 ? 'foto' : 'fotos'}</span>${v.length ? `<a class="btn sm sec" download href="/api/albums/${S.album || 'todas'}/zip">Descargar ${S.album ? 'este álbum' : 'todo'} (ZIP)</a>` : ''}`;
  $('#grid').innerHTML = v.length ? v.map(card).join('') : '<p class="vacio-txt">Aún no hay fotos aquí. Vuelve pronto 🌙</p>';
}

/* ---------- lightbox ---------- */
let LB = { list: [], i: 0 };
function openLb(list, id) {
  LB = { list, i: Math.max(0, list.findIndex(p => p.id === id)) };
  const box = $('#lightbox'); box.hidden = false; document.body.style.overflow = 'hidden'; paintLb();
  history.replaceState(null, '', '#/foto/' + LB.list[LB.i].id);
}
function paintLb() {
  const p = LB.list[LB.i], box = $('#lightbox');
  box.innerHTML = `<div class="stage"><img src="${esc(p.web_url)}" alt="${esc(p.title || 'Fotografía')}"></div>
    <button class="nav prev" aria-label="Anterior">‹</button><button class="nav next" aria-label="Siguiente">›</button><button class="nav x" aria-label="Cerrar">✕</button>
    <div class="info"><div><b>${esc(p.title)}</b><br><small>${esc(p.description)}</small></div>
    <div class="acts"><button class="btn sm sec" data-share>Compartir enlace</button><a class="btn sm" href="/api/photos/${p.id}/download" download>Descargar original</a></div></div>`;
  box.querySelectorAll('.prev,.next').forEach(b => b.style.display = LB.list.length > 1 ? '' : 'none');
  history.replaceState(null, '', '#/foto/' + p.id);
}
function stepLb(d) { LB.i = (LB.i + d + LB.list.length) % LB.list.length; paintLb(); }
function closeLb() { $('#lightbox').hidden = true; document.body.style.overflow = ''; if (location.hash.startsWith('#/foto')) history.replaceState(null, '', '#/'); }
$('#lightbox').addEventListener('click', async e => {
  if (e.target.closest('.prev')) stepLb(-1);
  else if (e.target.closest('.next')) stepLb(1);
  else if (e.target.closest('.x') || e.target.classList.contains('stage')) closeLb();
  else if (e.target.closest('[data-share]')) {
    const link = `${location.origin}/#/foto/${LB.list[LB.i].id}`;
    try { navigator.share ? await navigator.share({ url: link, title: S.site.baby_name }) : (await navigator.clipboard.writeText(link), toast('Enlace copiado')); } catch { }
  }
});
let sx = 0;
$('#lightbox').addEventListener('touchstart', e => sx = e.touches[0].clientX, { passive: true });
$('#lightbox').addEventListener('touchend', e => { const d = e.changedTouches[0].clientX - sx; if (Math.abs(d) > 60 && LB.list.length > 1) stepLb(d < 0 ? 1 : -1); });
addEventListener('keydown', e => { if ($('#lightbox').hidden) return; if (e.key === 'Escape') closeLb(); if (e.key === 'ArrowRight') stepLb(1); if (e.key === 'ArrowLeft') stepLb(-1); });

/* ---------- login ---------- */
function renderLogin() {
  app.onclick = null;
  app.innerHTML = `<div class="login"><form id="lf"><h2>Acceso familiar</h2><p class="lead" style="margin:0">Solo para administrar el álbum.</p>
    <label>Usuario<input name="user" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" required></label>
    <label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
    <button class="btn">Entrar</button><a href="#/">← Volver al álbum</a></form></div>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await api('/admin/login', { method: 'POST', body: f }); S.admin = true; location.hash === '#/admin' ? renderAdmin() : (location.hash = '#/admin'); } catch (x) { toast(x.message, 1); }
  };
}

/* ---------- panel de administración ---------- */
let tab = 'resumen';
async function renderAdmin() {
  try { await api('/admin/me'); } catch { return renderLogin(); }
  const tabs = [['resumen', 'Resumen'], ['fotos', 'Fotos'], ['albumes', 'Álbumes'], ['bebe', 'Datos del bebé']];
  app.innerHTML = `<div class="adm"><nav class="side"><h3>🌙 Panel</h3>
    ${tabs.map(([k, n]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${n}</button>`).join('')}
    <a class="fin" href="#/">Ver el álbum</a><button id="out">Cerrar sesión</button></nav><main class="main" id="main"></main></div>`;
  app.onclick = e => { const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; renderAdmin(); } };
  $('#out').onclick = async () => { await api('/admin/logout', { method: 'POST' }); S.admin = false; location.hash = '#/'; };
  await ({ resumen: tResumen, fotos: tFotos, albumes: tAlbumes, bebe: tBebe })[tab]();
}
const main = () => $('#main');

async function tResumen() {
  const st = await api('/admin/stats');
  main().innerHTML = `<h2>Resumen</h2><div class="stats">
    <div class="stat"><b>${st.photos}</b>Fotografías</div><div class="stat"><b>${st.albums}</b>Álbumes</div><div class="stat"><b>${bytes(st.bytes)}</b>Almacenamiento</div></div>
    <div class="panel"><h3>Subidas recientemente</h3><div class="prevs" style="grid-template-columns:repeat(auto-fill,minmax(110px,1fr))">${st.recent.map(p => `<img src="${esc(p.thumb_url)}" alt="">`).join('') || '<p class="lead">Aún no hay fotos.</p>'}</div></div>`;
}

async function tFotos() {
  const [albums, photos] = await Promise.all([api('/albums'), api('/photos')]);
  S.albums = albums; S.photos = photos;
  const opts = (sel) => `<option value="">Sin álbum</option>` + albums.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  main().innerHTML = `<h2>Fotos</h2>
  <div class="panel"><h3>Subir fotografías</h3>
    <label style="max-width:300px;margin:10px 0">Álbum de destino<select id="up-album">${opts('')}</select></label>
    <div class="drop" id="drop"><b>Toca para elegir tus fotos</b><br>o arrástralas aquí · JPG, PNG o WEBP · hasta 20 a la vez</div>
    <input id="files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden>
    <div class="prevs" id="prevs"></div><div class="prog" hidden><i></i></div>
    <button class="btn" id="go" hidden>Publicar fotos</button></div>
  <div class="agrid">${photos.map(p => `<div class="aitem" data-id="${p.id}"><img loading="lazy" src="${esc(p.thumb_url)}" alt=""><div class="b"><b>${esc(p.title || 'Sin título')}</b><button class="btn sm sec" data-edit="${p.id}">Editar</button></div></div>`).join('')}</div>`;
  let picked = [];
  const show = fs => {
    picked = [...fs].filter(f => /^image\/(jpeg|png|webp)$/.test(f.type)).slice(0, 20);
    $('#prevs').innerHTML = picked.map(f => `<img src="${URL.createObjectURL(f)}" alt="">`).join(''); $('#go').hidden = !picked.length;
  };
  const drop = $('#drop');
  drop.onclick = () => $('#files').click();
  $('#files').onchange = e => show(e.target.files);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); show(e.dataTransfer.files); };
  $('#go').onclick = () => {
    const fd = new FormData(); fd.append('album_id', $('#up-album').value); picked.forEach(f => fd.append('files', f));
    const xhr = new XMLHttpRequest(), bar = $('.prog'); bar.hidden = false; $('#go').disabled = true;
    xhr.open('POST', '/api/admin/photos');
    xhr.upload.onprogress = e => bar.firstChild.style.width = (e.loaded / e.total * 100) + '%';
    xhr.onload = () => {
      const j = JSON.parse(xhr.responseText || '{}');
      if (j.done?.length) toast(`${j.done.length} ${j.done.length === 1 ? 'foto publicada' : 'fotos publicadas'}`);
      (j.failed || []).forEach(f => toast(`${f.name}: ${f.error}`, 1)); if (j.error) toast(j.error, 1);
      tFotos();
    };
    xhr.onerror = () => { toast('Se cortó la conexión. Inténtalo de nuevo.', 1); $('#go').disabled = false; };
    xhr.send(fd);
  };
  main().onclick = e => { const b = e.target.closest('[data-edit]'); if (b) editModal(photos.find(p => p.id === b.dataset.edit), albums); };
}

function editModal(p, albums) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="panel"><img src="${esc(p.thumb_url)}" alt="" style="max-height:180px;object-fit:contain;border-radius:12px">
    <label>Título<input id="e-t" maxlength="120" value="${esc(p.title)}"></label>
    <label>Descripción<textarea id="e-d" rows="2" maxlength="500">${esc(p.description)}</textarea></label>
    <label>Álbum<select id="e-a"><option value="">Sin álbum</option>${albums.map(a => `<option value="${a.id}" ${a.id === p.album_id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    <div class="row"><button class="btn sm" id="e-s">Guardar</button><button class="btn sm sec" id="e-r">Reemplazar foto</button><button class="btn sm sec" id="e-h">Usar de portada</button>${p.album_id ? '<button class="btn sm sec" id="e-c">Portada del álbum</button>' : ''}<button class="btn sm danger" id="e-x">Eliminar</button><button class="btn sm sec" id="e-q">Cerrar</button></div>
    <input type="file" id="e-f" accept="image/jpeg,image/png,image/webp" hidden></div>`;
  document.body.append(m);
  const done = () => { m.remove(); tFotos(); };
  const run = fn => async (...a) => { try { await fn(...a); } catch (x) { toast(x.message, 1); } };
  $('#e-q', m).onclick = () => m.remove();
  $('#e-s', m).onclick = run(async () => { await api('/admin/photos/' + p.id, { method: 'PATCH', body: { title: $('#e-t', m).value, description: $('#e-d', m).value, album_id: $('#e-a', m).value } }); toast('Cambios guardados'); done(); });
  $('#e-h', m).onclick = run(async () => { await api('/admin/settings', { method: 'PUT', body: { hero_photo_id: p.id } }); toast('Portada actualizada'); m.remove(); });
  $('#e-c', m)?.addEventListener('click', run(async () => { await api('/admin/albums/' + p.album_id, { method: 'PATCH', body: { cover_photo_id: p.id } }); toast('Portada del álbum actualizada'); m.remove(); }));
  $('#e-x', m).onclick = run(async () => { if (!confirm('¿Eliminar esta foto? No se puede deshacer.')) return; await api('/admin/photos/' + p.id, { method: 'DELETE' }); toast('Foto eliminada'); done(); });
  $('#e-r', m).onclick = () => $('#e-f', m).click();
  $('#e-f', m).onchange = run(async e => { const fd = new FormData(); fd.append('file', e.target.files[0]); await api(`/admin/photos/${p.id}/file`, { method: 'PUT', body: fd }); toast('Foto reemplazada'); done(); });
}

async function tAlbumes() {
  const albums = await api('/albums'); S.albums = albums;
  main().innerHTML = `<h2>Álbumes</h2><div class="panel"><form class="row" id="nf"><label style="flex:1;min-width:200px">Nuevo álbum<input name="name" maxlength="60" required></label><button class="btn">Crear álbum</button></form></div>
  <div class="panel lista">${albums.map(a => `<div class="it"><span><b>${esc(a.name)}</b> · ${a.count} fotos</span><span class="row"><button class="btn sm sec" data-ren="${a.id}">Renombrar</button><button class="btn sm danger" data-del="${a.id}">Eliminar</button></span></div>`).join('')}</div>
  <p class="lead">Para cambiar la portada de un álbum, abre una foto en “Fotos” y elige “Portada del álbum”. Al eliminar un álbum sus fotos no se borran, quedan “sin álbum”.</p>`;
  $('#nf').onsubmit = async e => { e.preventDefault(); try { await api('/admin/albums', { method: 'POST', body: { name: new FormData(e.target).get('name') } }); toast('Álbum creado'); tAlbumes(); } catch (x) { toast(x.message, 1); } };
  main().onclick = async e => {
    const r = e.target.closest('[data-ren]'), d = e.target.closest('[data-del]');
    try {
      if (r) { const a = albums.find(a => a.id === r.dataset.ren), n = prompt('Nuevo nombre del álbum', a.name); if (n) { await api('/admin/albums/' + a.id, { method: 'PATCH', body: { name: n } }); toast('Álbum actualizado'); tAlbumes(); } }
      if (d && confirm('¿Eliminar este álbum? Las fotos no se borrarán.')) { await api('/admin/albums/' + d.dataset.del, { method: 'DELETE' }); toast('Álbum eliminado'); tAlbumes(); }
    } catch (x) { toast(x.message, 1); }
  };
}

async function tBebe() {
  const s = await api('/site');
  main().innerHTML = `<h2>Datos del bebé</h2><form class="panel form" id="sf">
    <label>Nombre completo<input name="baby_name" maxlength="100" value="${esc(s.baby_name)}" required></label>
    <label>Mensaje de bienvenida<input name="welcome" maxlength="160" value="${esc(s.welcome)}"></label>
    <div class="row"><label>Fecha de nacimiento<input type="date" name="birth_date" value="${esc(s.birth_date || '')}"></label><label>Hora<input type="time" name="birth_time" value="${esc(s.birth_time || '')}"></label></div>
    <label>Información adicional<textarea name="extra_info" rows="3" maxlength="600">${esc(s.extra_info)}</textarea></label>
    <p class="lead" style="margin:0">La foto principal se elige en “Fotos” → Editar → “Usar de portada”.</p>
    <button class="btn">Guardar cambios</button></form>`;
  $('#sf').onsubmit = async e => { e.preventDefault(); try { await api('/admin/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Datos guardados'); } catch (x) { toast(x.message, 1); } };
}

/* ---------- router ---------- */
async function route() {
  const h = location.hash;
  if (h === '#/admin') return renderAdmin();
  if (h === '#/login') return renderLogin();
  if (!S.site || app.querySelector('.adm,.login') || !app.children.length) {
    try {
      [S.site, S.albums, S.photos] = await Promise.all([api('/site'), api('/albums'), api('/photos')]);
      await renderHome();
    } catch (e) { app.innerHTML = `<p class="vacio-txt" style="margin:40px">No pudimos cargar el álbum. Revisa tu conexión y recarga la página.</p>`; return; }
  }
  const m = h.match(/^#\/foto\/([\w-]{36})$/);
  if (m) {
    let p = S.photos.find(x => x.id === m[1]);
    if (!p) try { p = await api('/photos/' + m[1]); } catch { return toast('Esa foto ya no está disponible', 1); }
    openLb(S.photos.includes(p) ? S.photos : [p], p.id);
  } else if (!$('#lightbox').hidden) closeLb();
}
addEventListener('hashchange', route);
route();
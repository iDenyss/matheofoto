# Álbum digital de Matheo Agustín

Node.js + Express · PostgreSQL y Storage en Supabase · frontend HTML/CSS/JS sin build.

## 1. Supabase (5 min)
1. Crea un proyecto en https://supabase.com.
2. **SQL Editor** → pega el contenido de `schema.sql` → Run. (Crea tablas, los 7 álbumes iniciales y activa RLS.)
3. **Storage** → New bucket → nombre `photos` → marca **Public bucket**.
   Las carpetas usan nombres aleatorios (UUID), así que no se pueden adivinar.
4. **Project Settings → API**: copia `Project URL` y la clave **service_role** (secreta, nunca en el frontend).

## 2. Instalación local
```bash
npm install
cp .env.example .env        # completa los valores
npm run hash -- "UnaContraseñaLarga123"   # pega el resultado en ADMIN_PASSWORD_HASH
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # úsalo como JWT_SECRET
npm start                   # http://localhost:3000
```
Entra a `http://localhost:3000/#/admin` con `ADMIN_EMAIL` y tu contraseña.
Primero ve a **Datos del bebé** (fecha y hora), luego sube fotos y elige la portada con *Editar → Usar de portada*.

## 3. Despliegue (Render, Railway o Fly.io)
- Build: `npm install` · Start: `npm start` · Node 18 o superior.
- Carga las variables de `.env.example` en el panel del hosting (con `NODE_ENV=production`).
- El hosting debe servir HTTPS (la cookie de sesión es `Secure` en producción).
- Si usas dominio propio, apúntalo al servicio; los enlaces para compartir (`/#/foto/ID`) usan el dominio que visite la persona.

## 4. Seguridad incluida
- Un solo administrador; la contraseña vive como hash bcrypt en variables de entorno, no en el código.
- Sesión en cookie `HttpOnly` + `SameSite=Strict` (8 h). Máximo 5 intentos de login cada 15 min por IP.
- Todas las rutas `/api/admin/*` validan la sesión en el servidor. No hay registro público.
- En la base de datos, RLS está activado sin políticas: la clave pública (anon) no puede leer ni escribir; solo el servidor con `service_role`.
- Se valida el contenido real de cada archivo (JPG, PNG o WEBP), límite `MAX_UPLOAD_MB`, hasta 20 por carga, anti-duplicados por hash SHA-256.
- Cabeceras de seguridad con Helmet y CSP estricta.

## 5. Notas
- Se guardan el **original** (para descargar), una versión web (2000 px, WEBP) y una miniatura (640 px).
- El original conserva sus metadatos EXIF (puede incluir ubicación). Si no quieres compartirlos, desactiva la ubicación en la cámara del celular.
- El ZIP de un álbum admite hasta 300 fotos y se arma en el servidor.

## 6. Lista de pruebas antes de compartir el enlace
1. Sin sesión: la galería carga, el lightbox navega, descarga una foto y un ZIP; `/#/admin` pide login.
2. Con `curl -X DELETE https://TU-DOMINIO/api/admin/photos/<id>` sin cookie debe responder **401**.
3. Login con clave incorrecta 6 veces seguidas → bloquea.
4. Subir un `.pdf` renombrado a `.jpg` → debe rechazarse; subir la misma foto dos veces → “Foto duplicada”.
5. Subir, editar, reemplazar y eliminar una foto desde el celular.
6. Abrir en iPhone y Android: galería, lightbox con deslizar, descarga.

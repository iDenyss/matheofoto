// Uso: npm run hash -- "TuContraseñaSegura"
import bcrypt from 'bcryptjs';
const pass = process.argv[2];
if (!pass || pass.length < 10) { console.error('Indica una contraseña de al menos 10 caracteres entre comillas.'); process.exit(1); }
console.log('\nCopia esta línea en tu .env (o en las variables de tu hosting):\n');
console.log(`ADMIN_PASSWORD_HASH='${bcrypt.hashSync(pass, 12)}'\n`);

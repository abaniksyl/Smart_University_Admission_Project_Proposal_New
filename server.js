import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/app.js';
import { openDatabase } from './src/db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || resolve(__dirname, 'data', 'admission.db');

function loadOrCreateSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const secretPath = resolve(__dirname, 'data', '.session_secret');
  mkdirSync(dirname(secretPath), { recursive: true });
  if (existsSync(secretPath)) {
    const existing = readFileSync(secretPath, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const fresh = randomBytes(32).toString('hex');
  writeFileSync(secretPath, fresh, { mode: 0o600 });
  return fresh;
}

const db = openDatabase(DB_PATH, { seed: true });
const sessionSecret = loadOrCreateSecret();
const app = createApp({ db, sessionSecret });

const server = createServer(app);
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Smart University Admission System listening on http://127.0.0.1:${PORT}`);
});

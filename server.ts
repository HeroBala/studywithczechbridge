import path from 'path';
import { fileURLToPath } from 'url';
import { initMarketplaceDatabase } from './src/db/database.js';
import { createMarketplaceApp } from './src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '3000', 10);
const DB_PATH = process.env.MARKETPLACE_DB_PATH || path.join(__dirname, 'data', 'marketplace.db');

const db = initMarketplaceDatabase(DB_PATH);
const app = createMarketplaceApp({
  db,
  rootDir: __dirname,
});

const server = app.listen(PORT, () => {
  console.log(`Study with Czech Bridge server listening on http://localhost:${PORT}`);
});

server.on('error', (err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, closing server...`);
  server.close(() => {
    try {
      db.close();
    } catch {
      // Ignore if already closed
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));


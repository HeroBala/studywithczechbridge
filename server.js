import fs from 'fs';

if (fs.existsSync(new URL('./dist/server.js', import.meta.url))) {
  await import('./dist/server.js');
} else {
  await import('tsx/esm');
  await import('./server.ts');
}


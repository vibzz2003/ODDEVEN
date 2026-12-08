import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createApp } from './app.js';
import { Store } from './store.js';

const dataDir = process.env.DATA_DIR ?? new URL('../data', import.meta.url).pathname;

// Keep the signing secret across restarts so guest ids stay valid.
function loadSecret() {
  if (process.env.GUEST_SECRET) return process.env.GUEST_SECRET;
  const file = `${dataDir}/secret`;
  try {
    return readFileSync(file, 'utf8');
  } catch {
    const secret = randomBytes(32).toString('hex');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

const { server } = createApp({ secret: loadSecret(), store: new Store(`${dataDir}/stats.json`) });
const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log(`Odd Even Cricket running on http://localhost:${port}`));

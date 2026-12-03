import { createCodxStore } from '@codx/db';
import { createCodxApp } from './app.js';

async function start() {
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? '127.0.0.1';
  const encryptionKey =
    process.env.APP_ENCRYPTION_KEY ??
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'codx-local-dev-encryption-key-replace-in-production');

  if (!encryptionKey) {
    throw new Error('APP_ENCRYPTION_KEY must be set in production');
  }

  const store = await createCodxStore();
  const app = createCodxApp({ store, encryptionKey });

  const server = app.listen(port, host, () => {
    console.info(`CODX AI API listening on http://${host}:${port} (db=${store.dialect})`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await store.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start CODX AI API:', err);
  process.exit(1);
});

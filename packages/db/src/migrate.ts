import { createCodxStore } from './factory.js';

async function main() {
  const store = await createCodxStore();
  console.info(`CODX database migrated successfully (dialect=${store.dialect}).`);
  await store.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

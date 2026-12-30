import { createLocalStore } from './localStore.js';
import { createPostgresStore } from './postgresStore.js';

export function createStore({ env, variant, inMemory = false }) {
  if (!inMemory && env.databaseUrl) {
    return createPostgresStore({
      connectionString: env.databaseUrl,
      variant,
      env,
    });
  }
  return createLocalStore({
    filePath: env.dataFilePath,
    variant,
    inMemory,
    env,
  });
}

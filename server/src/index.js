import { env } from './config/env.js';
import { buildVariantConfig } from './config/variant.js';
import { createStore } from './store/index.js';
import { createApp } from './app.js';

async function main() {
  const variant = buildVariantConfig(env.rollNumber);
  const store = createStore({ env, variant });
  await store.init();

  const app = createApp({ env, variant, store });

  const server = app.listen(env.port, () => {
    console.log(
      `NimbusLab API v${env.appVersion} listening on http://localhost:${env.port} ` +
        `[store=${store.type}, variant=${variant.variantId}, roll=${variant.rollNumber}, hosts=${variant.hostCount}, policy=${variant.defaultPlacementPolicy}]`
    );
  });

  const shutdown = async () => {
    console.log('Shutting down NimbusLab API gracefully...');
    server.close(async () => {
      await store.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start NimbusLab API:', err);
  process.exit(1);
});

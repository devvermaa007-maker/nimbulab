import fs from 'fs/promises';
import path from 'path';
import { buildSeedData } from './seedData.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Atomic JSON-file-backed store for zero-setup local development and automated tests.
 * Uses a promise mutex queue + temp-file rename so concurrent requests never
 * corrupt state or double-allocate a host's resources.
 */
export function createLocalStore({ filePath, variant, inMemory = false, env }) {
  let state = null;
  let queue = Promise.resolve();

  async function persist(nextState) {
    if (inMemory) return;
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(nextState, null, 2), 'utf8');
    await fs.rename(tmpPath, filePath);
  }

  async function init() {
    if (!inMemory) {
      try {
        const raw = await fs.readFile(filePath, 'utf8');
        state = JSON.parse(raw);
        return;
      } catch {
        // File does not exist yet or is unreadable — seed cleanly.
      }
    }
    state = buildSeedData(variant, {
      adminPassword: env?.demoAdminPassword,
      tenantPassword: env?.demoTenantPassword,
    });
    await persist(state);
  }

  async function read() {
    await queue;
    if (!state) await init();
    return clone(state);
  }

  function mutate(fn) {
    const task = queue.then(async () => {
      if (!state) await init();
      const draft = clone(state);
      const result = await fn(draft);
      state = draft;
      await persist(state);
      return result;
    });
    // Ensure queue never stays permanently rejected after a domain error.
    queue = task.catch(() => {});
    return task;
  }

  async function reset(customSeed) {
    return mutate(async (draft) => {
      const fresh =
        customSeed ||
        buildSeedData(variant, {
          adminPassword: env?.demoAdminPassword,
          tenantPassword: env?.demoTenantPassword,
        });
      Object.keys(draft).forEach((k) => delete draft[k]);
      Object.assign(draft, fresh);
      return { reset: true };
    });
  }

  async function health() {
    const current = await read();
    return {
      engine: inMemory ? 'in-memory-test' : 'local-json-atomic',
      connected: true,
      counts: {
        tenants: current.tenants.length,
        hosts: current.hosts.length,
        vms: current.vms.length,
        events: current.events.length,
      },
    };
  }

  return {
    type: inMemory ? 'memory' : 'local-json',
    init,
    read,
    mutate,
    reset,
    health,
    close: async () => {},
  };
}

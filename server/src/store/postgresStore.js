import pg from 'pg';
import { buildSeedData } from './seedData.js';

const { Pool } = pg;

const ADVISORY_LOCK_KEY = 4202501;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'standard',
  color TEXT NOT NULL DEFAULT '#6366f1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'tenant',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hosts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  zone TEXT NOT NULL,
  region TEXT NOT NULL,
  hypervisor TEXT NOT NULL,
  total_vcpu INTEGER NOT NULL,
  total_ram_gb INTEGER NOT NULL,
  total_storage_gb INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'online',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vms (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  flavor_id TEXT NOT NULL,
  vcpu INTEGER NOT NULL,
  ram_gb INTEGER NOT NULL,
  storage_gb INTEGER NOT NULL,
  host_id TEXT NOT NULL REFERENCES hosts(id),
  zone TEXT NOT NULL,
  status TEXT NOT NULL,
  os_image TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  cpu_load DOUBLE PRECISION NOT NULL DEFAULT 0,
  placement_policy TEXT NOT NULL DEFAULT 'best-fit',
  autoscale_group_id TEXT,
  is_managed_by_autoscale BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS snapshots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vm_id TEXT NOT NULL,
  vm_name TEXT NOT NULL,
  name TEXT NOT NULL,
  flavor_id TEXT NOT NULL,
  vcpu INTEGER NOT NULL,
  ram_gb INTEGER NOT NULL,
  storage_gb INTEGER NOT NULL,
  os_image TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS autoscale_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  flavor_id TEXT NOT NULL,
  os_image TEXT NOT NULL,
  min_instances INTEGER NOT NULL,
  max_instances INTEGER NOT NULL,
  scale_out_cpu_threshold DOUBLE PRECISION NOT NULL,
  scale_in_cpu_threshold DOUBLE PRECISION NOT NULL,
  placement_policy TEXT NOT NULL DEFAULT 'best-fit',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_action TEXT NOT NULL DEFAULT 'steady',
  last_evaluated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vm_id TEXT,
  host_id TEXT,
  type TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_vms_tenant ON vms(tenant_id);
CREATE INDEX IF NOT EXISTS idx_vms_host ON vms(host_id);
CREATE INDEX IF NOT EXISTS idx_events_tenant_ts ON events(tenant_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_snapshots_tenant ON snapshots(tenant_id);
`;

async function loadState(client) {
  const [tenants, users, hosts, vms, snapshots, policies, events] = await Promise.all([
    client.query('SELECT * FROM tenants ORDER BY created_at ASC'),
    client.query('SELECT * FROM users ORDER BY created_at ASC'),
    client.query('SELECT * FROM hosts ORDER BY id ASC'),
    client.query('SELECT * FROM vms ORDER BY created_at ASC'),
    client.query('SELECT * FROM snapshots ORDER BY created_at ASC'),
    client.query('SELECT * FROM autoscale_policies ORDER BY created_at ASC'),
    client.query('SELECT * FROM events ORDER BY timestamp ASC, id ASC'),
  ]);

  const iso = (d) => (d ? new Date(d).toISOString() : null);

  return {
    tenants: tenants.rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      plan: r.plan,
      color: r.color,
      createdAt: iso(r.created_at),
    })),
    users: users.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      email: r.email,
      passwordHash: r.password_hash,
      role: r.role,
      createdAt: iso(r.created_at),
    })),
    hosts: hosts.rows.map((r) => ({
      id: r.id,
      name: r.name,
      zone: r.zone,
      region: r.region,
      hypervisor: r.hypervisor,
      totalVcpu: r.total_vcpu,
      totalRamGb: r.total_ram_gb,
      totalStorageGb: r.total_storage_gb,
      status: r.status,
      createdAt: iso(r.created_at),
    })),
    vms: vms.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      flavorId: r.flavor_id,
      vcpu: r.vcpu,
      ramGb: r.ram_gb,
      storageGb: r.storage_gb,
      hostId: r.host_id,
      zone: r.zone,
      status: r.status,
      osImage: r.os_image,
      ipAddress: r.ip_address,
      cpuLoad: Number(r.cpu_load),
      placementPolicy: r.placement_policy,
      autoscaleGroupId: r.autoscale_group_id,
      isManagedByAutoscale: r.is_managed_by_autoscale,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    })),
    snapshots: snapshots.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      vmId: r.vm_id,
      vmName: r.vm_name,
      name: r.name,
      flavorId: r.flavor_id,
      vcpu: r.vcpu,
      ramGb: r.ram_gb,
      storageGb: r.storage_gb,
      osImage: r.os_image,
      status: r.status,
      createdAt: iso(r.created_at),
    })),
    autoscalePolicies: policies.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      flavorId: r.flavor_id,
      osImage: r.os_image,
      minInstances: r.min_instances,
      maxInstances: r.max_instances,
      scaleOutCpuThreshold: Number(r.scale_out_cpu_threshold),
      scaleInCpuThreshold: Number(r.scale_in_cpu_threshold),
      placementPolicy: r.placement_policy,
      enabled: r.enabled,
      lastAction: r.last_action,
      lastEvaluatedAt: iso(r.last_evaluated_at),
      createdAt: iso(r.created_at),
    })),
    events: events.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      vmId: r.vm_id,
      hostId: r.host_id,
      type: r.type,
      timestamp: iso(r.timestamp),
      payload: r.payload || {},
    })),
  };
}

async function saveState(client, state) {
  for (const t of state.tenants) {
    await client.query(
      `INSERT INTO tenants (id, name, slug, plan, color, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, slug=EXCLUDED.slug, plan=EXCLUDED.plan, color=EXCLUDED.color`,
      [t.id, t.name, t.slug, t.plan, t.color, t.createdAt]
    );
  }
  for (const u of state.users) {
    await client.query(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, role, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, email=EXCLUDED.email, password_hash=EXCLUDED.password_hash, role=EXCLUDED.role`,
      [u.id, u.tenantId, u.name, u.email, u.passwordHash, u.role, u.createdAt]
    );
  }
  for (const h of state.hosts) {
    await client.query(
      `INSERT INTO hosts (id, name, zone, region, hypervisor, total_vcpu, total_ram_gb, total_storage_gb, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, zone=EXCLUDED.zone, status=EXCLUDED.status,
         total_vcpu=EXCLUDED.total_vcpu, total_ram_gb=EXCLUDED.total_ram_gb, total_storage_gb=EXCLUDED.total_storage_gb`,
      [h.id, h.name, h.zone, h.region, h.hypervisor, h.totalVcpu, h.totalRamGb, h.totalStorageGb, h.status, h.createdAt]
    );
  }
  for (const v of state.vms) {
    await client.query(
      `INSERT INTO vms (id, tenant_id, name, flavor_id, vcpu, ram_gb, storage_gb, host_id, zone, status, os_image,
         ip_address, cpu_load, placement_policy, autoscale_group_id, is_managed_by_autoscale, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, flavor_id=EXCLUDED.flavor_id, vcpu=EXCLUDED.vcpu,
         ram_gb=EXCLUDED.ram_gb, storage_gb=EXCLUDED.storage_gb, host_id=EXCLUDED.host_id, zone=EXCLUDED.zone,
         status=EXCLUDED.status, cpu_load=EXCLUDED.cpu_load, placement_policy=EXCLUDED.placement_policy,
         autoscale_group_id=EXCLUDED.autoscale_group_id, is_managed_by_autoscale=EXCLUDED.is_managed_by_autoscale,
         updated_at=EXCLUDED.updated_at`,
      [
        v.id, v.tenantId, v.name, v.flavorId, v.vcpu, v.ramGb, v.storageGb, v.hostId, v.zone,
        v.status, v.osImage, v.ipAddress, v.cpuLoad, v.placementPolicy, v.autoscaleGroupId,
        Boolean(v.isManagedByAutoscale), v.createdAt, v.updatedAt,
      ]
    );
  }
  for (const s of state.snapshots) {
    await client.query(
      `INSERT INTO snapshots (id, tenant_id, vm_id, vm_name, name, flavor_id, vcpu, ram_gb, storage_gb, os_image, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status, name=EXCLUDED.name`,
      [s.id, s.tenantId, s.vmId, s.vmName, s.name, s.flavorId, s.vcpu, s.ramGb, s.storageGb, s.osImage, s.status, s.createdAt]
    );
  }
  for (const p of state.autoscalePolicies) {
    await client.query(
      `INSERT INTO autoscale_policies (id, tenant_id, name, flavor_id, os_image, min_instances, max_instances,
         scale_out_cpu_threshold, scale_in_cpu_threshold, placement_policy, enabled, last_action, last_evaluated_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, flavor_id=EXCLUDED.flavor_id, min_instances=EXCLUDED.min_instances,
         max_instances=EXCLUDED.max_instances, scale_out_cpu_threshold=EXCLUDED.scale_out_cpu_threshold,
         scale_in_cpu_threshold=EXCLUDED.scale_in_cpu_threshold, placement_policy=EXCLUDED.placement_policy,
         enabled=EXCLUDED.enabled, last_action=EXCLUDED.last_action, last_evaluated_at=EXCLUDED.last_evaluated_at`,
      [
        p.id, p.tenantId, p.name, p.flavorId, p.osImage, p.minInstances, p.maxInstances,
        p.scaleOutCpuThreshold, p.scaleInCpuThreshold, p.placementPolicy, p.enabled,
        p.lastAction, p.lastEvaluatedAt, p.createdAt,
      ]
    );
  }
  // Events are strictly append-only (ON CONFLICT DO NOTHING enforces immutability).
  for (const e of state.events) {
    await client.query(
      `INSERT INTO events (id, tenant_id, vm_id, host_id, type, timestamp, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [e.id, e.tenantId, e.vmId || null, e.hostId || null, e.type, e.timestamp, JSON.stringify(e.payload || {})]
    );
  }
}

export function createPostgresStore({ connectionString, variant, env }) {
  const pool = new Pool({
    connectionString,
    ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false },
    max: 10,
  });

  async function init() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADVISORY_LOCK_KEY]);
      await client.query(SCHEMA_SQL);
      const countRes = await client.query('SELECT COUNT(*)::int AS cnt FROM tenants');
      if (countRes.rows[0].cnt === 0) {
        const seed = buildSeedData(variant, {
          adminPassword: env?.demoAdminPassword,
          tenantPassword: env?.demoTenantPassword,
        });
        await saveState(client, seed);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function read() {
    const client = await pool.connect();
    try {
      return await loadState(client);
    } finally {
      client.release();
    }
  }

  async function mutate(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADVISORY_LOCK_KEY]);
      const draft = await loadState(client);
      const result = await fn(draft);
      await saveState(client, draft);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function reset() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADVISORY_LOCK_KEY]);
      await client.query('TRUNCATE events, autoscale_policies, snapshots, vms, hosts, users, tenants');
      const seed = buildSeedData(variant, {
        adminPassword: env?.demoAdminPassword,
        tenantPassword: env?.demoTenantPassword,
      });
      await saveState(client, seed);
      await client.query('COMMIT');
      return { reset: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function health() {
    try {
      const res = await pool.query(
        `SELECT
          (SELECT COUNT(*)::int FROM tenants) AS tenants,
          (SELECT COUNT(*)::int FROM hosts) AS hosts,
          (SELECT COUNT(*)::int FROM vms) AS vms,
          (SELECT COUNT(*)::int FROM events) AS events`
      );
      return {
        engine: 'postgresql-cloud',
        connected: true,
        counts: res.rows[0],
      };
    } catch (err) {
      return {
        engine: 'postgresql-cloud',
        connected: false,
        error: err.message,
      };
    }
  }

  return {
    type: 'postgres',
    init,
    read,
    mutate,
    reset,
    health,
    close: () => pool.end(),
  };
}

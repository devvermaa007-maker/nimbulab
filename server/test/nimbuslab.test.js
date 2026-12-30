import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { buildVariantConfig } from '../src/config/variant.js';
import { createStore } from '../src/store/index.js';
import { createApp } from '../src/app.js';
import { computeTenantBill } from '../src/services/billing.js';
import { selectHostForVm } from '../src/services/scheduler.js';

function startTestServer(rollNumber = '27') {
  const variant = buildVariantConfig(rollNumber);
  const env = {
    port: 0,
    nodeEnv: 'test',
    jwtSecret: 'test-secret-key-nimbuslab',
    corsOrigin: '*',
    databaseUrl: '',
    rollNumber,
    appVersion: '1.0.0',
    demoAdminPassword: 'NimbusAdmin@2026',
    demoTenantPassword: 'Tenant@2026',
  };
  const store = createStore({ env, variant, inMemory: true });
  return { env, variant, store };
}

async function withServer(rollNumber, fn) {
  const { env, variant, store } = startTestServer(rollNumber);
  await store.init();
  const app = createApp({ env, variant, store });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function api(method, path, body = null, token = null) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, data: json };
  }

  try {
    await fn({ api, baseUrl, variant, store });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await store.close();
  }
}

async function login(api, email, password) {
  const res = await api('POST', '/api/auth/login', { email, password });
  assert.equal(res.status, 200);
  return res.data.token;
}

test('personal variant is deterministic from roll number suffix', () => {
  const v1 = buildVariantConfig('2300320100027');
  const v2 = buildVariantConfig('27');
  const { rollNumber: _r1, ...rest1 } = v1;
  const { rollNumber: _r2, ...rest2 } = v2;
  assert.deepEqual(rest1, rest2);
  assert.equal(v1.rollNumber, '2300320100027');
  assert.equal(v1.rollSuffix, '27');
  assert.equal(v1.variantId, 'NL-V27');
  assert.equal(v1.hostCount, 4 + (27 % 3)); // 4
  assert.equal(v1.defaultPlacementPolicy, 'best-fit');
});

test('scheduler compares best-fit vs spread deterministically', () => {
  const hosts = [
    { id: 'h1', name: 'h1', zone: 'z1', status: 'online', totalVcpu: 16, totalRamGb: 32, totalStorageGb: 200 },
    { id: 'h2', name: 'h2', zone: 'z1', status: 'online', totalVcpu: 32, totalRamGb: 64, totalStorageGb: 400 },
  ];
  const vms = [
    { id: 'v1', hostId: 'h1', status: 'running', vcpu: 8, ramGb: 16, storageGb: 100 },
  ];
  const req = { vcpu: 4, ramGb: 8, storageGb: 50 };

  const bestFit = selectHostForVm({ hosts, vms, req, policy: 'best-fit' });
  const spread = selectHostForVm({ hosts, vms, req, policy: 'spread' });
  const firstFit = selectHostForVm({ hosts, vms, req, policy: 'first-fit' });

  assert.equal(bestFit.host.id, 'h1', 'best-fit should pack onto tighter host h1');
  assert.equal(spread.host.id, 'h2', 'spread should choose roomier host h2');
  assert.equal(firstFit.host.id, 'h1', 'first-fit should pick first eligible host h1');
});

test('billing engine replays event log accurately across resize, stop, migrate & snapshot', () => {
  const variant = buildVariantConfig('00');
  const t0 = new Date('2026-01-01T00:00:00.000Z');
  const t1 = new Date('2026-01-01T02:00:00.000Z'); // +2h
  const t2 = new Date('2026-01-01T04:00:00.000Z'); // +2h
  const t3 = new Date('2026-01-01T05:00:00.000Z'); // +1h

  const events = [
    {
      id: 'e1',
      tenantId: 'tnt-x',
      vmId: 'vm-1',
      hostId: 'host-01',
      type: 'vm.created',
      timestamp: t0.toISOString(),
      payload: { vmName: 'web', flavorId: 'micro', vcpu: 2, ramGb: 4, storageGb: 25, status: 'running' },
    },
    {
      id: 'e2',
      tenantId: 'tnt-x',
      vmId: 'vm-1',
      hostId: 'host-02',
      type: 'vm.migrated',
      timestamp: t1.toISOString(),
      payload: { fromHostId: 'host-01', toHostId: 'host-02' },
    },
    {
      id: 'e3',
      tenantId: 'tnt-x',
      vmId: 'vm-1',
      hostId: 'host-02',
      type: 'vm.stopped',
      timestamp: t1.toISOString(),
      payload: {},
    },
    {
      id: 'e4',
      tenantId: 'tnt-x',
      vmId: 'vm-1',
      hostId: 'host-02',
      type: 'vm.terminated',
      timestamp: t2.toISOString(),
      payload: {},
    },
    {
      id: 'e5',
      tenantId: 'tnt-x',
      vmId: 'vm-1',
      hostId: 'host-02',
      type: 'snapshot.created',
      timestamp: t1.toISOString(),
      payload: { snapshotId: 's1', snapshotName: 'bkp', storageGb: 25 },
    },
  ];

  const bill = computeTenantBill({ events, tenantId: 'tnt-x', variant, asOf: t3 });

  // Running 2h with 2 vCPU, 4 GiB RAM; storage billed for 4h (2h running + 2h stopped) until terminated
  assert.equal(bill.totals.vcpuHours, 4);
  assert.equal(bill.totals.ramGbHours, 8);
  assert.equal(bill.totals.storageGbHours, 100);
  // Snapshot 25 GiB active from t1 -> t3 (3h) = 75 GiB-hr
  assert.equal(bill.totals.snapshotGbHours, 75);
  assert.equal(bill.totals.migrationCount, 1);

  const expectedTotal = Number(
    (
      4 * variant.rateCard.vcpuPerHour +
      8 * variant.rateCard.ramGbPerHour +
      100 * variant.rateCard.storageGbPerHour +
      75 * variant.rateCard.snapshotGbPerHour +
      variant.rateCard.migrationFlatFee
    ).toFixed(2)
  );
  assert.equal(bill.totals.totalCost, expectedTotal);
});

test('API end-to-end: health, auth, multi-tenancy, lifecycle, migration, resize, billing & autoscale', async () => {
  await withServer('42', async ({ api, variant }) => {
    // 1. /health reports ok and variant
    const health = await api('GET', '/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');
    assert.equal(health.data.variant.variantId, variant.variantId);
    assert.equal(health.data.database.connected, true);

    // 2. Login as alpha, beta, and admin
    const alphaToken = await login(api, 'alpha@nimbuslab.edu', 'Tenant@2026');
    const betaToken = await login(api, 'beta@nimbuslab.edu', 'Tenant@2026');
    const adminToken = await login(api, 'admin@nimbuslab.edu', 'NimbusAdmin@2026');

    // 3. Create VM as Alpha
    const createRes = await api(
      'POST',
      '/api/vms',
      { name: 'test-worker-01', flavorId: 'micro', osImage: 'ubuntu-24.04-lts', placementPolicy: 'best-fit' },
      alphaToken
    );
    assert.equal(createRes.status, 201);
    const vmId = createRes.data.vm.id;
    const origHostId = createRes.data.vm.hostId;
    assert.equal(createRes.data.vm.status, 'running');

    // 4. Multi-tenant isolation: Beta CANNOT inspect, stop, or migrate Alpha's VM
    const crossRead = await api('GET', `/api/vms/${vmId}`, null, betaToken);
    assert.equal(crossRead.status, 403);
    const crossAction = await api('POST', `/api/vms/${vmId}/action`, { action: 'stop' }, betaToken);
    assert.equal(crossAction.status, 403);
    const crossMigrate = await api('POST', `/api/vms/${vmId}/migrate`, {}, betaToken);
    assert.equal(crossMigrate.status, 403);

    // 5. Invalid transition rejected (cannot start an already running VM)
    const badStart = await api('POST', `/api/vms/${vmId}/action`, { action: 'start' }, alphaToken);
    assert.equal(badStart.status, 409);

    // 6. Pause -> Resume -> Migrate -> Resize -> Stop -> Terminate
    const pause = await api('POST', `/api/vms/${vmId}/action`, { action: 'pause' }, alphaToken);
    assert.equal(pause.status, 200);
    assert.equal(pause.data.vm.status, 'paused');

    const resume = await api('POST', `/api/vms/${vmId}/action`, { action: 'resume' }, alphaToken);
    assert.equal(resume.status, 200);
    assert.equal(resume.data.vm.status, 'running');

    const migrate = await api('POST', `/api/vms/${vmId}/migrate`, {}, alphaToken);
    assert.equal(migrate.status, 200);
    assert.notEqual(migrate.data.vm.hostId, origHostId);
    assert.equal(migrate.data.migration.mode, 'live');

    const resize = await api('POST', `/api/vms/${vmId}/resize`, { flavorId: 'small' }, alphaToken);
    assert.equal(resize.status, 200);
    assert.equal(resize.data.vm.vcpu, 4);

    // 7. Snapshot create & delete
    const snap = await api('POST', '/api/snapshots', { vmId, name: 'test-snap' }, alphaToken);
    assert.equal(snap.status, 201);
    const snapDel = await api('DELETE', `/api/snapshots/${snap.data.snapshot.id}`, null, alphaToken);
    assert.equal(snapDel.status, 200);

    // 8. Admin maintenance host blocks migration onto it
    const hostsRes = await api('GET', '/api/hosts', null, adminToken);
    const targetMaint = hostsRes.data.find((h) => h.id !== migrate.data.vm.hostId);
    const setMaint = await api('PATCH', `/api/hosts/${targetMaint.id}/status`, { status: 'maintenance' }, adminToken);
    assert.equal(setMaint.status, 200);
    const badMigrate = await api('POST', `/api/vms/${vmId}/migrate`, { targetHostId: targetMaint.id }, alphaToken);
    assert.equal(badMigrate.status, 409);

    // 9. Auto-scale spike triggers scale-out, then low CPU triggers scale-in
    const asgList = await api('GET', '/api/autoscale', null, alphaToken);
    const policyId = asgList.data[0].id;
    const beforeCount = asgList.data[0].currentInstances;

    const spike = await api('POST', `/api/autoscale/${policyId}/simulate`, { cpu: 95 }, alphaToken);
    assert.equal(spike.status, 200);
    assert.equal(spike.data.action, 'scale-out');
    assert.equal(spike.data.currentInstances, beforeCount + 1);

    const cooldown = await api('POST', `/api/autoscale/${policyId}/simulate`, { cpu: 10 }, alphaToken);
    assert.equal(cooldown.status, 200);
    assert.equal(cooldown.data.action, 'scale-in');
    assert.equal(cooldown.data.currentInstances, beforeCount);

    // 10. Billing & CSV export work with reconciliation hash
    const bill = await api('GET', '/api/billing', null, alphaToken);
    assert.equal(bill.status, 200);
    assert.ok(bill.data.reconciliationHash.length >= 8);
    assert.ok(bill.data.totals.migrationCount >= 1);

    const csv = await api('GET', '/api/billing/export.csv', null, alphaToken);
    assert.equal(csv.status, 200);
    assert.ok(String(csv.data).includes('ResourceType'));

    // 11. Stop & terminate VM
    const stop = await api('POST', `/api/vms/${vmId}/action`, { action: 'stop' }, alphaToken);
    assert.equal(stop.status, 200);
    const term = await api('POST', `/api/vms/${vmId}/action`, { action: 'terminate' }, alphaToken);
    assert.equal(term.status, 200);
    assert.equal(term.data.vm.status, 'terminated');
  });
});

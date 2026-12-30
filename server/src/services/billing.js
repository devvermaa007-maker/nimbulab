import { sha256Short } from '../utils/crypto.js';

const MS_PER_HOUR = 3600 * 1000;

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function round4(n) {
  return Number((Number(n) || 0).toFixed(4));
}

/**
 * Measured Service Billing Engine — PURE EVENT-LOG REPLAY
 *
 * Computes exact usage & cost purely by replaying the immutable append-only
 * event log up to `asOf`. No mutable balance counter is ever trusted.
 */
export function computeTenantBill({ events, tenantId, variant, asOf = new Date() }) {
  const rate = variant.rateCard;
  const asOfMs = asOf instanceof Date ? asOf.getTime() : new Date(asOf).getTime();

  const tenantEvents = events
    .filter((e) => e.tenantId === tenantId)
    .filter((e) => new Date(e.timestamp).getTime() <= asOfMs)
    .sort((a, b) => {
      const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

  const vmStates = new Map();
  const snapStates = new Map();
  let migrationCount = 0;
  let migrationCost = 0;
  const auditTrace = [];

  function accrueVm(vm, untilMs) {
    if (!vm || vm.status === 'terminated') return;
    const deltaMs = Math.max(0, untilMs - vm.lastTsMs);
    if (deltaMs === 0) return;
    const hours = deltaMs / MS_PER_HOUR;

    let computeFactor = 0;
    if (vm.status === 'running' || vm.status === 'rebooting') computeFactor = 1.0;
    else if (vm.status === 'paused') computeFactor = rate.pausedComputeFactor ?? 0.25;
    else computeFactor = rate.stoppedComputeFactor ?? 0.0;

    vm.vcpuHours += vm.vcpu * hours * computeFactor;
    vm.ramGbHours += vm.ramGb * hours * computeFactor;
    vm.storageGbHours += vm.storageGb * hours;
    if (computeFactor > 0) vm.activeHours += hours;
    else vm.stoppedHours += hours;

    vm.lastTsMs = untilMs;
  }

  function accrueSnap(snap, untilMs) {
    if (!snap || snap.deleted) return;
    const deltaMs = Math.max(0, untilMs - snap.lastTsMs);
    if (deltaMs === 0) return;
    const hours = deltaMs / MS_PER_HOUR;
    snap.storageGbHours += snap.storageGb * hours;
    snap.lastTsMs = untilMs;
  }

  for (const evt of tenantEvents) {
    const tsMs = new Date(evt.timestamp).getTime();
    const p = evt.payload || {};

    switch (evt.type) {
      case 'vm.created': {
        vmStates.set(evt.vmId, {
          vmId: evt.vmId,
          name: p.vmName || evt.vmId,
          flavorId: p.flavorId || 'custom',
          vcpu: Number(p.vcpu || 0),
          ramGb: Number(p.ramGb || 0),
          storageGb: Number(p.storageGb || 0),
          hostId: p.hostId || evt.hostId || null,
          status: p.status || 'running',
          lastTsMs: tsMs,
          activeHours: 0,
          stoppedHours: 0,
          vcpuHours: 0,
          ramGbHours: 0,
          storageGbHours: 0,
          migrations: 0,
          migrationFees: 0,
        });
        auditTrace.push({
          eventId: evt.id,
          type: evt.type,
          vmId: evt.vmId,
          timestamp: evt.timestamp,
          billingImpact: `Metering started (${p.vcpu} vCPU, ${p.ramGb} GiB RAM, ${p.storageGb} GiB disk)`,
        });
        break;
      }
      case 'vm.started':
      case 'vm.resumed': {
        const vm = vmStates.get(evt.vmId);
        if (vm) {
          accrueVm(vm, tsMs);
          vm.status = 'running';
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: 'Compute + memory metering active (100%)',
          });
        }
        break;
      }
      case 'vm.paused': {
        const vm = vmStates.get(evt.vmId);
        if (vm) {
          accrueVm(vm, tsMs);
          vm.status = 'paused';
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: `Compute metering reduced (${Math.round((rate.pausedComputeFactor ?? 0.25) * 100)}%)`,
          });
        }
        break;
      }
      case 'vm.stopped': {
        const vm = vmStates.get(evt.vmId);
        if (vm) {
          accrueVm(vm, tsMs);
          vm.status = 'stopped';
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: 'Compute paused — disk storage metering continues',
          });
        }
        break;
      }
      case 'vm.rebooted': {
        const vm = vmStates.get(evt.vmId);
        if (vm) {
          accrueVm(vm, tsMs);
          vm.status = 'running';
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: 'No gap — continuous metering during reboot',
          });
        }
        break;
      }
      case 'vm.resized': {
        const vm = vmStates.get(evt.vmId);
        if (vm) {
          accrueVm(vm, tsMs);
          vm.flavorId = p.toFlavorId || vm.flavorId;
          vm.vcpu = Number(p.toVcpu ?? vm.vcpu);
          vm.ramGb = Number(p.toRamGb ?? vm.ramGb);
          vm.storageGb = Number(p.toStorageGb ?? vm.storageGb);
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: `Rate updated to ${vm.vcpu} vCPU / ${vm.ramGb} GiB / ${vm.storageGb} GiB`,
          });
        }
        break;
      }
      case 'vm.migrated': {
        const vm = vmStates.get(evt.vmId);
        if (vm) {
          accrueVm(vm, tsMs);
          vm.hostId = p.toHostId || evt.hostId || vm.hostId;
          vm.migrations += 1;
          vm.migrationFees += rate.migrationFlatFee;
        }
        migrationCount += 1;
        migrationCost += rate.migrationFlatFee;
        auditTrace.push({
          eventId: evt.id,
          type: evt.type,
          vmId: evt.vmId,
          timestamp: evt.timestamp,
          billingImpact: `Migration fee +${variant.currency} ${rate.migrationFlatFee.toFixed(2)}`,
        });
        break;
      }
      case 'vm.terminated': {
        const vm = vmStates.get(evt.vmId);
        if (vm) {
          accrueVm(vm, tsMs);
          vm.status = 'terminated';
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: 'All metering stopped for this instance',
          });
        }
        break;
      }
      case 'snapshot.created': {
        if (p.snapshotId) {
          snapStates.set(p.snapshotId, {
            snapshotId: p.snapshotId,
            name: p.snapshotName || p.snapshotId,
            storageGb: Number(p.storageGb || 0),
            lastTsMs: tsMs,
            storageGbHours: 0,
            deleted: false,
          });
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: `Snapshot storage metering started (${p.storageGb} GiB)`,
          });
        }
        break;
      }
      case 'snapshot.deleted': {
        const snap = snapStates.get(p.snapshotId);
        if (snap) {
          accrueSnap(snap, tsMs);
          snap.deleted = true;
          auditTrace.push({
            eventId: evt.id,
            type: evt.type,
            vmId: evt.vmId,
            timestamp: evt.timestamp,
            billingImpact: 'Snapshot storage metering stopped',
          });
        }
        break;
      }
      case 'autoscale.triggered': {
        auditTrace.push({
          eventId: evt.id,
          type: evt.type,
          vmId: evt.vmId,
          timestamp: evt.timestamp,
          billingImpact: `Elasticity event: ${p.action || 'evaluate'} (CPU ${p.avgCpu ?? 'n/a'}%)`,
        });
        break;
      }
      default:
        break;
    }
  }

  // Accrue active VMs and snapshots up to `asOfMs`
  for (const vm of vmStates.values()) {
    accrueVm(vm, asOfMs);
  }
  for (const snap of snapStates.values()) {
    accrueSnap(snap, asOfMs);
  }

  const lineItems = [];
  let totalVcpuHours = 0;
  let totalRamGbHours = 0;
  let totalStorageGbHours = 0;
  let totalSnapshotGbHours = 0;

  for (const vm of vmStates.values()) {
    const computeCost = vm.vcpuHours * rate.vcpuPerHour;
    const memoryCost = vm.ramGbHours * rate.ramGbPerHour;
    const storageCost = vm.storageGbHours * rate.storageGbPerHour;
    const total = computeCost + memoryCost + storageCost + vm.migrationFees;

    totalVcpuHours += vm.vcpuHours;
    totalRamGbHours += vm.ramGbHours;
    totalStorageGbHours += vm.storageGbHours;

    lineItems.push({
      vmId: vm.vmId,
      name: vm.name,
      flavorId: vm.flavorId,
      status: vm.status,
      activeHours: round4(vm.activeHours),
      stoppedHours: round4(vm.stoppedHours),
      vcpuHours: round4(vm.vcpuHours),
      ramGbHours: round4(vm.ramGbHours),
      storageGbHours: round4(vm.storageGbHours),
      migrations: vm.migrations,
      computeCost: round2(computeCost),
      memoryCost: round2(memoryCost),
      storageCost: round2(storageCost),
      migrationCost: round2(vm.migrationFees),
      totalCost: round2(total),
    });
  }

  const snapshotItems = [];
  for (const snap of snapStates.values()) {
    const cost = snap.storageGbHours * rate.snapshotGbPerHour;
    totalSnapshotGbHours += snap.storageGbHours;
    snapshotItems.push({
      snapshotId: snap.snapshotId,
      name: snap.name,
      storageGb: snap.storageGb,
      deleted: snap.deleted,
      storageGbHours: round4(snap.storageGbHours),
      cost: round2(cost),
    });
  }

  const computeSubtotal = round2(totalVcpuHours * rate.vcpuPerHour);
  const memorySubtotal = round2(totalRamGbHours * rate.ramGbPerHour);
  const storageSubtotal = round2(totalStorageGbHours * rate.storageGbPerHour);
  const snapshotSubtotal = round2(totalSnapshotGbHours * rate.snapshotGbPerHour);
  const migrationSubtotal = round2(migrationCost);
  const totalCost = round2(
    computeSubtotal + memorySubtotal + storageSubtotal + snapshotSubtotal + migrationSubtotal
  );

  // Reconciliation hash over ordered event IDs guarantees audit integrity
  const reconciliationHash = sha256Short(
    tenantEvents.map((e) => `${e.id}:${e.type}:${e.timestamp}`).join('|')
  );

  return {
    tenantId,
    currency: variant.currency,
    asOf: new Date(asOfMs).toISOString(),
    eventCount: tenantEvents.length,
    reconciliationHash,
    rateCard: rate,
    totals: {
      vcpuHours: round4(totalVcpuHours),
      ramGbHours: round4(totalRamGbHours),
      storageGbHours: round4(totalStorageGbHours),
      snapshotGbHours: round4(totalSnapshotGbHours),
      migrationCount,
      computeCost: computeSubtotal,
      memoryCost: memorySubtotal,
      storageCost: storageSubtotal,
      snapshotCost: snapshotSubtotal,
      migrationCost: migrationSubtotal,
      totalCost,
    },
    lineItems,
    snapshotItems,
    auditTrace: auditTrace.slice(-50).reverse(),
  };
}

export function buildInvoiceCsv(bill, tenantName = 'Tenant') {
  const header = [
    'Tenant',
    'ResourceType',
    'ResourceID',
    'Name',
    'Status',
    'ActiveHours',
    'vCPU_Hours',
    'RAM_GiB_Hours',
    'Storage_GiB_Hours',
    'Migrations',
    `Compute(${bill.currency})`,
    `Memory(${bill.currency})`,
    `Storage(${bill.currency})`,
    `Migration(${bill.currency})`,
    `Total(${bill.currency})`,
  ].join(',');

  const escape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const vmRows = bill.lineItems.map((item) =>
    [
      escape(tenantName),
      'VM',
      item.vmId,
      escape(item.name),
      item.status,
      item.activeHours,
      item.vcpuHours,
      item.ramGbHours,
      item.storageGbHours,
      item.migrations,
      item.computeCost,
      item.memoryCost,
      item.storageCost,
      item.migrationCost,
      item.totalCost,
    ].join(',')
  );

  const snapRows = bill.snapshotItems.map((s) =>
    [
      escape(tenantName),
      'SNAPSHOT',
      s.snapshotId,
      escape(s.name),
      s.deleted ? 'deleted' : 'available',
      '',
      0,
      0,
      s.storageGbHours,
      0,
      0,
      0,
      s.cost,
      0,
      s.cost,
    ].join(',')
  );

  const totalRow = [
    escape(tenantName),
    'TOTAL',
    bill.reconciliationHash,
    escape(`As of ${bill.asOf}`),
    '',
    '',
    bill.totals.vcpuHours,
    bill.totals.ramGbHours,
    bill.totals.storageGbHours + bill.totals.snapshotGbHours,
    bill.totals.migrationCount,
    bill.totals.computeCost,
    bill.totals.memoryCost,
    round2(bill.totals.storageCost + bill.totals.snapshotCost),
    bill.totals.migrationCost,
    bill.totals.totalCost,
  ].join(',');

  return [header, ...vmRows, ...snapRows, totalRow].join('\n');
}

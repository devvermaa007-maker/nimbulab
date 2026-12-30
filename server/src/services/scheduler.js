import { conflict } from '../utils/errors.js';

/**
 * Derive live resource usage for a physical host from active (non-terminated) VMs.
 * Computing usage directly from the VM table guarantees the ledger can never drift.
 */
export function computeHostUsage(host, vms) {
  const activeVms = vms.filter(
    (vm) => vm.hostId === host.id && vm.status !== 'terminated'
  );
  const usedVcpu = activeVms.reduce((sum, vm) => sum + vm.vcpu, 0);
  const usedRamGb = activeVms.reduce((sum, vm) => sum + vm.ramGb, 0);
  const usedStorageGb = activeVms.reduce((sum, vm) => sum + vm.storageGb, 0);

  const freeVcpu = Math.max(0, host.totalVcpu - usedVcpu);
  const freeRamGb = Math.max(0, host.totalRamGb - usedRamGb);
  const freeStorageGb = Math.max(0, host.totalStorageGb - usedStorageGb);

  const vcpuPct = host.totalVcpu ? Number(((usedVcpu / host.totalVcpu) * 100).toFixed(1)) : 0;
  const ramPct = host.totalRamGb ? Number(((usedRamGb / host.totalRamGb) * 100).toFixed(1)) : 0;
  const storagePct = host.totalStorageGb
    ? Number(((usedStorageGb / host.totalStorageGb) * 100).toFixed(1))
    : 0;

  return {
    activeVmCount: activeVms.length,
    runningVmCount: activeVms.filter((v) => v.status === 'running').length,
    usedVcpu,
    usedRamGb,
    usedStorageGb,
    freeVcpu,
    freeRamGb,
    freeStorageGb,
    utilizationPct: Number(((vcpuPct + ramPct + storagePct) / 3).toFixed(1)),
    vcpuPct,
    ramPct,
    storagePct,
  };
}

export function canHostFit(usage, req) {
  return (
    usage.freeVcpu >= req.vcpu &&
    usage.freeRamGb >= req.ramGb &&
    usage.freeStorageGb >= req.storageGb
  );
}

/**
 * Normalized remaining capacity score (0 = full, 1 = completely empty).
 * Used to compare heterogeneous hosts fairly across vCPU, RAM, and storage.
 */
function remainingScore(host, usage, req) {
  const afterVcpu = (usage.freeVcpu - req.vcpu) / host.totalVcpu;
  const afterRam = (usage.freeRamGb - req.ramGb) / host.totalRamGb;
  const afterStorage = (usage.freeStorageGb - req.storageGb) / host.totalStorageGb;
  return Number(((afterVcpu + afterRam + afterStorage) / 3).toFixed(4));
}

/**
 * Select a physical hypervisor host for a VM request using the chosen policy:
 *  - `best-fit`:  Bin-packs onto the tightest online host that still fits (saves power / reduces fragmentation)
 *  - `spread`:    Worst-fit / load-spreading onto the host with the most free headroom (high availability)
 *  - `first-fit`: Fast deterministic selection of the first online host with capacity
 */
export function selectHostForVm({
  hosts,
  vms,
  req,
  policy = 'best-fit',
  preferredZone = null,
  excludeHostId = null,
  targetHostId = null,
}) {
  const evaluations = [];

  for (const host of hosts) {
    const usage = computeHostUsage(host, vms);
    if (excludeHostId && host.id === excludeHostId) {
      evaluations.push({
        hostId: host.id,
        hostName: host.name,
        eligible: false,
        reason: 'Source host excluded during migration',
      });
      continue;
    }
    if (host.status !== 'online') {
      evaluations.push({
        hostId: host.id,
        hostName: host.name,
        eligible: false,
        reason: `Host is ${host.status} (must be online)`,
      });
      continue;
    }
    if (targetHostId && host.id !== targetHostId) {
      evaluations.push({
        hostId: host.id,
        hostName: host.name,
        eligible: false,
        reason: 'Skipped (explicit target host requested)',
      });
      continue;
    }
    if (!canHostFit(usage, req)) {
      evaluations.push({
        hostId: host.id,
        hostName: host.name,
        eligible: false,
        reason: `Insufficient capacity (free ${usage.freeVcpu} vCPU / ${usage.freeRamGb} GiB / ${usage.freeStorageGb} GiB)`,
      });
      continue;
    }

    const score = remainingScore(host, usage, req);
    const zoneBonus = preferredZone && host.zone === preferredZone ? 1 : 0;
    evaluations.push({
      hostId: host.id,
      hostName: host.name,
      zone: host.zone,
      eligible: true,
      score,
      zoneBonus,
      reason: `Eligible — post-placement free headroom ${(score * 100).toFixed(1)}%`,
      host,
      usage,
    });
  }

  const candidates = evaluations.filter((e) => e.eligible);

  if (candidates.length === 0) {
    throw conflict(
      targetHostId
        ? 'Target host cannot accommodate this VM (offline or insufficient capacity).'
        : `No online physical host has capacity for ${req.vcpu} vCPU / ${req.ramGb} GiB RAM / ${req.storageGb} GiB disk.`,
      'CAPACITY_EXCEEDED',
      { policy, required: req, evaluations: evaluations.map(({ host, usage, ...rest }) => rest) }
    );
  }

  // Respect preferred zone if any eligible host exists in that zone
  const zoneFiltered =
    !targetHostId && preferredZone && candidates.some((c) => c.zoneBonus === 1)
      ? candidates.filter((c) => c.zoneBonus === 1)
      : candidates;

  let chosen;
  if (policy === 'best-fit') {
    chosen = [...zoneFiltered].sort((a, b) => a.score - b.score || a.hostId.localeCompare(b.hostId))[0];
  } else if (policy === 'spread') {
    chosen = [...zoneFiltered].sort((a, b) => b.score - a.score || a.hostId.localeCompare(b.hostId))[0];
  } else {
    // first-fit (deterministic host order)
    chosen = zoneFiltered[0];
  }

  return {
    host: chosen.host,
    policy,
    reason: targetHostId
      ? `Placed on requested host ${chosen.host.name}`
      : `Selected ${chosen.host.name} via ${policy} (post-fit headroom ${(chosen.score * 100).toFixed(1)}%)`,
    evaluations: evaluations.map(({ host, usage, ...rest }) => rest),
  };
}

import { getFlavorById } from '../config/variant.js';
import { generateId } from '../utils/crypto.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { computeHostUsage, selectHostForVm } from './scheduler.js';
import { computeTenantBill } from './billing.js';

export const ALLOWED_TRANSITIONS = {
  running: ['stop', 'pause', 'reboot', 'terminate'],
  stopped: ['start', 'terminate'],
  paused: ['resume', 'stop', 'terminate'],
  terminated: [],
};

const ACTION_TO_STATUS = {
  start: { status: 'running', eventType: 'vm.started' },
  stop: { status: 'stopped', eventType: 'vm.stopped' },
  pause: { status: 'paused', eventType: 'vm.paused' },
  resume: { status: 'running', eventType: 'vm.resumed' },
  reboot: { status: 'running', eventType: 'vm.rebooted' },
  terminate: { status: 'terminated', eventType: 'vm.terminated' },
};

const ALLOWED_OS_IMAGES = [
  'ubuntu-24.04-lts',
  'ubuntu-22.04-lts',
  'debian-12-bookworm',
  'alpine-3.20',
  'rocky-linux-9',
];

function nextIpAddress(vms, tenantId) {
  const idx = vms.filter((v) => v.tenantId === tenantId).length + 10;
  const octet = Math.abs(tenantId.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % 200 + 10;
  return `10.${octet}.1.${(idx % 240) + 1}`;
}

export function computeTenantUsage(state, tenantId) {
  const activeVms = state.vms.filter((v) => v.tenantId === tenantId && v.status !== 'terminated');
  const activeSnapshots = state.snapshots.filter(
    (s) => s.tenantId === tenantId && s.status !== 'deleted'
  );
  return {
    vms: activeVms.length,
    runningVms: activeVms.filter((v) => v.status === 'running').length,
    vcpu: activeVms.reduce((s, v) => s + v.vcpu, 0),
    ramGb: activeVms.reduce((s, v) => s + v.ramGb, 0),
    storageGb: activeVms.reduce((s, v) => s + v.storageGb, 0),
    snapshots: activeSnapshots.length,
  };
}

function assertQuota(state, tenantId, variant, delta) {
  const usage = computeTenantUsage(state, tenantId);
  const q = variant.tenantQuotas;
  if (delta.vms && usage.vms + delta.vms > q.maxVms) {
    throw conflict(
      `Tenant VM quota exceeded (${usage.vms + delta.vms}/${q.maxVms} VMs).`,
      'QUOTA_EXCEEDED',
      { quota: q, usage }
    );
  }
  if (delta.vcpu && usage.vcpu + delta.vcpu > q.maxVcpu) {
    throw conflict(
      `Tenant vCPU quota exceeded (${usage.vcpu + delta.vcpu}/${q.maxVcpu} vCPUs).`,
      'QUOTA_EXCEEDED',
      { quota: q, usage }
    );
  }
  if (delta.ramGb && usage.ramGb + delta.ramGb > q.maxRamGb) {
    throw conflict(
      `Tenant RAM quota exceeded (${usage.ramGb + delta.ramGb}/${q.maxRamGb} GiB).`,
      'QUOTA_EXCEEDED',
      { quota: q, usage }
    );
  }
  if (delta.storageGb && usage.storageGb + delta.storageGb > q.maxStorageGb) {
    throw conflict(
      `Tenant storage quota exceeded (${usage.storageGb + delta.storageGb}/${q.maxStorageGb} GiB).`,
      'QUOTA_EXCEEDED',
      { quota: q, usage }
    );
  }
  if (delta.snapshots && usage.snapshots + delta.snapshots > q.maxSnapshots) {
    throw conflict(
      `Tenant snapshot quota exceeded (${usage.snapshots + delta.snapshots}/${q.maxSnapshots}).`,
      'QUOTA_EXCEEDED',
      { quota: q, usage }
    );
  }
}

function ensureVmAccess(vm, actor) {
  if (!vm) throw notFound('Virtual machine not found.', 'VM_NOT_FOUND');
  if (actor.role !== 'admin' && vm.tenantId !== actor.tenantId) {
    throw forbidden('Cross-tenant access denied: this VM belongs to another tenant.', 'TENANT_ISOLATION_VIOLATION');
  }
}

function appendEvent(draft, { tenantId, vmId = null, hostId = null, type, payload = {}, timestamp = null }) {
  const evt = {
    id: generateId('evt'),
    tenantId,
    vmId,
    hostId,
    type,
    timestamp: timestamp || new Date().toISOString(),
    payload,
  };
  draft.events.push(evt);
  return evt;
}

export function createCloudEngine({ store, variant }) {
  function decorateHost(host, state, actor) {
    const usage = computeHostUsage(host, state.vms);
    const tenantMap = new Map(state.tenants.map((t) => [t.id, t]));
    const hostedVms = state.vms
      .filter((v) => v.hostId === host.id && v.status !== 'terminated')
      .map((v) => {
        const isOwner = actor.role === 'admin' || v.tenantId === actor.tenantId;
        const tenant = tenantMap.get(v.tenantId);
        // Preserve multi-tenant privacy: non-admins see masked slice for other tenants' workloads.
        if (!isOwner) {
          return {
            id: `masked-${v.id.slice(-4)}`,
            name: 'other-tenant-vm',
            tenantName: 'Isolated Tenant',
            tenantColor: '#475569',
            vcpu: v.vcpu,
            ramGb: v.ramGb,
            storageGb: v.storageGb,
            status: v.status,
            masked: true,
          };
        }
        return {
          id: v.id,
          name: v.name,
          tenantId: v.tenantId,
          tenantName: tenant?.name || v.tenantId,
          tenantColor: tenant?.color || '#6366f1',
          flavorId: v.flavorId,
          vcpu: v.vcpu,
          ramGb: v.ramGb,
          storageGb: v.storageGb,
          status: v.status,
          cpuLoad: v.cpuLoad,
          masked: false,
        };
      });

    return {
      ...host,
      ...usage,
      hostedVms,
    };
  }

  async function listHosts(actor) {
    const state = await store.read();
    return state.hosts.map((h) => decorateHost(h, state, actor));
  }

  async function addHost(actor, input) {
    if (actor.role !== 'admin') throw forbidden('Only CloudOps Admin can add physical hosts.');
    const name = String(input.name || '').trim();
    const totalVcpu = Number(input.totalVcpu);
    const totalRamGb = Number(input.totalRamGb);
    const totalStorageGb = Number(input.totalStorageGb);
    const zone = String(input.zone || variant.primaryZone).trim();

    if (!name || name.length < 2) throw badRequest('Host name is required (min 2 characters).');
    if (!Number.isFinite(totalVcpu) || totalVcpu < 4 || totalVcpu > 256) {
      throw badRequest('totalVcpu must be between 4 and 256.');
    }
    if (!Number.isFinite(totalRamGb) || totalRamGb < 8 || totalRamGb > 2048) {
      throw badRequest('totalRamGb must be between 8 and 2048.');
    }
    if (!Number.isFinite(totalStorageGb) || totalStorageGb < 50 || totalStorageGb > 20000) {
      throw badRequest('totalStorageGb must be between 50 and 20000.');
    }

    return store.mutate((draft) => {
      if (draft.hosts.some((h) => h.name.toLowerCase() === name.toLowerCase())) {
        throw conflict(`Host "${name}" already exists.`, 'DUPLICATE_HOST');
      }
      const host = {
        id: generateId('host'),
        name,
        zone,
        region: variant.region,
        hypervisor: variant.hypervisor,
        totalVcpu,
        totalRamGb,
        totalStorageGb,
        status: 'online',
        createdAt: new Date().toISOString(),
      };
      draft.hosts.push(host);
      return decorateHost(host, draft, actor);
    });
  }

  async function setHostStatus(actor, hostId, status) {
    if (actor.role !== 'admin') throw forbidden('Only CloudOps Admin can change host status.');
    if (!['online', 'maintenance', 'drained'].includes(status)) {
      throw badRequest('Invalid host status. Use online, maintenance, or drained.');
    }
    return store.mutate((draft) => {
      const host = draft.hosts.find((h) => h.id === hostId);
      if (!host) throw notFound('Host not found.', 'HOST_NOT_FOUND');
      host.status = status;
      return decorateHost(host, draft, actor);
    });
  }

  async function drainHost(actor, hostId) {
    if (actor.role !== 'admin') throw forbidden('Only CloudOps Admin can drain a physical host.');
    return store.mutate((draft) => {
      const sourceHost = draft.hosts.find((h) => h.id === hostId);
      if (!sourceHost) throw notFound('Host not found.', 'HOST_NOT_FOUND');
      const vmsToMove = draft.vms.filter((v) => v.hostId === hostId && v.status !== 'terminated');
      const prevStatus = sourceHost.status;
      sourceHost.status = 'drained';

      const migrations = [];
      for (const vm of vmsToMove) {
        try {
          const decision = selectHostForVm({
            hosts: draft.hosts,
            vms: draft.vms,
            req: { vcpu: vm.vcpu, ramGb: vm.ramGb, storageGb: vm.storageGb },
            policy: 'spread',
            excludeHostId: sourceHost.id,
          });
          const fromHostId = vm.hostId;
          const fromHostName = sourceHost.name;
          vm.hostId = decision.host.id;
          vm.zone = decision.host.zone;
          vm.updatedAt = new Date().toISOString();

          appendEvent(draft, {
            tenantId: vm.tenantId,
            vmId: vm.id,
            hostId: decision.host.id,
            type: 'vm.migrated',
            payload: {
              vmName: vm.name,
              fromHostId,
              fromHostName,
              toHostId: decision.host.id,
              toHostName: decision.host.name,
              reason: 'host-drain',
              downtimeMs: 140 + Math.floor(Math.random() * 180),
            },
          });
          migrations.push({
            vmId: vm.id,
            vmName: vm.name,
            fromHost: fromHostName,
            toHost: decision.host.name,
          });
        } catch (err) {
          // Roll back host status if any VM cannot be evacuated safely
          sourceHost.status = prevStatus;
          throw conflict(
            `Cannot drain ${sourceHost.name}: failed to evacuate ${vm.name} — ${err.message}`,
            'DRAIN_FAILED',
            { migratedBeforeFailure: migrations }
          );
        }
      }

      return {
        host: decorateHost(sourceHost, draft, actor),
        migratedCount: migrations.length,
        migrations,
      };
    });
  }

  async function listVms(actor, filters = {}) {
    const state = await store.read();
    const hostMap = new Map(state.hosts.map((h) => [h.id, h]));
    const tenantMap = new Map(state.tenants.map((t) => [t.id, t]));

    return state.vms
      .filter((v) => (actor.role === 'admin' ? true : v.tenantId === actor.tenantId))
      .filter((v) => (filters.includeTerminated ? true : v.status !== 'terminated'))
      .filter((v) => (filters.status ? v.status === filters.status : true))
      .filter((v) => (filters.hostId ? v.hostId === filters.hostId : true))
      .filter((v) => (filters.tenantId && actor.role === 'admin' ? v.tenantId === filters.tenantId : true))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((v) => ({
        ...v,
        hostName: hostMap.get(v.hostId)?.name || v.hostId,
        tenantName: tenantMap.get(v.tenantId)?.name || v.tenantId,
        tenantColor: tenantMap.get(v.tenantId)?.color || '#6366f1',
        allowedActions: ALLOWED_TRANSITIONS[v.status] || [],
      }));
  }

  async function getVm(actor, vmId) {
    const state = await store.read();
    const vm = state.vms.find((v) => v.id === vmId);
    ensureVmAccess(vm, actor);
    const host = state.hosts.find((h) => h.id === vm.hostId);
    const tenant = state.tenants.find((t) => t.id === vm.tenantId);
    const events = state.events
      .filter((e) => e.vmId === vm.id)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      ...vm,
      hostName: host?.name || vm.hostId,
      tenantName: tenant?.name || vm.tenantId,
      allowedActions: ALLOWED_TRANSITIONS[vm.status] || [],
      events,
    };
  }

  async function createVm(actor, input) {
    const name = String(input.name || '').trim();
    if (!name || name.length < 2 || name.length > 48) {
      throw badRequest('VM name must be between 2 and 48 characters.');
    }
    const flavor = getFlavorById(input.flavorId || 'micro');
    if (!flavor) throw badRequest(`Unknown VM flavor "${input.flavorId}".`);

    const policy = input.placementPolicy || variant.defaultPlacementPolicy;
    if (!variant.allowedPlacementPolicies.includes(policy)) {
      throw badRequest(`Invalid placement policy "${policy}". Use best-fit, spread, or first-fit.`);
    }

    const osImage = ALLOWED_OS_IMAGES.includes(input.osImage) ? input.osImage : ALLOWED_OS_IMAGES[0];
    const targetTenantId =
      actor.role === 'admin' && input.tenantId ? input.tenantId : actor.tenantId;

    return store.mutate((draft) => {
      assertQuota(draft, targetTenantId, variant, {
        vms: 1,
        vcpu: flavor.vcpu,
        ramGb: flavor.ramGb,
        storageGb: flavor.storageGb,
      });

      const decision = selectHostForVm({
        hosts: draft.hosts,
        vms: draft.vms,
        req: { vcpu: flavor.vcpu, ramGb: flavor.ramGb, storageGb: flavor.storageGb },
        policy,
        preferredZone: input.preferredZone || null,
        targetHostId: input.targetHostId || null,
      });

      const nowIso = new Date().toISOString();
      const vm = {
        id: generateId('vm'),
        tenantId: targetTenantId,
        name,
        flavorId: flavor.id,
        vcpu: flavor.vcpu,
        ramGb: flavor.ramGb,
        storageGb: flavor.storageGb,
        hostId: decision.host.id,
        zone: decision.host.zone,
        status: 'running',
        osImage,
        ipAddress: nextIpAddress(draft.vms, targetTenantId),
        cpuLoad: Number((12 + Math.random() * 28).toFixed(1)),
        placementPolicy: policy,
        autoscaleGroupId: input.autoscaleGroupId || null,
        isManagedByAutoscale: Boolean(input.isManagedByAutoscale),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      draft.vms.push(vm);
      const evt = appendEvent(draft, {
        tenantId: targetTenantId,
        vmId: vm.id,
        hostId: decision.host.id,
        type: 'vm.created',
        timestamp: nowIso,
        payload: {
          vmName: vm.name,
          flavorId: vm.flavorId,
          vcpu: vm.vcpu,
          ramGb: vm.ramGb,
          storageGb: vm.storageGb,
          hostId: decision.host.id,
          hostName: decision.host.name,
          policy,
          status: 'running',
        },
      });

      return {
        vm: {
          ...vm,
          hostName: decision.host.name,
          allowedActions: ALLOWED_TRANSITIONS[vm.status],
        },
        placement: decision,
        event: evt,
      };
    });
  }

  async function performVmAction(actor, vmId, action) {
    if (!ACTION_TO_STATUS[action]) {
      throw badRequest(
        `Invalid VM action "${action}". Allowed: start, stop, pause, resume, reboot, terminate.`
      );
    }

    return store.mutate((draft) => {
      const vm = draft.vms.find((v) => v.id === vmId);
      ensureVmAccess(vm, actor);

      const allowed = ALLOWED_TRANSITIONS[vm.status] || [];
      if (!allowed.includes(action)) {
        throw conflict(
          `Cannot "${action}" VM in "${vm.status}" state. Allowed actions: ${allowed.join(', ') || 'none'}.`,
          'INVALID_TRANSITION',
          { currentStatus: vm.status, allowedActions: allowed }
        );
      }

      const prevStatus = vm.status;
      const target = ACTION_TO_STATUS[action];
      vm.status = target.status;
      vm.updatedAt = new Date().toISOString();
      vm.cpuLoad = target.status === 'running' ? Number((15 + Math.random() * 35).toFixed(1)) : 0;

      const evt = appendEvent(draft, {
        tenantId: vm.tenantId,
        vmId: vm.id,
        hostId: vm.hostId,
        type: target.eventType,
        timestamp: vm.updatedAt,
        payload: { vmName: vm.name, from: prevStatus, to: vm.status, action },
      });

      const host = draft.hosts.find((h) => h.id === vm.hostId);
      return {
        vm: {
          ...vm,
          hostName: host?.name || vm.hostId,
          allowedActions: ALLOWED_TRANSITIONS[vm.status],
        },
        event: evt,
      };
    });
  }

  async function resizeVm(actor, vmId, flavorId) {
    const newFlavor = getFlavorById(flavorId);
    if (!newFlavor) throw badRequest(`Unknown target flavor "${flavorId}".`);

    return store.mutate((draft) => {
      const vm = draft.vms.find((v) => v.id === vmId);
      ensureVmAccess(vm, actor);
      if (vm.status === 'terminated') {
        throw conflict('Cannot resize a terminated VM.', 'INVALID_TRANSITION');
      }
      if (vm.flavorId === newFlavor.id) {
        throw badRequest(`VM is already using flavor "${newFlavor.id}".`);
      }

      const deltaVcpu = newFlavor.vcpu - vm.vcpu;
      const deltaRam = newFlavor.ramGb - vm.ramGb;
      const deltaStorage = newFlavor.storageGb - vm.storageGb;

      // Enforce tenant quota on growth
      assertQuota(draft, vm.tenantId, variant, {
        vcpu: Math.max(0, deltaVcpu),
        ramGb: Math.max(0, deltaRam),
        storageGb: Math.max(0, deltaStorage),
      });

      // Check current host free headroom for growth
      const host = draft.hosts.find((h) => h.id === vm.hostId);
      if (!host) throw notFound('Host not found for VM.');
      const usage = computeHostUsage(host, draft.vms);
      if (
        usage.freeVcpu < Math.max(0, deltaVcpu) ||
        usage.freeRamGb < Math.max(0, deltaRam) ||
        usage.freeStorageGb < Math.max(0, deltaStorage)
      ) {
        throw conflict(
          `Host ${host.name} lacks capacity to resize to ${newFlavor.name}. Migrate VM to a larger host first.`,
          'CAPACITY_EXCEEDED',
          {
            host: host.name,
            neededDelta: { vcpu: deltaVcpu, ramGb: deltaRam, storageGb: deltaStorage },
            available: {
              vcpu: usage.freeVcpu,
              ramGb: usage.freeRamGb,
              storageGb: usage.freeStorageGb,
            },
          }
        );
      }

      const old = {
        flavorId: vm.flavorId,
        vcpu: vm.vcpu,
        ramGb: vm.ramGb,
        storageGb: vm.storageGb,
      };
      vm.flavorId = newFlavor.id;
      vm.vcpu = newFlavor.vcpu;
      vm.ramGb = newFlavor.ramGb;
      vm.storageGb = newFlavor.storageGb;
      vm.updatedAt = new Date().toISOString();

      const evt = appendEvent(draft, {
        tenantId: vm.tenantId,
        vmId: vm.id,
        hostId: vm.hostId,
        type: 'vm.resized',
        timestamp: vm.updatedAt,
        payload: {
          vmName: vm.name,
          fromFlavorId: old.flavorId,
          toFlavorId: newFlavor.id,
          fromVcpu: old.vcpu,
          toVcpu: newFlavor.vcpu,
          fromRamGb: old.ramGb,
          toRamGb: newFlavor.ramGb,
          fromStorageGb: old.storageGb,
          toStorageGb: newFlavor.storageGb,
        },
      });

      return {
        vm: {
          ...vm,
          hostName: host.name,
          allowedActions: ALLOWED_TRANSITIONS[vm.status],
        },
        event: evt,
      };
    });
  }

  async function migrateVm(actor, vmId, targetHostId = null, reason = 'manual-rebalance') {
    return store.mutate((draft) => {
      const vm = draft.vms.find((v) => v.id === vmId);
      ensureVmAccess(vm, actor);
      if (vm.status === 'terminated') {
        throw conflict('Cannot migrate a terminated VM.', 'INVALID_TRANSITION');
      }
      if (targetHostId && targetHostId === vm.hostId) {
        throw badRequest('VM is already running on the selected target host.');
      }

      const sourceHost = draft.hosts.find((h) => h.id === vm.hostId);
      const decision = selectHostForVm({
        hosts: draft.hosts,
        vms: draft.vms,
        req: { vcpu: vm.vcpu, ramGb: vm.ramGb, storageGb: vm.storageGb },
        policy: 'spread',
        excludeHostId: vm.hostId,
        targetHostId: targetHostId || null,
      });

      const mode = vm.status === 'running' ? 'live' : 'cold';
      const downtimeMs = mode === 'live' ? 120 + Math.floor(Math.random() * 140) : 0;

      vm.hostId = decision.host.id;
      vm.zone = decision.host.zone;
      vm.updatedAt = new Date().toISOString();

      const evt = appendEvent(draft, {
        tenantId: vm.tenantId,
        vmId: vm.id,
        hostId: decision.host.id,
        type: 'vm.migrated',
        timestamp: vm.updatedAt,
        payload: {
          vmName: vm.name,
          fromHostId: sourceHost?.id || null,
          fromHostName: sourceHost?.name || 'unknown',
          toHostId: decision.host.id,
          toHostName: decision.host.name,
          mode,
          downtimeMs,
          reason,
          fee: variant.rateCard.migrationFlatFee,
        },
      });

      return {
        vm: {
          ...vm,
          hostName: decision.host.name,
          allowedActions: ALLOWED_TRANSITIONS[vm.status],
        },
        migration: {
          fromHost: sourceHost?.name,
          toHost: decision.host.name,
          mode,
          downtimeMs,
          fee: variant.rateCard.migrationFlatFee,
          currency: variant.currency,
        },
        event: evt,
      };
    });
  }

  async function listSnapshots(actor) {
    const state = await store.read();
    return state.snapshots
      .filter((s) => s.status !== 'deleted')
      .filter((s) => (actor.role === 'admin' ? true : s.tenantId === actor.tenantId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async function createSnapshot(actor, input) {
    const name = String(input.name || '').trim();
    if (!name || name.length < 2) throw badRequest('Snapshot name is required (min 2 characters).');

    return store.mutate((draft) => {
      const vm = draft.vms.find((v) => v.id === input.vmId);
      ensureVmAccess(vm, actor);
      if (vm.status === 'terminated') {
        throw conflict('Cannot snapshot a terminated VM.');
      }
      assertQuota(draft, vm.tenantId, variant, { snapshots: 1 });

      const snap = {
        id: generateId('snap'),
        tenantId: vm.tenantId,
        vmId: vm.id,
        vmName: vm.name,
        name,
        flavorId: vm.flavorId,
        vcpu: vm.vcpu,
        ramGb: vm.ramGb,
        storageGb: vm.storageGb,
        osImage: vm.osImage,
        status: 'available',
        createdAt: new Date().toISOString(),
      };
      draft.snapshots.push(snap);

      const evt = appendEvent(draft, {
        tenantId: vm.tenantId,
        vmId: vm.id,
        hostId: vm.hostId,
        type: 'snapshot.created',
        timestamp: snap.createdAt,
        payload: {
          snapshotId: snap.id,
          snapshotName: snap.name,
          vmName: vm.name,
          storageGb: snap.storageGb,
        },
      });

      return { snapshot: snap, event: evt };
    });
  }

  async function deleteSnapshot(actor, snapshotId) {
    return store.mutate((draft) => {
      const snap = draft.snapshots.find((s) => s.id === snapshotId && s.status !== 'deleted');
      if (!snap) throw notFound('Snapshot not found.');
      if (actor.role !== 'admin' && snap.tenantId !== actor.tenantId) {
        throw forbidden('Cross-tenant access denied.');
      }
      snap.status = 'deleted';
      const evt = appendEvent(draft, {
        tenantId: snap.tenantId,
        vmId: snap.vmId,
        type: 'snapshot.deleted',
        payload: {
          snapshotId: snap.id,
          snapshotName: snap.name,
          storageGb: snap.storageGb,
        },
      });
      return { deleted: true, snapshotId, event: evt };
    });
  }

  async function restoreSnapshot(actor, snapshotId, customName) {
    const state = await store.read();
    const snap = state.snapshots.find((s) => s.id === snapshotId && s.status !== 'deleted');
    if (!snap) throw notFound('Snapshot not found.');
    if (actor.role !== 'admin' && snap.tenantId !== actor.tenantId) {
      throw forbidden('Cross-tenant access denied.');
    }
    return createVm(actor, {
      name: customName || `${snap.vmName}-restored`,
      flavorId: snap.flavorId,
      osImage: snap.osImage,
      placementPolicy: variant.defaultPlacementPolicy,
      tenantId: snap.tenantId,
    });
  }

  async function listAutoscalePolicies(actor) {
    const state = await store.read();
    return state.autoscalePolicies
      .filter((p) => (actor.role === 'admin' ? true : p.tenantId === actor.tenantId))
      .map((p) => {
        const groupVms = state.vms.filter(
          (v) => v.autoscaleGroupId === p.id && v.status !== 'terminated'
        );
        const runningVms = groupVms.filter((v) => v.status === 'running');
        const avgCpu = runningVms.length
          ? Number((runningVms.reduce((s, v) => s + v.cpuLoad, 0) / runningVms.length).toFixed(1))
          : 0;
        return {
          ...p,
          currentInstances: groupVms.length,
          runningInstances: runningVms.length,
          avgCpu,
          instanceIds: groupVms.map((v) => v.id),
        };
      });
  }

  async function createAutoscalePolicy(actor, input) {
    const name = String(input.name || '').trim();
    if (!name) throw badRequest('Auto-scale policy name is required.');
    const flavor = getFlavorById(input.flavorId || 'micro');
    if (!flavor) throw badRequest('Invalid flavorId.');
    const minInstances = Math.max(1, Number(input.minInstances ?? 1));
    const maxInstances = Math.max(minInstances, Math.min(8, Number(input.maxInstances ?? 5)));
    const scaleOutCpuThreshold = Number(
      input.scaleOutCpuThreshold ?? variant.autoscaleDefaults.scaleOutCpuThreshold
    );
    const scaleInCpuThreshold = Number(
      input.scaleInCpuThreshold ?? variant.autoscaleDefaults.scaleInCpuThreshold
    );
    if (scaleInCpuThreshold >= scaleOutCpuThreshold) {
      throw badRequest('scaleInCpuThreshold must be lower than scaleOutCpuThreshold.');
    }

    return store.mutate((draft) => {
      const policy = {
        id: generateId('asg'),
        tenantId: actor.tenantId,
        name,
        flavorId: flavor.id,
        osImage: ALLOWED_OS_IMAGES.includes(input.osImage) ? input.osImage : ALLOWED_OS_IMAGES[0],
        minInstances,
        maxInstances,
        scaleOutCpuThreshold,
        scaleInCpuThreshold,
        placementPolicy: variant.allowedPlacementPolicies.includes(input.placementPolicy)
          ? input.placementPolicy
          : variant.defaultPlacementPolicy,
        enabled: true,
        lastAction: 'steady',
        lastEvaluatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      draft.autoscalePolicies.push(policy);
      return policy;
    });
  }

  /**
   * Simulate CPU load on an Auto-Scaling Group and immediately evaluate elasticity rules:
   *  - avgCpu >= scaleOutCpuThreshold -> launches a new VM (up to maxInstances & tenant quota)
   *  - avgCpu <= scaleInCpuThreshold  -> terminates an excess VM (down to minInstances)
   */
  async function simulateAutoscaleLoad(actor, policyId, simulatedCpu) {
    const cpu = Number(simulatedCpu);
    if (!Number.isFinite(cpu) || cpu < 0 || cpu > 100) {
      throw badRequest('simulatedCpu must be between 0 and 100.');
    }

    return store.mutate((draft) => {
      const policy = draft.autoscalePolicies.find((p) => p.id === policyId);
      if (!policy) throw notFound('Auto-scaling policy not found.');
      if (actor.role !== 'admin' && policy.tenantId !== actor.tenantId) {
        throw forbidden('Cross-tenant access denied.');
      }

      const nowIso = new Date().toISOString();
      const groupVms = draft.vms.filter(
        (v) => v.autoscaleGroupId === policy.id && v.status !== 'terminated'
      );
      for (const vm of groupVms) {
        if (vm.status === 'running') {
          vm.cpuLoad = Number(Math.max(0, Math.min(100, cpu + (Math.random() * 6 - 3))).toFixed(1));
          vm.updatedAt = nowIso;
        }
      }

      let action = 'steady';
      let affectedVm = null;
      let note = `Average CPU ${cpu}% is within target band (${policy.scaleInCpuThreshold}%–${policy.scaleOutCpuThreshold}%).`;

      if (cpu >= policy.scaleOutCpuThreshold) {
        if (groupVms.length >= policy.maxInstances) {
          action = 'capped-max';
          note = `CPU ${cpu}% >= ${policy.scaleOutCpuThreshold}%, already at maxInstances (${policy.maxInstances}).`;
        } else {
          const flavor = getFlavorById(policy.flavorId) || getFlavorById('micro');
          assertQuota(draft, policy.tenantId, variant, {
            vms: 1,
            vcpu: flavor.vcpu,
            ramGb: flavor.ramGb,
            storageGb: flavor.storageGb,
          });
          const decision = selectHostForVm({
            hosts: draft.hosts,
            vms: draft.vms,
            req: { vcpu: flavor.vcpu, ramGb: flavor.ramGb, storageGb: flavor.storageGb },
            policy: policy.placementPolicy,
          });

          const newVm = {
            id: generateId('vm'),
            tenantId: policy.tenantId,
            name: `${policy.name.slice(0, 14)}-${groupVms.length + 1}`,
            flavorId: flavor.id,
            vcpu: flavor.vcpu,
            ramGb: flavor.ramGb,
            storageGb: flavor.storageGb,
            hostId: decision.host.id,
            zone: decision.host.zone,
            status: 'running',
            osImage: policy.osImage,
            ipAddress: nextIpAddress(draft.vms, policy.tenantId),
            cpuLoad: Number((cpu * 0.65).toFixed(1)),
            placementPolicy: policy.placementPolicy,
            autoscaleGroupId: policy.id,
            isManagedByAutoscale: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          draft.vms.push(newVm);
          affectedVm = newVm;
          action = 'scale-out';
          note = `Scaled OUT: launched ${newVm.name} on ${decision.host.name} (CPU ${cpu}% >= ${policy.scaleOutCpuThreshold}%).`;

          appendEvent(draft, {
            tenantId: policy.tenantId,
            vmId: newVm.id,
            hostId: decision.host.id,
            type: 'vm.created',
            timestamp: nowIso,
            payload: {
              vmName: newVm.name,
              flavorId: newVm.flavorId,
              vcpu: newVm.vcpu,
              ramGb: newVm.ramGb,
              storageGb: newVm.storageGb,
              hostId: decision.host.id,
              hostName: decision.host.name,
              policy: policy.placementPolicy,
              status: 'running',
              autoscaleGroupId: policy.id,
            },
          });
        }
      } else if (cpu <= policy.scaleInCpuThreshold) {
        if (groupVms.length <= policy.minInstances) {
          action = 'capped-min';
          note = `CPU ${cpu}% <= ${policy.scaleInCpuThreshold}%, already at minInstances (${policy.minInstances}).`;
        } else {
          // Prefer terminating newest autoscale-added VM first
          const victim = [...groupVms].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )[0];
          victim.status = 'terminated';
          victim.cpuLoad = 0;
          victim.updatedAt = nowIso;
          affectedVm = victim;
          action = 'scale-in';
          note = `Scaled IN: terminated ${victim.name} (CPU ${cpu}% <= ${policy.scaleInCpuThreshold}%).`;

          appendEvent(draft, {
            tenantId: policy.tenantId,
            vmId: victim.id,
            hostId: victim.hostId,
            type: 'vm.terminated',
            timestamp: nowIso,
            payload: {
              vmName: victim.name,
              reason: 'autoscale-scale-in',
              autoscaleGroupId: policy.id,
            },
          });
        }
      }

      policy.lastAction = action;
      policy.lastEvaluatedAt = nowIso;

      const evt = appendEvent(draft, {
        tenantId: policy.tenantId,
        vmId: affectedVm?.id || null,
        hostId: affectedVm?.hostId || null,
        type: 'autoscale.triggered',
        timestamp: nowIso,
        payload: {
          policyId: policy.id,
          policyName: policy.name,
          avgCpu: cpu,
          action,
          note,
        },
      });

      const updatedCount = draft.vms.filter(
        (v) => v.autoscaleGroupId === policy.id && v.status !== 'terminated'
      ).length;

      return {
        policyId: policy.id,
        avgCpu: cpu,
        action,
        note,
        currentInstances: updatedCount,
        affectedVm,
        event: evt,
      };
    });
  }

  async function listEvents(actor, limit = 100) {
    const state = await store.read();
    const tenantMap = new Map(state.tenants.map((t) => [t.id, t]));
    return state.events
      .filter((e) => (actor.role === 'admin' ? true : e.tenantId === actor.tenantId))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, Math.min(500, Math.max(1, Number(limit) || 100)))
      .map((e) => ({
        ...e,
        tenantName: tenantMap.get(e.tenantId)?.name || e.tenantId,
      }));
  }

  async function getBilling(actor, requestedTenantId = null) {
    const state = await store.read();
    if (actor.role === 'admin' && !requestedTenantId) {
      const bills = state.tenants
        .filter((t) => t.id !== 'tnt-admin')
        .map((t) => ({
          tenantName: t.name,
          tenantColor: t.color,
          ...computeTenantBill({ events: state.events, tenantId: t.id, variant }),
        }));
      const combinedTotal = Number(
        bills.reduce((s, b) => s + b.totals.totalCost, 0).toFixed(2)
      );
      return {
        mode: 'admin-all-tenants',
        currency: variant.currency,
        combinedTotal,
        bills,
      };
    }

    const tenantId = actor.role === 'admin' ? requestedTenantId : actor.tenantId;
    const tenant = state.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw notFound('Tenant not found.');

    return {
      mode: 'single-tenant',
      tenantName: tenant.name,
      tenantColor: tenant.color,
      ...computeTenantBill({ events: state.events, tenantId, variant }),
    };
  }

  async function getOverview(actor) {
    const state = await store.read();
    const hosts = state.hosts.map((h) => decorateHost(h, state, actor));
    const totalPool = hosts.reduce(
      (acc, h) => ({
        totalVcpu: acc.totalVcpu + h.totalVcpu,
        usedVcpu: acc.usedVcpu + h.usedVcpu,
        totalRamGb: acc.totalRamGb + h.totalRamGb,
        usedRamGb: acc.usedRamGb + h.usedRamGb,
        totalStorageGb: acc.totalStorageGb + h.totalStorageGb,
        usedStorageGb: acc.usedStorageGb + h.usedStorageGb,
        onlineHosts: acc.onlineHosts + (h.status === 'online' ? 1 : 0),
        totalHosts: acc.totalHosts + 1,
      }),
      {
        totalVcpu: 0,
        usedVcpu: 0,
        totalRamGb: 0,
        usedRamGb: 0,
        totalStorageGb: 0,
        usedStorageGb: 0,
        onlineHosts: 0,
        totalHosts: 0,
      }
    );

    const visibleVms = state.vms.filter(
      (v) => v.status !== 'terminated' && (actor.role === 'admin' || v.tenantId === actor.tenantId)
    );
    const tenantUsage = computeTenantUsage(state, actor.tenantId);
    const billing = await getBilling(actor);

    const avgCpu = visibleVms.filter((v) => v.status === 'running').length
      ? Number(
          (
            visibleVms
              .filter((v) => v.status === 'running')
              .reduce((s, v) => s + v.cpuLoad, 0) /
            visibleVms.filter((v) => v.status === 'running').length
          ).toFixed(1)
        )
      : 0;

    return {
      variant,
      pool: totalPool,
      vms: {
        total: visibleVms.length,
        running: visibleVms.filter((v) => v.status === 'running').length,
        stopped: visibleVms.filter((v) => v.status === 'stopped').length,
        paused: visibleVms.filter((v) => v.status === 'paused').length,
        avgCpu,
      },
      quota: {
        usage: tenantUsage,
        limits: variant.tenantQuotas,
      },
      billingSummary:
        billing.mode === 'admin-all-tenants'
          ? {
              currency: variant.currency,
              totalCost: billing.combinedTotal,
              tenantCount: billing.bills.length,
            }
          : {
              currency: variant.currency,
              totalCost: billing.totals.totalCost,
              eventCount: billing.eventCount,
              reconciliationHash: billing.reconciliationHash,
            },
      recentEvents: state.events
        .filter((e) => (actor.role === 'admin' ? true : e.tenantId === actor.tenantId))
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, 8),
      osImages: ALLOWED_OS_IMAGES,
    };
  }

  return {
    listHosts,
    addHost,
    setHostStatus,
    drainHost,
    listVms,
    getVm,
    createVm,
    performVmAction,
    resizeVm,
    migrateVm,
    listSnapshots,
    createSnapshot,
    deleteSnapshot,
    restoreSnapshot,
    listAutoscalePolicies,
    createAutoscalePolicy,
    simulateAutoscaleLoad,
    listEvents,
    getBilling,
    getOverview,
  };
}

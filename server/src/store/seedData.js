import { hashPassword } from '../utils/crypto.js';
import { getFlavorById } from '../config/variant.js';

export function buildSeedData(variant, options = {}) {
  const adminPassword = options.adminPassword || 'NimbusAdmin@2026';
  const tenantPassword = options.tenantPassword || 'Tenant@2026';
  const now = options.now ? new Date(options.now) : new Date();
  const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000).toISOString();

  const tenants = [
    {
      id: 'tnt-admin',
      name: 'CloudOps Admin',
      slug: 'cloudops-admin',
      plan: 'platform',
      color: '#38bdf8',
      createdAt: hoursAgo(72),
    },
    {
      id: 'tnt-alpha',
      name: 'Alpha Labs',
      slug: 'alpha-labs',
      plan: 'standard',
      color: '#6366f1',
      createdAt: hoursAgo(48),
    },
    {
      id: 'tnt-beta',
      name: 'Beta Systems',
      slug: 'beta-systems',
      plan: 'standard',
      color: '#10b981',
      createdAt: hoursAgo(36),
    },
  ];

  const users = [
    {
      id: 'usr-admin',
      tenantId: 'tnt-admin',
      name: 'Evaluator Admin',
      email: 'admin@nimbuslab.edu',
      passwordHash: hashPassword(adminPassword),
      role: 'admin',
      createdAt: hoursAgo(72),
    },
    {
      id: 'usr-alpha',
      tenantId: 'tnt-alpha',
      name: 'Aarav Sharma',
      email: 'alpha@nimbuslab.edu',
      passwordHash: hashPassword(tenantPassword),
      role: 'tenant',
      createdAt: hoursAgo(48),
    },
    {
      id: 'usr-beta',
      tenantId: 'tnt-beta',
      name: 'Priya Verma',
      email: 'beta@nimbuslab.edu',
      passwordHash: hashPassword(tenantPassword),
      role: 'tenant',
      createdAt: hoursAgo(36),
    },
  ];

  const hostBlueprints = [
    { name: 'hv-node-01', totalVcpu: 32, totalRamGb: 64, totalStorageGb: 500, zoneIdx: 0 },
    { name: 'hv-node-02', totalVcpu: 24, totalRamGb: 64, totalStorageGb: 400, zoneIdx: 1 },
    { name: 'hv-node-03', totalVcpu: 32, totalRamGb: 96, totalStorageGb: 600, zoneIdx: 2 },
    { name: 'hv-node-04', totalVcpu: 16, totalRamGb: 32, totalStorageGb: 300, zoneIdx: 0 },
    { name: 'hv-node-05', totalVcpu: 24, totalRamGb: 48, totalStorageGb: 400, zoneIdx: 1 },
    { name: 'hv-node-06', totalVcpu: 32, totalRamGb: 64, totalStorageGb: 500, zoneIdx: 2 },
  ];

  const hosts = hostBlueprints.slice(0, variant.hostCount).map((bp, idx) => ({
    id: `host-0${idx + 1}`,
    name: bp.name,
    zone: variant.availabilityZones[bp.zoneIdx % variant.availabilityZones.length],
    region: variant.region,
    hypervisor: variant.hypervisor,
    totalVcpu: bp.totalVcpu,
    totalRamGb: bp.totalRamGb,
    totalStorageGb: bp.totalStorageGb,
    status: 'online',
    createdAt: hoursAgo(72),
  }));

  const small = getFlavorById('small');
  const micro = getFlavorById('micro');
  const medium = getFlavorById('medium');

  const vms = [
    {
      id: 'vm-alpha-web1',
      tenantId: 'tnt-alpha',
      name: 'alpha-web-01',
      flavorId: small.id,
      vcpu: small.vcpu,
      ramGb: small.ramGb,
      storageGb: small.storageGb,
      hostId: hosts[0].id,
      zone: hosts[0].zone,
      status: 'running',
      osImage: 'ubuntu-24.04-lts',
      ipAddress: '10.10.1.11',
      cpuLoad: 44,
      placementPolicy: variant.defaultPlacementPolicy,
      autoscaleGroupId: 'asg-alpha-web',
      isManagedByAutoscale: true,
      createdAt: hoursAgo(6),
      updatedAt: hoursAgo(6),
    },
    {
      id: 'vm-alpha-api1',
      tenantId: 'tnt-alpha',
      name: 'alpha-api-01',
      flavorId: micro.id,
      vcpu: micro.vcpu,
      ramGb: micro.ramGb,
      storageGb: micro.storageGb,
      hostId: hosts[1].id,
      zone: hosts[1].zone,
      status: 'running',
      osImage: 'debian-12-bookworm',
      ipAddress: '10.10.1.12',
      cpuLoad: 28,
      placementPolicy: variant.defaultPlacementPolicy,
      autoscaleGroupId: null,
      isManagedByAutoscale: false,
      createdAt: hoursAgo(4),
      updatedAt: hoursAgo(4),
    },
    {
      id: 'vm-alpha-dev1',
      tenantId: 'tnt-alpha',
      name: 'alpha-staging-db',
      flavorId: medium.id,
      vcpu: medium.vcpu,
      ramGb: medium.ramGb,
      storageGb: medium.storageGb,
      hostId: hosts[2 % hosts.length].id,
      zone: hosts[2 % hosts.length].zone,
      status: 'stopped',
      osImage: 'ubuntu-24.04-lts',
      ipAddress: '10.10.1.15',
      cpuLoad: 0,
      placementPolicy: 'spread',
      autoscaleGroupId: null,
      isManagedByAutoscale: false,
      createdAt: hoursAgo(8),
      updatedAt: hoursAgo(2),
    },
    {
      id: 'vm-beta-app1',
      tenantId: 'tnt-beta',
      name: 'beta-portal-01',
      flavorId: small.id,
      vcpu: small.vcpu,
      ramGb: small.ramGb,
      storageGb: small.storageGb,
      hostId: hosts[1].id,
      zone: hosts[1].zone,
      status: 'running',
      osImage: 'alpine-3.20',
      ipAddress: '10.20.1.21',
      cpuLoad: 36,
      placementPolicy: 'best-fit',
      autoscaleGroupId: null,
      isManagedByAutoscale: false,
      createdAt: hoursAgo(5),
      updatedAt: hoursAgo(5),
    },
  ];

  const snapshots = [
    {
      id: 'snap-alpha-01',
      tenantId: 'tnt-alpha',
      vmId: 'vm-alpha-web1',
      vmName: 'alpha-web-01',
      name: 'pre-release-backup',
      flavorId: small.id,
      vcpu: small.vcpu,
      ramGb: small.ramGb,
      storageGb: small.storageGb,
      osImage: 'ubuntu-24.04-lts',
      status: 'available',
      createdAt: hoursAgo(3),
    },
  ];

  const autoscalePolicies = [
    {
      id: 'asg-alpha-web',
      tenantId: 'tnt-alpha',
      name: 'alpha-web-autoscale',
      flavorId: micro.id,
      osImage: 'ubuntu-24.04-lts',
      minInstances: variant.autoscaleDefaults.minInstances,
      maxInstances: variant.autoscaleDefaults.maxInstances,
      scaleOutCpuThreshold: variant.autoscaleDefaults.scaleOutCpuThreshold,
      scaleInCpuThreshold: variant.autoscaleDefaults.scaleInCpuThreshold,
      placementPolicy: variant.defaultPlacementPolicy,
      enabled: true,
      lastAction: 'steady',
      lastEvaluatedAt: hoursAgo(1),
      createdAt: hoursAgo(6),
    },
  ];

  // Immutable append-only event log matching every seeded resource.
  // The billing engine replays ONLY these events to compute invoices.
  const events = [
    {
      id: 'evt-seed-001',
      tenantId: 'tnt-alpha',
      vmId: 'vm-alpha-web1',
      hostId: hosts[0].id,
      type: 'vm.created',
      timestamp: hoursAgo(6),
      payload: {
        vmName: 'alpha-web-01',
        flavorId: small.id,
        vcpu: small.vcpu,
        ramGb: small.ramGb,
        storageGb: small.storageGb,
        hostId: hosts[0].id,
        hostName: hosts[0].name,
        policy: variant.defaultPlacementPolicy,
        status: 'running',
      },
    },
    {
      id: 'evt-seed-002',
      tenantId: 'tnt-alpha',
      vmId: 'vm-alpha-api1',
      hostId: hosts[1].id,
      type: 'vm.created',
      timestamp: hoursAgo(4),
      payload: {
        vmName: 'alpha-api-01',
        flavorId: micro.id,
        vcpu: micro.vcpu,
        ramGb: micro.ramGb,
        storageGb: micro.storageGb,
        hostId: hosts[1].id,
        hostName: hosts[1].name,
        policy: variant.defaultPlacementPolicy,
        status: 'running',
      },
    },
    {
      id: 'evt-seed-003',
      tenantId: 'tnt-alpha',
      vmId: 'vm-alpha-dev1',
      hostId: hosts[2 % hosts.length].id,
      type: 'vm.created',
      timestamp: hoursAgo(8),
      payload: {
        vmName: 'alpha-staging-db',
        flavorId: medium.id,
        vcpu: medium.vcpu,
        ramGb: medium.ramGb,
        storageGb: medium.storageGb,
        hostId: hosts[2 % hosts.length].id,
        hostName: hosts[2 % hosts.length].name,
        policy: 'spread',
        status: 'running',
      },
    },
    {
      id: 'evt-seed-004',
      tenantId: 'tnt-alpha',
      vmId: 'vm-alpha-dev1',
      hostId: hosts[2 % hosts.length].id,
      type: 'vm.stopped',
      timestamp: hoursAgo(2),
      payload: { vmName: 'alpha-staging-db', from: 'running', to: 'stopped' },
    },
    {
      id: 'evt-seed-005',
      tenantId: 'tnt-alpha',
      vmId: 'vm-alpha-web1',
      hostId: hosts[0].id,
      type: 'snapshot.created',
      timestamp: hoursAgo(3),
      payload: {
        snapshotId: 'snap-alpha-01',
        snapshotName: 'pre-release-backup',
        vmName: 'alpha-web-01',
        storageGb: small.storageGb,
      },
    },
    {
      id: 'evt-seed-006',
      tenantId: 'tnt-beta',
      vmId: 'vm-beta-app1',
      hostId: hosts[1].id,
      type: 'vm.created',
      timestamp: hoursAgo(5),
      payload: {
        vmName: 'beta-portal-01',
        flavorId: small.id,
        vcpu: small.vcpu,
        ramGb: small.ramGb,
        storageGb: small.storageGb,
        hostId: hosts[1].id,
        hostName: hosts[1].name,
        policy: 'best-fit',
        status: 'running',
      },
    },
  ];

  return {
    tenants,
    users,
    hosts,
    vms,
    snapshots,
    autoscalePolicies,
    events,
  };
}

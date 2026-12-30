/**
 * Personal Variant Configuration — SINGLE SOURCE OF TRUTH
 *
 * The Cloud Hackathon computes each student's personal variant from the last
 * two digits of their roll number. Change `ROLL_NUMBER` in `server/.env`
 * (or adjust the formulas below once matched against the exact Problem 1 PDF)
 * and the entire NimbusLab console, scheduler, quotas, host pool, billing
 * engine, and /health endpoint automatically stay in sync.
 */

export const VM_FLAVORS = [
  {
    id: 'nano',
    name: 'nb-nano-1',
    vcpu: 1,
    ramGb: 1,
    storageGb: 10,
    description: 'Lightweight microservices, health probes & sandbox jobs',
  },
  {
    id: 'micro',
    name: 'nb-micro-2',
    vcpu: 2,
    ramGb: 4,
    storageGb: 25,
    description: 'Small web APIs, background workers & dev environments',
  },
  {
    id: 'small',
    name: 'nb-small-4',
    vcpu: 4,
    ramGb: 8,
    storageGb: 50,
    description: 'Standard web apps, stateless containers & staging nodes',
  },
  {
    id: 'medium',
    name: 'nb-medium-8',
    vcpu: 8,
    ramGb: 16,
    storageGb: 100,
    description: 'Databases, caches & moderate analytics workloads',
  },
  {
    id: 'large',
    name: 'nb-large-12',
    vcpu: 12,
    ramGb: 32,
    storageGb: 200,
    description: 'Memory-intensive compute & multi-service hosts',
  },
];

export const PLACEMENT_POLICIES = ['best-fit', 'spread', 'first-fit'];

export function extractRollSuffix(rollNumber) {
  const raw = String(rollNumber ?? '00').trim();
  const digits = raw.replace(/\D/g, '');
  const lastTwo = digits.length >= 2 ? digits.slice(-2) : digits.padStart(2, '0');
  const num = Number.parseInt(lastTwo, 10);
  return {
    rollNumber: raw || '00',
    rollSuffix: lastTwo,
    numericSuffix: Number.isNaN(num) ? 0 : num,
  };
}

export function buildVariantConfig(rollNumber = '00') {
  const { rollNumber: cleanRoll, rollSuffix, numericSuffix: r } = extractRollSuffix(rollNumber);

  // Deterministic variant values derived from last two digits R (00..99)
  const hostCount = 4 + (r % 3); // 4, 5, or 6 physical hypervisors
  const defaultPlacementPolicy = PLACEMENT_POLICIES[r % PLACEMENT_POLICIES.length];
  const baseVcpuRate = Number((1.5 + (r % 5) * 0.25).toFixed(2)); // INR / vCPU-hr
  const baseRamRate = Number((0.4 + (r % 4) * 0.1).toFixed(2)); // INR / GiB-hr
  const baseStorageRate = Number((0.05 + (r % 3) * 0.02).toFixed(2)); // INR / GiB-hr
  const snapshotStorageRate = Number((0.03 + (r % 3) * 0.01).toFixed(2)); // INR / GiB-hr
  const migrationFlatFee = 2 + (r % 4); // INR per live/cold migration
  const scaleOutCpuThreshold = 70 + (r % 4) * 5; // 70, 75, 80, or 85%
  const scaleInCpuThreshold = 20 + (r % 3) * 5; // 20, 25, or 30%

  const availabilityZones = ['in-north-1a', 'in-north-1b', 'in-west-1a'];
  const primaryZone = availabilityZones[r % availabilityZones.length];

  return {
    rollNumber: cleanRoll,
    rollSuffix,
    numericSuffix: r,
    variantId: `NL-V${rollSuffix}`,
    region: 'in-north-1',
    primaryZone,
    availabilityZones,
    hostCount,
    defaultPlacementPolicy,
    allowedPlacementPolicies: PLACEMENT_POLICIES,
    hypervisor: 'KVM/QEMU (Simulated)',
    overcommitRatio: 1.0,
    currency: 'INR',
    tenantQuotas: {
      maxVms: 8 + (r % 5), // 8..12 VMs
      maxVcpu: 24 + (r % 4) * 8, // 24, 32, 40, or 48 vCPUs
      maxRamGb: 64 + (r % 3) * 32, // 64, 96, or 128 GiB
      maxStorageGb: 500 + (r % 4) * 150, // 500..950 GiB
      maxSnapshots: 6 + (r % 5), // 6..10 snapshots
    },
    rateCard: {
      vcpuPerHour: baseVcpuRate,
      ramGbPerHour: baseRamRate,
      storageGbPerHour: baseStorageRate,
      snapshotGbPerHour: snapshotStorageRate,
      migrationFlatFee,
      pausedComputeFactor: 0.25, // paused keeps memory allocated at reduced compute
      stoppedComputeFactor: 0.0, // stopped pays only persistent disk storage
    },
    autoscaleDefaults: {
      scaleOutCpuThreshold,
      scaleInCpuThreshold,
      minInstances: 1,
      maxInstances: 5,
      cooldownSeconds: 30,
    },
    flavors: VM_FLAVORS,
    formulaNotes:
      'Derived deterministically from last 2 digits R of ROLL_NUMBER. Update ROLL_NUMBER in server/.env (or edit src/config/variant.js if exact PDF formula differs).',
  };
}

export function getFlavorById(flavorId) {
  return VM_FLAVORS.find((f) => f.id === flavorId) || null;
}

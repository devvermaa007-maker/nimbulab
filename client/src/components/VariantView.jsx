import React, { useState } from 'react';
import { Sliders, CheckCircle2, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api.js';

export default function VariantView({ variant, notify }) {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(false);

  async function checkHealth() {
    setLoading(true);
    try {
      const res = await apiRequest('/health');
      setHealth(res);
      notify('success', `/health responded 200 OK (${res.database?.engine}).`);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }

  if (!variant) return null;

  const concepts = [
    ['Virtualization (Unit 1/2)', 'Simulated KVM/QEMU hypervisors hosting isolated vCPU, RAM, and disk slices per VM.'],
    ['Resource Pooling (Unit 2)', 'Physical host cluster pooled dynamically across availability zones with atomic scheduling transactions.'],
    ['Multi-Tenancy (Unit 2/3)', 'Strict tenant_id isolation via JWT RBAC; cross-tenant VM reads/actions return HTTP 403.'],
    ['IaaS Lifecycle (Unit 3)', 'Full state machine: create, start, stop, pause, resume, reboot, resize, live/cold migrate, drain, terminate.'],
    ['Measured Service (Unit 2/4)', 'Append-only immutable event log replayed chronologically to compute accurate INR invoices + SHA-256 digest.'],
    ['Elasticity (Unit 2/4)', 'Auto-scaling policies evaluate CPU spikes to scale-out new VMs or scale-in idle instances within quotas.'],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Personal Variant & Cloud Concept Map</h2>
          <p className="text-sm text-slate-400">
            Deterministically derived from <code className="font-mono text-nimbus-300">ROLL_NUMBER</code> in{' '}
            <code className="font-mono text-slate-300">server/.env</code>.
          </p>
        </div>
        <button type="button" onClick={checkHealth} disabled={loading} className="btn-secondary">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Probe /health Endpoint
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-3 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-nimbus-400" />
            <h3 className="text-sm font-semibold text-white">Active Variant Parameters ({variant.variantId})</h3>
          </div>
          <div className="space-y-2 text-xs">
            {[
              ['Roll Number / Suffix', `${variant.rollNumber} (R = ${variant.rollSuffix})`],
              ['Region & Primary Zone', `${variant.region} / ${variant.primaryZone}`],
              ['Physical Host Pool Size', `${variant.hostCount} hypervisors`],
              ['Default Placement Policy', variant.defaultPlacementPolicy],
              ['Tenant VM Quota', `${variant.tenantQuotas.maxVms} VMs`],
              ['Tenant Compute Quota', `${variant.tenantQuotas.maxVcpu} vCPU / ${variant.tenantQuotas.maxRamGb} GiB RAM`],
              ['Tenant Storage Quota', `${variant.tenantQuotas.maxStorageGb} GiB (${variant.tenantQuotas.maxSnapshots} snapshots)`],
              ['Compute Rate', `₹${variant.rateCard.vcpuPerHour}/vCPU-hr + ₹${variant.rateCard.ramGbPerHour}/GiB-hr`],
              ['Migration Flat Fee', `₹${variant.rateCard.migrationFlatFee.toFixed(2)}`],
              ['Autoscale Thresholds', `Out ≥ ${variant.autoscaleDefaults.scaleOutCpuThreshold}% / In ≤ ${variant.autoscaleDefaults.scaleInCpuThreshold}%`],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between border-b border-slate-800/70 pb-2 last:border-0">
                <span className="text-slate-400">{k}</span>
                <span className="font-mono font-medium text-slate-100">{v}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <div className="mb-3 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Syllabus Concept Mapping (25VA302 Units 1–4)</h3>
          </div>
          <div className="space-y-3">
            {concepts.map(([title, desc]) => (
              <div key={title} className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                <div className="text-xs font-semibold text-white">{title}</div>
                <div className="mt-0.5 text-xs text-slate-400">{desc}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {health ? (
        <div className="card p-5">
          <h3 className="mb-2 text-sm font-semibold text-emerald-300">Live /health Response</h3>
          <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300">
            {JSON.stringify(health, null, 2)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

import React, { useState } from 'react';
import { Server, Plus, Wrench, ArrowRightLeft, CheckCircle2, X } from 'lucide-react';
import StatusBadge from './StatusBadge.jsx';
import { apiRequest } from '../api.js';

function SegmentedBar({ label, total, used, unit, vms, field }) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="font-medium text-slate-400">{label}</span>
        <span className="font-mono text-slate-300">
          {used}/{total} {unit} ({pct}%)
        </span>
      </div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800/90">
        {vms.map((vm) => {
          const widthPct = total > 0 ? (vm[field] / total) * 100 : 0;
          return (
            <div
              key={vm.id}
              title={`${vm.name} (${vm.tenantName}): ${vm[field]} ${unit}`}
              style={{ width: `${widthPct}%`, backgroundColor: vm.tenantColor || '#6366f1' }}
              className="h-full border-r border-slate-950/60 transition-all duration-300 last:border-r-0"
            />
          );
        })}
      </div>
    </div>
  );
}

export default function HostPoolView({ hosts, user, variant, onRefresh, notify }) {
  const [showAdd, setShowAdd] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [form, setForm] = useState({
    name: `hv-node-0${hosts.length + 1}`,
    zone: variant?.primaryZone || 'in-north-1a',
    totalVcpu: 32,
    totalRamGb: 64,
    totalStorageGb: 500,
  });

  const isAdmin = user?.role === 'admin';

  async function handleStatus(hostId, status) {
    setBusyId(hostId);
    try {
      await apiRequest(`/api/hosts/${hostId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      notify('success', `Host status updated to ${status}.`);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleDrain(host) {
    setBusyId(host.id);
    try {
      const res = await apiRequest(`/api/hosts/${host.id}/drain`, { method: 'POST' });
      notify(
        'success',
        `Drained ${host.name}: evacuated ${res.migratedCount} VM(s) to healthy hosts.`
      );
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleAddHost(e) {
    e.preventDefault();
    setBusyId('add');
    try {
      await apiRequest('/api/hosts', {
        method: 'POST',
        body: {
          ...form,
          totalVcpu: Number(form.totalVcpu),
          totalRamGb: Number(form.totalRamGb),
          totalStorageGb: Number(form.totalStorageGb),
        },
      });
      notify('success', `Added physical host ${form.name} to the resource pool.`);
      setShowAdd(false);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Physical Host Pool & Placement Visualizer</h2>
          <p className="text-sm text-slate-400">
            Simulated hypervisor cluster showing real-time multi-tenant resource pooling.
            {!isAdmin ? ' Other tenants’ workloads are masked for privacy.' : ''}
          </p>
        </div>
        {isAdmin ? (
          <button type="button" onClick={() => setShowAdd(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> Add Hypervisor Host
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {hosts.map((host) => (
          <div key={host.id} className="card p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-slate-800 p-2.5 text-nimbus-400">
                  <Server className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-base font-semibold text-white">{host.name}</h3>
                    <StatusBadge status={host.status} />
                  </div>
                  <div className="text-xs text-slate-400">
                    {host.zone} · {host.hypervisor} · {host.activeVmCount} active VM(s)
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400">Avg Utilization</div>
                <div className="font-mono text-lg font-bold text-white">{host.utilizationPct}%</div>
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3.5">
              <SegmentedBar
                label="vCPU"
                total={host.totalVcpu}
                used={host.usedVcpu}
                unit="cores"
                vms={host.hostedVms}
                field="vcpu"
              />
              <SegmentedBar
                label="Memory (RAM)"
                total={host.totalRamGb}
                used={host.usedRamGb}
                unit="GiB"
                vms={host.hostedVms}
                field="ramGb"
              />
              <SegmentedBar
                label="Storage"
                total={host.totalStorageGb}
                used={host.usedStorageGb}
                unit="GiB"
                vms={host.hostedVms}
                field="storageGb"
              />
            </div>

            <div>
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Hosted Virtual Machines
              </div>
              {host.hostedVms.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 py-3 text-center text-xs text-slate-500">
                  No VMs placed on this host (100% free headroom)
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {host.hostedVms.map((vm) => (
                    <div
                      key={vm.id}
                      className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-xs"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: vm.tenantColor }}
                      />
                      <span className={vm.masked ? 'italic text-slate-500' : 'font-mono text-slate-200'}>
                        {vm.name}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {vm.vcpu}c/{vm.ramGb}G
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isAdmin ? (
              <div className="flex flex-wrap gap-2 border-t border-slate-800/80 pt-3">
                {host.status !== 'online' ? (
                  <button
                    type="button"
                    disabled={busyId === host.id}
                    onClick={() => handleStatus(host.id, 'online')}
                    className="btn-secondary text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Set Online
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === host.id}
                    onClick={() => handleStatus(host.id, 'maintenance')}
                    className="btn-secondary text-xs"
                  >
                    <Wrench className="h-3.5 w-3.5 text-amber-400" /> Maintenance
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === host.id || host.activeVmCount === 0}
                  onClick={() => handleDrain(host)}
                  className="btn-secondary text-xs"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5 text-sky-400" /> Drain & Evacuate
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {/* Add Host Modal */}
      {showAdd ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Add Physical Hypervisor Host</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddHost} className="space-y-4">
              <div>
                <label className="label">Host Name</label>
                <input
                  className="input font-mono"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="label">Availability Zone</label>
                <select
                  className="input"
                  value={form.zone}
                  onChange={(e) => setForm({ ...form, zone: e.target.value })}
                >
                  {(variant?.availabilityZones || ['in-north-1a', 'in-north-1b', 'in-west-1a']).map((z) => (
                    <option key={z} value={z}>{z}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="label">vCPU</label>
                  <input
                    type="number"
                    min="4"
                    max="256"
                    className="input font-mono"
                    value={form.totalVcpu}
                    onChange={(e) => setForm({ ...form, totalVcpu: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">RAM GiB</label>
                  <input
                    type="number"
                    min="8"
                    max="2048"
                    className="input font-mono"
                    value={form.totalRamGb}
                    onChange={(e) => setForm({ ...form, totalRamGb: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Disk GiB</label>
                  <input
                    type="number"
                    min="50"
                    max="20000"
                    className="input font-mono"
                    value={form.totalStorageGb}
                    onChange={(e) => setForm({ ...form, totalStorageGb: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === 'add'} className="btn-primary">
                  Add Host
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

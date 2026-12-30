import React, { useState } from 'react';
import {
  Plus, Play, Square, Pause, RotateCw, Trash2,
  ArrowRightLeft, Maximize2, Camera, History, X,
} from 'lucide-react';
import StatusBadge from './StatusBadge.jsx';
import { apiRequest } from '../api.js';

export default function VmConsoleView({ vms, hosts, variant, osImages, onRefresh, notify }) {
  const [showLaunch, setShowLaunch] = useState(false);
  const [migrateTarget, setMigrateTarget] = useState(null);
  const [selectedHostId, setSelectedHostId] = useState('');
  const [resizeTarget, setResizeTarget] = useState(null);
  const [resizeFlavor, setResizeFlavor] = useState('small');
  const [snapTarget, setSnapTarget] = useState(null);
  const [snapName, setSnapName] = useState('');
  const [detailVm, setDetailVm] = useState(null);
  const [showTerminated, setShowTerminated] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [lastDecision, setLastDecision] = useState(null);

  const [form, setForm] = useState({
    name: '',
    flavorId: 'micro',
    osImage: osImages?.[0] || 'ubuntu-24.04-lts',
    placementPolicy: variant?.defaultPlacementPolicy || 'best-fit',
    preferredZone: '',
  });

  const flavors = variant?.flavors || [];
  const rate = variant?.rateCard || {};
  const visibleVms = showTerminated ? vms : vms.filter((v) => v.status !== 'terminated');

  function estimateHourlyCost(flavor) {
    if (!flavor || !rate.vcpuPerHour) return '0.00';
    return (
      flavor.vcpu * rate.vcpuPerHour +
      flavor.ramGb * rate.ramGbPerHour +
      flavor.storageGb * rate.storageGbPerHour
    ).toFixed(2);
  }

  async function handleLaunch(e) {
    e.preventDefault();
    setBusyId('launch');
    try {
      const res = await apiRequest('/api/vms', {
        method: 'POST',
        body: {
          ...form,
          preferredZone: form.preferredZone || null,
        },
      });
      setLastDecision(res.placement);
      notify('success', `Launched ${res.vm.name} on ${res.vm.hostName} (${res.placement.policy}).`);
      setShowLaunch(false);
      setForm({ ...form, name: '' });
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleAction(vmId, action) {
    setBusyId(vmId);
    try {
      const res = await apiRequest(`/api/vms/${vmId}/action`, {
        method: 'POST',
        body: { action },
      });
      notify('success', `Action "${action}" completed → ${res.vm.name} is now ${res.vm.status}.`);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleMigrate(e) {
    e.preventDefault();
    setBusyId(migrateTarget.id);
    try {
      const res = await apiRequest(`/api/vms/${migrateTarget.id}/migrate`, {
        method: 'POST',
        body: { targetHostId: selectedHostId || null },
      });
      notify(
        'success',
        `Migrated ${res.vm.name}: ${res.migration.fromHost} → ${res.migration.toHost} (${res.migration.mode}, ${res.migration.downtimeMs}ms downtime).`
      );
      setMigrateTarget(null);
      setSelectedHostId('');
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleResize(e) {
    e.preventDefault();
    setBusyId(resizeTarget.id);
    try {
      const res = await apiRequest(`/api/vms/${resizeTarget.id}/resize`, {
        method: 'POST',
        body: { flavorId: resizeFlavor },
      });
      notify('success', `Resized ${res.vm.name} to ${resizeFlavor} (${res.vm.vcpu} vCPU / ${res.vm.ramGb} GiB).`);
      setResizeTarget(null);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleSnapshot(e) {
    e.preventDefault();
    setBusyId(snapTarget.id);
    try {
      await apiRequest('/api/snapshots', {
        method: 'POST',
        body: { vmId: snapTarget.id, name: snapName },
      });
      notify('success', `Snapshot "${snapName}" created for ${snapTarget.name}.`);
      setSnapTarget(null);
      setSnapName('');
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function openDetails(vmId) {
    try {
      const data = await apiRequest(`/api/vms/${vmId}`);
      setDetailVm(data);
    } catch (err) {
      notify('error', err.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Virtual Machines (IaaS Lifecycle)</h2>
          <p className="text-sm text-slate-400">
            Provision, start/stop/pause/reboot, resize, live-migrate, snapshot, and audit VM events.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-400">
            <input
              type="checkbox"
              checked={showTerminated}
              onChange={(e) => setShowTerminated(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900"
            />
            Show terminated
          </label>
          <button type="button" onClick={() => setShowLaunch(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> Launch VM
          </button>
        </div>
      </div>

      {lastDecision ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-semibold">Scheduler Decision:</span> {lastDecision.reason}
          </div>
          <button type="button" onClick={() => setLastDecision(null)} className="text-emerald-300 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Instance</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">Flavor / Specs</th>
                <th className="px-4 py-3">Host & Zone</th>
                <th className="px-4 py-3">CPU Load</th>
                <th className="px-4 py-3 text-right">Lifecycle & Operations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visibleVms.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No virtual machines found. Click <strong>Launch VM</strong> to provision your first instance.
                  </td>
                </tr>
              ) : (
                visibleVms.map((vm) => (
                  <tr key={vm.id} className="transition hover:bg-slate-800/35">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: vm.tenantColor || '#6366f1' }}
                        />
                        <div>
                          <div className="font-mono font-semibold text-white">{vm.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {vm.tenantName} · {vm.ipAddress} · {vm.osImage}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={vm.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-mono text-xs text-slate-200">
                        {vm.vcpu} vCPU · {vm.ramGb} GiB · {vm.storageGb} GiB
                      </div>
                      <div className="text-[11px] text-slate-500">{vm.flavorId} · {vm.placementPolicy}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-mono text-xs text-slate-200">{vm.hostName}</div>
                      <div className="text-[11px] text-slate-500">{vm.zone}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full rounded-full ${
                              vm.cpuLoad >= 75 ? 'bg-rose-500' : vm.cpuLoad >= 50 ? 'bg-amber-400' : 'bg-emerald-400'
                            }`}
                            style={{ width: `${Math.min(100, vm.cpuLoad)}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs text-slate-300">{vm.cpuLoad}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {vm.allowedActions?.includes('start') ? (
                          <button
                            title="Start VM"
                            disabled={busyId === vm.id}
                            onClick={() => handleAction(vm.id, 'start')}
                            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-1.5 text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {vm.allowedActions?.includes('resume') ? (
                          <button
                            title="Resume VM"
                            disabled={busyId === vm.id}
                            onClick={() => handleAction(vm.id, 'resume')}
                            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-1.5 text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {vm.allowedActions?.includes('pause') ? (
                          <button
                            title="Pause VM"
                            disabled={busyId === vm.id}
                            onClick={() => handleAction(vm.id, 'pause')}
                            className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-300 hover:bg-amber-500/20"
                          >
                            <Pause className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {vm.allowedActions?.includes('stop') ? (
                          <button
                            title="Stop VM"
                            disabled={busyId === vm.id}
                            onClick={() => handleAction(vm.id, 'stop')}
                            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                          >
                            <Square className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {vm.allowedActions?.includes('reboot') ? (
                          <button
                            title="Reboot VM"
                            disabled={busyId === vm.id}
                            onClick={() => handleAction(vm.id, 'reboot')}
                            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {vm.status !== 'terminated' ? (
                          <>
                            <button
                              title="Migrate VM"
                              disabled={busyId === vm.id}
                              onClick={() => { setMigrateTarget(vm); setSelectedHostId(''); }}
                              className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-1.5 text-sky-300 hover:bg-sky-500/20"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" />
                            </button>
                            <button
                              title="Resize Flavor"
                              disabled={busyId === vm.id}
                              onClick={() => { setResizeTarget(vm); setResizeFlavor(vm.flavorId); }}
                              className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-1.5 text-indigo-300 hover:bg-indigo-500/20"
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              title="Create Snapshot"
                              disabled={busyId === vm.id}
                              onClick={() => { setSnapTarget(vm); setSnapName(`${vm.name}-snap`); }}
                              className="rounded-lg border border-purple-500/30 bg-purple-500/10 p-1.5 text-purple-300 hover:bg-purple-500/20"
                            >
                              <Camera className="h-3.5 w-3.5" />
                            </button>
                            <button
                              title="Terminate VM"
                              disabled={busyId === vm.id}
                              onClick={() => handleAction(vm.id, 'terminate')}
                              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : null}
                        <button
                          title="Inspect Event Trail"
                          onClick={() => openDetails(vm.id)}
                          className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Launch VM Modal */}
      {showLaunch ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-lg p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Launch Virtual Machine</h3>
              <button type="button" onClick={() => setShowLaunch(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleLaunch} className="space-y-4">
              <div>
                <label className="label">VM Name</label>
                <input
                  className="input font-mono"
                  placeholder="e.g. web-frontend-02"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>

              <div>
                <label className="label">Compute Flavor</label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {flavors.map((fl) => (
                    <button
                      type="button"
                      key={fl.id}
                      onClick={() => setForm({ ...form, flavorId: fl.id })}
                      className={`rounded-xl border p-3 text-left transition ${
                        form.flavorId === fl.id
                          ? 'border-nimbus-500 bg-nimbus-500/15'
                          : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-white">{fl.name}</span>
                        <span className="font-mono text-[11px] text-emerald-400">
                          ₹{estimateHourlyCost(fl)}/hr
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        {fl.vcpu} vCPU · {fl.ramGb} GiB RAM · {fl.storageGb} GiB
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">OS Image</label>
                  <select
                    className="input font-mono text-xs"
                    value={form.osImage}
                    onChange={(e) => setForm({ ...form, osImage: e.target.value })}
                  >
                    {(osImages || ['ubuntu-24.04-lts']).map((img) => (
                      <option key={img} value={img}>{img}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Placement Policy</label>
                  <select
                    className="input text-xs"
                    value={form.placementPolicy}
                    onChange={(e) => setForm({ ...form, placementPolicy: e.target.value })}
                  >
                    <option value="best-fit">best-fit (bin-packing)</option>
                    <option value="spread">spread (high availability)</option>
                    <option value="first-fit">first-fit (deterministic)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="label">Preferred Availability Zone (optional)</label>
                <select
                  className="input text-xs"
                  value={form.preferredZone}
                  onChange={(e) => setForm({ ...form, preferredZone: e.target.value })}
                >
                  <option value="">Any zone (scheduler decides)</option>
                  {(variant?.availabilityZones || []).map((z) => (
                    <option key={z} value={z}>{z}</option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowLaunch(false)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === 'launch'} className="btn-primary">
                  Provision VM
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Migrate Modal */}
      {migrateTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Migrate {migrateTarget.name}</h3>
              <button type="button" onClick={() => setMigrateTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-4 text-xs text-slate-400">
              Currently on <strong className="font-mono text-slate-200">{migrateTarget.hostName}</strong>.
              Requires {migrateTarget.vcpu} vCPU / {migrateTarget.ramGb} GiB RAM / {migrateTarget.storageGb} GiB disk.
              Migration fee: <span className="font-mono text-amber-300">₹{rate.migrationFlatFee?.toFixed(2)}</span>.
            </p>
            <form onSubmit={handleMigrate} className="space-y-4">
              <div>
                <label className="label">Target Hypervisor Host</label>
                <select
                  className="input text-xs"
                  value={selectedHostId}
                  onChange={(e) => setSelectedHostId(e.target.value)}
                >
                  <option value="">Auto-select best host (spread)</option>
                  {hosts
                    .filter((h) => h.id !== migrateTarget.hostId)
                    .map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.status}) — free {h.freeVcpu}c / {h.freeRamGb}G / {h.freeStorageGb}G
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setMigrateTarget(null)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === migrateTarget.id} className="btn-primary">
                  Execute {migrateTarget.status === 'running' ? 'Live' : 'Cold'} Migration
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Resize Modal */}
      {resizeTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Resize {resizeTarget.name}</h3>
              <button type="button" onClick={() => setResizeTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleResize} className="space-y-4">
              <div>
                <label className="label">New Compute Flavor</label>
                <select
                  className="input text-xs font-mono"
                  value={resizeFlavor}
                  onChange={(e) => setResizeFlavor(e.target.value)}
                >
                  {flavors.map((f) => (
                    <option key={f.id} value={f.id} disabled={f.id === resizeTarget.flavorId}>
                      {f.name} — {f.vcpu} vCPU / {f.ramGb} GiB / {f.storageGb} GiB (₹{estimateHourlyCost(f)}/hr)
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setResizeTarget(null)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === resizeTarget.id} className="btn-primary">
                  Apply Resize
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Snapshot Modal */}
      {snapTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Snapshot {snapTarget.name}</h3>
              <button type="button" onClick={() => setSnapTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSnapshot} className="space-y-4">
              <div>
                <label className="label">Snapshot Name</label>
                <input
                  className="input font-mono"
                  value={snapName}
                  onChange={(e) => setSnapName(e.target.value)}
                  required
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Stores {snapTarget.storageGb} GiB disk image @ ₹{rate.snapshotGbPerHour}/GiB-hr.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSnapTarget(null)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === snapTarget.id} className="btn-primary">
                  Create Snapshot
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Event Trail Modal */}
      {detailVm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="card max-h-[80vh] w-full max-w-xl overflow-y-auto p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="font-mono text-lg font-semibold text-white">{detailVm.name}</h3>
                <p className="text-xs text-slate-400">Immutable lifecycle & billing event trail</p>
              </div>
              <button type="button" onClick={() => setDetailVm(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2.5">
              {(detailVm.events || []).map((ev) => (
                <div key={ev.id} className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-nimbus-300">{ev.type}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {new Date(ev.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <pre className="mt-1.5 overflow-x-auto font-mono text-[11px] text-slate-400">
                    {JSON.stringify(ev.payload, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

import React, { useState } from 'react';
import { Camera, RotateCcw, Trash2 } from 'lucide-react';
import StatusBadge from './StatusBadge.jsx';
import { apiRequest } from '../api.js';

export default function SnapshotsView({ snapshots, variant, onRefresh, notify }) {
  const [busyId, setBusyId] = useState('');

  async function handleRestore(snap) {
    setBusyId(snap.id);
    try {
      const res = await apiRequest(`/api/snapshots/${snap.id}/restore`, {
        method: 'POST',
        body: { name: `${snap.vmName}-from-${snap.name.slice(0, 10)}` },
      });
      notify('success', `Restored snapshot "${snap.name}" as VM ${res.vm.name} on ${res.vm.hostName}.`);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleDelete(snap) {
    setBusyId(snap.id);
    try {
      await apiRequest(`/api/snapshots/${snap.id}`, { method: 'DELETE' });
      notify('success', `Deleted snapshot "${snap.name}". Storage metering stopped.`);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-white">Block Volume Snapshots</h2>
        <p className="text-sm text-slate-400">
          Point-in-time backups billed at ₹{variant?.rateCard?.snapshotGbPerHour?.toFixed(2)}/GiB-hr.
          Restore any snapshot into a new VM directly from the VM pool.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {snapshots.length === 0 ? (
          <div className="card p-8 text-center text-sm text-slate-500 md:col-span-2">
            No snapshots created yet. Open the <strong>Virtual Machines</strong> tab and click the camera icon on any VM.
          </div>
        ) : (
          snapshots.map((snap) => (
            <div key={snap.id} className="card p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-purple-500/15 p-2.5 text-purple-300">
                    <Camera className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-mono font-semibold text-white">{snap.name}</div>
                    <div className="text-xs text-slate-400">
                      Source: <span className="font-mono text-slate-300">{snap.vmName}</span> · {snap.osImage}
                    </div>
                  </div>
                </div>
                <StatusBadge status={snap.status} />
              </div>

              <div className="flex flex-wrap gap-3 text-xs font-mono text-slate-400">
                <span>{snap.vcpu} vCPU</span>
                <span>{snap.ramGb} GiB RAM</span>
                <span>{snap.storageGb} GiB Disk</span>
                <span>{new Date(snap.createdAt).toLocaleString()}</span>
              </div>

              <div className="flex gap-2 border-t border-slate-800/80 pt-3">
                <button
                  type="button"
                  disabled={busyId === snap.id}
                  onClick={() => handleRestore(snap)}
                  className="btn-secondary text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-emerald-400" /> Restore as New VM
                </button>
                <button
                  type="button"
                  disabled={busyId === snap.id}
                  onClick={() => handleDelete(snap)}
                  className="btn-danger text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine,
} from 'recharts';
import { TrendingUp, Zap, Plus, X } from 'lucide-react';
import StatusBadge from './StatusBadge.jsx';
import { apiRequest } from '../api.js';

export default function AutoscaleView({ policies, variant, osImages, onRefresh, notify }) {
  const [cpuSlider, setCpuSlider] = useState(85);
  const [busyId, setBusyId] = useState('');
  const [lastResult, setLastResult] = useState(null);
  const [history, setHistory] = useState([
    { step: 'T-3', cpu: 32, instances: 1 },
    { step: 'T-2', cpu: 44, instances: 1 },
    { step: 'T-1', cpu: 48, instances: 1 },
  ]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: 'api-autoscale-grp',
    flavorId: 'micro',
    osImage: osImages?.[0] || 'ubuntu-24.04-lts',
    minInstances: 1,
    maxInstances: variant?.autoscaleDefaults?.maxInstances || 5,
    scaleOutCpuThreshold: variant?.autoscaleDefaults?.scaleOutCpuThreshold || 75,
    scaleInCpuThreshold: variant?.autoscaleDefaults?.scaleInCpuThreshold || 25,
    placementPolicy: variant?.defaultPlacementPolicy || 'best-fit',
  });

  async function runSimulation(policyId, cpuValue) {
    setBusyId(policyId);
    try {
      const res = await apiRequest(`/api/autoscale/${policyId}/simulate`, {
        method: 'POST',
        body: { cpu: Number(cpuValue) },
      });
      setLastResult(res);
      setHistory((prev) => [
        ...prev.slice(-9),
        { step: `T+${prev.length}`, cpu: Number(cpuValue), instances: res.currentInstances },
      ]);
      notify(res.action === 'scale-out' ? 'success' : 'info', res.note);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    setBusyId('create');
    try {
      await apiRequest('/api/autoscale', {
        method: 'POST',
        body: {
          ...form,
          minInstances: Number(form.minInstances),
          maxInstances: Number(form.maxInstances),
          scaleOutCpuThreshold: Number(form.scaleOutCpuThreshold),
          scaleInCpuThreshold: Number(form.scaleInCpuThreshold),
        },
      });
      notify('success', `Created auto-scaling policy "${form.name}".`);
      setShowCreate(false);
      await onRefresh();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setBusyId('');
    }
  }

  const outThr = policies[0]?.scaleOutCpuThreshold ?? variant?.autoscaleDefaults?.scaleOutCpuThreshold ?? 75;
  const inThr = policies[0]?.scaleInCpuThreshold ?? variant?.autoscaleDefaults?.scaleInCpuThreshold ?? 25;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Elasticity & Auto-Scaling Simulator</h2>
          <p className="text-sm text-slate-400">
            Inject synthetic CPU load spikes to trigger automatic horizontal scale-out and cool-down scale-in.
          </p>
        </div>
        <button type="button" onClick={() => setShowCreate(true)} className="btn-primary">
          <Plus className="h-4 w-4" /> New Auto-Scale Group
        </button>
      </div>

      {lastResult ? (
        <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 p-4 text-sm text-sky-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <StatusBadge status={lastResult.action} />
            <span>{lastResult.note}</span>
          </div>
          <span className="font-mono text-xs text-sky-300">
            Active Instances: {lastResult.currentInstances}
          </span>
        </div>
      ) : null}

      {/* Policy Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {policies.length === 0 ? (
          <div className="card p-8 text-center text-sm text-slate-500 lg:col-span-2">
            No auto-scaling policies yet. Create one to test elastic scaling.
          </div>
        ) : (
          policies.map((p) => (
            <div key={p.id} className="card p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-base font-semibold text-white">{p.name}</h3>
                    <StatusBadge status={p.lastAction} />
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    Flavor <span className="font-mono text-slate-200">{p.flavorId}</span> · Range{' '}
                    <span className="font-mono text-slate-200">
                      {p.minInstances}–{p.maxInstances} VMs
                    </span>{' '}
                    · Policy: {p.placementPolicy}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">Current Group</div>
                  <div className="font-mono text-2xl font-bold text-white">{p.currentInstances}</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-center text-xs">
                <div>
                  <div className="text-slate-500">Scale-In ≤</div>
                  <div className="font-mono font-semibold text-purple-300">{p.scaleInCpuThreshold}%</div>
                </div>
                <div>
                  <div className="text-slate-500">Avg CPU</div>
                  <div className="font-mono font-semibold text-white">{p.avgCpu}%</div>
                </div>
                <div>
                  <div className="text-slate-500">Scale-Out ≥</div>
                  <div className="font-mono font-semibold text-sky-300">{p.scaleOutCpuThreshold}%</div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">Inject Synthetic CPU Load</span>
                  <span className="font-mono font-semibold text-nimbus-300">{cpuSlider}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={cpuSlider}
                  onChange={(e) => setCpuSlider(Number(e.target.value))}
                  className="w-full accent-nimbus-500"
                />
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: 'Idle 15%', val: 15 },
                    { label: 'Steady 50%', val: 50 },
                    { label: 'Spike 88%', val: 88 },
                    { label: 'Burst 98%', val: 98 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => { setCpuSlider(preset.val); runSimulation(p.id, preset.val); }}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      {preset.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => runSimulation(p.id, cpuSlider)}
                    className="btn-primary ml-auto px-3 py-1.5 text-xs"
                  >
                    <Zap className="h-3.5 w-3.5" /> Apply Load
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Live Scaling Telemetry Chart */}
      <div className="card p-5">
        <div className="mb-4 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-nimbus-400" />
          <h3 className="text-sm font-semibold text-white">CPU Load & Elasticity History</h3>
        </div>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={history}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="step" stroke="#94a3b8" fontSize={12} />
              <YAxis stroke="#94a3b8" domain={[0, 100]} fontSize={12} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '0.75rem',
                  fontSize: '12px',
                }}
              />
              <ReferenceLine y={outThr} stroke="#38bdf8" strokeDasharray="4 4" label={{ value: `Out ${outThr}%`, fill: '#38bdf8', fontSize: 11 }} />
              <ReferenceLine y={inThr} stroke="#c084fc" strokeDasharray="4 4" label={{ value: `In ${inThr}%`, fill: '#c084fc', fontSize: 11 }} />
              <Line type="monotone" dataKey="cpu" stroke="#337eff" strokeWidth={2.5} dot={{ r: 4 }} name="CPU %" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {showCreate ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Create Auto-Scaling Policy</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="label">Group Name</label>
                <input
                  className="input font-mono"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Flavor</label>
                  <select
                    className="input text-xs font-mono"
                    value={form.flavorId}
                    onChange={(e) => setForm({ ...form, flavorId: e.target.value })}
                  >
                    {(variant?.flavors || []).map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Placement</label>
                  <select
                    className="input text-xs"
                    value={form.placementPolicy}
                    onChange={(e) => setForm({ ...form, placementPolicy: e.target.value })}
                  >
                    <option value="best-fit">best-fit</option>
                    <option value="spread">spread</option>
                    <option value="first-fit">first-fit</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Min VMs</label>
                  <input
                    type="number"
                    min="1"
                    max="5"
                    className="input font-mono"
                    value={form.minInstances}
                    onChange={(e) => setForm({ ...form, minInstances: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Max VMs</label>
                  <input
                    type="number"
                    min="1"
                    max="8"
                    className="input font-mono"
                    value={form.maxInstances}
                    onChange={(e) => setForm({ ...form, maxInstances: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Scale-In CPU ≤ %</label>
                  <input
                    type="number"
                    min="5"
                    max="60"
                    className="input font-mono"
                    value={form.scaleInCpuThreshold}
                    onChange={(e) => setForm({ ...form, scaleInCpuThreshold: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Scale-Out CPU ≥ %</label>
                  <input
                    type="number"
                    min="40"
                    max="95"
                    className="input font-mono"
                    value={form.scaleOutCpuThreshold}
                    onChange={(e) => setForm({ ...form, scaleOutCpuThreshold: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === 'create'} className="btn-primary">
                  Create Policy
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

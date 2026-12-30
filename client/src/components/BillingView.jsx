import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts';
import { Download, ShieldCheck, Receipt, Filter } from 'lucide-react';
import { downloadInvoiceCsv } from '../api.js';

export default function BillingView({ billing, events, user, notify }) {
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [eventFilter, setEventFilter] = useState('all');

  const isAdminAll = billing?.mode === 'admin-all-tenants';
  const activeBill = useMemo(() => {
    if (!billing) return null;
    if (!isAdminAll) return billing;
    if (selectedTenantId) {
      return billing.bills.find((b) => b.tenantId === selectedTenantId) || billing.bills[0];
    }
    return billing.bills[0] || null;
  }, [billing, isAdminAll, selectedTenantId]);

  const chartData = useMemo(() => {
    if (!activeBill) return [];
    const t = activeBill.totals;
    return [
      { category: 'vCPU', cost: t.computeCost },
      { category: 'RAM', cost: t.memoryCost },
      { category: 'Disk', cost: t.storageCost },
      { category: 'Snapshots', cost: t.snapshotCost },
      { category: 'Migrations', cost: t.migrationCost },
    ];
  }, [activeBill]);

  const eventTypes = useMemo(() => {
    const set = new Set((events || []).map((e) => e.type));
    return ['all', ...Array.from(set)];
  }, [events]);

  const filteredEvents = useMemo(() => {
    return (events || []).filter((e) => eventFilter === 'all' || e.type === eventFilter);
  }, [events, eventFilter]);

  async function handleCsv() {
    try {
      await downloadInvoiceCsv(activeBill?.tenantId || null);
      notify('success', 'Downloaded CSV invoice generated from event-log replay.');
    } catch (err) {
      notify('error', err.message);
    }
  }

  if (!billing || !activeBill) {
    return <div className="card p-6 text-sm text-slate-400">Loading measured-service billing...</div>;
  }

  const rate = activeBill.rateCard;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Measured Service Billing & Event Log</h2>
          <p className="text-sm text-slate-400">
            Invoices are computed strictly by replaying the immutable append-only event log.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isAdminAll ? (
            <select
              className="input w-auto text-xs"
              value={selectedTenantId || activeBill.tenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
            >
              {billing.bills.map((b) => (
                <option key={b.tenantId} value={b.tenantId}>
                  {b.tenantName} — ₹{b.totals.totalCost.toFixed(2)}
                </option>
              ))}
            </select>
          ) : null}
          <button type="button" onClick={handleCsv} className="btn-primary">
            <Download className="h-4 w-4" /> Export CSV Invoice
          </button>
        </div>
      </div>

      {/* Summary Banner */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{activeBill.tenantName} Total Accrued</span>
            <Receipt className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-white">
            ₹{activeBill.totals.totalCost.toFixed(2)}
          </div>
          {isAdminAll ? (
            <div className="mt-1 text-xs text-slate-500">
              Combined platform total: ₹{billing.combinedTotal.toFixed(2)}
            </div>
          ) : (
            <div className="mt-1 text-xs text-slate-500">
              Replayed from {activeBill.eventCount} immutable events
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Audit Reconciliation Digest</span>
            <ShieldCheck className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold text-sky-300">
            #{activeBill.reconciliationHash}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            SHA-256 chain over ordered event IDs & timestamps
          </div>
        </div>

        <div className="card p-5">
          <div className="text-xs text-slate-400">Metered Resource Hours</div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="text-slate-500">vCPU-hrs</div>
              <div className="font-mono font-semibold text-white">{activeBill.totals.vcpuHours.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-slate-500">RAM GiB-hrs</div>
              <div className="font-mono font-semibold text-white">{activeBill.totals.ramGbHours.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-slate-500">Disk GiB-hrs</div>
              <div className="font-mono font-semibold text-white">{activeBill.totals.storageGbHours.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-slate-500">Migrations</div>
              <div className="font-mono font-semibold text-white">{activeBill.totals.migrationCount}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Cost Breakdown Chart + Rate Card */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h3 className="mb-4 text-sm font-semibold text-white">Cost Breakdown by Resource (INR)</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="category" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                  formatter={(v) => [`₹${Number(v).toFixed(2)}`, 'Cost']}
                />
                <Bar dataKey="cost" fill="#337eff" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="mb-3 text-sm font-semibold text-white">Variant Rate Card</h3>
          <div className="space-y-2.5 text-xs">
            {[
              ['vCPU Compute', `₹${rate.vcpuPerHour.toFixed(2)} / vCPU-hr`],
              ['RAM Memory', `₹${rate.ramGbPerHour.toFixed(2)} / GiB-hr`],
              ['Block Storage', `₹${rate.storageGbPerHour.toFixed(2)} / GiB-hr`],
              ['Snapshot Storage', `₹${rate.snapshotGbPerHour.toFixed(2)} / GiB-hr`],
              ['Migration Fee', `₹${rate.migrationFlatFee.toFixed(2)} / move`],
              ['Paused Factor', `${Math.round((rate.pausedComputeFactor ?? 0.25) * 100)}% compute`],
              ['Stopped Factor', '0% compute (disk only)'],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between border-b border-slate-800/70 pb-2 last:border-0">
                <span className="text-slate-400">{k}</span>
                <span className="font-mono font-medium text-slate-200">{v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Itemized Per-VM Invoice */}
      <div className="card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-white">Per-VM Metered Line Items</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">VM Name</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Active hrs</th>
                <th className="px-4 py-3">Compute</th>
                <th className="px-4 py-3">Memory</th>
                <th className="px-4 py-3">Storage</th>
                <th className="px-4 py-3">Migrations</th>
                <th className="px-4 py-3 text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {activeBill.lineItems.map((item) => (
                <tr key={item.vmId} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-mono font-medium text-white">{item.name}</td>
                  <td className="px-4 py-3 capitalize text-slate-300">{item.status}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">{item.activeHours.toFixed(2)}h</td>
                  <td className="px-4 py-3 font-mono text-slate-300">₹{item.computeCost.toFixed(2)}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">₹{item.memoryCost.toFixed(2)}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">₹{item.storageCost.toFixed(2)}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">
                    {item.migrations} (₹{item.migrationCost.toFixed(2)})
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-300">
                    ₹{item.totalCost.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Immutable Event Log */}
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-white">
            Immutable Event Log ({filteredEvents.length})
          </h3>
          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-slate-500" />
            <select
              className="input w-auto py-1.5 text-xs font-mono"
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
            >
              {eventTypes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="max-h-96 overflow-y-auto divide-y divide-slate-800/70">
          {filteredEvents.map((ev) => (
            <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-nimbus-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-nimbus-300">
                    {ev.type}
                  </span>
                  {user?.role === 'admin' ? (
                    <span className="text-[11px] text-slate-400">{ev.tenantName}</span>
                  ) : null}
                  <span className="font-mono text-[11px] text-slate-500">{ev.id}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  {JSON.stringify(ev.payload)}
                </div>
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                {new Date(ev.timestamp).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

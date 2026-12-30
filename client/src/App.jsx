import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard, Server, Cpu, Camera, TrendingUp, Receipt, Sliders,
  Cloud, LogOut, RefreshCw, RotateCcw, Menu, X, CheckCircle2, AlertTriangle, Info,
} from 'lucide-react';
import { apiRequest, clearSession, getStoredToken, getStoredUser, setSession } from './api.js';
import LoginScreen from './components/LoginScreen.jsx';
import QuotaBar from './components/QuotaBar.jsx';
import HostPoolView from './components/HostPoolView.jsx';
import VmConsoleView from './components/VmConsoleView.jsx';
import SnapshotsView from './components/SnapshotsView.jsx';
import AutoscaleView from './components/AutoscaleView.jsx';
import BillingView from './components/BillingView.jsx';
import VariantView from './components/VariantView.jsx';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'vms', label: 'Virtual Machines', icon: Cpu },
  { id: 'hosts', label: 'Host Pool', icon: Server },
  { id: 'autoscale', label: 'Auto-Scaling', icon: TrendingUp },
  { id: 'snapshots', label: 'Snapshots', icon: Camera },
  { id: 'billing', label: 'Billing & Log', icon: Receipt },
  { id: 'variant', label: 'Variant & Docs', icon: Sliders },
];

export default function App() {
  const [token, setToken] = useState(getStoredToken());
  const [user, setUser] = useState(getStoredUser());
  const [variant, setVariant] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [overview, setOverview] = useState(null);
  const [hosts, setHosts] = useState([]);
  const [vms, setVms] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [billing, setBilling] = useState(null);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((type, message) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  // Load public variant info even before login
  useEffect(() => {
    apiRequest('/api/variant', { token: '' })
      .then((v) => setVariant(v))
      .catch(() => {});
  }, []);

  const refreshAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [ov, h, v, s, p, b, ev] = await Promise.all([
        apiRequest('/api/overview'),
        apiRequest('/api/hosts'),
        apiRequest('/api/vms?includeTerminated=true'),
        apiRequest('/api/snapshots'),
        apiRequest('/api/autoscale'),
        apiRequest('/api/billing'),
        apiRequest('/api/events?limit=120'),
      ]);
      setOverview(ov);
      setVariant(ov.variant);
      setHosts(h);
      setVms(v);
      setSnapshots(s);
      setPolicies(p);
      setBilling(b);
      setEvents(ev);
    } catch (err) {
      if (err.status === 401) {
        clearSession();
        setToken('');
        setUser(null);
      } else {
        notify('error', err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [token, notify]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  function handleLoginSuccess(newToken, newUser) {
    setSession(newToken, newUser);
    setToken(newToken);
    setUser(newUser);
    setActiveTab('overview');
  }

  function handleLogout() {
    clearSession();
    setToken('');
    setUser(null);
    setOverview(null);
  }

  async function handleResetDemo() {
    try {
      await apiRequest('/api/admin/reset-demo', { method: 'POST' });
      notify('success', 'Demo cluster reset to initial seeded state.');
      await refreshAll();
    } catch (err) {
      notify('error', err.message);
    }
  }

  if (!token || !user) {
    return <LoginScreen variant={variant} onLoginSuccess={handleLoginSuccess} />;
  }

  const pool = overview?.pool || {
    totalVcpu: 0, usedVcpu: 0, totalRamGb: 0, usedRamGb: 0, totalStorageGb: 0, usedStorageGb: 0, onlineHosts: 0, totalHosts: 0,
  };
  const vmStats = overview?.vms || { total: 0, running: 0, stopped: 0, paused: 0, avgCpu: 0 };
  const quota = overview?.quota;
  const billSummary = overview?.billingSummary;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-40 bg-slate-950/70 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-800/90 bg-slate-950 px-4 py-5 transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-6 flex items-center justify-between px-2">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-nimbus-600 p-2 text-white shadow-lg shadow-nimbus-600/30">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-white">NimbusLab</div>
              <div className="font-mono text-[10px] text-nimbus-400">
                {variant ? `${variant.variantId} · ${variant.region}` : 'Mini IaaS Console'}
              </div>
            </div>
          </div>
          <button type="button" onClick={() => setSidebarOpen(false)} className="text-slate-400 lg:hidden">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setActiveTab(item.id); setSidebarOpen(false); }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-nimbus-600/20 text-nimbus-200 border border-nimbus-500/30'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100 border border-transparent'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold text-white"
              style={{ backgroundColor: user.tenantColor || '#6366f1' }}
            >
              {(user.tenantName || user.name || 'U').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-white">{user.tenantName}</div>
              <div className="truncate text-[11px] text-slate-400 capitalize">{user.role} · {user.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-700 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-800/90 bg-slate-950/85 px-5 py-3.5 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setSidebarOpen(true)} className="text-slate-300 lg:hidden">
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="text-sm font-semibold text-white">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
              </div>
              <div className="text-[11px] text-slate-500">
                Policy: <span className="font-mono text-slate-300">{variant?.defaultPlacementPolicy || 'best-fit'}</span>
                {' · '}
                Online Hosts: <span className="font-mono text-emerald-400">{pool.onlineHosts}/{pool.totalHosts}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user.role === 'admin' ? (
              <button type="button" onClick={handleResetDemo} className="btn-secondary px-3 py-1.5 text-xs">
                <RotateCcw className="h-3.5 w-3.5" /> Reset Demo
              </button>
            ) : null}
            <button type="button" onClick={refreshAll} disabled={loading} className="btn-secondary px-3 py-1.5 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-5 sm:p-6">
          {activeTab === 'overview' ? (
            <div className="space-y-6">
              {/* KPI Grid */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="card p-5">
                  <div className="text-xs text-slate-400">Active Virtual Machines</div>
                  <div className="mt-2 font-mono text-3xl font-bold text-white">{vmStats.total}</div>
                  <div className="mt-1 text-xs text-slate-400">
                    <span className="text-emerald-400">{vmStats.running} running</span> · {vmStats.paused} paused · {vmStats.stopped} stopped
                  </div>
                </div>

                <div className="card p-5">
                  <div className="text-xs text-slate-400">Cluster vCPU Pool</div>
                  <div className="mt-2 font-mono text-3xl font-bold text-white">
                    {pool.usedVcpu}<span className="text-lg font-normal text-slate-500">/{pool.totalVcpu}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    Avg running CPU load: <span className="font-mono text-slate-200">{vmStats.avgCpu}%</span>
                  </div>
                </div>

                <div className="card p-5">
                  <div className="text-xs text-slate-400">Cluster RAM Pool</div>
                  <div className="mt-2 font-mono text-3xl font-bold text-white">
                    {pool.usedRamGb}<span className="text-lg font-normal text-slate-500">/{pool.totalRamGb}G</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    Storage: <span className="font-mono text-slate-200">{pool.usedStorageGb}/{pool.totalStorageGb} GiB</span>
                  </div>
                </div>

                <div className="card p-5">
                  <div className="text-xs text-slate-400">Accrued Metered Cost</div>
                  <div className="mt-2 font-mono text-3xl font-bold text-emerald-300">
                    ₹{(billSummary?.totalCost || 0).toFixed(2)}
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    {billSummary?.reconciliationHash
                      ? `Digest #${billSummary.reconciliationHash}`
                      : `Across ${billSummary?.tenantCount || 0} tenant workspaces`}
                  </div>
                </div>
              </div>

              {/* Tenant Quotas + Recent Events */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">Workspace Quota Usage</h3>
                    <span className="font-mono text-xs text-slate-400">{user.tenantName}</span>
                  </div>
                  {quota ? (
                    <div className="space-y-3.5">
                      <QuotaBar label="Virtual Machines" used={quota.usage.vms} limit={quota.limits.maxVms} unit="VMs" />
                      <QuotaBar label="Allocated vCPU" used={quota.usage.vcpu} limit={quota.limits.maxVcpu} unit="vCPU" />
                      <QuotaBar label="Allocated Memory" used={quota.usage.ramGb} limit={quota.limits.maxRamGb} unit="GiB" />
                      <QuotaBar label="Allocated Storage" used={quota.usage.storageGb} limit={quota.limits.maxStorageGb} unit="GiB" />
                      <QuotaBar label="Snapshots" used={quota.usage.snapshots} limit={quota.limits.maxSnapshots} unit="snaps" />
                    </div>
                  ) : null}
                </div>

                <div className="card p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">Recent Immutable Events</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('billing')}
                      className="text-xs font-medium text-nimbus-400 hover:text-nimbus-300"
                    >
                      View full log →
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {(overview?.recentEvents || []).map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono font-medium text-nimbus-300">{ev.type}</span>
                          <span className="ml-2 text-slate-400">{ev.payload?.vmName || ev.payload?.policyName || ev.vmId}</span>
                        </div>
                        <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <h3 className="text-sm font-semibold text-white">Quick Cloud Operations</h3>
                  <p className="text-xs text-slate-400">
                    Jump straight to VM provisioning, hypervisor rack visualization, or auto-scale load testing.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setActiveTab('vms')} className="btn-primary text-xs">
                    Manage VMs
                  </button>
                  <button type="button" onClick={() => setActiveTab('hosts')} className="btn-secondary text-xs">
                    Inspect Host Pool
                  </button>
                  <button type="button" onClick={() => setActiveTab('autoscale')} className="btn-secondary text-xs">
                    Simulate Traffic Spike
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === 'vms' ? (
            <VmConsoleView
              vms={vms}
              hosts={hosts}
              variant={variant}
              osImages={overview?.osImages}
              onRefresh={refreshAll}
              notify={notify}
            />
          ) : null}

          {activeTab === 'hosts' ? (
            <HostPoolView
              hosts={hosts}
              user={user}
              variant={variant}
              onRefresh={refreshAll}
              notify={notify}
            />
          ) : null}

          {activeTab === 'autoscale' ? (
            <AutoscaleView
              policies={policies}
              variant={variant}
              osImages={overview?.osImages}
              onRefresh={refreshAll}
              notify={notify}
            />
          ) : null}

          {activeTab === 'snapshots' ? (
            <SnapshotsView
              snapshots={snapshots}
              variant={variant}
              onRefresh={refreshAll}
              notify={notify}
            />
          ) : null}

          {activeTab === 'billing' ? (
            <BillingView
              billing={billing}
              events={events}
              user={user}
              notify={notify}
            />
          ) : null}

          {activeTab === 'variant' ? (
            <VariantView variant={variant} notify={notify} />
          ) : null}
        </main>
      </div>

      {/* Toast Notifications */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex max-w-sm items-start gap-2.5 rounded-xl border px-4 py-3 text-xs shadow-xl backdrop-blur-md ${
              t.type === 'error'
                ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
                : t.type === 'info'
                  ? 'border-sky-500/40 bg-sky-950/90 text-sky-100'
                  : 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
            }`}
          >
            {t.type === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            ) : t.type === 'info' ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

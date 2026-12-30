import React, { useState } from 'react';
import { Cloud, Cpu, Layers, ShieldCheck, Activity, ArrowRight } from 'lucide-react';
import { apiRequest } from '../api.js';

const DEMO_ACCOUNTS = [
  {
    label: 'CloudOps Admin (Evaluator)',
    email: 'admin@nimbuslab.edu',
    password: 'NimbusAdmin@2026',
    badge: 'Full Pool + Drain + All Billing',
  },
  {
    label: 'Alpha Labs (Tenant A)',
    email: 'alpha@nimbuslab.edu',
    password: 'Tenant@2026',
    badge: 'Isolated Workspace',
  },
  {
    label: 'Beta Systems (Tenant B)',
    email: 'beta@nimbuslab.edu',
    password: 'Tenant@2026',
    badge: 'Test Isolation vs Alpha',
  },
];

export default function LoginScreen({ variant, onLoginSuccess }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [tenantName, setTenantName] = useState('');
  const [email, setEmail] = useState('alpha@nimbuslab.edu');
  const [password, setPassword] = useState('Tenant@2026');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(e, override = null) {
    if (e) e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload = override
        ? { email: override.email, password: override.password }
        : mode === 'login'
          ? { email, password }
          : { name, tenantName, email, password };

      const path = !override && mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const data = await apiRequest(path, { method: 'POST', body: payload });
      onLoginSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950 text-slate-100">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(28,92,245,0.22),transparent_42%),radial-gradient(circle_at_bottom_right,rgba(16,185,129,0.14),transparent_40%)]" />

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col items-center justify-center gap-10 px-6 py-12 lg:flex-row">
        {/* Left Feature Pitch */}
        <div className="flex-1 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-nimbus-500/30 bg-nimbus-500/10 px-3.5 py-1 text-xs font-medium text-nimbus-300">
            <Cloud className="h-3.5 w-3.5" />
            NimbusLab Mini IaaS Console
            {variant ? ` · ${variant.variantId}` : ''}
          </div>

          <h1 className="text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl">
            Orchestrate virtual machines across a pooled cloud.
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-slate-400">
            A hands-on Infrastructure-as-a-Service console demonstrating virtualization,
            deterministic resource pooling, multi-tenant isolation, live migration,
            elastic auto-scaling, and immutable event-log billing.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { icon: Cpu, title: 'Smart VM Scheduler', desc: 'best-fit, spread & first-fit placement' },
              { icon: Layers, title: 'Host Pool & Drain', desc: 'Live hypervisor slicing & evacuation' },
              { icon: ShieldCheck, title: 'Multi-Tenancy', desc: 'Strict per-tenant isolation & quotas' },
              { icon: Activity, title: 'Event-Log Billing', desc: 'Measured service replay + CSV export' },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3.5"
              >
                <div className="rounded-lg bg-nimbus-500/15 p-2 text-nimbus-400">
                  <item.icon className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">{item.title}</div>
                  <div className="text-xs text-slate-400">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>

          {variant ? (
            <div className="flex flex-wrap gap-2 text-xs text-slate-400">
              <span className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 font-mono">
                Roll Suffix: {variant.rollSuffix}
              </span>
              <span className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 font-mono">
                Pool: {variant.hostCount} Hosts
              </span>
              <span className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 font-mono">
                Policy: {variant.defaultPlacementPolicy}
              </span>
              <span className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 font-mono">
                Region: {variant.region}
              </span>
            </div>
          ) : null}
        </div>

        {/* Right Auth Card */}
        <div className="card w-full max-w-md p-6 sm:p-8">
          <div className="mb-6 flex rounded-xl border border-slate-800 bg-slate-950/80 p-1">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${
                mode === 'login' ? 'bg-nimbus-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${
                mode === 'register' ? 'bg-nimbus-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              New Tenant
            </button>
          </div>

          <form onSubmit={submit} className="space-y-4">
            {mode === 'register' ? (
              <>
                <div>
                  <label className="label">Full Name</label>
                  <input
                    className="input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Rohan Mehta"
                    required
                  />
                </div>
                <div>
                  <label className="label">Tenant / Team Name</label>
                  <input
                    className="input"
                    value={tenantName}
                    onChange={(e) => setTenantName(e.target.value)}
                    placeholder="e.g. Delta Compute Lab"
                  />
                </div>
              </>
            ) : null}

            <div>
              <label className="label">Email</label>
              <input
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@abes.ac.in"
                required
              />
            </div>

            <div>
              <label className="label">Password</label>
              <input
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>

            {error ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-300">
                {error}
              </div>
            ) : null}

            <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
              {loading ? 'Connecting...' : mode === 'login' ? 'Open Cloud Console' : 'Create Tenant Workspace'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 border-t border-slate-800 pt-5">
            <div className="mb-2.5 text-xs font-medium uppercase tracking-wider text-slate-500">
              Quick Demo & Evaluator Logins
            </div>
            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => submit(null, acc)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-left transition hover:border-nimbus-500/50 hover:bg-slate-800/70"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-200">{acc.label}</div>
                    <div className="font-mono text-[11px] text-slate-500">{acc.email}</div>
                  </div>
                  <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                    {acc.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

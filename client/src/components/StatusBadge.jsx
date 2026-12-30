import React from 'react';

const STYLES = {
  running: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  online: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  available: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  stopped: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
  paused: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  maintenance: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  drained: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  terminated: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  'scale-out': 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  'scale-in': 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  steady: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
  'capped-max': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'capped-min': 'bg-slate-700/60 text-slate-300 border-slate-600/60',
};

const DOTS = {
  running: 'bg-emerald-400 animate-pulse',
  online: 'bg-emerald-400',
  available: 'bg-emerald-400',
  paused: 'bg-amber-400',
  maintenance: 'bg-amber-400',
  stopped: 'bg-slate-400',
  drained: 'bg-rose-400',
  terminated: 'bg-rose-400',
};

export default function StatusBadge({ status, label }) {
  const key = String(status || '').toLowerCase();
  const cls = STYLES[key] || 'bg-slate-700/60 text-slate-300 border-slate-600/60';
  const dot = DOTS[key];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${cls}`}
    >
      {dot ? <span className={`h-1.5 w-1.5 rounded-full ${dot}`} /> : null}
      {label || status}
    </span>
  );
}

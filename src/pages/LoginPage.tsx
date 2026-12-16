import React, { useState } from 'react';
import { Lock, Mail, ArrowRight, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getEnvInfo } from '../lib/format';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const env = getEnvInfo();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter your superuser email and password.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await login(email, password);
    } catch (err: any) {
      const msg = err?.response?.message || err?.message || 'Invalid credentials.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen risev-ambient-bg flex flex-col justify-between px-4 py-8">
      {/* Floating top brand row */}
      <div className="max-w-md w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src="/risev-logo.png"
            alt="Risev"
            className="w-9 h-9 rounded-2xl object-contain bg-risev p-1.5 shadow-pill"
          />
          <span className="font-display font-extrabold text-xl tracking-[-0.03em] text-ink">
            risev<sup className="text-[9px] font-bold text-ink-muted ml-0.5">®</sup>
          </span>
          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-paper/90 border border-black/[0.05] text-ink-secondary">
            Admin
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1 rounded-full border bg-paper/90 ${
            env.isStaging
              ? 'text-amber-800 border-amber-200'
              : 'text-emerald-800 border-emerald-200'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${env.isStaging ? 'bg-amber-500' : 'bg-emerald-500'}`} />
          {env.label}
        </span>
      </div>

      {/* Main Bento Card */}
      <main className="w-full max-w-[430px] mx-auto my-auto py-8">
        <div className="editorial-card p-7 sm:p-9">
          <div className="mb-7">
            <span className="inline-flex items-center text-[11px] font-bold uppercase tracking-[0.12em] px-3 py-1 rounded-full bg-risev-soft text-risev-ink mb-3">
              Founder Command &amp; Finance
            </span>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-ink">
              Sign in to Risev Admin
            </h1>
            <p className="text-sm text-ink-muted mt-1.5 leading-relaxed">
              Superuser access to operations, merchants, stands, and your LHDN 7-year receipt vault.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Superuser email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="founder@risev.app"
                  className="editorial-input pl-10"
                  disabled={submitting}
                />
              </div>
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="editorial-input pl-10"
                  disabled={submitting}
                />
              </div>
            </div>

            {error && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button type="submit" disabled={submitting} className="btn-primary w-full py-3 mt-2">
              <span>{submitting ? 'Signing in…' : 'Continue to workspace'}</span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-hairline flex items-center gap-2 text-xs text-ink-muted">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">Connected to {env.apiUrl}</span>
          </div>
        </div>
      </main>

      <footer className="max-w-md w-full mx-auto text-center text-xs text-ink-muted">
        NIXTY DIGITAL · Risev Internal Superuser Portal
      </footer>
    </div>
  );
};

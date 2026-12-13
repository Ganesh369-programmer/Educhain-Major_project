import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import apiClient from '../utils/apiClient';

/**
 * =============================================================================
 * SharedCredentialView  —  /verify/shared/:token
 * =============================================================================
 *
 * PUBLIC page — no authentication required.
 *
 * Calls GET /api/v1/verify/shared/{share_token}/ and renders only the fields
 * the student chose to disclose (selective disclosure).
 *
 * States handled:
 *   - Loading
 *   - 404 NOT_FOUND  — invalid / nonexistent token
 *   - 410 EXPIRED    — share has passed its expires_at
 *   - 200 VALID      — shows the disclosed fields + QR meta info
 * =============================================================================
 */

const FIELD_LABELS = {
  credential_type: 'Credential Type',
  title: 'Title / Program Name',
  institution_name: 'Issuing Institution',
  issue_date: 'Issue Date',
  issuer_trust_tier: 'Issuer Trust Tier',
  status: 'Status',
  document_hash: 'SHA-256 Document Hash',
  tx_hash: 'Blockchain Transaction Hash',
  ipfs_cid: 'IPFS Content ID',
};

const STATUS_CONFIG = {
  ACTIVE: { label: 'Verified & Active', cls: 'bg-emerald-950/70 border-emerald-700 text-emerald-300', dot: 'bg-emerald-400', icon: '✅' },
  REVOKED: { label: 'Revoked', cls: 'bg-red-950/70 border-red-700 text-red-300', dot: 'bg-red-400', icon: '🚫' },
  PENDING: { label: 'Pending', cls: 'bg-amber-950/70 border-amber-700 text-amber-300', dot: 'bg-amber-400 animate-pulse', icon: '⏳' },
};

// Fields that should be displayed in monospace (crypto data)
const MONO_FIELDS = new Set(['document_hash', 'tx_hash', 'ipfs_cid']);

const SharedCredentialView = () => {
  const { token } = useParams();

  const [state, setState] = useState('loading'); // loading | valid | expired | notfound | error
  const [data, setData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!token) {
      setState('notfound');
      return;
    }

    // Use apiClient (no auth header needed for this public endpoint)
    apiClient
      .get(`/verify/shared/${token}/`)
      .then((res) => {
        setData(res.data);
        setState('valid');
      })
      .catch((err) => {
        if (err.response?.status === 410) {
          setData(err.response.data);
          setState('expired');
        } else if (err.response?.status === 404) {
          setState('notfound');
        } else {
          setErrorMsg(
            err.response?.data?.detail || 'An unexpected error occurred. Please try again.'
          );
          setState('error');
        }
      });
  }, [token]);

  // ------------------------------------------------------------------
  // Loading
  // ------------------------------------------------------------------
  if (state === 'loading') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-slate-400 text-sm">Verifying shared credential…</p>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // NOT FOUND
  // ------------------------------------------------------------------
  if (state === 'notfound') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-4 shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-3xl mx-auto">
            🔍
          </div>
          <h1 className="text-xl font-bold text-white">Share Link Not Found</h1>
          <p className="text-sm text-slate-400">
            This share link doesn't exist or was never created. Double-check the URL or ask the student for a new link.
          </p>
          <Link
            to="/verify"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition"
          >
            🔍 Public Verification Portal
          </Link>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // EXPIRED
  // ------------------------------------------------------------------
  if (state === 'expired') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-amber-800/60 rounded-2xl p-8 text-center space-y-4 shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-amber-950/60 border border-amber-800 flex items-center justify-center text-3xl mx-auto">
            ⏰
          </div>
          <h1 className="text-xl font-bold text-white">This Share Link Has Expired</h1>
          <p className="text-sm text-slate-400">
            The student set an expiry time on this link and it has now passed. Ask the student to generate a new share link.
          </p>
          {data?.expired_at && (
            <p className="text-xs font-mono text-amber-400">
              Expired: {new Date(data.expired_at).toLocaleString()}
            </p>
          )}
          <Link
            to="/verify"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold rounded-xl border border-slate-700 transition"
          >
            ← Back to Verification Portal
          </Link>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // ERROR
  // ------------------------------------------------------------------
  if (state === 'error') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-red-800/60 rounded-2xl p-8 text-center space-y-4 shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-red-950/60 border border-red-800 flex items-center justify-center text-3xl mx-auto">
            ⚠️
          </div>
          <h1 className="text-xl font-bold text-white">Verification Error</h1>
          <p className="text-sm text-red-200">{errorMsg}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 bg-red-700 hover:bg-red-600 text-white text-sm font-semibold rounded-xl transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // VALID — render disclosed fields
  // ------------------------------------------------------------------
  const { disclosed = {}, visible_fields = [], expires_at, credential_id } = data;
  const statusKey = disclosed.status;
  const statusCfg = STATUS_CONFIG[statusKey] || null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-20">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <Link to="/verify" className="flex items-center space-x-3 group">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30 group-hover:bg-indigo-500 transition">
              E
            </div>
            <div>
              <span className="font-bold text-white text-base tracking-tight">Educhain</span>
              <span className="text-xs text-slate-400 block -mt-0.5">Shared Credential</span>
            </div>
          </Link>
          <div className="flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-emerald-950/60 border-emerald-800 text-emerald-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            VERIFIED
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto p-4 sm:p-8 space-y-5">

        {/* Top banner */}
        <div className="bg-emerald-950/30 border border-emerald-800/60 rounded-2xl p-5 flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-900/60 border border-emerald-700 flex items-center justify-center text-2xl shrink-0">
            🛡️
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-white">
              Blockchain-Verified Academic Credential
            </h1>
            <p className="text-xs text-emerald-300/80 leading-relaxed">
              This credential has been selectively disclosed by its holder. Only the fields shown below
              were chosen to be shared. The credential is cryptographically anchored to the Educhain
              blockchain and cannot be forged.
            </p>
          </div>
        </div>

        {/* Selective-disclosure notice */}
        <div className="bg-indigo-950/30 border border-indigo-800/60 rounded-xl px-4 py-3 flex items-center gap-3 text-xs text-indigo-300">
          <span className="text-base">🔒</span>
          <span>
            <strong>Selective Disclosure:</strong> This student chose to share{' '}
            <strong>{visible_fields.length}</strong> field{visible_fields.length !== 1 ? 's' : ''}.
            Fields not shown were intentionally withheld by the holder.
          </span>
        </div>

        {/* Credential detail card */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">

          {/* Status badge row (only if status was disclosed) */}
          {statusCfg && (
            <div className={`px-6 py-3 border-b border-slate-800 flex items-center gap-2 ${statusKey === 'REVOKED' ? 'bg-red-950/30' : 'bg-emerald-950/20'}`}>
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${statusCfg.cls}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dot}`} />
                {statusCfg.icon} {statusCfg.label}
              </span>
            </div>
          )}

          {/* Field rows */}
          <div className="divide-y divide-slate-800">
            {visible_fields
              .filter((f) => f !== 'status') // status is shown as badge above
              .map((field) => {
                const label = FIELD_LABELS[field] || field;
                const value = disclosed[field];
                const isMono = MONO_FIELDS.has(field);

                return (
                  <div key={field} className="px-6 py-4 flex flex-col sm:flex-row sm:items-start gap-1.5 sm:gap-4">
                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider sm:w-44 shrink-0 pt-0.5">
                      {label}
                    </span>
                    <span
                      className={`text-sm text-slate-100 break-all ${
                        isMono ? 'font-mono text-xs text-indigo-300' : 'font-medium'
                      }`}
                    >
                      {value ?? '—'}
                      {field === 'issuer_trust_tier' && value != null && (
                        <span className="ml-2 px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-950 text-indigo-300 border border-indigo-800">
                          Tier {value}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>

        {/* Meta footer */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-xl px-5 py-4 text-xs text-slate-500 space-y-1.5">
          {credential_id && (
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Credential ID:</span>
              <code className="font-mono text-slate-400 select-all">{credential_id}</code>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="text-slate-600">Share expires:</span>
            <span className={expires_at ? 'text-amber-400' : 'text-emerald-400'}>
              {expires_at ? new Date(expires_at).toLocaleString() : 'No expiry set'}
            </span>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <span className="text-slate-600">Verify independently:</span>
            <Link
              to={`/verify${credential_id ? `?credential_id=${encodeURIComponent(credential_id)}` : ''}`}
              className="text-indigo-400 hover:text-indigo-300 underline underline-offset-2 transition"
            >
              Open Public Verification Portal ↗
            </Link>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800 py-5 text-center text-xs text-slate-600">
        Powered by <span className="text-indigo-400 font-semibold">Educhain</span> — Blockchain Academic Credential Network
      </footer>
    </div>
  );
};

export default SharedCredentialView;

import React, { useState, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import studentService from '../services/studentService';

/**
 * =============================================================================
 * ShareCredentialModal
 * =============================================================================
 *
 * Allows an authenticated student to generate a selective-disclosure share link
 * for one of their credentials. The student chooses:
 *   1. Which fields are visible to the recipient (visible_fields)
 *   2. When the link expires (optional preset durations + custom date)
 *
 * On success, the modal shows the public URL and a QR code that links to
 * /verify/shared/{share_token}.
 *
 * Props:
 *   credential   — full credential object from StudentDashboard
 *   onClose()    — callback to close the modal
 * =============================================================================
 */

// All fields the student can choose to expose.
const FIELD_OPTIONS = [
  { key: 'credential_type', label: 'Credential Type', defaultOn: true },
  { key: 'title',           label: 'Title / Program Name', defaultOn: true },
  { key: 'institution_name', label: 'Issuing Institution', defaultOn: true },
  { key: 'issue_date',      label: 'Issue Date', defaultOn: true },
  { key: 'issuer_trust_tier', label: 'Issuer Trust Tier', defaultOn: true },
  { key: 'status',          label: 'Status (Active / Revoked)', defaultOn: false },
  { key: 'document_hash',   label: 'SHA-256 Document Hash', defaultOn: false },
  { key: 'tx_hash',         label: 'Blockchain Tx Hash', defaultOn: false },
  { key: 'ipfs_cid',        label: 'IPFS CID', defaultOn: false },
];

const EXPIRY_OPTIONS = [
  { label: 'No expiry', value: null },
  { label: '24 hours', value: 1 },
  { label: '7 days',   value: 7 },
  { label: '30 days',  value: 30 },
  { label: 'Custom date', value: 'custom' },
];

const addDays = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
};

const ShareCredentialModal = ({ credential, onClose }) => {
  // ------------------------------------------------------------------
  // State
  // ------------------------------------------------------------------
  const [selectedFields, setSelectedFields] = useState(
    FIELD_OPTIONS.filter((f) => f.defaultOn).map((f) => f.key)
  );
  const [expiryOption, setExpiryOption] = useState(null);   // null | 1 | 7 | 30 | 'custom'
  const [customDate, setCustomDate] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [shareResult, setShareResult] = useState(null);    // { share_token, public_url, ... }
  const [copied, setCopied] = useState(false);

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------
  const toggleField = useCallback((key) => {
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }, []);

  const resolveExpiresAt = () => {
    if (!expiryOption || expiryOption === null) return null;
    if (expiryOption === 'custom') {
      return customDate ? new Date(customDate).toISOString() : null;
    }
    return addDays(expiryOption);
  };

  const publicUrl = shareResult
    ? `${window.location.origin}/verify/shared/${shareResult.share_token}`
    : null;

  const copyLink = () => {
    if (!publicUrl) return;
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  // ------------------------------------------------------------------
  // Submit
  // ------------------------------------------------------------------
  const handleSubmit = async () => {
    if (selectedFields.length === 0) {
      setError('Please select at least one field to share.');
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const expiresAt = resolveExpiresAt();
      const result = await studentService.createShare(credential.id, selectedFields, expiresAt);
      setShareResult(result);
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          'Failed to generate share link. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-y-auto max-h-[92vh]">

        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-slate-800 flex items-start justify-between gap-3">
          <div>
            <h2 id="share-modal-title" className="text-lg font-bold text-white">
              🔗 Share Credential
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Choose which fields to disclose, then generate a secure link&nbsp;&amp;&nbsp;QR code.
            </p>
            <p className="text-xs font-semibold text-indigo-400 mt-1 truncate">
              {credential.title}
            </p>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 text-slate-400 hover:text-white text-xl leading-none transition mt-0.5"
            aria-label="Close share modal"
          >
            ✕
          </button>
        </div>

        <div className="px-6 py-5 space-y-6">

          {/* ============================================================
           * SUCCESS STATE — show QR + link
           * ============================================================ */}
          {shareResult ? (
            <div className="space-y-5">
              {/* QR Code */}
              <div className="flex flex-col items-center gap-3 bg-white rounded-2xl p-5">
                <QRCodeSVG
                  value={publicUrl}
                  size={180}
                  level="H"
                  includeMargin={false}
                  id="share-qr-code"
                />
                <p className="text-xs text-slate-600 text-center max-w-[220px] leading-snug">
                  Scan this QR code to open the shared credential view
                </p>
              </div>

              {/* Shareable URL */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Shareable Link
                </span>
                <div className="flex items-center gap-2 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5">
                  <code className="text-xs text-indigo-300 font-mono break-all flex-1 select-all">
                    {publicUrl}
                  </code>
                  <button
                    onClick={copyLink}
                    className="shrink-0 px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition"
                  >
                    {copied ? '✓ Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Metadata summary */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 text-xs space-y-2">
                <div className="flex items-center justify-between text-slate-400">
                  <span>Fields disclosed</span>
                  <span className="font-semibold text-slate-200">
                    {(shareResult.visible_fields || []).length} of {FIELD_OPTIONS.length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>Expires</span>
                  <span className="font-semibold text-slate-200">
                    {shareResult.expires_at
                      ? new Date(shareResult.expires_at).toLocaleString()
                      : 'Never'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {(shareResult.visible_fields || []).map((f) => (
                    <span
                      key={f}
                      className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-950 text-indigo-300 border border-indigo-800"
                    >
                      {FIELD_OPTIONS.find((o) => o.key === f)?.label || f}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => { setShareResult(null); setError(null); }}
                  className="flex-1 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition"
                >
                  Generate Another
                </button>
                <button
                  onClick={onClose}
                  className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (

            /* ============================================================
             * FORM STATE — configure share
             * ============================================================ */
            <>
              {/* Step 1: Select fields */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Step 1 — Fields to Disclose
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {selectedFields.length} selected
                  </span>
                </div>
                <div className="space-y-2">
                  {FIELD_OPTIONS.map((opt) => {
                    const checked = selectedFields.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className={`flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer transition select-none ${
                          checked
                            ? 'bg-indigo-950/60 border-indigo-700 text-white'
                            : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:border-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="accent-indigo-500 w-4 h-4 rounded shrink-0"
                          checked={checked}
                          onChange={() => toggleField(opt.key)}
                          id={`share-field-${opt.key}`}
                        />
                        <span className="text-xs font-medium">{opt.label}</span>
                        {opt.defaultOn && (
                          <span className="ml-auto text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-900/60 text-indigo-400 border border-indigo-800">
                            Recommended
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Expiry */}
              <div className="space-y-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Step 2 — Link Expiry
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {EXPIRY_OPTIONS.map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => setExpiryOption(opt.value)}
                      className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition ${
                        expiryOption === opt.value
                          ? 'bg-indigo-600 border-indigo-500 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {expiryOption === 'custom' && (
                  <div className="space-y-1">
                    <label htmlFor="share-custom-date" className="text-xs text-slate-400 block">
                      Pick expiry date &amp; time
                    </label>
                    <input
                      id="share-custom-date"
                      type="datetime-local"
                      value={customDate}
                      onChange={(e) => setCustomDate(e.target.value)}
                      min={new Date().toISOString().slice(0, 16)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    />
                  </div>
                )}
              </div>

              {/* Error */}
              {error && (
                <div className="p-3 bg-red-950/60 border border-red-800 rounded-xl text-xs text-red-200">
                  ⚠️ {error}
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-3 pt-1">
                <button
                  onClick={onClose}
                  className="flex-1 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700 transition"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={isLoading || selectedFields.length === 0}
                  className="flex-1 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition flex items-center justify-center gap-2"
                  id="share-credential-submit"
                >
                  {isLoading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Generating…
                    </>
                  ) : (
                    '🔗 Generate Share Link'
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ShareCredentialModal;

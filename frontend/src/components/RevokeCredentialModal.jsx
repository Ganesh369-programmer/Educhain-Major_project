import React, { useState } from 'react';
import credentialService from '../services/credentialService';

/**
 * =============================================================================
 * RevokeCredentialModal Component
 * =============================================================================
 *
 * Implements the modal confirmation dialog for permanent on-chain revocation
 * of an academic credential.
 *
 * ARCHITECTURAL SAFETY INVARIANTS:
 * 1. Revocation is strictly one-way (irreversible).
 * 2. On-chain consensus must succeed before local DB status transitions to REVOKED.
 * 3. The confirm action requires an explicit, non-empty justification reason.
 * =============================================================================
 */
const RevokeCredentialModal = ({ isOpen, onClose, credential, onSuccess }) => {
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [revokedResult, setRevokedResult] = useState(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen || !credential) return null;

  const handleClose = () => {
    if (isSubmitting) return; // Prevent closing while transaction is broadcasting
    setReason('');
    setError(null);
    setRevokedResult(null);
    setCopied(false);
    onClose();
  };

  const copyToClipboard = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const mapErrorMessage = (err) => {
    const status = err.response?.status;
    const code = err.response?.data?.code;
    const detail = err.response?.data?.detail;

    if (status === 403 || code === 'FORBIDDEN') {
      return 'You do not have permission to revoke this credential. Only the issuing institution or platform admin may revoke.';
    }
    if (status === 409 || code === 'CONFLICT') {
      return 'This credential has already been revoked on-chain.';
    }
    if (status === 502 || code === 'BLOCKCHAIN_ERROR') {
      return 'Blockchain transaction failed. The credential remains active on-chain and was not revoked.';
    }
    if (status === 400 || code === 'VALIDATION_ERROR') {
      return typeof detail === 'string' ? detail : 'Please provide a valid, non-empty revocation reason.';
    }
    return detail || 'An unexpected error occurred while communicating with the blockchain. Please try again.';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError('Please provide a valid justification for revoking this credential.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const result = await credentialService.revoke(credential.id, trimmedReason);
      setRevokedResult(result);
      if (onSuccess) {
        onSuccess(credential.id, result.tx_hash, trimmedReason);
      }
    } catch (err) {
      setError(mapErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto">
      <div className="relative max-w-lg w-full bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-8">
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-red-950/60 border border-red-700/60 flex items-center justify-center text-red-400 text-xl">
              🚫
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">Revoke Credential</h2>
              <p className="text-xs text-slate-400">
                Permanent On-Chain Invalidation
              </p>
            </div>
          </div>

          {!isSubmitting && (
            <button
              onClick={handleClose}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
              aria-label="Close Modal"
            >
              ✕
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {/* SUCCESS SCREEN */}
          {revokedResult ? (
            <div className="space-y-5 animate-fadeIn">
              <div className="text-center space-y-2">
                <div className="w-14 h-14 rounded-2xl bg-emerald-950/80 border border-emerald-700/80 flex items-center justify-center text-emerald-400 text-2xl mx-auto shadow-lg shadow-emerald-950/50">
                  ✓
                </div>
                <h3 className="text-lg font-bold text-white">Credential Revoked On-Chain</h3>
                <p className="text-xs text-slate-300 max-w-sm mx-auto leading-relaxed">
                  The revocation state has been mined and immutably written to the blockchain registry.
                  Public verification endpoints will now reflect this credential as <strong>REVOKED</strong>.
                </p>
              </div>

              {/* Transaction Receipt Card */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Blockchain Transaction Hash
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-red-950 text-red-300 border border-red-800">
                    STATUS: REVOKED
                  </span>
                </div>
                <div className="flex items-center justify-between bg-slate-900 p-2.5 rounded-lg border border-slate-800">
                  <span className="font-mono text-xs text-indigo-300 truncate max-w-[280px]" title={revokedResult.tx_hash}>
                    {revokedResult.tx_hash}
                  </span>
                  <button
                    onClick={() => copyToClipboard(revokedResult.tx_hash)}
                    className="ml-2 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition shrink-0"
                  >
                    {copied ? '✓ Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <button
                onClick={handleClose}
                className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition"
              >
                Done
              </button>
            </div>
          ) : (
            /* FORM SCREEN */
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Permanent Warning Banner */}
              <div className="p-4 rounded-xl bg-red-950/40 border border-red-800/80 text-xs text-red-200 space-y-1.5 shadow-inner">
                <div className="flex items-center gap-2 font-bold text-red-300 text-xs uppercase tracking-wider">
                  <span>⚠️</span>
                  <span>Irreversible Action Warning</span>
                </div>
                <p className="text-red-200/90 leading-relaxed font-medium">
                  This is permanent. A revoked credential can never be reactivated.
                </p>
                <p className="text-slate-400 text-[11px] leading-relaxed">
                  The revocation status will be permanently written to the smart contract. Employers,
                  verifiers, and the student's dashboard will immediately display this record as revoked.
                </p>
              </div>

              {/* Target Credential Summary */}
              <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Credential Title:</span>
                  <span className="font-semibold text-slate-200">{credential.title}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Recipient Student:</span>
                  <span className="font-mono text-slate-300">
                    {credential.student_name || credential.student_email || credential.student}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Credential ID:</span>
                  <span className="font-mono text-slate-400 text-[11px] truncate max-w-[220px]" title={credential.id}>
                    {credential.id}
                  </span>
                </div>
              </div>

              {/* Error Banner */}
              {error && (
                <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs flex items-start gap-2.5">
                  <svg className="w-4 h-4 text-red-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>{error}</span>
                </div>
              )}

              {/* Revocation Reason Field */}
              <div className="space-y-1.5">
                <label htmlFor="revocation_reason" className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Reason for Revocation <span className="text-red-400">*</span>
                </label>
                <textarea
                  id="revocation_reason"
                  name="revocation_reason"
                  rows={3}
                  required
                  disabled={isSubmitting}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. Credential issued in error / Disciplinary finding / Academic plagiarism"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500 transition resize-none disabled:opacity-50"
                />
                <p className="text-[11px] text-slate-500">
                  This explanation will be logged and visible to the student and audit verifiers.
                </p>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 border-t border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700 transition disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting || !reason.trim()}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl shadow-lg shadow-red-600/30 transition flex items-center space-x-1.5"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Broadcasting Revocation...</span>
                    </>
                  ) : (
                    <span>Permanently Revoke Credential</span>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default RevokeCredentialModal;


import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import credentialService from '../services/credentialService';

/**
 * =============================================================================
 * UX & DISTRIBUTED SYSTEMS ARCHITECTURE NOTE
 * =============================================================================
 *
 * WHY THE ISSUANCE UI REQUIRES A LONGER, INFORMATIVE LOADING STATE:
 *
 * Unlike standard Web2 database CRUD operations that return in 50–100ms, issuing
 * a tamper-proof credential on Educhain coordinates a multi-tier cryptographic pipeline:
 *
 * 1. Cryptographic SHA-256 Fingerprinting:
 *    The server computes the document's SHA-256 hash to enforce anti-tamper and
 *    anti-duplicate invariants before any external writes occur.
 *
 * 2. Decentralized Storage (IPFS) Pinning:
 *    The document is uploaded to IPFS to generate a content-addressed CID,
 *    guaranteeing that the file cannot be quietly modified after issuance.
 *
 * 3. On-Chain Smart Contract Invocation & Mining Consensus:
 *    The platform submits an `issueCredential()` transaction to the Ethereum-compatible
 *    blockchain using the institution's whitelisted wallet. The server must wait for
 *    the transaction receipt and block confirmation (which takes 2–6 seconds depending
 *    on block times and RPC latency) before flipping the database status from PENDING
 *    to ACTIVE.
 *
 * If the frontend displayed a generic 200ms spinner or froze, users would assume the
 * application crashed, hit refresh, or submit duplicate requests while gas is already
 * spent. An informative, multi-step loading indicator communicates exactly what distributed
 * operations are underway and builds trust.
 * =============================================================================
 */

const CREDENTIAL_TYPES = [
  'Degree',
  'Certificate',
  'Diploma',
  'Transcript',
  'Badge',
  'Other',
];

const IssueCredentialModal = ({ isOpen, onClose, institution }) => {
  const [formData, setFormData] = useState({
    student_email: '',
    credential_type: 'Degree',
    custom_type: '',
    title: '',
    issue_date: new Date().toISOString().split('T')[0],
  });

  const [documentFile, setDocumentFile] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingStep, setLoadingStep] = useState(1);
  const [fieldErrors, setFieldErrors] = useState({});
  const [apiError, setApiError] = useState(null);
  const [issuedResult, setIssuedResult] = useState(null);
  const [copiedField, setCopiedField] = useState(null);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (apiError) setApiError(null);
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setDocumentFile(e.target.files[0]);
      if (fieldErrors.document) {
        setFieldErrors((prev) => ({ ...prev, document: null }));
      }
      if (apiError) setApiError(null);
    }
  };

  const copyToClipboard = (text, fieldName) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => {
      setCopiedField(null);
    }, 2500);
  };

  const resetForm = () => {
    setFormData({
      student_email: '',
      credential_type: 'Degree',
      custom_type: '',
      title: '',
      issue_date: new Date().toISOString().split('T')[0],
    });
    setDocumentFile(null);
    setFieldErrors({});
    setApiError(null);
    setIssuedResult(null);
    setIsSubmitting(false);
  };

  const handleClose = () => {
    if (isSubmitting) return; // Prevent closing mid-transaction
    resetForm();
    onClose();
  };

  const validate = () => {
    const errors = {};
    if (!formData.student_email.trim()) {
      errors.student_email = 'Student email is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.student_email.trim())) {
      errors.student_email = 'Please enter a valid email address.';
    }

    if (formData.credential_type === 'Other' && !formData.custom_type.trim()) {
      errors.custom_type = 'Please specify the custom credential type.';
    }

    if (!formData.title.trim()) {
      errors.title = 'Credential title is required (e.g. Bachelor of Computer Science).';
    }

    if (!formData.issue_date) {
      errors.issue_date = 'Issue date is required.';
    }

    if (!documentFile) {
      errors.document = 'Credential document file (PDF or image) is required.';
    }

    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setApiError(null);
    setFieldErrors({});

    const clientErrors = validate();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    setIsSubmitting(true);
    setLoadingStep(1);

    // Simulate multi-phase feedback during the blockchain write window
    const stepTimer1 = setTimeout(() => setLoadingStep(2), 1200);
    const stepTimer2 = setTimeout(() => setLoadingStep(3), 2600);

    try {
      const typeToSend =
        formData.credential_type === 'Other'
          ? formData.custom_type.trim()
          : formData.credential_type;

      const payload = new FormData();
      payload.append('student_email', formData.student_email.trim());
      payload.append('credential_type', typeToSend);
      payload.append('title', formData.title.trim());
      payload.append('issue_date', formData.issue_date);
      payload.append('document', documentFile);

      const result = await credentialService.issue(payload);
      setIssuedResult(result);
    } catch (err) {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);

      const status = err.response?.status;
      const data = err.response?.data;
      const code = data?.code;

      let formattedError = null;

      if (status === 403) {
        formattedError = {
          title: 'Permission Denied (403)',
          message:
            data?.detail ||
            'Institution is not approved for issuance. Only platform-approved institutions with whitelisted wallets can issue credentials.',
        };
      } else if (status === 400 && code === 'DUPLICATE_DOCUMENT') {
        formattedError = {
          title: 'Duplicate Document Detected (400)',
          message:
            'A credential with this exact document has already been issued on the blockchain. Re-issuing the identical document is prevented to preserve cryptographic authenticity.',
        };
      } else if (status === 400 && data?.student) {
        formattedError = {
          title: 'Student Not Found (400)',
          message:
            typeof data.student === 'string'
              ? data.student
              : Array.isArray(data.student)
              ? data.student.join(' ')
              : 'Target student profile could not be found with this email. Ensure the student has registered an account.',
        };
      } else if (status === 502 || code === 'BLOCKCHAIN_ERROR') {
        formattedError = {
          title: 'Blockchain Network Error (502)',
          message:
            'The smart contract network is temporarily unreachable or the transaction could not be mined. The credential remains unconfirmed. Please try again in a few moments.',
        };
      } else if (data?.detail) {
        formattedError = {
          title: 'Issuance Failed',
          message: data.detail,
        };
      } else {
        formattedError = {
          title: 'Issuance Failed',
          message: 'An unexpected error occurred while issuing the credential. Please check your network and try again.',
        };
      }

      setApiError(formattedError);
    } finally {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto">
      <div className="relative max-w-2xl w-full bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-8">
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-slate-800 bg-slate-950/50 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 text-xl">
              📜
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-tight">Issue Academic Credential</h2>
              <p className="text-xs text-slate-400">
                Issuing as <span className="text-indigo-300 font-medium">{institution?.name}</span>
                {institution?.trust_tier && (
                  <span className="ml-2 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                    Tier {institution.trust_tier}
                  </span>
                )}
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
        <div className="p-6 sm:p-8 space-y-6">
          {/* ===================================================================
           * SUCCESS SCREEN (Rendered after successful blockchain confirmation)
           * =================================================================== */}
          {issuedResult ? (
            <div className="space-y-6 animate-fadeIn">
              <div className="text-center space-y-2">
                <div className="w-16 h-16 rounded-2xl bg-emerald-950/80 border border-emerald-700/80 flex items-center justify-center text-emerald-400 text-3xl mx-auto shadow-lg shadow-emerald-950/50">
                  ✓
                </div>
                <h3 className="text-xl font-bold text-white">Credential Issued & Anchored On-Chain!</h3>
                <p className="text-xs text-slate-300 max-w-md mx-auto">
                  The academic credential has been cryptographically signed, hashed, and registered on the
                  blockchain registry. It is now instantly verifiable worldwide.
                </p>
              </div>

              {/* Credential ID Card (Highlight for /verify testing) */}
              <div className="bg-slate-950 border border-indigo-900/60 rounded-xl p-5 space-y-3 shadow-inner">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                    Credential ID (UUID)
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
                    STATUS: ACTIVE
                  </span>
                </div>

                <div className="flex items-center justify-between bg-slate-900 p-3 rounded-lg border border-slate-800">
                  <code className="text-sm font-mono font-bold text-white break-all select-all">
                    {issuedResult.id}
                  </code>
                  <button
                    onClick={() => copyToClipboard(issuedResult.id, 'credential_id')}
                    className="ml-3 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition shrink-0 flex items-center space-x-1"
                  >
                    <span>{copiedField === 'credential_id' ? '✓ Copied' : 'Copy ID'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">
                  💡 Tip: Copy this ID and paste it into the <strong className="text-indigo-300">/verify</strong> portal to test real-time blockchain verification.
                </p>
              </div>

              {/* Technical Blockchain Receipt Card */}
              <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-2.5 text-xs font-mono">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-2 border-b border-slate-800/60">
                  <span className="text-slate-400">Blockchain Tx Hash:</span>
                  <div className="flex items-center gap-2">
                    <span className="text-indigo-300 truncate max-w-[240px]" title={issuedResult.tx_hash}>
                      {issuedResult.tx_hash}
                    </span>
                    <button
                      onClick={() => copyToClipboard(issuedResult.tx_hash, 'tx_hash')}
                      className="text-slate-400 hover:text-white text-[11px] underline"
                    >
                      {copiedField === 'tx_hash' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-2 border-b border-slate-800/60">
                  <span className="text-slate-400">SHA-256 Document Hash:</span>
                  <span className="text-slate-300 truncate max-w-[240px]" title={issuedResult.document_hash}>
                    {issuedResult.document_hash}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-slate-400">IPFS CID:</span>
                  <span className="text-slate-300 truncate max-w-[240px]" title={issuedResult.ipfs_cid}>
                    {issuedResult.ipfs_cid}
                  </span>
                </div>
              </div>

              {/* Success Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <Link
                  to="/verify"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition text-center shadow-lg shadow-indigo-600/25 flex items-center justify-center space-x-1.5"
                >
                  <span>🔍 Verify on Public Portal</span>
                  <span>↗</span>
                </Link>

                <button
                  onClick={resetForm}
                  className="flex-1 py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition"
                >
                  Issue Another Credential
                </button>

                <button
                  onClick={handleClose}
                  className="sm:w-28 py-2.5 px-4 bg-slate-800/60 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-medium rounded-xl border border-slate-800 transition"
                >
                  Done
                </button>
              </div>
            </div>
          ) : isSubmitting ? (
            /* ===================================================================
             * MULTI-STEP PROGRESS LOADING STATE
             * =================================================================== */
            <div className="py-12 px-4 text-center space-y-6 animate-fadeIn">
              <div className="relative w-20 h-20 mx-auto">
                <div className="w-20 h-20 rounded-full border-4 border-indigo-900/50 border-t-indigo-500 animate-spin"></div>
                <div className="absolute inset-0 flex items-center justify-center text-2xl">
                  ⛓️
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-lg font-bold text-white">Anchoring Credential On-Chain...</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Please hold on. This operation computes the document's SHA-256 fingerprint, stores the
                  certificate on IPFS, and signs the on-chain registry transaction.
                </p>
              </div>

              {/* Progress Steps Indicator */}
              <div className="max-w-md mx-auto bg-slate-950 border border-slate-800 rounded-xl p-4 text-left space-y-3">
                <div className="flex items-center space-x-3 text-xs">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    loadingStep > 1 ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white animate-pulse'
                  }`}>
                    {loadingStep > 1 ? '✓' : '1'}
                  </span>
                  <span className={loadingStep >= 1 ? 'text-slate-200' : 'text-slate-500'}>
                    Computing SHA-256 cryptographic hash & verifying uniqueness...
                  </span>
                </div>

                <div className="flex items-center space-x-3 text-xs">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    loadingStep > 2 ? 'bg-emerald-600 text-white' : loadingStep === 2 ? 'bg-indigo-600 text-white animate-pulse' : 'bg-slate-800 text-slate-500'
                  }`}>
                    {loadingStep > 2 ? '✓' : '2'}
                  </span>
                  <span className={loadingStep >= 2 ? 'text-slate-200' : 'text-slate-500'}>
                    Pinning credential document to IPFS storage...
                  </span>
                </div>

                <div className="flex items-center space-x-3 text-xs">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    loadingStep === 3 ? 'bg-indigo-600 text-white animate-pulse' : 'bg-slate-800 text-slate-500'
                  }`}>
                    3
                  </span>
                  <span className={loadingStep === 3 ? 'text-slate-200 font-medium' : 'text-slate-500'}>
                    Executing smart contract issuance & awaiting block confirmation...
                  </span>
                </div>
              </div>
            </div>
          ) : (
            /* ===================================================================
             * FORM VIEW
             * =================================================================== */
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Error Banner */}
              {apiError && (
                <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs sm:text-sm flex items-start gap-3 shadow-lg">
                  <svg className="w-5 h-5 text-red-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <div>
                    <p className="font-semibold text-red-300">{apiError.title}</p>
                    <p className="mt-0.5 text-xs text-red-200/90 leading-relaxed">{apiError.message}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Student Email */}
                <div className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="student_email" className="block text-xs font-medium text-slate-300">
                    Recipient Student Email <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="student_email"
                    name="student_email"
                    type="email"
                    value={formData.student_email}
                    onChange={handleChange}
                    placeholder="student1@educhain.local or student email"
                    className={`w-full px-4 py-2 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                      fieldErrors.student_email ? 'border-red-500 ring-1 ring-red-500' : 'border-slate-800'
                    }`}
                  />
                  <p className="text-[11px] text-slate-500">
                    Recipient student must have an existing account on Educhain (e.g. <span className="font-mono text-slate-400">student1@educhain.local</span>).
                  </p>
                  {fieldErrors.student_email && (
                    <p className="text-xs text-red-400 mt-1">{fieldErrors.student_email}</p>
                  )}
                </div>

                {/* Credential Type */}
                <div className="space-y-1.5">
                  <label htmlFor="credential_type" className="block text-xs font-medium text-slate-300">
                    Credential Type <span className="text-red-400">*</span>
                  </label>
                  <select
                    id="credential_type"
                    name="credential_type"
                    value={formData.credential_type}
                    onChange={handleChange}
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                  >
                    {CREDENTIAL_TYPES.map((type) => (
                      <option key={type} value={type} className="bg-slate-900 text-slate-100">
                        {type}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Issue Date */}
                <div className="space-y-1.5">
                  <label htmlFor="issue_date" className="block text-xs font-medium text-slate-300">
                    Date of Issue <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="issue_date"
                    name="issue_date"
                    type="date"
                    value={formData.issue_date}
                    onChange={handleChange}
                    className={`w-full px-4 py-2 bg-slate-950 border rounded-xl text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                      fieldErrors.issue_date ? 'border-red-500 ring-1 ring-red-500' : 'border-slate-800'
                    }`}
                  />
                  {fieldErrors.issue_date && (
                    <p className="text-xs text-red-400 mt-1">{fieldErrors.issue_date}</p>
                  )}
                </div>

                {/* Custom Credential Type (if "Other" selected) */}
                {formData.credential_type === 'Other' && (
                  <div className="sm:col-span-2 space-y-1.5">
                    <label htmlFor="custom_type" className="block text-xs font-medium text-slate-300">
                      Specify Custom Credential Type <span className="text-red-400">*</span>
                    </label>
                    <input
                      id="custom_type"
                      name="custom_type"
                      type="text"
                      value={formData.custom_type}
                      onChange={handleChange}
                      placeholder="e.g. Professional Fellowship, Nanodegree"
                      className={`w-full px-4 py-2 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                        fieldErrors.custom_type ? 'border-red-500 ring-1 ring-red-500' : 'border-slate-800'
                      }`}
                    />
                    {fieldErrors.custom_type && (
                      <p className="text-xs text-red-400 mt-1">{fieldErrors.custom_type}</p>
                    )}
                  </div>
                )}

                {/* Title */}
                <div className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="title" className="block text-xs font-medium text-slate-300">
                    Credential Title <span className="text-red-400">*</span>
                  </label>
                  <input
                    id="title"
                    name="title"
                    type="text"
                    value={formData.title}
                    onChange={handleChange}
                    placeholder="e.g. Bachelor of Technology in Computer Science and Engineering"
                    className={`w-full px-4 py-2 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                      fieldErrors.title ? 'border-red-500 ring-1 ring-red-500' : 'border-slate-800'
                    }`}
                  />
                  {fieldErrors.title && (
                    <p className="text-xs text-red-400 mt-1">{fieldErrors.title}</p>
                  )}
                </div>

                {/* Document File Upload */}
                <div className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="document_file" className="block text-xs font-medium text-slate-300">
                    Official Certificate / Marksheet File <span className="text-red-400">*</span>
                  </label>
                  <div
                    className={`border-2 border-dashed rounded-xl p-5 text-center transition bg-slate-950 ${
                      fieldErrors.document
                        ? 'border-red-500 bg-red-950/20'
                        : documentFile
                        ? 'border-emerald-600/60 bg-emerald-950/10'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <input
                      id="document_file"
                      name="document_file"
                      type="file"
                      onChange={handleFileChange}
                      accept=".pdf,.png,.jpg,.jpeg"
                      className="hidden"
                    />
                    <label
                      htmlFor="document_file"
                      className="cursor-pointer flex flex-col items-center justify-center space-y-1.5"
                    >
                      <div className="text-2xl">{documentFile ? '📄' : '📤'}</div>
                      {documentFile ? (
                        <div>
                          <p className="text-sm font-semibold text-emerald-300">
                            {documentFile.name}
                          </p>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {(documentFile.size / 1024).toFixed(1)} KB — Click to choose different file
                          </p>
                        </div>
                      ) : (
                        <div>
                          <p className="text-xs sm:text-sm font-medium text-indigo-400 hover:text-indigo-300">
                            Click to browse certificate document (PDF, PNG, JPG)
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Its SHA-256 hash will be permanently anchored to the blockchain.
                          </p>
                        </div>
                      )}
                    </label>
                  </div>
                  {fieldErrors.document && (
                    <p className="text-xs text-red-400 mt-1">{fieldErrors.document}</p>
                  )}
                </div>
              </div>

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-6 py-2 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition flex items-center space-x-1.5"
                >
                  <span>Sign & Issue Credential</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default IssueCredentialModal;

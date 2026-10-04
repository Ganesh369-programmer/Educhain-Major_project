import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import verificationService from '../services/verificationService';
import { useAuth } from '../hooks/useAuth';

/**
 * =============================================================================
 * VerifyCredential Page — Public Credential Verification Portal
 * =============================================================================
 *
 * WHY THIS PAGE MAKES UNAUTHENTICATED API CALLS:
 * In a decentralized academic credential platform, verification must be
 * universally accessible. Any employer, recruiter, background check firm, or
 * graduate school can verify a student's degree or certificate without needing
 * to create an Educhain account or log in.
 *
 * Security & Anti-Abuse Measures:
 * 1. Privacy (Zero PII): The backend verification views explicitly return only
 *    publicly certified data (institution name, title, credential type, issue date,
 *    trust tier) — never the student's name, email, phone, marks, or GPA.
 * 2. Rate Limiting: The backend applies VerificationRateThrottle (e.g., 60 req/min)
 *    to prevent attackers from brute-forcing random UUIDs.
 * 3. Immutable Verification: Results are verified against the on-chain smart
 *    contract (verifyCredential) and cryptographic SHA-256 document hashes.
 * =============================================================================
 */

const VerifyCredential = () => {
  // Check if current user is logged in (used only for header navigation shortcuts)
  const { isAuthenticated } = useAuth();

  // Active tab: 'id' for direct UUID verification, 'upload' for document hash comparison
  const [activeTab, setActiveTab] = useState('id');

  // Input states
  const [credentialId, setCredentialId] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);

  // Verification results & request lifecycle states
  const [result, setResult] = useState(null); // API response object
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);


  // Reset results when user changes inputs
  const handleIdChange = (e) => {
    setCredentialId(e.target.value);
    if (errorMessage) setErrorMessage(null);
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      if (errorMessage) setErrorMessage(null);
    }
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setSelectedFile(e.dataTransfer.files[0]);
      if (errorMessage) setErrorMessage(null);
    }
  };

  /**
   * Verify by Credential ID via GET /api/v1/verify/{credential_id}/
   */
  const handleVerifyById = async (e) => {
    e.preventDefault();
    const idToVerify = credentialId.trim();

    if (!idToVerify) {
      setErrorMessage('Please enter a valid Credential ID (UUID).');
      return;
    }

    setIsVerifying(true);
    setErrorMessage(null);
    setResult(null);

    try {
      const data = await verificationService.verifyById(idToVerify);
      setResult(data);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsVerifying(false);
    }
  };

  /**
   * Verify document integrity via POST /api/v1/verify/upload/
   */
  const handleVerifyByUpload = async (e) => {
    e.preventDefault();
    const idToVerify = credentialId.trim();

    if (!idToVerify) {
      setErrorMessage('Please enter the Credential ID associated with this document.');
      return;
    }

    if (!selectedFile) {
      setErrorMessage('Please upload the original document file (PDF/certificate) to check.');
      return;
    }

    setIsVerifying(true);
    setErrorMessage(null);
    setResult(null);

    try {
      const data = await verificationService.verifyByDocument(idToVerify, selectedFile);
      setResult(data);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsVerifying(false);
    }
  };

  /**
   * Graceful API error handling for rate limits, network drops, and server errors
   */
  const handleApiError = (err) => {
    const status = err.response?.status;
    const code = err.response?.data?.code;

    if (status === 429 || code === 'RATE_LIMITED') {
      setErrorMessage(
        'Verification rate limit exceeded. Please wait a moment before trying again to prevent automated abuse.'
      );
    } else if (status === 502 || code === 'BLOCKCHAIN_ERROR') {
      setErrorMessage(
        'The blockchain network is temporarily unreachable. Please try again in a few moments.'
      );
    } else if (err.response?.data?.detail) {
      setErrorMessage(err.response.data.detail);
    } else {
      setErrorMessage('Unable to reach the verification service. Please check your internet connection.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <Link to="/" className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30">
              E
            </div>
            <div>
              <span className="font-bold text-white text-base tracking-tight">Educhain</span>
              <span className="text-xs text-slate-400 block -mt-0.5">Verification Portal</span>
            </div>
          </Link>

          <div className="flex items-center space-x-3">
            <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-950/60 border border-emerald-800 text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              Public & Instant
            </div>

            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition"
              >
                Dashboard
              </Link>
            ) : (
              <Link
                to="/login"
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg shadow-md transition"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="flex-1 max-w-4xl w-full mx-auto p-6 md:p-8 space-y-8">
        {/* Hero Section */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-950/60 border border-indigo-800/80 text-indigo-300 text-xs font-medium">
            <span>🛡️</span>
            <span>Cryptographic Proof Engine</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
            Verify Academic Credentials
          </h1>
          <p className="text-sm sm:text-base text-slate-400 max-w-xl mx-auto">
            Check the authenticity and blockchain integrity of degrees, diplomas, and certifications.
            No account required.
          </p>
        </div>

        {/* Verification Card with Tabs */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
          {/* Tabs */}
          <div className="flex border-b border-slate-800 bg-slate-900/80">
            <button
              onClick={() => {
                setActiveTab('id');
                setErrorMessage(null);
              }}
              className={`flex-1 py-3.5 px-4 text-xs sm:text-sm font-semibold text-center transition border-b-2 flex items-center justify-center gap-2 ${
                activeTab === 'id'
                  ? 'border-indigo-500 text-indigo-300 bg-indigo-950/20'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
              }`}
            >
              <span>🔑</span>
              <span>Verify by Credential ID</span>
            </button>
            <button
              onClick={() => {
                setActiveTab('upload');
                setErrorMessage(null);
              }}
              className={`flex-1 py-3.5 px-4 text-xs sm:text-sm font-semibold text-center transition border-b-2 flex items-center justify-center gap-2 ${
                activeTab === 'upload'
                  ? 'border-indigo-500 text-indigo-300 bg-indigo-950/20'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
              }`}
            >
              <span>📄</span>
              <span>Upload Document (Tamper Check)</span>
            </button>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* Global Error Banner */}
            {errorMessage && (
              <div className="p-4 rounded-xl bg-red-950/60 border border-red-800/80 text-red-200 text-sm flex items-start gap-3">
                <svg className="w-5 h-5 flex-shrink-0 mt-0.5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>{errorMessage}</span>
              </div>
            )}

            {/* TAB 1: ID-Only Verification */}
            {activeTab === 'id' && (
              <form onSubmit={handleVerifyById} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Credential ID (UUID)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={credentialId}
                      onChange={handleIdChange}
                      placeholder="e.g. 8f6e389d-3523-416b-a151-223bb672357b"
                      className="w-full px-4 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 placeholder-slate-500 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    Enter the 36-character UUID issued by an approved institution.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isVerifying}
                  className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-950 text-white text-sm font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition flex items-center justify-center space-x-2"
                >
                  {isVerifying ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Verifying on Blockchain & Registry...</span>
                    </>
                  ) : (
                    <>
                      <span>🔍</span>
                      <span>Verify Credential</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {/* TAB 2: Document Upload & Tamper Detection */}
            {activeTab === 'upload' && (
              <form onSubmit={handleVerifyByUpload} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Credential ID (UUID)
                  </label>
                  <input
                    type="text"
                    value={credentialId}
                    onChange={handleIdChange}
                    placeholder="e.g. 8f6e389d-3523-416b-a151-223bb672357b"
                    className="w-full px-4 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 placeholder-slate-500 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Original Credential Document
                  </label>
                  <div
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    className={`relative border-2 border-dashed rounded-xl p-6 text-center transition cursor-pointer ${
                      dragActive
                        ? 'border-indigo-400 bg-indigo-950/30'
                        : selectedFile
                        ? 'border-emerald-500/60 bg-emerald-950/20'
                        : 'border-slate-700 bg-slate-800/40 hover:border-slate-600 hover:bg-slate-800/70'
                    }`}
                  >
                    <input
                      type="file"
                      id="doc-upload"
                      onChange={handleFileChange}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <span className="text-3xl">{selectedFile ? '📄' : '☁️'}</span>
                      {selectedFile ? (
                        <div>
                          <p className="text-sm font-semibold text-emerald-300">
                            {selectedFile.name}
                          </p>
                          <p className="text-xs text-slate-400">
                            {(selectedFile.size / 1024).toFixed(1)} KB — Ready to compute SHA-256 hash
                          </p>
                        </div>
                      ) : (
                        <div>
                          <p className="text-sm font-medium text-slate-200">
                            Drag & drop the credential file here, or{' '}
                            <span className="text-indigo-400 underline">browse</span>
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            Accepts PDF, image, or certificate files
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isVerifying}
                  className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-950 text-white text-sm font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition flex items-center justify-center space-x-2"
                >
                  {isVerifying ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Computing Hash & Checking Tampering...</span>
                    </>
                  ) : (
                    <>
                      <span>🔒</span>
                      <span>Check Document Integrity</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* RESULTS SECTION: 4 Distinct Visual Outcomes */}
        {result && (
          <div className="space-y-4 animate-fadeIn">
            {/* Warning Banner: Issuer Status Warning (even if overall result is VALID) */}
            {result.issuer_status_warning && (
              <div className="p-4 rounded-xl bg-amber-950/70 border border-amber-600/80 text-amber-200 shadow-lg flex items-start gap-3">
                <span className="text-xl flex-shrink-0">⚠️</span>
                <div>
                  <h4 className="text-sm font-bold text-amber-300 uppercase tracking-wider">
                    Issuer Status Notice
                  </h4>
                  <p className="text-xs sm:text-sm text-amber-200 mt-1">
                    {result.issuer_status_warning}
                  </p>
                </div>
              </div>
            )}

            {/* OUTCOME 1: VALID */}
            {result.result === 'VALID' && (
              <div className="bg-slate-900 border border-emerald-500/50 rounded-2xl p-6 sm:p-8 shadow-2xl shadow-emerald-950/40 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
                  <div className="flex items-center space-x-3.5">
                    <div className="w-12 h-12 rounded-xl bg-emerald-950 border border-emerald-500/50 flex items-center justify-center text-emerald-400 text-2xl shadow-inner">
                      ✓
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-emerald-950 border border-emerald-800 text-emerald-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                        Cryptographically Verified
                      </span>
                      <h2 className="text-2xl font-bold text-white mt-1">
                        Valid Academic Credential
                      </h2>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <span className="text-xs text-slate-400 block">Blockchain Verification</span>
                    <span className="text-xs font-semibold text-emerald-400">
                      Anchor Confirmed & Unaltered
                    </span>
                  </div>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  {result.title && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Credential Title</span>
                      <span className="text-white font-semibold mt-0.5 block">{result.title}</span>
                    </div>
                  )}

                  {result.credential_type && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Credential Type</span>
                      <span className="text-indigo-300 font-semibold mt-0.5 block">{result.credential_type}</span>
                    </div>
                  )}

                  {result.institution_name && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Issuing Institution</span>
                      <span className="text-white font-semibold mt-0.5 block">{result.institution_name}</span>
                    </div>
                  )}

                  {result.issue_date && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Date of Issuance</span>
                      <span className="text-white font-semibold mt-0.5 block">{result.issue_date}</span>
                    </div>
                  )}

                  {result.issuer_trust_tier !== undefined && result.issuer_trust_tier !== null && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Institution Trust Tier</span>
                      <span className="text-emerald-300 font-semibold mt-0.5 block">
                        Tier {result.issuer_trust_tier} Verified
                      </span>
                    </div>
                  )}

                  <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                    <span className="text-xs text-slate-400 uppercase tracking-wider block">Credential UUID</span>
                    <span className="font-mono text-xs text-slate-300 mt-0.5 block break-all">
                      {result.credential_id}
                    </span>
                  </div>
                </div>

                {/* If verified via Document Upload with Hash Match */}
                {result.hash_match !== undefined && (
                  <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-800/50 space-y-2">
                    <div className="flex items-center gap-2 text-emerald-300 font-semibold text-xs">
                      <span>✓</span>
                      <span>Document SHA-256 Hash Match Confirmed (Zero Tampering)</span>
                    </div>
                    {result.computed_hash && (
                      <p className="font-mono text-[11px] text-slate-400 break-all">
                        Cryptographic Hash: {result.computed_hash}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* OUTCOME 2: REVOKED */}
            {result.result === 'REVOKED' && (
              <div className="bg-slate-900 border border-amber-500/60 rounded-2xl p-6 sm:p-8 shadow-2xl shadow-amber-950/40 space-y-6">
                <div className="flex items-start space-x-3.5 border-b border-slate-800 pb-5">
                  <div className="w-12 h-12 rounded-xl bg-amber-950 border border-amber-600/60 flex items-center justify-center text-amber-400 text-2xl flex-shrink-0">
                    ⚠️
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-amber-950 border border-amber-800 text-amber-300">
                      Revocation Recorded
                    </span>
                    <h2 className="text-2xl font-bold text-white mt-1">
                      Credential Has Been Revoked
                    </h2>
                    <p className="text-sm text-amber-200/90 mt-1">
                      This credential was previously certified on the blockchain, but the issuing institution
                      has officially revoked it. It is no longer legally or academically valid.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  {result.title && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Originally Awarded As</span>
                      <span className="text-slate-300 font-semibold mt-0.5 block">{result.title}</span>
                    </div>
                  )}
                  {result.institution_name && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Issuing Institution</span>
                      <span className="text-slate-300 font-semibold mt-0.5 block">{result.institution_name}</span>
                    </div>
                  )}
                  {result.issue_date && (
                    <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                      <span className="text-xs text-slate-400 uppercase tracking-wider block">Original Issue Date</span>
                      <span className="text-slate-300 font-semibold mt-0.5 block">{result.issue_date}</span>
                    </div>
                  )}
                  <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800">
                    <span className="text-xs text-slate-400 uppercase tracking-wider block">Revocation Status</span>
                    <span className="text-red-400 font-semibold mt-0.5 block">REVOKED ON-CHAIN</span>
                  </div>
                </div>
              </div>
            )}

            {/* OUTCOME 3: INVALID (Document Tamper Detected) */}
            {result.result === 'INVALID' && (
              <div className="bg-slate-900 border border-red-500/60 rounded-2xl p-6 sm:p-8 shadow-2xl shadow-red-950/40 space-y-6">
                <div className="flex items-start space-x-3.5 border-b border-slate-800 pb-5">
                  <div className="w-12 h-12 rounded-xl bg-red-950 border border-red-600/60 flex items-center justify-center text-red-400 text-2xl flex-shrink-0">
                    ✕
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-red-950 border border-red-800 text-red-300">
                      Hash Mismatch • Tamper Detected
                    </span>
                    <h2 className="text-2xl font-bold text-white mt-1">
                      Document Integrity Check Failed
                    </h2>
                    <p className="text-sm text-red-200/90 mt-1">
                      The uploaded file has been modified after issuance or does not correspond to the authentic
                      degree registered under this credential ID. The cryptographic checksum does not match.
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-red-950/20 border border-red-800/40 space-y-3 text-xs font-mono">
                  <div>
                    <span className="text-slate-400 block uppercase tracking-wider text-[10px]">
                      Uploaded File SHA-256 (Computed):
                    </span>
                    <span className="text-red-300 break-all">{result.computed_hash || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block uppercase tracking-wider text-[10px]">
                      Official On-Chain Register (Stored):
                    </span>
                    <span className="text-emerald-400 break-all">{result.stored_hash || 'N/A'}</span>
                  </div>
                </div>

                <div className="text-xs text-slate-400 bg-slate-800/40 p-3.5 rounded-xl border border-slate-800">
                  ⚠️ <strong className="text-slate-200">Security Recommendation:</strong> Reject this document
                  submission. Advise the applicant to furnish an unaltered certified copy directly from the issuing
                  institution.
                </div>
              </div>
            )}

            {/* OUTCOME 4: NOT_FOUND */}
            {result.result === 'NOT_FOUND' && (
              <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
                <div className="flex items-start space-x-3.5 border-b border-slate-800 pb-5">
                  <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400 text-2xl flex-shrink-0">
                    ?
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-slate-800 border border-slate-700 text-slate-300">
                      Unregistered ID
                    </span>
                    <h2 className="text-2xl font-bold text-white mt-1">
                      Credential Not Found
                    </h2>
                    <p className="text-sm text-slate-400 mt-1">
                      No credential matching <code className="text-indigo-300 font-mono">{result.credential_id}</code> was
                      found in the database or on the blockchain smart contract registry.
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-slate-800/40 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-1.5">
                  <p className="font-semibold text-white">Possible Reasons:</p>
                  <ul className="list-disc list-inside space-y-1 text-slate-400">
                    <li>The Credential UUID was mistyped or truncated.</li>
                    <li>The credential has not yet been confirmed on the blockchain.</li>
                    <li>The certificate reference number is fabricated.</li>
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 bg-slate-900/40 py-6 px-6 text-center text-xs text-slate-500">
        <p>
          Educhain Cryptographic Verification Network • Powered by Ethereum-compatible Smart Contracts
        </p>
      </footer>
    </div>
  );
};

export default VerifyCredential;

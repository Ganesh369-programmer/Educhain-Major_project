import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import institutionService from '../services/institutionService';
import credentialService from '../services/credentialService';
import IssueCredentialModal from '../components/IssueCredentialModal';
import RevokeCredentialModal from '../components/RevokeCredentialModal';

/**
 * =============================================================================
 * UX & SECURITY ARCHITECTURE DECISION — FRAUD PREVENTION IN UI
 * =============================================================================
 *
 * WHY THE 'PENDING' STATE DELIBERATELY HIDES THE ISSUANCE BUTTON
 * (RATHER THAN SHOWING IT DISABLED OR GRAYED OUT):
 *
 * In high-security systems like academic credential issuance, unauthorized or
 * unverified entities must NEVER see actionable or disabled issuance controls.
 *
 * 1. Social Engineering & Fraud Prevention:
 *    A disabled or grayed-out "Issue Credential" button visually suggests to the
 *    user that the capability exists and is merely temporarily paused or locked
 *    behind a client-side flag. Malicious actors frequently inspect the DOM, remove
 *    the `disabled` attribute, and attempt to manipulate form submissions.
 *    Furthermore, bad actors could capture screenshots of a dashboard with a
 *    visible "Issue Credential" button to falsely persuade prospective students
 *    or employers that they are "almost certified" or possess official issuance
 *    rights on the blockchain platform.
 *
 * 2. Clear Boundary of Cryptographic Trust:
 *    On-chain credential issuance is only possible after a Platform Admin reviews
 *    legal accreditation and calls `approveIssuer()` on the smart contract to
 *    whitelist the institution's wallet. Before approval, the institution is
 *    conceptually non-existent in the trust registry. Hiding the issuance UI
 *    reflects reality: the capability is not yet unlocked for this entity.
 *
 * 3. Eliminating User Confusion:
 *    A grayed-out button without context causes immediate support inquiries
 *    ("Why is my button disabled? Is my browser broken?"). Hiding it entirely and
 *    replacing it with an explicit, informative "Under Review" banner provides a
 *    calm, transparent explanation of what administrative checks are underway.
 * =============================================================================
 */

const TRUST_TIER_CONFIG = {
  1: {
    label: 'Tier 1 — Standard Accredited',
    badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-700',
    dotClass: 'bg-emerald-400',
    description: 'Verified educational institution authorized for standard academic credential issuance.',
  },
  2: {
    label: 'Tier 2 — State / National University',
    badgeClass: 'bg-blue-950/80 text-blue-300 border-blue-700',
    dotClass: 'bg-blue-400',
    description: 'Recognized state or central university with elevated on-chain reputation.',
  },
  3: {
    label: 'Tier 3 — Premier Autonomous Institute',
    badgeClass: 'bg-purple-950/80 text-purple-300 border-purple-700',
    dotClass: 'bg-purple-400',
    description: 'Premier tier institution with highest verification status and priority on-chain anchors.',
  },
};

const STATUS_CONFIG = {
  PENDING: {
    badge: 'Under Review',
    badgeClass: 'bg-amber-950/70 text-amber-300 border-amber-700',
    dotClass: 'bg-amber-400 animate-pulse',
    icon: '⏳',
  },
  APPROVED: {
    badge: 'Approved & Whitelisted',
    badgeClass: 'bg-emerald-950/70 text-emerald-300 border-emerald-700',
    dotClass: 'bg-emerald-400',
    icon: '✅',
  },
  REJECTED: {
    badge: 'Application Rejected',
    badgeClass: 'bg-red-950/70 text-red-300 border-red-700',
    dotClass: 'bg-red-400',
    icon: '❌',
  },
};

const CREDENTIAL_STATUS_BADGES = {
  ACTIVE: {
    label: 'Active',
    badgeClass: 'bg-emerald-950/70 text-emerald-300 border-emerald-700',
    dotClass: 'bg-emerald-400',
  },
  REVOKED: {
    label: 'Revoked',
    badgeClass: 'bg-red-950/70 text-red-300 border-red-700',
    dotClass: 'bg-red-400',
  },
  PENDING: {
    label: 'Pending',
    badgeClass: 'bg-amber-950/70 text-amber-300 border-amber-700',
    dotClass: 'bg-amber-400 animate-pulse',
  },
};

const InstitutionDashboard = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser, role, logout } = useAuth();

  const [institution, setInstitution] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [isCheckingStatusBeforeOpen, setIsCheckingStatusBeforeOpen] = useState(false);
  const [statusWarning, setStatusWarning] = useState(null);

  // Credentials list states (for APPROVED state)
  const [credentials, setCredentials] = useState([]);
  const [isLoadingCredentials, setIsLoadingCredentials] = useState(false);
  const [credentialsError, setCredentialsError] = useState(null);
  const [revokingCredential, setRevokingCredential] = useState(null);

  const fetchIssuedCredentials = useCallback(async () => {
    setIsLoadingCredentials(true);
    setCredentialsError(null);
    try {
      const data = await credentialService.list();
      setCredentials(Array.isArray(data) ? data : data.results || []);
    } catch (err) {
      setCredentialsError(
        err.response?.data?.detail || 'Failed to load issued credentials.'
      );
    } finally {
      setIsLoadingCredentials(false);
    }
  }, []);

  const handleRevokeSuccess = (credentialId, txHash, reason) => {
    setCredentials((prev) =>
      prev.map((c) =>
        c.id === credentialId
          ? {
              ...c,
              status: 'REVOKED',
              revoked_at: new Date().toISOString(),
              revocation_reason: reason,
              tx_hash: txHash,
            }
          : c
      )
    );
  };

  /**
   * DEFENSIVE SECURITY RE-VERIFICATION:
   * Re-checks approval status with backend before opening the modal.
   * If status changed mid-session (e.g. revoked or suspended by admin),
   * the modal is blocked and does not open.
   */
  const handleOpenIssueModal = async () => {
    setIsCheckingStatusBeforeOpen(true);
    setStatusWarning(null);

    try {
      const freshData = await institutionService.getMyInstitution();
      if (!freshData || freshData.status !== 'APPROVED') {
        setInstitution(freshData);
        setStatusWarning(
          `Cannot issue credentials: Your institution status is currently "${
            freshData?.status || 'UNKNOWN'
          }". Only APPROVED institutions with whitelisted wallets can issue credentials.`
        );
        return;
      }

      setInstitution(freshData);
      setShowIssueModal(true);
    } catch {
      setStatusWarning(
        'Could not verify current approval status with the server. Please check your network connection.'
      );
    } finally {
      setIsCheckingStatusBeforeOpen(false);
    }
  };

  // Success message passed from registration page navigation state
  const registrationSuccessMessage = location.state?.message;

  const fetchInstitution = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setIsRefreshing(true);
    setError(null);

    try {
      const data = await institutionService.getMyInstitution();

      // If this ISSUER user has NOT registered an institution yet,
      // redirect them immediately to the registration page.
      if (!data) {
        navigate('/institutions/register', { replace: true });
        return;
      }

      setInstitution(data);
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          'Failed to load institution details. Please check your network connection.'
      );
    } finally {
      setIsLoading(false);
      if (isManualRefresh) setIsRefreshing(false);
    }
  }, [navigate]);

  useEffect(() => {
    fetchInstitution();
  }, [fetchInstitution]);

  useEffect(() => {
    if (institution?.status === 'APPROVED') {
      fetchIssuedCredentials();
    }
  }, [institution?.status, fetchIssuedCredentials]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Loading institution dashboard...</p>
        </div>
      </div>
    );
  }

  if (error && !institution) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-red-900/60 rounded-2xl p-8 shadow-2xl text-center space-y-6">
          <div className="w-14 h-14 bg-red-950/60 border border-red-800 rounded-2xl flex items-center justify-center mx-auto text-red-400 text-2xl">
            ⚠️
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Dashboard Error</h1>
            <p className="text-sm text-slate-400 mt-2">{error}</p>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => fetchInstitution(true)}
              className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition"
            >
              Retry
            </button>
            <Link
              to="/dashboard"
              className="flex-1 py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg border border-slate-700 transition"
            >
              User Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const status = institution?.status || 'PENDING';
  const statusInfo = STATUS_CONFIG[status] || STATUS_CONFIG.PENDING;
  const trustTier = institution?.trust_tier;
  const tierConfig = trustTier ? TRUST_TIER_CONFIG[trustTier] : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Link to="/dashboard" className="flex items-center space-x-3 group">
              <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30 group-hover:bg-indigo-500 transition">
                E
              </div>
              <div>
                <span className="font-bold text-white text-base tracking-tight">Educhain</span>
                <span className="text-xs text-slate-400 block -mt-0.5">Institution Portal</span>
              </div>
            </Link>
          </div>

          <div className="flex items-center space-x-4">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-indigo-950/60 border-indigo-800 text-indigo-300">
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse"></span>
              <span>{role || currentUser?.role || 'ISSUER'}</span>
            </div>

            <button
              onClick={() => fetchInstitution(true)}
              disabled={isRefreshing}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg border border-slate-700 transition flex items-center space-x-1.5"
              title="Refresh status from backend"
            >
              <span className={`inline-block ${isRefreshing ? 'animate-spin' : ''}`}>🔄</span>
              <span className="hidden md:inline">Refresh Status</span>
            </button>

            <button
              onClick={logout}
              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 hover:text-white text-slate-300 text-xs font-semibold rounded-lg border border-slate-700 transition"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-6 md:p-8 space-y-6">
        {/* Status Verification Warning Alert */}
        {statusWarning && (
          <div className="p-4 rounded-2xl bg-amber-950/70 border border-amber-800 text-amber-200 text-sm flex items-start gap-3 shadow-lg">
            <span className="text-xl">⚠️</span>
            <div>
              <p className="font-semibold text-amber-300">Issuance Access Alert</p>
              <p className="text-xs text-amber-200/90 mt-0.5">{statusWarning}</p>
            </div>
          </div>
        )}

        {/* Fresh Registration Confirmation Notice */}
        {registrationSuccessMessage && (
          <div className="p-4 rounded-2xl bg-emerald-950/50 border border-emerald-800 text-emerald-200 text-sm flex items-start gap-3 shadow-lg">
            <span className="text-xl">🎉</span>
            <div>
              <p className="font-semibold text-emerald-300">Registration Received</p>
              <p className="text-xs text-emerald-200/90 mt-0.5">{registrationSuccessMessage}</p>
            </div>
          </div>
        )}

        {/* Header Institution Banner */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                  {institution?.institution_type?.replace(/_/g, ' ') || 'Institution'}
                </span>
                <span className="text-slate-600">•</span>
                <span className="text-xs font-mono text-slate-400">
                  ID: {institution?.id?.slice(0, 8)}...
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {institution?.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400">
                Official Domain: <span className="font-mono text-indigo-300">{institution?.official_email_domain}</span>
                {institution?.official_website && (
                  <>
                    {' '}|{' '}
                    <a
                      href={institution.official_website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-indigo-400 hover:underline inline-flex items-center gap-1"
                    >
                      <span>Website</span>
                      <span>↗</span>
                    </a>
                  </>
                )}
              </p>
            </div>

            {/* Status and Action Header */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border ${statusInfo.badgeClass} shadow-md`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${statusInfo.dotClass}`}></span>
                <span>{statusInfo.icon}</span>
                <span>{statusInfo.badge}</span>
              </div>

              {/*
                * FRAUD PREVENTION ACTION CONTROLS:
                * Only in the APPROVED state is the "Issue Credential" button rendered.
                * In PENDING or REJECTED states, the button is COMPLETELY OMITTED from the DOM.
                * Mid-session status is re-verified dynamically prior to opening the modal.
                */}
              {status === 'APPROVED' && (
                <button
                  id="issue-credential-btn"
                  onClick={handleOpenIssueModal}
                  disabled={isCheckingStatusBeforeOpen}
                  className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-indigo-500/25 transition duration-150 flex items-center space-x-2"
                >
                  {isCheckingStatusBeforeOpen ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <span>📜</span>
                      <span>Issue Credential</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* =====================================================================
         * STATUS-SPECIFIC PROMINENT BANNERS & FRAUD PREVENTION NOTICES
         * ===================================================================== */}

        {/* 1. PENDING STATE: FRAUD-PREVENTION UI */}
        {status === 'PENDING' && (
          <div className="bg-amber-950/30 border border-amber-800/80 rounded-2xl p-6 sm:p-8 shadow-xl space-y-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-900/50 border border-amber-700/60 flex items-center justify-center text-amber-300 text-2xl shrink-0">
                ⏳
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-amber-200">
                    Your institution is under review by Platform Administrators
                  </h2>
                  <span className="text-xs px-2.5 py-0.5 bg-amber-900/60 border border-amber-700 text-amber-300 rounded-full font-mono">
                    PENDING REVIEW
                  </span>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Your application has been received and is currently being audited against regulatory
                  accreditation databases. A platform administrator will verify your legal registration
                  number and proof documents before authorizing your wallet on the blockchain.
                </p>
              </div>
            </div>

            {/* Explicit Notice that Credential Issuance is NOT Available */}
            <div className="mt-4 p-4 rounded-xl bg-slate-900/90 border border-amber-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center space-x-3">
                <span className="text-lg">🔒</span>
                <div>
                  <span className="font-semibold text-amber-300 block">
                    Credential Issuance Is Temporarily Locked
                  </span>
                  <span className="text-slate-400">
                    To prevent fraudulent certificate issuance, the blockchain signing controls and
                    "Issue Credential" actions are strictly disabled until administrative approval.
                  </span>
                </div>
              </div>
              <div className="text-slate-400 text-right shrink-0">
                Estimated review time: <span className="text-white font-medium">1–2 business days</span>
              </div>
            </div>
          </div>
        )}

        {/* 2. APPROVED STATE: TRUST TIER & ACTIVE WHITELIST */}
        {status === 'APPROVED' && (
          <div className="bg-emerald-950/20 border border-emerald-800/80 rounded-2xl p-6 sm:p-8 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-emerald-900/50 border border-emerald-700/60 flex items-center justify-center text-emerald-300 text-2xl shrink-0">
                  🎓
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-white">
                      Institution Verified & On-Chain Whitelisted
                    </h2>
                    {tierConfig && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-semibold border ${tierConfig.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${tierConfig.dotClass}`}></span>
                        {tierConfig.label}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {tierConfig?.description ||
                      'Your institution is approved to issue cryptographic academic credentials on Educhain.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                <Link
                  to="/institution/templates"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition flex items-center space-x-1.5"
                >
                  <span>🖼️</span>
                  <span>Certificate Templates</span>
                </Link>
                <Link
                  to="/institution/bulk-issue"
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl shadow-lg shadow-purple-600/25 transition flex items-center space-x-1.5"
                >
                  <span>📊</span>
                  <span>Bulk Issue</span>
                </Link>
                <button
                  onClick={handleOpenIssueModal}
                  disabled={isCheckingStatusBeforeOpen}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold rounded-xl shadow-lg shadow-emerald-600/30 transition flex items-center space-x-1.5"
                >
                  <span>➕</span>
                  <span>Issue New Credential</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
         * ISSUED CREDENTIALS SECTION (APPROVED ISSUERS ONLY)
         * ===================================================================== */}
        {status === 'APPROVED' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden space-y-4 p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
              <div>
                <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
                  <span>📜</span>
                  <span>Issued Credentials</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                    {credentials.length}
                  </span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tamper-proof academic records issued and anchored on-chain by your institution.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={fetchIssuedCredentials}
                  disabled={isLoadingCredentials}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg border border-slate-700 transition flex items-center gap-1.5"
                >
                  <span className={isLoadingCredentials ? 'animate-spin' : ''}>↻</span>
                  <span>Refresh</span>
                </button>
                <button
                  onClick={handleOpenIssueModal}
                  disabled={isCheckingStatusBeforeOpen}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg shadow-md transition flex items-center gap-1.5"
                >
                  <span>➕</span>
                  <span>Issue New</span>
                </button>
              </div>
            </div>

            {/* Error state */}
            {credentialsError && (
              <div className="p-3.5 rounded-xl bg-red-950/50 border border-red-800 text-red-200 text-xs flex items-center justify-between">
                <span>{credentialsError}</span>
                <button
                  onClick={fetchIssuedCredentials}
                  className="underline hover:text-white"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Loading state */}
            {isLoadingCredentials && credentials.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                <p className="text-xs text-slate-400">Loading issued credentials from registry...</p>
              </div>
            ) : credentials.length === 0 ? (
              /* Empty state */
              <div className="py-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-2xl mx-auto text-slate-400">
                  📜
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-white">No credentials issued yet</h3>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    Issue your first blockchain-anchored degree or certificate to an enrolled student.
                  </p>
                </div>
                <button
                  onClick={handleOpenIssueModal}
                  className="mt-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl shadow-lg transition"
                >
                  Issue First Credential
                </button>
              </div>
            ) : (
              /* Credentials Table */
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="pb-3 pr-4">Credential Title</th>
                      <th className="pb-3 px-4">Student</th>
                      <th className="pb-3 px-4">Type</th>
                      <th className="pb-3 px-4">Issue Date</th>
                      <th className="pb-3 px-4">Status</th>
                      <th className="pb-3 pl-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {credentials.map((cred) => {
                      const badgeCfg =
                        CREDENTIAL_STATUS_BADGES[cred.status] ||
                        CREDENTIAL_STATUS_BADGES.PENDING;
                      const studentDisplay =
                        cred.student_name ||
                        cred.student_email ||
                        cred.student ||
                        'Student';

                      return (
                        <tr
                          key={cred.id}
                          className="hover:bg-slate-800/30 transition duration-150"
                        >
                          {/* Title + UUID */}
                          <td className="py-3.5 pr-4">
                            <span className="font-semibold text-white block">
                              {cred.title}
                            </span>
                            <span
                              className="font-mono text-[11px] text-slate-500 block truncate max-w-[200px]"
                              title={cred.id}
                            >
                              {cred.id}
                            </span>
                          </td>

                          {/* Student */}
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-300">
                            {studentDisplay}
                          </td>

                          {/* Type */}
                          <td className="py-3.5 px-4">
                            <span className="inline-block px-2 py-0.5 rounded text-[11px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                              {cred.credential_type}
                            </span>
                          </td>

                          {/* Issue Date */}
                          <td className="py-3.5 px-4 text-slate-400 text-xs">
                            {cred.issue_date || 'N/A'}
                          </td>

                          {/* Status Badge */}
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badgeCfg.badgeClass}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${badgeCfg.dotClass}`}
                              ></span>
                              <span>{badgeCfg.label}</span>
                            </span>
                          </td>

                          {/* Action (Revoke button ONLY on ACTIVE rows) */}
                          <td className="py-3.5 pl-4 text-right">
                            {cred.status === 'ACTIVE' ? (
                              <button
                                onClick={() => setRevokingCredential(cred)}
                                className="px-3 py-1 bg-red-950/60 hover:bg-red-900 border border-red-800/80 text-red-300 hover:text-white text-xs font-semibold rounded-lg transition"
                                title="Permanently revoke this credential on-chain"
                              >
                                Revoke
                              </button>
                            ) : cred.status === 'REVOKED' ? (
                              <span className="text-[11px] text-slate-500 italic">
                                Revoked
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                —
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 3. REJECTED STATE: REJECTION REASON */}
        {status === 'REJECTED' && (
          <div className="bg-red-950/30 border border-red-800/80 rounded-2xl p-6 sm:p-8 shadow-xl space-y-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-red-900/50 border border-red-700/60 flex items-center justify-center text-red-300 text-2xl shrink-0">
                ⚠️
              </div>
              <div className="space-y-2">
                <h2 className="text-lg font-bold text-red-200">
                  Institution Registration Rejected
                </h2>
                <p className="text-sm text-slate-300">
                  During administrative review, your application was reviewed and could not be verified.
                </p>

                {/* Prominently Show Rejection Reason */}
                <div className="mt-3 p-4 rounded-xl bg-slate-900/90 border border-red-900 text-xs space-y-1">
                  <span className="font-semibold text-red-400 block uppercase tracking-wider text-[11px]">
                    Administrative Rejection Reason:
                  </span>
                  <p className="text-slate-200 font-mono leading-relaxed">
                    {institution?.rejection_reason || 'No specific rejection details provided by admin.'}
                  </p>
                </div>

                <p className="text-xs text-slate-400 pt-1">
                  If you believe this is an error or would like to submit corrected accreditation documents,
                  please contact Educhain platform support at <span className="text-indigo-300 underline">support@educhain.local</span>.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
         * INSTITUTION DETAILS & METADATA GRID
         * ===================================================================== */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Institutional Accreditation Details */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <span>🏛️</span>
              <span>Accreditation & Registry</span>
            </h2>
            <div className="space-y-3 text-xs sm:text-sm">
              <div className="flex justify-between py-2 border-b border-slate-800/70">
                <span className="text-slate-400">Legal Name:</span>
                <span className="font-medium text-slate-200 text-right">{institution?.name}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-800/70">
                <span className="text-slate-400">Type:</span>
                <span className="font-mono text-slate-200">{institution?.institution_type}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-800/70">
                <span className="text-slate-400">Registration Number:</span>
                <span className="font-mono text-indigo-300 font-semibold">{institution?.registration_number}</span>
              </div>
              {institution?.gst_number && (
                <div className="flex justify-between py-2 border-b border-slate-800/70">
                  <span className="text-slate-400">GST / Tax ID:</span>
                  <span className="font-mono text-slate-300">{institution.gst_number}</span>
                </div>
              )}
              <div className="flex justify-between py-2 border-b border-slate-800/70">
                <span className="text-slate-400">Proof Document:</span>
                <span className="text-indigo-400 font-mono text-xs truncate max-w-[200px]">
                  {institution?.proof_document ? (
                    <a
                      href={institution.proof_document}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline flex items-center gap-1"
                    >
                      <span>View Uploaded File</span>
                      <span>↗</span>
                    </a>
                  ) : (
                    'Submitted'
                  )}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-400">Submitted On:</span>
                <span className="text-slate-300">
                  {institution?.created_at ? new Date(institution.created_at).toLocaleString() : 'N/A'}
                </span>
              </div>
            </div>
          </div>

          {/* Blockchain & Security Details */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <span>⛓️</span>
              <span>Blockchain Wallet & Verification</span>
            </h2>
            <div className="space-y-3 text-xs sm:text-sm">
              <div className="flex flex-col py-2 border-b border-slate-800/70 space-y-1">
                <span className="text-slate-400">Active Signing Wallet:</span>
                <div className="flex items-center justify-between bg-slate-950 px-3 py-2 rounded-lg border border-slate-800">
                  <span className="font-mono text-xs text-indigo-300 break-all select-all">
                    {institution?.wallet_address || 'Pending on-chain allocation'}
                  </span>
                </div>
              </div>

              {institution?.registered_wallet_address && (
                <div className="flex flex-col py-2 border-b border-slate-800/70 space-y-1">
                  <span className="text-slate-400">Registered Self-Reported Wallet:</span>
                  <div className="bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">
                    <span className="font-mono text-xs text-slate-400 break-all select-all">
                      {institution.registered_wallet_address}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex justify-between py-2 border-b border-slate-800/70">
                <span className="text-slate-400">Trust Tier:</span>
                <span className="font-medium text-slate-200">
                  {institution?.trust_tier ? `Tier ${institution.trust_tier}` : 'Unassigned (Pending)'}
                </span>
              </div>

              <div className="flex justify-between py-2">
                <span className="text-slate-400">Reviewed Status:</span>
                <span className="text-slate-300">
                  {institution?.reviewed_at
                    ? `Reviewed on ${new Date(institution.reviewed_at).toLocaleDateString()}`
                    : 'Pending platform administrator audit'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Real Blockchain Issue Credential Modal */}
      <IssueCredentialModal
        isOpen={showIssueModal}
        onClose={() => {
          setShowIssueModal(false);
          fetchIssuedCredentials();
        }}
        institution={institution}
      />

      {/* Real Blockchain Revoke Credential Modal */}
      <RevokeCredentialModal
        isOpen={Boolean(revokingCredential)}
        credential={revokingCredential}
        onClose={() => setRevokingCredential(null)}
        onSuccess={handleRevokeSuccess}
      />
    </div>
  );
};

export default InstitutionDashboard;

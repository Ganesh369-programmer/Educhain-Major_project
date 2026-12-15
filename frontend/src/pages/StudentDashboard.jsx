import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import authService from '../services/authService';
import studentService from '../services/studentService';
import ShareCredentialModal from '../components/ShareCredentialModal';

/**
 * =============================================================================
 * AUDITABILITY & TRANSPARENCY ARCHITECTURE NOTE
 * =============================================================================
 *
 * WHY REVOKED CREDENTIALS REMAIN VISIBLE TO THE STUDENT (NEVER HIDDEN):
 *
 * In traditional centralized platforms, databases often soft-delete or hide
 * revoked or canceled records. In a blockchain-anchored credential platform,
 * revoked credentials MUST remain fully visible in the student's dashboard:
 *
 * 1. Cryptographic Ledger Immutability:
 *    The blockchain is an append-only ledger. Once an institution mints a
 *    credential, its cryptographic hash and metadata are permanently recorded
 *    on-chain. Revocation is a state transition recorded on-chain, not a deletion.
 *    If the student portal hid revoked credentials, the student's view would
 *    diverge from the cryptographic truth that third-party verifiers, employers,
 *    and background check services see on /verify.
 *
 * 2. Academic Due Process & Audit Rights:
 *    Students have a fundamental right to know when, why, and under what
 *    authority a certificate or degree was revoked. Displaying the credential
 *    with a clear REVOKED status badge, the administrative revocation reason,
 *    and the timestamp gives the student the necessary audit trail to contest
 *    clerical errors or unfair administrative actions with their university.
 *
 * 3. Prevention of Fraud & Silent Erasure:
 *    Hiding revoked credentials could allow rogue actors or institutions to
 *    quietly issue and revoke credentials without a trace in the recipient's UI.
 *    Maintaining complete chronological transparency guarantees mutual
 *    accountability between the institution, the student, and the public.
 * =============================================================================
 */

const STATUS_BADGES = {
  ACTIVE: {
    label: 'Verified & Active',
    badgeClass: 'bg-emerald-950/70 border-emerald-700 text-emerald-300',
    dotClass: 'bg-emerald-400',
    icon: '✅',
  },
  REVOKED: {
    label: 'Revoked by Issuer',
    badgeClass: 'bg-red-950/70 border-red-700 text-red-300',
    dotClass: 'bg-red-400',
    icon: '🚫',
  },
  PENDING: {
    label: 'Processing On-Chain',
    badgeClass: 'bg-amber-950/70 border-amber-700 text-amber-300',
    dotClass: 'bg-amber-400 animate-pulse',
    icon: '⏳',
  },
};

const StudentDashboard = () => {
  const { currentUser, role, logout } = useAuth();

  const [credentials, setCredentials] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  // shareTarget holds the credential currently being shared (null = modal closed)
  const [shareTarget, setShareTarget] = useState(null);

  // Public Career Profile opt-in state (Phase 13)
  const [studentProfile, setStudentProfile] = useState(null);
  const [isTogglingPublic, setIsTogglingPublic] = useState(false);
  const [profileError, setProfileError] = useState(null);
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);

  // Email verification & unclaimed credential claim state (Phase B3)
  // Kept strictly in React state (never localStorage).
  const [emailVerified, setEmailVerified] = useState(
    typeof currentUser?.email_verified === 'boolean' ? currentUser.email_verified : true
  );
  const [verificationCode, setVerificationCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [verifyError, setVerifyError] = useState(null);
  const [claimSuccessMsg, setClaimSuccessMsg] = useState(null);
  const [claimableCount, setClaimableCount] = useState(0);
  const [claiming, setClaiming] = useState(false);

  // 1-second countdown timer for the 60s resend cooldown
  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setTimeout(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  const refreshVerificationAndClaimable = useCallback(async () => {
    try {
      const me = await authService.getCurrentUser();
      const verified = Boolean(me?.email_verified);
      setEmailVerified(verified);
      if (verified) {
        const count = await studentService.getClaimableCount();
        setClaimableCount(count);
      } else {
        setClaimableCount(0);
      }
    } catch {
      // Non-fatal; dashboard still renders credentials
    }
  }, []);

  useEffect(() => {
    refreshVerificationAndClaimable();
  }, [refreshVerificationAndClaimable]);

  const mapVerifyError = (err, fallback) => {
    const httpStatus = err.response?.status;
    const code = err.response?.data?.code;
    const detail = err.response?.data?.detail;
    if (httpStatus === 429 || code === 'RATE_LIMITED') {
      return detail || 'Too many requests. Please wait before trying again.';
    }
    if (code === 'CODE_EXPIRED') {
      return 'That code has expired. Please request a new code.';
    }
    if (code === 'CODE_LOCKED') {
      return 'Too many wrong attempts — this code is locked. Please request a new code.';
    }
    if (code === 'INVALID_CODE') {
      return 'Incorrect verification code. Please check the 6-digit code and try again.';
    }
    if (code === 'NO_ACTIVE_CODE') {
      return 'No active verification code found. Click "Send code" first.';
    }
    return detail || fallback;
  };

  const handleSendCode = async () => {
    if (sendingCode || cooldownSeconds > 0) return;
    setSendingCode(true);
    setVerifyError(null);
    setClaimSuccessMsg(null);
    try {
      const data = await studentService.sendEmailVerificationCode();
      if (data?.already_verified) {
        setEmailVerified(true);
        await refreshVerificationAndClaimable();
      } else {
        setCodeSent(true);
        setCooldownSeconds(data?.cooldown_seconds || 60);
      }
    } catch (err) {
      if (err.response?.data?.retry_after) {
        setCooldownSeconds(err.response.data.retry_after);
      }
      setVerifyError(mapVerifyError(err, 'Could not send verification code.'));
    } finally {
      setSendingCode(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    const trimmed = verificationCode.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setVerifyError('Please enter the 6-digit code from your email.');
      return;
    }
    setVerifyingCode(true);
    setVerifyError(null);
    setClaimSuccessMsg(null);
    try {
      const res = await studentService.verifyEmailCode(trimmed);
      const count = res?.claimed_count ?? 0;
      setEmailVerified(true);
      setVerificationCode('');
      setCodeSent(false);
      setClaimSuccessMsg(
        `Done! ${count} certificate(s) added to your account.`
      );
      setClaimableCount(0);
      await fetchCredentials(true);
    } catch (err) {
      setVerifyError(mapVerifyError(err, 'Failed to verify code.'));
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleManualClaim = async () => {
    if (claiming) return;
    setClaiming(true);
    setVerifyError(null);
    setClaimSuccessMsg(null);
    try {
      const res = await studentService.claimCredentials();
      const count = res?.claimed_count ?? 0;
      setClaimSuccessMsg(
        `Done! ${count} certificate(s) added to your account.`
      );
      setClaimableCount(0);
      await fetchCredentials(true);
    } catch (err) {
      setVerifyError(mapVerifyError(err, 'Failed to claim certificates.'));
    } finally {
      setClaiming(false);
    }
  };

  const fetchStudentProfile = useCallback(async () => {
    try {
      const prof = await studentService.getProfile();
      setStudentProfile(prof);
    } catch {
      // Non-fatal; dashboard still renders credentials
    }
  }, []);

  const handleTogglePublicProfile = async () => {
    if (!studentProfile || isTogglingPublic) return;
    setIsTogglingPublic(true);
    setProfileError(null);
    try {
      const updated = await studentService.updateProfile({
        public_profile_enabled: !studentProfile.public_profile_enabled,
      });
      setStudentProfile(updated);
    } catch (err) {
      setProfileError(
        err.response?.data?.detail || 'Failed to update public profile setting.'
      );
    } finally {
      setIsTogglingPublic(false);
    }
  };

  const copyPublicProfileLink = () => {
    if (!studentProfile?.id) return;
    const url = `${window.location.origin}/profile/${studentProfile.id}`;
    navigator.clipboard.writeText(url);
    setCopiedPublicLink(true);
    setTimeout(() => setCopiedPublicLink(false), 2500);
  };

  const fetchCredentials = useCallback(async (isManual = false) => {
    if (isManual) setIsRefreshing(true);
    setError(null);

    try {
      const data = await studentService.getCredentials();
      setCredentials(data || []);
      // If there is at least one credential, expand the first by default
      if (data && data.length > 0 && !expandedId) {
        setExpandedId(data[0].id);
      }
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          'Failed to load academic credentials. Please check your network connection.'
      );
    } finally {
      setIsLoading(false);
      if (isManual) setIsRefreshing(false);
    }
  }, [expandedId]);

  useEffect(() => {
    fetchCredentials();
    fetchStudentProfile();
  }, [fetchCredentials, fetchStudentProfile]);

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const copyToClipboard = (text, credId) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(credId);
    setTimeout(() => setCopiedId(null), 2500);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Loading your academic records...</p>
        </div>
      </div>
    );
  }

  const activeCount = credentials.filter((c) => c.status === 'ACTIVE').length;
  const revokedCount = credentials.filter((c) => c.status === 'REVOKED').length;
  const pendingCount = credentials.filter((c) => c.status === 'PENDING').length;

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
                <span className="text-xs text-slate-400 block -mt-0.5">Student Credentials</span>
              </div>
            </Link>
          </div>

          <div className="flex items-center space-x-4">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-emerald-950/60 border-emerald-800 text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>{role || currentUser?.role || 'STUDENT'}</span>
            </div>

            <Link
              to="/verify"
              className="hidden md:inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg border border-slate-700 transition"
            >
              <span>🔍 Public Verify</span>
            </Link>

            <button
              onClick={() => fetchCredentials(true)}
              disabled={isRefreshing}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg border border-slate-700 transition flex items-center space-x-1.5"
              title="Refresh credentials list"
            >
              <span className={`inline-block ${isRefreshing ? 'animate-spin' : ''}`}>🔄</span>
              <span className="hidden sm:inline">Refresh</span>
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
        {/* Banner with Student Info */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Student Credential Portfolio
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                My Academic Records
              </h1>
              <p className="text-xs sm:text-sm text-slate-400">
                Logged in as <span className="font-mono text-emerald-300">{currentUser?.email}</span>.
                These credentials are cryptographically anchored to the blockchain and owned by you.
              </p>
            </div>

            {/* Quick Stats Pill */}
            <div className="flex items-center gap-3 bg-slate-950/80 border border-slate-800 p-3 rounded-xl shrink-0">
              <div className="text-center px-2">
                <span className="text-lg font-bold text-white block">{credentials.length}</span>
                <span className="text-[10px] uppercase font-semibold text-slate-400">Total</span>
              </div>
              <div className="h-8 w-px bg-slate-800"></div>
              <div className="text-center px-2">
                <span className="text-lg font-bold text-emerald-400 block">{activeCount}</span>
                <span className="text-[10px] uppercase font-semibold text-slate-400">Active</span>
              </div>
              {revokedCount > 0 && (
                <>
                  <div className="h-8 w-px bg-slate-800"></div>
                  <div className="text-center px-2">
                    <span className="text-lg font-bold text-red-400 block">{revokedCount}</span>
                    <span className="text-[10px] uppercase font-semibold text-slate-400">Revoked</span>
                  </div>
                </>
              )}
              {pendingCount > 0 && (
                <>
                  <div className="h-8 w-px bg-slate-800"></div>
                  <div className="text-center px-2">
                    <span className="text-lg font-bold text-amber-400 block">{pendingCount}</span>
                    <span className="text-[10px] uppercase font-semibold text-slate-400">Pending</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Email Verification & Claim Banner (Phase B3) */}
        {claimSuccessMsg && (
          <div className="bg-emerald-950/60 border border-emerald-700/80 rounded-2xl p-4 text-sm text-emerald-200 flex items-center justify-between gap-4">
            <span>✅ {claimSuccessMsg}</span>
            <button
              type="button"
              onClick={() => setClaimSuccessMsg(null)}
              className="text-xs text-emerald-300 hover:text-white underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {!emailVerified && (
          <div className="bg-amber-950/40 border border-amber-700/70 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-amber-200">
                  Verify your email to receive certificates sent to you
                </h2>
                <p className="text-xs text-amber-200/80">
                  Colleges can issue certificates to{' '}
                  <span className="font-mono text-white">{currentUser?.email}</span>{' '}
                  before you sign up. Verify ownership of this email to claim them.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSendCode}
                disabled={sendingCode || cooldownSeconds > 0}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition shrink-0"
              >
                {sendingCode
                  ? 'Sending...'
                  : cooldownSeconds > 0
                  ? `Resend in ${cooldownSeconds}s`
                  : codeSent
                  ? 'Resend code'
                  : 'Send code'}
              </button>
            </div>

            {codeSent && (
              <form onSubmit={handleVerifyCode} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  className="px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white font-mono tracking-widest focus:outline-none focus:border-amber-500 sm:w-48"
                />
                <button
                  type="submit"
                  disabled={verifyingCode || verificationCode.length !== 6}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition"
                >
                  {verifyingCode ? 'Verifying...' : 'Verify & Claim'}
                </button>
              </form>
            )}

            {verifyError && (
              <p className="text-xs text-red-300 bg-red-950/60 border border-red-800/70 rounded-lg px-3 py-2">
                {verifyError}
              </p>
            )}
          </div>
        )}

        {emailVerified && claimableCount > 0 && (
          <div className="bg-indigo-950/50 border border-indigo-700/70 rounded-2xl p-5 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-white">
                You have {claimableCount} unclaimed certificate{claimableCount === 1 ? '' : 's'}
              </h2>
              <p className="text-xs text-slate-300">
                Issued to your verified email address. Add them to your portfolio now.
              </p>
            </div>
            <button
              type="button"
              onClick={handleManualClaim}
              disabled={claiming}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition shrink-0"
            >
              {claiming
                ? 'Claiming...'
                : `Claim ${claimableCount} certificate${claimableCount === 1 ? '' : 's'}`}
            </button>
          </div>
        )}

        {/* Public Career Profile Opt-In Card (Phase 13) */}
        {studentProfile && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-base font-bold text-white">Make my profile public</h2>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      studentProfile.public_profile_enabled
                        ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        studentProfile.public_profile_enabled ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
                    ></span>
                    {studentProfile.public_profile_enabled ? 'Public' : 'Private'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Allow verified recruiters to discover your career portfolio and verify your active credentials.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={Boolean(studentProfile.public_profile_enabled)}
                onClick={handleTogglePublicProfile}
                disabled={isTogglingPublic}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 ${
                  studentProfile.public_profile_enabled ? 'bg-emerald-600' : 'bg-slate-700'
                }`}
                title="Toggle public career profile"
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    studentProfile.public_profile_enabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {profileError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                {profileError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-900/50 space-y-1">
                <p className="font-semibold text-emerald-300">What recruiters CAN see:</p>
                <p className="text-slate-300 leading-relaxed">
                  Your full name and your <strong>ACTIVE</strong> credentials (title, type, issuing institution, trust tier, issue date, and verification ID).
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1">
                <p className="font-semibold text-slate-200">What recruiters CANNOT see:</p>
                <p className="text-slate-400 leading-relaxed">
                  Email, phone, date of birth, roll number, wallet address, document hashes, IPFS CIDs, transaction hashes, or <strong>REVOKED / PENDING</strong> credentials.
                </p>
              </div>
            </div>

            {studentProfile.public_profile_enabled && (
              <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <code className="text-xs font-mono text-indigo-300 bg-slate-950 px-3 py-2 rounded-lg border border-slate-800 truncate">
                  {`${window.location.origin}/profile/${studentProfile.id}`}
                </code>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={copyPublicProfileLink}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition"
                  >
                    {copiedPublicLink ? '✓ Copied Link' : 'Copy public profile link'}
                  </button>
                  <Link
                    to={`/profile/${studentProfile.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition"
                  >
                    Preview ↗
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Global Error Banner */}
        {error && (
          <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-sm flex items-start gap-3 shadow-lg">
            <span className="text-xl">⚠️</span>
            <div className="flex-1">
              <p className="font-semibold text-red-300">Failed to load credentials</p>
              <p className="text-xs text-red-200/90 mt-0.5">{error}</p>
            </div>
            <button
              onClick={() => fetchCredentials(true)}
              className="px-3 py-1 bg-red-900/60 hover:bg-red-800 text-white text-xs font-semibold rounded-lg transition"
            >
              Retry
            </button>
          </div>
        )}

        {/* =====================================================================
         * CREDENTIALS LIST OR EMPTY STATE
         * ===================================================================== */}
        {credentials.length === 0 ? (
          /* Empty State */
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4 shadow-xl">
            <div className="w-16 h-16 rounded-2xl bg-indigo-950/60 border border-indigo-800/80 flex items-center justify-center text-3xl mx-auto shadow-inner">
              🎓
            </div>
            <div className="max-w-md mx-auto space-y-2">
              <h2 className="text-lg font-bold text-white">No credentials yet</h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Once an authorized educational institution or training provider issues you a degree,
                diploma, or certificate, it will automatically appear here on your permanent record.
              </p>
            </div>
            <div className="pt-2">
              <Link
                to="/verify"
                className="inline-flex items-center space-x-2 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition"
              >
                <span>🔍 Explore Public Verification Portal</span>
                <span>→</span>
              </Link>
            </div>
          </div>
        ) : (
          /* Credential Cards List */
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                Issued Credentials ({credentials.length})
              </h2>
              <span className="text-xs text-slate-500">Click any card to expand full blockchain proof</span>
            </div>

            {credentials.map((cred) => {
              const statusCfg = STATUS_BADGES[cred.status] || STATUS_BADGES.PENDING;
              const isExpanded = expandedId === cred.id;
              const institutionName = cred.institution_name || 'Issuing Institution';
              const trustTier = cred.institution_trust_tier || 1;

              return (
                <div
                  key={cred.id}
                  className={`bg-slate-900 border rounded-2xl transition duration-150 overflow-hidden shadow-xl ${
                    isExpanded
                      ? 'border-indigo-600/80 ring-1 ring-indigo-500/30'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {/* Card Header / Summary Row */}
                  <div
                    onClick={() => toggleExpand(cred.id)}
                    className="p-6 cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4 select-none"
                  >
                    <div className="flex items-start space-x-4">
                      <div className="w-12 h-12 rounded-xl bg-indigo-950/80 border border-indigo-800/80 flex items-center justify-center text-2xl shrink-0 mt-0.5">
                        {cred.credential_type === 'Degree'
                          ? '🎓'
                          : cred.credential_type === 'Diploma'
                          ? '📜'
                          : cred.credential_type === 'Certificate'
                          ? '📄'
                          : '⭐'}
                      </div>

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                            {cred.credential_type}
                          </span>
                          <span className="text-slate-600">•</span>
                          <span className="text-xs text-slate-400">
                            Issued: {cred.issue_date || 'N/A'}
                          </span>
                        </div>

                        <h3 className="text-lg font-bold text-white tracking-tight">
                          {cred.title}
                        </h3>

                        <p className="text-xs text-slate-400 flex items-center gap-1.5">
                          <span>🏛️</span>
                          <span className="text-slate-300 font-medium">{institutionName}</span>
                          {trustTier && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-950 text-indigo-300 border border-indigo-800">
                              Tier {trustTier}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-3 self-end sm:self-center">
                      <div
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${statusCfg.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dotClass}`}></span>
                        <span>{statusCfg.icon}</span>
                        <span>{statusCfg.label}</span>
                      </div>

                      <span className="text-slate-500 text-sm transform transition duration-150">
                        {isExpanded ? '▲' : '▼'}
                      </span>
                    </div>
                  </div>

                  {/* Expanded Detail Panel */}
                  {isExpanded && (
                    <div className="border-t border-slate-800 bg-slate-950/60 p-6 sm:p-8 space-y-6 animate-fadeIn">
                      {/* Revocation Alert (If Status === REVOKED) */}
                      {cred.status === 'REVOKED' && (
                        <div className="p-4 rounded-xl bg-red-950/40 border border-red-800/80 text-xs sm:text-sm text-red-200 space-y-1.5">
                          <div className="flex items-center space-x-2 font-bold text-red-300">
                            <span>🚫</span>
                            <span>This Credential Was Revoked by the Issuing Institution</span>
                          </div>
                          <p className="text-slate-300">
                            <strong>Reason:</strong>{' '}
                            <span className="font-mono text-red-200">
                              {cred.revocation_reason || 'Administrative revocation on-chain.'}
                            </span>
                          </p>
                          {cred.revoked_at && (
                            <p className="text-slate-400 text-xs">
                              Revoked at: {new Date(cred.revoked_at).toLocaleString()}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400 pt-1">
                            Per Educhain's audit policy, revoked records remain visible on your dashboard for full legal accountability.
                          </p>
                        </div>
                      )}

                      {/* Credential ID UUID Card */}
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-400 uppercase tracking-wider">
                            Credential ID (UUID)
                          </span>
                          <span className="text-[11px] font-mono text-indigo-400">Public Identifier</span>
                        </div>
                        <div className="flex items-center justify-between bg-slate-900 px-3 py-2 rounded-lg border border-slate-800">
                          <code className="text-xs sm:text-sm font-mono text-white break-all select-all font-semibold">
                            {cred.id}
                          </code>
                          <button
                            onClick={() => copyToClipboard(cred.id, cred.id)}
                            className="ml-3 px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition shrink-0"
                          >
                            {copiedId === cred.id ? '✓ Copied' : 'Copy ID'}
                          </button>
                        </div>
                      </div>

                      {/* Technical Cryptographic Registry Details */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
                        <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                          <span className="text-slate-400 block font-sans text-[11px]">
                            SHA-256 Document Hash:
                          </span>
                          <div className="text-slate-200 truncate select-all" title={cred.document_hash}>
                            {cred.document_hash}
                          </div>
                        </div>

                        <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                          <span className="text-slate-400 block font-sans text-[11px]">
                            Blockchain Tx Hash:
                          </span>
                          <div className="text-indigo-300 truncate select-all" title={cred.tx_hash || 'Pending'}>
                            {cred.tx_hash || 'Pending block confirmation'}
                          </div>
                        </div>

                        <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                          <span className="text-slate-400 block font-sans text-[11px]">
                            IPFS Content Identifier (CID):
                          </span>
                          <div className="text-slate-300 truncate select-all" title={cred.ipfs_cid || 'N/A'}>
                            {cred.ipfs_cid || 'N/A'}
                          </div>
                        </div>

                        <div className="bg-slate-900/80 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                          <span className="text-slate-400 block font-sans text-[11px]">
                            Issuing Institution:
                          </span>
                          <div className="text-slate-200 font-sans text-xs">
                            {institutionName} (Tier {trustTier})
                          </div>
                        </div>
                      </div>

                      {/* Card Action Buttons */}
                      <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                        {/* Deep-link to Public Verification Portal */}
                        <Link
                          to={`/verify?credential_id=${encodeURIComponent(cred.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition shadow-lg shadow-indigo-600/25 flex items-center justify-center space-x-1.5"
                        >
                           <span>🔍 Verify on Public Portal</span>
                           <span>↗</span>
                         </Link>

                         {/* Share button — opens ShareCredentialModal */}
                         <button
                           onClick={(e) => { e.stopPropagation(); setShareTarget(cred); }}
                           className="w-full sm:w-auto px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition flex items-center justify-center space-x-1.5"
                           title="Generate a selective-disclosure share link and QR code for this credential"
                           id={`share-credential-btn-${cred.id}`}
                         >
                           <span>🔗</span>
                           <span>Share Credential</span>
                         </button>
                       </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Share Credential Modal */}
      {shareTarget && (
        <ShareCredentialModal
          credential={shareTarget}
          onClose={() => setShareTarget(null)}
        />
      )}
    </div>
  );
};

export default StudentDashboard;

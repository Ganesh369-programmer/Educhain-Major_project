import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import recruiterService from '../services/recruiterService';

const RESULT_BADGES = {
  VALID: {
    label: 'VALID',
    cls: 'bg-emerald-950/70 border-emerald-700 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  REVOKED: {
    label: 'REVOKED',
    cls: 'bg-amber-950/70 border-amber-700 text-amber-300',
    dot: 'bg-amber-400',
  },
  INVALID: {
    label: 'INVALID',
    cls: 'bg-red-950/70 border-red-700 text-red-300',
    dot: 'bg-red-400',
  },
  NOT_FOUND: {
    label: 'NOT FOUND',
    cls: 'bg-slate-800 border-slate-700 text-slate-300',
    dot: 'bg-slate-400',
  },
};

const RecruiterDashboard = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser, role, logout } = useAuth();

  const [profile, setProfile] = useState(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState(null);

  // Candidate search state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [candidatesData, setCandidatesData] = useState({ count: 0, next: null, previous: null, results: [] });
  const [page, setPage] = useState(1);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);

  // Quick verify by credential ID state
  const [quickCredentialId, setQuickCredentialId] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState(null);
  const [verifyResult, setVerifyResult] = useState(null);

  // Recent verifications history state
  const [verifications, setVerifications] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState(null);

  const setupSuccessMessage = location.state?.message;

  const fetchHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const data = await recruiterService.getVerifications();
      setVerifications(data || []);
    } catch (err) {
      setHistoryError(err.response?.data?.detail || 'Failed to load recent verifications.');
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  const fetchCandidates = useCallback(async (q = '', targetPage = 1) => {
    setIsSearching(true);
    setSearchError(null);
    try {
      const data = await recruiterService.searchCandidates(q, targetPage);
      setCandidatesData(data);
    } catch (err) {
      if (err.response?.status === 429) {
        setSearchError('Search rate limit exceeded. Please wait a moment and try again.');
      } else {
        setSearchError(err.response?.data?.detail || 'Failed to search candidate profiles.');
      }
    } finally {
      setIsSearching(false);
    }
  }, []);

  // Load recruiter profile on mount; redirect to /recruiter/setup if missing
  useEffect(() => {
    let isMounted = true;
    const init = async () => {
      try {
        const prof = await recruiterService.getProfile();
        if (!isMounted) return;
        if (!prof) {
          navigate('/recruiter/setup', { replace: true });
          return;
        }
        setProfile(prof);
      } catch (err) {
        if (!isMounted) return;
        if (err.response?.status === 404 || err.response?.data?.code === 'NOT_FOUND') {
          navigate('/recruiter/setup', { replace: true });
          return;
        }
        setProfileError(err.response?.data?.detail || 'Failed to load recruiter profile.');
      } finally {
        if (isMounted) setIsLoadingProfile(false);
      }
    };
    init();
    return () => {
      isMounted = false;
    };
  }, [navigate]);

  // Once profile is loaded, fetch initial candidates and verification history
  useEffect(() => {
    if (profile) {
      fetchCandidates('', 1);
      fetchHistory();
    }
  }, [profile, fetchCandidates, fetchHistory]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setActiveQuery(trimmed);
    setPage(1);
    fetchCandidates(trimmed, 1);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setActiveQuery('');
    setPage(1);
    fetchCandidates('', 1);
  };

  const handlePageChange = (newPage) => {
    setPage(newPage);
    fetchCandidates(activeQuery, newPage);
  };

  const runQuickVerify = async (credId) => {
    const trimmed = credId?.trim();
    if (!trimmed) {
      setVerifyError('Please enter a Credential ID (UUID) to verify.');
      return;
    }
    setQuickCredentialId(trimmed);
    setIsVerifying(true);
    setVerifyError(null);
    setVerifyResult(null);

    try {
      const res = await recruiterService.verifyCredential(trimmed);
      setVerifyResult(res);
      // Refresh recent verifications list since backend logged a new VerificationRecord
      fetchHistory();
    } catch (err) {
      if (err.response?.status === 429) {
        setVerifyError('Verification rate limit exceeded. Please try again shortly.');
      } else {
        setVerifyError(err.response?.data?.detail || 'Unable to verify credential right now.');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleQuickVerifySubmit = (e) => {
    e.preventDefault();
    runQuickVerify(quickCredentialId);
  };

  if (isLoadingProfile) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Loading recruiter portal...</p>
        </div>
      </div>
    );
  }

  if (profileError && !profile) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-red-900/60 rounded-2xl p-8 shadow-2xl text-center space-y-5">
          <div className="text-3xl">⚠️</div>
          <h1 className="text-xl font-bold text-white">Unable to Load Recruiter Portal</h1>
          <p className="text-sm text-slate-400">{profileError}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <Link to="/dashboard" className="flex items-center space-x-3 group">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30 group-hover:bg-indigo-500 transition">
              E
            </div>
            <div>
              <span className="font-bold text-white text-base tracking-tight">Educhain</span>
              <span className="text-xs text-slate-400 block -mt-0.5">Recruiter &amp; Verification Portal</span>
            </div>
          </Link>

          <div className="flex items-center space-x-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-amber-950/60 border-amber-800 text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
              <span>{role || currentUser?.role || 'RECRUITER'}</span>
            </div>

            <Link
              to="/verify"
              className="hidden md:inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg border border-slate-700 transition"
            >
              <span>🔍 Public Verify</span>
            </Link>

            <button
              onClick={logout}
              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 hover:text-white text-slate-300 text-xs font-semibold rounded-lg border border-slate-700 transition"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-6 md:p-8 space-y-6">
        {setupSuccessMessage && (
          <div className="p-4 rounded-2xl bg-emerald-950/50 border border-emerald-800 text-emerald-200 text-sm flex items-start gap-3 shadow-lg">
            <span className="text-xl">🎉</span>
            <div>
              <p className="font-semibold text-emerald-300">Profile Ready</p>
              <p className="text-xs text-emerald-200/90 mt-0.5">{setupSuccessMessage}</p>
            </div>
          </div>
        )}

        {/* Recruiter Banner */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                Verified Employer Workspace
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex flex-wrap items-center gap-3">
                <span>{profile?.company_name}</span>
                {profile?.company_domain && (
                  <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-normal">
                    {profile.company_domain}
                  </span>
                )}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400">
                Signed in as <span className="font-mono text-amber-300">{currentUser?.email}</span>.
                Search opt-in student portfolios and verify blockchain-anchored credentials with audit logging.
              </p>
            </div>

            <div className="flex items-center gap-3 bg-slate-950/80 border border-slate-800 p-3 rounded-xl shrink-0">
              <div className="text-center px-3">
                <span className="text-lg font-bold text-white block">{candidatesData.count ?? 0}</span>
                <span className="text-[10px] uppercase font-semibold text-slate-400">Public Profiles</span>
              </div>
              <div className="h-8 w-px bg-slate-800"></div>
              <div className="text-center px-3">
                <span className="text-lg font-bold text-amber-400 block">{verifications.length}</span>
                <span className="text-[10px] uppercase font-semibold text-slate-400">Your Checks</span>
              </div>
            </div>
          </div>
        </div>

        {/* Two-column layout: Candidate Search (left/wide) + Quick Verify & Recent Verifications (right) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* LEFT 2 COLS: Candidate Search */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <span>🔎</span>
                  <span>Candidate Discovery</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Search public student career profiles by credential title (e.g. &ldquo;Computer Science&rdquo;) or issuing institution.
                  Only students who opted in are shown; revoked credentials and PII are excluded.
                </p>
              </div>

              {/* Search Bar */}
              <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by degree title or university name..."
                  className="flex-1 px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                />
                <button
                  type="submit"
                  disabled={isSearching}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-xs font-semibold rounded-xl shadow-md transition shrink-0"
                >
                  {isSearching ? 'Searching...' : 'Search'}
                </button>
                {activeQuery && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700 transition shrink-0"
                  >
                    Clear
                  </button>
                )}
              </form>

              {searchError && (
                <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                  {searchError}
                </div>
              )}

              {/* Results */}
              {isSearching ? (
                <div className="py-12 text-center space-y-3">
                  <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                  <p className="text-xs text-slate-400">Searching public candidate profiles...</p>
                </div>
              ) : candidatesData.results.length === 0 ? (
                <div className="py-10 text-center space-y-2 border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
                  <div className="text-3xl">🎓</div>
                  <h3 className="text-sm font-semibold text-white">No public candidates found</h3>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    {activeQuery
                      ? `No public profiles matched "${activeQuery}". Try a broader credential title or institution name.`
                      : 'No students have enabled public career profiles yet.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {candidatesData.results.map((candidate) => (
                    <div
                      key={candidate.id}
                      className="bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded-xl p-5 space-y-4 transition"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-indigo-950/70 border border-indigo-800/80 flex items-center justify-center text-indigo-300 font-bold text-sm shrink-0">
                            {(candidate.full_name || 'C')[0].toUpperCase()}
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-white">{candidate.full_name}</h3>
                            <p className="text-xs text-slate-400">
                              {candidate.credentials?.length || 0} active verified credential
                              {(candidate.credentials?.length || 0) === 1 ? '' : 's'}
                            </p>
                          </div>
                        </div>

                        <Link
                          to={`/profile/${candidate.id}`}
                          className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg shadow-md transition text-center shrink-0"
                        >
                          Open Public Profile →
                        </Link>
                      </div>

                      {candidate.credentials && candidate.credentials.length > 0 && (
                        <div className="space-y-2 border-t border-slate-800/80 pt-3">
                          {candidate.credentials.map((cred) => (
                            <div
                              key={cred.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-slate-900/80 border border-slate-800/80 text-xs"
                            >
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-200">{cred.title}</span>
                                  <span className="px-2 py-0.5 rounded bg-slate-800 text-indigo-300 text-[10px] font-semibold">
                                    {cred.credential_type}
                                  </span>
                                </div>
                                <p className="text-slate-400">
                                  🏛️ {cred.institution_name}
                                  {cred.issuer_trust_tier && (
                                    <span className="ml-2 text-indigo-400 font-mono">
                                      (Tier {cred.issuer_trust_tier})
                                    </span>
                                  )}
                                  {cred.issue_date && (
                                    <span className="ml-2 text-slate-500">• Issued {cred.issue_date}</span>
                                  )}
                                </p>
                              </div>

                              <button
                                onClick={() => runQuickVerify(cred.id)}
                                disabled={isVerifying}
                                className="self-start sm:self-center px-3 py-1.5 bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-700/80 text-emerald-300 text-xs font-semibold rounded-lg transition shrink-0"
                              >
                                ✓ Verify Now
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Pagination controls */}
                  {(candidatesData.next || candidatesData.previous) && (
                    <div className="flex items-center justify-between pt-2 text-xs">
                      <button
                        onClick={() => handlePageChange(page - 1)}
                        disabled={!candidatesData.previous || isSearching}
                        className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 rounded-lg border border-slate-700 transition"
                      >
                        ← Previous
                      </button>
                      <span className="text-slate-400">Page {page}</span>
                      <button
                        onClick={() => handlePageChange(page + 1)}
                        disabled={!candidatesData.next || isSearching}
                        className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 rounded-lg border border-slate-700 transition"
                      >
                        Next →
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COL: Quick Verify + Recent Verifications */}
          <div className="space-y-6">
            {/* Quick Verify by Credential ID */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <span>🛡️</span>
                  <span>Verify by Credential ID</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Instant on-chain check logged under your recruiter audit history.
                </p>
              </div>

              <form onSubmit={handleQuickVerifySubmit} className="space-y-3">
                <input
                  type="text"
                  value={quickCredentialId}
                  onChange={(e) => {
                    setQuickCredentialId(e.target.value);
                    if (verifyError) setVerifyError(null);
                  }}
                  placeholder="Enter Credential UUID..."
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl font-mono text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                />
                <button
                  type="submit"
                  disabled={isVerifying}
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2"
                >
                  {isVerifying ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Checking On-Chain...</span>
                    </>
                  ) : (
                    <span>Verify Credential</span>
                  )}
                </button>
              </form>

              {verifyError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                  {verifyError}
                </div>
              )}

              {verifyResult && (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs animate-fadeIn">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 uppercase font-semibold tracking-wider text-[10px]">
                      Verification Result
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        (RESULT_BADGES[verifyResult.result] || RESULT_BADGES.NOT_FOUND).cls
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          (RESULT_BADGES[verifyResult.result] || RESULT_BADGES.NOT_FOUND).dot
                        }`}
                      ></span>
                      {verifyResult.result}
                    </span>
                  </div>

                  {verifyResult.title && (
                    <p className="font-semibold text-white text-sm">{verifyResult.title}</p>
                  )}
                  {verifyResult.institution_name && (
                    <p className="text-slate-400">
                      Issuer: <span className="text-slate-200">{verifyResult.institution_name}</span>
                      {verifyResult.issuer_trust_tier && ` (Tier ${verifyResult.issuer_trust_tier})`}
                    </p>
                  )}
                  {verifyResult.issue_date && (
                    <p className="text-slate-400">
                      Issue Date: <span className="text-slate-200">{verifyResult.issue_date}</span>
                    </p>
                  )}
                  {verifyResult.revocation_reason && (
                    <p className="text-red-300 font-mono bg-red-950/40 p-2 rounded border border-red-900">
                      Revoked: {verifyResult.revocation_reason}
                    </p>
                  )}
                  {verifyResult.issuer_status_warning && (
                    <p className="text-amber-300 bg-amber-950/40 p-2 rounded border border-amber-900">
                      ⚠️ {verifyResult.issuer_status_warning}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Recent Verifications */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <span>📋</span>
                  <span>Recent Verifications</span>
                </h2>
                <button
                  onClick={fetchHistory}
                  disabled={isLoadingHistory}
                  className="text-xs text-slate-400 hover:text-white transition"
                  title="Refresh verification history"
                >
                  {isLoadingHistory ? '...' : '↻ Refresh'}
                </button>
              </div>

              {historyError && (
                <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                  {historyError}
                </div>
              )}

              {verifications.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center border border-dashed border-slate-800 rounded-xl">
                  No verification checks logged yet. Verify a credential above to record your first check.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {verifications.map((rec) => {
                    const badge = RESULT_BADGES[rec.result] || RESULT_BADGES.NOT_FOUND;
                    return (
                      <div
                        key={rec.id}
                        className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-200 truncate">
                            {rec.credential_title || 'Unregistered / Unknown ID'}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${badge.cls}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`}></span>
                            {badge.label}
                          </span>
                        </div>
                        {rec.institution_name && (
                          <p className="text-[11px] text-slate-400 truncate">{rec.institution_name}</p>
                        )}
                        <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono">
                          <span className="truncate max-w-[140px]" title={rec.credential || ''}>
                            {rec.credential ? `${rec.credential.slice(0, 8)}...` : 'N/A'}
                          </span>
                          <span>
                            {rec.verified_at ? new Date(rec.verified_at).toLocaleString() : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default RecruiterDashboard;


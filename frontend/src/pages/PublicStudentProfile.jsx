import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import studentService from '../services/studentService';
import { useAuth } from '../hooks/useAuth';

/**
 * =============================================================================
 * PublicStudentProfile — /profile/:studentId
 * =============================================================================
 *
 * PUBLIC route (no login required).
 * Calls GET /api/v1/student/profile/public/{studentId}/
 *
 * Privacy rules enforced by backend & reflected here:
 * - Only renders if student opted in (public_profile_enabled=True).
 * - Displays 404 friendly page ("This profile is private or does not exist")
 *   for both missing and disabled profiles so account existence is never leaked.
 * - Shows ONLY full_name and ACTIVE credentials (title, credential_type,
 *   institution_name, issuer_trust_tier, issue_date, and id for verification).
 * =============================================================================
 */
const PublicStudentProfile = () => {
  const { studentId } = useParams();
  const { isAuthenticated } = useAuth();

  const [state, setState] = useState('loading'); // loading | ready | not_found | rate_limited | error
  const [profile, setProfile] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let isMounted = true;

    const loadPublicProfile = async () => {
      setState('loading');
      try {
        const data = await studentService.getPublicProfile(studentId);
        if (!isMounted) return;
        setProfile(data);
        setState('ready');
      } catch (err) {
        if (!isMounted) return;
        const status = err.response?.status;
        if (status === 404) {
          setState('not_found');
        } else if (status === 429) {
          setState('rate_limited');
        } else {
          setErrorMessage(err.response?.data?.detail || 'Unable to load public profile.');
          setState('error');
        }
      }
    };

    loadPublicProfile();
    return () => {
      isMounted = false;
    };
  }, [studentId]);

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
              <span className="text-xs text-slate-400 block -mt-0.5">Public Career Profile</span>
            </div>
          </Link>

          <div className="flex items-center space-x-3">
            <Link
              to="/verify"
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition"
            >
              🔍 Verify Portal
            </Link>
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg shadow-md transition"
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

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto p-6 md:p-8 flex flex-col justify-center">
        {state === 'loading' && (
          <div className="py-20 flex flex-col items-center space-y-4">
            <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-sm text-slate-400">Loading verified career profile...</p>
          </div>
        )}

        {state === 'not_found' && (
          <div className="max-w-lg mx-auto w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5 shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-3xl mx-auto">
              🔒
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-white">
                This profile is private or does not exist
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                The student has either disabled public career profile discovery or the requested profile link is invalid.
              </p>
            </div>
            <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                to="/verify"
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl shadow-lg transition"
              >
                Verify a Credential ID
              </Link>
              <Link
                to="/login"
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition"
              >
                Sign In
              </Link>
            </div>
          </div>
        )}

        {state === 'rate_limited' && (
          <div className="max-w-lg mx-auto w-full bg-slate-900 border border-amber-800/80 rounded-2xl p-8 text-center space-y-4 shadow-2xl">
            <div className="text-3xl">⏳</div>
            <h1 className="text-xl font-bold text-amber-300">Too Many Requests</h1>
            <p className="text-sm text-slate-400">
              Rate limit reached for public profile lookups. Please wait a minute and try again.
            </p>
          </div>
        )}

        {state === 'error' && (
          <div className="max-w-lg mx-auto w-full bg-slate-900 border border-red-800/80 rounded-2xl p-8 text-center space-y-4 shadow-2xl">
            <div className="text-3xl">⚠️</div>
            <h1 className="text-xl font-bold text-red-300">Unable to Load Profile</h1>
            <p className="text-sm text-slate-400">{errorMessage}</p>
          </div>
        )}

        {state === 'ready' && profile && (
          <div className="space-y-6">
            {/* Candidate Banner */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 text-2xl font-bold shrink-0">
                    {(profile.full_name || 'S')[0].toUpperCase()}
                  </div>
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                      Verified Career Portfolio
                    </span>
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-0.5">
                      {profile.full_name}
                    </h1>
                    <p className="text-xs text-slate-400 mt-1">
                      Showing active blockchain-anchored credentials only. Personal contact details remain private.
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-emerald-950/60 border border-emerald-800 text-emerald-300 shrink-0 self-start sm:self-center">
                  <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                  <span>{profile.credentials?.length || 0} Active Credentials</span>
                </div>
              </div>
            </div>

            {/* Credentials List */}
            {!profile.credentials || profile.credentials.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center space-y-2 shadow-xl">
                <div className="text-3xl">🎓</div>
                <h2 className="text-base font-bold text-white">No Active Credentials Listed</h2>
                <p className="text-xs text-slate-400">
                  This candidate has enabled their public profile, but currently has no active credentials to display.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Blockchain-Certified Academic Records ({profile.credentials.length})
                </h2>

                {profile.credentials.map((cred) => (
                  <div
                    key={cred.id}
                    className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-xl bg-indigo-950/80 border border-indigo-800/80 flex items-center justify-center text-2xl shrink-0">
                        {cred.credential_type === 'Degree'
                          ? '🎓'
                          : cred.credential_type === 'Diploma'
                          ? '📜'
                          : '📄'}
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
                        <p className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                          <span>🏛️</span>
                          <span className="text-slate-200 font-medium">{cred.institution_name}</span>
                          {cred.issuer_trust_tier && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-950 text-indigo-300 border border-indigo-800">
                              Tier {cred.issuer_trust_tier}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <Link
                      to={`/verify?credential_id=${encodeURIComponent(cred.id)}`}
                      className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <span>🔍</span>
                      <span>Verify</span>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-800/80 bg-slate-900/40 py-5 px-6 text-center text-xs text-slate-500">
        Educhain Career Discovery • Cryptographically Verifiable Academic Records
      </footer>
    </div>
  );
};

export default PublicStudentProfile;


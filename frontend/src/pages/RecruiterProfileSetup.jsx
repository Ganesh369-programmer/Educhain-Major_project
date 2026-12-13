import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import recruiterService from '../services/recruiterService';

const RecruiterProfileSetup = () => {
  const navigate = useNavigate();
  const { currentUser, role, logout } = useAuth();

  const [formData, setFormData] = useState({
    company_name: '',
    company_domain: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalError, setGeneralError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingExisting, setIsCheckingExisting] = useState(true);

  // If this RECRUITER already has a profile, redirect to /recruiter/dashboard
  useEffect(() => {
    let isMounted = true;
    const checkExistingProfile = async () => {
      try {
        const existing = await recruiterService.getProfile();
        if (isMounted && existing) {
          navigate('/recruiter/dashboard', { replace: true });
        }
      } catch {
        // Stay on setup form if check fails
      } finally {
        if (isMounted) setIsCheckingExisting(false);
      }
    };

    checkExistingProfile();
    return () => {
      isMounted = false;
    };
  }, [navigate]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (generalError) setGeneralError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFieldErrors({});
    setGeneralError(null);

    if (!formData.company_name.trim()) {
      setFieldErrors({ company_name: 'Company name is required.' });
      return;
    }

    setIsSubmitting(true);
    try {
      await recruiterService.createProfile({
        company_name: formData.company_name.trim(),
        company_domain: formData.company_domain.trim() || undefined,
      });

      navigate('/recruiter/dashboard', {
        replace: true,
        state: { message: 'Recruiter profile created! You can now search candidates and verify credentials.' },
      });
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.detail;
      if (status === 409) {
        navigate('/recruiter/dashboard', { replace: true });
        return;
      }
      setGeneralError(detail || 'Failed to create recruiter profile. Please check your details and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCheckingExisting) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Checking recruiter profile...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <Link to="/dashboard" className="flex items-center space-x-3 group">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30 group-hover:bg-indigo-500 transition">
              E
            </div>
            <div>
              <span className="font-bold text-white text-base tracking-tight">Educhain</span>
              <span className="text-xs text-slate-400 block -mt-0.5">Recruiter Onboarding</span>
            </div>
          </Link>

          <div className="flex items-center space-x-4">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-amber-950/60 border-amber-800 text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
              <span>{role || currentUser?.role || 'RECRUITER'}</span>
            </div>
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
      <main className="flex-1 max-w-2xl w-full mx-auto p-6 md:p-8 flex flex-col justify-center">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex items-start gap-4 border-b border-slate-800 pb-6">
            <div className="w-12 h-12 rounded-xl bg-amber-950/70 border border-amber-800/80 flex items-center justify-center text-2xl shrink-0">
              💼
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                Set Up Your Recruiter Profile
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Complete your employer details to search verified candidate portfolios and maintain an audit log of credential checks.
              </p>
            </div>
          </div>

          {generalError && (
            <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs sm:text-sm flex items-start gap-3">
              <span className="text-lg">⚠️</span>
              <span>{generalError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="company_name" className="block text-xs font-medium text-slate-300">
                Company / Organization Name <span className="text-red-400">*</span>
              </label>
              <input
                id="company_name"
                name="company_name"
                type="text"
                required
                value={formData.company_name}
                onChange={handleChange}
                placeholder="e.g. TechCorp Solutions"
                className={`w-full px-4 py-2.5 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500 transition ${
                  fieldErrors.company_name ? 'border-red-500/80 ring-1 ring-red-500' : 'border-slate-800'
                }`}
              />
              {fieldErrors.company_name && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.company_name}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="company_domain" className="block text-xs font-medium text-slate-300">
                Company Website Domain <span className="text-slate-500">(Optional)</span>
              </label>
              <input
                id="company_domain"
                name="company_domain"
                type="text"
                value={formData.company_domain}
                onChange={handleChange}
                placeholder="e.g. company.com"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
              />
              <p className="text-[11px] text-slate-500">
                Used for basic recruiter-side identification (without @).
              </p>
            </div>

            <div className="border-t border-slate-800 pt-5 flex flex-col sm:flex-row items-center justify-between gap-3">
              <Link
                to="/dashboard"
                className="w-full sm:w-auto px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700 transition text-center"
              >
                ← Back to Dashboard
              </Link>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto px-6 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-amber-600/25 transition flex items-center justify-center space-x-2"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Saving Profile...</span>
                  </>
                ) : (
                  <span>Complete Setup & Enter Portal →</span>
                )}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};

export default RecruiterProfileSetup;


import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import institutionService from '../services/institutionService';

const INSTITUTION_TYPES = [
  { value: 'UNIVERSITY', label: 'University' },
  { value: 'PRIVATE_TRAINING_INSTITUTE', label: 'Private Training Institute' },
  { value: 'COMPANY', label: 'Company' },
  { value: 'NGO', label: 'Non-Governmental Organization (NGO)' },
];

/**
 * Validates basic Ethereum address format:
 * - Must start with 0x followed by 40 hex characters (42 characters total).
 * - Checks EIP-55 checksum format (mixed case required if letters are present).
 */
const validateEthereumAddress = (address) => {
  if (!address || typeof address !== 'string') {
    return 'Wallet address is required.';
  }
  const trimmed = address.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
    return 'Must be a valid 42-character Ethereum address starting with 0x.';
  }
  const body = trimmed.slice(2);
  const letters = body.split('').filter((c) => /[a-zA-Z]/.test(c));
  if (letters.length > 0) {
    const isAllLower = letters.every((c) => c === c.toLowerCase());
    const isAllUpper = letters.every((c) => c === c.toUpperCase());
    if (isAllLower || isAllUpper) {
      return 'Wallet address must be EIP-55 checksummed (mixed-case letters, e.g. 0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1).';
    }
  }
  return null;
};

const InstitutionRegister = () => {
  const navigate = useNavigate();
  const { currentUser, role, logout } = useAuth();

  const [formData, setFormData] = useState({
    name: '',
    institution_type: 'UNIVERSITY',
    official_website: '',
    official_email_domain: '',
    registration_number: '',
    gst_number: '',
    wallet_address: '',
  });

  const [proofDocument, setProofDocument] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalError, setGeneralError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingExisting, setIsCheckingExisting] = useState(true);

  // If this ISSUER user has already registered an institution, redirect them to dashboard
  useEffect(() => {
    let isMounted = true;
    const checkExistingInstitution = async () => {
      try {
        const existing = await institutionService.getMyInstitution();
        if (isMounted && existing) {
          navigate('/institutions/dashboard', { replace: true });
        }
      } catch {
        // If checking fails, allow user to stay on registration
      } finally {
        if (isMounted) setIsCheckingExisting(false);
      }
    };

    checkExistingInstitution();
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

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setProofDocument(file);
      if (fieldErrors.proof_document) {
        setFieldErrors((prev) => ({ ...prev, proof_document: null }));
      }
      if (generalError) setGeneralError(null);
    }
  };

  const validateForm = () => {
    const errors = {};

    if (!formData.name.trim()) {
      errors.name = 'Institution name is required.';
    }

    if (!formData.institution_type) {
      errors.institution_type = 'Please select an institution type.';
    }

    if (!formData.official_email_domain.trim()) {
      errors.official_email_domain = 'Official email domain is required (e.g. stanford.edu).';
    } else {
      // Basic domain validation
      const domainPattern = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,61}[a-zA-Z0-9]?(\.[a-zA-Z0-9-]{2,})+$/;
      if (!domainPattern.test(formData.official_email_domain.trim())) {
        errors.official_email_domain = 'Enter a valid domain name without protocol (e.g., example.edu).';
      }
    }

    if (formData.official_website.trim()) {
      if (!/^https?:\/\//i.test(formData.official_website.trim())) {
        errors.official_website = 'Website must start with http:// or https://';
      }
    }

    if (!formData.registration_number.trim()) {
      errors.registration_number = 'Government/Legal registration number is required.';
    }

    const walletError = validateEthereumAddress(formData.wallet_address);
    if (walletError) {
      errors.wallet_address = walletError;
    }

    if (!proofDocument) {
      errors.proof_document = 'Accreditation or legal proof document (PDF/Image) is required.';
    }

    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setGeneralError(null);
    setFieldErrors({});

    const clientErrors = validateForm();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    setIsSubmitting(true);

    try {
      const data = new FormData();
      data.append('name', formData.name.trim());
      data.append('institution_type', formData.institution_type);
      if (formData.official_website.trim()) {
        data.append('official_website', formData.official_website.trim());
      }
      data.append('official_email_domain', formData.official_email_domain.trim().toLowerCase());
      data.append('registration_number', formData.registration_number.trim());
      if (formData.gst_number.trim()) {
        data.append('gst_number', formData.gst_number.trim());
      }
      data.append('wallet_address', formData.wallet_address.trim());
      data.append('proof_document', proofDocument);

      await institutionService.register(data);

      // Successfully registered — redirect to dashboard
      navigate('/institutions/dashboard', {
        replace: true,
        state: {
          justRegistered: true,
          message: 'Institution registration submitted successfully! Your account is now under review.',
        },
      });
    } catch (err) {
      const responseData = err.response?.data;
      if (responseData && typeof responseData === 'object') {
        const newFieldErrors = {};
        let topDetail = null;

        Object.entries(responseData).forEach(([key, val]) => {
          const errorMsg = Array.isArray(val) ? val.join(' ') : String(val);
          if (key === 'detail' || key === 'error') {
            topDetail = errorMsg;
          } else if (key in formData || key === 'proof_document') {
            newFieldErrors[key] = errorMsg;
          } else {
            topDetail = topDetail ? `${topDetail} ${errorMsg}` : errorMsg;
          }
        });

        setFieldErrors(newFieldErrors);
        setGeneralError(
          topDetail || 'Registration failed. Please check the highlighted fields below.'
        );
      } else {
        setGeneralError(
          err.response?.data?.detail || 'An unexpected error occurred during registration. Please try again.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCheckingExisting) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Checking institution status...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Link to="/dashboard" className="flex items-center space-x-3 group">
              <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30 group-hover:bg-indigo-500 transition">
                E
              </div>
              <div>
                <span className="font-bold text-white text-base tracking-tight">Educhain</span>
                <span className="text-xs text-slate-400 block -mt-0.5">Issuer Portal</span>
              </div>
            </Link>
          </div>

          <div className="flex items-center space-x-4">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-indigo-950/60 border-indigo-800 text-indigo-300">
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse"></span>
              <span>{role || currentUser?.role}</span>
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

      {/* Main Container */}
      <main className="flex-1 max-w-3xl w-full mx-auto p-6 md:p-8 space-y-6">
        {/* Banner */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 text-2xl shrink-0">
              🏛️
            </div>
            <div>
              <p className="text-xs uppercase font-bold tracking-wider text-indigo-400">
                Institutional Onboarding
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
                Register Your Institution
              </h1>
              <p className="text-sm text-slate-400 mt-2 leading-relaxed">
                To issue tamper-proof academic credentials on the blockchain, your institution
                must be registered and verified by platform administrators. Upload legal documentation
                and specify your authorized Ethereum wallet.
              </p>
            </div>
          </div>
        </div>

        {/* Global Error Banner */}
        {generalError && (
          <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-sm flex items-start gap-3 shadow-lg">
            <svg className="w-5 h-5 text-red-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div>
              <p className="font-semibold text-red-300">Registration Failed</p>
              <p className="mt-0.5 text-xs text-red-200/90">{generalError}</p>
            </div>
          </div>
        )}

        {/* Registration Form Card */}
        <form onSubmit={handleSubmit} className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-lg font-semibold text-white">Institution Profile & Legal Details</h2>
            <p className="text-xs text-slate-400 mt-1">
              Provide authentic institutional information matching your official accreditation records.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Institution Legal Name */}
            <div className="md:col-span-2 space-y-1.5">
              <label htmlFor="name" className="block text-xs font-medium text-slate-300">
                Institution Legal Name <span className="text-red-400">*</span>
              </label>
              <input
                id="name"
                name="name"
                type="text"
                value={formData.name}
                onChange={handleChange}
                placeholder="e.g. Stanford University or National Institute of Technology"
                className={`w-full px-4 py-2.5 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                  fieldErrors.name ? 'border-red-500/80 ring-1 ring-red-500' : 'border-slate-800'
                }`}
              />
              {fieldErrors.name && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.name}</p>
              )}
            </div>

            {/* Institution Type */}
            <div className="space-y-1.5">
              <label htmlFor="institution_type" className="block text-xs font-medium text-slate-300">
                Institution Type <span className="text-red-400">*</span>
              </label>
              <select
                id="institution_type"
                name="institution_type"
                value={formData.institution_type}
                onChange={handleChange}
                className={`w-full px-4 py-2.5 bg-slate-950 border rounded-xl text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                  fieldErrors.institution_type ? 'border-red-500/80 ring-1 ring-red-500' : 'border-slate-800'
                }`}
              >
                {INSTITUTION_TYPES.map((type) => (
                  <option key={type.value} value={type.value} className="bg-slate-900 text-slate-100">
                    {type.label}
                  </option>
                ))}
              </select>
              {fieldErrors.institution_type && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.institution_type}</p>
              )}
            </div>

            {/* Registration Number */}
            <div className="space-y-1.5">
              <label htmlFor="registration_number" className="block text-xs font-medium text-slate-300">
                Government / Legal Reg. Number <span className="text-red-400">*</span>
              </label>
              <input
                id="registration_number"
                name="registration_number"
                type="text"
                value={formData.registration_number}
                onChange={handleChange}
                placeholder="e.g. REG-2024-UNIV-9842"
                className={`w-full px-4 py-2.5 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                  fieldErrors.registration_number ? 'border-red-500/80 ring-1 ring-red-500' : 'border-slate-800'
                }`}
              />
              {fieldErrors.registration_number && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.registration_number}</p>
              )}
            </div>

            {/* Official Website */}
            <div className="space-y-1.5">
              <label htmlFor="official_website" className="block text-xs font-medium text-slate-300">
                Official Website <span className="text-slate-500">(Optional)</span>
              </label>
              <input
                id="official_website"
                name="official_website"
                type="url"
                value={formData.official_website}
                onChange={handleChange}
                placeholder="https://example.edu"
                className={`w-full px-4 py-2.5 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                  fieldErrors.official_website ? 'border-red-500/80 ring-1 ring-red-500' : 'border-slate-800'
                }`}
              />
              {fieldErrors.official_website && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.official_website}</p>
              )}
            </div>

            {/* Official Email Domain */}
            <div className="space-y-1.5">
              <label htmlFor="official_email_domain" className="block text-xs font-medium text-slate-300">
                Official Email Domain <span className="text-red-400">*</span>
              </label>
              <input
                id="official_email_domain"
                name="official_email_domain"
                type="text"
                value={formData.official_email_domain}
                onChange={handleChange}
                placeholder="e.g. example.edu or org.ac.in"
                className={`w-full px-4 py-2.5 bg-slate-950 border rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                  fieldErrors.official_email_domain ? 'border-red-500/80 ring-1 ring-red-500' : 'border-slate-800'
                }`}
              />
              <p className="text-[11px] text-slate-500">Domain without @ (e.g. stateu.edu)</p>
              {fieldErrors.official_email_domain && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.official_email_domain}</p>
              )}
            </div>

            {/* GST Number (Optional) */}
            <div className="md:col-span-2 space-y-1.5">
              <label htmlFor="gst_number" className="block text-xs font-medium text-slate-300">
                GST / Tax Identification Number <span className="text-slate-500">(Optional)</span>
              </label>
              <input
                id="gst_number"
                name="gst_number"
                type="text"
                value={formData.gst_number}
                onChange={handleChange}
                placeholder="e.g. 29ABCDE1234F1Z5"
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
              />
            </div>
          </div>

          <div className="border-t border-slate-800 pt-6 space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Blockchain Identity & Verification Proof</h2>
              <p className="text-xs text-slate-400 mt-1">
                The wallet address will be verified and authorized on-chain for signing academic credentials.
              </p>
            </div>

            {/* Ethereum Wallet Address */}
            <div className="space-y-1.5">
              <label htmlFor="wallet_address" className="block text-xs font-medium text-slate-300">
                Ethereum Wallet Address (EIP-55 Checksummed) <span className="text-red-400">*</span>
              </label>
              <input
                id="wallet_address"
                name="wallet_address"
                type="text"
                value={formData.wallet_address}
                onChange={handleChange}
                placeholder="0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1"
                className={`w-full px-4 py-2.5 bg-slate-950 border rounded-xl font-mono text-xs sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition ${
                  fieldErrors.wallet_address ? 'border-red-500/80 ring-1 ring-red-500' : 'border-slate-800'
                }`}
              />
              <p className="text-[11px] text-slate-500">
                Must be a 42-character address starting with 0x and mixed-case letters per EIP-55 checksum format.
              </p>
              {fieldErrors.wallet_address && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.wallet_address}</p>
              )}
            </div>

            {/* Proof Document File Upload */}
            <div className="space-y-1.5">
              <label htmlFor="proof_document" className="block text-xs font-medium text-slate-300">
                Accreditation / Proof Document <span className="text-red-400">*</span>
              </label>
              <div
                className={`border-2 border-dashed rounded-xl p-6 text-center transition bg-slate-950 ${
                  fieldErrors.proof_document
                    ? 'border-red-500/80 bg-red-950/20'
                    : proofDocument
                    ? 'border-emerald-600/60 bg-emerald-950/10'
                    : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                <input
                  id="proof_document"
                  name="proof_document"
                  type="file"
                  onChange={handleFileChange}
                  accept=".pdf,.png,.jpg,.jpeg"
                  className="hidden"
                />
                <label
                  htmlFor="proof_document"
                  className="cursor-pointer flex flex-col items-center justify-center space-y-2"
                >
                  <div className="w-12 h-12 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-xl text-slate-300">
                    {proofDocument ? '📄' : '📁'}
                  </div>
                  {proofDocument ? (
                    <div>
                      <p className="text-sm font-semibold text-emerald-300">
                        {proofDocument.name}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {(proofDocument.size / 1024).toFixed(1)} KB — Click to change file
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-sm font-medium text-indigo-400 hover:text-indigo-300">
                        Click to browse or upload proof document
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        PDF, PNG, JPG (Govt. accreditation, university charter, or certificate of incorporation)
                      </p>
                    </div>
                  )}
                </label>
              </div>
              {fieldErrors.proof_document && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.proof_document}</p>
              )}
            </div>
          </div>

          {/* Form Actions */}
          <div className="border-t border-slate-800 pt-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <Link
              to="/dashboard"
              className="w-full sm:w-auto px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium rounded-xl border border-slate-700 transition text-center"
            >
              Cancel & Return to Dashboard
            </Link>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto px-8 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-950 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition flex items-center justify-center space-x-2"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Submitting Application...</span>
                </>
              ) : (
                <span>Submit Institution for Verification</span>
              )}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
};

export default InstitutionRegister;

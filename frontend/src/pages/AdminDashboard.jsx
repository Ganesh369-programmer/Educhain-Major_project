import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import adminService from '../services/adminService';

const STATUS_TABS = [
  { id: 'PENDING', label: 'Pending' },
  { id: 'APPROVED', label: 'Approved' },
  { id: 'REJECTED', label: 'Rejected' },
];

const STATUS_BADGES = {
  PENDING: {
    label: 'Pending',
    cls: 'bg-amber-950/70 text-amber-300 border-amber-700',
    dot: 'bg-amber-400 animate-pulse',
  },
  APPROVED: {
    label: 'Approved',
    cls: 'bg-emerald-950/70 text-emerald-300 border-emerald-700',
    dot: 'bg-emerald-400',
  },
  REJECTED: {
    label: 'Rejected',
    cls: 'bg-red-950/70 text-red-300 border-red-700',
    dot: 'bg-red-400',
  },
};

const TRUST_TIER_OPTIONS = [
  { value: 1, label: 'Tier 1 — University' },
  { value: 2, label: 'Tier 2 — Registered organisation' },
  { value: 3, label: 'Tier 3 — Unverified' },
];

/**
 * Automated review hints (advisory only — the admin always makes the final call).
 */
const getAutomatedHints = (inst) => {
  if (!inst) return [];

  // 1. Check whether official_email_domain matches official_website hostname
  let domainHint = {
    label: 'Website & Email Domain Match',
    passed: null,
    detail: 'No official website provided to compare against email domain.',
  };

  if (inst.official_website && inst.official_email_domain) {
    try {
      const url = new URL(inst.official_website);
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      const emailDomain = inst.official_email_domain.toLowerCase().trim().replace(/^@/, '');
      const matches = host === emailDomain || host.endsWith(`.${emailDomain}`);
      domainHint = {
        label: 'Website & Email Domain Match',
        passed: matches,
        detail: matches
          ? `Website host (${host}) matches email domain (${emailDomain}).`
          : `Mismatch: website host (${host}) does not match email domain (${emailDomain}).`,
      };
    } catch {
      domainHint = {
        label: 'Website & Email Domain Match',
        passed: false,
        detail: 'Official website URL could not be parsed.',
      };
    }
  }

  // 2. Check GST number format (15 characters, standard GSTIN alphanumeric pattern)
  let gstHint = {
    label: 'GST Number Format',
    passed: null,
    detail: 'No GST number submitted (optional field).',
  };

  if (inst.gst_number && inst.gst_number.trim()) {
    const cleanedGst = inst.gst_number.trim().toUpperCase();
    const isValidGst = cleanedGst.length === 15 && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanedGst);
    gstHint = {
      label: 'GST Number Format',
      passed: isValidGst,
      detail: isValidGst
        ? `Valid 15-character GSTIN format (${cleanedGst}).`
        : `GST number (${cleanedGst}) is ${cleanedGst.length} chars; expected valid 15-character GSTIN.`,
    };
  }

  return [domainHint, gstHint];
};

const AdminDashboard = () => {
  const { currentUser, role, logout } = useAuth();

  const [institutions, setInstitutions] = useState([]);
  const [activeTab, setActiveTab] = useState('PENDING');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);

  // Selected institution review drawer state
  const [selectedInstitution, setSelectedInstitution] = useState(null);
  const [trustTier, setTrustTier] = useState(1);
  const [isApproving, setIsApproving] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [approvalSuccess, setApprovalSuccess] = useState(null);

  // Reject modal state
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);
  const [rejectError, setRejectError] = useState(null);

  // On-chain wallet status state for APPROVED institutions
  const [walletStatus, setWalletStatus] = useState(null);
  const [isCheckingWallet, setIsCheckingWallet] = useState(false);
  const [walletCheckError, setWalletCheckError] = useState(null);

  const fetchInstitutions = useCallback(async (isManual = false) => {
    if (isManual) setIsRefreshing(true);
    setLoadError(null);
    try {
      const data = await adminService.listInstitutions();
      setInstitutions(data || []);
    } catch (err) {
      setLoadError(err.response?.data?.detail || 'Failed to load institutions list.');
    } finally {
      setIsLoading(false);
      if (isManual) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchInstitutions();
  }, [fetchInstitutions]);

  const checkOnChainWallet = useCallback(async (institutionId) => {
    setIsCheckingWallet(true);
    setWalletCheckError(null);
    setWalletStatus(null);
    try {
      const res = await adminService.getWalletStatus(institutionId);
      setWalletStatus(res);
    } catch (err) {
      if (err.response?.status === 502 || err.response?.data?.code === 'BLOCKCHAIN_ERROR') {
        setWalletCheckError('Blockchain node is unreachable — cannot verify on-chain whitelist right now.');
      } else {
        setWalletCheckError(err.response?.data?.detail || 'Failed to check on-chain whitelist status.');
      }
    } finally {
      setIsCheckingWallet(false);
    }
  }, []);

  const handleSelectRow = (inst) => {
    setSelectedInstitution(inst);
    setTrustTier(inst.trust_tier || 1);
    setActionError(null);
    setApprovalSuccess(null);
    setWalletStatus(null);
    setWalletCheckError(null);

    if (inst.status === 'APPROVED') {
      checkOnChainWallet(inst.id);
    }
  };

  const handleCloseDrawer = () => {
    if (isApproving || isRejecting) return;
    setSelectedInstitution(null);
    setActionError(null);
    setApprovalSuccess(null);
    setShowRejectModal(false);
    setRejectReason('');
    setRejectError(null);
  };

  const mapApprovalError = (err) => {
    const httpStatus = err.response?.status;
    const code = err.response?.data?.code;
    const detail = err.response?.data?.detail;

    if (httpStatus === 502 || code === 'BLOCKCHAIN_ERROR') {
      return 'Blockchain transaction failed or the node is unreachable (502). The institution remains PENDING and was not approved.';
    }
    if (httpStatus === 409 || code === 'CONFLICT') {
      return detail || 'This institution has already been reviewed.';
    }
    if (httpStatus === 403 || code === 'FORBIDDEN') {
      return 'Only platform administrators can approve institutions.';
    }
    return detail || 'Approval failed. Please verify the blockchain node is running and try again.';
  };

  const handleApprove = async () => {
    if (!selectedInstitution || isApproving || isRejecting) return;
    setIsApproving(true);
    setActionError(null);
    setApprovalSuccess(null);

    try {
      const res = await adminService.approve(selectedInstitution.id, trustTier);
      setApprovalSuccess(res);

      // Update local list & selected record
      const updated = {
        ...selectedInstitution,
        status: 'APPROVED',
        trust_tier: Number(trustTier),
        wallet_address: res.wallet_address,
        reviewed_by: currentUser?.id || 'Admin',
        reviewed_at: new Date().toISOString(),
      };
      setSelectedInstitution(updated);
      setInstitutions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));

      // Confirm on-chain whitelist badge after approval
      checkOnChainWallet(updated.id);
    } catch (err) {
      setActionError(mapApprovalError(err));
    } finally {
      setIsApproving(false);
    }
  };

  const handleRejectSubmit = async (e) => {
    e.preventDefault();
    const trimmed = rejectReason.trim();
    if (!trimmed || !selectedInstitution || isRejecting || isApproving) return;

    setIsRejecting(true);
    setRejectError(null);

    try {
      await adminService.reject(selectedInstitution.id, trimmed);
      const updated = {
        ...selectedInstitution,
        status: 'REJECTED',
        trust_tier: null,
        rejection_reason: trimmed,
        reviewed_by: currentUser?.id || 'Admin',
        reviewed_at: new Date().toISOString(),
      };
      setSelectedInstitution(updated);
      setInstitutions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setShowRejectModal(false);
      setRejectReason('');
    } catch (err) {
      setRejectError(err.response?.data?.detail || 'Failed to reject institution.');
    } finally {
      setIsRejecting(false);
    }
  };

  const pendingCount = institutions.filter((i) => i.status === 'PENDING').length;
  const approvedCount = institutions.filter((i) => i.status === 'APPROVED').length;
  const rejectedCount = institutions.filter((i) => i.status === 'REJECTED').length;

  const filteredInstitutions = institutions.filter((i) => i.status === activeTab);
  const hints = getAutomatedHints(selectedInstitution);
  const isInFlight = isApproving || isRejecting;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-purple-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Loading Admin Portal...</p>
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
              <span className="text-xs text-slate-400 block -mt-0.5">Platform Admin Portal</span>
            </div>
          </Link>

          <div className="flex items-center space-x-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-purple-950/60 border-purple-800 text-purple-300">
              <span className="w-2 h-2 rounded-full bg-purple-400 animate-pulse"></span>
              <span>{role || currentUser?.role || 'ADMIN'}</span>
            </div>

            <button
              onClick={() => fetchInstitutions(true)}
              disabled={isRefreshing}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg border border-slate-700 transition flex items-center space-x-1.5"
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

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-6 md:p-8 space-y-6">
        {/* Header Banner & Summary Counters */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-purple-400">
                Institution KYC &amp; On-Chain Whitelist Governance
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-1">
                Institution Review Queue
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Approve institutions here to generate their custodial signing wallet and whitelist them on the smart contract.
              </p>
            </div>

            {/* Summary Counters */}
            <div className="grid grid-cols-3 gap-3 shrink-0">
              <div className="bg-amber-950/30 border border-amber-800/70 rounded-xl px-4 py-3 text-center">
                <span className="text-xl font-bold text-amber-300 block">{pendingCount}</span>
                <span className="text-[11px] uppercase font-semibold text-amber-200/80">Pending</span>
              </div>
              <div className="bg-emerald-950/30 border border-emerald-800/70 rounded-xl px-4 py-3 text-center">
                <span className="text-xl font-bold text-emerald-300 block">{approvedCount}</span>
                <span className="text-[11px] uppercase font-semibold text-emerald-200/80">Approved</span>
              </div>
              <div className="bg-red-950/30 border border-red-800/70 rounded-xl px-4 py-3 text-center">
                <span className="text-xl font-bold text-red-300 block">{rejectedCount}</span>
                <span className="text-[11px] uppercase font-semibold text-red-200/80">Rejected</span>
              </div>
            </div>
          </div>
        </div>

        {loadError && (
          <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs sm:text-sm flex items-center justify-between">
            <span>{loadError}</span>
            <button onClick={() => fetchInstitutions(true)} className="underline hover:text-white">
              Retry
            </button>
          </div>
        )}

        {/* Tabs + Institutions Table */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
          <div className="flex border-b border-slate-800 bg-slate-900/80">
            {STATUS_TABS.map((tab) => {
              const count =
                tab.id === 'PENDING'
                  ? pendingCount
                  : tab.id === 'APPROVED'
                  ? approvedCount
                  : rejectedCount;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 py-3.5 px-4 text-xs sm:text-sm font-semibold text-center transition border-b-2 flex items-center justify-center gap-2 ${
                    isActive
                      ? 'border-purple-500 text-purple-300 bg-purple-950/20'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-800 text-slate-300">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="p-6">
            {filteredInstitutions.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <div className="text-3xl">🏛️</div>
                <h2 className="text-sm font-semibold text-white">
                  No {activeTab.toLowerCase()} institutions
                </h2>
                <p className="text-xs text-slate-400">
                  Institutions in the {activeTab.toLowerCase()} state will appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="pb-3 pr-4">Institution Name</th>
                      <th className="pb-3 px-4">Type</th>
                      <th className="pb-3 px-4">Registration No.</th>
                      <th className="pb-3 px-4">Submitted Date</th>
                      <th className="pb-3 pl-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredInstitutions.map((inst) => {
                      const badge = STATUS_BADGES[inst.status] || STATUS_BADGES.PENDING;
                      const isSelected = selectedInstitution?.id === inst.id;
                      return (
                        <tr
                          key={inst.id}
                          onClick={() => handleSelectRow(inst)}
                          className={`cursor-pointer transition duration-150 ${
                            isSelected ? 'bg-purple-950/30' : 'hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-3.5 pr-4">
                            <span className="font-semibold text-white block">{inst.name}</span>
                            <span className="text-[11px] font-mono text-slate-400">
                              {inst.official_email_domain}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-300 text-xs">
                            {inst.institution_type?.replace(/_/g, ' ')}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-indigo-300">
                            {inst.registration_number}
                          </td>
                          <td className="py-3.5 px-4 text-slate-400 text-xs">
                            {inst.created_at ? new Date(inst.created_at).toLocaleDateString() : 'N/A'}
                          </td>
                          <td className="py-3.5 pl-4 text-right">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badge.cls}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`}></span>
                              <span>{badge.label}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Review Drawer */}
      {selectedInstitution && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/75 backdrop-blur-sm">
          <div className="w-full max-w-xl bg-slate-900 border-l border-slate-800 h-full overflow-y-auto p-6 sm:p-8 space-y-6 shadow-2xl">
            {/* Drawer Header */}
            <div className="flex items-start justify-between border-b border-slate-800 pb-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-purple-400">
                  Institution Review
                </span>
                <h2 className="text-xl font-bold text-white mt-0.5">
                  {selectedInstitution.name}
                </h2>
                <p className="text-xs font-mono text-slate-400 mt-0.5">
                  {selectedInstitution.id}
                </p>
              </div>
              <button
                onClick={handleCloseDrawer}
                disabled={isInFlight}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition disabled:opacity-40"
                aria-label="Close Review Panel"
              >
                ✕
              </button>
            </div>

            {/* APPROVED: On-Chain Whitelist Status & Bypass Warning */}
            {selectedInstitution.status === 'APPROVED' && (
              <div className="space-y-3">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] uppercase font-semibold tracking-wider text-slate-400 block">
                      On-chain whitelist
                    </span>
                    <span className="text-xs font-mono text-slate-300 break-all">
                      {selectedInstitution.wallet_address}
                    </span>
                  </div>

                  {isCheckingWallet ? (
                    <span className="px-3 py-1 rounded-full text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                      Checking chain...
                    </span>
                  ) : walletStatus?.is_whitelisted_onchain ? (
                    <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-700 shrink-0">
                      ✓ Whitelisted
                    </span>
                  ) : walletStatus && !walletStatus.is_whitelisted_onchain ? (
                    <span className="px-3 py-1 rounded-full text-xs font-semibold bg-red-950/80 text-red-300 border border-red-700 shrink-0">
                      ✕ NOT whitelisted
                    </span>
                  ) : (
                    <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-950/80 text-amber-300 border border-amber-700 shrink-0">
                      Unknown
                    </span>
                  )}
                </div>

                {walletCheckError && (
                  <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-800 text-amber-200 text-xs">
                    {walletCheckError}
                  </div>
                )}

                {walletStatus && !walletStatus.is_whitelisted_onchain && (
                  <div className="p-4 rounded-xl bg-red-950/60 border border-red-700 text-red-200 text-xs sm:text-sm space-y-1">
                    <p className="font-bold text-red-300">⚠️ On-Chain Whitelist Mismatch</p>
                    <p className="leading-relaxed">
                      Database says approved but the blockchain does not whitelist this wallet. It was probably approved outside the portal. Issuance will fail.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Approval Success Receipt */}
            {approvalSuccess && (
              <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-700 text-emerald-200 text-xs space-y-2">
                <p className="font-bold text-emerald-300 text-sm">
                  ✓ Approved &amp; Whitelisted On-Chain
                </p>
                <div>
                  <span className="text-slate-400 block">Transaction Hash (tx_hash):</span>
                  <code className="font-mono text-emerald-200 break-all select-all">
                    {approvalSuccess.tx_hash}
                  </code>
                </div>
                <div>
                  <span className="text-slate-400 block">New Custodial Signing Wallet:</span>
                  <code className="font-mono text-indigo-300 break-all select-all">
                    {approvalSuccess.wallet_address}
                  </code>
                </div>
              </div>
            )}

            {/* Action Error */}
            {actionError && (
              <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs sm:text-sm">
                {actionError}
              </div>
            )}

            {/* Submitted Institution Details */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-1 border-b border-slate-800">
                Submitted Application Fields
              </h3>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Name:</span>
                <span className="text-slate-200 font-medium text-right">{selectedInstitution.name}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Type:</span>
                <span className="text-slate-200 font-mono text-right">
                  {selectedInstitution.institution_type}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Website:</span>
                <span className="text-indigo-300 text-right break-all">
                  {selectedInstitution.official_website ? (
                    <a
                      href={selectedInstitution.official_website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {selectedInstitution.official_website} ↗
                    </a>
                  ) : (
                    'Not provided'
                  )}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Email Domain:</span>
                <span className="text-slate-200 font-mono text-right">
                  {selectedInstitution.official_email_domain}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Registration No.:</span>
                <span className="text-indigo-300 font-mono text-right">
                  {selectedInstitution.registration_number}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">GST Number:</span>
                <span className="text-slate-200 font-mono text-right">
                  {selectedInstitution.gst_number || 'Not provided'}
                </span>
              </div>
              <div className="flex flex-col gap-1 pt-1 border-t border-slate-800/70">
                <span className="text-slate-400">Submitted / Active Wallet:</span>
                <code className="text-indigo-300 font-mono text-[11px] break-all bg-slate-900 px-2.5 py-1.5 rounded border border-slate-800">
                  {selectedInstitution.wallet_address}
                </code>
              </div>
              <div className="pt-2">
                {selectedInstitution.proof_document ? (
                  <a
                    href={selectedInstitution.proof_document}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-semibold rounded-lg border border-slate-700 transition"
                  >
                    <span>📄</span>
                    <span>View proof document ↗</span>
                  </a>
                ) : (
                  <span className="text-slate-500">No proof document URL available.</span>
                )}
              </div>
            </div>

            {/* Automated Hints (Advisory Only) */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Automated Verification Hints
                </h3>
                <span className="text-[10px] text-slate-500 italic">Hints only — admin decides</span>
              </div>
              {hints.map((hint) => (
                <div
                  key={hint.label}
                  className={`p-3 rounded-lg border flex items-start gap-2.5 ${
                    hint.passed === true
                      ? 'bg-emerald-950/20 border-emerald-800/60 text-emerald-200'
                      : hint.passed === false
                      ? 'bg-amber-950/30 border-amber-800/60 text-amber-200'
                      : 'bg-slate-900 border-slate-800 text-slate-300'
                  }`}
                >
                  <span className="shrink-0 mt-0.5">
                    {hint.passed === true ? '✓' : hint.passed === false ? '⚠️' : 'ℹ️'}
                  </span>
                  <div>
                    <p className="font-semibold">{hint.label}</p>
                    <p className="text-[11px] opacity-90 mt-0.5">{hint.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Review Metadata (for APPROVED or REJECTED) */}
            {selectedInstitution.status !== 'PENDING' && (
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-2 text-xs">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-1 border-b border-slate-800">
                  Audit Trail
                </h3>
                <div className="flex justify-between">
                  <span className="text-slate-400">Reviewed By:</span>
                  <span className="font-mono text-slate-200">
                    {selectedInstitution.reviewed_by || 'Missing (bypassed portal)'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Reviewed At:</span>
                  <span className="text-slate-200">
                    {selectedInstitution.reviewed_at
                      ? new Date(selectedInstitution.reviewed_at).toLocaleString()
                      : 'Missing (bypassed portal)'}
                  </span>
                </div>
                {selectedInstitution.trust_tier && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Trust Tier:</span>
                    <span className="text-emerald-300 font-semibold">
                      Tier {selectedInstitution.trust_tier}
                    </span>
                  </div>
                )}
                {selectedInstitution.rejection_reason && (
                  <div className="pt-2 border-t border-slate-800">
                    <span className="text-red-400 font-semibold block">Rejection Reason:</span>
                    <p className="text-slate-200 font-mono mt-1">
                      {selectedInstitution.rejection_reason}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* PENDING Controls: Trust Tier + Approve / Reject */}
            {selectedInstitution.status === 'PENDING' && (
              <div className="border-t border-slate-800 pt-5 space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="trust_tier" className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Assign Trust Tier
                  </label>
                  <select
                    id="trust_tier"
                    value={trustTier}
                    disabled={isInFlight}
                    onChange={(e) => setTrustTier(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-50"
                  >
                    {TRUST_TIER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-slate-900">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={handleApprove}
                    disabled={isInFlight}
                    className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-emerald-600/25 transition flex items-center justify-center gap-2"
                  >
                    {isApproving ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                        <span>Whitelisting on the blockchain...</span>
                      </>
                    ) : (
                      <span>✓ Approve &amp; Whitelist</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRejectError(null);
                      setShowRejectModal(true);
                    }}
                    disabled={isInFlight}
                    className="px-5 py-2.5 bg-red-950/70 hover:bg-red-900 border border-red-800 text-red-200 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-semibold rounded-xl transition"
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {showRejectModal && selectedInstitution && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white">Reject Institution</h3>
              <button
                onClick={() => !isRejecting && setShowRejectModal(false)}
                disabled={isRejecting}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-400">
              Provide a clear reason for rejecting <strong className="text-slate-200">{selectedInstitution.name}</strong>.
              This will be shown to the institution on their dashboard.
            </p>

            {rejectError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                {rejectError}
              </div>
            )}

            <form onSubmit={handleRejectSubmit} className="space-y-4">
              <textarea
                rows={3}
                required
                disabled={isRejecting}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Uploaded accreditation proof document is illegible or expired."
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500 resize-none disabled:opacity-50"
              />

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowRejectModal(false)}
                  disabled={isRejecting}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRejecting || !rejectReason.trim()}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition flex items-center gap-1.5"
                >
                  {isRejecting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Rejecting...</span>
                    </>
                  ) : (
                    <span>Confirm Rejection</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;


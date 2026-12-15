import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import institutionService from '../services/institutionService';
import templateService from '../services/templateService';
import bulkIssuanceService from '../services/bulkIssuanceService';
import FileUpload from '../components/FileUpload';

/**
 * InstitutionBulkIssue — /institution/bulk-issue
 *
 * Phase B2 step flow:
 *   Step 1: Choose a Ready certificate template.
 *   Step 2: Upload .xlsx student sheet (or download sample) and run validation.
 *   Step 3: Review up to 3 watermarked certificate previews, tick confirmation,
 *           and see the disabled "Start issuing (coming in a later phase)" button.
 *
 * No files, tokens, or student data are stored in localStorage.
 */
const InstitutionBulkIssue = () => {
  const { currentUser, role, logout } = useAuth();

  const [institution, setInstitution] = useState(null);
  const [readyTemplates, setReadyTemplates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Step 1: Selected template
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  // Step 2: Excel upload & validation
  const [excelFile, setExcelFile] = useState(null);
  const [isDownloadingSample, setIsDownloadingSample] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [headerError, setHeaderError] = useState(null);
  const [validationResult, setValidationResult] = useState(null);

  // Step 3: Previews & confirmation
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [enlargedPreview, setEnlargedPreview] = useState(null);
  const [previewConfirmed, setPreviewConfirmed] = useState(false);

  const loadInitialData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const inst = await institutionService.getMyInstitution();
      setInstitution(inst);
      if (inst && inst.status === 'APPROVED') {
        const allTemplates = await templateService.list();
        const ready = (allTemplates || []).filter((t) => t.is_ready);
        setReadyTemplates(ready);
        if (ready.length > 0) {
          setSelectedTemplateId(ready[0].id);
        }
      }
    } catch (err) {
      setLoadError(err.response?.data?.detail || 'Failed to load templates for bulk issuance.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const mapApiError = (err, fallbackMsg) => {
    const httpStatus = err.response?.status;
    const code = err.response?.data?.code;
    const detail = err.response?.data?.detail;

    if (httpStatus === 429 || code === 'RATE_LIMITED') {
      return 'Too many requests, please try again later.';
    }
    if (httpStatus === 403 || code === 'FORBIDDEN') {
      return detail || 'Only approved institutions can use bulk issuance.';
    }
    return detail || fallbackMsg;
  };

  const handleDownloadSample = async () => {
    setIsDownloadingSample(true);
    setHeaderError(null);
    try {
      await bulkIssuanceService.downloadSampleSheet();
    } catch (err) {
      setHeaderError(mapApiError(err, 'Could not download sample Excel sheet.'));
    } finally {
      setIsDownloadingSample(false);
    }
  };

  const handleValidateFile = async () => {
    if (!selectedTemplateId) {
      setHeaderError('Please select a ready template first.');
      return;
    }
    if (!excelFile) {
      setHeaderError('Please upload an .xlsx Excel file first.');
      return;
    }

    setIsValidating(true);
    setHeaderError(null);
    setValidationResult(null);
    setPreviewData(null);
    setPreviewError(null);
    setPreviewConfirmed(false);

    try {
      const res = await bulkIssuanceService.validateExcel(selectedTemplateId, excelFile);
      setValidationResult(res);
    } catch (err) {
      setHeaderError(mapApiError(err, 'Failed to validate Excel file.'));
    } finally {
      setIsValidating(false);
    }
  };

  const handleShowPreview = async () => {
    if (!selectedTemplateId || !excelFile) return;

    setIsGeneratingPreview(true);
    setPreviewError(null);
    setPreviewData(null);
    setPreviewConfirmed(false);

    try {
      const res = await bulkIssuanceService.previewCertificates(selectedTemplateId, excelFile);
      setPreviewData(res);
    } catch (err) {
      setPreviewError(mapApiError(err, 'Failed to generate certificate previews.'));
    } finally {
      setIsGeneratingPreview(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Loading Bulk Issuance workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <Link to="/institutions/dashboard" className="flex items-center space-x-3 group">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30 group-hover:bg-indigo-500 transition">
              E
            </div>
            <div>
              <span className="font-bold text-white text-base tracking-tight">Educhain</span>
              <span className="text-xs text-slate-400 block -mt-0.5">Bulk Certificate Issuance</span>
            </div>
          </Link>

          <div className="flex items-center space-x-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border bg-indigo-950/60 border-indigo-800 text-indigo-300">
              <span className="w-2 h-2 rounded-full bg-indigo-400"></span>
              <span>{role || currentUser?.role || 'ISSUER'}</span>
            </div>
            <Link
              to="/institutions/dashboard"
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition"
            >
              ← Institution Dashboard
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
      <main className="flex-1 max-w-5xl w-full mx-auto p-6 md:p-8 space-y-6">
        {loadError ? (
          <div className="p-6 rounded-2xl bg-red-950/50 border border-red-800 text-red-200 text-sm flex items-center justify-between">
            <span>{loadError}</span>
            <button onClick={loadInitialData} className="px-4 py-2 bg-red-900/70 hover:bg-red-800 rounded-xl text-xs font-semibold">
              Retry
            </button>
          </div>
        ) : !institution || institution.status !== 'APPROVED' ? (
          /* Non-approved institution block */
          <div className="bg-amber-950/30 border border-amber-800/80 rounded-2xl p-8 text-center space-y-4 shadow-xl">
            <div className="text-3xl">🔒</div>
            <h1 className="text-xl font-bold text-amber-200">Approved Institution Required</h1>
            <p className="text-sm text-slate-300 max-w-md mx-auto">
              Only admin-approved institutions can validate Excel sheets and preview bulk certificates.
              {institution ? ` Your current status is ${institution.status}.` : ''}
            </p>
            <Link
              to="/institutions/dashboard"
              className="inline-block px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition"
            >
              Return to Institution Dashboard
            </Link>
          </div>
        ) : readyTemplates.length === 0 ? (
          /* Empty state: no Ready templates yet */
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center space-y-4 shadow-xl">
            <div className="text-4xl">🖼️</div>
            <h1 className="text-xl font-bold text-white">No Ready Certificate Templates</h1>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              You need at least one template with <strong>NAME</strong>, <strong>ROLL_NO</strong>, and <strong>QR</strong> fields saved before you can validate an Excel sheet.
            </p>
            <Link
              to="/institution/templates"
              className="inline-block px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg transition"
            >
              Set Up a Template →
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Hero Banner */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                Bulk Issuance • Phase B2
              </span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-1">
                Validate Student Excel &amp; Preview Certificates
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Check your spreadsheet for errors and inspect watermarked previews of the first 3 certificates before issuing.
              </p>
            </div>

            {/* STEP 1: Choose Template */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white">Step 1: Choose a Ready Template</h2>
                <Link to="/institution/templates" className="text-xs text-indigo-400 hover:underline">
                  Manage Templates →
                </Link>
              </div>

              <select
                value={selectedTemplateId}
                onChange={(e) => {
                  setSelectedTemplateId(e.target.value);
                  setValidationResult(null);
                  setPreviewData(null);
                  setHeaderError(null);
                  setPreviewError(null);
                  setPreviewConfirmed(false);
                }}
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {readyTemplates.map((t) => (
                  <option key={t.id} value={t.id} className="bg-slate-900">
                    {t.name} ({t.width_px} × {t.height_px} px • {t.fields?.length || 0} fields)
                  </option>
                ))}
              </select>
            </section>

            {/* STEP 2: Upload Excel & Validate */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">Step 2: Upload Student Excel (.xlsx)</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Max 2 MB, max 500 rows. Formulas are never evaluated, and the Excel file is never saved.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadSample}
                  disabled={isDownloadingSample}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition shrink-0"
                >
                  {isDownloadingSample ? 'Downloading...' : '⬇ Download sample Excel'}
                </button>
              </div>

              {headerError && (
                <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs sm:text-sm">
                  {headerError}
                </div>
              )}

              <FileUpload
                id="bulk_excel_file"
                label="Student Records Spreadsheet (.xlsx)"
                hint="Required columns: student_email, student_name, roll_no, course, grade, issue_date (YYYY-MM-DD)"
                accept=".xlsx"
                file={excelFile}
                disabled={isValidating || isGeneratingPreview}
                onChange={(file) => {
                  setExcelFile(file);
                  setValidationResult(null);
                  setPreviewData(null);
                  setHeaderError(null);
                  setPreviewError(null);
                  setPreviewConfirmed(false);
                }}
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleValidateFile}
                  disabled={!excelFile || isValidating || isGeneratingPreview}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition flex items-center gap-2"
                >
                  {isValidating ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Checking file...</span>
                    </>
                  ) : (
                    <span>✓ Check my file</span>
                  )}
                </button>
              </div>

              {/* Validation Summary & Row Errors Table */}
              {validationResult && (
                <div className="border-t border-slate-800 pt-5 space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-center">
                      <span className="text-xl font-bold text-white block">{validationResult.total_rows}</span>
                      <span className="text-[11px] uppercase font-semibold text-slate-400">Total Rows</span>
                    </div>
                    <div className="bg-emerald-950/30 border border-emerald-800/70 rounded-xl p-4 text-center">
                      <span className="text-xl font-bold text-emerald-300 block">{validationResult.valid_rows}</span>
                      <span className="text-[11px] uppercase font-semibold text-emerald-200/80">Valid Rows</span>
                    </div>
                    <div className="bg-red-950/30 border border-red-800/70 rounded-xl p-4 text-center">
                      <span className="text-xl font-bold text-red-300 block">{validationResult.invalid_rows}</span>
                      <span className="text-[11px] uppercase font-semibold text-red-200/80">Invalid Rows</span>
                    </div>
                  </div>

                  {validationResult.errors && validationResult.errors.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-amber-300">
                        ⚠️ Rows with errors will be skipped when generating previews or issuing:
                      </p>
                      <div className="overflow-x-auto max-h-64 overflow-y-auto border border-slate-800 rounded-xl bg-slate-950">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-900 text-slate-400 uppercase text-[11px] sticky top-0">
                            <tr>
                              <th className="py-2.5 px-4">Row #</th>
                              <th className="py-2.5 px-4">Column</th>
                              <th className="py-2.5 px-4">Error Message</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {validationResult.errors.map((err, idx) => (
                              <tr key={`${err.row_number}-${err.column}-${idx}`}>
                                <td className="py-2.5 px-4 font-mono text-amber-300">{err.row_number}</td>
                                <td className="py-2.5 px-4 font-mono text-slate-300">{err.column}</td>
                                <td className="py-2.5 px-4 text-red-300">{err.message}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {validationResult.valid_rows > 0 && (
                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={handleShowPreview}
                        disabled={isGeneratingPreview}
                        className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-emerald-600/25 transition flex items-center gap-2"
                      >
                        {isGeneratingPreview ? (
                          <>
                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                            <span>Rendering Previews...</span>
                          </>
                        ) : (
                          <span>🖼️ Show preview (first {Math.min(3, validationResult.valid_rows)})</span>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* STEP 3: Previews & Confirmation */}
            {(previewError || previewData) && (
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
                <div>
                  <h2 className="text-base font-bold text-white">Step 3: Certificate Previews</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Watermarked previews of the first {previewData?.previews?.length || 0} valid row(s). Click any preview to enlarge.
                  </p>
                </div>

                {previewError && (
                  <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs sm:text-sm">
                    {previewError}
                  </div>
                )}

                {previewData && (
                  <>
                    {previewData.invalid_rows > 0 && (
                      <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-800/80 text-amber-200 text-xs">
                        ⚠️ <strong>{previewData.invalid_rows}</strong> row(s) had errors — rows with errors will be skipped.
                      </div>
                    )}

                    {previewData.warnings && previewData.warnings.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-800/80 text-amber-200 text-xs space-y-1">
                        {previewData.warnings.map((w, idx) => (
                          <p key={idx}>⚠️ {w}</p>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {previewData.previews.map((p) => (
                        <div
                          key={p.row_number}
                          onClick={() => setEnlargedPreview(p)}
                          className="cursor-pointer bg-slate-950 border border-slate-800 hover:border-indigo-500 rounded-xl overflow-hidden transition group shadow-lg"
                        >
                          <img
                            src={p.image_data_uri}
                            alt={`Preview for row ${p.row_number}`}
                            className="w-full h-44 object-contain bg-slate-950 group-hover:opacity-95"
                          />
                          <div className="p-3 border-t border-slate-800 text-xs space-y-0.5">
                            <p className="font-semibold text-white truncate">{p.student_name}</p>
                            <p className="text-slate-400 truncate">{p.course}</p>
                            <p className="text-[10px] font-mono text-indigo-400">Row #{p.row_number} • Click to enlarge</p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-slate-800 pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <label className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={previewConfirmed}
                          onChange={(e) => setPreviewConfirmed(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>I checked the preview</span>
                      </label>

                      <button
                        type="button"
                        disabled
                        className="px-5 py-2.5 bg-slate-800 text-slate-400 text-xs sm:text-sm font-semibold rounded-xl border border-slate-700 cursor-not-allowed opacity-70"
                        title="Job execution is coming in Phase B4/B5"
                      >
                        Start issuing (coming in a later phase)
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </main>

      {/* Enlarged Preview Lightbox */}
      {enlargedPreview && (
        <div
          onClick={() => setEnlargedPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
              <div className="text-xs sm:text-sm">
                <span className="font-bold text-white">{enlargedPreview.student_name}</span>
                <span className="text-slate-400 ml-2">({enlargedPreview.course})</span>
              </div>
              <button
                type="button"
                onClick={() => setEnlargedPreview(null)}
                className="text-slate-400 hover:text-white px-2 py-1"
              >
                ✕
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex justify-center">
              <img
                src={enlargedPreview.image_data_uri}
                alt={`Enlarged preview for ${enlargedPreview.student_name}`}
                className="max-h-[75vh] w-auto object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InstitutionBulkIssue;

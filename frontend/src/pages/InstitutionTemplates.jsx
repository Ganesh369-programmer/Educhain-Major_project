import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import institutionService from '../services/institutionService';
import templateService from '../services/templateService';
import FileUpload from '../components/FileUpload';
import TemplateFieldEditor from '../components/TemplateFieldEditor';

/**
 * Small authenticated thumbnail component that fetches the owner-only template
 * image via Bearer token and cleans up the Blob URL on unmount.
 */
const TemplateThumbnail = ({ templateId, name }) => {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    let active = true;
    let objUrl = null;
    templateService
      .fetchImageObjectUrl(templateId)
      .then((url) => {
        objUrl = url;
        if (active) setSrc(url);
      })
      .catch(() => {});

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [templateId]);

  if (!src) {
    return (
      <div className="w-full h-36 bg-slate-950 border-b border-slate-800 flex items-center justify-center text-slate-600 text-2xl">
        📜
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      className="w-full h-36 object-cover border-b border-slate-800 bg-slate-950"
    />
  );
};

const InstitutionTemplates = () => {
  const { currentUser, role, logout } = useAuth();

  const [institution, setInstitution] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Active editor template (null = list view)
  const [editingTemplate, setEditingTemplate] = useState(null);

  // Upload modal state
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadName, setUploadName] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const inst = await institutionService.getMyInstitution();
      setInstitution(inst);
      if (inst && inst.status === 'APPROVED') {
        const list = await templateService.list();
        setTemplates(list);
      }
    } catch (err) {
      setLoadError(err.response?.data?.detail || 'Failed to load certificate templates.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!uploadName.trim()) {
      setUploadError('Please enter a template name.');
      return;
    }
    if (!uploadFile) {
      setUploadError('Please select a PNG or JPG certificate image (min 1200 px wide).');
      return;
    }

    setIsUploading(true);
    setUploadError(null);

    try {
      const created = await templateService.upload(uploadName.trim(), uploadFile);
      setTemplates((prev) => [created, ...prev]);
      setShowUploadForm(false);
      setUploadName('');
      setUploadFile(null);
      // Open the newly uploaded template directly in the field editor
      setEditingTemplate(created);
    } catch (err) {
      setUploadError(
        err.response?.data?.detail || 'Upload failed. Ensure the image is a valid PNG/JPG at least 1200 px wide and under 5 MB.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await templateService.remove(deleteTarget.id);
      setTemplates((prev) => prev.filter((t) => t.id !== deleteTarget.id));
      if (editingTemplate?.id === deleteTarget.id) {
        setEditingTemplate(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err.response?.data?.detail || 'Failed to delete template.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 text-sm">Loading certificate templates...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <Link to="/institutions/dashboard" className="flex items-center space-x-3 group">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-indigo-500/30 group-hover:bg-indigo-500 transition">
              E
            </div>
            <div>
              <span className="font-bold text-white text-base tracking-tight">Educhain</span>
              <span className="text-xs text-slate-400 block -mt-0.5">Certificate Templates</span>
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
      <main className="flex-1 max-w-6xl w-full mx-auto p-6 md:p-8 space-y-6">
        {loadError ? (
          <div className="p-6 rounded-2xl bg-red-950/50 border border-red-800 text-red-200 text-sm flex items-center justify-between">
            <span>{loadError}</span>
            <button onClick={loadData} className="px-4 py-2 bg-red-900/70 hover:bg-red-800 rounded-xl text-xs font-semibold">
              Retry
            </button>
          </div>
        ) : !institution || institution.status !== 'APPROVED' ? (
          /* Non-approved institution block */
          <div className="bg-amber-950/30 border border-amber-800/80 rounded-2xl p-8 text-center space-y-4 shadow-xl">
            <div className="text-3xl">🔒</div>
            <h1 className="text-xl font-bold text-amber-200">
              Approved Institution Required
            </h1>
            <p className="text-sm text-slate-300 max-w-md mx-auto">
              Only admin-approved institutions can upload and configure certificate templates.
              {institution ? ` Your current status is ${institution.status}.` : ' Please register your institution first.'}
            </p>
            <Link
              to="/institutions/dashboard"
              className="inline-block px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition"
            >
              Return to Institution Dashboard
            </Link>
          </div>
        ) : editingTemplate ? (
          /* Field Editor View */
          <TemplateFieldEditor
            template={editingTemplate}
            onBack={() => setEditingTemplate(null)}
            onSaved={(updated) => {
              setEditingTemplate(updated);
              setTemplates((prev) =>
                prev.map((t) => (t.id === updated.id ? updated : t))
              );
            }}
          />
        ) : (
          /* Template List View */
          <div className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                  Bulk Issuance • Step 1 &amp; 2
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-1">
                  Certificate Templates
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                  Upload your official certificate design (PNG/JPG, min 1200 px wide) and place fields for Name, Roll No, and QR code.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setUploadError(null);
                  setShowUploadForm(true);
                }}
                disabled={templates.length >= 10}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition shrink-0"
              >
                + Upload new template
              </button>
            </div>

            {templates.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4 shadow-xl">
                <div className="text-4xl">🖼️</div>
                <h2 className="text-lg font-bold text-white">No certificate templates yet</h2>
                <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
                  Upload a blank certificate background image to start placing dynamic student fields.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setUploadError(null);
                    setShowUploadForm(true);
                  }}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl shadow-lg transition"
                >
                  Upload First Template
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl overflow-hidden shadow-xl flex flex-col justify-between transition"
                  >
                    <div>
                      <TemplateThumbnail templateId={tpl.id} name={tpl.name} />
                      <div className="p-5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-base font-bold text-white truncate" title={tpl.name}>
                            {tpl.name}
                          </h3>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                              tpl.is_ready
                                ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700'
                                : 'bg-amber-950/70 text-amber-300 border-amber-700'
                            }`}
                          >
                            {tpl.is_ready ? 'Ready' : 'Not ready'}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-400">
                          {tpl.width_px} × {tpl.height_px} px • {tpl.fields?.length || 0} fields
                        </p>
                        {!tpl.is_ready && tpl.missing_fields?.length > 0 && (
                          <p className="text-[11px] text-amber-300/90">
                            Missing: {tpl.missing_fields.join(', ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingTemplate(tpl)}
                        className="flex-1 py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl transition"
                      >
                        Edit Fields
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget(tpl);
                        }}
                        className="py-2 px-3 bg-red-950/60 hover:bg-red-900 border border-red-800/80 text-red-300 hover:text-white text-xs font-semibold rounded-xl transition"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Upload Template Modal */}
      {showUploadForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-bold text-white">Upload Certificate Template</h2>
              <button
                type="button"
                onClick={() => !isUploading && setShowUploadForm(false)}
                disabled={isUploading}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            {uploadError && (
              <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                {uploadError}
              </div>
            )}

            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="template_name" className="block text-xs font-medium text-slate-300">
                  Template Name <span className="text-red-400">*</span>
                </label>
                <input
                  id="template_name"
                  type="text"
                  required
                  disabled={isUploading}
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  placeholder="e.g. B.E. Convocation Certificate 2026"
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <FileUpload
                id="template_image_file"
                label={
                  <span>
                    Certificate Background Image <span className="text-red-400">*</span>
                  </span>
                }
                hint="PNG or JPG only, max 5 MB, minimum width 1200 px (EXIF metadata is stripped automatically)."
                accept=".png,.jpg,.jpeg"
                file={uploadFile}
                disabled={isUploading}
                onChange={(f) => {
                  setUploadFile(f);
                  if (uploadError) setUploadError(null);
                }}
              />

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowUploadForm(false)}
                  disabled={isUploading}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition flex items-center gap-2"
                >
                  {isUploading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <span>Upload &amp; Open Editor →</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">Delete Template?</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Are you sure you want to delete <strong className="text-slate-200">{deleteTarget.name}</strong>?
              The template image and all saved field positions will be permanently removed.
            </p>
            {deleteError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl border border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={isDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition"
              >
                {isDeleting ? 'Deleting...' : 'Delete Template'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InstitutionTemplates;

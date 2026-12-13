import React, { useState, useEffect, useRef } from 'react';
import templateService from '../services/templateService';

/**
 * Field types supported by Bulk Issuance Phase B1.
 * `required` indicates fields needed before a template is marked Ready.
 */
const FIELD_TYPE_META = [
  { type: 'NAME', label: 'Student Name', sample: 'Ravi Patil', required: true },
  { type: 'ROLL_NO', label: 'Roll No', sample: '241042001', required: true },
  { type: 'COURSE', label: 'Course', sample: 'B.E. Computer Engineering', required: false },
  { type: 'GRADE', label: 'Grade', sample: 'A+', required: false },
  { type: 'DATE', label: 'Issue Date', sample: '2026-06-30', required: false },
  { type: 'QR', label: 'QR Code', sample: 'QR', required: true },
  { type: 'CUSTOM', label: 'Custom Field', sample: 'Custom Value', required: false },
];

const getSampleText = (field) => {
  if (field.field_type === 'CUSTOM') {
    return field.column_name ? `{${field.column_name}}` : '{custom}';
  }
  const meta = FIELD_TYPE_META.find((m) => m.type === field.field_type);
  return meta ? meta.sample : field.field_type;
};

/**
 * TemplateFieldEditor
 *
 * Interactive drag-and-drop & corner-resize editor for placing certificate fields.
 * - All box coordinates (x_pct, y_pct, w_pct, h_pct) are stored in PERCENT (0-100)
 *   of the image so they work identically on any screen size or output PDF resolution.
 * - QR boxes are constrained to stay square in actual image pixels while resizing.
 * - On mobile (< 768px), editing is disabled and a notice is shown.
 */
const TemplateFieldEditor = ({ template, onBack, onSaved }) => {
  const [fields, setFields] = useState(() =>
    (template.fields || []).map((f, idx) => ({ ...f, _localKey: f.id || `init-${idx}` }))
  );
  const [selectedKey, setSelectedKey] = useState(null);
  const [imageUrl, setImageUrl] = useState(null);
  const [imageError, setImageError] = useState(null);
  const [imageDisplayHeight, setImageDisplayHeight] = useState(500);

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  // Track active pointer drag or resize operation
  const containerRef = useRef(null);
  const dragStateRef = useRef(null);

  // Detect screen width for mobile view-only guard
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Load private template image using authenticated Blob fetch
  useEffect(() => {
    let active = true;
    let objectUrl = null;

    const loadImg = async () => {
      setImageError(null);
      try {
        objectUrl = await templateService.fetchImageObjectUrl(template.id);
        if (active) setImageUrl(objectUrl);
      } catch {
        if (active) setImageError('Could not load template image. Please refresh and try again.');
      }
    };

    loadImg();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [template.id]);

  // Keep rendered height in sync so sample text font-size (font_size_pct) scales realistically
  useEffect(() => {
    const updateHeight = () => {
      if (containerRef.current) {
        setImageDisplayHeight(containerRef.current.clientHeight || 500);
      }
    };
    updateHeight();
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [imageUrl]);

  // Pointer move / up handlers for smooth drag and corner resize
  useEffect(() => {
    const handlePointerMove = (e) => {
      const ds = dragStateRef.current;
      if (!ds || !containerRef.current) return;

      const rect = containerRef.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const dxPct = ((e.clientX - ds.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - ds.startY) / rect.height) * 100;

      setFields((prev) =>
        prev.map((f) => {
          if (f._localKey !== ds.key) return f;

          if (ds.mode === 'drag') {
            const newX = Math.max(0, Math.min(100 - f.w_pct, ds.origX + dxPct));
            const newY = Math.max(0, Math.min(100 - f.h_pct, ds.origY + dyPct));
            return {
              ...f,
              x_pct: Number(newX.toFixed(2)),
              y_pct: Number(newY.toFixed(2)),
            };
          }

          // Resize mode (bottom-right corner handle)
          if (f.field_type === 'QR') {
            // Keep QR square in actual pixels: use the same screen-pixel delta on both axes
            const rawPxW = ((ds.origW / 100) * rect.width) + (e.clientX - ds.startX);
            const maxPxW = Math.min(
              ((100 - f.x_pct) / 100) * rect.width,
              ((100 - f.y_pct) / 100) * rect.height
            );
            const clampedPx = Math.max(28, Math.min(maxPxW, rawPxW));
            const newW = (clampedPx / rect.width) * 100;
            const newH = (clampedPx / rect.height) * 100;
            return {
              ...f,
              w_pct: Number(newW.toFixed(2)),
              h_pct: Number(newH.toFixed(2)),
            };
          }

          const newW = Math.max(5, Math.min(100 - f.x_pct, ds.origW + dxPct));
          const newH = Math.max(3, Math.min(100 - f.y_pct, ds.origH + dyPct));
          return {
            ...f,
            w_pct: Number(newW.toFixed(2)),
            h_pct: Number(newH.toFixed(2)),
          };
        })
      );
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const startDrag = (e, field) => {
    if (isMobile) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedKey(field._localKey);
    setSaveSuccess(null);
    setSaveError(null);
    dragStateRef.current = {
      mode: 'drag',
      key: field._localKey,
      startX: e.clientX,
      startY: e.clientY,
      origX: field.x_pct,
      origY: field.y_pct,
    };
  };

  const startResize = (e, field) => {
    if (isMobile) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedKey(field._localKey);
    setSaveSuccess(null);
    setSaveError(null);
    dragStateRef.current = {
      mode: 'resize',
      key: field._localKey,
      startX: e.clientX,
      startY: e.clientY,
      origW: field.w_pct,
      origH: field.h_pct,
    };
  };

  const handleAddField = (fieldType) => {
    if (isMobile) return;
    setSaveSuccess(null);
    setSaveError(null);

    const existingCount = fields.filter((f) => f.field_type === fieldType).length;
    if (fieldType !== 'CUSTOM' && existingCount >= 1) return;
    if (fieldType === 'CUSTOM' && existingCount >= 5) return;

    let defaultW = 28;
    let defaultH = 7;
    if (fieldType === 'QR') {
      // Compute square percentage dimensions based on template pixel aspect ratio
      const qrPx = Math.round(Math.min(template.width_px, template.height_px) * 0.14);
      defaultW = Number(((qrPx / template.width_px) * 100).toFixed(2));
      defaultH = Number(((qrPx / template.height_px) * 100).toFixed(2));
    }

    const offset = (fields.length % 5) * 4;
    const newField = {
      _localKey: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      field_type: fieldType,
      column_name: fieldType === 'CUSTOM' ? `custom_${existingCount + 1}` : null,
      x_pct: Math.min(100 - defaultW, 10 + offset),
      y_pct: Math.min(100 - defaultH, 15 + offset),
      w_pct: defaultW,
      h_pct: defaultH,
      font_size_pct: 2.5,
      font_color: '#1a1a1a',
      alignment: 'LEFT',
    };

    setFields((prev) => [...prev, newField]);
    setSelectedKey(newField._localKey);
  };

  const updateSelectedField = (updates) => {
    setSaveSuccess(null);
    setSaveError(null);
    setFields((prev) =>
      prev.map((f) => (f._localKey === selectedKey ? { ...f, ...updates } : f))
    );
  };

  const deleteSelectedField = () => {
    setSaveSuccess(null);
    setSaveError(null);
    setFields((prev) => prev.filter((f) => f._localKey !== selectedKey));
    setSelectedKey(null);
  };

  const handleSaveFields = async () => {
    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    const payload = fields.map((f) => ({
      field_type: f.field_type,
      ...(f.field_type === 'CUSTOM' ? { column_name: (f.column_name || '').trim() } : {}),
      x_pct: Number(f.x_pct),
      y_pct: Number(f.y_pct),
      w_pct: Number(f.w_pct),
      h_pct: Number(f.h_pct),
      font_size_pct: Number(f.font_size_pct || 2.5),
      font_color: f.font_color || '#1a1a1a',
      alignment: f.alignment || 'LEFT',
    }));

    try {
      const updated = await templateService.saveFields(template.id, payload);
      setFields(
        (updated.fields || []).map((f, idx) => ({ ...f, _localKey: f.id || `saved-${idx}` }))
      );
      setSaveSuccess(
        updated.is_ready
          ? 'Fields saved! This template is Ready for bulk issuance.'
          : 'Fields saved, but required fields are still missing.'
      );
      if (onSaved) onSaved(updated);
    } catch (err) {
      setSaveError(
        err.response?.data?.detail || 'Could not save fields. Please check field values and try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const selectedField = fields.find((f) => f._localKey === selectedKey) || null;
  const presentTypes = new Set(fields.map((f) => f.field_type));
  const missingRequired = ['NAME', 'ROLL_NO', 'QR'].filter((t) => !presentTypes.has(t));
  const isReady = missingRequired.length === 0;

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl border border-slate-700 transition"
          >
            ← All Templates
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-white">{template.name}</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  isReady
                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700'
                    : 'bg-amber-950/70 text-amber-300 border-amber-700'
                }`}
              >
                {isReady ? 'Ready' : 'Not ready'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {template.width_px} × {template.height_px} px • Positions stored in %
            </p>
          </div>
        </div>

        {!isMobile && (
          <button
            type="button"
            onClick={handleSaveFields}
            disabled={isSaving}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2"
          >
            {isSaving ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                <span>Saving...</span>
              </>
            ) : (
              <span>💾 Save Fields</span>
            )}
          </button>
        )}
      </div>

      {/* Readiness Warning Banner */}
      {!isReady && (
        <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-800/80 text-amber-200 text-xs sm:text-sm flex items-start gap-3">
          <span className="text-lg">⚠️</span>
          <div>
            <p className="font-semibold text-amber-300">Template Not Ready Yet</p>
            <p className="text-xs text-amber-200/90 mt-0.5">
              Place and save the missing required fields before using this template:{' '}
              <strong className="font-mono">{missingRequired.join(', ')}</strong>
            </p>
          </div>
        </div>
      )}

      {/* Mobile View-Only Notice */}
      {isMobile && (
        <div className="p-4 rounded-xl bg-indigo-950/50 border border-indigo-800 text-indigo-200 text-xs">
          📱 <strong>View-only on small screens:</strong> Please use a larger screen (tablet or desktop) to drag, resize, and edit field positions.
        </div>
      )}

      {/* Feedback Banners */}
      {saveError && (
        <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs sm:text-sm">
          {saveError}
        </div>
      )}
      {saveSuccess && (
        <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-800 text-emerald-200 text-xs sm:text-sm">
          {saveSuccess}
        </div>
      )}

      {/* Main Editor Grid: Canvas (left/wide) + Sidebar Controls (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Template Canvas */}
        <div className="lg:col-span-3 bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl">
          {imageError ? (
            <div className="py-16 text-center text-xs text-red-300">{imageError}</div>
          ) : !imageUrl ? (
            <div className="py-20 flex flex-col items-center space-y-3">
              <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-xs text-slate-400">Loading template image...</p>
            </div>
          ) : (
            <div
              ref={containerRef}
              onClick={() => setSelectedKey(null)}
              className="relative w-full overflow-hidden rounded-lg border border-slate-700 bg-slate-950 select-none"
            >
              <img
                src={imageUrl}
                alt={template.name}
                onLoad={() => {
                  if (containerRef.current) {
                    setImageDisplayHeight(containerRef.current.clientHeight || 500);
                  }
                }}
                draggable={false}
                className="w-full h-auto block pointer-events-none"
              />

              {/* Placed Field Boxes */}
              {fields.map((field) => {
                const isSelected = field._localKey === selectedKey;
                const isQr = field.field_type === 'QR';
                const computedFontPx = Math.max(
                  10,
                  ((field.font_size_pct || 2.5) / 100) * imageDisplayHeight
                );
                const justifyClass =
                  field.alignment === 'CENTER'
                    ? 'justify-center text-center'
                    : field.alignment === 'RIGHT'
                    ? 'justify-end text-right'
                    : 'justify-start text-left';

                return (
                  <div
                    key={field._localKey}
                    onPointerDown={(e) => startDrag(e, field)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedKey(field._localKey);
                    }}
                    style={{
                      left: `${field.x_pct}%`,
                      top: `${field.y_pct}%`,
                      width: `${field.w_pct}%`,
                      height: `${field.h_pct}%`,
                    }}
                    className={`absolute flex items-center px-1.5 overflow-hidden transition-shadow ${
                      isMobile ? 'cursor-default' : 'cursor-move'
                    } ${
                      isSelected
                        ? 'border-2 border-indigo-500 bg-indigo-500/20 ring-2 ring-indigo-400/50 z-10'
                        : 'border-2 border-dashed border-emerald-500/80 bg-emerald-500/10 hover:border-indigo-400'
                    } ${isQr ? 'justify-center' : justifyClass}`}
                  >
                    {isQr ? (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-white/85 text-slate-900 font-mono text-[10px] font-bold">
                        <span>QR</span>
                      </div>
                    ) : (
                      <span
                        style={{
                          color: field.font_color || '#1a1a1a',
                          fontSize: `${computedFontPx}px`,
                          lineHeight: 1.1,
                        }}
                        className="font-semibold truncate w-full pointer-events-none"
                      >
                        {getSampleText(field)}
                      </span>
                    )}

                    {/* Bottom-right Corner Resize Handle */}
                    {!isMobile && (
                      <div
                        onPointerDown={(e) => startResize(e, field)}
                        title="Drag to resize"
                        className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-indigo-500 hover:bg-indigo-400 cursor-nwse-resize rounded-tl-sm border-t border-l border-white/60"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sidebar: Add Field Buttons + Selected Field Controls */}
        <div className="space-y-4">
          {/* Field Palette */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-xl">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Add Field to Template
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
              {FIELD_TYPE_META.map((meta) => {
                const count = fields.filter((f) => f.field_type === meta.type).length;
                const isDisabled =
                  isMobile || (meta.type === 'CUSTOM' ? count >= 5 : count >= 1);

                return (
                  <button
                    key={meta.type}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleAddField(meta.type)}
                    className="w-full px-3 py-2 rounded-xl border text-left text-xs font-medium transition flex items-center justify-between bg-slate-950 border-slate-800 hover:border-indigo-500/70 text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <span>
                      + {meta.label}
                      {meta.required && <span className="text-red-400 ml-1">*</span>}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {meta.type === 'CUSTOM' ? `${count}/5` : count ? 'Added' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Box Properties */}
          {selectedField && !isMobile && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                  Selected: {selectedField.field_type}
                </h3>
                <button
                  type="button"
                  onClick={deleteSelectedField}
                  className="text-xs text-red-400 hover:text-red-300 font-semibold"
                >
                  Delete Box
                </button>
              </div>

              {selectedField.field_type === 'CUSTOM' && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-400">
                    Excel Column Name
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={selectedField.column_name || ''}
                    onChange={(e) =>
                      updateSelectedField({
                        column_name: e.target.value.replace(/[^A-Za-z0-9_]/g, ''),
                      })
                    }
                    placeholder="e.g. cgpa"
                    className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              )}

              {/* Font / Alignment controls (hidden for QR) */}
              {selectedField.field_type !== 'QR' && (
                <>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-400">
                      Font Size (% of height): {selectedField.font_size_pct}%
                    </label>
                    <input
                      type="range"
                      min="0.5"
                      max="10"
                      step="0.25"
                      value={selectedField.font_size_pct || 2.5}
                      onChange={(e) =>
                        updateSelectedField({ font_size_pct: parseFloat(e.target.value) })
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-400">
                      Font Color (Hex)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={selectedField.font_color || '#1a1a1a'}
                        onChange={(e) => updateSelectedField({ font_color: e.target.value })}
                        className="w-9 h-8 rounded bg-slate-950 border border-slate-800 cursor-pointer"
                      />
                      <input
                        type="text"
                        maxLength={7}
                        value={selectedField.font_color || '#1a1a1a'}
                        onChange={(e) => updateSelectedField({ font_color: e.target.value })}
                        className="flex-1 px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-400">
                      Alignment
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {['LEFT', 'CENTER', 'RIGHT'].map((align) => (
                        <button
                          key={align}
                          type="button"
                          onClick={() => updateSelectedField({ alignment: align })}
                          className={`py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                            selectedField.alignment === align
                              ? 'bg-indigo-600 border-indigo-500 text-white'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {align}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-500 grid grid-cols-2 gap-1">
                <span>X: {selectedField.x_pct}%</span>
                <span>Y: {selectedField.y_pct}%</span>
                <span>W: {selectedField.w_pct}%</span>
                <span>H: {selectedField.h_pct}%</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TemplateFieldEditor;

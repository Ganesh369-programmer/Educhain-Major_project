import React, { useState, useRef } from 'react';

/**
 * FileUpload — Reusable drag-and-drop + click-to-browse file upload zone.
 *
 * Props:
 *   file          — currently selected File object (or null)
 *   onChange(file)— callback called with the new File (or null on clear)
 *   accept        — MIME/extension string forwarded to <input> (default: ".pdf,.png,.jpg,.jpeg")
 *   label         — heading displayed above the drop zone (string or ReactNode)
 *   hint          — helper text shown in the idle state
 *   error         — field-level error string (optional)
 *   disabled      — prevents interaction when true
 *   id            — id for the hidden <input>
 */
const FileUpload = ({
  file,
  onChange,
  accept = '.pdf,.png,.jpg,.jpeg',
  label = 'Upload Document',
  hint = 'PDF, PNG or JPG accepted',
  error = null,
  disabled = false,
  id = 'file-upload-input',
}) => {
  const [isDragActive, setIsDragActive] = useState(false);
  const [formatError, setFormatError] = useState(null);
  const inputRef = useRef(null);
  const dragCounter = useRef(0);

  const checkFileAccepted = (testFile) => {
    if (!accept || accept === '*' || !testFile) return true;
    const allowed = accept.split(',').map((s) => s.trim().toLowerCase());
    const fileName = (testFile.name || '').toLowerCase();
    const fileType = (testFile.type || '').toLowerCase();

    return allowed.some((rule) => {
      if (rule.startsWith('.')) {
        return fileName.endsWith(rule);
      }
      if (rule.endsWith('/*')) {
        const prefix = rule.slice(0, -2);
        return fileType.startsWith(prefix);
      }
      return fileType === rule;
    });
  };

  const handleDragEnter = (e) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current += 1;
    if (dragCounter.current === 1) {
      setIsDragActive(true);
      setFormatError(null);
    }
  };

  const handleDragOver = (e) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current === 0) {
      setIsDragActive(false);
    }
  };

  const handleDrop = (e) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setIsDragActive(false);

    const droppedFile = e.dataTransfer.files && e.dataTransfer.files[0];
    if (droppedFile) {
      if (checkFileAccepted(droppedFile)) {
        setFormatError(null);
        onChange(droppedFile);
      } else {
        setFormatError(`Unsupported format. Accepted: ${accept.replace(/\./g, ' ').toUpperCase()}`);
      }
    }
  };

  const handleInputChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      if (checkFileAccepted(selected)) {
        setFormatError(null);
        onChange(selected);
      } else {
        setFormatError(`Unsupported format. Accepted: ${accept.replace(/\./g, ' ').toUpperCase()}`);
      }
      e.target.value = '';
    }
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange(null);
    setFormatError(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const displayError = error || formatError;

  const borderClass = displayError
    ? 'border-red-500/80 bg-red-950/20'
    : isDragActive
    ? 'border-indigo-400 bg-indigo-950/40 scale-[1.01]'
    : file
    ? 'border-emerald-600/60 bg-emerald-950/15'
    : 'border-slate-800 bg-slate-950 hover:border-slate-700 hover:bg-slate-900/50';

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-slate-300">
          {label}
        </label>
      )}

      {/* Hidden input */}
      <input
        ref={inputRef}
        id={id}
        name={id}
        type="file"
        accept={accept}
        onChange={handleInputChange}
        disabled={disabled}
        className="hidden"
      />

      {/* Drop zone */}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`relative border-2 border-dashed rounded-xl p-6 text-center
          transition-all duration-200 cursor-pointer select-none outline-none
          focus-visible:ring-2 focus-visible:ring-indigo-500
          ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
          ${borderClass}`}
      >
        {file ? (
          /* File Selected State */
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 shrink-0 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-2xl text-emerald-400">
                {/\.pdf$/i.test(file.name) ? '📑' : /\.(png|jpe?g|gif|webp)$/i.test(file.name) ? '🖼️' : '📄'}
              </div>
              <div className="min-w-0 text-left">
                <p className="text-sm font-semibold text-emerald-300 truncate" title={file.name}>
                  {file.name}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  {file.size < 1024 * 1024
                    ? `${(file.size / 1024).toFixed(1)} KB`
                    : `${(file.size / (1024 * 1024)).toFixed(2)} MB`}
                  {' · '}
                  <span className="text-indigo-400 font-medium">Click or drop new file to replace</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClear}
              className="shrink-0 p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-950/40 transition"
              aria-label="Remove selected file"
              title="Remove file"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ) : (
          /* Idle / Drag State */
          <div className="flex flex-col items-center justify-center space-y-2 pointer-events-none">
            <div
              className={`w-12 h-12 rounded-xl border flex items-center justify-center text-xl transition-all duration-200 ${
                isDragActive
                  ? 'bg-indigo-950/70 border-indigo-500 text-indigo-300 scale-110 shadow-lg shadow-indigo-950/50'
                  : 'bg-slate-900 border-slate-800 text-slate-300'
              }`}
            >
              {isDragActive ? '📥' : '📁'}
            </div>

            {isDragActive ? (
              <p className="text-sm font-semibold text-indigo-300 animate-pulse">
                Drop document here to upload
              </p>
            ) : (
              <div>
                <p className="text-sm font-medium text-indigo-400 hover:text-indigo-300">
                  Drag &amp; drop document here, or <span className="underline underline-offset-2">browse</span>
                </p>
                {hint && (
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">{hint}</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {displayError && (
        <p className="text-xs text-red-400 flex items-center gap-1 mt-1">
          <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {displayError}
        </p>
      )}
    </div>
  );
};

export default FileUpload;

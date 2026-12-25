import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  X,
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Download,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api/client';
import { Modal } from './Modal';
import { useToast } from './useToast';
import { normalizeVietnameseSearch } from '../utils/vietnameseSearch';

export const MAX_IMPORT_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB

export interface FieldDefinition {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'email' | 'phone' | 'select';
  required?: boolean;
  aliases?: string[];
}

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (importedDates?: string[]) => void;
  module: 'students' | 'teachers' | 'classes' | 'lessons';
  title: string;
  fields: FieldDefinition[];
  sampleData?: Record<string, string>[];
}

/** RFC-4180 aware CSV line parser supporting escaped double-quotes (""). */
function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  module,
  title,
  fields,
  sampleData: _sampleData,
}) => {
  const { toast } = useToast();
  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [detectedHeaders, setDetectedHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [loading, setLoading] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [uploadMode, setUploadMode] = useState<'file' | 'paste'>('file');
  const [columnMapping, setColumnMapping] = useState<Record<number, string>>({});
  const [mappedRows, setMappedRows] = useState<Record<string, any>[]>([]);
  const [validationStats, setValidationStats] = useState({ valid: 0, invalid: 0, warnings: 0 });
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ success: number; failed: number; errors: string[] } | null>(null);

  const resetWizardState = useCallback(() => {
    setStep(1);
    setDetectedHeaders([]);
    setRawRows([]);
    setLoading(false);
    setPastedText('');
    setUploadMode('file');
    setColumnMapping({});
    setMappedRows([]);
    setValidationStats({ valid: 0, invalid: 0, warnings: 0 });
    setImporting(false);
    setImportResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      resetWizardState();
    }
  }, [isOpen, resetWizardState]);

  const handleClose = () => {
    if (loading || importing) return;
    resetWizardState();
    onClose();
  };

  // Diacritic-insensitive auto-mapping
  const autoMapHeaders = (headers: string[]) => {
    const mapping: Record<number, string> = {};
    const usedKeys = new Set<string>();

    headers.forEach((hdr, idx) => {
      const normalizedHdr = normalizeVietnameseSearch(hdr);
      let matchedKey = '';

      for (const field of fields) {
        if (usedKeys.has(field.key)) continue;

        const normKey = normalizeVietnameseSearch(field.key);
        const normLabel = normalizeVietnameseSearch(field.label);
        if (
          normalizedHdr === normKey ||
          normalizedHdr === normLabel ||
          (normLabel && normalizedHdr.includes(normLabel))
        ) {
          matchedKey = field.key;
          break;
        }

        if (
          field.aliases &&
          field.aliases.some((alias) => {
            const normAlias = normalizeVietnameseSearch(alias);
            return normAlias && normalizedHdr.includes(normAlias);
          })
        ) {
          matchedKey = field.key;
          break;
        }
      }

      if (matchedKey) {
        mapping[idx] = matchedKey;
        usedKeys.add(matchedKey);
      } else {
        mapping[idx] = '';
      }
    });

    setColumnMapping(mapping);
  };

  // Parse Text clientside (CSV / Markdown / HTML), stripping UTF-8 BOM
  const parseClientsideText = (rawText: string, format: string) => {
    const text = rawText.replace(/^\uFEFF/, '');
    let headers: string[] = [];
    let rows: string[][] = [];

    if (format === 'md' || text.trim().startsWith('|')) {
      const lines = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('|'));
      const parsed = lines.map((l) =>
        l
          .slice(1, l.endsWith('|') ? -1 : undefined)
          .split('|')
          .map((c) => c.trim()),
      );
      const cleanRows = parsed.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
      if (cleanRows.length > 0) {
        headers = cleanRows[0];
        rows = cleanRows.slice(1);
      }
    } else if (format === 'html' || text.includes('<table')) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, 'text/html');
      const table = doc.querySelector('table');
      if (table) {
        const trs = Array.from(table.querySelectorAll('tr'));
        const extracted = trs.map((tr) => {
          const cells = Array.from(tr.querySelectorAll('th, td'));
          return cells.map((c) => c.textContent?.trim() || '');
        });
        if (extracted.length > 0) {
          headers = extracted[0];
          rows = extracted.slice(1).filter((r) => r.some((c) => c));
        }
      }
    } else {
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length > 0) {
        const firstLine = lines[0];
        const delim = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';
        const parsedRows = lines.map((line) => parseCsvLine(line, delim));
        headers = parsedRows[0];
        rows = parsedRows.slice(1).filter((r) => r.some((c) => c));
      }
    }

    if (headers.length === 0) {
      throw new Error('Không nhận diện được tiêu đề cột trong tệp.');
    }

    setDetectedHeaders(headers);
    setRawRows(rows);
    autoMapHeaders(headers);
    setStep(2);
  };

  const handleFileChange = async (selectedFile: File) => {
    if (selectedFile.size > MAX_IMPORT_FILE_SIZE_BYTES) {
      toast('Tệp vượt quá dung lượng tối đa 10 MB.', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const ext = selectedFile.name.split('.').pop()?.toLowerCase() || 'csv';
    setLoading(true);

    try {
      if (ext === 'pdf' || ext === 'xlsx' || ext === 'xls') {
        const result = await api.import.parseFile(selectedFile);
        if (!mountedRef.current) return;
        setDetectedHeaders(result.headers || []);
        setRawRows(result.raw_rows || []);
        autoMapHeaders(result.headers || []);
        setStep(2);
      } else {
        const text = await selectedFile.text();
        if (!mountedRef.current) return;
        parseClientsideText(text, ext);
      }
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi đọc tệp', 'error');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const handlePastedTextSubmit = () => {
    if (!pastedText.trim()) {
      toast('Vui lòng dán nội dung bảng dữ liệu.', 'error');
      return;
    }
    try {
      const format = pastedText.trim().startsWith('|') ? 'md' : pastedText.includes('<table') ? 'html' : 'csv';
      parseClientsideText(pastedText, format);
    } catch (err: any) {
      toast(err.message || 'Không thể phân tích văn bản.', 'error');
    }
  };

  const handleProceedToPreview = () => {
    const requiredFields = fields.filter((f) => f.required);
    const mappedValues = Object.values(columnMapping);
    const missingRequired = requiredFields.filter((f) => !mappedValues.includes(f.key));

    if (missingRequired.length > 0) {
      toast(`Cần chọn cột tương ứng cho: ${missingRequired.map((f) => f.label).join(', ')}`, 'error');
      return;
    }

    let validCount = 0;
    let invalidCount = 0;

    const rows = rawRows.map((rawRow) => {
      const record: Record<string, any> = {};
      Object.entries(columnMapping).forEach(([colIdxStr, fieldKey]) => {
        const colIdx = Number(colIdxStr);
        if (fieldKey && rawRow[colIdx] !== undefined) {
          record[fieldKey] = rawRow[colIdx].trim();
        }
      });

      const missingOnRow = requiredFields.filter((rf) => !record[rf.key] || !String(record[rf.key]).trim());
      if (missingOnRow.length > 0) {
        record._status = 'invalid';
        record._missingLabel = missingOnRow.map((rf) => rf.label).join(', ');
        invalidCount += 1;
      } else {
        record._status = 'valid';
        record._missingLabel = '';
        validCount += 1;
      }

      return record;
    });

    setMappedRows(rows);
    setValidationStats({ valid: validCount, invalid: invalidCount, warnings: 0 });
    setStep(3);
  };

  const handleExecuteImport = async () => {
    const validRows = mappedRows.filter((r) => r._status === 'valid');
    if (validRows.length === 0 || importing) {
      if (validRows.length === 0) toast('Không có bản ghi hợp lệ nào để nhập.', 'error');
      return;
    }

    try {
      setImporting(true);
      const cleanPayload = validRows.map(({ _status, _missingLabel, ...rest }) => rest);
      const res = await api.import.importModule(module, cleanPayload);
      if (!mountedRef.current) return;

      const successCount = res.success_count ?? 0;
      const failedCount = res.failed_count ?? 0;
      const errors = Array.isArray(res.errors) ? res.errors : [];

      setImportResult({
        success: successCount,
        failed: failedCount,
        errors,
      });
      setStep(4);

      if (successCount > 0 && failedCount === 0) {
        toast(`Đã nhập thành công ${successCount} bản ghi!`, 'success');
      } else if (successCount > 0 && failedCount > 0) {
        toast(`Đã nhập ${successCount} bản ghi; ${failedCount} dòng gặp lỗi.`, 'info');
      } else {
        toast('Không có bản ghi nào được nhập do lỗi dữ liệu.', 'error');
      }

      if (successCount > 0) {
        const createdDates = (res.created_items || [])
          .map((it: any) => it.date)
          .filter(Boolean);
        onSuccess(createdDates);
      }
    } catch (err: any) {
      if (mountedRef.current) toast(err.message || 'Lỗi khi nhập dữ liệu.', 'error');
    } finally {
      if (mountedRef.current) setImporting(false);
    }
  };

  const handleDownloadTemplate = (format: 'csv' | 'md' | 'html') => {
    let content = '';
    const filename = `mau_import_${module}.${format}`;
    let mimeType = 'text/plain';

    const headerRow = fields.map((f) => f.label);
    const sampleRow = fields.map((f) => {
      if (f.key.includes('name')) return 'Nguyễn Văn An';
      if (f.key.includes('phone')) return '0912345678';
      if (f.key.includes('email')) return 'an.nguyen@gmail.com';
      if (f.key.includes('birth')) return '2008-05-15';
      if (f.key.includes('gender')) return 'Nam';
      if (f.key.includes('grade')) return '10';
      if (f.key.includes('class')) return '10A1';
      if (f.key.includes('location')) return 'Phòng 101';
      if (f.key.includes('date')) return '2026-09-15';
      if (f.key.includes('time')) return '17:30';
      return 'Dữ liệu mẫu';
    });

    if (format === 'csv') {
      content = `\uFEFF${headerRow.join(',')}\n${sampleRow.join(',')}\n`;
      mimeType = 'text/csv';
    } else if (format === 'md') {
      content = `| ${headerRow.join(' | ')} |\n| ${fields.map(() => '---').join(' | ')} |\n| ${sampleRow.join(' | ')} |\n`;
      mimeType = 'text/markdown';
    } else {
      content = `<table>\n  <thead>\n    <tr>${headerRow.map((h) => `<th>${h}</th>`).join('')}</tr>\n  </thead>\n  <tbody>\n    <tr>${sampleRow.map((c) => `<td>${c}</td>`).join('')}</tr>\n  </tbody>\n</table>`;
      mimeType = 'text/html';
    }

    const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const mappedFieldKeys = Object.values(columnMapping);
  const mappedFields = fields.filter((f) => mappedFieldKeys.includes(f.key));

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      disableClose={loading || importing}
      closeOnBackdrop={false}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs overflow-y-auto"
      panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-3xl w-full p-6 space-y-5 my-8 transition-all"
    >
      {/* Modal Header & Progress Indicator */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <UploadCloud className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 id={titleId} className="font-bold text-base text-slate-900 dark:text-white">
              {title || 'Nhập dữ liệu từ tệp'}
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5">
              <span className={step === 1 ? 'font-bold text-blue-600 dark:text-blue-400' : ''}>1. Chọn tệp</span>
              <span>›</span>
              <span className={step === 2 ? 'font-bold text-blue-600 dark:text-blue-400' : ''}>2. Ghép cột</span>
              <span>›</span>
              <span className={step === 3 ? 'font-bold text-blue-600 dark:text-blue-400' : ''}>3. Xem trước</span>
              <span>›</span>
              <span className={step === 4 ? 'font-bold text-blue-600 dark:text-blue-400' : ''}>4. Kết quả</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={loading || importing}
          aria-label="Đóng hộp thoại nhập dữ liệu"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* ================= STEP 1: SELECT FILE ================= */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
              <FileSpreadsheet className="w-4 h-4 text-blue-600" />
              <span>Định dạng hỗ trợ:</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {['Excel (.xlsx)', 'CSV (.csv)', 'Markdown (.md)', 'HTML (.html)', 'PDF (.pdf)'].map((fmt) => (
                <span
                  key={fmt}
                  className="px-2 py-0.5 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg font-mono font-bold text-[10px] text-slate-700 dark:text-slate-300"
                >
                  {fmt}
                </span>
              ))}
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUploadMode('file')}
              className={`flex-1 py-2 text-xs font-bold rounded-xl border transition cursor-pointer ${
                uploadMode === 'file'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              Tải lên tệp từ máy tính
            </button>
            <button
              type="button"
              onClick={() => setUploadMode('paste')}
              className={`flex-1 py-2 text-xs font-bold rounded-xl border transition cursor-pointer ${
                uploadMode === 'paste'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              Dán văn bản trực tiếp
            </button>
          </div>

          {uploadMode === 'file' ? (
            <div
              role="button"
              tabIndex={0}
              aria-label="Chọn tệp để nhập dữ liệu"
              onClick={() => !loading && fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !loading) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!loading && e.dataTransfer.files && e.dataTransfer.files[0]) {
                  void handleFileChange(e.dataTransfer.files[0]);
                }
              }}
              className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-3xl p-10 text-center cursor-pointer transition-all hover:bg-blue-50/30 dark:hover:bg-blue-950/10 space-y-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.html,.htm,.md,.markdown,.csv,.xlsx,.xls,.txt"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    void handleFileChange(e.target.files[0]);
                  }
                }}
              />

              <div className="w-14 h-14 mx-auto rounded-3xl bg-blue-100 dark:bg-blue-950 text-blue-600 flex items-center justify-center">
                {loading ? <RefreshCw className="w-6 h-6 animate-spin" /> : <UploadCloud className="w-6 h-6" />}
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {loading ? 'Đang phân tích tệp...' : 'Kéo thả tệp vào đây hoặc nhấn để duyệt'}
                </h4>
                <p className="text-xs text-slate-400 mt-1">
                  Hỗ trợ tệp bảng tính Excel, CSV, bảng Markdown, bảng HTML và văn bản PDF (Tối đa 10 MB)
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                aria-label="Nội dung bảng dữ liệu dán vào"
                rows={6}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={`Dán nội dung CSV (phân cách bằng dấu phẩy) hoặc bảng Markdown:\n\n| Họ và tên | Số điện thoại | Lớp |\n| Nguyễn Văn A | 0912345678 | 10A1 |`}
                className="w-full p-3 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={handlePastedTextSubmit}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Phân tích nội dung đã dán
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="text-slate-400">Chưa có tệp chuẩn? Tải mẫu:</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadTemplate('csv')}
                className="flex items-center gap-1 px-2.5 py-1 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition text-[11px] font-semibold cursor-pointer"
              >
                <Download className="w-3 h-3" /> Mẫu CSV
              </button>
              <button
                type="button"
                onClick={() => handleDownloadTemplate('md')}
                className="flex items-center gap-1 px-2.5 py-1 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition text-[11px] font-semibold cursor-pointer"
              >
                <Download className="w-3 h-3" /> Mẫu Markdown
              </button>
              <button
                type="button"
                onClick={() => handleDownloadTemplate('html')}
                className="flex items-center gap-1 px-2.5 py-1 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition text-[11px] font-semibold cursor-pointer"
              >
                <Download className="w-3 h-3" /> Mẫu HTML
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 2: COLUMN MAPPING ================= */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">
              Đã phát hiện <span className="font-bold text-blue-600">{detectedHeaders.length} cột</span> và{' '}
              <span className="font-bold text-blue-600">{rawRows.length} dòng</span> dữ liệu.
            </span>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Chọn tệp khác
            </button>
          </div>

          <div className="bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 max-h-[380px] overflow-y-auto">
            <div className="grid grid-cols-12 gap-3 text-xs font-bold text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200 dark:border-slate-700">
              <div className="col-span-5">Cột trong tệp</div>
              <div className="col-span-1 text-center" />
              <div className="col-span-6">Trường dữ liệu tương ứng</div>
            </div>

            <div className="space-y-2.5">
              {detectedHeaders.map((headerText, colIdx) => {
                const sampleVal = rawRows[0] ? rawRows[0][colIdx] : '';
                const mappedFieldKey = columnMapping[colIdx] || '';

                return (
                  <div
                    key={colIdx}
                    className="grid grid-cols-12 gap-3 items-center bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs"
                  >
                    <div className="col-span-5 flex items-center gap-2 min-w-0">
                      <span className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-xs rounded-lg truncate max-w-full">
                        {headerText || `Cột ${colIdx + 1}`}
                      </span>
                      {sampleVal && (
                        <span className="text-[10px] text-slate-400 truncate italic">
                          (vd: &ldquo;{sampleVal}&rdquo;)
                        </span>
                      )}
                    </div>

                    <div className="col-span-1 text-center text-slate-400">
                      <ArrowRight className="w-4 h-4 mx-auto" aria-hidden="true" />
                    </div>

                    <div className="col-span-6">
                      <select
                        aria-label={`Ghép cột ${headerText || colIdx + 1}`}
                        value={mappedFieldKey}
                        onChange={(e) => {
                          setColumnMapping({
                            ...columnMapping,
                            [colIdx]: e.target.value,
                          });
                        }}
                        className={`w-full p-2 text-xs rounded-xl border font-medium focus:outline-hidden transition ${
                          mappedFieldKey
                            ? 'bg-blue-50/50 dark:bg-blue-950/30 border-blue-300 dark:border-blue-700 text-blue-900 dark:text-blue-200 font-bold'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        <option value="">-- Bỏ qua cột này (Không nhập) --</option>
                        {fields.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.key === 'full_name' || f.key === 'name' ? 'Aa ' : '≡ '}
                            {f.label} {f.required ? ' *' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              Quay lại
            </button>
            <button
              type="button"
              onClick={handleProceedToPreview}
              className="px-5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <span>Xem trước kết quả nhập</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ================= STEP 3: PREVIEW BEFORE IMPORT ================= */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl">
              <div className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400">
                Hợp lệ (Sẵn sàng nhập)
              </div>
              <div className="text-xl font-black text-emerald-700 dark:text-emerald-300">
                {validationStats.valid} dòng
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl">
              <div className="text-[10px] uppercase font-bold text-slate-500">Tổng số dòng</div>
              <div className="text-xl font-black text-slate-800 dark:text-slate-200">
                {mappedRows.length} dòng
              </div>
            </div>

            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-2xl">
              <div className="text-[10px] uppercase font-bold text-rose-600 dark:text-rose-400">
                Thiếu trường bắt buộc
              </div>
              <div className="text-xl font-black text-rose-700 dark:text-rose-300">
                {validationStats.invalid} dòng
              </div>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden max-h-[300px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase font-bold text-slate-500 sticky top-0">
                <tr>
                  <th className="p-2.5 w-12 text-center">#</th>
                  <th className="p-2.5 w-36">Trạng thái</th>
                  {mappedFields.map((f) => (
                    <th key={f.key} className="p-2.5">
                      {f.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                {mappedRows.slice(0, 50).map((row, idx) => {
                  const isValid = row._status === 'valid';
                  return (
                    <tr
                      key={idx}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        !isValid ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                      }`}
                    >
                      <td className="p-2.5 text-center text-slate-400 font-mono text-[11px]">{idx + 1}</td>
                      <td className="p-2.5">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                            isValid
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          }`}
                        >
                          {isValid ? '✓ Hợp lệ' : `✕ Thiếu ${row._missingLabel || 'dữ liệu'}`}
                        </span>
                      </td>
                      {mappedFields.map((f) => (
                        <td key={f.key} className="p-2.5 text-slate-700 dark:text-slate-300 truncate max-w-[150px]">
                          {row[f.key] || '-'}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {mappedRows.length > 50 && (
            <p className="text-[11px] text-slate-400 italic text-center">
              Đang hiển thị trước 50 dòng đầu tiên trong tổng số {mappedRows.length} dòng.
            </p>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setStep(2)}
              disabled={importing}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer disabled:opacity-50"
            >
              Quay lại sửa ghép cột
            </button>
            <button
              type="button"
              disabled={importing || validationStats.valid === 0}
              onClick={() => void handleExecuteImport()}
              className="px-6 py-2.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl shadow-xs transition flex items-center gap-2 cursor-pointer"
            >
              {importing && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>Xác nhận nhập {validationStats.valid} bản ghi</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= STEP 4: IMPORT RESULT ================= */}
      {step === 4 && importResult && (
        <div className="py-4 space-y-4">
          <div className="text-center space-y-3">
            <div
              className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto shadow-sm ${
                importResult.success > 0 && importResult.failed === 0
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400'
                  : importResult.success > 0
                    ? 'bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400'
                    : 'bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400'
              }`}
            >
              {importResult.success > 0 && importResult.failed === 0 ? (
                <CheckCircle2 className="w-7 h-7" />
              ) : (
                <AlertTriangle className="w-7 h-7" />
              )}
            </div>

            <div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                {importResult.success > 0 && importResult.failed === 0
                  ? 'Nhập dữ liệu thành công!'
                  : importResult.success > 0
                    ? 'Hoàn tất nhập dữ liệu (có cảnh báo)'
                    : 'Nhập dữ liệu thất bại'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Thành công:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">{importResult.success} bản ghi</strong>
                {' · '}
                Lỗi:{' '}
                <strong className={importResult.failed > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300'}>
                  {importResult.failed} dòng
                </strong>
              </p>
            </div>
          </div>

          {importResult.errors.length > 0 && (
            <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20 p-3.5 text-xs space-y-2">
              <p className="font-bold text-rose-700 dark:text-rose-300">
                Chi tiết lỗi ({importResult.errors.length}):
              </p>
              <ul className="max-h-40 overflow-y-auto space-y-1 pl-4 list-disc text-[11px] text-rose-700 dark:text-rose-300">
                {importResult.errors.map((errMsg, idx) => (
                  <li key={`${idx}-${errMsg}`}>{errMsg}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={handleClose}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
            >
              Hoàn tất &amp; Đóng
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};

import React from 'react';
import { useTableFontScale } from '../hooks/useTableFontScale';
import TableFontScaleSlider from './TableFontScaleSlider';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  X,
  Download,
  FolderOutput,
  Search,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import {
  ExportedExcelRecord,
  readFreshExportBytes,
  downloadExportHistoryEntry,
  saveAsExportHistoryEntry,
} from '../utils/excelExportHistory';

interface ExcelPreviewModalProps {
  record: ExportedExcelRecord | null;
  onClose: () => void;
}

interface ParsedSheet {
  name: string;
  headers: string[];
  rows: string[][];
}

const ROWS_PER_PAGE = 150;

const formatBytes = (bytes: number): string => {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const ExcelPreviewModal: React.FC<ExcelPreviewModalProps> = ({ record, onClose }) => {
  const { scalePct, setScalePct, resetScale } = useTableFontScale();
  const [sheets, setSheets] = React.useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = React.useState(0);
  const [displayFileName, setDisplayFileName] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [searchTerm, setSearchTerm] = React.useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = React.useState('');
  const [currentPage, setCurrentPage] = React.useState(1);

  React.useEffect(() => {
    if (searchTerm === '') {
      setDebouncedSearchTerm('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 650);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  React.useEffect(() => {
    if (!record) return;
    let cancelled = false;

    const loadWorkbook = async () => {
      setIsLoading(true);
      setErrorMsg(null);
      setSearchTerm('');
      setDebouncedSearchTerm('');
      setCurrentPage(1);
      setActiveSheetIdx(0);

      try {
        const { fileName, bytes } = await readFreshExportBytes(record);
        if (cancelled) return;
        setDisplayFileName(fileName);

        const wb = XLSX.read(bytes, { type: 'array' });
        const parsed: ParsedSheet[] = wb.SheetNames.map((name) => {
          const ws = wb.Sheets[name];
          const aoa = XLSX.utils.sheet_to_json<any[]>(ws, {
            header: 1,
            raw: false,
            defval: '',
          });

          if (!aoa || aoa.length === 0) {
            return { name, headers: [], rows: [] };
          }

          const rawHeaders = aoa[0] || [];
          const colCount = Math.max(
            rawHeaders.length,
            ...aoa.slice(1).map((r) => (Array.isArray(r) ? r.length : 0))
          );

          const headers = Array.from({ length: colCount }, (_, idx) =>
            rawHeaders[idx] !== undefined && rawHeaders[idx] !== null && String(rawHeaders[idx]).trim() !== ''
              ? String(rawHeaders[idx])
              : `Col ${idx + 1}`
          );

          const rows = aoa.slice(1).map((row) =>
            Array.from({ length: colCount }, (_, idx) =>
              row && row[idx] !== undefined && row[idx] !== null ? String(row[idx]) : ''
            )
          );

          return { name, headers, rows };
        });

        if (!cancelled) {
          setSheets(parsed);
        }
      } catch (err) {
        console.error('Erro ao abrir pré-visualização Excel:', err);
        if (!cancelled) {
          setErrorMsg('Não foi possível ler este ficheiro Excel.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadWorkbook();
    return () => {
      cancelled = true;
    };
  }, [record]);

  React.useEffect(() => {
    if (!record) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [record, onClose]);

  const activeSheet = sheets[activeSheetIdx] || null;

  const filteredRows = React.useMemo(() => {
    if (!activeSheet) return [];
    const q = debouncedSearchTerm.trim().toLowerCase();
    if (!q) return activeSheet.rows;
    return activeSheet.rows.filter((row) =>
      row.some((cell) => cell.toLowerCase().includes(q))
    );
  }, [activeSheet, debouncedSearchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / ROWS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = React.useMemo(() => {
    const start = (safePage - 1) * ROWS_PER_PAGE;
    return filteredRows.slice(start, start + ROWS_PER_PAGE);
  }, [filteredRows, safePage]);

  if (!record) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Visualizar ${displayFileName || record.fileName}`}
        className="w-full max-w-[96vw] h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-950/60 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                {displayFileName || record.fileName}
              </h2>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Exportado em {new Date(record.exportedAt).toLocaleString('pt-PT')} • {formatBytes(record.sizeBytes)}
                {activeSheet ? ` • ${filteredRows.length} linhas` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadExportHistoryEntry(record)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              title="Transferir para abrir no Microsoft Excel"
            >
              <Download size={14} />
              <span>Abrir no Excel</span>
            </button>
            <button
              type="button"
              onClick={() => saveAsExportHistoryEntry(record)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              title="Guardar noutra pasta do Windows"
            >
              <FolderOutput size={14} />
              <span className="hidden sm:inline">Guardar como</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Fechar"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Sheet Tabs & Search Bar */}
        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {sheets.map((sheet, idx) => (
              <button
                key={sheet.name}
                type="button"
                onClick={() => {
                  setActiveSheetIdx(idx);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  idx === activeSheetIdx
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {sheet.name} ({sheet.rows.length})
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setDebouncedSearchTerm(searchTerm);
              }}
              onBlur={() => setDebouncedSearchTerm(searchTerm)}
              placeholder="Filtrar linhas..."
              className="w-full pl-8 pr-7 py-1 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setCurrentPage(1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto bg-slate-50 dark:bg-slate-950">
          {isLoading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 size={28} className="animate-spin text-emerald-600" />
              <span className="text-xs font-medium">A abrir ficheiro Excel...</span>
            </div>
          ) : errorMsg ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-rose-600 p-6 text-center">
              <AlertCircle size={28} />
              <p className="text-sm font-semibold">{errorMsg}</p>
            </div>
          ) : !activeSheet || activeSheet.headers.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-400 text-xs">
              Esta folha não contém dados.
            </div>
          ) : (
            <table className="w-full border-collapse text-[11px] bg-white dark:bg-slate-900">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="px-2 py-1.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-semibold text-center w-10">
                    #
                  </th>
                  {activeSheet.headers.map((header, idx) => (
                    <th
                      key={idx}
                      className="px-2.5 py-1.5 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-200 border border-emerald-300/80 dark:border-emerald-800 font-bold text-center whitespace-nowrap"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="table-body-scaled tbl-base-11" data-tbl-scale={scalePct}>
                {paginatedRows.map((row, rowIdx) => {
                  const absoluteIdx = (safePage - 1) * ROWS_PER_PAGE + rowIdx + 1;
                  return (
                    <tr
                      key={absoluteIdx}
                      className="hover:bg-blue-50/60 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-slate-400 text-center bg-slate-50/70 dark:bg-slate-950/40 select-none">
                        {absoluteIdx}
                      </td>
                      {row.map((val, colIdx) => (
                        <td
                          key={colIdx}
                          className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-center whitespace-nowrap max-w-[320px] truncate"
                          title={val}
                        >
                          {val}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {paginatedRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={activeSheet.headers.length + 1}
                      className="py-10 text-center text-slate-400 text-xs"
                    >
                      Nenhuma linha corresponde ao filtro "{searchTerm}".
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Pagination */}
        {activeSheet && (
          <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 shrink-0">
            <span className="whitespace-nowrap">
              Página {safePage} de {totalPages} ({filteredRows.length} linhas)
            </span>
            <div className="flex items-center gap-1.5">
              <TableFontScaleSlider
                scalePct={scalePct}
                onChange={setScalePct}
                onReset={resetScale}
              />
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
                title="Página anterior"
                aria-label="Página anterior"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="p-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
                title="Próxima página"
                aria-label="Próxima página"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default ExcelPreviewModal;

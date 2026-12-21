import React from 'react';
import { createPortal } from 'react-dom';
import { X, MessageSquare, AlertCircle, Calendar, FileText } from 'lucide-react';
import { Order } from '../types';
import { SECTORS } from '../constants';
import { formatDate } from '../utils/formatters';

export interface ObservationEntry {
  key: string;
  sectionId: string;
  sectionLabel: string;
  text: string;
  reason?: string;
  predictedDate?: Date | null;
  itemNumbers: number[];
  isFocusedSector: boolean;
}

export const collectOrderObservations = (
  items: Order[],
  focusSectorId?: string
): ObservationEntry[] => {
  const entriesMap = new Map<string, ObservationEntry>();

  const registerEntry = (
    sectionId: string,
    sectionLabel: string,
    text: string,
    itemNr: number,
    reason?: string,
    predictedDate?: Date | null
  ) => {
    const cleanText = (text || '').trim();
    const cleanReason = (reason || '').trim();
    if (!cleanText && !cleanReason) return;

    const dedupeKey = `${sectionId}::${cleanText}::${cleanReason}`;
    const existing = entriesMap.get(dedupeKey);
    if (existing) {
      if (!existing.itemNumbers.includes(itemNr)) {
        existing.itemNumbers.push(itemNr);
      }
      if (!existing.predictedDate && predictedDate) {
        existing.predictedDate = predictedDate;
      }
      return;
    }

    entriesMap.set(dedupeKey, {
      key: dedupeKey,
      sectionId,
      sectionLabel,
      text: cleanText,
      reason: cleanReason || undefined,
      predictedDate: predictedDate || null,
      itemNumbers: [itemNr],
      isFocusedSector: Boolean(focusSectorId && sectionId === focusSectorId),
    });
  };

  const knownSectorIds = new Set<string>(['planeamento', ...SECTORS.map(s => s.id)]);

  items.forEach((item, idx) => {
    const itemNr = item.itemNr || idx + 1;

    // 1. Geral / Planeamento
    const genObs = item.generalObservation || item.sectorObservations?.['planeamento'] || '';
    const genReason = item.generalClassification || item.sectorStopReasons?.['planeamento'] || '';
    const genPred = item.generalPredictedDate || item.sectorPredictedDates?.['planeamento'] || null;
    registerEntry('planeamento', 'Geral / Planeamento', genObs, itemNr, genReason, genPred);

    // 2. Sectores conhecidos
    SECTORS.forEach(s => {
      const obs = item.sectorObservations?.[s.id] || '';
      const reason = item.sectorStopReasons?.[s.id] || '';
      const pred = item.sectorPredictedDates?.[s.id] || null;
      registerEntry(s.id, s.name, obs, itemNr, reason, pred);
    });

    // 3. Quaisquer outras chaves de observação adicionais
    Object.entries(item.sectorObservations || {}).forEach(([secKey, obsVal]) => {
      if (knownSectorIds.has(secKey) || typeof obsVal !== 'string') return;
      registerEntry(secKey, secKey, obsVal, itemNr, item.sectorStopReasons?.[secKey]);
    });
  });

  const list = Array.from(entriesMap.values());
  // Ordenar: sector em foco primeiro, depois Geral / Planeamento, depois ordem dos sectores
  const orderIndex = (id: string) => {
    if (focusSectorId && id === focusSectorId) return -2;
    if (id === 'planeamento') return -1;
    const idx = SECTORS.findIndex(s => s.id === id);
    return idx >= 0 ? idx : 99;
  };
  list.sort((a, b) => orderIndex(a.sectionId) - orderIndex(b.sectionId));
  list.forEach(entry => entry.itemNumbers.sort((a, b) => a - b));
  return list;
};

interface ObservationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  docNr: string;
  clientName?: string;
  items: Order[];
  subtitle?: string;
  focusSectorId?: string;
}

const ObservationsModal: React.FC<ObservationsModalProps> = ({
  isOpen,
  onClose,
  docNr,
  clientName,
  items,
  subtitle,
  focusSectorId,
}) => {
  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const entries = React.useMemo(
    () => (isOpen ? collectOrderObservations(items, focusSectorId) : []),
    [isOpen, items, focusSectorId]
  );

  if (!isOpen) return null;

  const isMultiItemDoc = items.length > 1;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="w-full max-w-lg max-h-[85vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Observações da encomenda ${docNr}`}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <MessageSquare size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
              <h3 className="text-sm font-black text-slate-800 dark:text-white truncate">
                Observações — {docNr}
              </h3>
            </div>
            {(clientName || subtitle) && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {clientName}
                {clientName && subtitle ? ' · ' : ''}
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title="Fechar (Esc)"
            aria-label="Fechar observações"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
          {entries.length === 0 ? (
            <div className="py-8 text-center text-slate-400 dark:text-slate-500 flex flex-col items-center gap-2">
              <FileText size={24} className="opacity-50" />
              <p className="text-xs font-medium">Sem observações registadas pelo utilizador.</p>
            </div>
          ) : (
            entries.map((entry) => {
              const allItemsCovered = isMultiItemDoc && entry.itemNumbers.length === items.length;
              return (
                <div
                  key={entry.key}
                  className={`rounded-xl border p-3 transition-colors ${
                    entry.isFocusedSector
                      ? 'border-blue-200 dark:border-blue-800/80 bg-blue-50/40 dark:bg-blue-950/20'
                      : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider ${
                          entry.isFocusedSector
                            ? 'text-blue-700 dark:text-blue-300'
                            : entry.sectionId === 'planeamento'
                            ? 'text-indigo-700 dark:text-indigo-300'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {entry.sectionLabel}
                      </span>
                      {isMultiItemDoc && (
                        <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
                          {allItemsCovered
                            ? 'Todos os itens'
                            : `Item ${entry.itemNumbers.map(n => `#${n}`).join(', ')}`}
                        </span>
                      )}
                    </div>
                    {entry.predictedDate && (
                      <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                        <Calendar size={10} />
                        Prev. {formatDate(entry.predictedDate)}
                      </span>
                    )}
                  </div>

                  {entry.reason && (
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-rose-600 dark:text-rose-400 mb-1.5">
                      <AlertCircle size={11} className="shrink-0" />
                      <span>{entry.reason}</span>
                    </div>
                  )}

                  {entry.text ? (
                    <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                      {entry.text}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                      Sem texto de observação adicional.
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ObservationsModal;


import React from 'react';
import { X, User, ShoppingBag, Palette, Ruler, CheckCircle, MessageSquare, Save, FileText as FileIcon, Flag, Hand, AlertCircle, Calendar, Archive } from 'lucide-react';
import { Order, Sector, SectorState, User as UserType } from '../types';
import { getSectorState } from '../services/dataService';
import { formatDate, formatDateTime } from '../utils/formatters';
import { getArchivedDocNrSet, isOrderDocumentArchived, getDocumentArchiveStatusMap, getEffectiveOrderArchiveStatus } from '../utils/orderArchiveUtils';
import { useArchivePendingTolerance } from '../hooks/useArchivePendingTolerance';
import { SECTORS } from '../constants';
import StopReasonSelector from './StopReasonSelector';
import OrderChangeModal from './OrderChangeModal';
import { collectOrderObservations } from './ObservationsModal';
import { useMobileHeader } from '../hooks/useMobileHeader';

interface OrderDetailsProps {
  order: Order;
  allOrders?: Order[];
  onClose: () => void;
  onUpdateOrder: (updatedOrder: Order) => void;
  onUpdateMultipleOrders?: (updatedOrders: Order[]) => void;
  user: UserType | null;
  stopReasonsHierarchy: any[];
}

const OrderDetails: React.FC<OrderDetailsProps> = ({ 
  order, 
  allOrders,
  onClose, 
  onUpdateOrder, 
  onUpdateMultipleOrders,
  user, 
  stopReasonsHierarchy 
}) => {
  const [editingSector, setEditingSector] = React.useState<Sector | null>(null);
  const [obsText, setObsText] = React.useState('');
  const [stopReason, setStopReason] = React.useState('');
  const [editDate, setEditDate] = React.useState('');
  
  const [pendingChange, setPendingChange] = React.useState<{
    docNr: string;
    items: Order[];
    clientName?: string;
    sectorName?: string;
    sectorId: string;
    currentReason?: string;
    newReason?: string;
    currentDate?: Date | null;
    newDate?: Date | null;
    initialObservation?: string;
  } | null>(null);

  const handleSectorClick = (sector: Sector) => {
    setEditingSector(sector);
    setObsText(order.sectorObservations?.[sector.id] || '');
    setStopReason(order.sectorStopReasons?.[sector.id] || '');
    const predDate = order.sectorPredictedDates?.[sector.id];
    setEditDate(predDate ? new Date(predDate).toISOString().split('T')[0] : '');
  };

  const handleSaveObservation = () => {
    if (!editingSector || user?.permissions?.sectors?.[editingSector.id] !== 'write') return;

    const initialReason = order.sectorStopReasons?.[editingSector.id] || '';
    const initialDateStr = order.sectorPredictedDates?.[editingSector.id] 
      ? new Date(order.sectorPredictedDates[editingSector.id]!).toISOString().split('T')[0]
      : '';

    const isReasonChanged = stopReason !== initialReason;
    const isDateChanged = editDate !== initialDateStr;

    // Se a Classificação ou a Data foram alteradas, a observação é OBRIGATÓRIA e devemos perguntar se é para guardar em todos os itens ou marcar itens!
    if (isReasonChanged || isDateChanged) {
      const pool = allOrders || [order];
      const docItems = pool.filter(o => o.docNr === order.docNr);
      setPendingChange({
        docNr: order.docNr || '-',
        items: docItems.length > 0 ? docItems : [order],
        clientName: order.clientName,
        sectorName: editingSector.name,
        sectorId: editingSector.id,
        currentReason: initialReason,
        newReason: stopReason,
        currentDate: order.sectorPredictedDates?.[editingSector.id] || null,
        newDate: editDate ? new Date(editDate) : null,
        initialObservation: obsText
      });
      return;
    }

    // Se apenas foram alteradas observações e há mais do que 1 item no documento
    const initialObs = order.sectorObservations?.[editingSector.id] || '';
    if (obsText !== initialObs) {
      const pool = allOrders || [order];
      const docItems = pool.filter(o => o.docNr === order.docNr);
      if (docItems.length > 1) {
        setPendingChange({
          docNr: order.docNr || '-',
          items: docItems,
          clientName: order.clientName,
          sectorName: editingSector.name,
          sectorId: editingSector.id,
          initialObservation: obsText
        });
        return;
      }
    }

    onUpdateOrder({ 
      ...order, 
      sectorObservations: { ...(order.sectorObservations || {}), [editingSector.id]: obsText },
      sectorStopReasons: { ...(order.sectorStopReasons || {}), [editingSector.id]: stopReason }
    });
    setEditingSector(null);
  };

  const handleConfirmDetailsChange = (result: {
    observation: string;
    targetOrderIds: string[];
    applyToAll: boolean;
    predictedDate?: Date | null;
    isDateModified?: boolean;
    classification?: string;
    isClassificationModified?: boolean;
    clearAll?: boolean;
  }) => {
    if (!pendingChange || !editingSector) return;

    const targetSet = new Set(result.targetOrderIds);
    const pool = allOrders || [order];
    const itemsToUpdate = pool.filter(o => targetSet.has(o.id));

    const effectiveDate = result.clearAll
      ? null
      : (result.isDateModified
          ? result.predictedDate
          : (pendingChange.newDate !== undefined ? pendingChange.newDate : undefined));

    const effectiveReason = result.clearAll
      ? ''
      : (result.isClassificationModified ? result.classification : pendingChange.newReason);

    const isDateActuallyChanged = result.clearAll || effectiveDate !== undefined;

    const updatedList: Order[] = itemsToUpdate.map(target => {
      let updatedObservations = { ...(target.sectorObservations || {}) };
      if (result.clearAll) {
        delete updatedObservations[editingSector.id];
      } else if (result.observation) {
        updatedObservations[editingSector.id] = result.observation;
      }

      let updatedStopReasons = { ...(target.sectorStopReasons || {}) };
      if (effectiveReason !== undefined) {
        if (effectiveReason) {
          updatedStopReasons[editingSector.id] = effectiveReason;
        } else {
          delete updatedStopReasons[editingSector.id];
        }
      }

      let updatedPredictedDates = { ...(target.sectorPredictedDates || {}) };
      let updatedPending = { ...(target.sectorPredictedDatesPending || {}) };

      if (isDateActuallyChanged) {
        if (effectiveDate === null) {
          delete updatedPredictedDates[editingSector.id];
        } else {
          updatedPredictedDates[editingSector.id] = effectiveDate;
        }
        delete updatedPending[editingSector.id];
      }

      return {
        ...target,
        sectorObservations: updatedObservations,
        sectorStopReasons: updatedStopReasons,
        sectorPredictedDates: updatedPredictedDates,
        sectorPredictedDatesPending: updatedPending
      };
    });

    if (onUpdateMultipleOrders) {
      onUpdateMultipleOrders(updatedList);
    } else {
      updatedList.forEach(onUpdateOrder);
    }

    setPendingChange(null);
    setEditingSector(null);
  };

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingSector) {
          setEditingSector(null);
        } else {
          onClose();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        if (editingSector) {
          e.preventDefault();
          handleSaveObservation();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingSector, onClose, handleSaveObservation]);
  
  const getSectorProducedQty = (sectorId: string): number => {
      switch (sectorId) {
        case 'tecelagem': return order.felpoCruQty;
        case 'felpo_cru': return order.felpoCruQty;
        case 'tinturaria': return order.tinturariaQty;
        case 'confeccao': return order.confRoupoesQty + order.confFelposQty;
        case 'embalagem': return order.embAcabQty;
        case 'expedicao': return order.stockCxQty;
        default: return 0;
      }
  };

  const getSectorDate = (sectorId: string): Date | null => {
    switch (sectorId) {
      case 'tecelagem': return order.dataTec;
      case 'felpo_cru': return order.felpoCruDate;
      case 'tinturaria': return order.tinturariaDate;
      case 'confeccao': return order.confDate;
      case 'embalagem': return order.armExpDate;
      case 'expedicao': return order.armExpDate;
      default: return null;
    }
  };

  const archivedDocNrs = React.useMemo(() => getArchivedDocNrSet(allOrders || [order]), [allOrders, order]);
  const isArchived = isOrderDocumentArchived(order, archivedDocNrs);
  const archivePendingTolerance = useArchivePendingTolerance();
  const docArchiveStatusMap = React.useMemo(
    () => getDocumentArchiveStatusMap(allOrders || [order], archivePendingTolerance),
    [allOrders, order, archivePendingTolerance]
  );
  const effectiveArchiveBadgeStatus = !isArchived
    ? getEffectiveOrderArchiveStatus(order, docArchiveStatusMap, archivePendingTolerance)
    : 'none';

  const missingQty = Math.max(0, order.qtyRequested - order.stockCxQty);

  const {
    isCompactDevice,
    isHeaderVisible,
    scrollHandlers,
  } = useMobileHeader(false);

  return (
    <div className="bg-[#f8fafc] dark:bg-slate-950 w-full h-full flex flex-col overflow-hidden">
        {/* Header matching LAYOUT.png (Auto-hide em mobile ao fazer scroll down) */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out shrink-0 ${
            isCompactDevice && !isHeaderVisible
              ? 'grid-rows-[0fr] opacity-0 pointer-events-none'
              : 'grid-rows-[1fr] opacity-100'
          }`}
        >
        <div className={`min-h-0 ${isCompactDevice && !isHeaderVisible ? 'overflow-hidden' : ''}`}>
        <header className="px-3 md:px-8 py-2 md:py-3 flex justify-between items-start shrink-0">
          <div className="space-y-0.5 min-w-0 flex-1 pr-2">
            <div className="flex items-center gap-1.5 md:gap-2">
                <div className="text-blue-600 dark:text-blue-400 shrink-0">
                    <User size={18} strokeWidth={2.5} />
                </div>
                <h1 className="text-base md:text-2xl font-black text-[#1e40af] dark:text-blue-400 uppercase tracking-tight flex items-center gap-2 truncate">
                    <span className="truncate">{order.clientName}</span>
                    <span className="text-[#94a3b8] font-bold text-sm md:text-xl shrink-0">{order.docNr}</span>
                </h1>
                {isArchived && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wide bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                    <Archive size={11} /> Arquivada
                  </span>
                )}
                {!isArchived && effectiveArchiveBadgeStatus === 'awaiting' && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wide bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0"
                    title={
                      order.awaitingArchiveFromErp
                        ? 'Encomenda ausente no último ficheiro Excel do ERP externo (já arquivada no ERP) — Aguarda Arquivamento'
                        : `Facturada ≥ ${Math.round((100 - archivePendingTolerance) * 100) / 100}% da Qtd Pedida ou Em Aberto ≤ 0 (aguarda arquivamento)`
                    }
                  >
                    <Archive size={11} /> Aguarda Arquivamento
                  </span>
                )}
                {!isArchived && effectiveArchiveBadgeStatus === 'pending' && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wide bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0"
                    title={`Pendente de arquivo (Em Aberto até ${archivePendingTolerance}% da Qtd Pedida ou encomenda com itens ainda por faturar)`}
                  >
                    <Archive size={11} /> Pendentes de Arquivo
                  </span>
                )}
            </div>
            <div className="text-[#64748b] dark:text-slate-400 font-bold text-xs md:text-base flex items-center gap-1.5 pl-5 md:pl-7 truncate">
                <span className="truncate">{order.reference} - {order.colorDesc}</span>
                <span className="text-[#cbd5e1] shrink-0">•</span>
                <span className="shrink-0">{order.sizeDesc || order.size}</span>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 md:p-2 hover:bg-white dark:hover:bg-slate-800 rounded-full text-slate-400 transition-all border border-transparent hover:border-slate-200 dark:hover:border-slate-700 shadow-sm shrink-0">
            <X size={22} />
          </button>
        </header>
        </div>
        </div>

        {/* 3-Column Content Layout */}
        <div
          className="flex-1 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden px-2 md:px-6 pb-12 lg:pb-2 gap-3 lg:gap-6"
          {...scrollHandlers}
        >

            {/* Combined Column 1 & 2: FLUXO + OBS (Vertical Scrollable) */}
            <main className="flex-1 flex flex-col min-w-0 lg:overflow-hidden">
                <div className="grid grid-cols-[96px_1fr] gap-6 mb-3 px-2">
                    <h3 className="text-[9px] font-black text-[#94a3b8] dark:text-slate-500 uppercase tracking-widest text-center animate-pulse">Fluxo de Produção</h3>
                    <h3 className="text-[10.5px] font-black text-[#1e293b] dark:text-slate-200 uppercase tracking-tight text-center">Histórico de Observações</h3>
                </div>

                <div className="flex-1 lg:overflow-y-auto pr-0 lg:pr-4 custom-scrollbar">
                    <div className="space-y-6 pb-4">
                        {/* Observações Gerais / Planeamento */}
                        {(() => {
                            const generalObs = order.generalObservation || order.sectorObservations?.['planeamento'] || '';
                            const generalReason = order.generalClassification || order.sectorStopReasons?.['planeamento'] || '';
                            const generalPredDate = order.generalPredictedDate || order.sectorPredictedDates?.['planeamento'] || null;
                            if (!generalObs && !generalReason && !generalPredDate) return null;
                            return (
                                <div className="grid grid-cols-[96px_1fr] gap-6 items-start">
                                    <div className="flex flex-col items-center gap-1 shrink-0">
                                        <div className="w-9 h-9 rounded-lg flex items-center justify-center shadow-sm bg-indigo-600">
                                            <MessageSquare size={16} className="text-white" />
                                        </div>
                                        <span className="text-[8.5px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-tighter text-center leading-none">
                                            Geral / Plan.
                                        </span>
                                    </div>
                                    <div className="bg-indigo-50/40 dark:bg-indigo-950/20 rounded-xl p-3 border border-indigo-200/80 dark:border-indigo-900/60 shadow-sm">
                                        <div className="flex justify-between items-start mb-2">
                                            <div className="flex items-center gap-2">
                                                <div className="p-1.5 bg-indigo-100 dark:bg-indigo-900/40 rounded-lg text-indigo-600 dark:text-indigo-400">
                                                    <MessageSquare size={14} />
                                                </div>
                                                <div>
                                                    <h4 className="font-black text-indigo-700 dark:text-indigo-300 text-[10.5px] uppercase tracking-tight">Geral / Planeamento</h4>
                                                    {generalReason && (
                                                        <div className="flex items-center gap-1.5 mt-0.5 text-rose-500 font-bold text-[8.5px] uppercase">
                                                            <AlertCircle size={10} /> {generalReason}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            {generalPredDate && (
                                                <span className="text-[8.5px] font-black text-indigo-600 dark:text-indigo-400 uppercase">
                                                    Prev. Geral: {formatDate(generalPredDate)}
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-sm py-1 px-1">
                                            <p className={`whitespace-pre-wrap break-words leading-relaxed ${generalObs ? 'text-slate-700 dark:text-slate-200 font-medium' : 'text-slate-400 dark:text-slate-500 italic'}`}>
                                                {generalObs || 'Sem observações'}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}

                        {SECTORS.map((s) => {
                            const sectorState = getSectorState(order, s.id);
                            const producedQty = getSectorProducedQty(s.id);
                            const SectorIcon = s.icon;
                            const isCompleted = sectorState === SectorState.COMPLETED || producedQty >= order.qtyRequested;

                            const obs = order.sectorObservations?.[s.id];
                            const reason = order.sectorStopReasons?.[s.id];
                            const sectorDate = getSectorDate(s.id);
                            const predDate = order.sectorPredictedDates?.[s.id];
                            const hasWritePerm = user?.permissions?.sectors?.[s.id] === 'write';

                            return (
                                <div key={s.id} className="grid grid-cols-[96px_1fr] gap-6 items-start">
                                    {/* Flow Icon Column */}
                                    <div className="flex flex-col items-center gap-1 group shrink-0">
                                        <button
                                            onClick={() => handleSectorClick(s)}
                                            className={`w-9 h-9 rounded-lg flex items-center justify-center relative transition-all active:scale-95 shadow-sm ${isCompleted ? 'bg-[#10b981]' : 'bg-slate-200 dark:bg-slate-800'}`}
                                        >
                                            <SectorIcon size={16} className="text-white" />
                                            {isCompleted && (
                                                <div className="absolute -top-1 -right-1 bg-white dark:bg-slate-900 rounded-full p-0.5 shadow-xs">
                                                    <CheckCircle size={10} className="text-[#10b981]" />
                                                </div>
                                            )}
                                        </button>

                                        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 px-1 py-0 rounded-sm shadow-xs whitespace-nowrap">
                                            <span className="text-[8.5px] font-bold text-slate-400">{order.qtyRequested.toLocaleString('pt-PT')} / </span>
                                            <span className="text-[8.5px] font-black text-[#10b981]">{producedQty.toLocaleString('pt-PT')}</span>
                                        </div>

                                        <span className="text-[8.5px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-tighter text-center leading-none">
                                            {s.name}
                                        </span>
                                    </div>

                                    {/* Observation Card Column */}
                                    <div className="bg-white dark:bg-slate-900 rounded-xl p-3 border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow group relative">
                                        <div className="flex justify-between items-start mb-2">
                                            <div className="flex items-center gap-2">
                                                <div className="p-1.5 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-blue-600 dark:text-blue-400">
                                                    <SectorIcon size={14} />
                                                </div>
                                                <div>
                                                    <h4 className="font-black text-[#2563eb] dark:text-blue-400 text-[10.5px] uppercase tracking-tight">{s.name}</h4>
                                                    {reason && (
                                                        <div className="flex items-center gap-1.5 mt-0.5 text-rose-500 font-bold text-[8.5px] uppercase">
                                                            <AlertCircle size={10} /> {reason}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="text-right flex flex-col gap-0.5">
                                                {sectorDate && <span className="text-[8.5px] font-bold text-slate-400 uppercase">Data Sector: {formatDate(sectorDate)}</span>}
                                                {predDate && <span className="text-[8.5px] font-black text-rose-500 uppercase">Data Prevista: {formatDate(predDate)}</span>}
                                            </div>
                                        </div>

                                        <div
                                            onClick={() => hasWritePerm && handleSectorClick(s)}
                                            className={`text-sm py-2 px-1 rounded-lg transition-colors ${hasWritePerm ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50' : ''}`}
                                        >
                                            <p className={`whitespace-pre-wrap break-words leading-relaxed ${obs ? 'text-slate-600 dark:text-slate-300 font-medium' : 'text-slate-400 dark:text-slate-600 italic'}`}>
                                                {obs || (hasWritePerm ? 'Sem observações (Clique para editar)' : 'Sem observações')}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Edit Observation Overlay/Modal-like area */}
                {editingSector && (
                    <div className="mt-4 bg-white dark:bg-slate-900 border-2 border-blue-500 rounded-2xl p-4 shadow-2xl animate-in slide-in-from-bottom-4">
                        <div className="flex justify-between items-center mb-3">
                            <h4 className="text-[10.5px] font-black text-blue-600 uppercase flex items-center gap-2">
                                <MessageSquare size={16} /> Editar Notas & Previsão: {editingSector.name}
                            </h4>
                            <button onClick={() => setEditingSector(null)} className="text-slate-400 hover:text-slate-600"><X size={18}/></button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                             <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                                 <span className="text-[10.5px] font-black text-rose-500 uppercase flex items-center gap-1 shrink-0">
                                    <AlertCircle size={14}/> Motivo:
                                 </span>
                                 <StopReasonSelector
                                    currentReason={stopReason} 
                                    onSelect={setStopReason} 
                                    hierarchy={stopReasonsHierarchy}
                                 />
                             </div>
                             <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                                 <span className="text-[10.5px] font-black text-blue-600 dark:text-blue-400 uppercase flex items-center gap-1 shrink-0">
                                    <Calendar size={14}/> Data Prevista / Saída:
                                 </span>
                                 <input
                                    type="date"
                                    value={editDate}
                                    onChange={(e) => setEditDate(e.target.value)}
                                    className="text-[10.5px] p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none font-bold text-slate-700 dark:text-slate-200 flex-1 min-w-0"
                                 />
                             </div>
                        </div>
                        <textarea
                            value={obsText}
                            onChange={(e) => setObsText(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-sm text-slate-700 dark:text-slate-300 focus:ring-2 focus:ring-blue-500 outline-none h-28 resize-none"
                            placeholder="Escreva as observações aqui..."
                        />
                        <div className="flex justify-end gap-3 mt-3">
                            <button
                                onClick={() => setEditingSector(null)}
                                className="px-4 py-2 text-[10.5px] font-bold text-slate-500 hover:text-slate-700 uppercase"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleSaveObservation}
                                className="bg-blue-600 text-white px-6 py-2 rounded-xl text-[10.5px] font-black uppercase flex items-center gap-2 shadow-lg shadow-blue-500/20 active:scale-95"
                            >
                                <Save size={16} /> Guardar Alterações
                            </button>
                        </div>
                    </div>
                )}

                {/* Audit History (Admin Only) */}
                {user?.role === 'admin' && order.predictedDatesHistory && order.predictedDatesHistory.length > 0 && (
                    <div className="mt-8 border-t border-slate-200 dark:border-slate-800 pt-6 animate-in fade-in">
                        <h4 className="text-[10.5px] font-black text-slate-800 dark:text-slate-200 uppercase flex items-center gap-2 mb-4">
                            <FileIcon size={16} /> Histórico de Alterações de Datas
                        </h4>
                        <div className="space-y-3">
                            {[...order.predictedDatesHistory].sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime()).map((h, i) => {
                                const sectorName = SECTORS.find(s => s.id === h.sectorId)?.name || h.sectorId;
                                return (
                                    <div key={i} className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800 flex justify-between items-center text-sm">
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10.5px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-full font-bold uppercase">{sectorName}</span>
                                                <span className="text-[10.5px] bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 px-2 py-0.5 rounded-full font-bold uppercase flex items-center gap-1"><User size={10} /> {h.changedBy}</span>
                                            </div>
                                            <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                                <span>Data anterior: <span className="font-bold text-slate-800 dark:text-slate-200 break-words">{h.oldDate ? formatDate(h.oldDate) : 'N/A'}</span></span>
                                                <span className="text-slate-300 dark:text-slate-600">→</span>
                                                <span>Nova data: <span className="font-bold text-slate-800 dark:text-slate-200 break-words">{h.newDate ? formatDate(h.newDate) : 'N/A'}</span></span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end">
                                            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-medium">
                                                {formatDateTime(h.changedAt)}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </main>

            {/* Column 3: Info (Right) */}
            <aside className="w-full lg:w-72 shrink-0 flex flex-col gap-4 lg:overflow-y-auto pr-0 lg:pr-1 custom-scrollbar">

                {/* QTD EM FALTA Card */}
                <section className="bg-[#0f172a] rounded-3xl p-6 text-white shadow-xl flex flex-col justify-center border border-slate-800">
                    <p className="text-[10.5px] font-black uppercase tracking-widest text-slate-400 mb-2">Qtd em Falta</p>
                    <div className="flex items-baseline gap-2 mb-4">
                        <span className="text-4xl font-black tabular-nums tracking-tighter">{missingQty.toLocaleString('pt-PT')}</span>
                        <span className="text-[10.5px] font-bold text-slate-500 uppercase">UNI</span>
                    </div>
                    <div className="w-full bg-slate-800 h-2 rounded-full mb-3 overflow-hidden">
                        <div
                            className="h-full bg-blue-500 rounded-full transition-all duration-1000"
                            style={{ width: `${order.qtyRequested > 0 ? Math.min(100, (order.stockCxQty / order.qtyRequested) * 100) : 0}%` }}
                        ></div>
                    </div>
                    <p className="text-[10.5px] font-bold text-slate-500 text-right uppercase tracking-tight">TOTAL PEDIDO: {order.qtyRequested.toLocaleString('pt-PT')}</p>
                </section>

                {/* Dates Section */}
                <div className="space-y-2">
                    <DateRow label="Emissão" date={order.issueDate} />
                    <DateRow label="Armazém Exp." date={order.armExpDate} />
                    <DateRow label="Data Entrega" date={order.requestedDate} highlight />
                </div>

                {/* Info Cards Section */}
                <div className="space-y-3 mt-2">
                    <InfoCard compact icon={<Palette size={16} />} label="Artigo" value={order.articleCode} />
                    <InfoCard compact icon={<FileIcon size={16} />} label="PO" value={order.po} />
                    <InfoCard compact icon={<ShoppingBag size={16} />} label="Referência" value={order.reference} subValue={order.colorDesc} />
                    <InfoCard compact icon={<Ruler size={16} />} label="Medida / Tamanho" value={order.sizeDesc || order.size} />
                </div>

                {/* Resumo de Observações Inseridas no Cartão de Detalhes */}
                {(() => {
                    const insertedObs = collectOrderObservations([order]);
                    if (insertedObs.length === 0) return null;
                    return (
                        <section className="bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-900/50 rounded-2xl p-3.5 space-y-2.5">
                            <div className="flex items-center gap-1.5 text-blue-700 dark:text-blue-300">
                                <MessageSquare size={13} className="shrink-0" />
                                <h4 className="text-[10px] font-black uppercase tracking-wider">Observações Inseridas</h4>
                            </div>
                            <div className="space-y-2">
                                {insertedObs.map(entry => (
                                    <div key={entry.key} className="bg-white dark:bg-slate-900 rounded-xl p-2.5 border border-slate-200/70 dark:border-slate-800">
                                        <p className="text-[9.5px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-0.5">
                                            {entry.sectionLabel}
                                        </p>
                                        {entry.reason && (
                                            <p className="text-[9.5px] font-bold text-rose-600 dark:text-rose-400 mb-0.5 flex items-center gap-1">
                                                <AlertCircle size={10} className="shrink-0" />
                                                <span>{entry.reason}</span>
                                            </p>
                                        )}
                                        {entry.text && (
                                            <p className="text-[11px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words leading-snug">
                                                {entry.text}
                                            </p>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </section>
                    );
                })()}

                {/* Additional Badges if needed */}
                <div className="flex flex-wrap gap-2 mt-2">
                    {order.priority ? (
                        <div className={`px-3 py-1.5 rounded-xl border flex items-center gap-2 ${getPriorityClasses(order.priority)}`}>
                            <Flag size={12} strokeWidth={3} />
                            <span className="text-[10.5px] font-black uppercase tracking-wide">Prioridade {order.priority === 1 ? 'Alta' : order.priority === 2 ? 'Média' : 'Baixa'}</span>
                        </div>
                    ) : null}
                    {order.isManual ? (
                        <div className="px-3 py-1.5 rounded-xl border bg-indigo-50 border-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800 flex items-center gap-2">
                            <Hand size={12} strokeWidth={3} />
                            <span className="text-[10.5px] font-black uppercase tracking-wide">Conf. Manual</span>
                        </div>
                    ) : null}
                    {isArchived ? (
                        <div className="px-3 py-1.5 rounded-xl border bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800 flex items-center gap-2">
                            <Archive size={12} strokeWidth={2.5} />
                            <span className="text-[10.5px] font-black uppercase tracking-wide">Arquivada</span>
                        </div>
                    ) : effectiveArchiveBadgeStatus === 'awaiting' ? (
                        <div className="px-3 py-1.5 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800 flex items-center gap-2">
                            <Archive size={12} strokeWidth={2.5} />
                            <span className="text-[10.5px] font-black uppercase tracking-wide">Aguarda Arquivamento</span>
                        </div>
                    ) : effectiveArchiveBadgeStatus === 'pending' ? (
                        <div className="px-3 py-1.5 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800 flex items-center gap-2">
                            <Archive size={12} strokeWidth={2.5} />
                            <span className="text-[10.5px] font-black uppercase tracking-wide">Pendentes de Arquivo</span>
                        </div>
                    ) : null}
                </div>
            </aside>
        </div>

        {/* Modal de Validação Obrigatória de Observações e Seleção de Âmbito de Itens */}
        {pendingChange && (
          <OrderChangeModal
            isOpen={true}
            onClose={() => setPendingChange(null)}
            docNr={pendingChange.docNr}
            items={pendingChange.items}
            clientName={pendingChange.clientName}
            sectorName={pendingChange.sectorName}
            sectorId={editingSector?.id}
            currentReason={pendingChange.currentReason}
            newReason={pendingChange.newReason}
            currentDate={pendingChange.currentDate}
            newDate={pendingChange.newDate}
            initialObservation={pendingChange.initialObservation}
            onConfirm={handleConfirmDetailsChange}
          />
        )}
    </div>
  );
};

const InfoCard = ({ icon, label, value, subValue, compact }: any) => (
  <div className={`p-4 rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm transition-all hover:border-blue-100 dark:hover:border-blue-900 ${compact ? 'py-3 px-4' : ''}`}>
    <div className="flex items-center gap-3 mb-1">
        <div className="text-blue-500 dark:text-blue-400">{icon}</div>
        <p className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">{label}</p>
    </div>
    <p className="text-sm font-black text-slate-800 dark:text-slate-200 break-words leading-tight ml-7 uppercase tracking-tight">{value}</p>
    {subValue && <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1 ml-7 font-bold uppercase">{subValue}</p>}
  </div>
);

const DateRow = ({ label, date, highlight }: any) => (
  <div className={`flex justify-between items-center px-5 py-3 rounded-2xl border transition-all ${highlight ? 'bg-rose-50 border-rose-100 dark:bg-rose-900/20 dark:border-rose-900/50' : 'bg-white border-slate-100 dark:bg-slate-900 dark:border-slate-800 shadow-sm'}`}>
    <span className={`text-[10.5px] font-black uppercase tracking-tight ${highlight ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>{label}</span>
    <span className={`text-sm font-black tabular-nums ${highlight ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-200'}`}>{formatDate(date)}</span>
  </div>
);

const getPriorityClasses = (p: number) => {
    switch(p) {
        case 1: return 'bg-red-50 text-red-700 border-red-100 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800';
        case 2: return 'bg-orange-50 text-orange-700 border-orange-100 dark:bg-orange-900/30 dark:text-orange-400 dark:border-orange-800';
        case 3: return 'bg-yellow-50 text-yellow-700 border-yellow-100 dark:bg-yellow-900/30 dark:text-yellow-400 dark:border-yellow-800';
        default: return '';
    }
};

export default OrderDetails;

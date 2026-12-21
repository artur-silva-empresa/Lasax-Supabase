import React from 'react';
import { useTableFontScale } from '../hooks/useTableFontScale';
import TableFontScaleSlider from './TableFontScaleSlider';
import ObservationsModal from './ObservationsModal';
import { 
  ChevronLeft, 
  ChevronRight,
  ChevronDown,
  Layers,
  Edit2,
  X,
  Check,
  AlertCircle,
  AlertTriangle,
  Filter,
  Download,
  Loader2,
  Eye,
  Pencil,
  Archive,
  Flag,
  Calendar,
  Tag
} from 'lucide-react';
import { Order, Sector, User, ProductionCapacity } from '../types';
import { getWeekRange, exportCustomColumns, loadExportColumnsConfig, DEFAULT_SELECTED_COLUMNS } from '../services/dataService';
import { acquireExcelSaveTarget, ExcelSaveTarget } from '../utils/excelExportUtils';
import { formatDate } from '../utils/formatters';
import StopReasonSelector from './StopReasonSelector';
import { calcOrderCapacityInfo } from '../utils/capacityUtils';
import { SECTORS } from '../constants';
import HighlightText from './HighlightText';
import OrderChangeModal from './OrderChangeModal';
import {
  getArchivedDocNrSet,
  isOrderDocumentArchived,
  getNormalizedDocKey,
  getOrderLineArchiveStatus,
  getDocumentArchiveStatusMap,
  getEffectiveOrderArchiveStatus,
  matchesArchiveQueueFilter,
} from '../utils/orderArchiveUtils';
import { useArchivePendingTolerance } from '../hooks/useArchivePendingTolerance';
import {
  UniversalListingFilters,
  getOrderSeriesValue,
  matchesSeriesFilter,
  matchesExactStringFilter,
  matchesUniversalStatus,
  matchesPriorityAndManual,
  hasActiveUniversalFilters,
  countActiveUniversalFilters,
  buildFamilyOptions,
  matchesFamilyFilter,
  matchesOrderTextSearch,
  buildExportFileName,
} from '../utils/listingFilterUtils';
import UniversalFilterBar from './UniversalFilterBar';
import ExportableColumnsModal from './ExportableColumnsModal';
import { useMobileHeader } from '../hooks/useMobileHeader';
import { usePersistentUniversalFilters } from '../hooks/useUniversalFilters';

interface SectorOrderTableProps {
  orders: Order[];
  allOrders?: Order[];
  sector: Sector;
  onViewDetails: (order: Order) => void;
  onUpdateOrder: (order: Order) => void;
  onUpdateMultipleOrders?: (orders: Order[]) => void;
  stopReasonsHierarchy: any[];
  user: User | null;
  capacities?: ProductionCapacity[];
  globalSearchTerm?: string;
  globalFilterDate?: Date | null;
  onGlobalFilterDateChange?: (date: Date | null) => void;
  universalFilters?: UniversalListingFilters;
  onUpdateUniversalFilters?: (patch: Partial<UniversalListingFilters>) => void;
  onResetUniversalFilters?: () => void;
}

const ITEMS_PER_PAGE = 50;

// Helper para número da semana ISO
const getISOWeek = (d: Date) => {
  const date = new Date(d.getTime());
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
  const week1 = new Date(date.getFullYear(), 0, 4);
  return 1 + Math.round(((date.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);
};

const ResizableHeader = ({ 
  colId, 
  title, 
  width, 
  onResize, 
  className = '' 
}: { 
  colId: string, 
  title: React.ReactNode, 
  width?: number | string, 
  onResize: (id: string, e: React.MouseEvent | React.TouchEvent) => void,
  className?: string 
}) => {
  return (
    <th 
      className={`relative px-2 py-1.5 text-[8.5px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider group ${className}`}
      style={width ? (typeof width === 'number' ? { width: `${width}px` } : { width }) : {}}
    >
      <div className="truncate w-full">{title}</div>
      <div 
        onMouseDown={(e) => onResize(colId, e)}
        onTouchStart={(e) => onResize(colId, e)}
        className="absolute right-0 top-0 h-full w-3 cursor-col-resize hover:bg-blue-400/50 active:bg-blue-500 z-10"
        style={{ transform: 'translateX(50%)' }}
      />
    </th>
  );
};

const SectorOrderTable: React.FC<SectorOrderTableProps> = ({ 
  orders, 
  allOrders,
  sector, 
  onViewDetails, 
  onUpdateOrder, 
  onUpdateMultipleOrders,
  stopReasonsHierarchy, 
  user, 
  capacities = [], 
  globalSearchTerm, 
  globalFilterDate, 
  onGlobalFilterDateChange,
  universalFilters,
  onUpdateUniversalFilters,
  onResetUniversalFilters
}) => {
  const { scalePct, setScalePct, resetScale } = useTableFontScale();
  const {
    filters,
    updateFilters,
    resetFilters,
  } = usePersistentUniversalFilters({
    externalFilters: universalFilters,
    onExternalUpdate: onUpdateUniversalFilters,
    onExternalReset: onResetUniversalFilters,
  });

  const searchTerm = filters.searchTerm;
  const setSearchTerm = (val: string) => updateFilters({ searchTerm: val });
  const deferredSearch = React.useDeferredValue(searchTerm);

  const archivedDocNrs = React.useMemo(() => getArchivedDocNrSet(allOrders || orders), [allOrders, orders]);
  const nonArchivedPool = React.useMemo(() => {
    const basePool = allOrders || orders;
    if (filters.filterArchived === 'active') {
      return basePool.filter(o => !isOrderDocumentArchived(o, archivedDocNrs));
    }
    if (filters.filterArchived === 'archived') {
      return basePool.filter(o => isOrderDocumentArchived(o, archivedDocNrs));
    }
    return basePool;
  }, [allOrders, orders, filters.filterArchived, archivedDocNrs]);

  const scopedOrders = React.useMemo(() => {
    if (filters.filterArchived === 'active') {
      return orders.filter(o => !isOrderDocumentArchived(o, archivedDocNrs));
    }
    if (filters.filterArchived === 'archived') {
      return orders.filter(o => isOrderDocumentArchived(o, archivedDocNrs));
    }
    return orders;
  }, [orders, filters.filterArchived, archivedDocNrs]);

  const [currentPage, setCurrentPage] = React.useState(1);
  // Hook partilhado para ocultar filtros e cabeçalhos ao fazer scroll no smartphone
  const {
    isCompactDevice,
    isHeaderVisible,
    showMobileFilters,
    setShowMobileFilters,
    toggleMobileFilters,
    scrollHandlers,
  } = useMobileHeader(false);

  // Estados para exportação Tabela Personalizada
  const [isExportingTable, setIsExportingTable] = React.useState(false);
  const [tableExportSuccess, setTableExportSuccess] = React.useState(false);
  const [showExportConfigModal, setShowExportConfigModal] = React.useState(false);
  const [viewingObservations, setViewingObservations] = React.useState<{
    docNr: string;
    clientName?: string;
    items: Order[];
    subtitle?: string;
  } | null>(null);
  const sectorPageKey = `sector-${sector.id}`;
  
  // State for column widths
  const [columnWidths, setColumnWidths] = React.useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem('sector_table_col_widths');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const handleColResize = React.useCallback((colId: string, e: React.MouseEvent | React.TouchEvent) => {
    // e.preventDefault();
    const th = (e.target as HTMLElement).closest('th');
    if (!th) return;
    
    // Determine start coordinate
    const clientX = 'touches' in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const startX = clientX;
    const startWidth = th.offsetWidth;
    let finalWidth = startWidth;

    const onMove = (moveEvent: MouseEvent | TouchEvent) => {
      const currentX = 'touches' in moveEvent ? moveEvent.touches[0].clientX : (moveEvent as MouseEvent).clientX;
      finalWidth = Math.max(60, startWidth + (currentX - startX));
      setColumnWidths(prev => ({ ...prev, [colId]: finalWidth }));
    };

    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchend', onUp);
      document.body.style.cursor = 'default';
      document.body.style.userSelect = 'auto';
      
      setColumnWidths(prev => {
        const next = { ...prev, [colId]: finalWidth };
        localStorage.setItem('sector_table_col_widths', JSON.stringify(next));
        return next;
      });
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchend', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  // State for inline editing
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editObs, setEditObs] = React.useState('');
  const [editDate, setEditDate] = React.useState<string>('');

  // Helper to get sector specific data
  const getSectorProducedQty = (order: Order): number => {
    switch (sector.id) {
      case 'tecelagem': return order.felpoCruQty;
      case 'felpo_cru': return order.felpoCruQty;
      case 'tinturaria': return order.tinturariaQty;
      case 'confeccao': return order.confRoupoesQty + order.confFelposQty;
      case 'embalagem': return order.embAcabQty;
      case 'expedicao': return order.stockCxQty;
      default: return 0;
    }
  };

  const getSectorDate = (order: Order): Date | null => {
    switch (sector.id) {
      case 'tecelagem': return order.dataTec || order.sectorPredictedDates?.['tecelagem'] || order.requestedDate || null;
      case 'felpo_cru': return order.felpoCruDate || order.sectorPredictedDates?.['felpo_cru'] || order.requestedDate || null;
      case 'tinturaria': return order.tinturariaDate || order.sectorPredictedDates?.['tinturaria'] || order.requestedDate || null;
      case 'confeccao': return order.confDate || order.sectorPredictedDates?.['confeccao'] || order.requestedDate || null;
      case 'embalagem': return order.armExpDate || order.sectorPredictedDates?.['embalagem'] || order.requestedDate || null;
      case 'expedicao': return order.armExpDate || order.sectorPredictedDates?.['expedicao'] || order.requestedDate || null;
      default: return order.requestedDate || null;
    }
  };

  // Filtros Universais
  const filterDocSeries = filters.filterDocSeries || [];
  const filterClient = filters.filterClient || [];
  const filterComercial = filters.filterComercial || [];
  const filterReference = filters.filterReference || [];
  const filterFamilies = filters.filterFamilies || [];
  const filterStatus = filters.filterStatus || [];
  const filterPriority = filters.filterPriority || [];
  const filterManual = filters.filterManual;
  const filterHasObservations = filters.filterHasObservations;
  const filterWeekMode = filters.filterWeekMode;
  const filterArchived = filters.filterArchived;
  const filterArchiveQueue = filters.filterArchiveQueue || [];
  const setFilterArchiveQueue = (val: string[]) => updateFilters({ filterArchiveQueue: val });

  const archivePendingTolerance = useArchivePendingTolerance();
  const docArchiveStatusMap = React.useMemo(
    () => getDocumentArchiveStatusMap(allOrders || orders, archivePendingTolerance),
    [allOrders, orders, archivePendingTolerance]
  );

  const renderDocArchiveQueueBadge = (groupDocNr: string, isGroupArchived: boolean, fallbackOrder: Order) => {
    if (isGroupArchived) return null;
    const key = groupDocNr && groupDocNr !== '-' ? groupDocNr.trim() : getNormalizedDocKey(fallbackOrder);
    const summary = key ? docArchiveStatusMap.get(key) : undefined;
    if (!summary) return null;

    if (summary.docStatus === 'awaiting') {
      const tooltipText =
        summary.fromErpMissingCount === summary.totalCount
          ? 'Encomenda ausente no último ficheiro Excel do ERP externo (já arquivada no ERP) — Aguarda Arquivamento'
          : summary.fromErpMissingCount > 0
          ? 'Todos os itens cumprem os critérios ou já saíram do ficheiro Excel do ERP — Aguarda Arquivamento'
          : `Todos os itens têm 'Facturada' ≥ ${Math.round((100 - archivePendingTolerance) * 100) / 100}% da 'Qtd Pedida' ou 'Em Aberto' ≤ 0 (aguarda arquivamento)`;
      return (
        <span
          className="inline-flex items-center px-1 py-0.2 rounded text-[8px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700 shrink-0 whitespace-nowrap"
          title={tooltipText}
        >
          Aguarda Arquivamento
        </span>
      );
    }
    if (summary.docStatus === 'pending') {
      const hasPartialAwaiting = summary.awaitingCount > 0 && summary.awaitingCount < summary.totalCount;
      return (
        <span
          className="inline-flex items-center px-1 py-0.2 rounded text-[8px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700 shrink-0 whitespace-nowrap"
          title={
            hasPartialAwaiting
              ? `${summary.awaitingCount} de ${summary.totalCount} itens cumprem o critério de arquivamento; restantes itens por concluir/faturar até ${100 - archivePendingTolerance}%`
              : `Encomenda com 'Em Aberto' até ${archivePendingTolerance}% da 'Qtd Pedida' ou itens ainda por concluir`
          }
        >
          {hasPartialAwaiting
            ? `Pendentes de Arquivo (${summary.awaitingCount}/${summary.totalCount})`
            : 'Pendentes de Arquivo'}
        </span>
      );
    }
    return null;
  };

  const renderLineArchiveQueueBadge = (item: Order, isItemArchived: boolean) => {
    if (isItemArchived) return null;
    const status = getEffectiveOrderArchiveStatus(item, docArchiveStatusMap, archivePendingTolerance);
    if (status === 'awaiting') {
      return (
        <span
          className="inline-flex items-center px-1 py-0.2 rounded text-[8px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700 shrink-0 whitespace-nowrap"
          title={
            item.awaitingArchiveFromErp
              ? 'Encomenda ausente no último ficheiro Excel do ERP externo (já arquivada no ERP) — Aguarda Arquivamento'
              : `Todos os itens da encomenda cumprem os critérios ('Facturada' ≥ ${Math.round((100 - archivePendingTolerance) * 100) / 100}% da 'Qtd Pedida' ou 'Em Aberto' ≤ 0)`
          }
        >
          Aguarda Arquivamento
        </span>
      );
    }
    if (status === 'pending') {
      const lineStatus = getOrderLineArchiveStatus(item, archivePendingTolerance);
      return (
        <span
          className="inline-flex items-center px-1 py-0.2 rounded text-[8px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700 shrink-0 whitespace-nowrap"
          title={
            lineStatus === 'awaiting'
              ? 'Este item cumpre o critério, mas a encomenda tem outros itens que ainda não cumprem (Pendentes de Arquivo)'
              : `Encomenda com 'Em Aberto' até ${archivePendingTolerance}% da 'Qtd Pedida' ou nem todos os itens cumprem os critérios de arquivamento`
          }
        >
          Pendentes de Arquivo
        </span>
      );
    }
    return null;
  };

  const setFilterDocSeries = (val: string[]) => {
    const bySeries = val.length > 0 ? scopedOrders.filter(o => matchesSeriesFilter(o, val)) : scopedOrders;
    const validCom = new Set(bySeries.map(o => o.comercial).filter(Boolean));
    const nextCom = filterComercial.filter(c => validCom.has(c));
    const byCom = nextCom.length > 0 ? bySeries.filter(o => matchesExactStringFilter(o.comercial, nextCom)) : bySeries;
    const validClients = new Set(byCom.map(o => o.clientName).filter(Boolean));
    const nextClient = filterClient.filter(c => validClients.has(c));
    const byClient = nextClient.length > 0 ? byCom.filter(o => matchesExactStringFilter(o.clientName, nextClient)) : byCom;
    const validRefs = new Set(byClient.map(o => o.reference).filter(Boolean));
    updateFilters({
      filterDocSeries: val,
      filterComercial: nextCom,
      filterClient: nextClient,
      filterReference: filterReference.filter(r => validRefs.has(r)),
    });
  };
  const setFilterComercial = (val: string[]) => {
    let filtered = filterDocSeries.length > 0 ? scopedOrders.filter(o => matchesSeriesFilter(o, filterDocSeries)) : scopedOrders;
    if (val.length > 0) filtered = filtered.filter(o => matchesExactStringFilter(o.comercial, val));
    const validClients = new Set(filtered.map(o => o.clientName).filter(Boolean));
    const nextClient = filterClient.filter(c => validClients.has(c));
    if (nextClient.length > 0) filtered = filtered.filter(o => matchesExactStringFilter(o.clientName, nextClient));
    const validRefs = new Set(filtered.map(o => o.reference).filter(Boolean));
    updateFilters({
      filterComercial: val,
      filterClient: nextClient,
      filterReference: filterReference.filter(r => validRefs.has(r)),
    });
  };
  const setFilterClient = (val: string[]) => {
    let filtered = filterDocSeries.length > 0 ? scopedOrders.filter(o => matchesSeriesFilter(o, filterDocSeries)) : scopedOrders;
    if (filterComercial.length > 0) filtered = filtered.filter(o => matchesExactStringFilter(o.comercial, filterComercial));
    if (val.length > 0) filtered = filtered.filter(o => matchesExactStringFilter(o.clientName, val));
    const validRefs = new Set(filtered.map(o => o.reference).filter(Boolean));
    updateFilters({
      filterClient: val,
      filterReference: filterReference.filter(r => validRefs.has(r)),
    });
  };
  const setFilterReference = (val: string[]) => updateFilters({ filterReference: val });
  const setFilterFamilies = (val: string[]) => updateFilters({ filterFamilies: val });
  const setFilterStatus = (val: string[]) => updateFilters({ filterStatus: val });
  const setFilterPriority = (val: string[]) => updateFilters({ filterPriority: val });
  const setFilterManual = (val: boolean) => updateFilters({ filterManual: val });
  const setFilterHasObservations = (val: boolean) => updateFilters({ filterHasObservations: val });
  const setFilterWeekMode = (val: 'exact' | 'cumulative') => updateFilters({ filterWeekMode: val });
  const setFilterArchived = (val: 'all' | 'active' | 'archived') => updateFilters({ filterArchived: val });

  const filterDate = globalFilterDate !== undefined ? globalFilterDate : filters.filterDate;
  const setFilterDate = onGlobalFilterDateChange || ((val: Date | null) => updateFilters({ filterDate: val }));

  const seriesOptions = React.useMemo(() => {
    const set = new Set(scopedOrders.map(getOrderSeriesValue).filter((v): v is string => v !== null));
    filterDocSeries.forEach(s => set.add(s));
    return Array.from(set).sort();
  }, [scopedOrders, filterDocSeries]);

  const comercialOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries.length > 0) {
        filtered = filtered.filter(o => matchesSeriesFilter(o, filterDocSeries));
    }
    const set = new Set(filtered.map(o => o.comercial).filter(Boolean));
    filterComercial.forEach(c => set.add(c));
    return Array.from(set).sort();
  }, [scopedOrders, filterDocSeries, filterComercial]);

  const clientOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries.length > 0) {
        filtered = filtered.filter(o => matchesSeriesFilter(o, filterDocSeries));
    }
    if (filterComercial.length > 0) {
        filtered = filtered.filter(o => matchesExactStringFilter(o.comercial, filterComercial));
    }
    const set = new Set(filtered.map(o => o.clientName).filter(Boolean));
    filterClient.forEach(c => set.add(c));
    return Array.from(set).sort();
  }, [scopedOrders, filterDocSeries, filterComercial, filterClient]);

  const familyOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries.length > 0) {
        filtered = filtered.filter(o => matchesSeriesFilter(o, filterDocSeries));
    }
    if (filterComercial.length > 0) {
        filtered = filtered.filter(o => matchesExactStringFilter(o.comercial, filterComercial));
    }
    if (filterClient.length > 0) {
        filtered = filtered.filter(o => matchesExactStringFilter(o.clientName, filterClient));
    }
    return buildFamilyOptions(filtered.map(o => o.family), filterFamilies);
  }, [scopedOrders, filterDocSeries, filterComercial, filterClient, filterFamilies]);

  const referenceOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries.length > 0) {
        filtered = filtered.filter(o => matchesSeriesFilter(o, filterDocSeries));
    }
    if (filterComercial.length > 0) {
        filtered = filtered.filter(o => matchesExactStringFilter(o.comercial, filterComercial));
    }
    if (filterClient.length > 0) {
        filtered = filtered.filter(o => matchesExactStringFilter(o.clientName, filterClient));
    }
    if (filterFamilies.length > 0) {
        filtered = filtered.filter(o => matchesFamilyFilter(o.family, filterFamilies));
    }
    const set = new Set(filtered.map(o => o.reference).filter(Boolean));
    filterReference.forEach(r => set.add(r));
    return Array.from(set).sort();
  }, [scopedOrders, filterDocSeries, filterComercial, filterClient, filterFamilies, filterReference]);

  const handlePrevWeek = () => {
    if (filterDate) {
      const newDate = new Date(filterDate);
      newDate.setDate(newDate.getDate() - 7);
      setFilterDate(newDate);
    }
  };

  const handleNextWeek = () => {
    if (filterDate) {
      const newDate = new Date(filterDate);
      newDate.setDate(newDate.getDate() + 7);
      setFilterDate(newDate);
    }
  };

  const hasGlobalSearch = Boolean(globalSearchTerm && globalSearchTerm.trim() !== '');
  const hasActiveFilters = hasActiveUniversalFilters(filters) || hasGlobalSearch;

  const handleResetFilters = () => {
    resetFilters();
    if (onGlobalFilterDateChange) {
      onGlobalFilterDateChange(null);
    }
  };

  const hasSectorObservations = React.useCallback((o: Order) => {
    // 1. Observações explícitas (setor + geral)
    const sectorObs = o.sectorObservations?.[sector.id];
    const hasSpecificObs = typeof sectorObs === 'string' && sectorObs.trim() !== '';
    const hasAnySectorObs = !!(o.sectorObservations && Object.values(o.sectorObservations).some(v => typeof v === 'string' && v.trim() !== ''));
    const hasGenObs = !!(o.generalObservation && o.generalObservation.trim() !== '');
    
    // 2. Classificações / Motivos de paragem (setor + geral)
    const sectorReason = o.sectorStopReasons?.[sector.id];
    const hasSpecificReason = typeof sectorReason === 'string' && sectorReason.trim() !== '';
    const hasAnyReason = !!(o.sectorStopReasons && Object.values(o.sectorStopReasons).some(v => typeof v === 'string' && v.trim() !== ''));
    const hasGenClass = !!(o.generalClassification && o.generalClassification.trim() !== '');

    // 3. Alterações de data de saída / previsões
    const hasPredDate = !!(o.sectorPredictedDates?.[sector.id]) || !!o.generalPredictedDate;
    const hasPendingDate = !!(o.sectorPredictedDatesPending?.[sector.id]);
    const hasDateHistory = !!(o.predictedDatesHistory && o.predictedDatesHistory.some(h => h.sectorId === sector.id));

    // 4. Observações brutas do ficheiro
    const hasRawObs = !!(o._raw && Object.entries(o._raw).some(([k, v]) => 
      /obs|nota|coment/i.test(k) && typeof v === 'string' && v.trim() !== ''
    ));

    return hasSpecificObs || hasAnySectorObs || hasGenObs || hasSpecificReason || hasAnyReason || hasGenClass || hasPredDate || hasPendingDate || hasDateHistory || hasRawObs;
  }, [sector.id]);

  const docNrsWithSectorObservations = React.useMemo(() => {
    const set = new Set<string>();
    scopedOrders.forEach(o => {
      if (hasSectorObservations(o) && o.docNr) {
        set.add(o.docNr.trim());
      }
    });
    return set;
  }, [scopedOrders, hasSectorObservations]);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, globalSearchTerm, filterDocSeries, filterClient, filterComercial, filterFamilies, filterReference, filterStatus, filterPriority, filterManual, filterHasObservations, filterDate, filterWeekMode, filterArchived, filterArchiveQueue]);

  const filteredOrders = React.useMemo(() => {
    let weekStart: Date, weekEnd: Date;
    if (filterDate) {
      const range = getWeekRange(filterDate);
      weekStart = range.start;
      weekEnd = range.end;
    }

    return scopedOrders.filter(o => {
      const matchesDocSeries = matchesSeriesFilter(o, filterDocSeries);
      const matchesClient = matchesExactStringFilter(o.clientName, filterClient);
      const matchesComercial = matchesExactStringFilter(o.comercial, filterComercial);
      const matchesFamilies = matchesFamilyFilter(o.family, filterFamilies);
      const matchesReference = matchesExactStringFilter(o.reference, filterReference);

      const matchesStatus = matchesUniversalStatus(o, filterStatus);
      const matchesFlags = matchesPriorityAndManual(o, filterPriority, filterManual);

      let matchesDate = true;
      if (filterDate && weekStart! && weekEnd!) {
        const sectorDate = getSectorDate(o);
        if (filterWeekMode === 'cumulative') {
          matchesDate = !!(sectorDate && sectorDate <= weekEnd);
        } else {
          matchesDate = !!(sectorDate && sectorDate >= weekStart && sectorDate <= weekEnd);
        }
      }

      let matchesObservations = true;
      if (filterHasObservations) {
        matchesObservations = hasSectorObservations(o) || (!!o.docNr && docNrsWithSectorObservations.has(o.docNr.trim()));
      }

      const globalSearch = (globalSearchTerm || '').trim();
      const search = deferredSearch.trim();
      const extraSearchTexts =
        globalSearch || search
          ? [
              formatDate(getSectorDate(o)),
              formatDate(o.sectorPredictedDates?.[sector.id]),
              o.sectorStopReasons?.[sector.id],
              o.sectorObservations?.[sector.id],
            ]
          : undefined;

      const matchesGlobalSearch = matchesOrderTextSearch(o, globalSearch, extraSearchTexts);
      const matchesSearch = matchesOrderTextSearch(o, search, extraSearchTexts);
      const matchesArchiveQueue = matchesArchiveQueueFilter(o, filterArchiveQueue, docArchiveStatusMap, archivePendingTolerance);

      return matchesDocSeries && 
             matchesClient &&
             matchesComercial && 
             matchesFamilies &&
             matchesReference && 
             matchesStatus && 
             matchesFlags && 
             matchesDate &&
             matchesObservations &&
             matchesGlobalSearch &&
             matchesSearch &&
             matchesArchiveQueue;
    });
  }, [scopedOrders, filterDocSeries, filterClient, filterComercial, filterFamilies, filterReference, filterStatus, filterPriority, filterManual, filterDate, filterWeekMode, filterHasObservations, filterArchiveQueue, docArchiveStatusMap, archivePendingTolerance, deferredSearch, globalSearchTerm, sector.id, hasSectorObservations, docNrsWithSectorObservations]);

  // Definição do grupo por Documento no setor
  interface SectorDocumentGroup {
    docNr: string;
    mainOrder: Order;
    clientName: string;
    comercial: string;
    po: string;
    priority: number;
    isManual: boolean;
    isArchived: boolean;
    totalQtyRequested: number;
    totalProducedQty: number;
    exitDate: Date | null;
    predictedDate: Date | null;
    hasPendingPredictedDate: boolean;
    sectorStopReason?: string;
    sectorObservation?: string;
    hasObservations: boolean;
    distinctReferencesCount: number;
    referenceSummary: string;
    items: Order[];
  }

  const getPriorityColor = (p: number) => {
    switch (p) {
      case 1: return "text-red-900 dark:text-red-400 fill-red-900 dark:fill-red-400";
      case 2: return "text-orange-500 dark:text-orange-400 fill-orange-500 dark:fill-orange-400";
      case 3: return "text-yellow-400 dark:text-yellow-400 fill-yellow-400 dark:fill-yellow-400";
      default: return "text-slate-200 dark:text-slate-700 fill-slate-200 dark:fill-slate-700";
    }
  };

  // Agrupamento de encomendas por Documento (1 cartão/linha compactada por docNr)
  const sectorDocumentGroups = React.useMemo<SectorDocumentGroup[]>(() => {
    const map = new Map<string, SectorDocumentGroup>();

    for (const order of filteredOrders) {
      const key = order.docNr && order.docNr.trim() !== '' ? order.docNr.trim() : `item-${order.id}`;
      const existing = map.get(key);
      const prodQty = getSectorProducedQty(order);
      const eDate = getSectorDate(order);
      const pDate = order.sectorPredictedDates?.[sector.id] || null;
      const isPending = !!order.sectorPredictedDatesPending?.[sector.id];
      const stopReason = order.sectorStopReasons?.[sector.id];
      const obs = order.sectorObservations?.[sector.id];
      const hasObs = hasSectorObservations(order);
      const itemArchived = isOrderDocumentArchived(order, archivedDocNrs);

      if (!existing) {
        map.set(key, {
          docNr: order.docNr || '-',
          mainOrder: order,
          clientName: order.clientName || 'Sem Cliente',
          comercial: order.comercial || '',
          po: order.po || '',
          priority: order.priority || 0,
          isManual: !!order.isManual,
          isArchived: itemArchived,
          totalQtyRequested: order.qtyRequested || 0,
          totalProducedQty: prodQty,
          exitDate: eDate,
          predictedDate: pDate,
          hasPendingPredictedDate: isPending,
          sectorStopReason: stopReason,
          sectorObservation: obs,
          hasObservations: hasObs,
          distinctReferencesCount: 1,
          referenceSummary: '',
          items: [order],
        });
      } else {
        existing.items.push(order);
        existing.totalQtyRequested += (order.qtyRequested || 0);
        existing.totalProducedQty += prodQty;
        if (!existing.exitDate && eDate) existing.exitDate = eDate;
        if (!existing.predictedDate && pDate) existing.predictedDate = pDate;
        if (isPending) existing.hasPendingPredictedDate = true;
        if (!existing.sectorStopReason && stopReason) existing.sectorStopReason = stopReason;
        if (!existing.sectorObservation && obs) existing.sectorObservation = obs;
        if (hasObs) existing.hasObservations = true;
        if (itemArchived) existing.isArchived = true;
        if ((order.priority || 0) > existing.priority) existing.priority = order.priority || 0;
        if (order.isManual) existing.isManual = true;
        if (!existing.po && order.po) existing.po = order.po;
        if ((!existing.clientName || existing.clientName === 'Sem Cliente') && order.clientName) existing.clientName = order.clientName;
        if (!existing.comercial && order.comercial) existing.comercial = order.comercial;
      }
    }

    for (const group of map.values()) {
      const refs = Array.from(new Set(group.items.map(it => it.reference).filter(Boolean)));
      group.distinctReferencesCount = refs.length;
      if (refs.length > 1) {
        group.referenceSummary = `${refs.length} referências`;
      } else if (refs.length === 1) {
        const first = group.items[0];
        const extra = first.colorDesc || first.family || first.sizeDesc || '';
        group.referenceSummary = `Ref. ${refs[0]}${extra ? ` - ${extra}` : ''}`;
      } else {
        group.referenceSummary = '-';
      }
    }

    return Array.from(map.values());
  }, [filteredOrders, sector.id, hasSectorObservations, archivedDocNrs]);

  const totalPages = Math.max(1, Math.ceil(sectorDocumentGroups.length / ITEMS_PER_PAGE));
  const paginatedGroups = React.useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return sectorDocumentGroups.slice(start, start + ITEMS_PER_PAGE);
  }, [sectorDocumentGroups, currentPage]);

  // Backward compatibility alias for mobile view
  const mobilePaginatedGroups = paginatedGroups;
  const mobileTotalPages = totalPages;

  // Estado dos docNrs expandidos (por padrão, colapsados)
  const [expandedDocNrs, setExpandedDocNrs] = React.useState<Set<string>>(new Set());
  const lastTapRef = React.useRef<{ [key: string]: number }>({});
  const lastToggleTimeRef = React.useRef<{ [key: string]: number }>({});

  const toggleExpandDocNr = React.useCallback((docNr: string) => {
    const now = Date.now();
    const lastToggle = lastToggleTimeRef.current[docNr] || 0;
    // Evitar que cliques duplos rápidos fechem imediatamente
    if (now - lastToggle < 280) {
      return;
    }
    lastToggleTimeRef.current[docNr] = now;
    setExpandedDocNrs(prev => {
      const next = new Set(prev);
      if (next.has(docNr)) {
        next.delete(docNr);
      } else {
        next.add(docNr);
      }
      return next;
    });
  }, []);

  const handleDocNrTouchEnd = React.useCallback((docNr: string, e: React.TouchEvent) => {
    const now = Date.now();
    const lastTap = lastTapRef.current[docNr] || 0;
    if (now - lastTap < 350) {
      e.preventDefault();
      e.stopPropagation();
      toggleExpandDocNr(docNr);
      lastTapRef.current[docNr] = 0;
    } else {
      lastTapRef.current[docNr] = now;
    }
  }, [toggleExpandDocNr]);

  const [focusedRowIndex, setFocusedRowIndex] = React.useState(-1);

  React.useEffect(() => {
    setFocusedRowIndex(-1);
  }, [paginatedGroups]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in input/textarea
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')) return;

      if (e.key === 'ArrowDown') {
        setFocusedRowIndex(prev => {
          if (paginatedGroups.length === 0) return prev;
          e.preventDefault();
          const next = Math.min(prev === -1 ? 0 : prev + 1, paginatedGroups.length - 1);
          const tr = document.getElementById(`sector-order-row-${paginatedGroups[next].docNr}`);
          const card = document.getElementById(`sector-order-card-${paginatedGroups[next].docNr}`);
          if (window.innerWidth >= 1280 && tr) tr.scrollIntoView({ block: 'nearest' });
          else if (card) card.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        setFocusedRowIndex(prev => {
          if (paginatedGroups.length === 0 || prev <= 0) return prev;
          e.preventDefault();
          const next = Math.max(prev - 1, 0);
          const tr = document.getElementById(`sector-order-row-${paginatedGroups[next].docNr}`);
          const card = document.getElementById(`sector-order-card-${paginatedGroups[next].docNr}`);
          if (window.innerWidth >= 1280 && tr) tr.scrollIntoView({ block: 'nearest' });
          else if (card) card.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter') {
        if (focusedRowIndex >= 0 && focusedRowIndex < paginatedGroups.length) {
          e.preventDefault();
          onViewDetails(paginatedGroups[focusedRowIndex].mainOrder);
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [paginatedGroups, focusedRowIndex, onViewDetails]);

  const canEdit = user?.permissions?.sectors?.[sector.id] === 'write';

  const handleEditClick = (order: Order, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canEdit) return;
    setEditingId(order.id);
    setEditObs(order.sectorObservations?.[sector.id] || '');
    
    const predictedDate = order.sectorPredictedDates?.[sector.id];
    setEditDate(predictedDate ? new Date(predictedDate).toISOString().split('T')[0] : '');
  };

  const [pendingChange, setPendingChange] = React.useState<{
    docNr: string;
    items: Order[];
    clientName?: string;
    sectorName?: string;
    currentReason?: string;
    newReason?: string;
    currentDate?: Date | null;
    newDate?: Date | null;
    initialObservation?: string;
  } | null>(null);

  const handleOpenEditDocModal = (group: SectorDocumentGroup) => {
    if (!canEdit) return;
    const current = group.sectorStopReason || '';
    const predDate = group.predictedDate || null;
    setPendingChange({
      docNr: group.docNr,
      items: group.items,
      clientName: group.clientName,
      sectorName: sector.name,
      currentReason: current,
      newReason: current,
      currentDate: predDate,
      newDate: predDate,
      initialObservation: group.sectorObservation || ''
    });
  };

  const handleOpenSectorClassification = (order: Order, reason: string) => {
    const current = order.sectorStopReasons?.[sector.id] || '';
    if (reason === current) return;
    const docItems = nonArchivedPool.filter(o => o.docNr === order.docNr);
    const predDate = order.sectorPredictedDates?.[sector.id] || null;
    setPendingChange({
      docNr: order.docNr || '-',
      items: docItems.length > 0 ? docItems : [order],
      clientName: order.clientName,
      sectorName: sector.name,
      currentReason: current,
      newReason: reason,
      currentDate: predDate,
      newDate: predDate,
      initialObservation: order.sectorObservations?.[sector.id] || ''
    });
  };

  const handleConfirmSectorChange = (result: {
    observation: string;
    targetOrderIds: string[];
    applyToAll: boolean;
    predictedDate?: Date | null;
    isDateModified?: boolean;
    classification?: string;
    isClassificationModified?: boolean;
    clearAll?: boolean;
  }) => {
    if (!pendingChange) return;

    const targetSet = new Set(result.targetOrderIds);
    const itemsToUpdate = nonArchivedPool.filter(o => targetSet.has(o.id));

    // Determinar a nova data caso tenha sido alterada no modal ou já viesse em pendingChange
    const effectiveDate = result.clearAll
      ? null
      : (result.isDateModified 
          ? result.predictedDate 
          : (pendingChange.newDate !== undefined ? pendingChange.newDate : undefined));

    const effectiveReason = result.clearAll
      ? ''
      : (result.isClassificationModified ? result.classification : pendingChange.newReason);

    const isDateActuallyChanged = result.clearAll || effectiveDate !== undefined;

    const updatedOrdersList: Order[] = itemsToUpdate.map(target => {
      let updatedObservations = { ...(target.sectorObservations || {}) };
      if (result.clearAll) {
        delete updatedObservations[sector.id];
      } else if (result.observation) {
        updatedObservations[sector.id] = result.observation;
      }

      let updatedStopReasons = { ...(target.sectorStopReasons || {}) };
      if (effectiveReason !== undefined) {
        if (effectiveReason) {
          updatedStopReasons[sector.id] = effectiveReason;
        } else {
          delete updatedStopReasons[sector.id];
        }
      }

      let updatedPredictedDates = { ...(target.sectorPredictedDates || {}) };
      let updatedPending = { ...(target.sectorPredictedDatesPending || {}) };

      if (isDateActuallyChanged) {
        if (effectiveDate === null) {
          delete updatedPredictedDates[sector.id];
        } else {
          updatedPredictedDates[sector.id] = effectiveDate;
        }
        delete updatedPending[sector.id];

        // Propagar cascata para os setores subsequentes
        const sectorIdx = SECTORS.findIndex(s => s.id === sector.id);
        if (sectorIdx !== -1) {
          for (let i = sectorIdx + 1; i < SECTORS.length; i++) {
            const nextSectorId = SECTORS[i].id;
            if (updatedPredictedDates[nextSectorId]) {
              if (updatedPending[nextSectorId]) {
                updatedPredictedDates[nextSectorId] = null;
                delete updatedPending[nextSectorId];
              } else {
                updatedPending[nextSectorId] = true;
              }
            }
          }
        }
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
      onUpdateMultipleOrders(updatedOrdersList);
    } else {
      updatedOrdersList.forEach(onUpdateOrder);
    }

    setPendingChange(null);
    setEditingId(null);
  };

  const handleSaveClick = (order: Order, e: React.MouseEvent) => {
    e.stopPropagation();
    
    const currentPredictedDate = order.sectorPredictedDates?.[sector.id] 
        ? new Date(order.sectorPredictedDates[sector.id]!).toISOString().split('T')[0] 
        : '';
    const dateChanged = editDate !== currentPredictedDate;

    // Se a data de saída/previsão foi alterada, a observação é OBRIGATÓRIA e devemos perguntar se é para guardar em todos os itens ou marcar itens!
    if (dateChanged) {
      const docItems = nonArchivedPool.filter(o => o.docNr === order.docNr);
      setPendingChange({
        docNr: order.docNr || '-',
        items: docItems.length > 0 ? docItems : [order],
        clientName: order.clientName,
        sectorName: sector.name,
        currentDate: order.sectorPredictedDates?.[sector.id] || null,
        newDate: editDate ? new Date(editDate) : null,
        initialObservation: editObs
      });
      return;
    }

    // Se apenas as observações foram alteradas num documento com múltiplos itens
    const currentObs = order.sectorObservations?.[sector.id] || '';
    if (editObs !== currentObs) {
      const docItems = nonArchivedPool.filter(o => o.docNr === order.docNr);
      if (docItems.length > 1) {
        setPendingChange({
          docNr: order.docNr || '-',
          items: docItems,
          clientName: order.clientName,
          sectorName: sector.name,
          initialObservation: editObs
        });
        return;
      }
    }

    onUpdateOrder({
      ...order,
      sectorObservations: {
        ...(order.sectorObservations || {}),
        [sector.id]: editObs
      }
    });

    setEditingId(null);
  };

  const handleCancelClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(null);
  };

  const handleQuickValidate = (order: Order, e: React.MouseEvent) => {
    e.stopPropagation();
    const docItems = nonArchivedPool.filter(o => o.docNr === order.docNr);
    setPendingChange({
      docNr: order.docNr || '-',
      items: docItems.length > 0 ? docItems : [order],
      clientName: order.clientName,
      sectorName: sector.name,
      currentDate: null,
      newDate: order.sectorPredictedDates?.[sector.id] || null,
      initialObservation: order.sectorObservations?.[sector.id] || ''
    });
  };

  const getSectorExportFileName = React.useCallback(() => {
    const prefix = "Exportacao_" + sector.name;
    return buildExportFileName(prefix, filters, globalSearchTerm);
  }, [sector.name, filters, globalSearchTerm]);

  const exportSectorWithColumns = React.useCallback(async (selectedKeys: string[], saveTarget?: ExcelSaveTarget): Promise<boolean> => {
    if (filteredOrders.length === 0) return false;
    const fileName = saveTarget?.fileName || getSectorExportFileName();
    return await exportCustomColumns(filteredOrders, selectedKeys, fileName, saveTarget);
  }, [filteredOrders, getSectorExportFileName]);

  const handleTableExport = async () => {
    if (filteredOrders.length === 0) return;
    setIsExportingTable(true);
    setTableExportSuccess(false);
    try {
        const fileName = getSectorExportFileName();
        const saveTarget = await acquireExcelSaveTarget(fileName);
        if (saveTarget.cancelled) return;

        const savedConfig = await loadExportColumnsConfig(sectorPageKey);
        const selectedKeys = savedConfig && savedConfig.length > 0
            ? savedConfig
            : DEFAULT_SELECTED_COLUMNS;

        const saved = await exportSectorWithColumns(selectedKeys, saveTarget);
        if (saved) {
            setTableExportSuccess(true);
            setTimeout(() => setTableExportSuccess(false), 3000);
        }
    } catch (error) {
        console.error(error);
        alert("Erro ao exportar Tabela.");
    } finally {
        setIsExportingTable(false);
    }
  };

  const highlights = [
    globalSearchTerm,
    deferredSearch,
    ...filterDocSeries,
    ...filterComercial,
    ...filterReference,
    ...filterFamilies
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Cabeçalho do Sector + Linha de Toggle de Filtros com Auto-Hide no Smartphone (Normal e Landscape) */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out shrink-0 ${
          isCompactDevice && !isHeaderVisible
            ? 'grid-rows-[0fr] opacity-0 pointer-events-none'
            : 'grid-rows-[1fr] opacity-100'
        }`}
      >
        <div className={`min-h-0 ${isCompactDevice && !isHeaderVisible ? 'overflow-hidden' : ''}`}>
        <div className="px-3 py-2 sm:px-4 sm:py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <div className="p-1 sm:p-1.5 bg-blue-50 dark:bg-blue-900/20 rounded-md text-blue-600 dark:text-blue-400 shrink-0">
                    {sector?.icon && React.createElement(sector.icon, { size: 16 })}
                </div>
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-white truncate">Sector: {sector?.name}</h2>
                      {filterDate && (
                        <span className="bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-[9px] font-bold px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800 animate-in fade-in">
                          {filterWeekMode === 'cumulative' ? `Filtro: ≤ Até Semana ${getISOWeek(filterDate)}` : `Filtro: Só Semana ${getISOWeek(filterDate)}`}
                        </span>
                      )}
                      {filterHasObservations && (
                        <span className="bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-[9px] font-bold px-1.5 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 flex items-center gap-1 shadow-2xs">
                          <Eye size={9} />
                          <span>Com Observações</span>
                          <button
                            onClick={() => setFilterHasObservations(false)}
                            className="hover:text-blue-900 dark:hover:text-white ml-0.5"
                            title="Remover filtro de observações"
                          >
                            <X size={9} />
                          </button>
                        </span>
                      )}
                      {filterManual && (
                        <span className="bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 animate-in fade-in">
                          Filtro: Conf. Manual
                        </span>
                      )}
                      {filterArchived === 'archived' && (
                        <span className="bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[9px] font-bold px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800 animate-in fade-in flex items-center gap-1">
                          <Archive size={9} /> Arquivadas
                        </span>
                      )}
                      {filterArchived === 'all' && (
                        <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-bold px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 animate-in fade-in">
                          A mostrar tudo
                        </span>
                      )}
                      {filterArchiveQueue.length > 0 && (
                        <span className="bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 animate-in fade-in flex items-center gap-1">
                          <Archive size={9} />
                          <span>
                            {filterArchiveQueue.map(v => v === 'awaiting' ? 'Aguarda Arquivamento' : 'Pendentes de Arquivo').join(' + ')}
                          </span>
                          <button
                            onClick={() => setFilterArchiveQueue([])}
                            className="ml-0.5 hover:text-emerald-900 dark:hover:text-white cursor-pointer"
                            title="Remover filtro de pré-arquivo"
                          >
                            <X size={9} />
                          </button>
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                      {sectorDocumentGroups.length} documentos ({filteredOrders.length} linhas)
                    </p>
                </div>
            </div>
            <button
              onClick={handleTableExport}
              onContextMenu={(e) => {
                e.preventDefault();
                setShowExportConfigModal(true);
              }}
              disabled={isExportingTable}
              className={`px-2.5 py-1.5 text-white rounded-lg transition-all shadow-2xs active:scale-95 flex items-center gap-1.5 text-[11px] font-semibold shrink-0 cursor-pointer ${
                tableExportSuccess ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-green-600 hover:bg-green-700 disabled:bg-green-400'
              }`}
              title="Exportar Tabela (Colunas Personalizadas) • Clique direito para configurar colunas"
            >
               {isExportingTable ? (
                  <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>A Gerar...</span>
                  </>
               ) : tableExportSuccess ? (
                  <>
                      <Check size={13} />
                      <span>Sucesso</span>
                  </>
               ) : (
                  <>
                      <Download size={13} />
                      <span>Exportar Tabela Editável</span>
                  </>
               )}
            </button>
        </div>
        {/* Mobile/Tablet Header Row */}
        <div className="xl:hidden flex justify-between items-center py-2 px-3 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
          <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">Filtros & Pesquisa</span>
          <button
            onClick={toggleMobileFilters}
            className={`py-1 px-2.5 rounded-lg border transition-all active:scale-95 flex items-center gap-1.5 text-[10.5px] ${
              showMobileFilters 
                ? 'bg-blue-600 text-white border-blue-600 dark:bg-blue-600 dark:border-blue-600' 
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
            title={showMobileFilters ? "Ocultar Pesquisa" : "Mostrar Pesquisa"}
          >
            <Filter size={13} className={showMobileFilters ? "fill-white/10" : "text-slate-500"} />
            <span className="font-bold">{showMobileFilters ? "Ocultar" : "Filtrar"}</span>
            {hasActiveFilters && (
              <span className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-black ${
                showMobileFilters ? 'bg-white text-blue-600' : 'bg-blue-600 text-white'
              }`}>
                {countActiveUniversalFilters(filters) + (hasGlobalSearch ? 1 : 0)}
              </span>
            )}
          </button>
        </div>
        </div>
      </div>

      <UniversalFilterBar
        filters={filters}
        filterDate={filterDate}
        onSearchChange={setSearchTerm}
        onDateChange={setFilterDate}
        onWeekModeChange={setFilterWeekMode}
        onPrevWeek={handlePrevWeek}
        onNextWeek={handleNextWeek}
        onHasObservationsChange={setFilterHasObservations}
        onManualChange={setFilterManual}
        onPriorityChange={setFilterPriority}
        onDocSeriesChange={setFilterDocSeries}
        onClientChange={setFilterClient}
        onComercialChange={setFilterComercial}
        onFamiliesChange={setFilterFamilies}
        onReferenceChange={setFilterReference}
        onStatusChange={setFilterStatus}
        onArchivedChange={setFilterArchived}
        onArchiveQueueChange={setFilterArchiveQueue}
        onResetFilters={handleResetFilters}
        hasActiveFilters={hasActiveFilters}
        seriesOptions={seriesOptions}
        clientOptions={clientOptions}
        comercialOptions={comercialOptions}
        familyOptions={familyOptions}
        referenceOptions={referenceOptions}
        isCompactDevice={isCompactDevice}
        isHeaderVisible={isHeaderVisible}
        showMobileFilters={showMobileFilters}
        onCloseMobileFilters={() => setShowMobileFilters(false)}
        weekExactTooltip="Apenas encomendas com entrega no setor na semana selecionada"
        searchPlaceholder="Pesquisar Doc, Cliente, Ref, PO..."
      />

      {/* Table */}
      <div className="flex-1 overflow-y-auto w-full relative" {...scrollHandlers}>
        <div className="compact-desktop-only overflow-x-hidden h-full min-h-[300px]">
          <table className="w-full text-left border-collapse table-fixed">
            <thead className="bg-slate-100 dark:bg-slate-900 sticky top-0 z-20 shadow-sm">
            <tr>
              <ResizableHeader colId="doc" title="Documento / PO" width={columnWidths['doc'] ? `${columnWidths['doc']}px` : '12%'} onResize={handleColResize} className="whitespace-nowrap" />
              <ResizableHeader colId="client" title="Cliente (Comercial) / Ref" width={columnWidths['client'] ? `${columnWidths['client']}px` : '24%'} onResize={handleColResize} className="whitespace-nowrap" />
              <ResizableHeader colId="lines" title="Linhas" width={columnWidths['lines'] ? `${columnWidths['lines']}px` : '8%'} onResize={handleColResize} className="whitespace-nowrap" />
              <ResizableHeader colId="qty" title="Qtd. Ped / Prod" width={columnWidths['qty'] ? `${columnWidths['qty']}px` : '11%'} onResize={handleColResize} className="text-center" />
              <ResizableHeader colId="cap" title="Cap. / Dias Est." width={columnWidths['cap'] ? `${columnWidths['cap']}px` : '9%'} onResize={handleColResize} className="text-center" />
              <ResizableHeader colId="exitDate" title="Data Saída" width={columnWidths['exitDate'] ? `${columnWidths['exitDate']}px` : '8%'} onResize={handleColResize} className="text-center" />
              <ResizableHeader colId="predDate" title="Data Prevista" width={columnWidths['predDate'] ? `${columnWidths['predDate']}px` : '9%'} onResize={handleColResize} className="text-center" />
              <ResizableHeader colId="class" title="Classificação" width={columnWidths['class'] ? `${columnWidths['class']}px` : '10%'} onResize={handleColResize} className="text-center" />
              <ResizableHeader 
                colId="obs" 
                title={
                  <button
                    type="button"
                    onClick={() => setFilterHasObservations(!filterHasObservations)}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold text-[8.5px] tracking-wider uppercase ${
                      filterHasObservations
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'hover:text-blue-600 dark:hover:text-blue-400'
                    }`}
                    title={filterHasObservations ? "A filtrar com observações (clique para limpar)" : "Filtrar apenas com observações"}
                  >
                    <Eye size={10} className={filterHasObservations ? "text-white" : "text-blue-500"} />
                    <span>Obs.</span>
                    {filterHasObservations && <span className="w-1.5 h-1.5 rounded-full bg-white ml-0.5 animate-pulse" />}
                  </button>
                } 
                width={columnWidths['obs'] ? `${columnWidths['obs']}px` : '5%'} 
                onResize={handleColResize} 
              />
              <th className="px-1.5 py-1.5 w-[52px] text-center sticky right-0 bg-slate-100 dark:bg-slate-900 z-10 text-[8.5px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <div className="flex items-center justify-center gap-1">
                  <span>Ações</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setShowMobileFilters(!showMobileFilters);
                    }}
                    className="xl:hidden p-1 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 rounded-lg shadow-xs transition-transform active:scale-90 flex items-center justify-center"
                    title="Mostrar Filtros"
                  >
                    <Filter size={11} className={showMobileFilters ? "fill-blue-500 text-blue-500" : "text-slate-400"} />
                  </button>
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-950 table-body-scaled" data-tbl-scale={scalePct}>
            {paginatedGroups.map((group, index) => {
              const isExpanded = expandedDocNrs.has(group.docNr);
              const isFocused = focusedRowIndex === index;
              const capInfo = capacities.length > 0 ? calcOrderCapacityInfo(group.mainOrder, sector.id, capacities) : null;

              return (
                <React.Fragment key={group.docNr}>
                  <tr 
                    id={`sector-order-row-${group.docNr}`}
                    onClick={() => {
                      if (group.items.length === 1) {
                        onViewDetails(group.mainOrder);
                      } else {
                        toggleExpandDocNr(group.docNr);
                      }
                      setFocusedRowIndex(index);
                    }}
                    className={`hover:bg-blue-50/70 dark:hover:bg-slate-900 transition-colors group cursor-pointer scroll-mt-16 ${
                      group.isArchived ? 'opacity-50 bg-slate-50 dark:bg-slate-900/50' : ''
                    } ${isFocused ? 'ring-2 ring-inset ring-blue-500 bg-blue-50/30' : ''} ${
                      isExpanded ? 'bg-blue-50/20 dark:bg-slate-900/40' : ''
                    }`}
                  >
                    {/* Documento / PO */}
                    <td className="px-2 py-1.5 align-top">
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (group.items.length === 1) {
                              onViewDetails(group.mainOrder);
                            } else {
                              toggleExpandDocNr(group.docNr);
                            }
                          }}
                          className="p-0.5 -ml-0.5 text-slate-400 hover:text-blue-600 transition-colors shrink-0 mt-0.5 cursor-pointer"
                          title={group.items.length === 1 ? "Ver detalhes" : isExpanded ? "Ocultar linhas" : "Ver linhas"}
                        >
                          <ChevronRight size={13} className={`transition-transform duration-200 ${isExpanded ? 'rotate-90 text-blue-600' : ''}`} />
                        </button>

                        <div className="flex flex-col gap-0.5 shrink-0 pt-0.5 items-center">
                          <Flag size={12} className={getPriorityColor(group.priority || 0)} strokeWidth={2} />
                          {group.isManual && (
                            <span 
                              className="w-4 h-4 rounded text-[8px] font-bold flex items-center justify-center bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                              title="Confeção Manual"
                            >
                              M
                            </span>
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-semibold text-[11px] text-slate-900 dark:text-slate-100 truncate group-hover:text-blue-600 transition-colors">
                              {group.docNr ? <HighlightText text={group.docNr} highlight={highlights} /> : '-'}
                            </span>
                            {group.isArchived && (
                              <span className="px-1 py-0.2 rounded text-[8px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                                Arquivada
                              </span>
                            )}
                            {renderDocArchiveQueueBadge(group.docNr, group.isArchived, group.mainOrder)}
                          </div>
                          <span className="text-[9.5px] text-slate-500 dark:text-slate-400 font-normal whitespace-nowrap block">
                            PO: {group.po ? <HighlightText text={group.po} highlight={highlights} /> : '-'}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Cliente (Comercial) / Ref */}
                    <td className="px-2 py-1.5 align-top">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-[11px] font-semibold text-slate-900 dark:text-white leading-tight block truncate" title={group.clientName}>
                          {group.clientName ? <HighlightText text={group.clientName.toUpperCase()} highlight={highlights} /> : <span className="text-slate-300 italic">Sem Cliente</span>}
                          {group.comercial && (
                            <span className="ml-1 text-[9.5px] text-blue-600 dark:text-blue-400 font-medium">
                              ({<HighlightText text={group.comercial.toUpperCase()} highlight={highlights} />})
                            </span>
                          )}
                        </span>
                        <div className="text-[9.5px] text-slate-500 dark:text-slate-400 font-normal truncate">
                          <HighlightText text={group.referenceSummary} highlight={highlights} />
                        </div>
                      </div>
                    </td>

                    {/* Linhas */}
                    <td className="px-2 py-1.5 align-top" onClick={(e) => e.stopPropagation()}>
                      <span className="text-[10.5px] font-semibold text-slate-800 dark:text-slate-200 block">
                        {group.items.length} {group.items.length === 1 ? 'linha' : 'linhas'}
                      </span>
                      <div className="flex items-center gap-1 mt-0.5">
                        {group.items.length === 1 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              onViewDetails(group.mainOrder);
                            }}
                            className="text-[10.5px] text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer text-left flex items-center gap-0.5"
                            title="Ver detalhes da encomenda"
                          >
                            <span>Ver Detalhes</span>
                            <span className="text-[9px]">→</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                toggleExpandDocNr(group.docNr);
                              }}
                              className="text-[10.5px] text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer text-left"
                              title={isExpanded ? "Ocultar linhas" : "Ver todas as linhas"}
                            >
                              {isExpanded ? '▲ Ocultar linhas' : '▼ Ver linhas'}
                            </button>
                            <span className="text-slate-300 dark:text-slate-600 text-[9px]">•</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                onViewDetails(group.mainOrder);
                              }}
                              className="text-[9.5px] text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 font-medium hover:underline cursor-pointer text-left"
                              title="Ver detalhes da encomenda"
                            >
                              Detalhes →
                            </button>
                          </>
                        )}
                      </div>
                    </td>

                    {/* Qtd. Ped / Prod */}
                    <td className="px-2 py-1.5 align-top text-center font-mono tabular-nums">
                      <span className="text-[10.5px] text-slate-600 dark:text-slate-400">
                        {group.totalQtyRequested.toLocaleString('pt-PT')} / <span className="font-semibold text-slate-900 dark:text-white">{group.totalProducedQty.toLocaleString('pt-PT')}</span>
                      </span>
                    </td>

                    {/* Cap. / Dias Est. */}
                    <td className="px-2 py-1.5 align-top text-center">
                      {capInfo ? (
                        capInfo.remainingQty === 0 ? (
                          <span className="text-[8.5px] font-semibold text-emerald-600 dark:text-emerald-400">✓ Concluído</span>
                        ) : capInfo.capacity ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <span className={`text-[8.5px] font-semibold ${capInfo.estimatedDays > 10 ? 'text-rose-600 dark:text-rose-400' : capInfo.estimatedDays > 5 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {capInfo.estimatedDays}d est.
                            </span>
                            {capInfo.isAtRisk && (
                              <span className="flex items-center gap-0.5 text-[8px] font-bold text-rose-600 dark:text-rose-400">
                                <AlertTriangle size={7} /> +{capInfo.daysLate}d
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[8.5px] text-amber-500 dark:text-amber-400 font-normal">Sem cap.</span>
                        )
                      ) : (
                        <span className="text-[8.5px] text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </td>

                    {/* Data Saída */}
                    <td className="px-2 py-1.5 align-top text-center text-[9.5px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatDate(group.exitDate)}
                    </td>

                    {/* Data Prevista */}
                    <td className="px-2 py-1.5 align-top text-center" onClick={e => e.stopPropagation()}>
                      <div className="flex flex-col items-center gap-0.5 font-mono tabular-nums">
                        <span className={`text-[9.5px] font-semibold ${group.hasPendingPredictedDate ? 'text-orange-500 animate-pulse' : (group.predictedDate ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400')}`}>
                          {group.predictedDate ? formatDate(group.predictedDate) : '-'}
                        </span>
                        {group.hasPendingPredictedDate && (
                          <div className="flex items-center gap-1">
                            <span className="text-[8px] font-bold text-orange-500 uppercase flex items-center gap-0.5">
                              <AlertCircle size={7} /> Pendente
                            </span>
                            {canEdit && (
                              <button
                                onClick={(e) => handleQuickValidate(group.mainOrder, e)}
                                className="bg-emerald-500 hover:bg-emerald-600 text-white p-0.5 rounded-full shadow-xs transition-all active:scale-90"
                                title="Validar Data"
                              >
                                <Check size={7} strokeWidth={4} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Classificação */}
                    <td className="px-2 py-1.5 align-top text-center" onClick={e => e.stopPropagation()}>
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        {group.sectorStopReason ? (
                          <span 
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8.5px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200/80 dark:border-amber-900/60 max-w-full truncate"
                            title={group.sectorStopReason}
                          >
                            <Tag size={8} className="shrink-0 text-amber-500" />
                            <span className="truncate">{group.sectorStopReason}</span>
                          </span>
                        ) : (
                          <span className="text-[8.5px] text-slate-500 dark:text-slate-400 italic">
                            Sem classificação
                          </span>
                        )}

                        {canEdit && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEditDocModal(group);
                            }}
                            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 border border-slate-200 dark:border-slate-800 transition-all cursor-pointer"
                            title="Editar classificação, data prevista e observações"
                          >
                            <Pencil size={8} />
                            <span>Editar</span>
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Observações */}
                    <td className="px-2 py-1.5 align-top text-center" onClick={e => e.stopPropagation()}>
                      {group.sectorObservation ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingObservations({
                              docNr: group.docNr,
                              clientName: group.clientName,
                              items: group.items,
                              subtitle: `Sector: ${sector.name}`,
                            });
                          }}
                          className="w-full text-left flex items-start gap-1 group/obs hover:bg-blue-50/60 dark:hover:bg-blue-950/30 rounded p-0.5 transition-colors cursor-pointer"
                          title="Clique para ler todas as observações"
                        >
                          <Eye size={11} className="text-blue-500 shrink-0 mt-0.5" />
                          <p className="text-[9.5px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap line-clamp-2">
                            {group.sectorObservation}
                          </p>
                        </button>
                      ) : group.hasObservations ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingObservations({
                              docNr: group.docNr,
                              clientName: group.clientName,
                              items: group.items,
                              subtitle: `Sector: ${sector.name}`,
                            });
                          }}
                          className="p-1 rounded-md hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-500 hover:text-blue-600 transition-colors cursor-pointer mx-auto inline-flex items-center justify-center"
                          title="Ver observações"
                          aria-label={`Ver observações da encomenda ${group.docNr}`}
                        >
                          <Eye size={13} />
                        </button>
                      ) : (
                        <span className="text-[9.5px] text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </td>

                    {/* Ações */}
                    <td className="px-1.5 py-1.5 align-middle text-center" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-0.5">
                        {canEdit && (
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEditDocModal(group);
                            }}
                            className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 rounded transition-colors"
                            title="Editar alterações"
                          >
                            <Edit2 size={12} />
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onViewDetails(group.mainOrder);
                          }}
                          className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 rounded transition-colors"
                          title="Ver detalhes"
                        >
                          <ChevronRight size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>

                  {/* Subtabela de itens expandidos ao clicar em 'Ver linhas' */}
                  {isExpanded && (
                    <tr className="bg-slate-50/70 dark:bg-slate-900/60 border-b border-blue-200 dark:border-blue-900/40">
                      <td colSpan={10} className="p-0">
                        <div className="p-2 pl-4 bg-gradient-to-r from-blue-50/40 via-slate-50/30 to-transparent dark:from-slate-900/50 dark:via-slate-900/30 dark:to-transparent border-l-4 border-l-blue-500 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[8.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                              <Layers size={10} className="text-blue-500" />
                              Itens no Setor {sector.name} ({group.items.length} {group.items.length === 1 ? 'item' : 'itens'})
                            </span>
                            <span className="text-[9.5px] text-slate-500 dark:text-slate-400">
                              Clique numa linha para ver detalhes completos
                            </span>
                          </div>

                          <table className="w-full text-left text-[10.5px] bg-white dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800 shadow-2xs table-fixed">
                            <thead className="bg-slate-100/90 dark:bg-slate-900/90 text-[8.5px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                              <tr>
                                <th className="px-2 py-1 w-[48px] text-center">Item</th>
                                <th className="px-2.5 py-1 w-[21%]">Referência & Cor</th>
                                <th className="px-2 py-1 w-[15%]">Medida / Família</th>
                                <th className="px-2 py-1 text-center w-[12%]">Qtd. Ped / Prod</th>
                                <th className="px-2 py-1 text-center w-[9%]">Cap. / Dias</th>
                                <th className="px-2 py-1 text-center w-[8%]">Data Saída</th>
                                <th className="px-2 py-1 text-center w-[9%]">Data Prevista</th>
                                <th className="px-2 py-1 text-center w-[12%]">Classificação</th>
                                <th className="px-1.5 py-1 text-center w-[5%]">Obs.</th>
                                <th className="px-2 py-1 text-center w-[9%]">Ação</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 table-body-scaled" data-tbl-scale={scalePct}>
                              {group.items.map((item, idx) => {
                                const itemProdQty = getSectorProducedQty(item);
                                const itemExitDate = getSectorDate(item);
                                const itemPredDate = item.sectorPredictedDates?.[sector.id];
                                const itemCapInfo = capacities.length > 0 ? calcOrderCapacityInfo(item, sector.id, capacities) : null;
                                const itemHasObs = hasSectorObservations(item);
                                const isItemArchived = group.isArchived || isOrderDocumentArchived(item, archivedDocNrs);

                                return (
                                  <tr
                                    key={item.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onViewDetails(item);
                                    }}
                                    className={`hover:bg-blue-50/70 dark:hover:bg-slate-900 cursor-pointer transition-colors ${isItemArchived ? 'opacity-60 bg-slate-50/80 dark:bg-slate-900/50' : ''}`}
                                  >
                                    <td className="px-2 py-1 text-center font-bold text-slate-400 text-[9.5px]">
                                      #{item.itemNr || idx + 1}
                                    </td>
                                    <td className="px-2.5 py-1 font-semibold text-slate-900 dark:text-slate-100">
                                      <div className="flex flex-col min-w-0">
                                        <div className="flex items-center gap-1 min-w-0">
                                          <span className="truncate">{item.reference ? <HighlightText text={item.reference} highlight={highlights} /> : '-'}</span>
                                          {isItemArchived && (
                                            <span className="px-1 py-0.2 rounded text-[8px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                                              Arquivada
                                            </span>
                                          )}
                                          {renderLineArchiveQueueBadge(item, isItemArchived)}
                                        </div>
                                        <span className="text-[9px] font-normal text-slate-500 dark:text-slate-400 truncate">{item.colorDesc || ''}</span>
                                      </div>
                                    </td>
                                    <td className="px-2 py-1 text-slate-600 dark:text-slate-300">
                                      <div className="flex flex-col min-w-0">
                                        <span className="truncate font-medium">{item.sizeDesc || item.size || '-'}</span>
                                        <span className="text-[9px] text-slate-400 uppercase truncate">{item.family || ''}</span>
                                      </div>
                                    </td>
                                    <td className="px-2 py-1 text-center font-mono tabular-nums">
                                      <span className="text-[10.5px] text-slate-600 dark:text-slate-400">
                                        {item.qtyRequested?.toLocaleString('pt-PT')} / <span className="font-semibold text-slate-900 dark:text-white">{itemProdQty.toLocaleString('pt-PT')}</span>
                                      </span>
                                    </td>
                                    <td className="px-2 py-1 text-center">
                                      {itemCapInfo ? (
                                        itemCapInfo.remainingQty === 0 ? (
                                          <span className="text-[8.5px] font-semibold text-emerald-600">✓ Concluído</span>
                                        ) : (
                                          <span className="text-[8.5px] font-semibold text-blue-600 dark:text-blue-400">
                                            {itemCapInfo.estimatedDays}d est.
                                          </span>
                                        )
                                      ) : (
                                        <span className="text-[8.5px] text-slate-300 dark:text-slate-600">—</span>
                                      )}
                                    </td>
                                    <td className="px-2 py-1 text-center text-[9.5px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                      {formatDate(itemExitDate)}
                                    </td>
                                    <td className="px-2 py-1 text-center text-[9.5px] font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                                      {itemPredDate ? formatDate(itemPredDate) : '-'}
                                    </td>
                                    <td className="px-2 py-1 text-center" onClick={(e) => e.stopPropagation()}>
                                      <StopReasonSelector
                                        currentReason={item.sectorStopReasons?.[sector.id]}
                                        onSelect={(reason) => handleOpenSectorClassification(item, reason)}
                                        hierarchy={stopReasonsHierarchy}
                                        disabled={!canEdit}
                                      />
                                    </td>
                                    <td className="px-1.5 py-1 text-center" onClick={(e) => e.stopPropagation()}>
                                      {itemHasObs && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setViewingObservations({
                                              docNr: item.docNr,
                                              clientName: item.clientName,
                                              items: [item],
                                              subtitle: `Item #${item.itemNr || idx + 1}${item.reference ? ` · ${item.reference}` : ''}`,
                                            });
                                          }}
                                          className="p-0.5 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-500 hover:text-blue-600 transition-colors cursor-pointer mx-auto inline-flex items-center justify-center"
                                          title="Ver observações do item"
                                          aria-label={`Ver observações do item ${item.itemNr || idx + 1}`}
                                        >
                                          <Eye size={12} />
                                        </button>
                                      )}
                                    </td>
                                    <td className="px-2 py-1 text-center" onClick={(e) => e.stopPropagation()}>
                                      <div className="flex items-center justify-center gap-1">
                                        {canEdit && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenEditDocModal(group);
                                            }}
                                            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800"
                                            title="Editar"
                                          >
                                            <Pencil size={8} />
                                            <span>Editar</span>
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            onViewDetails(item);
                                          }}
                                          className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-400 text-[9px] font-semibold transition-colors cursor-pointer"
                                          title="Ver detalhes do item"
                                        >
                                          Detalhes
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {paginatedGroups.length === 0 && (
              <tr>
                <td colSpan={10} className="p-8 text-center text-slate-400 font-medium text-[10.5px]">
                  Nenhum resultado encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>

        {/* Mobile Grid - Versão smartphone afinada para o setor (Vertical e Landscape sem scroll lateral):
            - Tipografia e espaçamentos reduzidos para maximizar painel de leitura
            - Colapsa todos os itens da mesma encomenda (docNr) numa só linha
            - Duplo clique no número do documento (docNr) expande todos os itens */}
        <div className="compact-mobile-grid grid-cols-1 gap-1.5 p-1.5 sm:p-2 pb-24 w-full max-w-full overflow-x-hidden table-body-scaled" data-tbl-scale={scalePct}>
          {mobilePaginatedGroups.map((group, index) => {
            const isExpanded = expandedDocNrs.has(group.docNr);
            const groupHasObs = group.items.some(o => hasSectorObservations(o));

            return (
              <div 
                key={group.docNr}
                id={`sector-order-card-${group.docNr}`}
                className={`p-2.5 rounded-xl border transition-colors ${
                  group.isArchived ? 'opacity-65 ' : ''
                }${
                  isExpanded 
                    ? 'border-blue-400 dark:border-blue-600 bg-white dark:bg-slate-900 shadow-sm ring-1 ring-blue-500/20' 
                    : group.isArchived
                    ? 'bg-slate-50/90 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 shadow-2xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {/* Linha 1: DocNr (Duplo clique para expandir) + Cliente */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <div 
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        toggleExpandDocNr(group.docNr);
                      }}
                      onTouchEnd={(e) => handleDocNrTouchEnd(group.docNr, e)}
                      className="cursor-pointer select-none flex items-center gap-1 min-w-0 group/doc"
                      title="Duplo clique no docNr para colapsar/expandir itens"
                    >
                      <h3 className="font-black text-slate-800 dark:text-white text-[10.5px] leading-none tracking-tight group-hover/doc:text-blue-600 transition-colors">
                        {group.docNr ? <HighlightText text={group.docNr} highlight={highlights} /> : '-'}
                      </h3>
                      
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpandDocNr(group.docNr);
                        }}
                        className={`text-[9px] font-black px-1.5 py-0.2 rounded-md border flex items-center gap-0.5 transition-colors ${
                          isExpanded 
                            ? 'bg-blue-600 text-white border-blue-600' 
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                        }`}
                        title="Duplo clique no docNr para expandir/colapsar"
                      >
                        <span>{group.items.length} {group.items.length === 1 ? 'item' : 'itens'}</span>
                        <ChevronDown size={10} className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
                      </button>

                      {group.isArchived && (
                        <span className="px-1.5 py-0.2 rounded text-[8.5px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                          Arquivada
                        </span>
                      )}
                      {renderDocArchiveQueueBadge(group.docNr, group.isArchived, group.mainOrder)}

                      {groupHasObs && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setViewingObservations({
                              docNr: group.docNr,
                              clientName: group.clientName,
                              items: group.items,
                              subtitle: `Sector: ${sector.name}`,
                            });
                          }}
                          className="text-[9px] font-bold px-1 py-0.2 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 flex items-center gap-0.5 shrink-0 cursor-pointer hover:bg-blue-100 dark:hover:bg-blue-900/50"
                          title="Ver observações"
                          aria-label={`Ver observações da encomenda ${group.docNr}`}
                        >
                          <Eye size={10} />
                          <span>Obs</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Previsão / Datas */}
                  <div className="text-right shrink-0">
                    <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold flex items-center justify-end gap-1">
                      <Calendar size={10} className="text-slate-400" />
                      {group.predictedDate ? formatDate(group.predictedDate) : group.exitDate ? formatDate(group.exitDate) : '-'}
                    </span>
                  </div>
                </div>

                {/* Linha 2: Cliente + Qtd / Produzido Total */}
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate flex-1 min-w-0">
                    {group.clientName ? <HighlightText text={group.clientName} highlight={highlights} /> : 'Sem Cliente'}
                  </p>

                  <div className="text-right shrink-0">
                    <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                      Qtd: <span className="font-medium text-slate-700 dark:text-slate-300">{group.totalQtyRequested.toLocaleString('pt-PT')}</span> / Prod: <span className="font-black text-slate-900 dark:text-white">{group.totalProducedQty.toLocaleString('pt-PT')}</span>
                    </span>
                  </div>
                </div>

                {/* Resumo quando Colapsado */}
                {!isExpanded && (
                  <div 
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      toggleExpandDocNr(group.docNr);
                    }}
                    onTouchEnd={(e) => handleDocNrTouchEnd(group.docNr, e)}
                    className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[10.5px] text-slate-500 cursor-pointer"
                  >
                    {group.items.length === 1 ? (
                      <div className="truncate flex items-center gap-1.5 flex-1 min-w-0 pr-2">
                        <span className="font-bold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 px-1 py-0.2 rounded border border-slate-200 dark:border-slate-700 shrink-0">
                          {group.items[0].reference ? <HighlightText text={group.items[0].reference} highlight={highlights} /> : '-'}
                        </span>
                        <span className="truncate text-slate-500">{group.items[0].colorDesc || ''}</span>
                        {group.items[0].sizeDesc && <span className="text-slate-400 shrink-0">• {group.items[0].sizeDesc}</span>}
                      </div>
                    ) : (
                      <span className="truncate italic flex items-center gap-1 flex-1 min-w-0 pr-2 text-slate-500">
                        <Layers size={11} className="text-blue-500 shrink-0" />
                        {group.items.length} itens no setor (duplo clique no docNr para abrir)
                      </span>
                    )}

                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (group.items.length === 1) {
                          onViewDetails(group.items[0]);
                        } else {
                          toggleExpandDocNr(group.docNr);
                        }
                      }}
                      className="text-[10.5px] text-blue-600 dark:text-blue-400 font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      {group.items.length === 1 ? 'Ver Detalhes →' : 'Ver linhas ▼'}
                    </button>
                  </div>
                )}

                {/* ITENS EXPANDIDOS (Aparecem ao clicar em Ver linhas ou Duplo Clique no docNr) */}
                {isExpanded && (
                  <div className="mt-2 pt-2 border-t border-blue-100 dark:border-slate-800 space-y-1.5 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                        Itens do Setor ({group.items.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpandDocNr(group.docNr)}
                        className="text-[10.5px] text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
                      >
                        ▲ Ocultar linhas
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {group.items.map((order, itemIdx) => {
                        const isEditing = editingId === order.id;
                        const itemProdQty = getSectorProducedQty(order);
                        const itemPredictedDate = order.sectorPredictedDates?.[sector.id];
                        const itemObs = order.sectorObservations?.[sector.id];
                        const isItemArchived = group.isArchived || isOrderDocumentArchived(order, archivedDocNrs);

                        return (
                          <div 
                            key={order.id}
                            className={`p-2 bg-slate-50 dark:bg-slate-850/60 rounded-lg border border-slate-100 dark:border-slate-800 flex flex-col gap-1.5 ${isItemArchived ? 'opacity-65' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[9px] font-black text-slate-400 bg-white dark:bg-slate-800 px-1 rounded border border-slate-200 dark:border-slate-700 shrink-0">
                                  #{order.itemNr || itemIdx + 1}
                                </span>
                                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                                  {order.reference ? <HighlightText text={order.reference} highlight={highlights} /> : '-'}
                                </span>
                                <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                  {order.colorDesc ? <HighlightText text={order.colorDesc} highlight={highlights} /> : ''}
                                </span>
                                {isItemArchived && (
                                  <span className="px-1 py-0.2 rounded text-[8px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                                    Arquivada
                                  </span>
                                )}
                                {renderLineArchiveQueueBadge(order, isItemArchived)}
                              </div>

                              <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                                {isEditing ? (
                                  <div className="flex gap-1">
                                    <button onClick={(e) => handleSaveClick(order, e)} className="p-1 bg-emerald-100 text-emerald-600 rounded">
                                      <Check size={12} />
                                    </button>
                                    <button onClick={handleCancelClick} className="p-1 bg-slate-100 text-slate-600 rounded">
                                      <X size={12} />
                                    </button>
                                  </div>
                                ) : (
                                  canEdit && (
                                    <button onClick={(e) => handleEditClick(order, e)} className="p-1 text-slate-400 hover:text-blue-600">
                                      <Edit2 size={12} />
                                    </button>
                                  )
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
                              <span className="truncate">
                                {order.sizeDesc || order.size || '-'} {order.family ? `• ${order.family}` : ''}
                              </span>
                              <span className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                                {order.qtyRequested.toLocaleString('pt-PT')} / <strong className="text-slate-900 dark:text-white">{itemProdQty.toLocaleString('pt-PT')}</strong>
                              </span>
                            </div>

                            {/* Classificação & Previsão */}
                            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800 text-[10.5px]" onClick={e => e.stopPropagation()}>
                              <div>
                                <span className="text-[8.5px] font-black uppercase text-slate-400 block">Previsão</span>
                                {isEditing ? (
                                  <input
                                    type="date"
                                    value={editDate}
                                    onChange={(e) => setEditDate(e.target.value)}
                                    className="w-full text-[10.5px] p-1 border border-blue-300 rounded outline-none bg-white dark:bg-slate-800 dark:text-white"
                                  />
                                ) : (
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {itemPredictedDate ? formatDate(itemPredictedDate) : '-'}
                                  </span>
                                )}
                              </div>

                              <div>
                                <span className="text-[8.5px] font-black uppercase text-slate-400 block">Classificação</span>
                                <StopReasonSelector 
                                  currentReason={order.sectorStopReasons?.[sector.id]} 
                                  onSelect={(reason) => handleOpenSectorClassification(order, reason)}
                                  hierarchy={stopReasonsHierarchy}
                                  disabled={!canEdit}
                                />
                              </div>
                            </div>

                            {/* Observação / Detalhe link */}
                            <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-800 text-[10.5px]" onClick={e => e.stopPropagation()}>
                              <div className="truncate flex-1 min-w-0 pr-2">
                                {isEditing ? (
                                  <textarea
                                    value={editObs}
                                    onChange={(e) => setEditObs(e.target.value)}
                                    className="w-full text-[10.5px] p-1 border border-blue-300 rounded outline-none bg-white dark:bg-slate-800 dark:text-white"
                                    rows={1}
                                    placeholder="Obs..."
                                  />
                                ) : (
                                  <span className="text-slate-500 italic truncate block">
                                    {itemObs ? `Obs: ${itemObs}` : 'Sem observações'}
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => onViewDetails(order)}
                                className="text-[9px] font-bold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                              >
                                Detalhes →
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {mobilePaginatedGroups.length === 0 && (
             <div className="p-8 text-center text-slate-400 font-medium text-[10.5px]">Nenhum resultado encontrado.</div>
          )}
        </div>
      </div>

      {/* Pagination */}
      <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2.5 flex items-center justify-between gap-2 shrink-0 safe-bottom transition-colors">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium pl-2 whitespace-nowrap">
              Página <strong>{currentPage}</strong> de <strong>{typeof window !== 'undefined' && window.innerWidth < 768 ? mobileTotalPages : totalPages}</strong>
          </span>
          <div className="flex items-center gap-1.5">
              <TableFontScaleSlider
                scalePct={scalePct}
                onChange={setScalePct}
                onReset={resetScale}
              />
              <button 
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:hover:bg-transparent text-slate-600 dark:text-slate-400"
                  title="Página anterior"
                  aria-label="Página anterior"
              >
                  <ChevronLeft size={18} />
              </button>
              <button 
                  onClick={() => setCurrentPage(p => Math.min(typeof window !== 'undefined' && window.innerWidth < 768 ? mobileTotalPages : totalPages, p + 1))}
                  disabled={currentPage >= (typeof window !== 'undefined' && window.innerWidth < 768 ? mobileTotalPages : totalPages)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:hover:bg-transparent text-slate-600 dark:text-slate-400"
                  title="Próxima página"
                  aria-label="Próxima página"
              >
                  <ChevronRight size={18} />
              </button>
          </div>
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
          sectorId={sector.id}
          currentReason={pendingChange.currentReason}
          newReason={pendingChange.newReason}
          currentDate={pendingChange.currentDate}
          newDate={pendingChange.newDate}
          initialObservation={pendingChange.initialObservation}
          stopReasonsHierarchy={stopReasonsHierarchy}
          onConfirm={handleConfirmSectorChange}
        />
      )}
      {/* Modal de Configuração de Tabela Editável (Clique direito no botão de exportação) */}
      <ExportableColumnsModal
        isOpen={showExportConfigModal}
        onClose={() => setShowExportConfigModal(false)}
        orders={filteredOrders}
        pageKey={sectorPageKey}
        pageLabel={`Sector: ${sector.name}`}
        customExportFn={exportSectorWithColumns}
      />

      {/* Modal de Leitura das Observações */}
      <ObservationsModal
        isOpen={Boolean(viewingObservations)}
        onClose={() => setViewingObservations(null)}
        docNr={viewingObservations?.docNr || ''}
        clientName={viewingObservations?.clientName}
        items={viewingObservations?.items || []}
        subtitle={viewingObservations?.subtitle}
        focusSectorId={sector.id}
      />
    </div>
  );
};

export default SectorOrderTable;

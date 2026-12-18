
import React from 'react';
import { useTableFontScale } from '../hooks/useTableFontScale';
import TableFontScaleSlider from './TableFontScaleSlider';
import { Order, SectorState } from '../types';
import { SECTORS, STATUS_COLORS } from '../constants';
import { getSectorState, getWeekRange } from '../services/dataService';
import { formatDate } from '../utils/formatters';
import { getArchivedDocNrSet, isOrderDocumentArchived, getDocumentArchiveStatusMap, matchesArchiveQueueFilter } from '../utils/orderArchiveUtils';
import { useArchivePendingTolerance } from '../hooks/useArchivePendingTolerance';
import {
  UniversalListingFilters,
  getOrderSeriesValue,
  matchesSeriesFilter,
  matchesExactStringFilter,
  matchesUniversalStatus,
  matchesPriorityAndManual,
  hasOrderAnyObservation,
  hasActiveUniversalFilters,
  countActiveUniversalFilters,
  buildFamilyOptions,
  matchesFamilyFilter,
  matchesOrderTextSearch,
} from '../utils/listingFilterUtils';
import UniversalFilterBar from './UniversalFilterBar';
import { 
  ChevronLeft,
  ChevronRight,
  Flag,
  Filter,
} from 'lucide-react';
import { useMobileHeader } from '../hooks/useMobileHeader';
import { usePersistentUniversalFilters } from '../hooks/useUniversalFilters';

interface OrderTimelineProps {
  orders: Order[];
  allOrders?: Order[];
  onViewDetails: (order: Order) => void;
  globalSearchTerm?: string;
  universalFilters?: UniversalListingFilters;
  onUpdateUniversalFilters?: (patch: Partial<UniversalListingFilters>) => void;
  onResetUniversalFilters?: () => void;
}

const ITEMS_PER_PAGE = 50;

const OrderTimeline: React.FC<OrderTimelineProps> = ({
  orders,
  allOrders,
  onViewDetails,
  globalSearchTerm,
  universalFilters,
  onUpdateUniversalFilters,
  onResetUniversalFilters,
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

  // Estados dos Filtros Universais
  const searchTerm = filters.searchTerm;
  const setSearchTerm = (val: string) => updateFilters({ searchTerm: val });
  const deferredSearch = React.useDeferredValue(searchTerm);

  const filterDocSeries = filters.filterDocSeries || [];
  const filterClient = filters.filterClient || [];
  const filterComercial = filters.filterComercial || [];
  const filterReference = filters.filterReference || [];
  const filterFamilies = filters.filterFamilies || [];
  const filterStatus = filters.filterStatus || [];
  const filterPriority = filters.filterPriority || [];
  const filterManual = filters.filterManual;
  const filterHasObservations = filters.filterHasObservations;
  const filterDate = filters.filterDate;
  const filterWeekMode = filters.filterWeekMode;
  const filterArchived = filters.filterArchived;
  const filterArchiveQueue = filters.filterArchiveQueue || [];

  const setFilterFamilies = (val: string[]) => updateFilters({ filterFamilies: val });
  const setFilterStatus = (val: string[]) => updateFilters({ filterStatus: val });
  const setFilterPriority = (val: string[]) => updateFilters({ filterPriority: val });
  const setFilterManual = (val: boolean) => updateFilters({ filterManual: val });
  const setFilterHasObservations = (val: boolean) => updateFilters({ filterHasObservations: val });
  const setFilterDate = (val: Date | null) => updateFilters({ filterDate: val });
  const setFilterWeekMode = (val: 'exact' | 'cumulative') => updateFilters({ filterWeekMode: val });
  const setFilterArchived = (val: 'all' | 'active' | 'archived') => updateFilters({ filterArchived: val });
  const setFilterArchiveQueue = (val: string[]) => updateFilters({ filterArchiveQueue: val });

  const archivePendingTolerance = useArchivePendingTolerance();
  const docArchiveStatusMap = React.useMemo(
    () => getDocumentArchiveStatusMap(allOrders || orders, archivePendingTolerance),
    [allOrders, orders, archivePendingTolerance]
  );

  // Hook partilhado para ocultar filtros e cabeçalhos ao fazer scroll no smartphone
  const {
    isCompactDevice,
    isHeaderVisible,
    showMobileFilters,
    setShowMobileFilters,
    toggleMobileFilters,
    scrollHandlers,
  } = useMobileHeader(false);

  // Paginação
  const [currentPage, setCurrentPage] = React.useState(1);

  const archivedDocNrs = React.useMemo(() => getArchivedDocNrSet(allOrders || orders), [allOrders, orders]);

  const scopedOrders = React.useMemo(() => {
    if (filterArchived === 'active') {
      return orders.filter(o => !isOrderDocumentArchived(o, archivedDocNrs));
    }
    if (filterArchived === 'archived') {
      return orders.filter(o => isOrderDocumentArchived(o, archivedDocNrs));
    }
    return orders;
  }, [orders, filterArchived, archivedDocNrs]);

  const docNrsWithObservations = React.useMemo(() => {
    const set = new Set<string>();
    scopedOrders.forEach(o => {
      if (hasOrderAnyObservation(o) && o.docNr) {
        set.add(o.docNr.trim());
      }
    });
    return set;
  }, [scopedOrders]);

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

  // Lógica de Filtragem Principal
  const filteredOrders = React.useMemo(() => {
    let weekStart: Date | null = null;
    let weekEnd: Date | null = null;
    if (filterDate) {
      const range = getWeekRange(filterDate);
      weekStart = range.start;
      weekEnd = range.end;
    }

    return scopedOrders.filter(o => {
      const globalSearch = (globalSearchTerm || '').trim();
      const search = deferredSearch.trim();
      const extraSearchTexts =
        globalSearch || search
          ? [
              formatDate(o.requestedDate),
              ...Object.values(o.sectorPredictedDates || {}).filter(Boolean).map(d => formatDate(d as Date)),
              ...Object.values(o.sectorStopReasons || {}),
              ...Object.values(o.sectorObservations || {}),
            ]
          : undefined;

      const matchesGlobalSearch = matchesOrderTextSearch(o, globalSearch, extraSearchTexts);
      const matchesDocSeries = matchesSeriesFilter(o, filterDocSeries);
      const matchesComercial = matchesExactStringFilter(o.comercial, filterComercial);
      const matchesClient = matchesExactStringFilter(o.clientName, filterClient);
      const matchesFamilies = matchesFamilyFilter(o.family, filterFamilies);
      const matchesReference = matchesExactStringFilter(o.reference, filterReference);
      const matchesStatus = matchesUniversalStatus(o, filterStatus);
      const matchesFlags = matchesPriorityAndManual(o, filterPriority, filterManual);

      let matchesDate = true;
      if (filterDate && weekStart && weekEnd) {
        const targetDate = o.requestedDate || o.armExpDate;
        if (filterWeekMode === 'cumulative') {
          matchesDate = !!(targetDate && targetDate <= weekEnd);
        } else {
          matchesDate = !!(targetDate && targetDate >= weekStart && targetDate <= weekEnd);
        }
      }

      let matchesObservations = true;
      if (filterHasObservations) {
        matchesObservations = hasOrderAnyObservation(o) || (!!o.docNr && docNrsWithObservations.has(o.docNr.trim()));
      }

      const matchesSearch = matchesOrderTextSearch(o, search, extraSearchTexts);
      const matchesArchiveQueue = matchesArchiveQueueFilter(o, filterArchiveQueue, docArchiveStatusMap, archivePendingTolerance);
      
      return matchesDocSeries && matchesComercial && matchesClient && matchesFamilies && matchesReference && matchesStatus && matchesFlags && matchesDate && matchesObservations && matchesGlobalSearch && matchesSearch && matchesArchiveQueue;
    });
  }, [scopedOrders, deferredSearch, filterStatus, filterDocSeries, filterComercial, filterClient, filterFamilies, filterReference, filterPriority, filterManual, filterDate, filterWeekMode, filterHasObservations, docNrsWithObservations, filterArchiveQueue, docArchiveStatusMap, archivePendingTolerance, globalSearchTerm]);

  // Reset pagination on filter change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, globalSearchTerm, filterDocSeries, filterComercial, filterClient, filterFamilies, filterReference, filterStatus, filterPriority, filterManual, filterHasObservations, filterDate, filterWeekMode, filterArchived, filterArchiveQueue]);

  // Helper para obter a data específica do setor
  const getSectorDate = (order: Order, sectorId: string): Date | null => {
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

  // Helper para obter quantidade produzida por setor
  const getSectorProducedQty = (order: Order, sectorId: string): number => {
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
  
  const getPriorityColor = (p: number) => {
      switch(p) {
          case 1: return "text-red-900 dark:text-red-400 fill-red-900 dark:fill-red-400";
          case 2: return "text-orange-500 dark:text-orange-400 fill-orange-500 dark:fill-orange-400";
          case 3: return "text-yellow-400 dark:text-yellow-400 fill-yellow-400 dark:fill-yellow-400";
          default: return "text-slate-200 dark:text-slate-700 fill-slate-200 dark:fill-slate-700";
      }
  };

  // Reset de Filtros
  const handleResetFilters = () => {
    resetFilters();
  };

  const hasGlobalSearch = Boolean(globalSearchTerm && globalSearchTerm.trim() !== '');
  const hasActiveFilters = hasActiveUniversalFilters(filters) || hasGlobalSearch;
  const activeFiltersCount = countActiveUniversalFilters(filters) + (hasGlobalSearch ? 1 : 0);

  // Pagination Logic
  const totalPages = Math.ceil(filteredOrders.length / ITEMS_PER_PAGE);
  const paginatedOrders = React.useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredOrders.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredOrders, currentPage]);

  return (
    <div className="flex flex-col h-full">
      {/* Header com Auto-Hide no Smartphone */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out shrink-0 ${
          isCompactDevice && !isHeaderVisible
            ? 'grid-rows-[0fr] opacity-0 pointer-events-none'
            : 'grid-rows-[1fr] opacity-100'
        }`}
      >
        <div className={`min-h-0 ${isCompactDevice && !isHeaderVisible ? 'overflow-hidden' : ''}`}>
        <div className="p-3 md:px-6 md:py-4 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 transition-colors">
          <div className="flex flex-col gap-3">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">Timeline de Produção</h2>
                <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400">Visualização Gantt do fluxo produtivo</p>
              </div>
              <div className="text-[10.5px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-900 px-2 py-1 rounded-lg">
                {filteredOrders.length} registos
              </div>
            </div>

            {/* Mobile Filter Toggle */}
            <div className={`${isCompactDevice ? 'flex' : 'xl:hidden flex'} justify-between items-center py-1.5 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs`}>
              <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">Filtros & Pesquisa</span>
              <button
                type="button"
                onClick={toggleMobileFilters}
                className={`py-1 px-2.5 rounded-lg border transition-all active:scale-95 flex items-center gap-1.5 text-[10.5px] font-bold ${
                  showMobileFilters
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Filter size={12} className={showMobileFilters ? "fill-white/20" : "text-slate-400"} />
                <span>{showMobileFilters ? "Ocultar" : "Filtrar"}</span>
                {activeFiltersCount > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-black ${showMobileFilters ? 'bg-white text-blue-600' : 'bg-blue-600 text-white'}`}>
                    {activeFiltersCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* Barra de Filtros Padronizada */}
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
        searchPlaceholder="Pesquisar Doc, Cliente, Ref, PO..."
      />

      {/* Timeline Grid Area */}
      <div className="flex-1 overflow-hidden p-2 md:p-6">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden h-full flex flex-col transition-colors">
          {/* Desktop Table View */}
          <div className="compact-desktop-only overflow-auto flex-1" {...scrollHandlers}>
            <div className="min-w-[1000px]">
              {/* Table Header */}
              <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 sticky top-0 z-10 shadow-sm">
                <div className="w-60 p-2 font-bold text-[10.5px] text-slate-500 dark:text-slate-400 uppercase tracking-wider border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                  Referência / Detalhes
                </div>
                <div className="flex-1 flex">
                  {SECTORS.map(s => (
                    <div key={s.id} className="flex-1 p-2 font-bold text-[10.5px] text-slate-500 dark:text-slate-400 uppercase tracking-wider text-center border-r border-slate-200 dark:border-slate-800">
                      {s.name}
                    </div>
                  ))}
                </div>
              </div>

              {/* Rows */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800 table-body-scaled" data-tbl-scale={scalePct}>
                {paginatedOrders.length === 0 ? (
                  <div className="p-12 text-center text-slate-400">
                    <p className="text-sm font-medium">Nenhuma encomenda corresponde aos filtros selecionados.</p>
                  </div>
                ) : (
                  paginatedOrders.map(order => {
                    const isArchived = isOrderDocumentArchived(order, archivedDocNrs);
                    return (
                    <div key={order.id} className={`flex hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors group ${isArchived ? 'opacity-60 bg-slate-50/80 dark:bg-slate-900/50' : ''}`}>
                      <div 
                        onClick={() => onViewDetails(order)}
                        className="w-60 p-1 border-r border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 group-hover:bg-blue-50/50 dark:group-hover:bg-slate-800/50 flex flex-col justify-center cursor-pointer transition-colors"
                        title="Clique para ver detalhes do fluxo de produção"
                      >
                        <div className="mb-0.5 flex items-center gap-1 min-w-0">
                           <span className="text-[10.5px] font-bold text-slate-800 dark:text-slate-200 truncate leading-tight group-hover:text-blue-600 dark:group-hover:text-blue-400" title={order.reference}>
                              {order.reference}
                           </span>
                           {isArchived && (
                             <span className="px-1 py-0.2 rounded text-[8px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                               Arquivada
                             </span>
                           )}
                        </div>
                        <div className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400 mb-1 leading-none">
                           <span className="truncate font-medium max-w-[120px]" title={order.colorDesc}>
                              {order.colorDesc}
                           </span>
                           {order.sizeDesc && <span className="w-0.5 h-0.5 rounded-full bg-slate-300 dark:bg-slate-600 shrink-0"></span>}
                           <span className="font-bold uppercase truncate" title={order.sizeDesc}>
                              {order.sizeDesc}
                           </span>
                           {(order.priority || 0) > 0 && (
                               <Flag size={10} className={`ml-1 ${getPriorityColor(order.priority || 0)}`} strokeWidth={3} />
                           )}
                           {order.isManual ? (
                               <div 
                                   className="ml-0.5 w-4 h-4 rounded-[3px] bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-[8px] font-black leading-none shrink-0"
                                   title="Confeção Manual"
                               >
                                   M
                               </div>
                           ) : null}
                        </div>
                        <div className="flex items-center gap-1.5 border-t border-slate-100 dark:border-slate-800 pt-1 mt-0.5">
                           <span className="text-[9px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-200 dark:border-slate-700 whitespace-nowrap leading-none group-hover:border-blue-200 dark:group-hover:border-slate-600" title="Nr. Documento">
                              {order.docNr}
                           </span>
                           <span className="text-[9px] text-slate-500 dark:text-slate-400 truncate font-medium leading-none min-w-0 flex-1" title={order.clientName}>
                              {order.clientName}
                           </span>
                        </div>
                      </div>

                      <div className="flex-1 flex items-center px-2 gap-1">
                        {SECTORS.map(s => {
                          const state = getSectorState(order, s.id);
                          const date = getSectorDate(order, s.id);
                          const producedQty = getSectorProducedQty(order, s.id);
                          const now = new Date();
                          now.setHours(0,0,0,0);
                          
                          const isLate = date && date < now && state !== SectorState.COMPLETED;
                          const bgColor = isLate ? 'bg-rose-400 dark:bg-rose-500' : STATUS_COLORS[state as keyof typeof STATUS_COLORS];

                          return (
                            <div key={s.id} className="flex-1 relative py-1 flex items-center">
                              <div 
                                className={`h-10 rounded-md ${bgColor} w-full relative shadow-sm flex flex-col items-center justify-center transition-colors border border-black/5 dark:border-white/10 gap-0.5`}
                                title={`${s.name} - Ped: ${order.qtyRequested} / Prod: ${producedQty}`}
                              >
                                {date && (
                                  <span className="text-[9px] font-medium text-slate-900 uppercase tracking-tight leading-none mix-blend-multiply dark:mix-blend-normal dark:text-black/80">
                                    {formatDate(date)}
                                  </span>
                                )}
                                <span className="text-[8.5px] font-bold text-slate-800/80 leading-none mix-blend-multiply dark:mix-blend-normal dark:text-black/80">
                                    Ped. {order.qtyRequested} / Prod. {producedQty}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Mobile / Landscape Cards View (Zero horizontal scroll) */}
          <div className="compact-mobile-only overflow-y-auto flex-1 p-2 pb-24 space-y-2 w-full max-w-full overflow-x-hidden table-body-scaled" data-tbl-scale={scalePct} {...scrollHandlers}>
            {paginatedOrders.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-[10.5px]">
                Nenhuma encomenda corresponde aos filtros selecionados.
              </div>
            ) : (
              paginatedOrders.map(order => {
                const isArchived = isOrderDocumentArchived(order, archivedDocNrs);
                return (
                <div 
                  key={order.id}
                  onClick={() => onViewDetails(order)}
                  className={`p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs hover:border-blue-400 transition-colors cursor-pointer flex flex-col gap-1.5 ${isArchived ? 'opacity-65 bg-slate-50/90 dark:bg-slate-900/60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-black text-[11px] text-slate-800 dark:text-white truncate">{order.docNr}</span>
                      {isArchived && (
                        <span className="px-1 py-0.2 rounded text-[8px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                          Arquivada
                        </span>
                      )}
                      <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">• {order.clientName}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(order.priority || 0) > 0 && (
                        <Flag size={10} className={getPriorityColor(order.priority || 0)} strokeWidth={3} />
                      )}
                      {order.isManual && (
                        <span className="w-4 h-4 rounded-[3px] bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-[8.5px] font-black flex items-center justify-center">M</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">{order.reference} ({order.colorDesc})</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 shrink-0">Qtd: {order.qtyRequested?.toLocaleString('pt-PT')} UN</span>
                  </div>

                  {/* Fluxo dos 6 Sectores responsivo */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {SECTORS.map(s => {
                      const state = getSectorState(order, s.id);
                      const date = getSectorDate(order, s.id);
                      const producedQty = getSectorProducedQty(order, s.id);
                      const now = new Date();
                      now.setHours(0,0,0,0);
                      const isLate = date && date < now && state !== SectorState.COMPLETED;
                      const bgColor = isLate ? 'bg-rose-400 dark:bg-rose-500' : STATUS_COLORS[state as keyof typeof STATUS_COLORS];

                      return (
                        <div key={s.id} className="flex flex-col items-center">
                          <span className="text-[8.5px] font-black uppercase text-slate-400 truncate w-full text-center">{s.name}</span>
                          <div className={`w-full py-1 rounded ${bgColor} flex flex-col items-center justify-center shadow-xs mt-0.5`}>
                            <span className="text-[8.5px] font-black text-slate-900 leading-none">
                              {date ? formatDate(date) : '-'}
                            </span>
                            <span className="text-[8px] text-slate-800/90 font-medium leading-none mt-0.5">
                              {producedQty}/{order.qtyRequested}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                );
              })
            )}
          </div>
          
           {/* Pagination Footer */}
            <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 flex items-center justify-between gap-2 shrink-0 transition-colors">
                <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-medium pl-2 whitespace-nowrap">
                    Página <strong>{currentPage}</strong> de <strong>{Math.max(1, totalPages)}</strong>
                </span>
                <div className="flex items-center gap-1.5">
                    <TableFontScaleSlider
                      scalePct={scalePct}
                      onChange={setScalePct}
                      onReset={resetScale}
                    />
                    <button 
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage <= 1}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:hover:bg-transparent text-slate-600 dark:text-slate-400"
                        title="Página anterior"
                        aria-label="Página anterior"
                    >
                        <ChevronLeft size={20} />
                    </button>
                    <button 
                        onClick={() => setCurrentPage(p => Math.min(Math.max(1, totalPages), p + 1))}
                        disabled={currentPage >= Math.max(1, totalPages)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:hover:bg-transparent text-slate-600 dark:text-slate-400"
                        title="Próxima página"
                        aria-label="Próxima página"
                    >
                        <ChevronRight size={20} />
                    </button>
                </div>
            </div>
        </div>
      </div>
    </div>
  );
};

export default OrderTimeline;

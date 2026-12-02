
import React from 'react';
import { Order, SectorState } from '../types';
import { SECTORS, STATUS_COLORS } from '../constants';
import { getSectorState, getISOWeek, getWeekRange } from '../services/dataService';
import { formatDate } from '../utils/formatters';
import { getArchivedDocNrSet, isOrderDocumentArchived } from '../utils/orderArchiveUtils';
import {
  UniversalListingFilters,
  UNIVERSAL_STATUS_OPTIONS,
  UNIVERSAL_PRIORITY_OPTIONS,
  getOrderSeriesValue,
  matchesUniversalStatus,
  matchesPriorityAndManual,
  hasOrderAnyObservation,
  hasActiveUniversalFilters,
  countActiveUniversalFilters,
  buildFamilyOptions,
  matchesFamilyFilter,
  getSearchHighlightClasses,
  getSearchIconHighlightClass,
  getSelectFilterHighlightClasses,
} from '../utils/listingFilterUtils';
import FamilyFilterDropdown from './FamilyFilterDropdown';
import { 
  Search, 
  ListFilter, 
  RotateCcw, 
  FileText, 
  Users, 
  Tag,
  ChevronLeft,
  ChevronRight,
  Flag,
  Filter,
  Calendar,
  Eye,
  Archive,
  X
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

  const filterDocSeries = filters.filterDocSeries;
  const filterComercial = filters.filterComercial;
  const filterReference = filters.filterReference;
  const filterFamilies = filters.filterFamilies || [];
  const filterStatus = filters.filterStatus;
  const filterPriority = filters.filterPriority;
  const filterManual = filters.filterManual;
  const filterHasObservations = filters.filterHasObservations;
  const filterDate = filters.filterDate;
  const filterWeekMode = filters.filterWeekMode;
  const filterArchived = filters.filterArchived;

  // Filtro opcional adicional por cliente nesta vista
  const [filterClient, setFilterClient] = React.useState('All');

  const setFilterDocSeries = (val: string) => {
    updateFilters({ filterDocSeries: val, filterComercial: 'All', filterReference: 'All' });
    setFilterClient('All');
  };
  const setFilterComercial = (val: string) => updateFilters({ filterComercial: val, filterReference: 'All' });
  const setFilterReference = (val: string) => updateFilters({ filterReference: val });
  const setFilterFamilies = (val: string[]) => updateFilters({ filterFamilies: val });
  const setFilterStatus = (val: string) => updateFilters({ filterStatus: val });
  const setFilterPriority = (val: string) => updateFilters({ filterPriority: val });
  const setFilterManual = (val: boolean) => updateFilters({ filterManual: val });
  const setFilterHasObservations = (val: boolean) => updateFilters({ filterHasObservations: val });
  const setFilterDate = (val: Date | null) => updateFilters({ filterDate: val });
  const setFilterWeekMode = (val: 'exact' | 'cumulative') => updateFilters({ filterWeekMode: val });
  const setFilterArchived = (val: 'all' | 'active' | 'archived') => updateFilters({ filterArchived: val });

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

  const statusOptions = UNIVERSAL_STATUS_OPTIONS;
  const priorityOptions = UNIVERSAL_PRIORITY_OPTIONS;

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

  const seriesOptions = React.useMemo(() => {
    const set = new Set(scopedOrders.map(getOrderSeriesValue).filter((v): v is string => v !== null));
    return Array.from(set).sort();
  }, [scopedOrders]);

  const comercialOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries !== 'All') {
        filtered = filtered.filter(o => getOrderSeriesValue(o) === filterDocSeries);
    }
    const set = new Set(filtered.map(o => o.comercial).filter(Boolean));
    return Array.from(set).sort();
  }, [scopedOrders, filterDocSeries]);

  const clientOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries !== 'All') {
        filtered = filtered.filter(o => getOrderSeriesValue(o) === filterDocSeries);
    }
    if (filterComercial !== 'All') {
        filtered = filtered.filter(o => o.comercial === filterComercial);
    }
    const set = new Set(filtered.map(o => o.clientName).filter(Boolean));
    return Array.from(set).sort();
  }, [scopedOrders, filterDocSeries, filterComercial]);

  const familyOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries !== 'All') {
        filtered = filtered.filter(o => getOrderSeriesValue(o) === filterDocSeries);
    }
    if (filterComercial !== 'All') {
        filtered = filtered.filter(o => o.comercial === filterComercial);
    }
    if (filterClient !== 'All') {
        filtered = filtered.filter(o => o.clientName === filterClient);
    }
    return buildFamilyOptions(filtered.map(o => o.family), filterFamilies);
  }, [scopedOrders, filterDocSeries, filterComercial, filterClient, filterFamilies]);

  const referenceOptions = React.useMemo(() => {
    let filtered = scopedOrders;
    if (filterDocSeries !== 'All') {
        filtered = filtered.filter(o => getOrderSeriesValue(o) === filterDocSeries);
    }
    if (filterComercial !== 'All') {
        filtered = filtered.filter(o => o.comercial === filterComercial);
    }
    if (filterClient !== 'All') {
        filtered = filtered.filter(o => o.clientName === filterClient);
    }
    if (filterFamilies.length > 0) {
        filtered = filtered.filter(o => matchesFamilyFilter(o.family, filterFamilies));
    }
    const set = new Set(filtered.map(o => o.reference).filter(Boolean));
    return Array.from(set).sort();
  }, [scopedOrders, filterDocSeries, filterComercial, filterClient, filterFamilies]);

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
      const globalSearch = (globalSearchTerm || '').toLowerCase().trim();
      if (globalSearch) {
          const requestedDateStr = formatDate(o.requestedDate);
          const predictedDateStr = Object.values(o.sectorPredictedDates || {}).filter(Boolean).map(d => formatDate(d as Date)).join(' ');
          const classStr = Object.values(o.sectorStopReasons || {}).filter(Boolean).join(' ');
          const obsStr = Object.values(o.sectorObservations || {}).filter(Boolean).join(' ');

          return (o.docNr || '').toLowerCase().includes(globalSearch) ||
                 (o.itemNr !== undefined && o.itemNr.toString().includes(globalSearch)) ||
                 (o.po || '').toLowerCase().includes(globalSearch) ||
                 (o.comercial || '').toLowerCase().includes(globalSearch) ||
                 (o.reference || '').toLowerCase().includes(globalSearch) ||
                 (o.clientName || '').toLowerCase().includes(globalSearch) ||
                 (o.colorDesc || '').toLowerCase().includes(globalSearch) ||
                 (o.family || '').toLowerCase().includes(globalSearch) ||
                 (o.sizeDesc || '').toLowerCase().includes(globalSearch) ||
                 requestedDateStr.includes(globalSearch) ||
                 predictedDateStr.includes(globalSearch) ||
                 classStr.toLowerCase().includes(globalSearch) ||
                 obsStr.toLowerCase().includes(globalSearch);
      }

      const matchesDocSeries = filterDocSeries === 'All' || getOrderSeriesValue(o) === filterDocSeries;
      const matchesComercial = filterComercial === 'All' || o.comercial === filterComercial;
      const matchesClient = filterClient === 'All' || o.clientName === filterClient;
      const matchesFamilies = matchesFamilyFilter(o.family, filterFamilies);
      const matchesReference = filterReference === 'All' || o.reference === filterReference;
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

      const search = deferredSearch.toLowerCase().trim();
      const matchesSearch = !search || 
                            (o.docNr || '').toLowerCase().includes(search) || 
                            (o.po || '').toLowerCase().includes(search) ||
                            (o.comercial || '').toLowerCase().includes(search) ||
                            (o.reference || '').toLowerCase().includes(search) ||
                            (o.clientName || '').toLowerCase().includes(search) ||
                            (o.colorDesc || '').toLowerCase().includes(search) ||
                            (o.family || '').toLowerCase().includes(search) ||
                            (o.sizeDesc || '').toLowerCase().includes(search);
      
      return matchesDocSeries && matchesComercial && matchesClient && matchesFamilies && matchesReference && matchesStatus && matchesFlags && matchesDate && matchesObservations && matchesSearch;
    });
  }, [scopedOrders, deferredSearch, filterStatus, filterDocSeries, filterComercial, filterClient, filterFamilies, filterReference, filterPriority, filterManual, filterDate, filterWeekMode, filterHasObservations, docNrsWithObservations, globalSearchTerm]);

  // Reset pagination on filter change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, filterDocSeries, filterComercial, filterClient, filterFamilies, filterReference, filterStatus, filterPriority, filterManual, filterHasObservations, filterDate, filterWeekMode, filterArchived]);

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
    setFilterClient('All');
  };

  const hasActiveFilters = hasActiveUniversalFilters(filters) || filterClient !== 'All';
  const activeFiltersCount = countActiveUniversalFilters(filters) + (filterClient !== 'All' ? 1 : 0);

  // Pagination Logic
  const totalPages = Math.ceil(filteredOrders.length / ITEMS_PER_PAGE);
  const paginatedOrders = React.useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredOrders.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredOrders, currentPage]);

  return (
    <div className="flex flex-col h-full animate-in slide-in-from-bottom-4 duration-500">
      {/* Header com Auto-Hide no Smartphone */}
      <div
        className={`transition-all duration-300 ease-in-out shrink-0 overflow-hidden ${
          isCompactDevice && !isHeaderVisible
            ? 'max-h-0 opacity-0 pointer-events-none -translate-y-2'
            : 'max-h-[500px] opacity-100 translate-y-0'
        }`}
      >
        <div className="p-3 md:px-6 md:py-4 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 transition-colors">
          <div className="flex flex-col gap-3">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">Timeline de Produção</h2>
                <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400">Visualização Gantt do fluxo produtivo</p>
              </div>
              <div className="text-xs font-bold text-slate-400 bg-slate-100 dark:bg-slate-900 px-2 py-1 rounded-lg">
                {filteredOrders.length} registos
              </div>
            </div>

            {/* Mobile Filter Toggle */}
            <div className={`${isCompactDevice ? 'flex' : 'xl:hidden flex'} justify-between items-center py-1.5 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs`}>
              <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">Filtros & Pesquisa</span>
              <button
                type="button"
                onClick={toggleMobileFilters}
                className={`py-1 px-2.5 rounded-lg border transition-all active:scale-95 flex items-center gap-1.5 text-xs font-bold ${
                  showMobileFilters
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Filter size={12} className={showMobileFilters ? "fill-white/20" : "text-slate-400"} />
                <span>{showMobileFilters ? "Ocultar" : "Filtrar"}</span>
                {activeFiltersCount > 0 && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${showMobileFilters ? 'bg-white text-blue-600' : 'bg-blue-600 text-white'}`}>
                    {activeFiltersCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Gaveta de Filtros (oculta por defeito em mobile e oculta ao fazer scroll down) */}
      <div
        className={`transition-all duration-300 ease-in-out shrink-0 ${
          !isCompactDevice ? 'xl:max-h-none xl:opacity-100 xl:overflow-visible xl:pointer-events-auto' : ''
        } ${
          showMobileFilters && (!isCompactDevice || isHeaderVisible)
            ? 'max-h-[1400px] opacity-100'
            : 'max-h-0 opacity-0 overflow-hidden pointer-events-none'
        }`}
      >
        <div className="px-3 py-3 md:px-6 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-col xl:flex-row gap-2.5 transition-all">
            {/* Search Bar */}
            <div className="relative flex-1 min-w-[180px]">
              <Search className={`absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${getSearchIconHighlightClass(searchTerm.trim() !== '')}`} size={14} />
              <input 
                type="text" 
                placeholder="Pesquisar texto..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full pl-9 ${searchTerm.trim() !== '' ? 'pr-8' : 'pr-4'} py-1.5 border rounded-xl outline-none focus:ring-2 focus:ring-blue-500 text-xs shadow-sm transition-all h-full ${getSearchHighlightClasses(searchTerm.trim() !== '')}`}
              />
              {searchTerm.trim() !== '' && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-200 cursor-pointer"
                  title="Limpar pesquisa"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Filters Row */}
            <div className="flex flex-wrap gap-1.5 items-center">
              {hasActiveFilters && (
                <button
                  onClick={handleResetFilters}
                  className="bg-rose-50 dark:bg-rose-900/20 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-xl p-1.5 shadow-sm transition-colors active:scale-95 flex items-center justify-center"
                  title="Limpar todos os filtros"
                >
                  <RotateCcw size={14} />
                </button>
              )}

              {/* Seletor de Semana */}
              {!filterDate ? (
                <button 
                  type="button"
                  onClick={() => setFilterDate(new Date())}
                  className="flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold"
                  title="Filtrar por Semana"
                >
                   <Calendar size={13} className="text-slate-400" />
                   <span>Filtrar Semana</span>
                </button>
              ) : (
                <div className="flex flex-wrap sm:flex-nowrap items-center bg-blue-50 dark:bg-blue-900/40 border border-blue-200 dark:border-blue-800 rounded-xl shadow-sm overflow-hidden grow md:grow-0">
                  <button type="button" onClick={handlePrevWeek} className="px-1.5 py-1.5 hover:bg-blue-100 dark:hover:bg-blue-800/50 text-blue-600 dark:text-blue-300 transition-colors" title="Semana anterior">
                    <ChevronLeft size={14} />
                  </button>
                  <div className="px-1.5 flex flex-col items-center justify-center min-w-[85px]">
                    <span className="text-[9px] font-black uppercase text-blue-500 dark:text-blue-400 leading-none">
                      Semana {getISOWeek(filterDate)}
                    </span>
                    <span className="text-[9px] font-medium text-blue-700 dark:text-blue-200 leading-none mt-0.5">
                       {(() => {
                         const {start, end} = getWeekRange(filterDate);
                         return `${start.getDate()} ${start.toLocaleString('pt-PT', {month: 'short'})} - ${end.getDate()} ${end.toLocaleString('pt-PT', {month: 'short'})}`;
                       })()}
                    </span>
                  </div>
                  <button type="button" onClick={handleNextWeek} className="px-1.5 py-1.5 hover:bg-blue-100 dark:hover:bg-blue-800/50 text-blue-600 dark:text-blue-300 transition-colors" title="Semana seguinte">
                    <ChevronRight size={14} />
                  </button>
                  <div className="flex items-center border-l border-blue-200 dark:border-blue-800 px-1 py-0.5 gap-0.5 bg-white/60 dark:bg-slate-900/60">
                    <button
                      type="button"
                      onClick={() => setFilterWeekMode('exact')}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition-all ${
                        filterWeekMode === 'exact'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40'
                      }`}
                    >
                      Só Semana
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterWeekMode('cumulative')}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition-all ${
                        filterWeekMode === 'cumulative'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40'
                      }`}
                    >
                      ≤ Até à Semana
                    </button>
                  </div>
                  <div className="w-px h-5 bg-blue-200 dark:border-blue-800 mx-0.5"></div>
                  <button type="button" onClick={() => setFilterDate(null)} className="px-1.5 py-1.5 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-blue-400 dark:text-blue-300 hover:text-rose-500 transition-colors" title="Remover filtro de semana">
                    <X size={14} />
                  </button>
                </div>
              )}

              {/* Botão Com Observações */}
              <button
                type="button"
                onClick={() => setFilterHasObservations(!filterHasObservations)}
                className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-all text-xs font-bold active:scale-95 cursor-pointer select-none ${
                  filterHasObservations
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
                title="Filtrar encomendas com observações"
              >
                <Eye size={13} className={filterHasObservations ? "text-white" : "text-blue-500"} />
                <span>Com Observações</span>
              </button>

              {/* Botão Conf. Manual (M) */}
              <button
                type="button"
                onClick={() => setFilterManual(!filterManual)}
                className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-all text-xs font-bold active:scale-95 cursor-pointer select-none ${
                  filterManual
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
                title="Filtrar por Confeção Manual (M)"
              >
                <span className={`w-3.5 h-3.5 rounded text-[8px] font-black flex items-center justify-center ${filterManual ? 'bg-white text-indigo-600' : 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300'}`}>M</span>
                <span>Conf. Manual</span>
              </button>

              {/* Filtro Prioridade */}
              <div className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors ${getSelectFilterHighlightClasses(filterPriority !== 'All')}`}>
                <Flag size={13} className={`shrink-0 ${filterPriority !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select 
                  className="bg-transparent outline-none text-xs font-bold cursor-pointer min-w-[100px] w-full md:w-auto"
                  value={filterPriority}
                  onChange={(e) => setFilterPriority(e.target.value)}
                >
                  {priorityOptions.map(opt => <option key={opt.id} value={opt.id} className="dark:bg-slate-900">{opt.label}</option>)}
                </select>
              </div>

              {/* Filtro Série */}
              <div className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors ${getSelectFilterHighlightClasses(filterDocSeries !== 'All')}`}>
                <FileText size={13} className={`shrink-0 ${filterDocSeries !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select 
                  className="bg-transparent outline-none text-xs font-bold cursor-pointer min-w-[80px] w-full md:w-auto"
                  value={filterDocSeries}
                  onChange={(e) => setFilterDocSeries(e.target.value)}
                >
                  <option value="All" className="dark:bg-slate-900">Todas as Séries</option>
                  {seriesOptions.map(opt => <option key={opt} value={opt} className="dark:bg-slate-900">{opt}</option>)}
                </select>
              </div>

              {/* Filtro Comercial */}
              <div className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors ${getSelectFilterHighlightClasses(filterComercial !== 'All')}`}>
                <Users size={13} className={`shrink-0 ${filterComercial !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select 
                  className="bg-transparent outline-none text-xs font-bold cursor-pointer min-w-[110px] max-w-[180px] w-full md:w-auto truncate"
                  value={filterComercial}
                  onChange={(e) => setFilterComercial(e.target.value)}
                  disabled={comercialOptions.length === 0 && filterDocSeries === 'All'}
                >
                  <option value="All" className="dark:bg-slate-900">Todos os Comerciais</option>
                  {comercialOptions.map(opt => <option key={opt} value={opt} className="dark:bg-slate-900">{opt}</option>)}
                </select>
              </div>

              {/* Filtro Cliente */}
              <div className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors ${getSelectFilterHighlightClasses(filterClient !== 'All')}`}>
                <Users size={13} className={`shrink-0 ${filterClient !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select 
                  className="bg-transparent outline-none text-xs font-bold cursor-pointer min-w-[110px] max-w-[180px] w-full md:w-auto truncate"
                  value={filterClient}
                  onChange={(e) => setFilterClient(e.target.value)}
                  disabled={clientOptions.length === 0 && filterDocSeries === 'All'}
                >
                  <option value="All" className="dark:bg-slate-900">Todos os Clientes</option>
                  {clientOptions.map(opt => <option key={opt} value={opt} className="dark:bg-slate-900">{opt}</option>)}
                </select>
              </div>

              {/* Filtro Família (Múltipla Seleção) */}
              <FamilyFilterDropdown
                options={familyOptions}
                selectedFamilies={filterFamilies}
                onChange={setFilterFamilies}
                size="lg"
              />

              {/* Filtro Referência */}
              <div className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors ${getSelectFilterHighlightClasses(filterReference !== 'All')}`}>
                <Tag size={13} className={`shrink-0 ${filterReference !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select 
                  className="bg-transparent outline-none text-xs font-bold cursor-pointer min-w-[110px] max-w-[180px] w-full md:w-auto truncate"
                  value={filterReference}
                  onChange={(e) => setFilterReference(e.target.value)}
                  disabled={referenceOptions.length === 0}
                >
                  <option value="All" className="dark:bg-slate-900">Todas as Referências</option>
                  {referenceOptions.map(opt => <option key={opt} value={opt} className="dark:bg-slate-900">{opt}</option>)}
                </select>
              </div>

              {/* Filtro Estado */}
              <div className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors ${getSelectFilterHighlightClasses(filterStatus !== 'All')}`}>
                <ListFilter size={13} className={`shrink-0 ${filterStatus !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select 
                  className="bg-transparent outline-none text-xs font-bold cursor-pointer min-w-[110px] w-full md:w-auto"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                >
                  {statusOptions.map(opt => <option key={opt.id} value={opt.id} className="dark:bg-slate-900">{opt.label}</option>)}
                </select>
              </div>

              {/* Filtro Arquivo (Ativas / Arquivadas / Todas) */}
              <div className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-1.5 shadow-sm grow md:grow-0 transition-colors ${getSelectFilterHighlightClasses(filterArchived !== 'active')}`}>
                <Archive size={13} className={`shrink-0 ${filterArchived !== 'active' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select
                  className="bg-transparent outline-none text-xs font-bold cursor-pointer min-w-[75px] w-full md:w-auto"
                  value={filterArchived}
                  onChange={(e) => setFilterArchived(e.target.value as 'all' | 'active' | 'archived')}
                >
                  <option value="active" className="dark:bg-slate-900">Ativas</option>
                  <option value="archived" className="dark:bg-slate-900">Arquivadas</option>
                  <option value="all" className="dark:bg-slate-900">Todas</option>
                </select>
              </div>
            </div>
          </div>

          {showMobileFilters && (
            <div className={`${isCompactDevice ? 'flex' : 'xl:hidden flex'} justify-center mt-2.5`}>
              <button
                type="button"
                onClick={() => setShowMobileFilters(false)}
                className="flex items-center gap-1.5 px-3 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold rounded-lg text-[11px] transition-colors shadow-xs"
              >
                <span>▲ Ocultar Pesquisa e Filtros</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Timeline Grid Area */}
      <div className="flex-1 overflow-hidden p-2 md:p-6">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden h-full flex flex-col transition-colors">
          {/* Desktop Table View */}
          <div className="compact-desktop-only overflow-auto flex-1" {...scrollHandlers}>
            <div className="min-w-[1000px]">
              {/* Table Header */}
              <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 sticky top-0 z-10 shadow-sm">
                <div className="w-60 p-2 font-bold text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                  Referência / Detalhes
                </div>
                <div className="flex-1 flex">
                  {SECTORS.map(s => (
                    <div key={s.id} className="flex-1 p-2 font-bold text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider text-center border-r border-slate-200 dark:border-slate-800">
                      {s.name}
                    </div>
                  ))}
                </div>
              </div>

              {/* Rows */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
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
                           <span className="text-[10px] font-bold text-slate-800 dark:text-slate-200 truncate leading-tight group-hover:text-blue-600 dark:group-hover:text-blue-400" title={order.reference}>
                              {order.reference}
                           </span>
                           {isArchived && (
                             <span className="px-1 py-0.2 rounded text-[7px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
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
                                   className="ml-0.5 w-3 h-3 rounded-[3px] bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-[7px] font-black leading-none shrink-0"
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
                           <span className="text-[9px] text-slate-400 dark:text-slate-500 truncate font-medium leading-none min-w-0 flex-1" title={order.clientName}>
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
                                <span className="text-[8px] font-bold text-slate-800/80 leading-none mix-blend-multiply dark:mix-blend-normal dark:text-black/80">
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
          <div className="compact-mobile-only overflow-y-auto flex-1 p-2 pb-24 space-y-2 w-full max-w-full overflow-x-hidden" {...scrollHandlers}>
            {paginatedOrders.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                Nenhuma encomenda corresponde aos filtros selecionados.
              </div>
            ) : (
              paginatedOrders.map(order => {
                const isArchived = isOrderDocumentArchived(order, archivedDocNrs);
                return (
                <div 
                  key={order.id}
                  onClick={() => onViewDetails(order)}
                  className={`p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs hover:border-blue-400 transition-all cursor-pointer flex flex-col gap-1.5 ${isArchived ? 'opacity-65 bg-slate-50/90 dark:bg-slate-900/60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-black text-[11px] text-slate-800 dark:text-white truncate">{order.docNr}</span>
                      {isArchived && (
                        <span className="px-1 py-0.2 rounded text-[7.5px] font-bold uppercase bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                          Arquivada
                        </span>
                      )}
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">• {order.clientName}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(order.priority || 0) > 0 && (
                        <Flag size={10} className={getPriorityColor(order.priority || 0)} strokeWidth={3} />
                      )}
                      {order.isManual && (
                        <span className="w-3 h-3 rounded-[3px] bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-[8px] font-black flex items-center justify-center">M</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-500">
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
                          <span className="text-[8px] font-black uppercase text-slate-400 truncate w-full text-center">{s.name}</span>
                          <div className={`w-full py-1 rounded ${bgColor} flex flex-col items-center justify-center shadow-xs mt-0.5`}>
                            <span className="text-[8px] font-black text-slate-900 leading-none">
                              {date ? formatDate(date) : '-'}
                            </span>
                            <span className="text-[7px] text-slate-800/90 font-medium leading-none mt-0.5">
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
            {totalPages > 1 && (
                <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between shrink-0 transition-colors">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium pl-2">
                        Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong>
                    </span>
                    <div className="flex gap-2">
                        <button 
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            disabled={currentPage === 1}
                            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:hover:bg-transparent text-slate-600 dark:text-slate-400"
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <button 
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            disabled={currentPage === totalPages}
                            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:hover:bg-transparent text-slate-600 dark:text-slate-400"
                        >
                            <ChevronRight size={20} />
                        </button>
                    </div>
                </div>
            )}
        </div>
      </div>
    </div>
  );
};

export default OrderTimeline;

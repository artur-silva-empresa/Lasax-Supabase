import React from 'react';
import {
  Search,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  FileText,
  Users,
  Tag,
  Filter,
  Archive,
  RotateCcw,
  X,
} from 'lucide-react';
import { getISOWeek, getWeekRange } from '../services/dataService';
import {
  UniversalListingFilters,
  UNIVERSAL_STATUS_OPTIONS,
  UNIVERSAL_PRIORITY_OPTIONS,
  getSearchHighlightClasses,
  getSearchIconHighlightClass,
  getSelectFilterHighlightClasses,
} from '../utils/listingFilterUtils';
import FamilyFilterDropdown from './FamilyFilterDropdown';

export interface UniversalFilterBarProps {
  filters: UniversalListingFilters;
  filterDate: Date | null;
  onSearchChange: (val: string) => void;
  onDateChange: (val: Date | null) => void;
  onWeekModeChange: (val: 'exact' | 'cumulative') => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  onHasObservationsChange: (val: boolean) => void;
  onManualChange: (val: boolean) => void;
  onPriorityChange: (val: string) => void;
  onDocSeriesChange: (val: string) => void;
  onClientChange: (val: string) => void;
  onComercialChange: (val: string) => void;
  onFamiliesChange: (val: string[]) => void;
  onReferenceChange: (val: string) => void;
  onStatusChange: (val: string) => void;
  onArchivedChange: (val: 'all' | 'active' | 'archived') => void;
  onResetFilters: () => void;
  hasActiveFilters: boolean;
  seriesOptions: string[];
  clientOptions: string[];
  comercialOptions: string[];
  familyOptions: string[];
  referenceOptions: string[];
  isCompactDevice: boolean;
  isHeaderVisible: boolean;
  showMobileFilters: boolean;
  onCloseMobileFilters: () => void;
  extraControls?: React.ReactNode;
  weekExactTooltip?: string;
  searchPlaceholder?: string;
}

export const FILTER_ZONE_SURFACE_CLASS =
  'bg-slate-200/70 dark:bg-slate-800/80 border-b border-slate-300/80 dark:border-slate-700/80';

export const FILTER_BOX_SURFACE_CLASS =
  'bg-slate-200/70 dark:bg-slate-800/80 border border-slate-300/80 dark:border-slate-700/80 rounded-lg';

export const UniversalFilterBar: React.FC<UniversalFilterBarProps> = ({
  filters,
  filterDate,
  onSearchChange,
  onDateChange,
  onWeekModeChange,
  onPrevWeek,
  onNextWeek,
  onHasObservationsChange,
  onManualChange,
  onPriorityChange,
  onDocSeriesChange,
  onClientChange,
  onComercialChange,
  onFamiliesChange,
  onReferenceChange,
  onStatusChange,
  onArchivedChange,
  onResetFilters,
  hasActiveFilters,
  seriesOptions,
  clientOptions,
  comercialOptions,
  familyOptions,
  referenceOptions,
  isCompactDevice,
  isHeaderVisible,
  showMobileFilters,
  onCloseMobileFilters,
  extraControls,
  weekExactTooltip = 'Apenas encomendas com entrega na semana selecionada',
  searchPlaceholder = 'Pesquisar Doc, Cliente, Ref, Cor, PO...',
}) => {
  const {
    searchTerm,
    filterDocSeries,
    filterClient,
    filterComercial,
    filterReference,
    filterFamilies = [],
    filterStatus,
    filterPriority,
    filterManual,
    filterHasObservations,
    filterWeekMode,
    filterArchived,
  } = filters;

  const SEARCH_DEBOUNCE_MS = 650;
  const [localSearchTerm, setLocalSearchTerm] = React.useState(searchTerm);
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDispatchedRef = React.useRef<string>(searchTerm);
  const prevPropRef = React.useRef<string>(searchTerm);
  const onSearchChangeRef = React.useRef(onSearchChange);
  onSearchChangeRef.current = onSearchChange;

  const clearPendingDebounce = React.useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    const prevProp = prevPropRef.current;
    prevPropRef.current = searchTerm;
    if (searchTerm !== prevProp && searchTerm !== lastDispatchedRef.current) {
      clearPendingDebounce();
      lastDispatchedRef.current = searchTerm;
      setLocalSearchTerm(searchTerm);
    }
  }, [searchTerm, clearPendingDebounce]);

  React.useEffect(() => {
    return () => clearPendingDebounce();
  }, [clearPendingDebounce]);

  const handleSearchInputChange = (val: string) => {
    setLocalSearchTerm(val);
    clearPendingDebounce();
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      lastDispatchedRef.current = val;
      onSearchChangeRef.current(val);
    }, SEARCH_DEBOUNCE_MS);
  };

  const flushSearchImmediately = (val: string) => {
    clearPendingDebounce();
    if (val !== lastDispatchedRef.current) {
      lastDispatchedRef.current = val;
      onSearchChangeRef.current(val);
    }
  };

  const isFilterPanelOpen = showMobileFilters && (!isCompactDevice || isHeaderVisible);

  return (
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out shrink-0 ${
        !isCompactDevice
          ? 'xl:grid-rows-[1fr] xl:opacity-100 xl:pointer-events-auto'
          : ''
      } ${
        isFilterPanelOpen
          ? 'grid-rows-[1fr] opacity-100'
          : 'grid-rows-[0fr] opacity-0 pointer-events-none'
      }`}
    >
      <div className={`min-h-0 ${!isCompactDevice ? 'xl:overflow-visible' : ''} ${!isFilterPanelOpen ? 'overflow-hidden' : ''}`}>
      <div className={`${FILTER_ZONE_SURFACE_CLASS} px-3 md:px-6 py-2 transition-colors`}>
        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          {/* Caixa de Pesquisa */}
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search
              size={13}
              className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${getSearchIconHighlightClass(
                localSearchTerm.trim() !== ''
              )}`}
            />
            <input
              type="text"
              value={localSearchTerm}
              onChange={(e) => handleSearchInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  flushSearchImmediately(localSearchTerm);
                }
              }}
              onBlur={() => flushSearchImmediately(localSearchTerm)}
              placeholder={searchPlaceholder}
              className={`w-full pl-7 ${
                localSearchTerm.trim() !== '' ? 'pr-7' : 'pr-2.5'
              } py-1 text-[11px] border rounded-md focus:outline-none focus:border-blue-500 transition-all ${getSearchHighlightClasses(
                localSearchTerm.trim() !== ''
              )}`}
            />
            {localSearchTerm.trim() !== '' && (
              <button
                type="button"
                onClick={() => {
                  clearPendingDebounce();
                  lastDispatchedRef.current = '';
                  setLocalSearchTerm('');
                  onSearchChangeRef.current('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-200 cursor-pointer"
                title="Limpar pesquisa"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Seletor de Semana com modo Só Semana vs Até à Semana */}
          {!filterDate ? (
            <button
              type="button"
              onClick={() => onDateChange(new Date())}
              className="flex items-center gap-1.5 border rounded-md px-2.5 py-1 shadow-2xs transition-colors bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-[10.5px] font-semibold cursor-pointer"
              title="Filtrar por Semana"
            >
              <Calendar size={12} className="text-slate-400" />
              <span>Filtrar Semana</span>
            </button>
          ) : (
            <div className="flex flex-wrap sm:flex-nowrap items-center bg-blue-50 dark:bg-blue-900/40 border border-blue-200 dark:border-blue-800 rounded-md shadow-2xs overflow-hidden">
              <button
                type="button"
                onClick={onPrevWeek}
                className="px-1.5 py-1 hover:bg-blue-100 dark:hover:bg-blue-800/50 text-blue-600 dark:text-blue-300 transition-colors cursor-pointer"
                title="Semana anterior"
              >
                <ChevronLeft size={13} />
              </button>
              <div className="px-1.5 flex flex-col items-center justify-center min-w-[80px]">
                <span className="text-[9px] font-black uppercase text-blue-500 dark:text-blue-400 leading-none">
                  Semana {getISOWeek(filterDate)}
                </span>
                <span className="text-[8.5px] font-medium text-blue-700 dark:text-blue-200 leading-none mt-0.5">
                  {(() => {
                    const { start, end } = getWeekRange(filterDate);
                    return `${start.getDate()} ${start.toLocaleString('pt-PT', {
                      month: 'short',
                    })} - ${end.getDate()} ${end.toLocaleString('pt-PT', { month: 'short' })}`;
                  })()}
                </span>
              </div>
              <button
                type="button"
                onClick={onNextWeek}
                className="px-1.5 py-1 hover:bg-blue-100 dark:hover:bg-blue-800/50 text-blue-600 dark:text-blue-300 transition-colors cursor-pointer"
                title="Semana seguinte"
              >
                <ChevronRight size={13} />
              </button>

              {/* Seletor de Modo: Só Semana vs Até à Semana */}
              <div className="flex items-center border-l border-blue-200 dark:border-blue-800 px-1 py-0.5 gap-0.5 bg-white/60 dark:bg-slate-900/60">
                <button
                  type="button"
                  onClick={() => onWeekModeChange('exact')}
                  className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold transition-all cursor-pointer ${
                    filterWeekMode === 'exact'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40'
                  }`}
                  title={weekExactTooltip}
                >
                  Só Semana
                </button>
                <button
                  type="button"
                  onClick={() => onWeekModeChange('cumulative')}
                  className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold transition-all cursor-pointer ${
                    filterWeekMode === 'cumulative'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40'
                  }`}
                  title="Todas as encomendas anteriores e até à semana selecionada"
                >
                  ≤ Até à Semana
                </button>
              </div>

              <div className="w-px h-4 bg-blue-200 dark:bg-blue-800 mx-0.5"></div>
              <button
                type="button"
                onClick={() => onDateChange(null)}
                className="px-1.5 py-1 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-blue-400 dark:text-blue-300 hover:text-rose-500 dark:hover:text-rose-400 transition-colors cursor-pointer"
                title="Remover filtro de semana"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* Botão Filtro de Observações */}
          <button
            type="button"
            onClick={() => onHasObservationsChange(!filterHasObservations)}
            className={`flex items-center gap-1 border rounded-md px-2 py-1 text-[10.5px] font-semibold transition-all cursor-pointer select-none ${
              filterHasObservations
                ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
            title={
              filterHasObservations
                ? 'A mostrar apenas encomendas com observações (clique para mostrar todas)'
                : 'Filtrar encomendas com observações'
            }
          >
            <Eye size={12} className={filterHasObservations ? 'text-white' : 'text-blue-500'} />
            <span>Com Observações</span>
          </button>

          {/* Botão Filtro Conf. Manual (M) */}
          <button
            type="button"
            onClick={() => onManualChange(!filterManual)}
            className={`flex items-center gap-1 border rounded-md px-2 py-1 text-[10.5px] font-semibold transition-all cursor-pointer select-none ${
              filterManual
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
            title="Filtrar por Confeção Manual (M)"
          >
            <span
              className={`w-4 h-4 rounded text-[8.5px] font-black flex items-center justify-center ${
                filterManual
                  ? 'bg-white text-indigo-600'
                  : 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300'
              }`}
            >
              M
            </span>
            <span>Conf. Manual</span>
          </button>

          {/* Filtro Prioridade */}
          <div
            className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(
              filterPriority !== 'All'
            )}`}
          >
            <Flag
              size={12}
              className={`shrink-0 ${
                filterPriority !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }`}
            />
            <select
              value={filterPriority}
              onChange={(e) => onPriorityChange(e.target.value)}
              className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer"
            >
              {UNIVERSAL_PRIORITY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="dark:bg-slate-900">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro Série */}
          <div
            className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(
              filterDocSeries !== 'All'
            )}`}
          >
            <FileText
              size={12}
              className={
                filterDocSeries !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }
            />
            <select
              value={filterDocSeries}
              onChange={(e) => onDocSeriesChange(e.target.value)}
              className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer"
            >
              <option value="All" className="dark:bg-slate-900">
                Todas Séries
              </option>
              {seriesOptions.map((s) => (
                <option key={s} value={s} className="dark:bg-slate-900">
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro Cliente */}
          <div
            className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(
              filterClient !== 'All'
            )}`}
          >
            <Users
              size={12}
              className={
                filterClient !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }
            />
            <select
              value={filterClient}
              onChange={(e) => onClientChange(e.target.value)}
              className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer max-w-[140px] truncate"
            >
              <option value="All" className="dark:bg-slate-900">
                Todos Clientes
              </option>
              {clientOptions.map((c) => (
                <option key={c} value={c} className="dark:bg-slate-900">
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro Comercial */}
          <div
            className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(
              filterComercial !== 'All'
            )}`}
          >
            <Users
              size={12}
              className={
                filterComercial !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }
            />
            <select
              value={filterComercial}
              onChange={(e) => onComercialChange(e.target.value)}
              disabled={comercialOptions.length === 0 && filterDocSeries === 'All'}
              className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer max-w-[130px] truncate"
            >
              <option value="All" className="dark:bg-slate-900">
                Todos Comerciais
              </option>
              {comercialOptions.map((c) => (
                <option key={c} value={c} className="dark:bg-slate-900">
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro Família (Múltipla Seleção) */}
          <FamilyFilterDropdown
            options={familyOptions}
            selectedFamilies={filterFamilies}
            onChange={onFamiliesChange}
            size="sm"
          />

          {/* Filtro Referência */}
          <div
            className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(
              filterReference !== 'All'
            )}`}
          >
            <Tag
              size={12}
              className={
                filterReference !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }
            />
            <select
              value={filterReference}
              onChange={(e) => onReferenceChange(e.target.value)}
              disabled={referenceOptions.length === 0}
              className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer max-w-[130px] truncate"
            >
              <option value="All" className="dark:bg-slate-900">
                Todas Referências
              </option>
              {referenceOptions.map((r) => (
                <option key={r} value={r} className="dark:bg-slate-900">
                  {r}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro Estado */}
          <div
            className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(
              filterStatus !== 'All'
            )}`}
          >
            <Filter
              size={12}
              className={
                filterStatus !== 'All' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }
            />
            <select
              value={filterStatus}
              onChange={(e) => onStatusChange(e.target.value)}
              className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer"
            >
              {UNIVERSAL_STATUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="dark:bg-slate-900">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro Arquivo (Ativas / Arquivadas / Todas) */}
          <div
            className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(
              filterArchived !== 'active'
            )}`}
          >
            <Archive
              size={12}
              className={`shrink-0 ${
                filterArchived !== 'active' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
              }`}
            />
            <select
              value={filterArchived}
              onChange={(e) => onArchivedChange(e.target.value as 'all' | 'active' | 'archived')}
              className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer"
            >
              <option value="active" className="dark:bg-slate-900">
                Ativas
              </option>
              <option value="archived" className="dark:bg-slate-900">
                Arquivadas
              </option>
              <option value="all" className="dark:bg-slate-900">
                Todas
              </option>
            </select>
          </div>

          {extraControls}

          {/* Botão Reset Filtros */}
          {(hasActiveFilters || localSearchTerm.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                clearPendingDebounce();
                lastDispatchedRef.current = '';
                setLocalSearchTerm('');
                onResetFilters();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 rounded-md border border-rose-200 dark:border-rose-900 transition-colors cursor-pointer"
              title="Limpar todos os filtros ativos"
            >
              <RotateCcw size={11} />
              <span>Limpar Filtros</span>
            </button>
          )}
        </div>

        {/* Botão para ocultar filtros no fundo em mobile/tablet */}
        {showMobileFilters && (
          <div className={`${isCompactDevice ? 'flex' : 'xl:hidden flex'} justify-center mt-2.5`}>
            <button
              type="button"
              onClick={onCloseMobileFilters}
              className="flex items-center gap-1.5 px-3 py-1 bg-white/90 hover:bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold rounded-md text-[10.5px] transition-colors shadow-xs"
            >
              <span>▲ Ocultar Pesquisa e Filtros</span>
            </button>
          </div>
        )}
      </div>
      </div>
    </div>
  );
};

export default UniversalFilterBar;

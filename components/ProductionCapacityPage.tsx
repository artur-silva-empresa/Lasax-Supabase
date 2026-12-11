import React from 'react';
import {
  Plus, Trash2, Edit2, Save, X, Search, ChevronDown, Info, Zap, Filter, CheckCircle2, Target
} from 'lucide-react';
import { Order, ProductionCapacity } from '../types';
import { SECTORS } from '../constants';
import { useMobileHeader } from '../hooks/useMobileHeader';
import FamilyFilterDropdown from './FamilyFilterDropdown';
import {
  buildFamilyOptions,
  matchesFamilyFilter,
  getSearchHighlightClasses,
  getSearchIconHighlightClass,
  getSelectFilterHighlightClasses,
} from '../utils/listingFilterUtils';
import { FILTER_BOX_SURFACE_CLASS } from './UniversalFilterBar';

interface ProductionCapacityPageProps {
  capacities: ProductionCapacity[];
  orders?: Order[];
  onSave: (capacities: ProductionCapacity[]) => void | Promise<void>;
  onNavigateToBottleneck?: () => void;
  onClearGlobalSearch?: () => void;
}

const DEFAULT_HOURS = 24; // 3 turnos × 8h

const EMPTY_FORM: Omit<ProductionCapacity, 'id'> = {
  sectorId: SECTORS[0].id,
  label: '',
  articleCode: '',
  family: '',
  reference: '',
  colorCode: '',
  size: '',
  piecesPerHour: 0,
  hoursPerDay: DEFAULT_HOURS,
};

const generateLabel = (form: Omit<ProductionCapacity, 'id'>): string => {
  const parts: string[] = [];
  if (form.articleCode) parts.push(form.articleCode);
  if (form.reference) parts.push(form.reference);
  if (form.family) parts.push(form.family);
  if (form.colorCode) parts.push(form.colorCode);
  if (form.size) parts.push(form.size);
  if (parts.length === 0) {
    const sector = SECTORS.find(s => s.id === form.sectorId);
    return `Padrão ${sector?.name || ''}`;
  }
  return parts.join(' / ');
};

const ProductionCapacityPage: React.FC<ProductionCapacityPageProps> = ({ capacities, orders = [], onSave, onNavigateToBottleneck, onClearGlobalSearch }) => {
  const [items, setItems] = React.useState<ProductionCapacity[]>(capacities);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [showForm, setShowForm] = React.useState(false);
  const [form, setForm] = React.useState<Omit<ProductionCapacity, 'id'>>(EMPTY_FORM);
  const [filterSector, setFilterSector] = React.useState<string>('all');
  const [filterFamilies, setFilterFamilies] = React.useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('texflow_capacity_family_filters');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });
  const [search, setSearch] = React.useState('');
  const [debouncedSearch, setDebouncedSearch] = React.useState('');
  const [justSaved, setJustSaved] = React.useState(false);

  React.useEffect(() => {
    if (search === '') {
      setDebouncedSearch('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 650);
    return () => clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    try {
      localStorage.setItem('texflow_capacity_family_filters', JSON.stringify(filterFamilies));
    } catch {
      // ignore storage errors
    }
  }, [filterFamilies]);
  // Hook partilhado para ocultar filtros e sincronizar scroll em dispositivos móveis
  const {
    isCompactDevice,
    isHeaderVisible,
    showMobileFilters,
    setShowMobileFilters,
    toggleMobileFilters,
    scrollHandlers,
  } = useMobileHeader(false);

  React.useEffect(() => { setItems(capacities); }, [capacities]);

  // Sugestões dinâmicas extraídas das encomendas carregadas
  const suggestions = React.useMemo(() => {
    const articles = new Set<string>();
    const families = new Set<string>();
    const references = new Set<string>();
    const colors = new Set<string>();
    const sizes = new Set<string>();

    orders.forEach(o => {
      if (o.articleCode) articles.add(o.articleCode);
      if (o.family) families.add(o.family);
      if (o.reference) references.add(o.reference);
      if (o.colorCode) colors.add(o.colorCode);
      if (o.size) sizes.add(o.size);
      if (o.sizeDesc) sizes.add(o.sizeDesc);
    });

    return {
      articleCode: Array.from(articles).sort().slice(0, 100),
      family: Array.from(families).sort().slice(0, 100),
      reference: Array.from(references).sort().slice(0, 100),
      colorCode: Array.from(colors).sort().slice(0, 100),
      size: Array.from(sizes).sort().slice(0, 100),
    };
  }, [orders]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showForm) {
        setShowForm(false);
        setEditingId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showForm]);

  const familyOptions = React.useMemo(
    () => buildFamilyOptions([...items.map(c => c.family), ...orders.map(o => o.family)], filterFamilies),
    [items, orders, filterFamilies]
  );

  const filtered = React.useMemo(() => {
    return items.filter(c => {
      if (filterSector !== 'all' && c.sectorId !== filterSector) return false;
      if (!matchesFamilyFilter(c.family, filterFamilies)) return false;
      if (debouncedSearch) {
        const s = debouncedSearch.toLowerCase();
        return (
          c.label.toLowerCase().includes(s) ||
          c.articleCode.toLowerCase().includes(s) ||
          c.reference.toLowerCase().includes(s) ||
          c.family.toLowerCase().includes(s) ||
          c.colorCode.toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [items, filterSector, filterFamilies, debouncedSearch]);

  const persistUpdate = (updated: ProductionCapacity[]) => {
    setItems(updated);
    onSave(updated);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2500);
  };

  const handleAdd = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, sectorId: filterSector !== 'all' ? filterSector : SECTORS[0].id });
    setShowForm(true);
  };

  const handleEdit = (cap: ProductionCapacity) => {
    setEditingId(cap.id);
    setForm({ ...cap });
    setShowForm(true);
  };

  const handleDelete = (id: string) => {
    if (!window.confirm('Eliminar esta regra de capacidade?')) return;
    const updated = items.filter(c => c.id !== id);
    persistUpdate(updated);
  };

  const handleSaveForm = () => {
    if (!form.piecesPerHour || form.piecesPerHour <= 0) {
      alert('Peças/Hora deve ser maior que zero.');
      return;
    }
    const label = form.label.trim() || generateLabel(form);
    let updated: ProductionCapacity[];
    if (editingId) {
      updated = items.map(c => c.id === editingId ? { ...form, label, id: editingId } : c);
    } else {
      const newId = `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      updated = [...items, { ...form, label, id: newId }];
    }
    persistUpdate(updated);
    setShowForm(false);
    setEditingId(null);
  };

  const sectorOf = (id: string) => SECTORS.find(s => s.id === id);

  return (
    <div className="h-full overflow-y-auto p-4 md:p-8" {...scrollHandlers}>
      <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in duration-300">

        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl md:text-2xl font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Zap size={22} className="text-blue-500" />
              Capacidades de Produção
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Define a capacidade produtiva (peças/hora) por artigo e secção para cálculo de ocupação e gargalos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10.5px] font-bold border transition-all ${
              justSaved
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
            }`}>
              <CheckCircle2 size={14} className={justSaved ? 'text-emerald-500' : 'text-emerald-500/80'} />
              {justSaved ? 'Regra guardada!' : 'Guardado automaticamente'}
            </span>
            {onNavigateToBottleneck && (
              <button
                type="button"
                onClick={onNavigateToBottleneck}
                className="flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-[10.5px] transition-colors"
              >
                <Target size={14} className="text-rose-500" />
                Ver Ocupação & Gargalos
              </button>
            )}
            <button
              onClick={handleAdd}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-sm transition-colors"
            >
              <Plus size={16} />
              Nova Regra
            </button>
          </div>
        </div>

        {/* Info box */}
        <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-xl p-4 flex gap-3">
          <Info size={18} className="text-blue-500 shrink-0 mt-0.5" />
          <div className="text-sm text-blue-800 dark:text-blue-300">
            <strong>Como funciona:</strong> Cada regra define a capacidade de produção para um artigo específico numa secção.
            Quando múltiplas regras podem aplicar-se, a mais específica (mais campos preenchidos) tem prioridade.
            Uma regra sem filtros de artigo serve de <strong>padrão geral</strong> para a secção.
          </div>
        </div>

        {/* Mobile/Tablet Filter Toggle */}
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
            {(search || filterSector !== 'all' || filterFamilies.length > 0) && (
              <span className="w-2 h-2 rounded-full bg-amber-400"></span>
            )}
          </button>
        </div>

        {/* Filters */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
            !isCompactDevice ? 'xl:grid-rows-[1fr] xl:opacity-100 xl:pointer-events-auto' : ''
          } ${
            showMobileFilters && (!isCompactDevice || isHeaderVisible)
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className={`min-h-0 ${!isCompactDevice ? 'xl:overflow-visible' : ''} ${!(showMobileFilters && (!isCompactDevice || isHeaderVisible)) ? 'overflow-hidden' : ''}`}>
          <div className={`${FILTER_BOX_SURFACE_CLASS} px-3 py-2 transition-colors`}>
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search size={13} className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${getSearchIconHighlightClass(search.trim() !== '')}`} />
                <input
                  type="text"
                  placeholder="Pesquisar artigo, referência, família..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') setDebouncedSearch(search);
                  }}
                  onBlur={() => setDebouncedSearch(search)}
                  className={`w-full pl-7 ${search.trim() !== '' ? 'pr-7' : 'pr-2.5'} py-1 text-[11px] border rounded-md focus:outline-none focus:border-blue-500 transition-all ${getSearchHighlightClasses(search.trim() !== '')}`}
                />
                {search.trim() !== '' && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-200 cursor-pointer"
                    title="Limpar pesquisa"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className={`flex items-center gap-1 border rounded-md px-2 py-1 transition-colors ${getSelectFilterHighlightClasses(filterSector !== 'all')}`}>
                <Filter size={12} className={`shrink-0 ${filterSector !== 'all' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                <select
                  value={filterSector}
                  onChange={e => setFilterSector(e.target.value)}
                  className="bg-transparent text-[10.5px] font-medium outline-none cursor-pointer"
                >
                  <option value="all" className="dark:bg-slate-900">Todos os Sectores</option>
                  {SECTORS.map(s => (
                    <option key={s.id} value={s.id} className="dark:bg-slate-900">{s.name}</option>
                  ))}
                </select>
              </div>

              <FamilyFilterDropdown
                options={familyOptions}
                selectedFamilies={filterFamilies}
                onChange={setFilterFamilies}
                size="sm"
              />

              {(search || filterSector !== 'all' || filterFamilies.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setFilterSector('all');
                    setFilterFamilies([]);
                    if (onClearGlobalSearch) onClearGlobalSearch();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 rounded-md border border-rose-200 dark:border-rose-900 transition-colors cursor-pointer"
                  title="Limpar filtros ativos"
                >
                  <X size={11} />
                  <span>Limpar Filtros</span>
                </button>
              )}
            </div>

            {showMobileFilters && (
              <div className={`${isCompactDevice ? 'flex' : 'xl:hidden flex'} justify-center mt-2.5`}>
                <button
                  type="button"
                  onClick={() => setShowMobileFilters(false)}
                  className="flex items-center gap-1.5 px-3 py-1 bg-white/90 hover:bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold rounded-md text-[10.5px] transition-colors shadow-xs"
                >
                  <span>▲ Ocultar Pesquisa e Filtros</span>
                </button>
              </div>
            )}
          </div>
          </div>
        </div>

        {/* Form Modal */}
        {showForm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 dark:border-slate-700 animate-in zoom-in-95 duration-200">
              <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <h3 className="font-black text-slate-800 dark:text-white">
                  {editingId ? 'Editar Regra de Capacidade' : 'Nova Regra de Capacidade'}
                </h3>
                <button onClick={() => setShowForm(false)} className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4 overflow-y-auto max-h-[70vh]">
                {/* Sector */}
                <div>
                  <label className="text-[10.5px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-1.5 block">Secção *</label>
                  <select
                    value={form.sectorId}
                    onChange={e => setForm(f => ({ ...f, sectorId: e.target.value }))}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {SECTORS.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4 space-y-3">
                  <p className="text-[10.5px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">Filtros de Artigo (opcional)</p>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Deixa em branco para aplicar como padrão geral da secção.</p>

                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { key: 'articleCode', label: 'Código de Artigo', placeholder: 'ex: ART-001' },
                      { key: 'family', label: 'Família', placeholder: 'ex: BANHO' },
                      { key: 'reference', label: 'Referência', placeholder: 'ex: REF-123' },
                      { key: 'colorCode', label: 'Código de Cor', placeholder: 'ex: 001' },
                    ].map(({ key, label, placeholder }) => (
                      <div key={key}>
                        <label className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 mb-1 block">{label}</label>
                        <input
                          type="text"
                          list={`cap-suggest-${key}`}
                          placeholder={placeholder}
                          value={(form as any)[key]}
                          onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <datalist id={`cap-suggest-${key}`}>
                          {(suggestions as any)[key]?.map((v: string) => (
                            <option key={v} value={v} />
                          ))}
                        </datalist>
                      </div>
                    ))}
                  </div>
                  <div>
                    <label className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 mb-1 block">Tamanho</label>
                    <input
                      type="text"
                      list="cap-suggest-size"
                      placeholder="ex: M, L, 100x150"
                      value={form.size}
                      onChange={e => setForm(f => ({ ...f, size: e.target.value }))}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <datalist id="cap-suggest-size">
                      {suggestions.size.map(v => (
                        <option key={v} value={v} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10.5px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-1.5 block">Peças / Hora *</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="ex: 120"
                      value={form.piecesPerHour || ''}
                      onChange={e => setForm(f => ({ ...f, piecesPerHour: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-1.5 block">Horas / Dia</label>
                    <input
                      type="number"
                      min="1"
                      max="24"
                      step="1"
                      value={form.hoursPerDay || DEFAULT_HOURS}
                      onChange={e => setForm(f => ({ ...f, hoursPerDay: parseInt(e.target.value) || DEFAULT_HOURS }))}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-[10.5px] text-slate-400 mt-1">Padrão: 24h (3 turnos)</p>
                  </div>
                </div>

                {form.piecesPerHour > 0 && (
                  <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-3 text-[10.5px] text-blue-700 dark:text-blue-300">
                    <strong>Capacidade diária:</strong> {(form.piecesPerHour * (form.hoursPerDay || DEFAULT_HOURS)).toLocaleString('pt-PT')} peças/dia
                  </div>
                )}

                <div>
                  <label className="text-[10.5px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-1.5 block">Etiqueta (opcional)</label>
                  <input
                    type="text"
                    placeholder={generateLabel(form) || 'Nome descritivo desta regra'}
                    value={form.label}
                    onChange={e => setForm(f => ({ ...f, label: e.target.value }))}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="p-6 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3">
                <button
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-sm font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSaveForm}
                  className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-sm transition-colors"
                >
                  <Save size={15} />
                  {editingId ? 'Atualizar' : 'Adicionar'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          {filtered.length === 0 ? (
            <div className="p-12 text-center">
              <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-400">
                <Zap size={24} />
              </div>
              <p className="font-bold text-slate-600 dark:text-slate-400 mb-1">Nenhuma regra de capacidade</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">Clica em "Nova Regra" para começar a definir capacidades.</p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="compact-desktop-only overflow-x-hidden">
                <table className="w-full text-[10.5px] table-fixed">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-700">
                      <th className="text-left px-3 py-2 text-[8.5px] font-bold text-slate-500 uppercase tracking-wider w-[18%]">Secção</th>
                      <th className="text-left px-3 py-2 text-[8.5px] font-bold text-slate-500 uppercase tracking-wider w-[22%]">Etiqueta</th>
                      <th className="text-left px-3 py-2 text-[8.5px] font-bold text-slate-500 uppercase tracking-wider w-[28%]">Filtros</th>
                      <th className="text-right px-3 py-2 text-[8.5px] font-bold text-slate-500 uppercase tracking-wider w-[10%]">Pcs/Hora</th>
                      <th className="text-right px-3 py-2 text-[8.5px] font-bold text-slate-500 uppercase tracking-wider w-[11%]">Cap. Diária</th>
                      <th className="text-right px-3 py-2 text-[8.5px] font-bold text-slate-500 uppercase tracking-wider w-[6%]">H/Dia</th>
                      <th className="px-2 py-2 w-[50px]"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filtered.map(cap => {
                      const sector = sectorOf(cap.sectorId);
                      const SectorIcon = sector?.icon;
                      const filters = [
                        cap.articleCode && `Art: ${cap.articleCode}`,
                        cap.family && `Fam: ${cap.family}`,
                        cap.reference && `Ref: ${cap.reference}`,
                        cap.colorCode && `Cor: ${cap.colorCode}`,
                        cap.size && `Tam: ${cap.size}`,
                      ].filter(Boolean);
                      const dailyCap = cap.piecesPerHour * cap.hoursPerDay;

                      return (
                        <tr key={cap.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors group">
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {SectorIcon && <SectorIcon size={13} className="text-blue-500 shrink-0" />}
                              <span className="font-semibold text-slate-700 dark:text-slate-300 text-[11px] truncate">{sector?.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <span className="font-semibold text-slate-800 dark:text-white text-[11px] block truncate">{cap.label}</span>
                          </td>
                          <td className="px-3 py-2">
                            {filters.length === 0 ? (
                              <span className="text-[9px] bg-slate-100 dark:bg-slate-800 text-slate-500 px-1.5 py-0.5 rounded font-medium">Padrão Geral</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {filters.map((f, i) => (
                                  <span key={i} className="text-[9px] bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 px-1.5 py-0.2 rounded font-medium">{f}</span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            <span className="font-semibold text-slate-800 dark:text-white text-[10.5px]">{cap.piecesPerHour.toLocaleString('pt-PT')}</span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-[10.5px]">{dailyCap.toLocaleString('pt-PT')}</span>
                          </td>
                          <td className="px-3 py-2 text-right text-slate-500 dark:text-slate-400 text-[10.5px] font-mono">{cap.hoursPerDay}h</td>
                          <td className="px-2 py-2">
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity justify-end">
                              <button
                                onClick={() => handleEdit(cap)}
                                className="p-1 hover:bg-blue-100 dark:hover:bg-blue-900/20 rounded text-blue-600 dark:text-blue-400 transition-colors"
                                title="Editar"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                onClick={() => handleDelete(cap.id)}
                                className="p-1 hover:bg-rose-100 dark:hover:bg-rose-900/20 rounded text-rose-500 dark:text-rose-400 transition-colors"
                                title="Eliminar"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Landscape Cards (Zero horizontal scroll) */}
              <div className="compact-mobile-only divide-y divide-slate-100 dark:divide-slate-800/80 p-1.5 space-y-1.5 w-full max-w-full overflow-x-hidden">
                {filtered.map(cap => {
                  const sector = sectorOf(cap.sectorId);
                  const SectorIcon = sector?.icon;
                  const filters = [
                    cap.articleCode && `Art: ${cap.articleCode}`,
                    cap.family && `Fam: ${cap.family}`,
                    cap.reference && `Ref: ${cap.reference}`,
                    cap.colorCode && `Cor: ${cap.colorCode}`,
                    cap.size && `Tam: ${cap.size}`,
                  ].filter(Boolean);
                  const dailyCap = cap.piecesPerHour * cap.hoursPerDay;

                  return (
                    <div key={cap.id} className="p-2 bg-slate-50/70 dark:bg-slate-850/60 rounded-xl border border-slate-200/70 dark:border-slate-800 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {SectorIcon && <SectorIcon size={13} className="text-blue-500 shrink-0" />}
                          <span className="font-bold text-[11px] text-slate-800 dark:text-slate-100 truncate">{sector?.name}</span>
                          <span className="text-[10.5px] text-slate-400 truncate">• {cap.label}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleEdit(cap)}
                            className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 rounded transition-colors"
                            title="Editar"
                          >
                            <Edit2 size={12} />
                          </button>
                          <button
                            onClick={() => handleDelete(cap.id)}
                            className="p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/40 rounded transition-colors"
                            title="Eliminar"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {/* Filtros ou Padrão */}
                      {filters.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {filters.map((f, i) => (
                            <span key={i} className="text-[9px] bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 rounded-md font-medium">{f}</span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[9px] text-slate-400 font-semibold italic">Padrão Geral</span>
                      )}

                      <div className="flex items-center justify-between text-[10.5px] pt-1 border-t border-slate-200/50 dark:border-slate-800/60">
                        <span className="text-slate-500 dark:text-slate-400">
                          Ritmo: <strong className="text-slate-800 dark:text-slate-200">{cap.piecesPerHour.toLocaleString('pt-PT')} pcs/h</strong>
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-black">
                          {dailyCap.toLocaleString('pt-PT')} pcs/dia ({cap.hoursPerDay}h)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <p className="text-[10.5px] text-slate-400 text-center">
          {items.length} regra{items.length !== 1 ? 's' : ''} de capacidade guardada{items.length !== 1 ? 's' : ''} persistentemente.
        </p>
      </div>
    </div>
  );
};

export default ProductionCapacityPage;

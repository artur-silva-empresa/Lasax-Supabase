import React from 'react';
import { createPortal } from 'react-dom';
import { Layers, ChevronDown, Check, X, Sparkles, Search } from 'lucide-react';
import {
  FAMILY_FILTER_PRESET,
  normalizeFamilyValue,
} from '../utils/listingFilterUtils';

interface FamilyFilterDropdownProps {
  options: string[];
  selectedFamilies: string[];
  onChange: (families: string[]) => void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const PRESET_NORMALIZED_SET = new Set(FAMILY_FILTER_PRESET.map(normalizeFamilyValue));

export const FamilyFilterDropdown: React.FC<FamilyFilterDropdownProps> = ({
  options,
  selectedFamilies,
  onChange,
  size = 'md',
  className = '',
}) => {
  const [isOpen, setIsOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const [menuPosition, setMenuPosition] = React.useState<{
    top: number;
    left: number;
    width: number;
    openUpwards: boolean;
  }>({ top: 0, left: 0, width: 290, openUpwards: false });

  const selectedNormalizedSet = React.useMemo(
    () => new Set(selectedFamilies.map(normalizeFamilyValue)),
    [selectedFamilies]
  );

  const isPresetActive = React.useMemo(() => {
    if (selectedNormalizedSet.size !== PRESET_NORMALIZED_SET.size) return false;
    for (const norm of PRESET_NORMALIZED_SET) {
      if (!selectedNormalizedSet.has(norm)) return false;
    }
    return true;
  }, [selectedNormalizedSet]);

  const updatePosition = React.useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = Math.min(310, viewportW - 16);
    const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
    const spaceBelow = viewportH - rect.bottom;
    const openUpwards = spaceBelow < 290 && rect.top > spaceBelow;
    const top = openUpwards ? Math.max(8, rect.top - 6) : Math.min(viewportH - 16, rect.bottom + 6);

    setMenuPosition({ top, left, width, openUpwards });
  }, []);

  React.useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition]);

  React.useEffect(() => {
    if (!isOpen) setQuery('');
  }, [isOpen]);

  const filteredOptions = React.useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-PT');
    if (!q) return options;
    return options.filter(opt => opt.toLocaleLowerCase('pt-PT').includes(q));
  }, [options, query]);

  const toggleFamily = (family: string) => {
    const norm = normalizeFamilyValue(family);
    const exists = selectedFamilies.some(f => normalizeFamilyValue(f) === norm);
    if (exists) {
      onChange(selectedFamilies.filter(f => normalizeFamilyValue(f) !== norm));
    } else {
      onChange([...selectedFamilies, family]);
    }
  };

  const handleApplyPreset = () => {
    if (isPresetActive) {
      onChange([]);
      return;
    }
    const presetMatched = FAMILY_FILTER_PRESET.map(presetItem => {
      const norm = normalizeFamilyValue(presetItem);
      return options.find(opt => normalizeFamilyValue(opt) === norm) || presetItem;
    });
    onChange(presetMatched);
  };

  const handleClear = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange([]);
  };

  const hasSelection = selectedFamilies.length > 0;

  const sizeClasses =
    size === 'sm'
      ? 'rounded-md px-2 py-1 text-[10.5px] font-medium gap-1'
      : size === 'lg'
      ? 'rounded-xl px-2.5 py-1.5 text-[10.5px] font-bold shadow-sm gap-1.5 grow md:grow-0'
      : 'rounded-lg px-2.5 py-1.5 text-[11px] font-semibold shadow-2xs gap-1.5 grow md:grow-0';

  const triggerLabel =
    selectedFamilies.length === 0
      ? size === 'sm'
        ? 'Todas Famílias'
        : 'Todas as Famílias'
      : selectedFamilies.length === 1
      ? selectedFamilies[0]
      : `Famílias (${selectedFamilies.length})`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className={`flex items-center justify-between border transition-colors cursor-pointer select-none ${sizeClasses} ${
          hasSelection
            ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-200'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
        } ${className}`}
        title={
          hasSelection
            ? `Famílias selecionadas: ${selectedFamilies.join(', ')}`
            : 'Filtrar por Família (múltipla seleção)'
        }
        aria-expanded={isOpen}
        aria-haspopup="listbox"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers
            size={size === 'sm' ? 12 : 13}
            className={hasSelection ? 'text-blue-600 dark:text-blue-400 shrink-0' : 'text-slate-400 shrink-0'}
          />
          <span className="truncate max-w-[140px]">{triggerLabel}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {hasSelection && (
            <span
              role="button"
              tabIndex={-1}
              onClick={handleClear}
              className="p-0.5 rounded hover:bg-blue-200/70 dark:hover:bg-blue-800/70 text-blue-500 dark:text-blue-300"
              title="Limpar seleção de famílias"
            >
              <X size={11} />
            </span>
          )}
          <ChevronDown
            size={12}
            className={`transition-transform duration-150 ${isOpen ? 'rotate-180' : ''} ${
              hasSelection ? 'text-blue-500 dark:text-blue-300' : 'text-slate-400'
            }`}
          />
        </div>
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-multiselectable="true"
            style={{
              position: 'fixed',
              top: menuPosition.top,
              left: menuPosition.left,
              width: menuPosition.width,
              transform: menuPosition.openUpwards ? 'translateY(-100%)' : 'none',
            }}
            className="z-[9999] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in duration-150"
          >
            {/* Header + Botão Predefinição 1-Clique */}
            <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Família (Múltipla Seleção)
                </span>
                {hasSelection && (
                  <button
                    type="button"
                    onClick={() => onChange([])}
                    className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Limpar ({selectedFamilies.length})
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleApplyPreset}
                className={`w-full flex flex-col items-start gap-0.5 px-2.5 py-2 rounded-lg border text-left transition-all cursor-pointer active:scale-[0.99] ${
                  isPresetActive
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-blue-50/90 dark:bg-blue-950/40 hover:bg-blue-100/90 dark:hover:bg-blue-900/50 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800'
                }`}
              >
                <div className="flex items-center justify-between w-full gap-1.5">
                  <span className="text-[11px] font-bold flex items-center gap-1.5">
                    <Sparkles size={12} className="shrink-0" />
                    <span>
                      {isPresetActive
                        ? 'Predefinição Selecionada (4)'
                        : 'Selecionar Predefinição (4)'}
                    </span>
                  </span>
                  {isPresetActive && <Check size={13} className="shrink-0" />}
                </div>
                <span
                  className={`text-[9.5px] leading-tight ${
                    isPresetActive ? 'text-blue-100' : 'text-blue-600/90 dark:text-blue-300/80'
                  }`}
                >
                  Artigos B,b · Poncho Criança · Roupões Adulto · Roupões Criança
                </span>
              </button>

              {options.length > 6 && (
                <div className="relative">
                  <Search
                    size={12}
                    className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                      query.trim() !== '' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                    }`}
                  />
                  <input
                    type="text"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Procurar família..."
                    className={`w-full pl-7 ${query.trim() !== '' ? 'pr-7' : 'pr-2.5'} py-1 text-[11px] border rounded-lg focus:outline-none focus:ring-1 transition-all ${
                      query.trim() !== ''
                        ? 'bg-amber-50 dark:bg-amber-950/45 border-amber-400 dark:border-amber-500/80 ring-2 ring-amber-400/35 text-amber-950 dark:text-amber-100 font-semibold placeholder:text-amber-700/60'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:ring-blue-500'
                    }`}
                  />
                  {query.trim() !== '' && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-200 cursor-pointer"
                      title="Limpar pesquisa"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Lista de Checkboxes */}
            <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
              {filteredOptions.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                  Nenhuma família encontrada
                </div>
              ) : (
                filteredOptions.map(family => {
                  const norm = normalizeFamilyValue(family);
                  const isChecked = selectedNormalizedSet.has(norm);
                  const isPresetMember = PRESET_NORMALIZED_SET.has(norm);
                  return (
                    <button
                      key={family}
                      type="button"
                      role="option"
                      aria-selected={isChecked}
                      onClick={() => toggleFamily(family)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-[11px] transition-colors cursor-pointer ${
                        isChecked
                          ? 'bg-blue-50/80 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200 font-semibold'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            isChecked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {isChecked && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span className="truncate">{family}</span>
                      </div>
                      {isPresetMember && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                          Predef.
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-2.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between gap-2 text-[10.5px]">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {selectedFamilies.length === 0
                  ? 'Todas as famílias'
                  : `${selectedFamilies.length} selecionada${selectedFamilies.length === 1 ? '' : 's'}`}
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-bold text-[10.5px] transition-colors cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export default FamilyFilterDropdown;

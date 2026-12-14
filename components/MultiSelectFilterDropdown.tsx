import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, X, Search } from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  label: string;
}

interface MultiSelectFilterDropdownProps {
  options: Array<string | MultiSelectOption>;
  selectedValues: string[];
  onChange: (values: string[]) => void;
  allLabel: string;
  pluralLabel: string;
  headerTitle: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  searchPlaceholder?: string;
  emptyOptionsText?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  disabled?: boolean;
  /** Permite controlar manualmente se o botão aparece destacado (útil p/ Arquivo onde 'active' é o padrão) */
  isActiveOverride?: boolean;
  /** Se definido, clicar no botão limpar repõe estes valores em vez de [] */
  resetValues?: string[];
  /** Texto a apresentar quando todos ou nenhum estiverem selecionados e existir etiqueta personalizada */
  allSelectedLabel?: string;
  /** Esconde o botão rápido "X" no trigger (ex: Arquivo onde o padrão não é vazio) */
  hideTriggerClear?: boolean;
}

export const MultiSelectFilterDropdown: React.FC<MultiSelectFilterDropdownProps> = ({
  options,
  selectedValues,
  onChange,
  allLabel,
  pluralLabel,
  headerTitle,
  icon: Icon,
  searchPlaceholder = 'Procurar...',
  emptyOptionsText = 'Nenhuma opção encontrada',
  size = 'sm',
  className = '',
  disabled = false,
  isActiveOverride,
  resetValues,
  allSelectedLabel,
  hideTriggerClear = false,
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
  }>({ top: 0, left: 0, width: 280, openUpwards: false });

  const normalizedOptions = React.useMemo<MultiSelectOption[]>(() => {
    const seen = new Set<string>();
    const list: MultiSelectOption[] = [];
    for (const opt of options) {
      const normalized =
        typeof opt === 'string'
          ? { value: opt, label: opt }
          : opt;
      if (!normalized.value || seen.has(normalized.value)) continue;
      seen.add(normalized.value);
      list.push(normalized);
    }
    return list;
  }, [options]);

  const optionLabelMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of normalizedOptions) {
      map.set(opt.value, opt.label);
    }
    return map;
  }, [normalizedOptions]);

  const selectedSet = React.useMemo(() => new Set(selectedValues), [selectedValues]);

  const updatePosition = React.useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = Math.min(300, viewportW - 16);
    const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
    const spaceBelow = viewportH - rect.bottom;
    const openUpwards = spaceBelow < 280 && rect.top > spaceBelow;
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

  React.useEffect(() => {
    if (disabled && isOpen) setIsOpen(false);
  }, [disabled, isOpen]);

  const filteredOptions = React.useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-PT');
    if (!q) return normalizedOptions;
    return normalizedOptions.filter(
      opt =>
        opt.label.toLocaleLowerCase('pt-PT').includes(q) ||
        opt.value.toLocaleLowerCase('pt-PT').includes(q)
    );
  }, [normalizedOptions, query]);

  const toggleOption = (value: string) => {
    if (selectedSet.has(value)) {
      onChange(selectedValues.filter(v => v !== value));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  const handleClear = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange(resetValues ? [...resetValues] : []);
  };

  const hasSelection = selectedValues.length > 0;
  const isHighlightActive = isActiveOverride !== undefined ? isActiveOverride : hasSelection;
  const isAllExplicitlySelected =
    allSelectedLabel &&
    normalizedOptions.length > 0 &&
    selectedValues.length === normalizedOptions.length;

  const sizeClasses =
    size === 'sm'
      ? 'rounded-md px-2 py-1 text-[10.5px] font-medium gap-1'
      : size === 'lg'
      ? 'rounded-xl px-2.5 py-1.5 text-[10.5px] font-bold shadow-sm gap-1.5 grow md:grow-0'
      : 'rounded-lg px-2.5 py-1.5 text-[11px] font-semibold shadow-2xs gap-1.5 grow md:grow-0';

  const triggerLabel =
    selectedValues.length === 0
      ? allLabel
      : isAllExplicitlySelected
      ? allSelectedLabel
      : selectedValues.length === 1
      ? optionLabelMap.get(selectedValues[0]) || selectedValues[0]
      : `${pluralLabel} (${selectedValues.length})`;

  const selectedLabelsSummary = selectedValues
    .map(v => optionLabelMap.get(v) || v)
    .join(', ');

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen(prev => !prev)}
        className={`flex items-center justify-between border transition-colors select-none ${sizeClasses} ${
          disabled
            ? 'opacity-50 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
            : isHighlightActive
            ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-200 ring-1 ring-blue-400/25 cursor-pointer'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
        } ${className}`}
        title={
          hasSelection
            ? `${headerTitle}: ${selectedLabelsSummary}`
            : `Filtrar por ${headerTitle} (múltipla seleção)`
        }
        aria-expanded={isOpen}
        aria-haspopup="listbox"
      >
        <div className="flex items-center gap-1 min-w-0">
          {Icon && (
            <Icon
              size={size === 'sm' ? 12 : 13}
              className={
                isHighlightActive
                  ? 'text-blue-600 dark:text-blue-400 shrink-0'
                  : 'text-slate-400 shrink-0'
              }
            />
          )}
          <span className="truncate max-w-[140px]">{triggerLabel}</span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {!hideTriggerClear && isHighlightActive && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              onClick={handleClear}
              className="p-0.5 rounded hover:bg-blue-200/70 dark:hover:bg-blue-800/70 text-blue-500 dark:text-blue-300"
              title={`Limpar seleção de ${pluralLabel.toLowerCase()}`}
            >
              <X size={11} />
            </span>
          )}
          <ChevronDown
            size={12}
            className={`transition-transform duration-150 ${isOpen ? 'rotate-180' : ''} ${
              isHighlightActive ? 'text-blue-500 dark:text-blue-300' : 'text-slate-400'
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
            {/* Header */}
            <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {headerTitle} (Múltipla Seleção)
                </span>
                {isHighlightActive && (
                  <button
                    type="button"
                    onClick={() => handleClear()}
                    className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    {resetValues ? 'Repor' : `Limpar (${selectedValues.length})`}
                  </button>
                )}
              </div>

              {normalizedOptions.length > 6 && (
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
                    placeholder={searchPlaceholder}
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
                  {emptyOptionsText}
                </div>
              ) : (
                filteredOptions.map(opt => {
                  const isChecked = selectedSet.has(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isChecked}
                      onClick={() => toggleOption(opt.value)}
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
                        <span className="truncate">{opt.label}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-2.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between gap-2 text-[10.5px]">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {selectedValues.length === 0
                  ? allLabel
                  : isAllExplicitlySelected
                  ? allSelectedLabel
                  : `${selectedValues.length} selecionado${selectedValues.length === 1 ? '' : 's'}`}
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

export default MultiSelectFilterDropdown;

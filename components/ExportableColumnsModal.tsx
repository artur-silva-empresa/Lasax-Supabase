import React from 'react';
import { createPortal } from 'react-dom';
import { TableProperties, X } from 'lucide-react';
import { Order } from '../types';
import ExportableColumns from './ExportableColumns';

interface ExportableColumnsModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  pageKey: string;
  pageLabel: string;
  onConfigSaved?: (selectedKeys: string[], savedPageKey: string) => void;
  customExportFn?: (selectedKeys: string[]) => void | boolean | Promise<void | boolean>;
}

const ExportableColumnsModal: React.FC<ExportableColumnsModalProps> = ({
  isOpen,
  onClose,
  orders,
  pageKey,
  pageLabel,
  onConfigSaved,
  customExportFn,
}) => {
  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full max-w-5xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 rounded-xl border border-green-200/70 dark:border-green-800/60 shrink-0">
              <TableProperties size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-800 dark:text-white truncate">
                  Tabelas Editáveis
                </h2>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                  {pageLabel}
                </span>
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                Configuração independente de colunas disponíveis e ordem de exportação para esta página
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            title="Fechar (Esc)"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <ExportableColumns
            orders={orders}
            pageKey={pageKey}
            pageLabel={pageLabel}
            showPageSelector={false}
            compact={true}
            onConfigSaved={onConfigSaved}
            customExportFn={customExportFn}
          />
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ExportableColumnsModal;

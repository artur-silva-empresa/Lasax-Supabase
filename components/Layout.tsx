
import React from 'react';
import { 
  LayoutDashboard, 
  Package, 
  Clock, 
  Settings, 
  Upload, 
  Bell, 
  User as UserIcon, 
  Menu, 
  X,
  LogOut,
  Layers,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Target,
  Zap,
  Search,
  MessageSquare,
  PanelLeftClose,
  Maximize,
  Minimize,
  Boxes,
  Trash2,
  RotateCcw,
  FileSpreadsheet,
  Download,
  FolderOutput
} from 'lucide-react';
import { User, Order } from '../types';
import { SECTORS } from '../constants';
import { PWAInstallButton } from './PWAInstallButton';
import { filterOutArchivedOrders } from '../utils/orderArchiveUtils';
import {
  loadDismissedNotificationMap,
  dismissNotifications,
  clearDismissedNotifications,
  isNotificationDismissed,
  buildOrderAlertSignature,
  DISMISSED_NOTIFICATIONS_EVENT,
} from '../utils/notificationDismissUtils';
import {
  ExportedExcelRecord,
  MAX_EXPORT_HISTORY,
  EXCEL_EXPORT_HISTORY_EVENT,
  loadExportHistoryEntries,
  deleteExportHistoryEntry,
  clearExportHistoryEntries,
  downloadExportHistoryEntry,
  saveAsExportHistoryEntry,
} from '../utils/excelExportHistory';
import ExcelPreviewModal from './ExcelPreviewModal';

interface LayoutProps {
  children: React.ReactNode;
  activeView: string;
  setActiveView: (view: string) => void;
  onImportClick: () => void;
  alertCount: number;
  user: User | null;
  onLogout: () => void;
  orders: Order[];
  onViewDetails: (order: Order) => void;
  globalSearchTerm?: string;
  onGlobalSearch?: (term: string) => void;
}

const Layout: React.FC<LayoutProps> = ({ children, activeView, setActiveView, onImportClick, alertCount, user, onLogout, orders, onViewDetails, globalSearchTerm, onGlobalSearch }) => {
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(window.innerWidth > 1024);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);
  const [isSectorsOpen, setIsSectorsOpen] = React.useState(false);
  const [isConfigOpen, setIsConfigOpen] = React.useState(false);
  const [isProductionOpen, setIsProductionOpen] = React.useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = React.useState(false);
  const [isExportsOpen, setIsExportsOpen] = React.useState(false);
  const [recentExports, setRecentExports] = React.useState<ExportedExcelRecord[]>([]);
  const [previewExcelRecord, setPreviewExcelRecord] = React.useState<ExportedExcelRecord | null>(null);
  const [dismissedNotifMap, setDismissedNotifMap] = React.useState<Record<string, string>>(() =>
    loadDismissedNotificationMap()
  );

  React.useEffect(() => {
    const syncDismissed = () => setDismissedNotifMap(loadDismissedNotificationMap());
    window.addEventListener(DISMISSED_NOTIFICATIONS_EVENT, syncDismissed);
    window.addEventListener('storage', syncDismissed);
    return () => {
      window.removeEventListener(DISMISSED_NOTIFICATIONS_EVENT, syncDismissed);
      window.removeEventListener('storage', syncDismissed);
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    const refreshExports = () => {
      loadExportHistoryEntries().then((items) => {
        if (active) setRecentExports(items);
      });
    };
    refreshExports();
    window.addEventListener(EXCEL_EXPORT_HISTORY_EVENT, refreshExports);
    return () => {
      active = false;
      window.removeEventListener(EXCEL_EXPORT_HISTORY_EVENT, refreshExports);
    };
  }, []);

  const { visibleNotifications, dismissedNotificationsCount } = React.useMemo(() => {
    let currentSectorId: string | null = null;
    if (activeView && activeView.startsWith('sector-')) {
      currentSectorId = activeView.replace('sector-', '');
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const activePool = filterOutArchivedOrders(orders);
    const docsMap = new Map<
      string,
      {
        mainOrder: Order;
        count: number;
        isLate: boolean;
        obsSectors: Set<string>;
        docOrders: Order[];
      }
    >();

    for (const order of activePool) {
      const hasObs =
        order.sectorObservations &&
        Object.values(order.sectorObservations).some(v => typeof v === 'string' && v.trim() !== '');

      let dateToCheck = order.requestedDate;
      if (currentSectorId) {
        switch (currentSectorId) {
          case 'tecelagem': dateToCheck = order.dataTec; break;
          case 'felpo_cru': dateToCheck = order.felpoCruDate; break;
          case 'tinturaria': dateToCheck = order.tinturariaDate; break;
          case 'confeccao': dateToCheck = order.confDate; break;
          case 'embalagem': dateToCheck = order.armExpDate; break;
          case 'expedicao': dateToCheck = order.armExpDate; break;
        }
      }

      const isLate = Boolean(dateToCheck && dateToCheck < today && order.qtyOpen > 0);
      if (!hasObs && !isLate) continue;

      const docKey = order.docNr || order.id;
      let group = docsMap.get(docKey);
      if (!group) {
        group = {
          mainOrder: order,
          count: 0,
          isLate: false,
          obsSectors: new Set<string>(),
          docOrders: [],
        };
        docsMap.set(docKey, group);
      }

      group.count++;
      group.docOrders.push(order);
      if (isLate) group.isLate = true;

      Object.entries(order.sectorObservations || {}).forEach(([id, v]) => {
        if (typeof v === 'string' && v.trim() !== '') {
          group!.obsSectors.add(SECTORS.find(s => s.id === id)?.name || id);
        }
      });
    }

    const visible: Array<{
      mainOrder: Order;
      count: number;
      isLate: boolean;
      obsSectors: Set<string>;
      signature: string;
    }> = [];
    let dismissedCount = 0;

    docsMap.forEach(group => {
      const signature = buildOrderAlertSignature(group.docOrders, currentSectorId);
      if (isNotificationDismissed(group.mainOrder.docNr || group.mainOrder.id, signature, dismissedNotifMap)) {
        dismissedCount++;
      } else {
        visible.push({
          mainOrder: group.mainOrder,
          count: group.count,
          isLate: group.isLate,
          obsSectors: group.obsSectors,
          signature,
        });
      }
    });

    return {
      visibleNotifications: visible,
      dismissedNotificationsCount: dismissedCount,
    };
  }, [orders, activeView, dismissedNotifMap]);

  // Controlo de visibilidade do menu móvel (auto-hide ao fazer scroll vertical para baixo, reaparece ao voltar ao topo)
  const [isMobileNavVisible, setIsMobileNavVisible] = React.useState(true);
  const isMobileNavVisibleRef = React.useRef(true);
  const navCooldownRef = React.useRef(0);
  const overlayOpenRef = React.useRef(false);

  const updateMobileNavVisible = React.useCallback((next: boolean) => {
    if (isMobileNavVisibleRef.current === next) return;
    isMobileNavVisibleRef.current = next;
    navCooldownRef.current = Date.now();
    setIsMobileNavVisible(next);
  }, []);

  // Deteta se o dispositivo está em landscape com altura compacta (smartphone em landscape) ou ecrã compacto (< 768px)
  const [isCompactLandscape, setIsCompactLandscape] = React.useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      (window.innerHeight <= 560 && window.innerWidth > window.innerHeight) ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(orientation: landscape) and (max-height: 560px)').matches)
    );
  });

  const [isCompactViewport, setIsCompactViewport] = React.useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.innerWidth < 768 ||
      window.innerHeight <= 560 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(orientation: landscape) and (max-height: 560px)').matches)
    );
  });

  React.useEffect(() => {
    const hasOverlayOpen = isNotificationsOpen || isExportsOpen || isMobileMenuOpen;
    overlayOpenRef.current = hasOverlayOpen;
    if (hasOverlayOpen) {
      updateMobileNavVisible(true);
    }
  }, [isNotificationsOpen, isExportsOpen, isMobileMenuOpen, updateMobileNavVisible]);

  React.useEffect(() => {
    const handleOrientationOrResize = () => {
      const isLandscape = window.innerWidth > window.innerHeight;
      const isShort = window.innerHeight <= 560;
      const mediaMatch = typeof window.matchMedia === 'function' 
        ? window.matchMedia('(orientation: landscape) and (max-height: 560px)').matches 
        : false;
      const isLandscapeMobile = (isLandscape && isShort) || mediaMatch;
      const compactViewport = window.innerWidth < 768 || isShort || mediaMatch;
      setIsCompactLandscape(isLandscapeMobile);
      setIsCompactViewport(compactViewport);
      // Sempre que se altera orientação ou tamanho, assegura menu visível inicialmente
      updateMobileNavVisible(true);
    };

    window.addEventListener('resize', handleOrientationOrResize);
    window.addEventListener('orientationchange', handleOrientationOrResize);
    return () => {
      window.removeEventListener('resize', handleOrientationOrResize);
      window.removeEventListener('orientationchange', handleOrientationOrResize);
    };
  }, [updateMobileNavVisible]);

  const isAutoCollapseActive = React.useCallback(() => {
    // Modo móvel vertical (< 768px) ou smartphone em landscape (altura <= 560px)
    return (
      window.innerWidth < 768 ||
      window.innerHeight <= 560 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(orientation: landscape) and (max-height: 560px)').matches)
    );
  }, []);

  React.useEffect(() => {
    // Sempre visível ao mudar de ecrã/vista
    updateMobileNavVisible(true);
  }, [activeView, updateMobileNavVisible]);

  React.useEffect(() => {
    const lastScrollByElement = new WeakMap<EventTarget, number>();
    const deltaByElement = new WeakMap<EventTarget, number>();
    const NAV_TOGGLE_COOLDOWN_MS = 450;
    const MIN_SCROLLABLE_OVERFLOW_PX = 140;
    const SCROLL_DIRECTION_THRESHOLD_PX = 28;
    const HIDE_MIN_SCROLL_TOP_PX = 64;
    const TOP_SNAP_THRESHOLD_PX = 12;

    const handleNativeScroll = (e: Event) => {
      if (!isAutoCollapseActive() || overlayOpenRef.current) return;
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.scrollTop !== 'number') return;

      // Contentores geridos por useMobileHeader já emitem app-scroll de forma estabilizada
      if (target.getAttribute?.('data-mobile-scroll') === 'true') {
        return;
      }

      // Ignorar scroll dentro da barra lateral móvel/desktop ou modais
      if (target.closest && (target.closest('aside') || target.closest('[role="dialog"]'))) {
        return;
      }

      // Ignorar contentores que não têm scroll vertical suficiente para ocultar barras sem efeito elástico
      if (target.scrollHeight - target.clientHeight < MIN_SCROLLABLE_OVERFLOW_PX) {
        return;
      }

      const currentScrollY = Math.max(0, target.scrollTop);
      const prevScrollY = lastScrollByElement.get(target) ?? currentScrollY;
      const delta = currentScrollY - prevScrollY;
      lastScrollByElement.set(target, currentScrollY);

      if (delta === 0) return;

      if (Date.now() - navCooldownRef.current < NAV_TOGGLE_COOLDOWN_MS) {
        deltaByElement.set(target, 0);
        return;
      }

      // Ignorar ressalto (overscroll) no fundo da lista
      if (delta < 0 && currentScrollY + target.clientHeight >= target.scrollHeight - 8) {
        deltaByElement.set(target, 0);
        return;
      }

      const prevAcc = deltaByElement.get(target) ?? 0;
      const nextAcc = (delta > 0 && prevAcc < 0) || (delta < 0 && prevAcc > 0) ? delta : prevAcc + delta;
      deltaByElement.set(target, nextAcc);

      if (currentScrollY <= TOP_SNAP_THRESHOLD_PX) {
        deltaByElement.set(target, 0);
        updateMobileNavVisible(true);
      } else if (delta > 0 && currentScrollY > HIDE_MIN_SCROLL_TOP_PX && nextAcc > SCROLL_DIRECTION_THRESHOLD_PX) {
        updateMobileNavVisible(false);
      } else if (delta < 0 && nextAcc < -SCROLL_DIRECTION_THRESHOLD_PX) {
        updateMobileNavVisible(true);
      }
    };

    const handleCustomScroll = (e: Event) => {
      if (!isAutoCollapseActive()) return;
      const customEvent = e as CustomEvent<{
        scrollTop?: number;
        isAtTop?: boolean;
        isScrollingDown?: boolean;
        forceShow?: boolean;
      }>;
      const { scrollTop, isAtTop, isScrollingDown, forceShow } = customEvent.detail || {};

      if (forceShow || overlayOpenRef.current) {
        updateMobileNavVisible(true);
        return;
      }

      if (Date.now() - navCooldownRef.current < NAV_TOGGLE_COOLDOWN_MS) {
        return;
      }

      if (typeof scrollTop === 'number') {
        if (isAtTop || scrollTop <= TOP_SNAP_THRESHOLD_PX) {
          updateMobileNavVisible(true);
        } else if (isScrollingDown && scrollTop > HIDE_MIN_SCROLL_TOP_PX) {
          updateMobileNavVisible(false);
        } else if (!isScrollingDown) {
          updateMobileNavVisible(true);
        }
      }
    };

    document.addEventListener('scroll', handleNativeScroll, { capture: true, passive: true });
    window.addEventListener('app-scroll', handleCustomScroll);
    return () => {
      document.removeEventListener('scroll', handleNativeScroll, { capture: true });
      window.removeEventListener('app-scroll', handleCustomScroll);
    };
  }, [isAutoCollapseActive, updateMobileNavVisible]);

  // Estados e lógica de Ecrã Inteiro (Fullscreen)
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const [isFullscreenSupported, setIsFullscreenSupported] = React.useState(true);

  React.useEffect(() => {
    const checkSupport = () => {
      const docEl = document.documentElement as any;
      const supported = !!(
        document.fullscreenEnabled ||
        docEl.requestFullscreen ||
        docEl.webkitRequestFullscreen ||
        docEl.msRequestFullscreen
      );
      setIsFullscreenSupported(supported);
    };

    checkSupport();

    const handleFullscreenChange = () => {
      setIsFullscreen(
        !!(
          document.fullscreenElement ||
          (document as any).webkitFullscreenElement ||
          (document as any).mozFullScreenElement ||
          (document as any).msFullscreenElement
        )
      );
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && !(document as any).webkitFullscreenElement) {
        const docEl = document.documentElement as any;
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen();
        } else if (docEl.webkitRequestFullscreen) {
          await docEl.webkitRequestFullscreen();
        } else if (docEl.msRequestFullscreen) {
          await docEl.msRequestFullscreen();
        }
      } else {
        const doc = document as any;
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else if (doc.msExitFullscreen) {
          await doc.msExitFullscreen();
        }
      }
    } catch (err) {
      console.warn("Fullscreen toggle non-critical error:", err);
    }
  };

  const GLOBAL_SEARCH_DEBOUNCE_MS = 650;
  const [localSearchTerm, setLocalSearchTerm] = React.useState(globalSearchTerm || '');
  const searchTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDispatchedSearchRef = React.useRef<string>(globalSearchTerm || '');
  const prevGlobalSearchPropRef = React.useRef<string>(globalSearchTerm || '');
  const onGlobalSearchRef = React.useRef(onGlobalSearch);
  onGlobalSearchRef.current = onGlobalSearch;

  const clearSearchTimer = React.useCallback(() => {
    if (searchTimerRef.current !== null) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    const incoming = globalSearchTerm || '';
    const prevProp = prevGlobalSearchPropRef.current;
    prevGlobalSearchPropRef.current = incoming;

    if (incoming !== prevProp && incoming !== lastDispatchedSearchRef.current) {
      clearSearchTimer();
      lastDispatchedSearchRef.current = incoming;
      setLocalSearchTerm(incoming);
    }
  }, [globalSearchTerm, clearSearchTimer]);

  React.useEffect(() => {
    return () => clearSearchTimer();
  }, [clearSearchTimer]);

  const handleGlobalSearchInputChange = (val: string) => {
    setLocalSearchTerm(val);
    clearSearchTimer();
    searchTimerRef.current = setTimeout(() => {
      searchTimerRef.current = null;
      lastDispatchedSearchRef.current = val;
      if (onGlobalSearchRef.current) {
        onGlobalSearchRef.current(val);
      }
    }, GLOBAL_SEARCH_DEBOUNCE_MS);
  };

  const flushGlobalSearch = React.useCallback((overrideVal?: string) => {
    const val = overrideVal !== undefined ? overrideVal : localSearchTerm;
    clearSearchTimer();
    if (val !== lastDispatchedSearchRef.current && onGlobalSearchRef.current) {
      lastDispatchedSearchRef.current = val;
      onGlobalSearchRef.current(val);
    }
  }, [localSearchTerm, clearSearchTimer]);

  const getViewOrderIndex = (view: string): number => {
    if (view === 'dashboard') return 0;
    if (view === 'orders') return 1;
    if (view === 'order-details') return 1.5;
    if (view === 'order-position') return 2;
    if (view === 'timeline') return 3;
    if (view.startsWith('sector-')) {
      const sId = view.replace('sector-', '');
      const idx = SECTORS.findIndex(s => s.id === sId);
      return 4 + (idx >= 0 ? idx * 0.1 : 0);
    }
    if (view === 'bottleneck') return 5;
    if (view === 'production-capacity') return 6;
    if (view === 'stop-reasons') return 7;
    if (view.startsWith('config')) return 8;
    return 9;
  };

  const viewTransitionKey = activeView.startsWith('config') ? 'config' : activeView;
  const prevViewKeyRef = React.useRef(viewTransitionKey);
  const slideDirection = React.useMemo<'forward' | 'backward'>(() => {
    const prevKey = prevViewKeyRef.current;
    if (prevKey === viewTransitionKey) return 'forward';
    const prevIdx = getViewOrderIndex(prevKey);
    const nextIdx = getViewOrderIndex(viewTransitionKey);
    return nextIdx >= prevIdx ? 'forward' : 'backward';
  }, [viewTransitionKey]);

  React.useEffect(() => {
    prevViewKeyRef.current = viewTransitionKey;
  }, [viewTransitionKey]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        // Focus the visible search input (desktop or mobile)
        const inputs = document.querySelectorAll<HTMLInputElement>('input[placeholder="Pesquisar Encomenda ou Artigo..."]');
        for (const input of inputs) {
          if (input.offsetParent !== null) { // visible
            input.focus();
            break;
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Itens dinâmicos baseados em permissões
  const menuItems = React.useMemo(() => {
    const items = [];
    if (user?.permissions?.dashboard !== 'none') {
        items.push({ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard });
    }
    if (user?.permissions?.orders !== 'none') {
        items.push({ id: 'orders', label: 'Encomendas', icon: Package });
    }
    const orderPosPerm = user?.permissions?.orderPosition ?? user?.permissions?.orders;
    if (orderPosPerm && orderPosPerm !== 'none') {
        items.push({ id: 'order-position', label: 'Posição Encomendas', icon: Boxes });
    }
    if (user?.permissions?.timeline !== 'none') {
        items.push({ id: 'timeline', label: 'Timeline', icon: Clock });
    }
    return items;
  }, [user]);

  const visibleSectors = React.useMemo(() => {
    const sectors = user?.permissions?.sectors || {};
    return SECTORS.filter(s => sectors[s.id] && sectors[s.id] !== 'none');
  }, [user]);

  const hasConfigAccess = user?.permissions?.config !== 'none' || user?.permissions?.stopReasons !== 'none';

  const handleSectorClick = (sectorId: string) => {
    setActiveView(`sector-${sectorId}`);
  };

  return (
    <div className="flex h-screen h-[100dvh] bg-slate-50 dark:bg-slate-950 overflow-hidden flex-col md:flex-row w-full transition-colors duration-300">
      {/* Desktop Sidebar */}
      <aside className={`hidden md:flex ${isSidebarOpen ? 'w-56' : 'w-16'} bg-slate-900 dark:bg-slate-900 text-white transition-[transform,margin,width] duration-200 ease-out flex-col z-50 shrink-0 ${
        isCompactLandscape && !isMobileNavVisible
          ? `-translate-x-full ${isSidebarOpen ? '-ml-56' : '-ml-16'} pointer-events-none`
          : 'translate-x-0 ml-0'
      }`}>
        <div className="py-3 px-3.5 flex items-center gap-2.5">
          <img src={`${import.meta.env.BASE_URL}icons/icone.png`} alt="Prod. Lasa" className="w-6 h-6 shrink-0 object-contain" />
          {isSidebarOpen && (
            <div className="flex items-center gap-2 animate-in fade-in duration-300">
                <span className="font-bold text-sm tracking-tight overflow-hidden whitespace-nowrap">Prod. Lasa</span>
            </div>
          )}
        </div>

        <nav className={`flex-1 mt-2 scrollbar-hide ${isSidebarOpen ? 'overflow-y-auto' : 'overflow-visible z-50'}`}>
          <ul className="space-y-0.5 px-2">
            {menuItems.map((item) => (
              <li key={item.id} className="relative group">
                <button
                  onClick={() => setActiveView(item.id)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                    activeView === item.id || (item.id === 'orders' && activeView === 'order-details')
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-900/20 font-semibold' 
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <item.icon size={16} />
                  {isSidebarOpen && <span className="font-medium whitespace-nowrap">{item.label}</span>}
                </button>
                {!isSidebarOpen && (
                  <div className="absolute left-full top-0 pl-2 z-50 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity whitespace-nowrap">
                    <div className="px-2.5 py-1 bg-slate-800 text-white text-xs rounded-md shadow-xl border border-slate-700">
                      {item.label}
                    </div>
                  </div>
                )}
              </li>
            ))}

            {/* Sectores Dropdown */}
            {visibleSectors.length > 0 && (
            <li className="relative group">
              <button
                onClick={() => setIsSectorsOpen(!isSectorsOpen)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                  activeView.startsWith('sector-')
                    ? 'text-white bg-slate-800 font-semibold' 
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Layers size={16} />
                  {isSidebarOpen && <span className="font-medium whitespace-nowrap">Sectores</span>}
                </div>
                {isSidebarOpen && (
                  isSectorsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />
                )}
              </button>

              {!isSidebarOpen && (
                <div className="absolute left-full top-0 pl-2 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity z-50">
                  <div className="w-44 bg-slate-800 rounded-md shadow-xl border border-slate-700 py-1.5">
                    <h3 className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Sectores</h3>
                    <ul>
                      {visibleSectors.map((sector) => {
                      const SectorIcon = sector.icon;
                      const isActive = activeView === `sector-${sector.id}`;
                      return (
                        <li key={sector.id} className="px-1.5">
                          <button
                            onClick={() => handleSectorClick(sector.id)}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              isActive
                                ? 'text-blue-400 bg-slate-700 font-bold' 
                                : 'text-slate-300 hover:text-white hover:bg-slate-700'
                            }`}
                          >
                            <SectorIcon size={13} />
                            <span>{sector.name}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                 </div>
                </div>
              )}

              {/* Submenu Sectores */}
              {isSectorsOpen && isSidebarOpen && (
                <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-slate-700/60 pl-1.5 animate-in slide-in-from-top-1 duration-150">
                  {visibleSectors.map((sector) => {
                    const SectorIcon = sector.icon;
                    const isActive = activeView === `sector-${sector.id}`;
                    return (
                      <li key={sector.id}>
                        <button
                          onClick={() => handleSectorClick(sector.id)}
                          className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                            isActive
                              ? 'text-blue-400 bg-slate-800/50 font-bold' 
                              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                          }`}
                        >
                          <SectorIcon size={13} />
                          <span>{sector.name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
            )}

            {/* Controlo de Produção - Admin only */}
            {user?.role === 'admin' && (
              <li className="relative group">
                <button
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                    activeView === 'bottleneck' || activeView === 'production-capacity'
                      ? 'text-white bg-slate-800 font-semibold'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                  onClick={() => setIsProductionOpen(!isProductionOpen)}
                >
                  <div className="flex items-center gap-2.5">
                    <Target size={16} />
                    {isSidebarOpen && <span className="font-medium whitespace-nowrap">Controlo Produção</span>}
                  </div>
                  {isSidebarOpen && (isProductionOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
                </button>

                {!isSidebarOpen && (
                  <div className="absolute left-full top-0 pl-2 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity z-50">
                    <div className="w-48 bg-slate-800 rounded-md shadow-xl border border-slate-700 py-1.5">
                      <h3 className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Controlo Produção</h3>
                      <ul>
                        <li className="px-1.5">
                        <button
                          onClick={() => setActiveView('bottleneck')}
                          className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                            activeView === 'bottleneck'
                              ? 'text-blue-400 bg-slate-700 font-bold'
                              : 'text-slate-300 hover:text-white hover:bg-slate-700'
                          }`}
                        >
                          <Target size={13} />
                          <span>Análise de Gargalos</span>
                        </button>
                      </li>
                      <li className="px-1.5">
                        <button
                          onClick={() => setActiveView('production-capacity')}
                          className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                            activeView === 'production-capacity'
                              ? 'text-blue-400 bg-slate-700 font-bold'
                              : 'text-slate-300 hover:text-white hover:bg-slate-700'
                          }`}
                        >
                          <Zap size={13} />
                          <span>Capacidades</span>
                        </button>
                        </li>
                      </ul>
                    </div>
                  </div>
                )}

                {isProductionOpen && isSidebarOpen && (
                  <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-slate-700/60 pl-1.5 animate-in slide-in-from-top-1 duration-150">
                    <li>
                      <button
                        onClick={() => setActiveView('bottleneck')}
                        className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                          activeView === 'bottleneck'
                            ? 'text-blue-400 bg-slate-800/50 font-bold'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                        }`}
                      >
                        <Target size={13} />
                        <span>Análise de Gargalos</span>
                      </button>
                    </li>
                    <li>
                      <button
                        onClick={() => setActiveView('production-capacity')}
                        className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                          activeView === 'production-capacity'
                            ? 'text-blue-400 bg-slate-800/50 font-bold'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                        }`}
                      >
                        <Zap size={13} />
                        <span>Capacidades</span>
                      </button>
                    </li>
                  </ul>
                )}
              </li>
            )}

            {/* Configurações Dropdown */}
            {hasConfigAccess && (
              <li className="relative group">
                 <button
                  onClick={() => setIsConfigOpen(!isConfigOpen)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                    activeView.startsWith('config') || activeView === 'stop-reasons'
                      ? 'text-white bg-slate-800 font-semibold' 
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Settings size={16} />
                    {isSidebarOpen && <span className="font-medium whitespace-nowrap">Configurações</span>}
                  </div>
                  {isSidebarOpen && (
                    isConfigOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />
                  )}
                </button>

                {!isSidebarOpen && (
                  <div className="absolute left-full top-0 pl-2 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity z-50">
                    <div className="w-48 bg-slate-800 rounded-md shadow-xl border border-slate-700 py-1.5">
                      <h3 className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Configurações</h3>
                      <ul>
                        {user?.permissions?.config !== 'none' && (
                        <>
                          <li className="px-1.5">
                            <button
                              onClick={() => setActiveView('config')}
                              className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                                activeView === 'config' || activeView === 'config-general'
                                  ? 'text-blue-400 bg-slate-700 font-bold'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
                              }`}
                            >
                              <Settings size={13} />
                              <span>Geral</span>
                            </button>
                          </li>
                          <li className="px-1.5">
                            <button
                              onClick={() => setActiveView('config-notifications')}
                              className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                                activeView === 'config-notifications'
                                  ? 'text-blue-400 bg-slate-700 font-bold'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
                              }`}
                            >
                              <Bell size={13} />
                              <span>Notificações</span>
                            </button>
                          </li>
                          <li className="px-1.5">
                            <button
                              onClick={() => setActiveView('config-users')}
                              className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                                activeView === 'config-users'
                                  ? 'text-blue-400 bg-slate-700 font-bold'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
                              }`}
                            >
                              <UserIcon size={13} />
                              <span>Utilizadores</span>
                            </button>
                          </li>
                          <li className="px-1.5">
                            <button
                              onClick={() => setActiveView('config-stop-reasons')}
                              className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                                activeView === 'config-stop-reasons'
                                  ? 'text-blue-400 bg-slate-700 font-bold'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
                              }`}
                            >
                              <AlertTriangle size={13} />
                              <span>Motivos de Paragem</span>
                            </button>
                          </li>
                          <li className="px-1.5">
                            <button
                              onClick={() => setActiveView('config-export-columns')}
                              className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                                activeView === 'config-export-columns'
                                  ? 'text-blue-400 bg-slate-700 font-bold'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
                              }`}
                            >
                              <Layers size={13} />
                              <span>Tabelas Editáveis</span>
                            </button>
                          </li>
                          <li className="px-1.5 pt-1 border-t border-slate-700/60 mt-1">
                            <PWAInstallButton variant="menu-item" />
                          </li>
                        </>
                      )}
                      </ul>
                    </div>
                  </div>
                )}

                {/* Submenu Configurações */}
                {isConfigOpen && isSidebarOpen && (
                  <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-slate-700/60 pl-1.5 animate-in slide-in-from-top-1 duration-150">
                    {user?.permissions?.config !== 'none' && (
                      <>
                        <li>
                          <button
                            onClick={() => setActiveView('config')}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config' || activeView === 'config-general'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <Settings size={13} />
                            <span>Geral</span>
                          </button>
                        </li>
                        <li>
                          <button
                            onClick={() => setActiveView('config-notifications')}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config-notifications'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <Bell size={13} />
                            <span>Notificações</span>
                          </button>
                        </li>
                        <li>
                          <button
                            onClick={() => setActiveView('config-users')}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config-users'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <UserIcon size={13} />
                            <span>Utilizadores</span>
                          </button>
                        </li>
                        <li>
                          <button
                            onClick={() => setActiveView('config-stop-reasons')}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config-stop-reasons'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <AlertTriangle size={13} />
                            <span>Motivos de Paragem</span>
                          </button>
                        </li>
                        <li>
                          <button
                            onClick={() => setActiveView('config-export-columns')}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config-export-columns'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <Layers size={13} />
                            <span>Tabelas Editáveis</span>
                          </button>
                        </li>
                        <li className="pt-1 border-t border-slate-700/60 mt-1">
                          <PWAInstallButton variant="menu-item" />
                        </li>
                      </>
                    )}
                  </ul>
                )}
              </li>
            )}
          </ul>
        </nav>

        {user?.role === 'admin' && (
        <div className="p-2.5 border-t border-slate-800 space-y-1.5">
           {/* Botão de Importar */}
          <button
            onClick={onImportClick}
            className={`w-full flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors shadow-2xs text-xs font-semibold`}
          >
            <Upload size={14} />
            {isSidebarOpen && <span>Importar</span>}
          </button>
        </div>
        )}
      </aside>

      {/* Main Content Container */}
      <div className="flex-1 flex flex-col min-w-0 relative h-full">
        <header className={`h-10 md:h-12 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-3 md:px-5 shrink-0 z-40 transition-[transform,margin-bottom] duration-200 ease-out ${
          !isMobileNavVisible 
            ? isCompactLandscape
              ? '-translate-y-full -mb-10 md:-mb-12 pointer-events-none'
              : '-translate-y-full md:translate-y-0 -mb-10 md:mb-0 pointer-events-none md:pointer-events-auto' 
            : 'translate-y-0'
        }`}>
          <div className="flex items-center gap-2">
            {/* Hamburger menu / Sidebar toggler */}
            <button 
              onClick={() => {
                setIsMobileMenuOpen(!isMobileMenuOpen);
              }}
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md text-slate-500 dark:text-slate-400 md:hidden"
            >
              <Menu size={16} />
            </button>
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="hidden md:p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md text-slate-500 dark:text-slate-400 md:block transition-colors"
              title={isSidebarOpen ? "Recolher menu lateral" : "Expandir menu lateral"}
            >
              {isSidebarOpen ? <PanelLeftClose size={16} /> : <Menu size={16} />}
            </button>
            <img src={`${import.meta.env.BASE_URL}icons/icone.png`} alt="Prod. Lasa" className="md:hidden w-6 h-6 object-contain" />
            
            <div className="md:hidden flex items-center gap-1.5">
                <h1 className="font-bold text-slate-800 dark:text-slate-100 text-xs">Prod. Lasa</h1>
            </div>
          </div>

          {/* Global Search Bar */}
          <div className="flex-1 max-w-xl mx-3 hidden md:flex items-center gap-3">
            <div className="relative flex-1 group">
                <Search size={14} className={`absolute left-2.5 top-1/2 -translate-y-1/2 transition-colors ${
                  localSearchTerm.trim() !== ''
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-400 dark:text-slate-500 group-focus-within:text-blue-500'
                }`} />
                <input
                type="text"
                placeholder="Pesquisar Encomenda ou Artigo..."
                value={localSearchTerm}
                onChange={(e) => handleGlobalSearchInputChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') flushGlobalSearch();
                }}
                onBlur={() => flushGlobalSearch()}
                className={`w-full rounded-lg py-1 pl-8 pr-8 text-xs outline-none transition-all ${
                  localSearchTerm.trim() !== ''
                    ? 'bg-amber-50 dark:bg-amber-950/45 border border-amber-400 dark:border-amber-500/80 ring-2 ring-amber-400/35 text-amber-950 dark:text-amber-100 font-semibold placeholder:text-amber-700/60'
                    : 'bg-slate-100 dark:bg-slate-800 border border-transparent focus:ring-1 focus:ring-blue-500 text-slate-700 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500'
                }`}
                />
                {localSearchTerm && (
                  <button
                    onClick={() => {
                      clearSearchTimer();
                      lastDispatchedSearchRef.current = '';
                      setLocalSearchTerm('');
                      if (onGlobalSearchRef.current) onGlobalSearchRef.current('');
                    }}
                    className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${
                      localSearchTerm.trim() !== ''
                        ? 'text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-200'
                        : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                    }`}
                    title="Limpar pesquisa global"
                  >
                    <X size={13} />
                  </button>
                )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 md:gap-2.5 relative">
            <button
              onClick={() => {
                setIsExportsOpen(!isExportsOpen);
                setIsNotificationsOpen(false);
              }}
              className={`relative p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer ${
                isExportsOpen
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              title={`Últimos ${MAX_EXPORT_HISTORY} ficheiros Excel exportados`}
            >
              <FileSpreadsheet size={16} />
              {recentExports.length > 0 && (
                <span className="absolute -top-1 -right-1.5 min-w-[16px] h-[16px] px-1 bg-emerald-600 text-white text-[9px] font-bold flex items-center justify-center rounded-full border border-white dark:border-slate-900 leading-none shadow-xs">
                  {recentExports.length}
                </span>
              )}
            </button>

            {/* Recent Excel Exports Dropdown */}
            {isExportsOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsExportsOpen(false)}
                />
                <div className="absolute top-full right-0 mt-2 w-80 md:w-[420px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-xs uppercase tracking-widest text-slate-500 dark:text-slate-400">
                        Últimos Excel
                      </h3>
                      <span className="bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 text-[10px] font-black px-2 py-0.5 rounded-full">
                        {recentExports.length}/{MAX_EXPORT_HISTORY}
                      </span>
                    </div>
                    {recentExports.length > 0 && (
                      <button
                        type="button"
                        onClick={() => clearExportHistoryEntries()}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer"
                        title="Limpar lista de ficheiros exportados"
                      >
                        <Trash2 size={11} />
                        <span>Limpar</span>
                      </button>
                    )}
                  </div>

                  <div className="max-h-[400px] overflow-y-auto overflow-x-hidden py-1">
                    {recentExports.map((entry) => {
                      const sizeLabel =
                        entry.sizeBytes < 1024 * 1024
                          ? `${Math.max(1, Math.round(entry.sizeBytes / 1024))} KB`
                          : `${(entry.sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
                      const sheetCount = entry.sheetNames?.length || 1;
                      return (
                        <div
                          key={entry.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setPreviewExcelRecord(entry);
                            setIsExportsOpen(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setPreviewExcelRecord(entry);
                              setIsExportsOpen(false);
                            }
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50/60 dark:hover:bg-slate-800/80 transition-colors border-b border-slate-100 dark:border-slate-800 last:border-0 group cursor-pointer flex items-center justify-between gap-2.5"
                          title="Clique para abrir este ficheiro Excel"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                              <FileSpreadsheet size={15} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 truncate transition-colors">
                                {entry.fileName}
                              </p>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {new Date(entry.exportedAt).toLocaleString('pt-PT')} • {sizeLabel} • {sheetCount} {sheetCount === 1 ? 'folha' : 'folhas'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                downloadExportHistoryEntry(entry);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer"
                              title="Transferir / Abrir no Microsoft Excel"
                            >
                              <Download size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                saveAsExportHistoryEntry(entry);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 transition-colors cursor-pointer"
                              title="Guardar como noutra pasta"
                            >
                              <FolderOutput size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteExportHistoryEntry(entry.id);
                              }}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/30 transition-colors cursor-pointer"
                              title="Remover da lista"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {recentExports.length === 0 && (
                      <div className="p-7 text-center">
                        <div className="w-11 h-11 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-2.5 text-slate-400">
                          <FileSpreadsheet size={18} />
                        </div>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                          Sem ficheiros Excel exportados.
                        </p>
                        <p className="text-[10.5px] text-slate-400 dark:text-slate-500 mt-1">
                          Os últimos {MAX_EXPORT_HISTORY} ficheiros exportados aparecerão aqui.
                        </p>
                      </div>
                    )}
                  </div>

                  {recentExports.length > 0 && (
                    <div className="px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[10px] text-slate-500 dark:text-slate-400">
                      Clique num ficheiro para abrir de imediato ou use <span className="font-semibold">Transferir</span> para abrir no Excel.
                    </div>
                  )}
                </div>
              </>
            )}

            {isFullscreenSupported && (
              <button
                onClick={toggleFullscreen}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md text-slate-500 dark:text-slate-400 transition-colors"
                title={isFullscreen ? "Sair do Ecrã Inteiro" : "Entrar em Ecrã Inteiro"}
              >
                {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
              </button>
            )}
            <button
              onClick={() => {
                setIsNotificationsOpen(!isNotificationsOpen);
                setIsExportsOpen(false);
              }}
              className={`relative p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors ${isNotificationsOpen ? 'bg-slate-100 dark:bg-slate-800 text-blue-600' : 'text-slate-500 dark:text-slate-400'}`}
              title={`${visibleNotifications.length} Notificações (Atrasos e Notas)`}
            >
              <Bell size={16} />
              {visibleNotifications.length > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[16px] h-[16px] px-1 bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center rounded-full border border-white dark:border-slate-900 leading-none shadow-xs">
                  {visibleNotifications.length}
                </span>
              )}
            </button>

            {/* Notifications Dropdown */}
            {isNotificationsOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsNotificationsOpen(false)}
                />
                <div className="absolute top-full right-0 mt-2 w-80 md:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-xs uppercase tracking-widest text-slate-500">Notificações</h3>
                      <span className="bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 text-[10px] font-black px-2 py-0.5 rounded-full">
                        {visibleNotifications.length} {visibleNotifications.length === 1 ? 'alerta' : 'alertas'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {dismissedNotificationsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setDismissedNotifMap(clearDismissedNotifications())}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          title="Restaurar notificações limpas"
                        >
                          <RotateCcw size={11} />
                          <span>Restaurar ({dismissedNotificationsCount})</span>
                        </button>
                      )}
                      {visibleNotifications.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDismissedNotifMap(
                              dismissNotifications(
                                visibleNotifications.map(n => ({
                                  docNr: n.mainOrder.docNr || n.mainOrder.id,
                                  signature: n.signature,
                                }))
                              )
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer"
                          title="Limpar todas as notificações atuais"
                        >
                          <Trash2 size={11} />
                          <span>Limpar tudo</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-[400px] overflow-y-auto overflow-x-hidden py-1">
                    {visibleNotifications.map(({ mainOrder, count, isLate, obsSectors, signature }) => {
                      const obsEntries = Array.from(obsSectors);
                      const docIdentifier = mainOrder.docNr || mainOrder.id;

                      const handleOpenOrder = () => {
                        if (onGlobalSearch) {
                          onGlobalSearch(mainOrder.docNr);
                          if (activeView !== 'dashboard') {
                            setActiveView('orders');
                          }
                        } else {
                          onViewDetails(mainOrder);
                        }
                        setIsNotificationsOpen(false);
                      };

                      return (
                        <div
                          key={docIdentifier}
                          role="button"
                          tabIndex={0}
                          onClick={handleOpenOrder}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleOpenOrder();
                            }
                          }}
                          className="w-full text-left p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors border-b border-slate-100 dark:border-slate-800 last:border-0 group cursor-pointer"
                        >
                          <div className="flex justify-between items-start gap-2 mb-1">
                            <span className="font-bold text-sm text-slate-800 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                              {mainOrder.clientName} {count > 1 && <span className="text-xs font-normal text-slate-400 ml-1">({count} linhas)</span>}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="text-[10px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                Doc: {mainOrder.docNr}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDismissedNotifMap(
                                    dismissNotifications([{ docNr: docIdentifier, signature }])
                                  );
                                }}
                                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/30 transition-colors cursor-pointer"
                                title="Limpar esta notificação"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 truncate">
                            {count > 1 ? 'Várias referências / cores' : `${mainOrder.reference} • ${mainOrder.colorDesc}`}
                          </p>

                          <div className="flex flex-col gap-1.5 mt-2">
                            {isLate && (
                              <div className="flex w-fit items-center gap-1.5 text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/20 px-2 py-1 rounded-md">
                                <AlertTriangle size={12} />
                                <span className="text-[10px] font-black uppercase tracking-tighter">Data Pedida Ultrapassada</span>
                              </div>
                            )}
                            {obsEntries.length > 0 && (
                              <div className="flex w-fit items-center gap-1.5 text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-2 py-1 rounded-md">
                                <MessageSquare size={12} />
                                <span className="text-[10px] font-black uppercase tracking-tighter">Notas: {obsEntries.join(', ')}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {visibleNotifications.length === 0 && (
                      <div className="p-8 text-center">
                        <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-3 text-slate-400">
                          <Bell size={20} />
                        </div>
                        <p className="text-sm font-bold text-slate-500 dark:text-slate-400">Sem notificações pendentes.</p>
                        {dismissedNotificationsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setDismissedNotifMap(clearDismissedNotifications())}
                            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            <RotateCcw size={12} />
                            <span>Mostrar {dismissedNotificationsCount} notificação(ões) limpa(s)</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
            
            <div className="pl-1.5 md:pl-3 border-l border-slate-200 dark:border-slate-700">
              <button 
                onClick={onLogout}
                className="flex items-center gap-2 group hover:bg-slate-50 dark:hover:bg-slate-800 p-1 rounded-lg transition-all outline-none focus:ring-1 focus:ring-blue-100 dark:focus:ring-blue-900"
                title="Sair (Logout)"
              >
                <div className="hidden md:block text-right">
                  <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">{user?.name || 'Utilizador'}</p>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400 uppercase font-medium group-hover:text-rose-400 dark:group-hover:text-rose-300 transition-colors">{user?.role === 'admin' ? 'Administrador' : 'Leitura'}</p>
                </div>
                <div className="w-7 h-7 md:w-8 md:h-8 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 group-hover:border-rose-200 dark:group-hover:border-rose-900 group-hover:bg-rose-50 dark:group-hover:bg-rose-900/20 group-hover:text-rose-500 dark:group-hover:text-rose-400 transition-colors shadow-2xs">
                  <UserIcon size={14} />
                </div>
                <div className="text-slate-300 dark:text-slate-600 group-hover:text-rose-500 dark:group-hover:text-rose-400 transition-colors">
                    <LogOut size={14} />
                </div>
              </button>
            </div>
          </div>
        </header>

        {/* ÁREA DE CONTEÚDO */}
        <main className={`flex-1 overflow-hidden relative ${
          isCompactLandscape 
            ? 'pb-0' 
            : isMobileNavVisible 
            ? 'pb-14 md:pb-0' 
            : 'pb-0'
        }`}>
          <div
            key={viewTransitionKey}
            className={`w-full h-full ${
              slideDirection === 'backward' ? 'view-fade-slide-backward' : 'view-fade-slide-forward'
            }`}
          >
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation - Oculta ao fazer scroll para baixo e reaparece ao voltar ao topo */}
      <nav 
        className={`md:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-around px-2 z-50 shadow-[0_-4px_10px_rgba(0,0,0,0.05)] transition-[transform,opacity] duration-200 ease-out ${
          isMobileNavVisible ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
        }`}
        style={{ height: 'calc(3.5rem + env(safe-area-inset-bottom))', paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {menuItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveView(item.id)}
            className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] transition-colors py-1 ${
              activeView === item.id || (item.id === 'orders' && activeView === 'order-details') ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            <item.icon size={18} strokeWidth={activeView === item.id ? 2.5 : 2} />
            <span className="text-[9px] font-bold uppercase tracking-tighter">{item.label}</span>
          </button>
        ))}
        {user?.role === 'admin' && (
        <button
          onClick={onImportClick}
          className="flex flex-col items-center justify-center gap-0.5 min-w-[56px] text-emerald-600 dark:text-emerald-500 py-1"
        >
          <div className="bg-emerald-100 dark:bg-emerald-900/30 p-1.5 rounded-full -mt-6 shadow-md border-2 border-white dark:border-slate-900">
            <Upload size={18} strokeWidth={2.5} />
          </div>
          <span className="text-[9px] font-bold uppercase tracking-tighter">Importar</span>
        </button>
        )}
      </nav>

      {/* Botão flutuante para reexibir o menu se estiver oculto no scroll */}
      {!isMobileNavVisible && isCompactViewport && (
        <button
          onClick={() => {
            updateMobileNavVisible(true);
            window.dispatchEvent(new CustomEvent('app-scroll', {
              detail: { scrollTop: 0, isScrollingDown: false, isAtTop: true, forceShow: true }
            }));
          }}
          className="fixed bottom-3 right-3 z-40 bg-slate-900/90 dark:bg-slate-800/90 backdrop-blur-md text-white p-2 rounded-full shadow-lg border border-slate-700/50 flex items-center gap-1.5 px-3 animate-in fade-in zoom-in-95 text-[10px] font-bold active:scale-95 transition-transform"
          title="Mostrar Menu e Cabeçalhos"
        >
          <Menu size={14} />
          <span>Menu</span>
        </button>
      )}

      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs z-[60] md:hidden animate-in fade-in duration-200"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}
      
      {/* Mobile Menu Slide-out (Drawer) */}
      <aside 
        className={`fixed top-0 bottom-0 left-0 w-72 bg-slate-900 dark:bg-slate-950 text-white z-[70] transition-transform duration-300 ease-in-out md:hidden flex flex-col shadow-2xl border-r border-slate-800 ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-3.5 border-b border-slate-800 flex justify-between items-center bg-slate-950">
          <div className="flex items-center gap-2.5">
            <img src={`${import.meta.env.BASE_URL}icons/icone.png`} alt="Prod. Lasa" className="w-6 h-6 object-contain" />
            <span className="font-bold text-sm tracking-tight">Prod. Lasa</span>
          </div>
          <button 
            onClick={() => setIsMobileMenuOpen(false)}
            className="p-1.5 hover:bg-slate-800 rounded-md text-slate-400 hover:text-white transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Global Search in Mobile Menu */}
        <div className="p-3 border-b border-slate-800 bg-slate-950/40">
          <div className="flex items-center relative w-full">
            <Search size={14} className={`absolute left-2.5 transition-colors ${localSearchTerm.trim() !== '' ? 'text-amber-400' : 'text-slate-500'}`} />
            <input
              type="text"
              placeholder="Pesquisar Encomenda ou Artigo..."
              value={localSearchTerm}
              onChange={(e) => handleGlobalSearchInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') flushGlobalSearch();
              }}
              onBlur={() => flushGlobalSearch()}
              className={`w-full rounded-lg py-1.5 pl-8 pr-8 text-xs outline-none transition-all ${
                localSearchTerm.trim() !== ''
                  ? 'bg-amber-950/60 border border-amber-500/80 ring-2 ring-amber-400/30 text-amber-100 font-semibold placeholder-amber-300/60'
                  : 'bg-slate-800 border border-transparent text-white placeholder-slate-500 focus:ring-1 focus:ring-blue-500'
              }`}
            />
            {localSearchTerm && (
              <button
                onClick={() => {
                  clearSearchTimer();
                  lastDispatchedSearchRef.current = '';
                  setLocalSearchTerm('');
                  if (onGlobalSearchRef.current) onGlobalSearchRef.current('');
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-amber-400 hover:text-amber-200"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
          <ul className="space-y-0.5">
            {menuItems.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => {
                    setActiveView(item.id);
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                    activeView === item.id || (item.id === 'orders' && activeView === 'order-details')
                      ? 'bg-blue-600 text-white shadow-sm font-semibold' 
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <item.icon size={16} />
                  <span className="font-medium">{item.label}</span>
                </button>
              </li>
            ))}

            {/* Sectores Dropdown */}
            {visibleSectors.length > 0 && (
              <li>
                <button
                  onClick={() => setIsSectorsOpen(!isSectorsOpen)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                    activeView.startsWith('sector-')
                      ? 'text-white bg-slate-800 font-semibold' 
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Layers size={16} />
                    <span className="font-medium">Sectores</span>
                  </div>
                  {isSectorsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>

                {/* Submenu Sectores */}
                {isSectorsOpen && (
                  <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-slate-700/60 pl-1.5 animate-in slide-in-from-top-1 duration-150">
                    {visibleSectors.map((sector) => {
                      const SectorIcon = sector.icon;
                      const isActive = activeView === `sector-${sector.id}`;
                      return (
                        <li key={sector.id}>
                          <button
                            onClick={() => {
                              handleSectorClick(sector.id);
                              setIsMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              isActive
                                ? 'text-blue-400 bg-slate-800/50 font-bold' 
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <SectorIcon size={13} />
                            <span>{sector.name}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            )}

            {/* Controlo de Produção - Admin only */}
            {user?.role === 'admin' && (
              <li>
                <button
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                    activeView === 'bottleneck' || activeView === 'production-capacity'
                      ? 'text-white bg-slate-800 font-semibold'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                  onClick={() => setIsProductionOpen(!isProductionOpen)}
                >
                  <div className="flex items-center gap-2.5">
                    <Target size={16} />
                    <span className="font-medium">Controlo Produção</span>
                  </div>
                  {isProductionOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>
                {isProductionOpen && (
                  <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-slate-700/60 pl-1.5 animate-in slide-in-from-top-1 duration-150">
                    <li>
                      <button
                        onClick={() => {
                          setActiveView('bottleneck');
                          setIsMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                          activeView === 'bottleneck'
                            ? 'text-blue-400 bg-slate-800/50 font-bold'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                        }`}
                      >
                        <Target size={13} />
                        <span>Análise de Gargalos</span>
                      </button>
                    </li>
                    <li>
                      <button
                        onClick={() => {
                          setActiveView('production-capacity');
                          setIsMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                          activeView === 'production-capacity'
                            ? 'text-blue-400 bg-slate-800/50 font-bold'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                        }`}
                      >
                        <Zap size={13} />
                        <span>Capacidades</span>
                      </button>
                    </li>
                  </ul>
                )}
              </li>
            )}

            {/* Configurações Dropdown */}
            {hasConfigAccess && (
              <li>
                <button
                  onClick={() => setIsConfigOpen(!isConfigOpen)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors text-xs ${
                    activeView.startsWith('config') || activeView === 'stop-reasons'
                      ? 'text-white bg-slate-800 font-semibold' 
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Settings size={16} />
                    <span className="font-medium">Configurações</span>
                  </div>
                  {isConfigOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>

                {/* Submenu Configurações */}
                {isConfigOpen && (
                  <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-slate-700/60 pl-1.5 animate-in slide-in-from-top-1 duration-150">
                    {user?.permissions?.config !== 'none' && (
                      <>
                        <li>
                          <button
                            onClick={() => {
                              setActiveView('config');
                              setIsMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config' || activeView === 'config-general'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <Settings size={13} />
                            <span>Geral</span>
                          </button>
                        </li>
                        <li>
                          <button
                            onClick={() => {
                              setActiveView('config-users');
                              setIsMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config-users'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <UserIcon size={13} />
                            <span>Utilizadores</span>
                          </button>
                        </li>
                        <li>
                          <button
                            onClick={() => {
                              setActiveView('config-stop-reasons');
                              setIsMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config-stop-reasons'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <AlertTriangle size={13} />
                            <span>Motivos de Paragem</span>
                          </button>
                        </li>
                        <li>
                          <button
                            onClick={() => {
                              setActiveView('config-export-columns');
                              setIsMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md transition-colors text-[11px] ${
                              activeView === 'config-export-columns'
                                ? 'text-blue-400 bg-slate-800/50 font-bold'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/30'
                            }`}
                          >
                            <Layers size={13} />
                            <span>Tabelas Editáveis</span>
                          </button>
                        </li>
                        <li className="pt-1 border-t border-slate-800 mt-1">
                          <PWAInstallButton variant="menu-item" />
                        </li>
                      </>
                    )}
                  </ul>
                )}
              </li>
            )}
          </ul>
        </nav>

        {/* User profile & logout in mobile drawer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-100 truncate">{user?.name || 'Utilizador'}</p>
              <p className="text-[10px] text-slate-400 uppercase font-medium">{user?.role === 'admin' ? 'Administrador' : 'Leitura'}</p>
            </div>
            <button 
              onClick={() => {
                onLogout();
                setIsMobileMenuOpen(false);
              }}
              className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 transition-colors"
              title="Terminar Sessão"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <ExcelPreviewModal
        record={previewExcelRecord}
        onClose={() => setPreviewExcelRecord(null)}
      />
    </div>
  );
};

export default Layout;

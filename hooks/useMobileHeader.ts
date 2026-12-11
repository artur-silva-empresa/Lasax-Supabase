import React from 'react';

export interface MobileScrollDetail {
  scrollTop: number;
  isScrollingDown: boolean;
  isAtTop: boolean;
  forceShow?: boolean;
}

export function detectCompactDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const isMobileWidth = window.innerWidth < 768;
  const isShortLandscape =
    (window.innerHeight <= 560 && window.innerWidth > window.innerHeight) ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(orientation: landscape) and (max-height: 560px)').matches);
  return isMobileWidth || isShortLandscape;
}

export function dispatchAppScroll(detail: MobileScrollDetail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<MobileScrollDetail>('app-scroll', { detail }));
}

const HEADER_TOGGLE_COOLDOWN_MS = 450;
const MIN_SCROLLABLE_OVERFLOW_PX = 140;
const SCROLL_DIRECTION_THRESHOLD_PX = 28;
const COLLAPSE_MIN_SCROLL_TOP_PX = 64;
const TOP_SNAP_THRESHOLD_PX = 12;

export function useMobileHeader(initialFiltersOpen = false) {
  const [isCompactDevice, setIsCompactDevice] = React.useState<boolean>(() => detectCompactDevice());
  const [isHeaderVisible, setIsHeaderVisible] = React.useState<boolean>(true);
  const [showMobileFilters, setShowMobileFiltersState] = React.useState<boolean>(initialFiltersOpen);

  const isHeaderVisibleRef = React.useRef<boolean>(true);
  const lastScrollTopRef = React.useRef<number>(0);
  const accumulatedDeltaRef = React.useRef<number>(0);
  const lastToggleTimeRef = React.useRef<number>(0);

  const updateHeaderVisible = React.useCallback((next: boolean) => {
    if (isHeaderVisibleRef.current === next) return;
    isHeaderVisibleRef.current = next;
    lastToggleTimeRef.current = Date.now();
    accumulatedDeltaRef.current = 0;
    setIsHeaderVisible(next);
  }, []);

  React.useEffect(() => {
    const handleDeviceCheck = () => {
      const compact = detectCompactDevice();
      setIsCompactDevice(compact);
      if (!compact) {
        updateHeaderVisible(true);
      }
    };

    window.addEventListener('resize', handleDeviceCheck);
    window.addEventListener('orientationchange', handleDeviceCheck);
    return () => {
      window.removeEventListener('resize', handleDeviceCheck);
      window.removeEventListener('orientationchange', handleDeviceCheck);
    };
  }, [updateHeaderVisible]);

  const setShowMobileFilters = React.useCallback((next: React.SetStateAction<boolean>) => {
    setShowMobileFiltersState(prev => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      lastToggleTimeRef.current = Date.now();
      accumulatedDeltaRef.current = 0;
      if (resolved) {
        updateHeaderVisible(true);
      }
      return resolved;
    });
  }, [updateHeaderVisible]);

  const toggleMobileFilters = React.useCallback(() => {
    setShowMobileFilters(prev => !prev);
  }, [setShowMobileFilters]);

  const handleScroll = React.useCallback((e: React.UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const scrollTop = Math.max(0, el.scrollTop);
    const prevScrollTop = lastScrollTopRef.current;
    const delta = scrollTop - prevScrollTop;
    lastScrollTopRef.current = scrollTop;

    // Ignorar eventos puramente horizontais
    if (delta === 0) return;

    const now = Date.now();
    // Durante a transição de abertura/fecho do cabeçalho ou filtros, ignorar ajustes de scrollTop causados pelo layout
    if (now - lastToggleTimeRef.current < HEADER_TOGGLE_COOLDOWN_MS) {
      accumulatedDeltaRef.current = 0;
      return;
    }

    const scrollableRange = el.scrollHeight - el.clientHeight;
    // Em listas curtas, não ocultar cabeçalhos para evitar efeito elástico/oscilação
    if (scrollableRange < MIN_SCROLLABLE_OVERFLOW_PX) {
      if (!isHeaderVisibleRef.current) {
        updateHeaderVisible(true);
        dispatchAppScroll({ scrollTop: 0, isScrollingDown: false, isAtTop: true });
      }
      return;
    }

    // Ignorar ressalto (overscroll) no fundo da lista
    if (delta < 0 && scrollTop + el.clientHeight >= el.scrollHeight - 8) {
      accumulatedDeltaRef.current = 0;
      return;
    }

    // Acumular deslocamento na mesma direção; reiniciar ao inverter direção
    if ((delta > 0 && accumulatedDeltaRef.current < 0) || (delta < 0 && accumulatedDeltaRef.current > 0)) {
      accumulatedDeltaRef.current = delta;
    } else {
      accumulatedDeltaRef.current += delta;
    }

    if (scrollTop <= TOP_SNAP_THRESHOLD_PX) {
      if (!isHeaderVisibleRef.current) {
        updateHeaderVisible(true);
      }
      dispatchAppScroll({ scrollTop: 0, isScrollingDown: false, isAtTop: true });
      return;
    }

    const isScrollingDown = delta > 0;

    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      if (isScrollingDown && accumulatedDeltaRef.current > SCROLL_DIRECTION_THRESHOLD_PX && scrollTop > 50) {
        setShowMobileFiltersState(false);
      }
    }

    if (!isCompactDevice) return;

    if (
      isScrollingDown &&
      isHeaderVisibleRef.current &&
      scrollTop > COLLAPSE_MIN_SCROLL_TOP_PX &&
      accumulatedDeltaRef.current > SCROLL_DIRECTION_THRESHOLD_PX
    ) {
      updateHeaderVisible(false);
      setShowMobileFiltersState(false);
      dispatchAppScroll({ scrollTop, isScrollingDown: true, isAtTop: false });
    } else if (
      !isScrollingDown &&
      !isHeaderVisibleRef.current &&
      accumulatedDeltaRef.current < -SCROLL_DIRECTION_THRESHOLD_PX
    ) {
      updateHeaderVisible(true);
      dispatchAppScroll({ scrollTop, isScrollingDown: false, isAtTop: scrollTop <= TOP_SNAP_THRESHOLD_PX });
    }
  }, [isCompactDevice, updateHeaderVisible]);

  React.useEffect(() => {
    const handleAppScroll = (e: Event) => {
      const customEvent = e as CustomEvent<MobileScrollDetail>;
      if (customEvent.detail?.forceShow) {
        updateHeaderVisible(true);
      }
    };

    window.addEventListener('app-scroll', handleAppScroll);
    return () => window.removeEventListener('app-scroll', handleAppScroll);
  }, [updateHeaderVisible]);

  const scrollHandlers = React.useMemo(() => ({
    onScroll: handleScroll,
    'data-mobile-scroll': 'true',
  }), [handleScroll]);

  return {
    isCompactDevice,
    isHeaderVisible,
    setIsHeaderVisible: updateHeaderVisible,
    showMobileFilters,
    setShowMobileFilters,
    toggleMobileFilters,
    scrollHandlers,
  };
}

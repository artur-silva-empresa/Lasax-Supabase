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

export function useMobileHeader(initialFiltersOpen = false) {
  const [isCompactDevice, setIsCompactDevice] = React.useState<boolean>(() => detectCompactDevice());
  const [isHeaderVisible, setIsHeaderVisible] = React.useState<boolean>(true);
  const [showMobileFilters, setShowMobileFiltersState] = React.useState<boolean>(initialFiltersOpen);

  const lastScrollTopRef = React.useRef<number>(0);
  const touchStartRef = React.useRef<{ x: number; y: number } | null>(null);
  const lastFilterToggleTimeRef = React.useRef<number>(0);

  React.useEffect(() => {
    const handleDeviceCheck = () => {
      const compact = detectCompactDevice();
      setIsCompactDevice(compact);
      if (!compact) {
        setIsHeaderVisible(true);
      }
    };

    window.addEventListener('resize', handleDeviceCheck);
    window.addEventListener('orientationchange', handleDeviceCheck);
    return () => {
      window.removeEventListener('resize', handleDeviceCheck);
      window.removeEventListener('orientationchange', handleDeviceCheck);
    };
  }, []);

  const setShowMobileFilters = React.useCallback((next: React.SetStateAction<boolean>) => {
    setShowMobileFiltersState(prev => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      if (resolved) {
        lastFilterToggleTimeRef.current = Date.now();
        setIsHeaderVisible(true);
      }
      return resolved;
    });
  }, []);

  const toggleMobileFilters = React.useCallback(() => {
    setShowMobileFilters(prev => !prev);
  }, [setShowMobileFilters]);

  const handleTouchStart = React.useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  }, []);

  const handleTouchMove = React.useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (!isCompactDevice || !touchStartRef.current || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = touchStartRef.current.y - e.touches[0].clientY; // positivo = arrasto para cima (scroll para baixo)

    // Ignorar gestos predominantemente horizontais (ex: scroll lateral em tabelas)
    if (Math.abs(dx) > Math.abs(dy)) return;

    if (dy > 14) {
      if (Date.now() - lastFilterToggleTimeRef.current < 260) return;
      setIsHeaderVisible(false);
      setShowMobileFiltersState(false);
      dispatchAppScroll({
        scrollTop: Math.max(50, lastScrollTopRef.current),
        isScrollingDown: true,
        isAtTop: false,
      });
    } else if (dy < -14) {
      const scrollTop = e.currentTarget.scrollTop;
      if (scrollTop <= 25 || dy < -24) {
        setIsHeaderVisible(true);
        dispatchAppScroll({
          scrollTop: scrollTop <= 25 ? 0 : scrollTop,
          isScrollingDown: false,
          isAtTop: scrollTop <= 25,
        });
      }
    }
  }, [isCompactDevice]);

  const handleTouchEnd = React.useCallback(() => {
    touchStartRef.current = null;
  }, []);

  const handleScroll = React.useCallback((e: React.UIEvent<HTMLElement>) => {
    const scrollTop = e.currentTarget.scrollTop;
    const delta = scrollTop - lastScrollTopRef.current;

    // Ignorar eventos de scroll puramente horizontais
    if (delta === 0) return;

    const isScrollingDown = delta > 0;

    // Ignorar pequenos ajustes de layout imediatamente após abrir o painel de filtros
    if (isScrollingDown && Date.now() - lastFilterToggleTimeRef.current < 260) {
      lastScrollTopRef.current = scrollTop;
      return;
    }

    if (isCompactDevice) {
      if (scrollTop <= 20) {
        setIsHeaderVisible(true);
      } else if (isScrollingDown && delta > 6 && scrollTop > 30) {
        setIsHeaderVisible(false);
        setShowMobileFiltersState(false);
      } else if (delta < -6) {
        setIsHeaderVisible(true);
      }
    }

    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      if (isScrollingDown && delta > 6 && scrollTop > 50) {
        setShowMobileFiltersState(false);
      }
    }

    dispatchAppScroll({
      scrollTop,
      isScrollingDown,
      isAtTop: scrollTop <= 20,
    });

    lastScrollTopRef.current = scrollTop;
  }, [isCompactDevice]);

  React.useEffect(() => {
    const handleAppScroll = (e: Event) => {
      const customEvent = e as CustomEvent<MobileScrollDetail>;
      const { scrollTop, isScrollingDown, isAtTop, forceShow } = customEvent.detail || {};

      if (forceShow) {
        setIsHeaderVisible(true);
        return;
      }

      if (!isCompactDevice) return;

      if (typeof scrollTop === 'number') {
        if (isAtTop || scrollTop <= 20) {
          setIsHeaderVisible(true);
        } else if (isScrollingDown && scrollTop > 30) {
          if (Date.now() - lastFilterToggleTimeRef.current >= 260) {
            setIsHeaderVisible(false);
            setShowMobileFiltersState(false);
          }
        } else if (!isScrollingDown) {
          setIsHeaderVisible(true);
        }
      }
    };

    window.addEventListener('app-scroll', handleAppScroll);
    return () => window.removeEventListener('app-scroll', handleAppScroll);
  }, [isCompactDevice]);

  const scrollHandlers = React.useMemo(() => ({
    onScroll: handleScroll,
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
  }), [handleScroll, handleTouchStart, handleTouchMove, handleTouchEnd]);

  return {
    isCompactDevice,
    isHeaderVisible,
    setIsHeaderVisible,
    showMobileFilters,
    setShowMobileFilters,
    toggleMobileFilters,
    scrollHandlers,
  };
}

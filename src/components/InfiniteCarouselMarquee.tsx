import React, { useCallback, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface InfiniteCarouselMarqueeProps {
  ariaLabel: string;
  /** Seconds for one single strip cycle (lower = faster). */
  cycleDurationSec: number;
  /** Item count used to re-sync loop bounds when dynamic data arrives. */
  itemsCount: number;
  renderCopy: (copyIndex: number) => React.ReactNode;
  trackClassName?: string;
  ar?: boolean;
  stepPx?: number;
}

const COPY_COUNT = 4;

/**
 * Bidirectional, touch-swipeable, drag-friendly & arrow-navigated infinite marquee.
 * Drives `scrollLeft` natively with sub-pixel accumulation so mobile users can freely
 * fling left or right without hitting scroll boundaries or fighting CSS keyframes.
 */
export const InfiniteCarouselMarquee: React.FC<InfiniteCarouselMarqueeProps> = ({
  ariaLabel,
  cycleDurationSec,
  itemsCount,
  renderCopy,
  trackClassName = 'gap-4',
  ar = true,
  stepPx = 280
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const singleWidthRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const isTouchingRef = useRef<boolean>(false);
  const isHoveredRef = useRef<boolean>(false);
  const pauseUntilRef = useRef<number>(0);
  const subPixelAccumRef = useRef<number>(0);

  // Desktop pointer-drag state
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startScroll: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScroll: 0, moved: false });

  const normalizeScrollLoop = useCallback((el: HTMLDivElement) => {
    const sw = singleWidthRef.current;
    if (!sw || sw <= 0) return;
    if (el.scrollLeft < sw * 0.5) {
      el.scrollLeft += sw * 2;
    } else if (el.scrollLeft >= sw * 2.5) {
      el.scrollLeft -= sw * 2;
    }
  }, []);

  const syncDimensions = useCallback(() => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    if (!scroller || !track) return;
    const total = track.scrollWidth;
    if (total <= 0) return;
    const sw = total / COPY_COUNT;
    singleWidthRef.current = sw;
    if (!initializedRef.current && sw > 0) {
      scroller.scrollLeft = sw * 1.5;
      initializedRef.current = true;
    } else {
      normalizeScrollLoop(scroller);
    }
  }, [normalizeScrollLoop]);

  useEffect(() => {
    initializedRef.current = false;
    syncDimensions();
    if (typeof ResizeObserver === 'undefined' || !trackRef.current) return;
    const ro = new ResizeObserver(() => syncDimensions());
    ro.observe(trackRef.current);
    return () => ro.disconnect();
  }, [itemsCount, syncDimensions]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const el = scrollerRef.current;
      const sw = singleWidthRef.current;
      if (
        el &&
        sw > 0 &&
        !isTouchingRef.current &&
        !dragStateRef.current.active &&
        !isHoveredRef.current &&
        Date.now() >= pauseUntilRef.current
      ) {
        normalizeScrollLoop(el);
        const speedPxPerSec = sw / Math.max(8, cycleDurationSec);
        // Move items gently left-to-right (decreasing scrollLeft under dir="ltr")
        subPixelAccumRef.current -= speedPxPerSec * dt;
        const whole = Math.trunc(subPixelAccumRef.current);
        if (whole !== 0) {
          subPixelAccumRef.current -= whole;
          el.scrollLeft += whole;
          normalizeScrollLoop(el);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [cycleDurationSec, normalizeScrollLoop]);

  const pauseBriefly = (ms = 1600) => {
    pauseUntilRef.current = Math.max(pauseUntilRef.current, Date.now() + ms);
    subPixelAccumRef.current = 0;
  };

  const handleStep = (direction: 'left' | 'right') => {
    const el = scrollerRef.current;
    if (!el) return;
    syncDimensions();
    normalizeScrollLoop(el);
    pauseBriefly(1800);
    const delta = direction === 'left' ? -stepPx : stepPx;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !scrollerRef.current) return;
    syncDimensions();
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startScroll: scrollerRef.current.scrollLeft,
      moved: false
    };
    pauseBriefly(1800);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onMouseMove = (e: MouseEvent) => {
      const ds = dragStateRef.current;
      const el = scrollerRef.current;
      if (!ds.active || !el) return;
      const dx = e.clientX - ds.startX;
      if (Math.abs(dx) > 6) ds.moved = true;
      el.scrollLeft = ds.startScroll - dx;
      normalizeScrollLoop(el);
    };
    const onMouseUp = () => {
      if (!dragStateRef.current.active) return;
      const moved = dragStateRef.current.moved;
      dragStateRef.current.active = false;
      if (moved) {
        pauseBriefly(1200);
        window.setTimeout(() => {
          dragStateRef.current.moved = false;
        }, 60);
      }
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [normalizeScrollLoop]);

  const btnBase =
    'joe-marquee-nav-btn absolute top-1/2 -translate-y-1/2 z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/95 hover:bg-amber-50 border border-slate-200/90 hover:border-amber-400 text-slate-700 hover:text-amber-700 shadow-md flex items-center justify-center transition-all cursor-pointer active:scale-95';

  return (
    <div
      className="relative group/marquee"
      dir="ltr"
      role="region"
      aria-label={ariaLabel}
      onMouseEnter={() => {
        isHoveredRef.current = true;
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
        subPixelAccumRef.current = 0;
      }}
    >
      <button
        type="button"
        onClick={() => handleStep('left')}
        aria-label={ar ? 'تحريك لليسار' : 'Scroll left'}
        className={`${btnBase} left-1 sm:left-1.5`}
      >
        <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
      </button>

      <div
        ref={scrollerRef}
        className="joe-marquee-container joe-marquee-interactive"
        onTouchStart={() => {
          syncDimensions();
          isTouchingRef.current = true;
          pauseBriefly(2000);
        }}
        onTouchMove={() => {
          pauseBriefly(2000);
        }}
        onTouchEnd={() => {
          isTouchingRef.current = false;
          pauseBriefly(1400);
        }}
        onTouchCancel={() => {
          isTouchingRef.current = false;
          pauseBriefly(1000);
        }}
        onWheel={() => {
          pauseBriefly(1600);
        }}
        onScroll={() => {
          const el = scrollerRef.current;
          if (!el || isTouchingRef.current || dragStateRef.current.active) return;
          normalizeScrollLoop(el);
        }}
        onMouseDown={handleMouseDown}
        onClickCapture={(e) => {
          if (dragStateRef.current.moved) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <div ref={trackRef} className={`flex w-max items-center ${trackClassName}`}>
          {[0, 1, 2, 3].map((copyIdx) => (
            <React.Fragment key={copyIdx}>{renderCopy(copyIdx)}</React.Fragment>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => handleStep('right')}
        aria-label={ar ? 'تحريك لليمين' : 'Scroll right'}
        className={`${btnBase} right-1 sm:right-1.5`}
      >
        <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
      </button>
    </div>
  );
};

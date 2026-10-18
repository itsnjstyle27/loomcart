"use client";

import { useRef, useState, useEffect, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Horizontally scrolling rail with scroll-snap (touch) and arrow buttons (pointer). Children
 * are server-rendered cards; this wrapper only manages scrolling.
 */
export function ProductRail({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const update = () => setEdges({ start: element.scrollLeft < 8, end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 8 });
    update();
    element.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      element.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const scrollBy = (direction: 1 | -1) => scroller.current?.scrollBy({ left: direction * scroller.current.clientWidth * 0.85, behavior: "smooth" });

  return (
    <div className={cn("relative", className)}>
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="scrollbar-none -mx-4 flex snap-x snap-mandatory gap-x-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:gap-x-6 lg:px-0 [&>*]:w-[68%] [&>*]:shrink-0 [&>*]:snap-start sm:[&>*]:w-[42%] md:[&>*]:w-[31%] lg:[&>*]:w-[calc((100%-4.5rem)/4)]"
      >
        {children}
      </div>
      <div className="pointer-events-none absolute -top-20 right-0 hidden gap-2 lg:flex">
        <button type="button" onClick={() => scrollBy(-1)} disabled={edges.start} className="pointer-events-auto flex size-10 items-center justify-center border border-line-strong transition-colors hover:border-ink disabled:opacity-30" aria-label="Scroll left">
          <ArrowLeft className="size-4" strokeWidth={1.5} />
        </button>
        <button type="button" onClick={() => scrollBy(1)} disabled={edges.end} className="pointer-events-auto flex size-10 items-center justify-center border border-line-strong transition-colors hover:border-ink disabled:opacity-30" aria-label="Scroll right">
          <ArrowRight className="size-4" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

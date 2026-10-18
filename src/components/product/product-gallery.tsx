"use client";

import { useMemo, useState, type MouseEvent } from "react";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SmartImage } from "@/components/ui/smart-image";
import { useSelectedColor } from "@/components/product/product-selection";
import type { ImageRef } from "@/shared/types/catalog";
import { cn } from "@/lib/utils";

/**
 * Gallery that follows the selected colour (images tagged with that colour first, then
 * untagged lifestyle shots). Hover magnifies around the cursor on pointer devices; click
 * opens a full-screen viewer with keyboard navigation.
 */
export function ProductGallery({ images, productName }: { images: ImageRef[]; productName: string }) {
  const color = useSelectedColor();
  const ordered = useMemo(() => {
    const forColor = images.filter((image) => image.colorName === color);
    const neutral = images.filter((image) => !image.colorName);
    const others = images.filter((image) => image.colorName && image.colorName !== color);
    const list = [...forColor, ...neutral];
    return list.length > 0 ? list : others.slice(0, 1);
  }, [images, color]);
  // The image index belongs to a colour: switching colour starts again at the first image.
  const [selection, setSelection] = useState({ color, index: 0 });
  const index = selection.color === color ? selection.index : 0;
  const setIndex = (next: number | ((current: number) => number)) =>
    setSelection({ color, index: typeof next === "function" ? next(index) : next });
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [viewer, setViewer] = useState(false);
  const active = ordered[Math.min(index, ordered.length - 1)];

  const move = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setZoom({ x: ((event.clientX - rect.left) / rect.width) * 100, y: ((event.clientY - rect.top) / rect.height) * 100 });
  };
  const step = (direction: 1 | -1) => setIndex((current) => (current + direction + ordered.length) % ordered.length);

  if (!active) return <div className="aspect-[4/5] bg-sand" />;

  return (
    <div className="flex flex-col-reverse gap-3 lg:flex-row lg:gap-4">
      {ordered.length > 1 ? (
        <div className="scrollbar-none flex gap-2 overflow-x-auto lg:w-20 lg:flex-col lg:overflow-visible" role="tablist" aria-label="Product images">
          {ordered.map((image, imageIndex) => (
            <button
              key={image.url}
              type="button"
              role="tab"
              aria-selected={imageIndex === index}
              aria-label={`Image ${imageIndex + 1} of ${ordered.length}`}
              onClick={() => setIndex(imageIndex)}
              className={cn("relative aspect-[4/5] w-16 shrink-0 overflow-hidden bg-sand transition-opacity lg:w-full", imageIndex === index ? "opacity-100 ring-1 ring-ink ring-offset-2 ring-offset-paper" : "opacity-60 hover:opacity-100")}
            >
              <SmartImage src={image.url} alt="" fill sizes="80px" className="object-cover" />
            </button>
          ))}
        </div>
      ) : null}

      <div className="relative flex-1">
        <button
          type="button"
          className="group relative block aspect-[4/5] w-full cursor-zoom-in overflow-hidden bg-sand"
          onMouseMove={move}
          onMouseLeave={() => setZoom(null)}
          onClick={() => setViewer(true)}
          aria-label={`Open full-screen view of ${productName}`}
        >
          <SmartImage
            key={active.url}
            src={active.url}
            alt={active.alt}
            fill
            priority
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover transition-transform duration-200 ease-out animate-fade-in"
            style={zoom ? { transform: "scale(1.9)", transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
          />
          <span className="absolute right-4 bottom-4 flex size-9 items-center justify-center bg-canvas/85 opacity-0 transition-opacity group-hover:opacity-100">
            <Maximize2 className="size-4" strokeWidth={1.5} />
          </span>
        </button>
        {ordered.length > 1 ? (
          <div className="absolute inset-x-0 bottom-4 flex justify-center gap-1.5 lg:hidden" aria-hidden>
            {ordered.map((image, dotIndex) => (
              <span key={image.url} className={cn("h-0.5 w-5 transition-colors", dotIndex === index ? "bg-ink" : "bg-ink/25")} />
            ))}
          </div>
        ) : null}
      </div>

      <Dialog open={viewer} onOpenChange={setViewer}>
        <DialogContent
          hideClose
          className="h-[100dvh] max-h-none w-screen max-w-none bg-paper p-0 sm:p-0"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") step(1);
            if (event.key === "ArrowLeft") step(-1);
          }}
          aria-describedby={undefined}
        >
          <DialogTitle className="sr-only">{productName} images</DialogTitle>
          <div className="relative h-full w-full">
            <SmartImage src={active.url} alt={active.alt} fill sizes="100vw" className="object-contain" />
          </div>
          <DialogClose className="absolute top-5 right-5 flex size-11 items-center justify-center bg-canvas" aria-label="Close viewer">
            <X className="size-5" strokeWidth={1.5} />
          </DialogClose>
          {ordered.length > 1 ? (
            <>
              <button type="button" onClick={() => step(-1)} className="absolute top-1/2 left-5 flex size-11 -translate-y-1/2 items-center justify-center bg-canvas" aria-label="Previous image">
                <ChevronLeft className="size-5" strokeWidth={1.5} />
              </button>
              <button type="button" onClick={() => step(1)} className="absolute top-1/2 right-5 flex size-11 -translate-y-1/2 items-center justify-center bg-canvas" aria-label="Next image">
                <ChevronRight className="size-5" strokeWidth={1.5} />
              </button>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

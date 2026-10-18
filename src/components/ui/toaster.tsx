"use client";

import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="bottom-center"
      gap={8}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-[min(92vw,380px)] items-start gap-3 bg-ink px-5 py-4 text-sm text-paper shadow-xl data-[type=error]:bg-danger",
          title: "font-medium",
          description: "mt-0.5 text-xs text-paper/70",
          actionButton: "ml-auto shrink-0 text-xs font-medium tracking-[0.12em] uppercase underline underline-offset-4",
        },
      }}
    />
  );
}

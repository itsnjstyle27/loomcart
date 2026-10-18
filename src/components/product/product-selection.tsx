"use client";

import { createContext, use, useState, type ReactNode } from "react";

/**
 * Selected colour shared between the gallery and the purchase panel (siblings in a Server
 * Component layout). Context keeps them in sync without lifting the whole PDP to the client.
 */
const SelectedColor = createContext<{ color: string; setColor: (color: string) => void } | null>(null);

export function ProductSelectionProvider({ initialColor, children }: { initialColor: string; children: ReactNode }) {
  const [color, setColor] = useState(initialColor);
  return <SelectedColor value={{ color, setColor }}>{children}</SelectedColor>;
}

export function useSelectedColor(): string {
  return use(SelectedColor)?.color ?? "";
}

export function useColorSelection() {
  const value = use(SelectedColor);
  if (!value) throw new Error("useColorSelection must be used inside ProductSelectionProvider");
  return value;
}

"use client";

import {createContext, useContext, useSyncExternalStore, type ReactNode} from "react";
import {useUiLocale} from "../lib/client/ui-locale";

export type PurchaseRegion = "JP" | "US" | "UK";

const preferenceKey = "plunode.purchase-region.v1";
const detectedRegion = createContext<PurchaseRegion | null>(null);
const listeners = new Set<() => void>();
let sessionChoice: PurchaseRegion | null = null;

function purchaseRegion(value: string | null): PurchaseRegion | null {
  return value === "JP" || value === "US" || value === "UK" ? value : null;
}

function readPreference() {
  if (sessionChoice) return sessionChoice;
  try {
    return purchaseRegion(localStorage.getItem(preferenceKey));
  } catch {
    return null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  function storageChanged(event: StorageEvent) {
    if (event.key === preferenceKey || event.key === null) listener();
  }
  window.addEventListener("storage", storageChanged);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", storageChanged);
  };
}

function selectPreference(value: string) {
  const selected = purchaseRegion(value);
  if (!selected) return;
  try {
    localStorage.setItem(preferenceKey, selected);
    sessionChoice = null;
  } catch {
    sessionChoice = selected;
  }
  listeners.forEach(listener => listener());
}

export function PurchaseRegionProvider({suggested, children}: {suggested: PurchaseRegion | null; children: ReactNode}) {
  return <detectedRegion.Provider value={suggested}>{children}</detectedRegion.Provider>;
}

export function usePurchaseRegion() {
  const {locale} = useUiLocale();
  const suggested = useContext(detectedRegion);
  const selected = useSyncExternalStore(subscribe, readPreference, () => undefined);
  return {
    market: selected ?? suggested ?? (locale === "en" ? "US" : "JP"),
    onMarket: selectPreference,
    ready: selected !== undefined,
    geolocated: selected === null && suggested !== null,
  };
}

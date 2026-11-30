"use client";

import {createContext, useContext, useSyncExternalStore, type ReactNode} from "react";
import {useUiLocale} from "../lib/client/ui-locale";

import {isProductMarket,type ProductMarket} from "../lib/domain/product-marketplaces";

export type PurchaseRegion = ProductMarket;

const preferenceKey = "plunode.purchase-region.v1";
const detectedRegion = createContext<PurchaseRegion | null>(null);
const listeners = new Set<() => void>();
let sessionChoice: PurchaseRegion | null = null;

function readPreference() {
  if (sessionChoice) return sessionChoice;
  try {
    const saved=localStorage.getItem(preferenceKey);
    return isProductMarket(saved)?saved:null;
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
  if (!isProductMarket(value)) return;
  try {
    localStorage.setItem(preferenceKey, value);
    sessionChoice = null;
  } catch {
    sessionChoice = value;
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

"use client";

import { useEffect, useState, type ComponentProps, type ComponentType } from "react";
import { loadSheetImpl, sheetImpl, type SheetImpl } from "@/lib/deferred";

/**
 * Bottom/side sheets, loaded on demand: the dialog code (base-ui Dialog, sheet-impl.tsx) ships only once a sheet
 * first opens, or when the page goes idle (`preloadDeferred`), instead of with every page (PRD §7: Today client
 * JS ≤ 200 KB gzipped). Every sheet in the app is controlled through `open`, so nothing renders before then.
 */
function Sheet(props: ComponentProps<SheetImpl["Sheet"]>) {
  const [opened, setOpened] = useState(!!props.open);
  if (props.open && !opened) setOpened(true);
  const [impl, setImpl] = useState(sheetImpl);
  useEffect(() => {
    if (!opened || impl) return;
    let live = true;
    loadSheetImpl().then(
      (m) => live && setImpl(m),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [opened, impl]);
  const loaded = impl ?? sheetImpl();
  if (!opened || !loaded) return null;
  return <loaded.Sheet {...props} />;
}

// The parts below only render inside an opened <Sheet>, so the implementation is loaded by then.
function part<K extends Exclude<keyof SheetImpl, "Sheet">>(name: K) {
  function Part(props: ComponentProps<SheetImpl[K]>) {
    const Impl = sheetImpl()![name] as unknown as ComponentType<ComponentProps<SheetImpl[K]>>;
    return <Impl {...props} />;
  }
  Part.displayName = name;
  return Part;
}

const SheetTrigger = part("SheetTrigger");
const SheetClose = part("SheetClose");
const SheetContent = part("SheetContent");
const SheetHeader = part("SheetHeader");
const SheetFooter = part("SheetFooter");
const SheetTitle = part("SheetTitle");
const SheetDescription = part("SheetDescription");

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription };

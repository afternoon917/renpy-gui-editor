import { createContext, memo, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import type { AssetDockPaneId } from "../../lib/dockLayout";

export type AssetDockSlotMap = Partial<Record<AssetDockPaneId, HTMLDivElement | null>>;

interface AssetDockSlotsContextValue {
  slots: AssetDockSlotMap;
  registerSlot: (paneId: AssetDockPaneId, el: HTMLDivElement | null) => void;
}

const AssetDockSlotsContext = createContext<AssetDockSlotsContextValue | null>(null);

export function AssetDockSlotsProvider({ children }: { children: ReactNode }) {
  const [slots, setSlots] = useState<AssetDockSlotMap>({});

  const registerSlot = useCallback((paneId: AssetDockPaneId, el: HTMLDivElement | null) => {
    setSlots((prev) => {
      if ((prev[paneId] ?? null) === el) return prev;
      return { ...prev, [paneId]: el };
    });
  }, []);

  const value = useMemo(() => ({ slots, registerSlot }), [slots, registerSlot]);
  return <AssetDockSlotsContext.Provider value={value}>{children}</AssetDockSlotsContext.Provider>;
}

export function useAssetDockSlots(): AssetDockSlotMap {
  return useContext(AssetDockSlotsContext)?.slots ?? {};
}

export const AssetDockSlotHost = memo(function AssetDockSlotHost({
  paneId,
}: {
  paneId: AssetDockPaneId;
}) {
  const ctx = useContext(AssetDockSlotsContext);
  const registerSlot = ctx?.registerSlot;

  const refCb = useCallback(
    (el: HTMLDivElement | null) => {
      registerSlot?.(paneId, el);
    },
    [paneId, registerSlot],
  );

  return (
    <div
      ref={refCb}
      data-asset-dock-slot={paneId}
      className="flex-1 min-h-0 min-w-0 flex flex-col w-full h-full overflow-hidden"
    />
  );
});

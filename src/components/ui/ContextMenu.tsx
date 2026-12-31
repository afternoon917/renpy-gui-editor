import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing, onFocusLeft } from "../../lib/a11y";
import { onModalOpened } from "../../lib/modalState";
import { getCssZoomFactor } from "../../lib/uiScale";
import { type ContextMenuItem, useUiOverlayStore } from "../../store/uiOverlayStore";
import { SilkIcon } from "../SilkIcon";

type ActionItem = Extract<ContextMenuItem, { id: string }>;

function isActionItem(item: ContextMenuItem): item is ActionItem {
  return item.type !== "separator";
}

export function ContextMenu() {
  const contextMenu = useUiOverlayStore((s) => s.contextMenu);
  const closeContextMenu = useUiOverlayStore((s) => s.closeContextMenu);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [activeIdx, setActiveIdx] = useState(0);

  const actionable = contextMenu ? contextMenu.items.filter(isActionItem) : [];

  useLayoutEffect(() => {
    if (!contextMenu || !menuRef.current) return;
    const z = getCssZoomFactor();
    const rect = menuRef.current.getBoundingClientRect();
    const mw = rect.width / z;
    const mh = rect.height / z;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const x = Math.min(Math.max(6, contextMenu.x / z), Math.max(6, vw - mw - 8));
    const y = Math.min(Math.max(6, contextMenu.y / z), Math.max(6, vh - mh - 8));
    setCoords({ x, y });
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const firstEnabled = contextMenu.items.filter(isActionItem).findIndex((it) => !it.disabled);
    setActiveIdx(firstEnabled >= 0 ? firstEnabled : 0);

    const timer = window.setTimeout(() => {
      const btn = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not([aria-disabled="true"])')[0];
      btn?.focus();
    }, 0);

    // A shortcut opened a modal: give focus back first so the modal can restore it on close.
    const stopModalWatch = onModalOpened(() => {
      contextMenu.triggerEl?.focus();
      closeContextMenu(false);
    });
    const stopFocusWatch = onFocusLeft(
      (target) => Boolean(menuRef.current?.contains(target)),
      () => closeContextMenu(false),
    );
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeContextMenu(false);
      }
    };
    const onResize = () => closeContextMenu(false);
    const onBlur = () => closeContextMenu(false);

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onBlur);
    return () => {
      window.clearTimeout(timer);
      stopModalWatch();
      stopFocusWatch();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onBlur);
    };
  }, [contextMenu, closeContextMenu]);

  if (!contextMenu) return null;

  const focusByActionIndex = (nextIdx: number) => {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]');
    if (!items || !items[nextIdx]) return;
    setActiveIdx(nextIdx);
    items[nextIdx].focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopPropagation();
      closeContextMenu(true);
      return;
    }
    if (e.key === "Tab") {
      closeContextMenu(true);
      return;
    }
    const next = computeRovingIndex(activeIdx, actionable.length, e.key, { orientation: "vertical", wrap: true });
    if (next !== null) {
      e.preventDefault();
      // Skip disabled items
      let probe = next;
      const step = e.key === "ArrowUp" || e.key === "End" ? -1 : 1;
      for (let i = 0; i < actionable.length; i++) {
        if (!actionable[probe]?.disabled) break;
        probe = (probe + step + actionable.length) % actionable.length;
      }
      focusByActionIndex(probe);
      return;
    }
    if (e.key.length === 1 && /[a-zA-Z0-9가-힣]/.test(e.key)) {
      const ch = e.key.toLowerCase();
      for (let offset = 1; offset <= actionable.length; offset++) {
        const idx = (activeIdx + offset) % actionable.length;
        const it = actionable[idx];
        if (!it.disabled && it.label.toLowerCase().startsWith(ch)) {
          focusByActionIndex(idx);
          break;
        }
      }
    }
  };

  let runningIdx = -1;

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={contextMenu.label}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      style={{ left: coords.x, top: coords.y }}
      data-menu-kind="context"
      className="ui-menu fixed z-[100] min-w-[190px] max-w-[300px] max-h-[calc(82dvh/var(--ui-css-zoom,1))] overflow-y-auto py-1"
    >
      {contextMenu.items.map((item, idx) => {
        if (!isActionItem(item)) {
          return <div key={`sep-${idx}`} role="separator" className="ui-menu-sep my-1" />;
        }
        runningIdx += 1;
        const thisIdx = runningIdx;
        const role = item.checked !== undefined ? "menuitemcheckbox" : "menuitem";
        return (
          <button
            key={item.id}
            type="button"
            role={role}
            aria-checked={item.checked}
            aria-disabled={item.disabled || undefined}
            tabIndex={thisIdx === activeIdx ? 0 : -1}
            onMouseEnter={() => {
              if (!item.disabled) setActiveIdx(thisIdx);
            }}
            onClick={() => {
              if (item.disabled) return;
              closeContextMenu(true);
              item.onSelect();
            }}
            className={`ui-menu-item w-full text-left flex items-center gap-2 px-2.5 py-1 text-[11px] ${
              thisIdx === activeIdx ? "is-active" : ""
            } ${item.disabled ? "opacity-45 cursor-default" : ""} ${item.danger ? "text-[var(--ui-danger)]" : ""}`}
          >
            <span className="w-4 flex items-center justify-center shrink-0">
              {item.checked !== undefined ? (
                item.checked ? <SilkIcon name="accept" size={12} /> : null
              ) : item.icon ? (
                <SilkIcon name={item.icon} size={13} />
              ) : null}
            </span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.shortcut && <kbd className="ui-menu-kbd shrink-0 font-mono text-[9.5px] opacity-80">{item.shortcut}</kbd>}
          </button>
        );
      })}
    </div>
  );
}

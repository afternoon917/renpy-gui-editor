import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { computeRovingIndex, isImeComposing, onFocusLeft } from "../../lib/a11y";
import { onModalOpened } from "../../lib/modalState";
import { getCssZoomFactor } from "../../lib/uiScale";
import type { ContextMenuItem } from "../../store/uiOverlayStore";
import { SilkIcon } from "../SilkIcon";

type ActionItem = Extract<ContextMenuItem, { id: string }>;

function isActionItem(item: ContextMenuItem): item is ActionItem {
  return item.type !== "separator";
}

export interface DesktopMenuDef {
  id: string;
  label: string;
  ariaLabel?: string;
  badgeDot?: boolean;
  items: ContextMenuItem[];
}

interface DesktopMenuBarProps {
  menus: DesktopMenuDef[];
  ariaLabel?: string;
}

export function DesktopMenuBar({ menus, ariaLabel = "주 메뉴 바" }: DesktopMenuBarProps) {
  const barId = useId();
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [openToLast, setOpenToLast] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const openMenu = menus.find((m) => m.id === openId) ?? null;
  const openMenuIndex = openMenu ? menus.findIndex((m) => m.id === openMenu.id) : -1;
  const actionable = openMenu ? openMenu.items.filter(isActionItem) : [];

  useLayoutEffect(() => {
    if (!openId || !menuRef.current) return;
    const trigger = triggerRefs.current[openId];
    if (!trigger) return;
    const z = getCssZoomFactor();
    const tRect = trigger.getBoundingClientRect();
    const mRect = menuRef.current.getBoundingClientRect();
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const mw = mRect.width / z;
    const mh = mRect.height / z;
    const tLeft = tRect.left / z;
    const tBottom = tRect.bottom / z;
    const x = Math.min(Math.max(6, tLeft), Math.max(6, vw - mw - 8));
    const y = Math.min(tBottom + 2, Math.max(6, vh - mh - 8));
    setCoords({ x, y });
  }, [openId, openMenu?.items.length]);

  useEffect(() => {
    if (!openId || !openMenu) return;
    const itemsNow = openMenu.items.filter(isActionItem);
    let targetIdx = 0;
    if (openToLast) {
      for (let i = itemsNow.length - 1; i >= 0; i--) {
        if (!itemsNow[i].disabled) {
          targetIdx = i;
          break;
        }
      }
    } else {
      const first = itemsNow.findIndex((i) => !i.disabled);
      targetIdx = first >= 0 ? first : 0;
    }
    setActiveIdx(targetIdx);

    const timer = window.setTimeout(() => {
      const els = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]');
      els?.[targetIdx]?.focus();
    }, 0);

    // A shortcut opened a modal: give focus back first so the modal can restore it on close.
    const stopModalWatch = onModalOpened(() => {
      triggerRefs.current[openId]?.focus();
      setOpenId(null);
    });
    const isInside = (target: Node) =>
      Boolean(menuRef.current?.contains(target)) ||
      Object.values(triggerRefs.current).some((el) => el?.contains(target));
    const stopFocusWatch = onFocusLeft(isInside, () => setOpenId(null));
    const onPointerDown = (e: PointerEvent) => {
      if (!isInside(e.target as Node)) setOpenId(null);
    };
    const onResize = () => setOpenId(null);
    const onBlur = () => setOpenId(null);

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
  }, [openId, openToLast]);

  const closeAndRestore = (restoreId: string | null = openId) => {
    setOpenId(null);
    if (restoreId) {
      window.setTimeout(() => triggerRefs.current[restoreId]?.focus(), 0);
    }
  };

  const switchMenuBy = (delta: number, keepOpen: boolean) => {
    if (menus.length === 0) return;
    const cur = openMenuIndex >= 0 ? openMenuIndex : 0;
    const nextIdx = (cur + delta + menus.length) % menus.length;
    const nextMenu = menus[nextIdx];
    if (!nextMenu) return;
    setOpenToLast(false);
    if (keepOpen) {
      setOpenId(nextMenu.id);
    } else {
      triggerRefs.current[nextMenu.id]?.focus();
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number, id: string) => {
    if (isImeComposing(e)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      setOpenToLast(false);
      setOpenId(id);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      setOpenToLast(true);
      setOpenId(id);
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : -1) + menus.length) % menus.length;
      const nextMenu = menus[nextIdx];
      if (!nextMenu) return;
      if (openId !== null) setOpenId(nextMenu.id);
      else triggerRefs.current[nextMenu.id]?.focus();
      return;
    }
    if (e.key === "Escape" && openId !== null) {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopPropagation();
      closeAndRestore(id);
    }
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopPropagation();
      closeAndRestore();
      return;
    }
    if (e.key === "Tab") {
      setOpenId(null);
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      switchMenuBy(1, true);
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      switchMenuBy(-1, true);
      return;
    }
    const next = computeRovingIndex(activeIdx, actionable.length, e.key, { orientation: "vertical", wrap: true });
    if (next !== null) {
      e.preventDefault();
      e.stopPropagation();
      let probe = next;
      const step = e.key === "ArrowUp" || e.key === "End" ? -1 : 1;
      for (let i = 0; i < actionable.length; i++) {
        if (!actionable[probe]?.disabled) break;
        probe = (probe + step + actionable.length) % actionable.length;
      }
      setActiveIdx(probe);
      const els = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]');
      els?.[probe]?.focus();
    }
  };

  let runningIdx = -1;

  return (
    <>
      <div role="menubar" aria-label={ariaLabel} className="ui-menubar flex items-center gap-0.5 shrink-0">
        {menus.map((m, idx) => {
          const isOpen = openId === m.id;
          return (
            <button
              key={m.id}
              ref={(el) => {
                triggerRefs.current[m.id] = el;
              }}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-controls={isOpen ? `${barId}-${m.id}` : undefined}
              aria-label={m.ariaLabel ?? m.label}
              data-menubar-item={m.id}
              onClick={() => {
                setOpenToLast(false);
                setOpenId((prev) => (prev === m.id ? null : m.id));
              }}
              onMouseEnter={() => {
                if (openId !== null && openId !== m.id) {
                  setOpenToLast(false);
                  setOpenId(m.id);
                }
              }}
              onKeyDown={(e) => handleTriggerKeyDown(e, idx, m.id)}
              className={`win98-plain-btn ui-menubar-item ${isOpen ? "is-open" : ""}`}
            >
              <span>{m.label}</span>
              {m.badgeDot && <span className="ui-menubar-dot" aria-label="저장하지 않은 변경 사항" />}
            </button>
          );
        })}
      </div>

      {openMenu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id={`${barId}-${openMenu.id}`}
            ref={menuRef}
            role="menu"
            aria-label={openMenu.ariaLabel ?? openMenu.label}
            onKeyDown={handleMenuKeyDown}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            style={{ left: coords.x, top: coords.y }}
            className="ui-menu fixed z-[100] min-w-[216px] max-w-[320px] max-h-[calc(82dvh/var(--ui-css-zoom,1))] overflow-y-auto py-1"
          >
            {openMenu.items.map((item, idx) => {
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
                    setOpenId(null);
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
          </div>,
          document.body,
        )}
    </>
  );
}

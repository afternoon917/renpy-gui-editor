import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { computeRovingIndex, isImeComposing, onFocusLeft } from "../../lib/a11y";
import { onModalOpened } from "../../lib/modalState";
import { getCssZoomFactor } from "../../lib/uiScale";
import type { ContextMenuItem } from "../../store/uiOverlayStore";
import { SilkIcon, type SilkIconName } from "../SilkIcon";

type ActionItem = Extract<ContextMenuItem, { id: string }>;

function isActionItem(item: ContextMenuItem): item is ActionItem {
  return item.type !== "separator";
}

interface MenuButtonProps {
  label?: string;
  ariaLabel: string;
  title?: string;
  icon?: SilkIconName;
  align?: "left" | "right";
  className?: string;
  tabIndex?: number;
  showCaret?: boolean;
  items: ContextMenuItem[];
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

export function MenuButton({
  label,
  ariaLabel,
  title,
  icon,
  align = "left",
  className = "win98-btn-compact",
  tabIndex,
  showCaret = true,
  items,
  onKeyDown: externalKeyDown,
}: MenuButtonProps) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [openToLast, setOpenToLast] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [flippedUp, setFlippedUp] = useState(false);

  const actionable = items.filter(isActionItem);

  useLayoutEffect(() => {
    if (!open) {
      setFlippedUp(false);
      return;
    }
    if (!triggerRef.current || !menuRef.current) return;
    const z = getCssZoomFactor();
    const tRect = triggerRef.current.getBoundingClientRect();
    const mRect = menuRef.current.getBoundingClientRect();
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const mw = mRect.width / z;
    const mh = mRect.height / z;
    const tLeft = tRect.left / z;
    const tRight = tRect.right / z;
    const tTop = tRect.top / z;
    const tBottom = tRect.bottom / z;

    const desiredX = align === "right" ? tRight - mw : tLeft;
    const x = Math.min(Math.max(6, desiredX), Math.max(6, vw - mw - 8));
    const spaceBelow = vh - tBottom;
    const openBelow = spaceBelow >= mh + 8 || spaceBelow >= tTop;
    const y = openBelow
      ? Math.min(tBottom + 2, Math.max(6, vh - mh - 8))
      : Math.max(6, tTop - mh - 2);
    setFlippedUp(!openBelow);
    if (!openBelow && typeof menuRef.current.getAnimations === "function") {
      for (const anim of menuRef.current.getAnimations()) {
        if ("transitionProperty" in anim && (anim as CSSTransition).transitionProperty === "transform") {
          anim.cancel();
        }
      }
    }
    setCoords({ x, y });
  }, [open, align, items.length]);

  useEffect(() => {
    if (!open) return;
    const targetIdx = openToLast
      ? Math.max(0, actionable.length - 1)
      : Math.max(0, actionable.findIndex((i) => !i.disabled));
    setActiveIdx(targetIdx);

    const timer = window.setTimeout(() => {
      const els = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]');
      els?.[targetIdx]?.focus();
    }, 0);

    // A shortcut opened a modal: give focus back first so the modal can restore it on close.
    const stopModalWatch = onModalOpened(() => {
      triggerRef.current?.focus();
      setOpen(false);
    });
    const stopFocusWatch = onFocusLeft(
      (target) => Boolean(menuRef.current?.contains(target) || triggerRef.current?.contains(target)),
      () => setOpen(false),
    );
    const onPointerDown = (e: PointerEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onResize = () => setOpen(false);

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      stopModalWatch();
      stopFocusWatch();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, openToLast]);

  const closeAndRestore = () => {
    setOpen(false);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      setOpenToLast(false);
      setOpen(true);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      setOpenToLast(true);
      setOpen(true);
      return;
    }
    externalKeyDown?.(e);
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
      setOpen(false);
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
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        title={title ?? ariaLabel}
        tabIndex={tabIndex}
        onClick={() => {
          setOpenToLast(false);
          setOpen((v) => !v);
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`${className} ${open ? "is-active" : ""}`}
      >
        {icon && <SilkIcon name={icon} size={13} />}
        {label && <span>{label}</span>}
        {showCaret && <span className="text-[9px] leading-none opacity-80 ml-0.5">▾</span>}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            aria-label={ariaLabel}
            onKeyDown={handleMenuKeyDown}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            style={{ left: coords.x, top: coords.y }}
            data-flipped={flippedUp ? "1" : undefined}
            className="ui-menu fixed z-[100] min-w-[196px] max-w-[300px] max-h-[calc(82dvh/var(--ui-css-zoom,1))] overflow-y-auto py-1"
          >
            {items.map((item, idx) => {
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
                    setOpen(false);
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

import { useEffect } from "react";
import { isTextInputElement } from "../lib/a11y";
import { startAutoPreview } from "../lib/autoPreview";
import { useEditorStore } from "../store/editorStore";

/** Auto-preview playback. Mounted once in App so it runs whether or not the timeline pane is shown. */
export function useAutoPreview() {
  const autoPlaying = useEditorStore((s) => s.autoPlaying);
  useEffect(() => {
    if (!autoPlaying) return;
    const stop = startAutoPreview(useEditorStore);
    const pause = () => useEditorStore.getState().setAutoPlaying(false);
    // Clicking into the code or inspector starts an edit even before the cursor line changes.
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest(".cm-editor, #pane-inspector")) pause();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) return;
      if (isTextInputElement(e.target) && !(e.target instanceof HTMLSelectElement)) pause();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      stop();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [autoPlaying]);
}

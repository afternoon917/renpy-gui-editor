import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { useConfirmDialogStore } from "./confirmDialog";

function openModals(): boolean[] {
  const es = useEditorStore.getState();
  return [
    es.settingsOpen,
    es.newProjectOpen,
    es.projectHubOpen,
    es.exportModalOpen,
    Boolean(es.lightboxImage),
    useUiOverlayStore.getState().paletteMode !== null,
    useConfirmDialogStore.getState().request !== null,
  ];
}

export function isAnyModalOpen(): boolean {
  return openModals().some(Boolean) || Boolean(document.querySelector("dialog[open]"));
}

/** Calls back whenever a modal goes from closed to open (menus use this to get out of its way). */
export function onModalOpened(callback: () => void): () => void {
  let prev = openModals();
  const check = () => {
    const next = openModals();
    const opened = next.some((open, i) => open && !prev[i]);
    prev = next;
    if (opened) callback();
  };
  const stops = [
    useEditorStore.subscribe(check),
    useUiOverlayStore.subscribe(check),
    useConfirmDialogStore.subscribe(check),
  ];
  return () => stops.forEach((stop) => stop());
}

import { create } from "zustand";

export type ConfirmResult = boolean | "save" | "discard" | "cancel" | void;

export interface ConfirmRequest {
  mode: "confirm" | "unsaved" | "alert";
  title: string;
  message: string;
  confirmLabel?: string;
  saveLabel?: string;
  discardLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (result: ConfirmResult) => void;
}

interface ConfirmDialogState {
  request: ConfirmRequest | null;
  setRequest: (req: ConfirmRequest | null) => void;
}

export const useConfirmDialogStore = create<ConfirmDialogState>((set) => ({
  request: null,
  setRequest: (request) => set({ request }),
}));

let hostMountedCount = 0;
export type ConfirmTestHandler = (
  req: Omit<ConfirmRequest, "resolve">,
) => ConfirmResult | Promise<ConfirmResult>;
let testHandler: ConfirmTestHandler | null = null;

export function registerConfirmDialogHost(): () => void {
  hostMountedCount += 1;
  return () => {
    hostMountedCount = Math.max(0, hostMountedCount - 1);
  };
}

export function setConfirmTestHandler(handler: ConfirmTestHandler | null): void {
  testHandler = handler;
}

function defaultForMode(mode: ConfirmRequest["mode"]): ConfirmResult {
  if (mode === "unsaved") return "cancel";
  if (mode === "confirm") return false;
  return undefined;
}

/** 열려 있는 확인 창이 닫힐 때까지 기다린다. 이어지는 다른 확인 창이 먼저 뜨도록 한 틱 양보한다. */
async function waitForIdleDialog(): Promise<void> {
  while (useConfirmDialogStore.getState().request !== null) {
    await new Promise<void>((resolve) => {
      const stop = useConfirmDialogStore.subscribe((s) => {
        if (s.request !== null) return;
        stop();
        setTimeout(resolve, 0);
      });
    });
  }
}

function enqueueDialog(req: Omit<ConfirmRequest, "resolve">): Promise<ConfirmResult> {
  if (testHandler) {
    return Promise.resolve(testHandler(req));
  }
  if (hostMountedCount === 0) {
    // Headless fallback (e.g. Vitest without mounted <ConfirmDialog />).
    // Never treat a Promise returned by tauri-plugin-dialog as truthy.
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      if (req.mode === "confirm") {
        const res: unknown = window.confirm(req.message);
        return Promise.resolve(typeof res === "boolean" ? res : false);
      }
      if (req.mode === "unsaved") {
        const saveRes: unknown = window.confirm(req.message);
        if (typeof saveRes !== "boolean") return Promise.resolve("cancel");
        if (saveRes) return Promise.resolve("save");
        const discardRes: unknown = window.confirm("저장하지 않은 변경 사항을 버릴까요?");
        return Promise.resolve(discardRes === true ? "discard" : "cancel");
      }
    }
    return Promise.resolve(defaultForMode(req.mode));
  }
  if (useConfirmDialogStore.getState().request !== null) {
    return Promise.resolve(defaultForMode(req.mode));
  }
  return new Promise<ConfirmResult>((resolve) => {
    useConfirmDialogStore.getState().setRequest({ ...req, resolve });
  });
}

export async function confirmAction(opts: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  const res = await enqueueDialog({ mode: "confirm", ...opts });
  return res === true;
}

export async function confirmUnsaved(opts: {
  title: string;
  message: string;
  saveLabel?: string;
  discardLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** 다른 확인 창이 열려 있으면 자동 취소하지 않고 차례를 기다린다. */
  wait?: boolean;
}): Promise<"save" | "discard" | "cancel"> {
  const { wait, ...req } = opts;
  if (wait) await waitForIdleDialog();
  const res = await enqueueDialog({ mode: "unsaved", ...req });
  if (res === "save" || res === "discard" || res === "cancel") return res;
  return "cancel";
}

export async function alertNotice(opts: {
  title: string;
  message: string;
  confirmLabel?: string;
}): Promise<void> {
  await enqueueDialog({ mode: "alert", ...opts });
}

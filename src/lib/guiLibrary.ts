import { scaleGuiSpec } from "./guiDesign";
import type { GuiThemeSpec } from "./types";

export type PersonalPreset = {
  name: string;
  updated: number;
  spec: GuiThemeSpec;
  css: string;
};

export function personalDesign(preset: PersonalPreset, current: GuiThemeSpec) {
  const spec = scaleGuiSpec(preset.spec, current.resolution);
  // 저장할 때의 프로젝트 gui.rpy에서 읽은 값은 다른 프로젝트에 쓰지 않습니다.
  delete spec.sourceDefines;
  return spec;
}

// The studio is shared by projects. IndexedDB can store the embedded images
// without the localStorage quota or changing a project's game directory.
async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("renpy-studio-gui", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("presets", { keyPath: "name" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("presets", mode);
      const request = action(tx.objectStore("presets"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function listPresets(): Promise<PersonalPreset[]> {
  const rows = await transaction("readonly", (store) => store.getAll());
  return rows.sort((a, b) => b.updated - a.updated);
}
export function savePreset(preset: PersonalPreset, replace: boolean) {
  return transaction("readwrite", (store) => (replace ? store.put(preset) : store.add(preset)));
}
export function deletePreset(name: string) {
  return transaction("readwrite", (store) => store.delete(name));
}

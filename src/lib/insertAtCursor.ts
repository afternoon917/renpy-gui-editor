import { useEditorStore } from "../store/editorStore";
import { useUiOverlayStore } from "../store/uiOverlayStore";
import { computeInsertPosition } from "./insertPosition";
import type { BlockKind } from "./types";

export const CANNOT_INSERT_MESSAGE =
  "현재 커서 위치에는 장면 코드를 넣을 수 없습니다. 라벨 안쪽 줄로 커서를 옮긴 뒤 다시 시도하세요.";

/** 커서 근처에서 장면 문장을 넣을 수 있는 자리에 삽입한다. 실패하면 아무것도 바꾸지 않고 이유를 돌려준다. */
export async function insertKindAtCursor(kind: BlockKind): Promise<{ ok: boolean; message: string }> {
  const { activeFile, content, cursorLine, applyEdit, setStatus } = useEditorStore.getState();
  const pos = activeFile ? computeInsertPosition(content, cursorLine) : null;
  if (!pos) {
    const message = activeFile ? CANNOT_INSERT_MESSAGE : "코드를 넣을 스크립트 파일을 먼저 여세요.";
    setStatus(message);
    useUiOverlayStore.getState().announce(message);
    return { ok: false, message };
  }
  const ok = await applyEdit(
    { op: "insert_kind_after", after_line: pos.afterLine, indent: pos.indent, kind },
    pos.afterLine + 1,
  );
  if (!ok) return { ok, message: "스크립트에 삽입하지 못했습니다. 상태 표시줄을 확인하세요." };
  if (pos.note) setStatus(`${pos.note} (L${pos.afterLine + 1})`);
  return { ok, message: pos.note ?? "" };
}

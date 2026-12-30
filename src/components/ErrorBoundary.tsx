import { Component, type ErrorInfo, type ReactNode } from "react";
import { useEditorStore } from "../store/editorStore";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  copied: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): State {
    return { error, copied: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Ren'Py Studio ErrorBoundary]", error, info);
  }

  private handleCopyBuffer = async () => {
    try {
      const content = useEditorStore.getState().content ?? "";
      await navigator.clipboard?.writeText(content);
      this.setState({ copied: true });
    } catch {
      this.setState({ copied: false });
    }
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        className="h-screen w-screen flex items-center justify-center p-6 bg-[var(--ui-bg)] text-[var(--ui-text)]"
      >
        <div className="win98-panel max-w-lg w-full p-5 space-y-3 border border-[var(--ui-border-strong)] bg-[var(--ui-surface)]">
          <h1 className="text-[15px] font-bold text-[var(--ui-danger)]">
            화면을 표시하는 중 오류가 발생했습니다
          </h1>
          <p className="text-[12px] leading-relaxed text-[var(--ui-text)]">
            편집 중인 원고는 메모리에 유지되고 있습니다. 안전을 위해 먼저 클립보드에 복사한 뒤 다시 시도하거나 앱을 새로고침해 주세요.
          </p>
          <pre className="p-2 text-[11px] font-mono overflow-auto max-h-36 bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] text-[var(--ui-danger)] whitespace-pre-wrap break-words">
            {this.state.error.message || String(this.state.error)}
          </pre>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              className="win98-btn-compact win98-btn-primary"
              onClick={() => void this.handleCopyBuffer()}
            >
              {this.state.copied ? "복사 완료" : "미저장 원고 클립보드 복사"}
            </button>
            <button
              type="button"
              className="win98-btn-compact"
              onClick={() => this.setState({ error: null, copied: false })}
            >
              다시 시도
            </button>
            <button
              type="button"
              className="win98-btn-compact"
              onClick={() => window.location.reload()}
            >
              앱 새로고침
            </button>
          </div>
        </div>
      </div>
    );
  }
}

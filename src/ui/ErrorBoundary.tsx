import { Component, type ReactNode } from 'react';

/**
 * If a part of the HUD throws while rendering, show what happened and a way back instead of a blank
 * screen. The game itself (canvas, simulation) keeps running underneath.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; label: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error(`[${this.props.label}] 화면 오류`, error);
  }
  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    return (
      <div className="pointer-events-auto absolute left-1/2 top-4 z-[95] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-rose-300/50 bg-black/85 p-3 text-sm text-parch shadow-2xl">
        <b className="text-rose-200">⚠ 화면을 그리다 오류가 났어요</b> — 게임은 뒤에서 계속 돌아가요.
        <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap text-[11px] text-parch-dim">{String(e.stack ?? e.message).split('\n').slice(0, 6).join('\n')}</pre>
        <div className="mt-2 flex gap-2">
          <button className="rounded-md bg-glow/80 px-3 py-1 font-semibold text-ink" onClick={() => this.setState({ error: null })}>
            다시 그리기
          </button>
          <span className="self-center text-[11px] text-parch-dim">이 문구를 알려 주시면 바로 고칠 수 있어요.</span>
        </div>
      </div>
    );
  }
}

import { useEffect } from 'react';
import { useProject } from '../store/useProject';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl+';

/**
 * Leave the key alone when someone is typing: the browser's own undo inside
 * a text box is what they expect there.
 */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
  if (tag !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(type);
}

/** Handle Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y. Exported for tests. */
export function handleUndoKey(e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  if (isTyping(e.target)) return false;
  const key = e.key.toLowerCase();
  const { undo, redo } = useProject.getState();
  if (key === 'z' && !e.shiftKey) {
    e.preventDefault();
    undo();
    return true;
  }
  if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
    e.preventDefault();
    redo();
    return true;
  }
  return false;
}

export function UndoRedo() {
  const canUndo = useProject((s) => s.canUndo);
  const canRedo = useProject((s) => s.canRedo);
  const undo = useProject((s) => s.undo);
  const redo = useProject((s) => s.redo);

  useEffect(() => {
    window.addEventListener('keydown', handleUndoKey);
    return () => window.removeEventListener('keydown', handleUndoKey);
  }, []);

  return (
    <div className="undo-redo">
      <button
                onClick={undo}
        disabled={!canUndo}
        title={`Undo (${MOD}Z)`}
        aria-label="Undo"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M5.5 3 2.5 6l3 3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M2.5 6h7a4 4 0 0 1 0 8H7" strokeLinecap="round" />
        </svg>
        <span>Undo</span>
      </button>
      <button
                onClick={redo}
        disabled={!canRedo}
        title={`Redo (${IS_MAC ? '⌘⇧Z' : 'Ctrl+Y'})`}
        aria-label="Redo"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M10.5 3l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13.5 6h-7a4 4 0 0 0 0 8H9" strokeLinecap="round" />
        </svg>
        <span>Redo</span>
      </button>
    </div>
  );
}

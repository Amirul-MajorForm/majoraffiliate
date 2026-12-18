'use client';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * Modal dialog: Escape closes, focus moves in and returns on close, background click closes.
 * Rendered into <body>, so a dialog opened from a table cell or a tile does not pick up its styles.
 */
export function Dialog({ title, onClose, children, width = 520 }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input, textarea, select, button:not([data-close])');
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus();
    };
  }, [onClose]);
  const node = (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} ref={ref} tabIndex={-1} style={{ maxWidth: width }}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="x-btn" data-close onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </div>
  );
  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}

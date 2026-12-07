import React, { useRef, useState } from 'react';

// Preview while scrubbing and commit once on release. Keyboard changes commit
// immediately; a drag does not trigger repeated rendering or cloud writes.
export default function ReaderSlider({ min = 1, max, value, onCommit, label = 'Page', suffix = '', onEngage = () => {}, disabled = false }) {
  const [draft, setDraft] = useState(null);
  const pointer = useRef(null);
  const revision = useRef(0);
  const shown = Math.min(max || min, Math.max(min, draft ?? value ?? min));

  const commit = async (next) => {
    const id = ++revision.current;
    setDraft(next);
    try {
      await onCommit(next);
    } finally {
      if (revision.current === id) setDraft(null);
    }
  };

  return (
    <div className="reader-slider flex items-center gap-2 min-w-0">
      <input
        type="range"
        min={min}
        max={max || min}
        step="1"
        value={shown}
        disabled={disabled || !max || max <= min}
        aria-label={label}
        aria-valuetext={`${shown}${suffix} / ${max || min}${suffix}`}
        onFocus={onEngage}
        onPointerDown={event => {
          if (pointer.current !== null) return;
          pointer.current = event.pointerId;
          ++revision.current;
          onEngage();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onChange={event => {
          const next = Number(event.currentTarget.value);
          if (pointer.current !== null) setDraft(next);
          else void commit(next);
        }}
        onPointerUp={event => {
          if (pointer.current !== event.pointerId) return;
          pointer.current = null;
          void commit(Number(event.currentTarget.value));
        }}
        onPointerCancel={() => { pointer.current = null; setDraft(null); }}
        onLostPointerCapture={() => {
          if (pointer.current !== null) { pointer.current = null; setDraft(null); }
        }}
        className="min-w-0 w-full h-9 cursor-pointer accent-indigo-500 disabled:opacity-40"
        style={{ touchAction: 'none' }}
      />
      <output aria-hidden="true" className="shrink-0 text-xs tabular-nums font-medium whitespace-nowrap">{shown}{suffix} / {max || '–'}{suffix}</output>
    </div>
  );
}

import { useState, type ReactNode } from 'react';

// O "?" que abre uma caixinha explicando a função.
export function Help({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="help" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>?</button>
      {open && <div role="note" className="helpbox" style={{ flexBasis: '100%' }}>{children}</div>}
    </>
  );
}

// Focus trap for sheets shown as dialogs (L-9): Tab cycles inside, Escape calls onEscape, focus returns to the opener.
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export interface FocusTrapOptions { onEscape?: () => void; initial?: string }

export function focusTrap(node: HTMLElement, opts: FocusTrapOptions = {}) {
  let o = opts;
  const opener = document.activeElement as HTMLElement | null;
  const items = () => Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.offsetParent !== null || el === document.activeElement);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && o.onEscape) { e.preventDefault(); o.onEscape(); return; }
    if (e.key !== 'Tab') return;
    const L = items();
    if (!L.length) { e.preventDefault(); return; }
    const first = L[0], last = L[L.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  node.addEventListener('keydown', onKey);
  queueMicrotask(() => (node.querySelector<HTMLElement>(o.initial ?? FOCUSABLE) ?? node).focus());
  return {
    update(next: FocusTrapOptions) { o = next; },
    destroy() {
      node.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus();
    },
  };
}

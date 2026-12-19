// Makes a bottom sheet behave like a native one: the page behind stays still, the sheet stays above the keyboard,
// and dragging its top edge down (or pressing Escape) closes it. On wide screens it is a centred dialog without
// the drag handle, so only Escape applies. Use on the backdrop element that holds `.sheet`.
export function bottomSheet(backdrop: HTMLElement, onClose: () => void) {
  const sheet = backdrop.querySelector<HTMLElement>('.sheet');
  const root = document.documentElement;
  const vv = window.visualViewport;
  const GRAB = 64, CLOSE_AT = 90;   // px from the sheet's top edge that can be dragged; px of drag that closes it
  let startY: number | null = null;
  let dy = 0;

  const fit = () => {
    if (!vv) return;
    const hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    backdrop.style.setProperty('--kb', (vv.scale > 1.01 ? 0 : hidden) + 'px');
  };
  const down = (e: TouchEvent) => {
    if (!sheet || e.touches.length !== 1 || !sheet.querySelector<HTMLElement>('.sheet-handle')?.offsetParent) return;   // a centred dialog has no handle
    const y = e.touches[0].clientY;
    if (y - sheet.getBoundingClientRect().top > GRAB) return;
    startY = y; dy = 0;
    sheet.style.transition = 'none';
  };
  const move = (e: TouchEvent) => {
    if (startY === null || !sheet) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    sheet.style.transform = `translateY(${dy}px)`;
    if (e.cancelable) e.preventDefault();
  };
  const up = () => {
    if (startY === null || !sheet) return;
    startY = null;
    sheet.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)';
    if (dy > CLOSE_AT) { sheet.style.transform = 'translateY(100%)'; setTimeout(onClose, 160); }
    else sheet.style.transform = '';
  };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };

  root.classList.add('sheet-open');
  fit();
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);
  window.addEventListener('keydown', key);
  sheet?.addEventListener('touchstart', down, { passive: true });
  sheet?.addEventListener('touchmove', move, { passive: false });
  sheet?.addEventListener('touchend', up);
  sheet?.addEventListener('touchcancel', up);

  return {
    destroy() {
      root.classList.remove('sheet-open');
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      window.removeEventListener('keydown', key);
    },
  };
}

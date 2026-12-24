import { useLayoutEffect, useRef } from 'react';

// Shrinks wide content so all of it shows at once, without sideways scrolling. Printing is not affected.
export default function FitWidth({ children, min = 0.3, className = '' }) {
  const outer = useRef(null);
  const inner = useRef(null);
  useLayoutEffect(() => {
    const o = outer.current, i = inner.current;
    if (!o || !i) return undefined;
    let busy = false;
    const fit = () => {
      if (busy) return;
      busy = true;
      i.style.zoom = '1';
      const w = i.scrollWidth, cw = o.clientWidth;
      i.style.zoom = w > cw && cw > 0 ? String(Math.max(min, cw / w)) : '1';
      requestAnimationFrame(() => { busy = false; });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(o);
    const mo = new MutationObserver(fit);
    mo.observe(i, { childList: true, subtree: true, characterData: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [min]);
  return <div ref={outer} className={`fit-outer ${className}`}><div ref={inner} className="fit-inner">{children}</div></div>;
}

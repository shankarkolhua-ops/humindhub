'use client';
import { useRef } from 'react';

// Pointer-driven 3D tilt for cards. No effect on touch devices or with reduced motion (CSS).
export default function Tilt({ as: Tag = 'div', className = '', max = 6, children, ...rest }) {
  const ref = useRef(null);
  const move = (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = ref.current; const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg) translateZ(0)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ''; };
  return <Tag ref={ref} className={'tilt ' + className} onPointerMove={move} onPointerLeave={leave} {...rest}>{children}</Tag>;
}

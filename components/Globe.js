'use client';
import { useEffect, useRef } from 'react';

// Lightweight 3D "knowledge network" globe: points on a sphere, perspective-projected onto a 2D
// canvas. No WebGL/three.js dependency (~2 KB). Decorative only (aria-hidden). Pauses when
// off-screen or the tab is hidden; renders a single static frame under prefers-reduced-motion.
// `lit` highlights that many nodes (e.g. a real count passed by the caller); never invented data.
export default function Globe({ points = 420, lit = 0, speed = 1, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const N = Math.max(40, Math.min(points, 900));
    const pts = [];
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), t = ga * i;
      pts.push([Math.cos(t) * r, y, Math.sin(t) * r]);
    }
    // Deterministic pseudo-random choice of which nodes are lit.
    const litSet = new Set(); let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    while (litSet.size < Math.min(lit, N)) litSet.add(Math.floor(rnd() * N));
    // Link each point to its two nearest neighbours.
    const links = [];
    for (let i = 0; i < N; i += 2) {
      let best = [-1, -1], bd = [9, 9];
      for (let j = 0; j < N; j++) {
        if (j === i) continue;
        const d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2 + (pts[i][2] - pts[j][2]) ** 2;
        if (d < bd[0]) { bd = [d, bd[0]]; best = [j, best[0]]; } else if (d < bd[1]) { bd[1] = d; best[1] = j; }
      }
      links.push([i, best[0]], [i, best[1]]);
    }
    let colors = {};
    const readColors = () => {
      const s = getComputedStyle(document.documentElement);
      colors = { a: s.getPropertyValue('--ac').trim() || '#34d399', v: s.getPropertyValue('--vi').trim() || '#a78bfa', c: s.getPropertyValue('--cy').trim() || '#38bdf8' };
    };
    readColors();
    const mo = new MutationObserver(readColors); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    let w = 0, h = 0, dpr = 1;
    const resize = () => {
      const r = cv.getBoundingClientRect(); dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(() => { resize(); if (reduce) draw(0.6); }); ro.observe(cv);
    let raf = 0, visible = true, angle = 0.6, last = 0;
    const tilt = 0.38;
    const proj = new Array(N);
    function draw(a) {
      ctx.clearRect(0, 0, w, h);
      const R = Math.min(w, h) * 0.42, cx = w / 2, cy = h / 2, cosA = Math.cos(a), sinA = Math.sin(a), cosT = Math.cos(tilt), sinT = Math.sin(tilt);
      for (let i = 0; i < N; i++) {
        const [x, y, z] = pts[i];
        const x1 = x * cosA + z * sinA, z1 = -x * sinA + z * cosA;
        const y2 = y * cosT - z1 * sinT, z2 = y * sinT + z1 * cosT;
        const p = 2.6 / (2.6 - z2);
        proj[i] = [cx + x1 * R * p, cy + y2 * R * p, z2];
      }
      ctx.lineWidth = 0.7;
      for (const [i, j] of links) {
        if (j < 0) continue;
        const A = proj[i], B = proj[j], depth = (A[2] + B[2]) / 2;
        ctx.globalAlpha = Math.max(0, 0.06 + depth * 0.22);
        ctx.strokeStyle = colors.c; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
      }
      for (let i = 0; i < N; i++) {
        const [px, py, z] = proj[i]; const on = litSet.has(i);
        ctx.globalAlpha = Math.max(0.08, 0.35 + z * 0.65);
        ctx.fillStyle = on ? colors.a : colors.v;
        ctx.beginPath(); ctx.arc(px, py, (on ? 2.6 : 1.4) * (1 + z * 0.35), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    const loop = (t) => {
      if (!visible) { raf = 0; return; }
      const dt = last ? Math.min(t - last, 50) : 16; last = t;
      angle += dt * 0.00012 * speed; draw(angle);
      raf = requestAnimationFrame(loop);
    };
    const start = () => { if (!raf && !reduce) { last = 0; raf = requestAnimationFrame(loop); } };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting && !document.hidden; if (visible) start(); });
    io.observe(cv);
    const onVis = () => { visible = !document.hidden; if (visible) start(); };
    document.addEventListener('visibilitychange', onVis);
    draw(angle); start();
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', onVis); };
  }, [points, lit, speed]);
  return <div className="globe-wrap" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}><canvas ref={ref} /></div>;
}

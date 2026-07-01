import { useEffect, useRef } from 'react';

// Deep-space dust: ~200 slowly drifting particles in subtle purple/blue, on a
// fixed full-screen canvas behind everything. The only ambient color in VORACLE.
export default function ParticleField({ count = 200 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let raf;
    let w = 0;
    let h = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let particles = [];

    const HUES = [248, 256, 224, 270]; // indigo / violet / blue

    function rand(a, b) {
      return a + Math.random() * (b - a);
    }

    function makeParticles() {
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: rand(-0.12, 0.12),
        vy: rand(-0.12, 0.12),
        r: rand(0.4, 2.0),
        a: rand(0.06, 0.4),
        hue: HUES[(Math.random() * HUES.length) | 0],
        tw: rand(0.002, 0.01), // twinkle speed
        tp: Math.random() * Math.PI * 2, // twinkle phase
      }));
    }

    function resize() {
      w = window.innerWidth;
      h = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      makeParticles();
    }

    function frame() {
      ctx.clearRect(0, 0, w, h);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.tp += p.tw;
        // wrap around edges
        if (p.x < -5) p.x = w + 5;
        else if (p.x > w + 5) p.x = -5;
        if (p.y < -5) p.y = h + 5;
        else if (p.y > h + 5) p.y = -5;

        const twinkle = 0.65 + 0.35 * Math.sin(p.tp);
        const alpha = p.a * twinkle;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${p.hue}, 70%, 72%, ${alpha})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }

    resize();
    frame();
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [count]);

  return <canvas ref={canvasRef} className="voracle-bg" aria-hidden="true" />;
}

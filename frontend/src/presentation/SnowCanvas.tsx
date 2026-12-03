import { useEffect, useRef } from 'react';

interface SnowCanvasProps {
  intensity?: 'light' | 'snowing';
  disabled?: boolean;
}

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  driftPhase: number;
}

/**
 * Restrained early-spring snow particle overlay for outdoor Ink-Pine stages.
 * Automatically pauses on hidden tabs and disables under reduced-motion preference.
 */
export function SnowCanvas({ intensity = 'light', disabled = false }: SnowCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let lastTime = performance.now();

    const flakeCount = intensity === 'snowing' ? 42 : 20;
    const flakes: Flake[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    for (let i = 0; i < flakeCount; i += 1) {
      flakes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: intensity === 'snowing' ? 1.1 + Math.random() * 1.9 : 0.9 + Math.random() * 1.3,
        vy: intensity === 'snowing' ? 18 + Math.random() * 24 : 11 + Math.random() * 15,
        vx: -8 - Math.random() * 10,
        alpha: intensity === 'snowing' ? 0.24 + Math.random() * 0.34 : 0.14 + Math.random() * 0.22,
        driftPhase: Math.random() * Math.PI * 2
      });
    }

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const frame = (now: number) => {
      if (document.visibilityState === 'hidden') {
        lastTime = now;
        rafId = requestAnimationFrame(frame);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.driftPhase += dt * 0.9;
        f.x += (f.vx + Math.sin(f.driftPhase) * 6) * dt;
        f.y += f.vy * dt;

        if (f.y > height + 6) {
          f.y = -6;
          f.x = Math.random() * (width + 40);
        }
        if (f.x < -8) {
          f.x = width + 6;
        }

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(245, 241, 232, ${f.alpha.toFixed(2)})`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [intensity, disabled]);

  if (disabled) return null;

  return <canvas ref={canvasRef} className="stage-snow-canvas" aria-hidden="true" />;
}

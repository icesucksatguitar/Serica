import React, { useEffect, useState } from 'react';

/** Developer HUD shown in the bottom-right corner when Settings > Performance > Frame-rate overlay is on. */
export const FpsOverlay: React.FC = () => {
  const [fps, setFps] = useState(60);
  const [longTasks, setLongTasks] = useState(0);
  const [maxTaskMs, setMaxTaskMs] = useState(0);

  useEffect(() => {
    let frames = 0;
    let lastReport = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      frames++;
      const dt = now - lastReport;
      if (dt >= 500) {
        setFps(Math.round((frames * 1000) / dt));
        frames = 0;
        lastReport = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    let obs: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        obs = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          if (!entries.length) return;
          setLongTasks((n) => n + entries.length);
          for (const e of entries) {
            if (e.duration > 50) {
              setMaxTaskMs((prev) => Math.max(prev, Math.round(e.duration)));
            }
          }
        });
        obs.observe({ entryTypes: ['longtask'] });
      } catch {
        obs = null;
      }
    }

    return () => {
      cancelAnimationFrame(rafId);
      obs?.disconnect();
    };
  }, []);

  return (
    <div className="fps-overlay-hud" aria-label="Frame-rate and long-task developer overlay">
      <span>{fps} FPS</span>
      <span className="fps-sep" aria-hidden="true">·</span>
      <span>Long tasks: {longTasks}</span>
      {maxTaskMs > 0 && <span className="fps-max"> (max {maxTaskMs}ms)</span>}
    </div>
  );
};

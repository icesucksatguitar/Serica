import React, { useEffect } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { LiquidMetalCanvas } from './LiquidMetalCanvas';
import { useViewportOverlay } from '../hooks/useViewportOverlay';

export interface UpdateIntroProps {
  open: boolean;
  version: string;
  notes: { title: string; text: string }[];
  onDone: () => void;
}

export const UpdateIntro: React.FC<UpdateIntroProps> = ({ open, version, notes, onDone }) => {
  useViewportOverlay(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        onDone();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onDone]);

  if (!open) return null;

  return (
    <div className="liquid-intro-overlay" role="dialog" aria-modal="true" aria-labelledby="update-intro-title">
      <LiquidMetalCanvas />
      <div className="liquid-intro-scrim" aria-hidden="true" />
      <div className="liquid-glass-card">
        <div className="liquid-glass-eyebrow">
          <Sparkles size={13} aria-hidden="true" />
          <span>Serica {version}</span>
        </div>
        <h1 id="update-intro-title" className="liquid-glass-title">
          Refined in motion.
        </h1>
        <p className="liquid-glass-subtitle">
          A calmer, more cohesive release designed around liquid glass and seamless transitions.
        </p>
        {notes.length > 0 && (
          <div className="liquid-glass-notes">
            {notes.slice(0, 4).map((item) => (
              <div key={item.title} className="liquid-glass-note">
                <h2>{item.title}</h2>
                <p>{item.text}</p>
              </div>
            ))}
          </div>
        )}
        <div className="liquid-glass-foot">
          <button type="button" className="liquid-glass-btn" onClick={onDone}>
            <span>Continue to Serica</span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default UpdateIntro;

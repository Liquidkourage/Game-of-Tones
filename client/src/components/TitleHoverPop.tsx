import React, { useState } from 'react';
import { createPortal } from 'react-dom';

export type TitlePop = {
  title: string;
  detail?: string;
  x: number;
  y: number;
};

const finePointer = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export function useTitlePop() {
  const [pop, setPop] = useState<TitlePop | null>(null);
  const show = (event: React.MouseEvent<HTMLElement>, title: string, detail?: string) => {
    const text = title.trim();
    if (!text || text === 'FREE' || !finePointer()) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setPop({
      title: text,
      detail: detail?.trim() || undefined,
      x: rect.left + rect.width / 2,
      y: rect.top,
    });
  };
  const hide = () => setPop(null);
  return { pop, show, hide };
}

/** Full song title above a truncated card square. Desktop pointer only. */
export const TitleHoverPopLayer: React.FC<{ pop: TitlePop | null }> = ({ pop }) => {
  if (!pop || typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="title-hover-pop"
      role="tooltip"
      style={{ left: pop.x, top: pop.y }}
    >
      <div className="title-hover-pop__title">{pop.title}</div>
      {pop.detail ? <div className="title-hover-pop__detail">{pop.detail}</div> : null}
    </div>,
    document.body,
  );
};

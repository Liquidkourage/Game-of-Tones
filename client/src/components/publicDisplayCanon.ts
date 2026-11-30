/**
 * Public display design canvas — always author/layout as 1920×1080.
 * The stage is uniformly scaled into the real viewport (letterbox/pillarbox).
 * Prefer cqh/cqw/cqmin/cqmax inside the stage (container-type: size) instead of vh/vw.
 */

import type { CSSProperties } from 'react';

export const PUBLIC_DISPLAY_DESIGN_WIDTH = 1920;
export const PUBLIC_DISPLAY_DESIGN_HEIGHT = 1080;

export type PublicDisplayStageLayout = {
  scale: number;
  offsetX: number;
  offsetY: number;
  style: CSSProperties;
};

/** Fit 1920×1080 into the window; center with bars. */
export function computePublicDisplayStageLayout(
  viewportWidth: number,
  viewportHeight: number,
): PublicDisplayStageLayout {
  const vw = Math.max(0, viewportWidth || 0);
  const vh = Math.max(0, viewportHeight || 0);
  if (vw <= 0 || vh <= 0) {
    return {
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      style: {
        width: PUBLIC_DISPLAY_DESIGN_WIDTH,
        height: PUBLIC_DISPLAY_DESIGN_HEIGHT,
        transform: 'translate(0px, 0px) scale(1)',
        transformOrigin: 'top left',
      },
    };
  }
  const scale = Math.min(vw / PUBLIC_DISPLAY_DESIGN_WIDTH, vh / PUBLIC_DISPLAY_DESIGN_HEIGHT);
  const offsetX = (vw - PUBLIC_DISPLAY_DESIGN_WIDTH * scale) / 2;
  const offsetY = (vh - PUBLIC_DISPLAY_DESIGN_HEIGHT * scale) / 2;
  return {
    scale,
    offsetX,
    offsetY,
    style: {
      width: PUBLIC_DISPLAY_DESIGN_WIDTH,
      height: PUBLIC_DISPLAY_DESIGN_HEIGHT,
      transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})`,
      transformOrigin: 'top left',
    },
  };
}

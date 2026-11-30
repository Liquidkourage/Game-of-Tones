import React, { useEffect, useState } from 'react';
import {
  computePublicDisplayStageLayout,
  type PublicDisplayStageLayout,
} from './publicDisplayCanon';

type Props = {
  children: React.ReactNode;
  /** Extra class on the outer letterbox (e.g. connect screen). */
  className?: string;
};

/**
 * Locks public display layout to a 1920×1080 design stage and scales it
 * uniformly into the real window (same composition on every device).
 */
const PublicDisplayCanonShell: React.FC<Props> = ({ children, className }) => {
  const [layout, setLayout] = useState<PublicDisplayStageLayout>(() =>
    computePublicDisplayStageLayout(
      typeof window !== 'undefined' ? window.innerWidth : 1920,
      typeof window !== 'undefined' ? window.innerHeight : 1080,
    ),
  );

  useEffect(() => {
    const update = () => {
      setLayout(computePublicDisplayStageLayout(window.innerWidth, window.innerHeight));
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, []);

  return (
    <div
      className={['public-display-viewport', className].filter(Boolean).join(' ')}
      data-pd-canon="1920x1080"
    >
      <div className="public-display-stage" style={layout.style}>
        {children}
      </div>
    </div>
  );
};

export default PublicDisplayCanonShell;

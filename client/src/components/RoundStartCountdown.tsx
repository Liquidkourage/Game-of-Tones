import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import './RoundStartCountdown.css';

/** Future server timestamp, or null when the countdown should stay hidden. */
export function roundStartCountdownEndsAtFromPayload(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const endsAt = Number(raw);
  if (!Number.isFinite(endsAt) || endsAt <= Date.now()) return null;
  return endsAt;
}

/**
 * Centered 5-4-3-2-1 before the first song. The number follows the server end time
 * so the venue screen and phones land together.
 */
const RoundStartCountdown: React.FC<{ endsAt: number | null }> = ({ endsAt }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (endsAt == null || endsAt <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  if (endsAt == null || endsAt <= now) return null;
  const seconds = Math.max(1, Math.ceil((endsAt - now) / 1000));

  return createPortal(
    <div
      className="round-start-countdown"
      role="dialog"
      aria-modal="true"
      aria-label={`DJ Louie says get ready! Starting in ${seconds}`}
    >
      <div className="round-start-countdown__card">
        <h2 className="round-start-countdown__headline">DJ Louie says get ready!</h2>
        <video
          className="round-start-countdown__art"
          src={`${process.env.PUBLIC_URL || ''}/round-start-dj-dog.mp4?v=5`}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          aria-hidden="true"
        />
        <div className="round-start-countdown__count" aria-hidden="true">
          {seconds}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default RoundStartCountdown;

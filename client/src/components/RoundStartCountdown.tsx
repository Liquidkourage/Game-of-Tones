import React, { useEffect, useRef, useState } from 'react';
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
const RoundStartCountdown: React.FC<{ endsAt: number | null; venue?: boolean }> = ({
  endsAt,
  venue = false,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (endsAt == null || endsAt <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || endsAt == null || endsAt <= Date.now()) return;
    const play = video.play();
    if (play) play.catch(() => {});
  }, [endsAt]);

  if (endsAt == null || endsAt <= now) return null;
  const seconds = Math.max(1, Math.ceil((endsAt - now) / 1000));

  return createPortal(
    <div
      className={venue ? 'round-start-countdown round-start-countdown--venue' : 'round-start-countdown'}
      role="dialog"
      aria-modal="true"
      aria-label={`DJ Louie says get ready! Starting in ${seconds}`}
    >
      <div className="round-start-countdown__card">
        <h2 className="round-start-countdown__headline">DJ Louie says get ready!</h2>
        <video
          ref={videoRef}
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

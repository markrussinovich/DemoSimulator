import { useCallback, useEffect, useState } from 'react';
import type { PlaybackResult, PresentationSession } from '../../shared/model';
import { Player } from './Player';

export function Audience() {
  const [session, setSession] = useState<PresentationSession | null>(null);
  useEffect(() => { void window.demo.currentPresentation().then(setSession); }, []);
  const id = session?.id;
  const exit = useCallback((result: PlaybackResult) => {
    if (id) void window.demo.finishPresentation(id, result);
  }, [id]);
  const transitionFinished = useCallback(() => setSession(current => current ? { ...current, transitionImage: undefined } : null), []);
  return session ? <Player projects={session.videos} audienceId={session.id} initialFocus={session.focused}
    returnOnEnd={session.returnOnEnd} controlsEnabled={session.local === true}
    pauseIndicatorEnabled={session.pauseIndicatorEnabled} pauseIndicatorOnAnyPause={session.pauseIndicatorOnAnyPause}
    startPaused={session.startPaused} transitionImage={session.transitionImage} transitionFinished={transitionFinished}
    exit={exit} /> : <div className="stage" />;
}

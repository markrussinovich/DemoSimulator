import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { PresentationCommand, PresentationSession, PresentationState } from '../../shared/model';

export function usePresentation(session: PresentationSession | null, preview: RefObject<HTMLVideoElement | null>, onError: (message: string) => void) {
  const [receivedState, setState] = useState<PresentationState | null>(null);
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const state: PresentationState = receivedState?.id === session?.id && receivedState ? receivedState :
    { id: session?.id ?? '', index: 0, state: 'loading', position: 0, error: '' };
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    if (!session) return;
    let active = true, received = false;
    const unsubscribe = window.demo.onPresentationState(value => {
      if (value.id === session.id) { received = true; setState(value); }
    });
    void window.demo.presentationState(session.id).then(value => {
      if (active && value && !received) setState(value);
    }).catch(error => onError(String(error)));
    return () => { active = false; unsubscribe(); };
  }, [session, onError]);
  const command = useCallback((command: PresentationCommand) => {
    if (session) void window.demo.presentationCommand(session.id, command).catch(error => onError(String(error)));
  }, [session, onError]);
  const stop = useCallback(() => {
    if (!session) return;
    setStoppingId(session.id);
    void window.demo.stopPresentation(session.id).catch(error => { setStoppingId(null); onError(String(error)); });
  }, [session, onError]);
  useEffect(() => {
    if (!session) return;
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
        document.querySelector('dialog[open]')) return;
      if (event.code === 'Escape') { event.preventDefault(); stop(); return; }
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, button, [contenteditable="true"]')) return;
      if (event.code === 'Space' || event.code === 'Enter' || (event.code === 'ArrowRight' && !event.shiftKey)) {
        event.preventDefault(); command({ kind: 'input', input: event.code === 'Space' ? 'space' : 'enter' });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [session, command, stop]);
  const video = session?.videos[state.index];
  useEffect(() => {
    if (!session) return;
    const element = preview.current;
    return () => { element?.pause(); element?.removeAttribute('src'); element?.load(); };
  }, [session, state.index, video?.media, preview]);
  const synchronize = useCallback(() => {
    const element = preview.current;
    if (!session || !video || !element || element.readyState < 2) return;
    const position = Math.max(0, Math.min(state.position, video.duration - .001));
    if (state.state === 'playing') {
      if (element.ended || Math.abs(element.currentTime - position) > .25) element.currentTime = position;
      if (element.paused) void element.play().then(() => {
        if (latest.current.id !== session.id || latest.current.state !== 'playing' || preview.current !== element) element.pause();
      }).catch(() => {});
    } else {
      element.pause();
      if (Math.abs(element.currentTime - position) > .001) element.currentTime = position;
    }
  }, [session, state.state, state.position, video, preview]);
  useEffect(synchronize, [synchronize]);
  const cue = video?.cues.filter(cue => cue.time <= state.position).at(-1);
  const labels = {
    loading: 'Loading video', seeking: 'Seeking', ready: 'Ready to start', playing: 'Playing',
    'manually-paused': 'Paused', 'focus-paused': 'Paused - switched away',
    'cue-paused': `Paused at ${cue?.name ?? 'pause point'}`, 'item-ended': 'Video ended - next video available',
    'playlist-ended': 'Final video ended', error: 'Playback stopped'
  };
  return {
    state, video, command, stop, synchronize, status: labels[state.state],
    stopping: stoppingId === session?.id, unavailable: ['loading', 'seeking', 'error'].includes(state.state)
  };
}

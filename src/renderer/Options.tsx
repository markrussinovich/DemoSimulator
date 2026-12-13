import { useEffect, useRef, useState, type FormEvent } from 'react';
import { playbackOptionsSchema, type PlaybackOptions } from '../shared/model';

export function Options({ initial, save, close }: {
  initial: PlaybackOptions; save: (options: PlaybackOptions) => Promise<void>; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const [delay, setDelay] = useState(String(initial.powerPointDelaySeconds));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      await save(playbackOptionsSchema.parse({ ...draft, powerPointDelaySeconds: Number(delay) }));
      close();
    } catch (error) { setError(String(error)); }
    finally { setSaving(false); }
  };
  const checkbox = (key: keyof Omit<PlaybackOptions, 'powerPointDelaySeconds'>, text: string, disabled = false) =>
    <label className="option-check"><input type="checkbox" checked={draft[key]} disabled={saving || disabled}
      onChange={event => setDraft(value => ({ ...value, [key]: event.target.checked }))} />{text}</label>;
  return <dialog ref={dialog} className="help-dialog options-dialog" aria-labelledby="options-title"
    onCancel={event => { if (saving) event.preventDefault(); else close(); }}>
    <form onSubmit={event => void submit(event)}>
      <h2 id="options-title">Options</h2>
      <fieldset disabled={saving}>
        <legend>Playback</legend>
        {checkbox('fullscreen', 'Fullscreen presentation')}
        {checkbox('startPaused', 'Start demos paused')}
        <p className="muted">Wait on the first frame until you press Space, Right Arrow, or click. Applies to manual and PowerPoint launches.</p>
        {checkbox('pauseIndicatorEnabled', 'Pause/end indicator')}
        {checkbox('pauseIndicatorOnAnyPause', 'Show indicator on every pause', !draft.pauseIndicatorEnabled)}
        <p className="muted">Includes the initial frame, manual pauses, and switching away. End indicators stay red. Indicators are hidden on a separate audience display.</p>
      </fieldset>
      <fieldset disabled={saving}>
        <legend>PowerPoint</legend>
        {checkbox('powerPointFade', 'Fade from slide into demo')}
        <p className="muted">Fade a temporary snapshot of the slideshow display into the demo over 250 ms. Nothing is saved or uploaded. On macOS, allow Screen Recording in System Settings; unavailable capture falls back to no fade.</p>
        <label className="option-delay">Launch delay (seconds)<input type="number" min="0" max="60" step="0.1" required
          value={delay} onChange={event => setDelay(event.target.value)} /></label>
        <p className="muted">0 switches immediately. Leaving the trigger slide or disarming cancels a pending launch.</p>
      </fieldset>
      <p className="muted">Options are remembered on this computer, not saved in project files. A separate audience display is always fullscreen.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="options-actions"><button type="button" disabled={saving} onClick={close}>Cancel</button>
        <button className="primary" type="submit" disabled={saving}>Save options</button></div>
    </form>
  </dialog>;
}

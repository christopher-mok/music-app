/* global keyboard hsortcuts. ctrl or cmd works */
import { useEffect } from 'react';
import { next, nudgeVolume, prev, toggleMute, togglePlay, toggleRepeat, toggleShuffle } from '../state/crate';

const VOLUME_STEP = 0.1;

/** keyed by `mod+` / `shift+` prefixes & lower-case key */
const SHORTCUTS: Record<string, () => void> = {
  ' ': togglePlay,
  'mod+arrowright': () => next(),
  'mod+arrowleft': prev,
  'mod+s': toggleShuffle,
  'mod+r': toggleRepeat,
  'mod+arrowup': () => nudgeVolume(VOLUME_STEP),
  'mod+arrowdown': () => nudgeVolume(-VOLUME_STEP),
  'mod+shift+arrowdown': toggleMute,
};

/** only volume keys act again while held down */
const REPEATABLE = new Set(['mod+arrowup', 'mod+arrowdown']);

const TYPING = 'input:not([type="range"]), textarea, select, [contenteditable="true"]';
const PRESSABLE = 'button, a, summary';

function onKeyDown(e: KeyboardEvent) {
  if (e.altKey || !(e.target instanceof Element) || e.target.closest(TYPING)) return;
  const combo = `${e.metaKey || e.ctrlKey ? 'mod+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
  const action = SHORTCUTS[combo];
  if (!action || (combo === ' ' && e.target.closest(PRESSABLE))) return;
  // also keeps key from other listener. eg the visualizer's own space and arrow keys
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat || REPEATABLE.has(combo)) action();
}

export function useShortcuts() {
  useEffect(() => {
    // capture phase. runs before any other key handler on page
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
}
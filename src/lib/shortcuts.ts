/* global keyboard shortcuts */
import { useEffect } from 'react';
import { next, nudgeVolume, prev, toggleMute, togglePlay, toggleRepeat, toggleShuffle } from '../state/crate';

const VOLUME_STEP = 0.1;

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

/** where typing expected: shortcuts stay out of way */
const TYPING = 'input:not([type="range"]), textarea, select, [contenteditable="true"]';

function onKeyDown(e: KeyboardEvent) {
  if (e.altKey || !(e.target instanceof Element) || e.target.closest(TYPING)) return;
  const combo = `${e.metaKey || e.ctrlKey ? 'mod+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
  const action = SHORTCUTS[combo];
  if (!action) return;
  // also keeps key from other listeners eg. the visualizer's own Space and arrow keys.
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat || REPEATABLE.has(combo)) action();
}

/**
 * focused button pressed when Space is released, so Space is cancelled
 * there too: it always means play / pause. Enter still presses the button.
 */
function onKeyUp(e: KeyboardEvent) {
  if (e.key === ' ' && e.target instanceof Element && !e.target.closest(TYPING)) e.preventDefault();
}

export function useShortcuts() {
  useEffect(() => {
    // capture phase. so run before any other key handler on the page.
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);
}
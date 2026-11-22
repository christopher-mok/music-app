import { useEffect, useRef, useState } from 'react';
import sheet from '../assets/preset-thumbs.jpg';
import { MOODS, PRESETS, THUMB_COLS, THUMB_ROWS, type Mood } from '../data/visualizerPresets';
import { Icon } from './Icon';

function thumbStyle(cell: number) {
  const x = ((cell % THUMB_COLS) / (THUMB_COLS - 1)) * 100;
  const y = (Math.floor(cell / THUMB_COLS) / (THUMB_ROWS - 1)) * 100;
  return {
    backgroundImage: `url(${sheet})`,
    backgroundSize: `${THUMB_COLS * 100}% ${THUMB_ROWS * 100}%`,
    backgroundPosition: `${x}% ${y}%`,
  };
}

interface Props {
  current: number;
  onPick: (index: number) => void;
  onClose: () => void;
}

/** Side panel (a bottom sheet on phones) for browsing every preset. */
export function PresetPicker({ current, onPick, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [mood, setMood] = useState<Mood | 'All'>('All');
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    search.current?.focus({ preventScroll: true });
    grid.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, []);

  const needle = query.trim().toLowerCase();
  const shown = PRESETS.map((preset, index) => ({ preset, index })).filter(
    ({ preset: p }) =>
      (mood === 'All' || p.mood === mood) &&
      `${p.title} ${p.author} ${p.mood} ${p.key}`.toLowerCase().includes(needle),
  );

  return (
    <aside className="viz-picker" aria-label="Presets">
      <div className="viz-picker-head">
        <h2>Presets</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close presets">
          <Icon name="close" />
        </button>
      </div>
      <input
        ref={search}
        className="viz-search"
        type="search"
        placeholder="Search name, author or mood"
        aria-label="Search presets"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="viz-moods">
        {(['All', ...MOODS] as const).map((m) => (
          <button key={m} className="viz-mood" aria-pressed={m === mood} onClick={() => setMood(m)}>
            {m}
          </button>
        ))}
      </div>
      <div className="viz-grid" ref={grid}>
        {shown.map(({ preset, index }) => (
          <button key={preset.key} className="viz-tile" aria-pressed={index === current} title={preset.key} onClick={() => onPick(index)}>
            <span className="viz-thumb" style={thumbStyle(preset.thumb)} />
            <span className="viz-tile-title">{preset.title}</span>
            <span className="viz-tile-author">{preset.author}</span>
          </button>
        ))}
        {!shown.length && <p className="viz-empty">No presets match that.</p>}
      </div>
    </aside>
  );
}

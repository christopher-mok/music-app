# Crate

A music rating and recommendation app. You rank songs and artists the way Beli ranks restaurants (see Ranking below), search a catalogue of about 10,000 tracks, make playlists and play 30-second Deezer previews.

## Run it

Requires Node 22.13+ and an internet connection for previews. No API keys or Python needed.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The API runs on port 8787 (change it with `API_PORT`).

`npm run build` type-checks `src/` and builds the front end; `server/` is not type-checked. `npm test` runs the server tests. To try the build, run `npm run server` and `npm run preview` in two terminals.

## Code

- `src/`: React app. State and actions are in `state/crate.ts`.
- `server/index.ts`: Express API for the catalogue and preview links.
- `server/userStore.ts`, `server/userRoutes.ts`: saved Elo ratings, 0–10 ratings (shown as five stars with half stars), matchups and playlists (`/api/me`). They are stored in `.data/user.db`, which git ignores. Set `USER_DB` to use another file. Delete the file, or send `DELETE /api/me`, to start over.
- `server/art.ts`: every Deezer lookup, through one rate-limited queue: preview links (`/api/preview`, served first) and album covers and artist pictures (`/api/art`). Each is looked up at Deezer the first time it is shown, and the link is kept in `.data/art.db` (also ignored by git; set `ART_DB` to move it). Items Deezer has no image for keep the generated cover.
- `music_data/`: Python data pipeline, its databases, and the bundle the server reads.

## Ranking

Ranking an item works like Beli, on top of Elo ratings (`src/lib/elo.ts`):

1. You say how you felt: loved it, it was fine, or not for me. Each bucket is an Elo band and a score range (6.7–10, 3.4–6.6, 0–3.3).
2. The item is compared with others in the same bucket by binary search, so a bucket of n items takes about log2(n) picks. "Too close" places it next to the item on screen.
3. It gets an Elo halfway between its new neighbours. The 0–10 score is its position in the band.

"Keep ranking" on the Ratings page deals matchups between items already in the same bucket. These are ordinary Elo updates and cannot move an item out of its bucket; re-rank it to do that.

## Visualizer

The swirl button in the player opens a MilkDrop visualizer ([Butterchurn](https://github.com/jberg/butterchurn)). It has fast motion and flashing light.

Use the arrow keys to change preset, `H` to hold, `B` to browse, `F` for fullscreen and `Esc` to close. The preset list is in `src/data/visualizerPresets.ts`.

## Not real yet

- There are no accounts. Everyone shares one saved user (`currentUser` in `server/userRoutes.ts`), who starts with some items already ranked.
- Recommendations are random picks plus keyword matching, and ignore your ratings.
- The profile's "Rank on Crate" is a made-up formula.

## Changing the data

Requires Python 3.11+. See [music_data/README.md](music_data/README.md) for setup and collection. After changing the data, run this from `music_data/` with its venv active:

```bash
python scripts/split_embeddings_db.py data/music_metadata_100.db
python -m music_data publish
python scripts/gen_api_fixtures.py    # the TS tests fail without this
cd ts
npm install
npm run build
npm test
```

Commit the bundle, fixtures and `ts/dist`. Commit the databases only at milestones: every version stays in git history, and GitHub rejects files over 100 MB.

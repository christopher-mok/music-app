# Crate

A music rating and recommendation app. You rank songs and artists by picking between two at a time (Elo), search a catalogue of about 10,000 tracks, make playlists and play 30-second Deezer previews.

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
- `server/userStore.ts`, `server/userRoutes.ts`: saved Elo ratings, 0–10 ratings, matchups and playlists (`/api/me`). They are stored in `.data/user.db`, which git ignores. Set `USER_DB` to use another file. Delete the file, or send `DELETE /api/me`, to start over.
- `music_data/`: Python data pipeline, its databases, and the bundle the server reads.

## Visualizer

The swirl button in the player opens a MilkDrop visualizer ([Butterchurn](https://github.com/jberg/butterchurn)). It has fast motion and flashing light.

Use the arrow keys to change preset, `H` to hold, `B` to browse, `F` for fullscreen and `Esc` to close. The preset list is in `src/data/visualizerPresets.ts`.

## Not real yet

- There are no accounts. Everyone shares one saved user (`currentUser` in `server/userRoutes.ts`), who starts with some items already ranked.
- Recommendations are random picks plus keyword matching, and ignore your ratings.
- The profile's "Rank on Crate" is a made-up formula.
- Cover art is generated.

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

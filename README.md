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

`npm run test:ui` runs the browser tests in `e2e/` with Playwright, one file per feature: ranking, the player and its keyboard shortcuts, playlists, recommendations, search, navigation, the profile, API failures, and accessibility (an axe scan of each page for WCAG 2.1/2.2 A/AA problems, keyboard navigation, focus, page titles, reflow at 320px, and the visualizer's flashing warning). They start their own servers on ports 8797 and 5183 with an in-memory user that is reset before every test, so your saved ratings are untouched. Cover art and song previews are stubbed (`e2e/helpers.ts`), so the tests never call Deezer and work offline. Import `test` from `./helpers` in new specs to get the reset and stubs. The first time, run `npx playwright install chromium`, or use a browser you already have with `PW_CHANNEL=msedge` or `PW_CHANNEL=chrome` (in PowerShell: `$env:PW_CHANNEL='msedge'; npm run test:ui`). These tests do not replace a manual screen reader pass.

## Code

- `src/`: React app. State and actions are in `state/crate.ts`.
- `server/index.ts`: Express API for the catalogue and preview links.
- `server/userStore.ts`, `server/userRoutes.ts`: saved Elo ratings, matchups and playlists (the app shows each Elo rating as a 0–10 score; the separate 0–10 score routes are no longer used by the app) (`/api/me`). They are stored in `.data/user.db`, which git ignores. Set `USER_DB` to use another file. Delete the file, or send `DELETE /api/me`, to start over.
- `server/recommend.ts`: recommendations (`/api/recommendations`), see Recommendations below.
- `server/tuning.ts`: the user's recommender settings (signal weights and popularity dial), saved with `PUT /api/me/tuning`.
- `server/taste.ts`: "your taste in words" (`/api/taste`), see Tuning and taste below.
- `server/art.ts`: every Deezer lookup, through one rate-limited queue: preview links (`/api/preview`, served first) and album covers and artist pictures (`/api/art`). Each is looked up at Deezer the first time it is shown, and the link is kept in `.data/art.db` (also ignored by git; set `ART_DB` to move it). Items Deezer has no image for keep the generated cover.
- `music_data/`: Python data pipeline, its databases, and the bundle the server reads.

## Ranking

Ranking an item works like Beli, on top of Elo ratings (`src/lib/elo.ts`):

1. You say how you felt: loved it, it was fine, or not for me. Each bucket is an Elo band and a score range (6.7–10, 3.4–6.6, 0–3.3).
2. The item is compared with others in the same bucket by binary search, so a bucket of n items takes about log2(n) picks. "Too close" places it next to the item on screen.
3. It gets an Elo halfway between its new neighbours. The 0–10 score is its position in the band.

"Keep ranking" on the Ratings page deals matchups between items already in the same bucket. These are ordinary Elo updates and cannot move an item out of its bucket; re-rank it to do that.

## Recommendations

Recommendations come from your ratings (`server/recommend.ts`):

1. Seeds: the artists you ranked, plus the artists of songs you ranked. Each gets a weight from its Elo, (Elo − 1500) / 500, clamped to −1…1, so artists you loved pull and "not for me" pushes away.
2. Each seed's similar artists are looked up under four signals: co-listening, audio, genre and text description. Their weights are your own (see Tuning and taste below); the defaults are 0.4, 0.3, 0.2 and 0.1. Each list is scored by rank, since raw scores only compare within one signal.
3. A candidate's score is the sum of what every seed and signal gave it. Artists you ranked are left out, popular artists are cut by your popularity dial (by default up to 15%), the genre chip filters, and words in the prompt that match an artist's name or genres raise its score.
4. One song is drawn at random among the top 10 by score; a playlist takes up to 8 songs, at most 2 per artist, from the top 20.
5. The reason names the two largest parts of the score, such as "people who listen to Portishead also listen to Air". "See the full score" under "Why this?" shows every part as a waterfall: each liked artist's pull split by signal, pushes from artists you disliked, then the popularity and prompt factors, ending at the score.

With fewer than 3 liked artists, or nothing close in the chosen genre, you get a popular pick and the reason says so.

The song feed on the Recommendations page (`/api/recommendations/feed`) never runs out by itself. Each page is 8 songs, one per artist, drawn by score from the top 30 artists, skipping every song already in the feed. An artist's chance is divided by 1 + the number of its songs already in the feed, so the feed keeps moving instead of circling your top match. More load as you scroll near the end, or as playback nears the end when you play from the feed. When the personal picks run out, it carries on with popular songs by artists you haven't rated, and says so.

Home uses the same recommender. "Picked for you" is one song from step 4 and keeps it until you ask for another. "Artists you might like" (`/api/recommendations/artists`) is the top 8 artists by score, with no random draw, each naming the one or two rated artists that added the most to its score. It reloads on every visit to Home and after you rank something. With fewer than 3 liked artists it shows popular artists instead.

## Tuning and taste

The "Tune your recommendations" panel on the Recommendations page changes how the recommender works:

- Four sliders, 0 to 100, one per signal. Only their shares count, so 40/30/20/10 and 4/3/2/1 are the same; 0 turns a signal off.
- A popularity dial from Mainstream (the most popular artist gets up to 50% more) to Deep cuts (it loses up to 90%).
- A preview of the top 5 artists at the settings being dragged, marking any the change brought in (`/api/recommendations/preview`). Settings save shortly after the last change.

"Your taste" on the Profile page (`/api/taste`) has two parts:

- What your ratings say. For each signal, over every pair of rated artists, the rank correlation between how similar the pair is and how close your two ratings are: a signal that scores the artists you rate alike as alike explains your taste. Also the genres you love and avoid (at least 2 rated artists each) and how popular your loved artists are. It needs 6 rated artists.
- How you've tuned it: your mix compared with the defaults, and a note when it disagrees with your ratings.

"Suggest from my ratings" in the panel proposes half the defaults plus half each signal's share of the positive correlations, shown as markers; nothing changes until you accept.

There are no vocal or tempo features in the data, so the taste text says nothing about those.

## Visualizer

The swirl button in the player opens a MilkDrop visualizer ([Butterchurn](https://github.com/jberg/butterchurn)). It has fast motion and flashing light.

Use the arrow keys to change preset, `H` to hold, `B` to browse, `F` for fullscreen and `Esc` to close. The preset list is in `src/data/visualizerPresets.ts`.

## Accounts

- Accounts are optional. With `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN` and `VITE_FIREBASE_PROJECT_ID` in `.env` (from the Firebase console: Project settings > General > Your apps > Web app), people sign in with Google and each has their own data, follows and feed (`server/auth.ts`, `server/social.ts`). Without `.env`, everyone shares one local user. A new user starts with nothing ranked.
- The profile's "Rank on Crate" orders people by how many songs and artists they have ranked.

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

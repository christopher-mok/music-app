/*
 * Tests for cover and artist image lookups (art.ts), over an in-memory cache,
 * a fake catalogue and a fake Deezer. Run with `npm test`.
 */
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { type ArtSource, ArtService, type DeezerArt, sameName } from './art';

const TRACKS: Record<number, { deezerId: string | null; artistId: string; artistName: string }> = {
  1: { deezerId: 'd1', artistId: 'radiohead', artistName: 'Radiohead' },
  2: { deezerId: 'd2', artistId: 'radiohead', artistName: 'Radiohead' },
  3: { deezerId: null, artistId: 'radiohead', artistName: 'Radiohead' },
  4: { deezerId: 'd4', artistId: 'killers', artistName: 'The Killers' },
  5: { deezerId: 'd5', artistId: 'guest', artistName: 'Guest Singer' },
  6: { deezerId: 'd6', artistId: 'guest', artistName: 'Guest Singer' },
};

const source: ArtSource = {
  track: (id) => TRACKS[id] ?? null,
  artistName: (mbid) => Object.values(TRACKS).find((t) => t.artistId === mbid)?.artistName ?? null,
  artistTracks: (mbid) =>
    Object.entries(TRACKS)
      .filter(([, t]) => t.artistId === mbid && t.deezerId)
      .map(([id]) => Number(id)),
};

const pic = (name: string) => `https://img.example/artist/${name}.jpg`;
const cover = (id: string) => `https://img.example/cover/${id}.jpg`;
const prev = (id: string) => `https://audio.example/${id}.mp3`;

let deezer: Record<string, DeezerArt>;
let calls: string[];
let art: ArtService;

beforeEach(() => {
  deezer = {
    d1: { preview: prev('d1'), cover: cover('d1'), artistName: 'Radiohead', artistPicture: pic('radiohead') },
    d2: { preview: prev('d2'), cover: cover('d2'), artistName: 'Radiohead', artistPicture: pic('radiohead') },
    d4: { preview: prev('d4'), cover: cover('d4'), artistName: 'the killers', artistPicture: pic('killers') },
    // Filed under the headline act at Deezer, not our artist.
    d5: { preview: prev('d5'), cover: cover('d5'), artistName: 'Someone Famous', artistPicture: pic('famous') },
    d6: { preview: prev('d6'), cover: cover('d6'), artistName: 'Guest Singer', artistPicture: pic('guest') },
  };
  calls = [];
  art = new ArtService(
    ':memory:',
    source,
    async (id) => {
      calls.push(id);
      return deezer[id] ?? 'missing';
    },
    0,
  );
});

describe('track covers', () => {
  test('a cover is looked up once and then remembered', async () => {
    assert.equal(await art.trackArt(1), cover('d1'));
    assert.equal(await art.trackArt(1), cover('d1'));
    assert.deepEqual(calls, ['d1']);
  });

  test('asking for the same cover twice at once makes one lookup', async () => {
    const [a, b] = await Promise.all([art.trackArt(1), art.trackArt(1)]);
    assert.equal(a, cover('d1'));
    assert.equal(b, cover('d1'));
    assert.deepEqual(calls, ['d1']);
  });

  test('a track with no Deezer id has no cover and costs no lookup', async () => {
    assert.equal(await art.trackArt(3), null);
    assert.equal(await art.trackArt(999), null);
    assert.deepEqual(calls, []);
  });

  test('a track Deezer does not know is remembered as having no cover', async () => {
    delete deezer.d1;
    assert.equal(await art.trackArt(1), null);
    assert.equal(await art.trackArt(1), null);
    assert.deepEqual(calls, ['d1']);
  });

  test('a failed lookup is not remembered, so it is tried again', async () => {
    deezer.d1 = 'retry';
    assert.equal(await art.trackArt(1), null);
    deezer.d1 = { preview: prev('d1'), cover: cover('d1'), artistName: 'Radiohead', artistPicture: null };
    assert.equal(await art.trackArt(1), cover('d1'));
    assert.deepEqual(calls, ['d1', 'd1']);
  });
});

describe('artist pictures', () => {
  test('a song lookup also supplies its artist picture', async () => {
    await art.trackArt(1);
    assert.equal(await art.artistArt('radiohead'), pic('radiohead'));
    assert.deepEqual(calls, ['d1']);
  });

  test('an artist picture is found through one of their tracks', async () => {
    assert.equal(await art.artistArt('killers'), pic('killers'));
    assert.deepEqual(calls, ['d4']);
    assert.equal(await art.trackArt(4), cover('d4'));
    assert.deepEqual(calls, ['d4']);
  });

  test("a track filed under another artist does not supply ours; the next track is tried", async () => {
    assert.equal(await art.artistArt('guest'), pic('guest'));
    assert.deepEqual(calls, ['d5', 'd6']);
  });

  test('no matching track means no picture, remembered', async () => {
    deezer.d6 = deezer.d5;
    assert.equal(await art.artistArt('guest'), null);
    assert.equal(await art.artistArt('guest'), null);
    assert.deepEqual(calls, ['d5', 'd6']);
  });

  test('an unknown artist costs no lookup', async () => {
    assert.equal(await art.artistArt('nobody'), null);
    assert.deepEqual(calls, []);
  });

  test('a failed lookup leaves the artist to be tried again', async () => {
    deezer.d4 = 'retry';
    assert.equal(await art.artistArt('killers'), null);
    deezer.d4 = { preview: prev('d4'), cover: null, artistName: 'The Killers', artistPicture: pic('killers') };
    assert.equal(await art.artistArt('killers'), pic('killers'));
  });
});

describe('previews', () => {
  test('a preview link is looked up, then reused for a while', async () => {
    assert.equal(await art.previewUrl(1), prev('d1'));
    assert.equal(await art.previewUrl(1), prev('d1'));
    assert.deepEqual(calls, ['d1']);
  });

  test('the preview lookup also saves the cover and artist picture', async () => {
    await art.previewUrl(1);
    assert.equal(await art.trackArt(1), cover('d1'));
    assert.equal(await art.artistArt('radiohead'), pic('radiohead'));
    assert.deepEqual(calls, ['d1']);
  });

  test('a cover lookup leaves the preview ready', async () => {
    await art.trackArt(1);
    assert.equal(await art.previewUrl(1), prev('d1'));
    assert.deepEqual(calls, ['d1']);
  });

  test('a song Deezer has no preview for gives null', async () => {
    deezer.d1 = { preview: null, cover: cover('d1'), artistName: 'Radiohead', artistPicture: null };
    assert.equal(await art.previewUrl(1), null);
    assert.equal(await art.previewUrl(3), null);
    assert.equal(await art.previewUrl(999), null);
  });

  test('a failed lookup is reported as retry, not as "no preview", and is not remembered', async () => {
    deezer.d1 = 'retry';
    assert.equal(await art.previewUrl(1), 'retry');
    deezer.d1 = { preview: prev('d1'), cover: null, artistName: 'Radiohead', artistPicture: null };
    assert.equal(await art.previewUrl(1), prev('d1'));
  });

  test('a lookup that throws counts as a failure', async () => {
    const broken = new ArtService(':memory:', source, async () => {
      throw new Error('network down');
    }, 0);
    assert.equal(await broken.previewUrl(1), 'retry');
    assert.equal(await broken.trackArt(2), null);
  });

  test('previews jump ahead of covers that are already waiting', async () => {
    const covers = [art.trackArt(1), art.trackArt(2), art.trackArt(4), art.trackArt(5)];
    const preview = art.previewUrl(6);
    await Promise.all([...covers, preview]);
    // d1 was already under way; the preview goes next, before the other covers.
    assert.deepEqual(calls, ['d1', 'd6', 'd2', 'd4', 'd5']);
  });
});

describe('startup list', () => {
  test('all() returns everything known, including items with no image', async () => {
    await art.trackArt(1);
    await art.trackArt(3);
    assert.deepEqual(art.all(), {
      tracks: { '1': cover('d1'), '3': null },
      artists: { radiohead: pic('radiohead') },
    });
  });
});

describe('sameName', () => {
  test('ignores case, accents, punctuation and a leading "the"', () => {
    assert.ok(sameName('The Killers', 'killers'));
    assert.ok(sameName('Beyoncé', 'BEYONCE'));
    assert.ok(sameName('AC/DC', 'ACDC'));
    assert.ok(!sameName('Radiohead', 'Muse'));
    assert.ok(!sameName('', ''));
  });
});

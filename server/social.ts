/*
 * following other people: who is on Crate, what the people you follow
 * ranked, and what they last played. All reads tables the rest of the
 * app already fills (ratings, plays); only `profiles` and `follows` are new.
 *
 * Mounted at /api/social, behind `requireUser`.
 */
import { type Request, type Response, Router } from 'express';
import { currentUser } from './userRoutes';
import { KINDS, type Kind, type UserStore } from './userStore';

const FEED_LIMIT = 50;

export function socialRoutes(store: UserStore): Router {
  const router = Router();

  const route = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response) => {
    try {
      fn(req, res);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'internal error' });
    }
  };

  /** everything social panels show. in one request. */
  router.get('/', route((req, res) => {
    const me = currentUser(req);
    res.json({
      people: store.people(me),
      feed: store.friendFeed(me, FEED_LIMIT),
      listening: store.friendListening(me),
      standing: store.standing(me),
    });
  }));

  /** how people you follow, and everyone, rate one song or artist. */
  router.get('/ratings/:kind/:id', route((req, res) => {
    const { kind, id } = req.params;
    if (!(KINDS as readonly string[]).includes(kind)) return res.status(400).json({ error: 'unknown kind' });
    res.json(store.ratingsOf(currentUser(req), kind as Kind, id));
  }));

  /** delete account and everything saved for it. */
  router.delete('/account', route((req, res) => {
    store.deleteAccount(currentUser(req));
    res.status(204).end();
  }));

  router.put('/follows/:id', route((req, res) => {
    if (!store.follow(currentUser(req), req.params.id)) return res.status(404).json({ error: 'unknown person' });
    res.status(204).end();
  }));

  router.delete('/follows/:id', route((req, res) => {
    store.unfollow(currentUser(req), req.params.id);
    res.status(204).end();
  }));

  return router;
}

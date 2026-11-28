import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { hallReport } from './hall.js';

/** /api/hall: the seats and the arm, read when asked. */
export const hallApi = new Hono<AuthVars>();
hallApi.use('*', requireUser);

hallApi.get('/', async (c) => c.json(await hallReport()));

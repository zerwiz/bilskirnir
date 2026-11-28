import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { doorsReport } from './doors.js';

/** /api/doors: the house's doors and their state, asked when read. */
export const doorsApi = new Hono<AuthVars>();
doorsApi.use('*', requireUser);

doorsApi.get('/', async (c) => c.json(await doorsReport()));

import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { todoReport } from './todos.js';

/** /api/todos: the home's to-do, read when asked. There is no way to write it from here. */
export const todosApi = new Hono<AuthVars>();
todosApi.use('*', requireUser);

todosApi.get('/', async (c) => c.json(await todoReport()));

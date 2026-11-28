#!/usr/bin/env python3
"""hall-merge.py — bring the conversations and memory of a second hall into the one in use (2026-11-28).

A hall opened from the wrong data home keeps its own database. Nothing in it is thrown away: this copies it into the
hall you use, as past conversations, and leaves the source's database and files as they were.

    python3 scripts/hall-merge.py <from-data-home> <into-data-home>            say what would be copied
    python3 scripts/hall-merge.py <from-data-home> <into-data-home> --apply    copy it

  · agents are matched by id, then the first agent to the first agent, then by name; an unmatched one is added
  · each of its conversations arrives under a generation number below zero, so it can never collide with a new one
  · routines, tasks, memories and skills come along; an agent's memory files are copied beside what is there
  · the target database is backed up first (data/backups/); running it again copies only what is new
  · refused while the target hall's server is running
"""
import os
import shutil
import sqlite3
import sys
import time

CHILD = ('routines', 'tasks', 'memories', 'skills')


def die(msg):
    print('hall-merge: ' + msg, file=sys.stderr)
    sys.exit(1)


def columns(db, table):
    return [r[1] for r in db.execute('PRAGMA table_info(%s)' % table)]


def put(db, table, row):
    """Insert the columns both halls know; a row that is already there stays as it is."""
    cols = [c for c in columns(db, table) if c in row]
    cur = db.execute('INSERT OR IGNORE INTO %s(%s) VALUES (%s)' % (table, ','.join(cols), ','.join('?' * len(cols))),
                     [row[c] for c in cols])
    return cur.rowcount


def running(home):
    try:
        with open(os.path.join(home, 'data', 'run', 'server.pid')) as f:
            pid = int(f.read().strip())
        os.kill(pid, 0)
        return pid
    except (OSError, ValueError):
        return None


def main(argv):
    apply = '--apply' in argv
    args = [a for a in argv if not a.startswith('--')]
    if len(args) != 2:
        die('usage: hall-merge.py <from-data-home> <into-data-home> [--apply]')
    src_home, dst_home = (os.path.realpath(a) for a in args)
    src_file, dst_file = (os.path.join(h, 'data', 'grokbot.db') for h in (src_home, dst_home))
    for f in (src_file, dst_file):
        if not os.path.isfile(f):
            die('no hall database at ' + f)
    if os.path.samefile(src_file, dst_file):
        die('both paths are the same hall')
    if apply and running(dst_home):
        die('the target hall is running (pid %s): stop it first (./stop.sh)' % running(dst_home))

    src = sqlite3.connect('file:%s?mode=ro' % src_file, uri=True)
    src.row_factory = sqlite3.Row
    if apply:
        dst = sqlite3.connect(dst_file)
        os.makedirs(os.path.join(dst_home, 'data', 'backups'), exist_ok=True)
        back = os.path.join(dst_home, 'data', 'backups', 'grokbot-%s.db' % time.strftime('%Y%m%d-%H%M%S'))
        copy = sqlite3.connect(back)
        dst.backup(copy)
        copy.close()
        print('backup\t' + back)
    else:
        # a dry run reads the target and works on a copy in memory, which is thrown away
        real = sqlite3.connect('file:%s?mode=ro' % dst_file, uri=True)
        dst = sqlite3.connect(':memory:')
        real.backup(dst)
        real.close()
    dst.row_factory = sqlite3.Row
    dst.execute('CREATE TABLE IF NOT EXISTS hall_merges (source_bot TEXT, source_generation INTEGER, bot_id TEXT, '
                'generation INTEGER, PRIMARY KEY (source_bot, source_generation))')
    owner = dst.execute('SELECT id FROM users ORDER BY created_at LIMIT 1').fetchone()
    if not owner:
        die('the target hall has no user yet: open it once, then run this again')

    total = {'agents': 0, 'conversations': 0, 'rows': 0, 'kept': 0, 'memory files': 0}
    for bot in [dict(r) for r in src.execute('SELECT * FROM bots')]:
        sid = bot['id']
        hit = dst.execute('SELECT id FROM bots WHERE id=?', (sid,)).fetchone()
        if not hit and bot.get('is_primary'):
            hit = dst.execute('SELECT id FROM bots WHERE is_primary=1 AND user_id=?', (owner['id'],)).fetchone()
        if not hit:
            hit = dst.execute('SELECT id FROM bots WHERE lower(name)=lower(?) AND user_id=?',
                              (bot['name'], owner['id'])).fetchone()
        if hit:
            tid = hit['id']
        else:
            tid = sid
            put(dst, 'bots', {**bot, 'user_id': owner['id'], 'is_primary': 0, 'engine': None, 'engine_port': None})
            total['agents'] += 1
        for (g,) in src.execute('SELECT DISTINCT generation FROM rows WHERE bot_id=? ORDER BY generation', (sid,)).fetchall():
            known = dst.execute('SELECT generation FROM hall_merges WHERE source_bot=? AND source_generation=?',
                                (sid, g)).fetchone()
            if known:
                tg = known['generation']
            else:
                low = dst.execute('SELECT MIN(generation) FROM rows WHERE bot_id=?', (tid,)).fetchone()[0]
                tg = min(low if low is not None else 0, 0) - 1
                dst.execute('INSERT INTO hall_merges VALUES (?,?,?,?)', (sid, g, tid, tg))
                total['conversations'] += 1
            for table in ('rows', 'llm_items'):
                if not columns(dst, table) or not columns(src, table):
                    continue
                for r in src.execute('SELECT * FROM %s WHERE bot_id=? AND generation=?' % table, (sid, g)):
                    n = put(dst, table, {**dict(r), 'bot_id': tid, 'generation': tg})
                    if table == 'rows':
                        total['rows'] += n
        for table in CHILD:
            if columns(dst, table) and columns(src, table):
                for r in src.execute('SELECT * FROM %s WHERE bot_id=?' % table, (sid,)):
                    total['kept'] += put(dst, table, {**dict(r), 'bot_id': tid})
        total['memory files'] += engine_files(src_home, dst_home, sid, tid, bot, hit is None, apply)
    dst.commit()
    print('\t'.join('%s=%d' % kv for kv in total.items()))
    if apply:
        with open(os.path.join(src_home, 'data', 'merged-into'), 'w') as f:
            f.write('%s %s\n' % (time.strftime('%Y-%m-%dT%H:%M:%S'), dst_home))
        print('merged\t%s keeps its data; only the note data/merged-into was added' % src_home)
    else:
        print('dry run\tnothing was changed; add --apply to copy')


def engine_files(src_home, dst_home, sid, tid, bot, new_agent, apply):
    """An added agent brings its whole engine home; a matched one gets its memory files beside the ones there."""
    name = 'nanna' if bot.get('engine') == 'primary' else sid
    from_dir = os.path.join(src_home, 'data', 'engines', name)
    if not os.path.isdir(from_dir):
        return 0
    into = tid if new_agent else name
    if new_agent:
        to_dir = os.path.join(dst_home, 'data', 'engines', into)
        if apply and not os.path.exists(to_dir):
            shutil.copytree(from_dir, to_dir, symlinks=True, ignore=shutil.ignore_patterns('*.pid', 'locks'))
    mem = os.path.join(from_dir, 'memories')
    if not os.path.isdir(mem):
        return 0
    to_mem = os.path.join(dst_home, 'data', 'engines', into, 'memories')
    n = 0
    for f in sorted(os.listdir(mem)):
        a, b = os.path.join(mem, f), os.path.join(to_mem, f)
        if not os.path.isfile(a) or not f.endswith('.md'):
            continue
        if os.path.exists(b):
            if same(a, b):
                continue
            b = os.path.join(to_mem, f[:-3] + '.from-other-hall.md')
            if os.path.exists(b):
                continue
        n += 1
        if apply:
            os.makedirs(to_mem, exist_ok=True)
            shutil.copy2(a, b)
    return n


def same(a, b):
    with open(a, 'rb') as x, open(b, 'rb') as y:
        return x.read() == y.read()


if __name__ == '__main__':
    main(sys.argv[1:])

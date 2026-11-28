"""hands_gate.py — ask before change, on the house's hands (plan 396 rank 8).

Every call an agent of the hall makes to Rödd's toolbox passes here. A reading tool goes straight through. Anything
that can change something waits for the user's tap on an approval card in that agent's room. A tool this list does not
know is treated as writing, and when the hall cannot be asked, nothing is done.

The toolbox's own two-step confirm (`confirm=true`) meant "the model says you said yes". Behind the hall it means
the card: the model's `confirm` is dropped, and the second step is taken only after the tap.

    HQ_APPROVAL_URL / HQ_APPROVAL_TOKEN   set per agent by the hall; without them the first agent's, read from the
                                          hall's own .env (PORT, SESSION_SECRET), so no secret enters a config
"""
import hashlib
import hmac
import json
import os
import re
import urllib.request

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

READS = frozenset('''pane_read home_recent last_session search_sessions web_search fleet voice_list now letter_types
letter_template todo_list context_left errand_state search_home read_home_file read_mail read_calendar read_board
recall sessrumnir seats ls read mcp_tools hear_from_arm arm_who eindri_list cron_jobs plans comms'''.split())

# tools the toolbox itself holds behind `confirm`
CONFIRMS = frozenset(('hand_over', 'edit', 'bash', 'mcp', 'research'))

# an outside tool is a read only when its NAME says so from the first word; `create_list` is not one
_READING_NAME = re.compile(r'^(get|list|read|search|find|show|describe)_[a-z0-9_]+$')
_READING_EXACT = frozenset(('who_am_i', 'who_owes_what', 'my_tasks'))

NOT_APPROVED = 'The user did not approve this, so nothing was done. Do not try it again unless they ask.'
NOT_ASKED = ('This changes something, so it needs the user\'s approval in Bilskirnir, and the hall could not be asked '
             '(%s). Nothing was done.')


def _reading_name(v):
    v = str(v or '')
    return v in _READING_EXACT or bool(_READING_NAME.match(v))


def changes(name, args):
    """True when this call must wait for the user."""
    args = args or {}
    if name in READS:
        return False
    if name == 'seat_wire':
        return args.get('action') not in ('seats', 'read')
    if name == 'todo_from_mail':
        return bool(args.get('apply'))
    if name == 'calendar_write':
        return args.get('dry_run') is not True
    if name in ('gimle', 'mcp'):
        return not _reading_name(args.get('tool'))
    return True


def approval_road():
    url, token = os.environ.get('HQ_APPROVAL_URL'), os.environ.get('HQ_APPROVAL_TOKEN')
    if url and token:
        return url, token
    env = {}
    with open(os.path.join(APP, '.env'), encoding='utf-8') as f:
        for line in f:
            k, sep, v = line.strip().partition('=')
            if sep and not k.startswith('#'):
                env[k] = v.strip().strip('"\'')
    token = hmac.new(env['SESSION_SECRET'].encode(), b'mcp:primary', hashlib.sha256).hexdigest()
    return 'http://127.0.0.1:%s/mcp/primary/approval' % (env.get('PORT') or '8787'), token


def ask(name, args):
    """'allow', or why not. The hall holds the request until the card is answered or expires."""
    url, token = approval_road()
    req = urllib.request.Request(url, data=json.dumps({'tool': name, 'arguments': args}).encode(), method='POST',
                                 headers={'content-type': 'application/json', 'authorization': 'Bearer %s' % token})
    with urllib.request.urlopen(req, timeout=27 * 60) as r:
        return str(json.loads(r.read()).get('decision'))


def run(name, args, post):
    """Make one call through the gate. `post(name, arguments)` calls the toolbox and returns its words."""
    args = dict(args or {})
    if name in CONFIRMS:
        args.pop('confirm', None)
    if not changes(name, args):
        return post(name, args)
    try:
        decision = ask(name, args)
    except Exception as exc:
        return NOT_ASKED % (type(exc).__name__)
    if decision != 'allow':
        return NOT_APPROVED
    said = post(name, args)
    if name in CONFIRMS and 'confirm=true' in said:
        said = post(name, {**args, 'confirm': True})
    return said

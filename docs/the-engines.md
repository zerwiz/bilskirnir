# The engines: pi and Hermes

Every agent in the hall is run by an engine. There are two, and each agent's **Engine** panel holds the one control
that moves it between them (plan 259 §15.7). Nothing of either engine is removed by a move: an agent moved back finds
its model, its home and its conversations where they were.

| | pi | Hermes |
|---|---|---|
| Who gets it | every new agent (set `BILSKIRNIR_DEFAULT_ENGINE=hermes` to keep new agents on Hermes) | the hall's first agent (the machine's own gateway), and every agent made before pi |
| What runs | one `pi --mode rpc` per conversation | a Hermes gateway per agent |
| When it runs | from the conversation's first message until a quiet hour (`BILSKIRNIR_PI_IDLE_MS`) | always |
| Models | every provider the house's catalogue (`bin/model/catalog.sh`) lists; a model it lacks is refused | Hermes' own providers and sign-ins |
| Model choice | per agent, and per conversation, switched inside one | per agent |

## pi

- **A conversation is one pi.** It starts when the conversation's first message is sent and stops after a quiet hour,
  freeing its memory (about 130 MB idle on pi 1.10; plan 259 budgets 300 MB). Its session file is kept: a pi that
  was stopped or killed starts again on the next message with the whole conversation. A new conversation closes the
  old one's pi; so does the hall when it stops.
- **What it does is drawn as it happens**: its words stream in, its thinking is the caption, and every tool call is a
  step (`bash` is *Running commands*, `read`, `grep`, `find` and `ls` are *Reading files*, `write` and `edit` are
  *Writing a file*). Stop works. A failure is said in the room.
- **Its tools are the agent's walls.** A plain agent's pi has no shell and no files; *terminal* gives it `bash`, *file*
  gives it the file tools. It reaches the hall's own tools (connected apps, the Library, tasks, routines, other
  agents) through the hall's MCP server, and no other server: the seat's extensions, skills and prompt templates are
  not the agent's.
- **Its sign-ins are the machine's pi**: each agent's pi folder links `auth.json` and `models.json` from pi's own, and
  keeps settings of its own, so a model chosen in the hall never moves the seat's default.

### Choosing a model

The engine control and *Where it thinks* are radio groups: one Tab stop each, and the arrow keys move the choice.
The Engine panel lists the catalogue, *Local* (this machine's and the fleet's rails) or *Online* (a hosted provider).
**Use this model** sets the agent's model; **Use pi's default** clears it. The composer of a pi agent carries the
model of the conversation that is open: *Agent's model*, or any model in the catalogue, switched inside the
conversation without losing a word.

The catalogue's state is drawn as it is: nothing when it is live, *cached* with its age when a refresh failed, *down*
with the reason, and *not set* when the catalogue is not on the machine. With it down or not set no model can be
chosen, and an agent with no model of its own still answers on pi's default. The composer's chip says so too
(*catalogue down*), and its list says no other model can be chosen.

A provider is added to pi (`pi auth`, its provider settings), and so to the catalogue. The hall needs no change.

## Hermes

Hermes stays a lane: an agent on Hermes keeps its gateway, its messaging and its memory. The first agent is the
machine's own Hermes gateway, which the hall never restarts or rewrites.

## What it looks like

A pi agent on two providers in one conversation (`opencode-go`, then a local rail), a tool call as a step, the
conversation's model in the composer, and the Engine panel with the engine control, the catalogue and pi's state.

| 1440 | 390 |
|---|---|
| ![The chat on pi at 1440](img/engines/chat-1440.png) | ![The chat on pi at 390](img/engines/chat-390.png) |
| ![The Engine panel at 1440](img/engines/engine-1440.png) | ![The Engine panel at 390](img/engines/engine-390.png) |
|  | ![The chip with the catalogue down, at 390](img/engines/chip-down-390.png) |

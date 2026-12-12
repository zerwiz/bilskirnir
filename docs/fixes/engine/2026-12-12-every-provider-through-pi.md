## engine · 2026-12-12 — every provider through pi: the catalogue is the list (plan 259 §15.7, step 2)

### Why
Plan 259 §15.7: the hall reaches every provider through pi; the Engine panel lists pi's providers and models from the
house's one catalogue, `bin/model/catalog.sh`, and refuses anything it lacks. A model is chosen per agent and per
conversation, and can be switched inside one.

### What changed
- **The catalogue** (`server/src/models/catalogue.ts`): `bin/model/catalog.sh` read through the runtime's door, kept for
  five minutes, grouped by provider (a llama or llama.cpp rail is *local*). Its state is drawn four ways: *live*,
  *cached* with its age (the last answer, when a refresh fails), *down* naming why, and *not set* when the door is not
  on the machine. `GET /api/models/pi` (`?fresh=1` reads it again).
- **The model law.** A model is accepted only when the catalogue lists its provider and its id. A model it lacks is
  refused when it is chosen (409, in words) and again at the turn, before pi is asked, so a model that left the
  catalogue is never run. With the catalogue down or not set nothing can be chosen; an agent with no model of its own
  still runs on pi's default.
- **Per agent:** `PUT /api/bots/:id/pi-model {model: "provider/model" | null}`, kept in `bots.pi_provider` and
  `bots.pi_model`, apart from the agent's Hermes choice, so a move back to Hermes finds its model where it was.
- **Per conversation, switchable inside one:** `PUT /api/conversations/:bot/model {model | null}` (for an agent on pi),
  kept in `conversation_settings`. The next turn moves the running pi with `set_model`; the conversation goes on in the
  same pi. A new conversation follows the agent's model.
- **The Engine panel of a pi agent** (`web/src/components/PiEngineSettings.tsx`): *Local* or *Online*, the provider
  and the model from the catalogue (with each model's context), **Use this model**, **Use pi's default**, the
  catalogue's state, and what the open conversation's pi is doing (running, its memory, when it stops if quiet, or
  idle and why it last stopped), with **Stop pi now**. It is read again every ten seconds while open.
- **The composer** of a pi agent carries the conversation's model: *Agent's model* or any model of the catalogue.
- `Bot` carries `engine`, `piModel` and `conversationModel`.

### Proof
- `server/test/pi-models.test.ts`: the catalogue read live with local and online providers; an unknown provider, an
  unknown model and a badly named one refused; the agent's model reaches pi; the conversation switched to another
  provider inside the same pi process and back; a new conversation follows the agent; a model that left the catalogue
  is refused at the turn in words; a Hermes agent's conversation model is refused; a failing catalogue is *down* with
  its reason and nothing can be chosen; without the door it is *not set*, and pi's default still answers.
- `tests/style-guard.sh` and `tests/no-raw-style.sh`: clean (tokens only).

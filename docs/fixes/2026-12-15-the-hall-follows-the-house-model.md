# A fresh hall answers with the house's model, not the first model a rail lists

**What was wrong.** The Allfather asked why Bilskirnir answered with Apodex when Qwen4 was faster. A hall that has had
no model chosen (no Settings > Models choice, no `BILSKIRNIR_MODEL`, no model block in its agent's config) took step 4
of `server/src/models/detect.ts`: "the first allowed model the detector finds", with local providers ranked before
online ones. On a seat whose llama.cpp rail lists `apodex-1.0-mini` first alphabetically, that was Apodex. A seat that
had a model chosen (this one: `deepseek-v4.1-flash` through opencode-go) never fell to it.

**Measured, 2026-12-15, on this seat** (3.2k-token prompt, a different prompt each run, streamed, 150-200 tokens):

| model | first token | decode |
|---|---|---|
| `opencode-go/deepseek-v4.1-flash` (online) | 3.8 to 5.2 s (one 8 s) | 68 to 77 tok/s |
| `llama-swap/qwen4-35b-a3b@iq2_xxs-mtp` (local) | 3.8 to 3.9 s cold, 0.1 s on a warm prefix | 17 tok/s cold, 31 to 33 on a warm short answer |
| `llama-swap/apodex-1.0-mini` (local) | 4.5 to 4.9 s (37 s on the first, loading) | 16 to 23 tok/s |
| `llama-swap/apodex-1.0-mini-fast` (local) | 4.1 to 4.3 s (12 s on the first) | 19 to 26 tok/s |

**What changed.** `firstAllowed` now takes the house's own answer first: `houseModels()` asks the resolver
(`bin/model/agent-model.sh`) for the agent row `bilskirnir`, then the row `bilskirnir-local`, both set in the operator's
`config/agents*.yaml` (per machine if need be). When neither can be served, an online provider comes before a local one
(the model law), and a local rail's first-listed model is no longer a reason to be chosen. `BILSKIRNIR_MODEL` and the
Models screen still win; an installed agent keeps its model. `BILSKIRNIR_AGENT_MODEL_DOOR=` (empty) turns the resolver off.

**Test.** `tests/model-door.mts` (section 5b) proves: the house's word leads wherever it sorts, a rail's alphabetical
first is never picked for sorting first, online comes before local, and the local row is the fallback when the online
provider is unreachable.

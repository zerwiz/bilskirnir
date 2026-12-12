# Send out: choose the model

**Status:** built and tested 2026-12-03, at the Allfather's word ("i need to be able to set the model here").

## What changed

The Send out panel in The house now has a **Model** field next to Figure and Project. It starts on "The figure's
own (…)", which changes nothing. Otherwise it offers every model in this machine's catalogue (`bin/model/catalog.sh`),
grouped by provider.

- The roster (`GET /api/figures`) carries `models`, read from the catalogue as `provider/model`. No catalogue
  door gives an empty list and the figure's own model.
- An order with a model outside the catalogue is refused (400), as an unknown figure or project already is.
- A chosen model goes to the spawn road as `--model <provider/model> --kind pi`, since pi serves every provider in the
  catalogue. With no choice, the arguments are exactly as before.
- The approval card names the model ("send Sindri out on ymir-platform with opencode-go/deepseek-v4.1-flash"), and
  its detail says which model will run.

## Proven

`server/test/send-out.test.ts`: a new test covers the catalogue in the roster, refuses an uncatalogued model, and
checks the exact spawn arguments after the card is allowed. The whole server suite passes (21), and both
typechecks are clean.

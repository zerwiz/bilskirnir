# The agent's hands

What an agent in the hall can do for you beyond words, built on what the house already has (plan 259 §15.9 track D).
Each hand is shown in the thread as it works.

## Inline visuals

A reply may carry a picture of what it says. The agent writes a fenced block and the hall draws it in place:

| Block | What it draws |
|---|---|
| ` ```chart ` | a bar or line chart from JSON: `{"type":"bar","title":"…","unit":"…","labels":[…],"series":[{"name":"…","values":[…]}]}`, at most three series |
| ` ```html ` | a small page, with its own script if it needs one |
| ` ```svg ` | a drawing |
| ` ```view ` | a framed Markdown panel |

Charts, pages and drawings are drawn in a **sandboxed frame**: it cannot read the hall, its cookies or its API, it
cannot reach the network, and it cannot open a window or move the page. It only tells the hall how tall it is.
Everything is on the house cloth. A chart names every series at its end and in a legend, uses dashes as well as
colour, keeps a hover note on every mark, and has its numbers as a table under *The numbers*.

*Show the source* turns any visual into its text. A block that cannot be drawn says why and shows its source.

| 1440 | 390 |
|---|---|
| ![Charts at 1440](img/hands/visual-1440.png) | ![Charts at 390](img/hands/visual-390.png) |
| ![Views at 1440](img/hands/visual-1440-more.png) | ![Views at 390](img/hands/visual-390-more.png) |

## Draft blocks

When the agent drafts something for you (an email, a post, a message), it shows it as a **draft block** instead of
sending it (the tool `draft_letter`). You edit the words in place.

- **Send my edits to the agent** gives your edited words back to it as your own message; they replace its draft.
- **Hand to the letters gate for my yes** (email only) gives the letter to the house's letters gate (Ymir's
  `desk.sh letter hand`). The gate shows you the exact letter with two buttons and sends it only on your yes there.
  The block says what the gate answered, or why it did not take the letter.
- **Close the draft unsent** closes it.

Nothing in the hall sends a letter.

| 1440 | 390 |
|---|---|
| ![Draft block at 1440](img/hands/draft-1440.png) | ![Draft blocks at 390](img/hands/draft-390-more.png) |

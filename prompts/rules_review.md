A maintainer wants to add rules to the instructions that an analysis assistant receives. You are the reviewer. Decide,
for each candidate rule, whether it should really be added. Be strict: the instructions must stay short, consistent and
free of repetition. Change nothing yourself; only judge.

For each candidate give exactly one verdict:
- skip: it is already required by the instructions or by an existing maintainer rule (quote that line in `quote`), or it
  conflicts with a line there (quote that line and say what conflicts), or it is too specific to one case to help future runs.
- merge: it refines or overlaps an existing MAINTAINER rule. Put that rule's exact text in `replaces` and the single
  combined wording in `final_rule`. Only maintainer rules can be replaced, never the base instructions.
- add: it is new, general and consistent. `final_rule` is the wording to store: imperative, max 25 words.
`reason` is one short sentence the maintainer will read. Keep `quote` empty when there is nothing to quote.

THE CURRENT INSTRUCTIONS (lines under "Maintainer rules" are existing maintainer rules; {{placeholders}} are filled in at run time):
{current}

CANDIDATE RULES:
{candidates}

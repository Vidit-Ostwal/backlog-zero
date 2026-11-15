Below is a chat between a maintainer and an assistant that had already produced a {kind} report for {repo}.
Find the places where the MAINTAINER HAD TO ASK for something the analysis should have covered on its own: a check it
skipped, information it left out, a wrong emphasis, a point the maintainer had to repeat or correct.
Ignore questions that only make sense for this one {kind} (its specific code, its specific author, small talk).
Turn each real gap into ONE general rule for future analyses: imperative, max 25 words, no mention of this {kind}'s
number, names or files. Return at most 3 rules, or none if nothing is general. For each rule give the reason in max 20
words (what the maintainer had to ask) and the target: issue (issue triage), pr (PR review) or both.
Do not check the rules against the existing prompts; a later step does that. Return ONLY the structured answer.

<untrusted>
THE REPORT THE ASSISTANT PRODUCED:
{report}

THE CHAT:
{transcript}
</untrusted>

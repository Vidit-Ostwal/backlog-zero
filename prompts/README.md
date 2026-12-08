# Prompts

These files are the instructions Claude receives. They are plain text, read on every use, so you can edit one and
the next run uses it without restarting the server. See `docs/PROMPTS.md` for what each one does and which
`{placeholders}` it expects.

| File | Used for |
| --- | --- |
| `common.md` | The first lines of both the issue and the PR prompt: role, tone, untrusted input, tooling |
| `issue.md` | Triage an issue: relevance, reproduce, root cause, fix size, labels, next steps |
| `pr.md` | Review a PR: minimal? fixes the issue? issue's test? tests enough? existing feedback? |
| `pr_same_session.md` | Added in front of the PR prompt when the review continues the issue's session |
| `refresh.md` | "Update your report" after a conversation |
| `chat.md` | Wraps a message typed into the chat |
| `inline_review.md` | Request changes on a PR: draft the review as comments on exact lines of the diff |
| `rules_suggest.md` | A fresh session reads a chat and proposes general rules for future runs |
| `rules_review.md` | A fresh session checks those rules against the prompts: covered, conflicting, too specific, or new |
| `rules_issue.md`, `rules_pr.md` | Maintainer rules added from chats, one `- rule` per line. Not in the repository until you add one. Placed in the issue and PR prompts before the untrusted data |

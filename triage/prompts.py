"""The prompts Claude is given, loaded from the plain text files in `prompts/`.

Nothing about the prompts is written in Python: open `prompts/issue.md` and `prompts/pr.md` to read exactly what Claude is
asked to do. The files are read on every use, so an edit takes effect on the next run without restarting the server.
To change a prompt without touching the repository's copy, put a file with the same name in `TRIAGE_PROMPTS_DIR`
(only the files you provide are replaced). See docs/PROMPTS.md for the placeholders each prompt receives.
"""
import re

from . import config
from .config import ROOT

_DEFAULT_DIR = ROOT / "prompts"


def _read(name):
    override = config.PROMPTS_DIR / f"{name}.md"
    return (override if override.exists() else _DEFAULT_DIR / f"{name}.md").read_text()


def read_rules(name):
    """The maintainer rules in `prompts/<name>.md`: one `- rule` line each. A missing file means no rules."""
    f = config.PROMPTS_DIR / f"{name}.md"          # rules are the user's own data: only ever read from where they are written
    if f.exists():
        return [x[2:].strip() for x in f.read_text().splitlines() if x.startswith("- ") and x[2:].strip()]
    return []


RULES_HEAD = "Maintainer rules, added from earlier chats. Follow them in addition to everything above:\n"


class Prompt:
    """One or more prompt files joined together, with the repository settings filled in as defaults.
    `rules` names a file of maintainer rules that is placed before the untrusted data."""

    def __init__(self, *files, rules=None):
        self.files = files
        self.rules = rules

    def text(self, escape=False):
        body = "".join(_read(f) for f in self.files)
        rules = read_rules(self.rules) if self.rules else []
        if not rules:
            return body
        block = RULES_HEAD + "".join(f"- {r}\n" for r in rules) + "\n"
        if escape:                      # the body is a format template; the rules are plain text
            block = block.replace("{", "{{").replace("}", "}}")
        m = re.search(r"^<untrusted>$", body, re.M)       # the tag on its own line, not the word in "inside <untrusted> tags"
        return body[:m.start()] + block + body[m.start():] if m else body + "\n" + block

    def format(self, **values):
        defaults = {"project_scope": config.PROJECT_SCOPE, "env_hint": config.ENV_HINT, "test_command": config.TEST_COMMAND,
                    "audit_hint": config.AUDIT_HINT, "test_framework": config.TEST_FRAMEWORK}
        return self.text(escape=True).format(**{**defaults, **values})


PROMPT_ISSUE = Prompt("common", "issue", rules="rules_issue")      # triage an issue: relevance, reproduce, root cause, fix size, labels, next steps
PROMPT_PR = Prompt("common", "pr", rules="rules_pr")            # review a pull request: minimal? fixes the issue? tests? existing feedback?
PREFACE_SAME = Prompt("pr_same_session")      # added in front of the PR prompt when it continues the issue's session
PROMPT_REFRESH = Prompt("refresh")            # "update your report" after a conversation
PROMPT_INLINE = Prompt("inline_review")      # draft a request-changes review as comments on diff lines
PROMPT_CHAT = Prompt("chat")                  # wraps a message typed in the chat
PROMPT_RULES_SUGGEST = Prompt("rules_suggest")   # read a chat and propose general rules for future runs
PROMPT_RULES_REVIEW = Prompt("rules_review")     # check proposed rules against the current prompts: new, covered, conflicting?

"""The prompts Claude is given, loaded from the plain text files in `prompts/`.

Nothing about the prompts is written in Python: open `prompts/issue.md` and `prompts/pr.md` to read exactly what Claude is
asked to do. The files are read on every use, so an edit takes effect on the next run without restarting the server.
To change a prompt without touching the repository's copy, put a file with the same name in `TRIAGE_PROMPTS_DIR`
(only the files you provide are replaced). See docs/PROMPTS.md for the placeholders each prompt receives.
"""
from . import config
from .config import ROOT

_DEFAULT_DIR = ROOT / "prompts"


def _read(name):
    override = config.PROMPTS_DIR / f"{name}.md"
    return (override if override.exists() else _DEFAULT_DIR / f"{name}.md").read_text()


class Prompt:
    """One or more prompt files joined together, with the repository settings filled in as defaults."""

    def __init__(self, *files):
        self.files = files

    def text(self):
        return "".join(_read(f) for f in self.files)

    def format(self, **values):
        defaults = {"project_scope": config.PROJECT_SCOPE, "env_hint": config.ENV_HINT, "test_command": config.TEST_COMMAND,
                    "audit_hint": config.AUDIT_HINT, "test_framework": config.TEST_FRAMEWORK}
        return self.text().format(**{**defaults, **values})


PROMPT_ISSUE = Prompt("common", "issue")      # triage an issue: relevance, reproduce, root cause, fix size, labels, next steps
PROMPT_PR = Prompt("common", "pr")            # review a pull request: minimal? fixes the issue? tests? existing feedback?
PREFACE_SAME = Prompt("pr_same_session")      # added in front of the PR prompt when it continues the issue's session
PROMPT_REFRESH = Prompt("refresh")            # "update your report" after a conversation
PROMPT_CHAT = Prompt("chat")                  # wraps a message typed in the chat

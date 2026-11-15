#!/bin/sh
# Counts added (+) and removed (-) lines in code, not counting files inside test/tests or docs/doc folders.
# Same rule as the PR size gate.
#   scripts/changes.sh              working tree vs HEAD
#   scripts/changes.sh --cached     what is staged
#   scripts/changes.sh HEAD~3..HEAD any range git diff understands
[ $# -eq 0 ] && set -- HEAD
git diff --numstat "$@" -- . ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' \
  ':(exclude,glob)**/docs/**' ':(exclude,glob)**/doc/**' |
awk '{ if ($1 != "-") a += $1; if ($2 != "-") d += $2; n++ }
     END { printf "+%d -%d in %d file%s (docs and tests folders not counted)\n", a, d, n, (n == 1 ? "" : "s") }'

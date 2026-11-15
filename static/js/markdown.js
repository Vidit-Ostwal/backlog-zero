/* Copy-as-markdown text of a report. */
function mdLegacy(it,R){const rp=(R.related_prs||[]).map(x=>`- #${x.number}: ${x.assessment}`).join("\n");
return `### Triage for #${it.number}: ${VT[R.verdict]}
${R.verdict_reason} (confidence: ${R.confidence})

**Summary:** ${R.summary}

**Root cause:** ${R.root_cause}

**Reproduced:** ${R.reproduced}. ${R.repro_details}

**Tests:** fails on base: ${R.tests.fails_on_base}, passes on fix: ${R.tests.passes_on_branch}. ${R.tests.evidence}

**Suggested fix:** ${R.changes}
${rp?`\n**Related PRs:**\n${rp}\n`:""}
**Impact:** ${R.impact}

**Risks:**
${R.risks.map(x=>"- "+x).join("\n")||"- none found"}

**Best reviewer:** ${R.route_to}
`}

function md(it,R){
  if(!R.tldr)return mdLegacy(it,R);
  const rp=(R.related_prs||[]).map(x=>`- #${x.number}: ${x.assessment}`).join("\n");
  return `### Triage for #${it.number}: ${VT[R.verdict]}
${R.tldr}

- Type: ${TYPE[R.type]||R.type}, severity: ${R.severity}, priority: ${(R.priority||"").toUpperCase()}
- Reproduced: ${R.reproduced}. Fix size: ${R.fix_size}${R.good_first_issue?" (good first issue)":""}
- Impact: ${R.impact}
- Workaround: ${R.workaround||"none known"}

**Next step:** ${R.verdict_reason} (confidence: ${R.confidence})

**Root cause:** ${R.root_cause}
${R.fix_locations.map(x=>"- `"+x+"`").join("\n")}

**Approach:** ${R.approach}
${R.failing_test&&R.failing_test.code?`\n**Failing test** (\`${R.failing_test.path}\`):\n\`\`\`python\n${R.failing_test.code}\n\`\`\`\n`:""}${rp?`\n**Related PRs:**\n${rp}\n`:""}${R.risks.length?`\n**Risks:**\n${R.risks.map(x=>"- "+x).join("\n")}\n`:""}`}

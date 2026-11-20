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
- Reproduced: ${R.reproduced}. Fix size: ${R.fix_size}
- Impact: ${R.impact}${R.frequency&&R.frequency!=="unknown"?` (${R.frequency})`:""}
- Workaround: ${R.workaround||"none known"}

**Next step:** ${R.verdict_reason}${R.confidence?` (confidence: ${R.confidence})`:""}

**Root cause:** ${R.root_cause}${R.safeguards?`\n\n**Existing safeguards:** ${R.safeguards}`:""}
${R.fix_locations.map(x=>"- `"+x+"`").join("\n")}

**Fix:**${(R.fix_steps||[]).length?"\n"+R.fix_steps.map((x,i)=>`${i+1}. ${x}`).join("\n"):" "+(R.approach||"")}${R.backward_compat?`\n\n**Compatibility:** ${R.backward_compat}`:""}
${R.failing_test&&R.failing_test.code?`\n**Failing test** (\`${R.failing_test.path}\`):\n\`\`\`python\n${R.failing_test.code}\n\`\`\`\n`:""}${rp?`\n**Related PRs:**\n${rp}\n`:""}${R.risks.length?`\n**Risks:**\n${R.risks.map(x=>"- "+x).join("\n")}\n`:""}`}

/* Copy-as-markdown text of a PR review (same menu as the issue's). */
function mdPr(p,R,gate){
  const s=R.solves_issue||{},m=R.minimal||{},t=R.test_review||{},it=R.issue_test||{},li=a=>(a||[]).map(x=>"- "+x).join("\n");
  return `### Review of PR #${p.number}: ${vt(R.verdict,"pr")}
${R.summary||""}

**Next step:** ${R.verdict_reason} (confidence: ${R.confidence})

- Size: ${gate?pm(gate)+(gate.passes?"":", over the "+gate.limit+"-line gate"):"unknown"}
- Minimal change: ${m.verdict||"unknown"}${m.note?". "+m.note:""}
- Fixes the issue: ${s.verdict||"unknown"}${s.evidence?". "+s.evidence:""}
- The issue's test: ran ${it.ran||"no"}, fails on main ${it.fails_on_base||"n/a"}, passes on the PR ${it.passes_on_branch||"n/a"}
- Tests: ${t.sufficient||"unknown"}${t.note?". "+t.note:""}
${(t.gaps||[]).length?`\n**Missing tests:**\n${li(t.gaps)}\n`:""}${R.impact?`\n**Impact:** ${R.impact}\n`:""}${(R.risks||[]).length?`\n**Risks:**\n${li(R.risks)}\n`:""}${R.review_comment?`\n**Suggested review comment:**\n${R.review_comment}\n`:""}`;
}

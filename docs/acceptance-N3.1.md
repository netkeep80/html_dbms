# HTML_DBMS/5 — N3.1: independent acceptance

**Decision:** ACCEPT. **Date:** 2026-11-28. **Disposition:** accepted for integration, STOP pending separate explicit owner merge authorization.

Source: the independent superauditor's decision transmitted by the owner in the current conversation. This record preserves that decision; it does not purport to be a new independent audit by the executor.

## Accepted immutable candidate

- Repository: netkeep80/html_dbms; PR [#61](https://github.com/netkeep80/html_dbms/pull/61)
- HEAD: `179e1ccf87309c0e406b36fe262a2b51b53f4d25`
- Git tree: `28f337b7b4a627a6b41e03ef81fea71c51ed84c4`
- BASE: `6cc2c401e1fe6262cf811ff40e54a4e02b36c733`
- [Subject CI #46173487385](https://github.com/netkeep80/html_dbms/actions/runs/46173487385): PASS
- [RepoGuard #46173487450](https://github.com/netkeep80/html_dbms/actions/runs/46173487450): PASS
- [PR acceptance record](https://github.com/netkeep80/html_dbms/pull/61#issuecomment-7243537264)

N3-A01, A02, A03 and A04 are finally accepted. One heavy asynchronous job, one stage lease, early stale-operation cancellation and the 64 MiB local physical-container cap are accepted. Independent witness: peak decrypt concurrency 32 -> 1, all 31 stale requests cancelled.

The /5 architecture, physical grammar, compression and training heuristic, FIFO W=16384, N0 number model, normative counters and cryptographic formulas are frozen. No N3.2, no additional comparative research.

## Artifact identities

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| dist/html_dbms.html | 79359 | 32d6ab19d6dab9177a3f5f9193d1a64147c8d7acd7ff9d163c72609ad124c74d |
| dist/html_dbms.xml | 79531 | 1809ca7e0d516eac2f66c9d14cc966152fc7a8c6377a9faf98cd5f05e754de4b |

G31 independently restored: 117103 bytes, SHA-256 3f78f4862e4f709de177b8bef25959d07214ea229b93639ac8c258ec3141a9e1, G30 continuity confirmed. Local G31 bytes also verified. G32 preserves all previous semantic records.

## Integration preflight

PR open, draft, mergeable, 18 commits ahead and 0 behind. Auto-merge disabled. GitHub preview merge 5b1592b6733c541f7ac800ee95db33e2ddab6de2 has the exact accepted tree and parents BASE/HEAD. Historical demo and fixtures retain identical Git blob SHA versus BASE. Preview is evidence, not an integration or guaranteed future merge SHA.

The document is kept on anet/memory, outside the candidate and main, so the accepted tree remains unchanged. The PR body and comment record acceptance and retain the preceding report.

## Procedure only after explicit owner permission

1. Re-read the live authority, main BASE, PR HEAD/tree, exact CI/RepoGuard, preview and deployment approval gate. STOP on any mismatch or unsafe deployment condition. Keep draft until permission.
2. Mark PR ready only then. Perform ordinary merge commit via PR with expected-head SHA equal to the exact accepted HEAD; no squash/rebase or auto-merge, no bypass of protections. The connector's expected-head gate does not atomically lock the base, so recheck BASE immediately before and verify actual parents/tree after.
3. Verify actual main merge tree equals accepted tree and parents equal BASE/HEAD, deterministic build and both accepted SHA-256 values, historical blob identity, successful exact-main CI and RepoGuard. Verify no Pages deployment.
4. Only after successful verification close #47, #59, #62, #63 as completed. Leave #57 closed/not_planned. #4 and #31 remain independent release acceptance gates. Save the next integration checkpoint. On a failed condition, STOP and report, no automatic rollback or issue closures.

## Restrictions

No main or production branch changes, merge, issue closures, Pages deployment, AES Studio updates, or #49/#58/#60 work before respective permissions. The accepted Pages workflow requires explicit protocol HTML_DBMS/5 approval and matching fixture SHA; the current approval JSON lacks protocol, so deploy is blocked. Recheck before authorized merge. Do not alter historical financial data or fixtures.

**STOP.**

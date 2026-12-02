> Исторический отчёт исходной приёмки. Не является результатом новой HTML-only приёмки от 2026-12-02; оригинал сохранён в Git.

# #60/U1 — итоговая независимая приёмка

Независимый ACCEPT U1 (P1=P2=P3=0): HEAD `0289e2265825fa75a2e716a454b8c68f41279780`, TREE `e6114bc525bda87adc88fbb2057bd574e3c004fa`, BASE `c1148e7d00897cd2ead734d5d6e7b09b538a0836`. [Решение владельца](https://github.com/netkeep80/html_dbms/pull/68#issuecomment-7255843116). HDBMS-23–35 приняты и активированы; #58 и #66 выполняются отдельно.

[Окончательная матрица HDBMS-23–35 и A01–A05](https://github.com/netkeep80/html_dbms/pull/68#issuecomment-7255147960); [корректировка A06–A08](https://github.com/netkeep80/html_dbms/pull/68#issuecomment-7255600482). Все строки имеют независимый ACCEPT. Сводка проверок:

| ID | Основные фактические witnesses | Статус |
|---|---|---|
| HDBMS-23 | browser_editor60.py, browser_editor60_wide.py: collapsed, viewport, dirty refusal, lazy open | ACCEPT |
| HDBMS-24 | editor60.test.cjs, browser_editor60_boundaries.py: общий renderer, RO, depth32 + wrapper, nearest ancestor | ACCEPT |
| HDBMS-25 | editor60.test.cjs, editor60-resources.cjs: 64 children/1024 handles, Unicode, 400k root, 30MiB text, A06 | ACCEPT |
| HDBMS-26 | editor60-mixed.test.cjs, editor60-oracle.py, editor60-mutation.test.cjs, editor60-resources.cjs: 384 mixed groups, 2500 mixed groups/10000 ops, prefix oracle, 5 mutants | ACCEPT |
| HDBMS-27 | browser_editor60_faults.py, browser_preview49.py, editor60.test.cjs: stale/dirty/preview/occupied/fault, crypto 2/1/0/1/0 | ACCEPT |
| HDBMS-28 | numeric47.test.cjs, browser_editor60.py, browser_editor60_boundaries.py: strict N0, UTF8, import/export, A08 pre-IO admission | ACCEPT |
| HDBMS-29 | editor60.test.cjs, editor60-resources.cjs, browser_editor60_wide.py, browser_editor60_boundaries.py: continuation, cancel, 32MiB/500000 visits, A06/A07 | ACCEPT |
| HDBMS-30 | editor60-resources.cjs, n3-cash.cjs, browser_editor60_boundaries.py: 70/721/20000 events, metadata crypto0, snapshot | ACCEPT |
| HDBMS-31 | editor60.test.cjs, editor60-resources.cjs, browser_editor60_faults.py: exact M/A/P, detail vs replay limit, preserved proof | ACCEPT |
| HDBMS-32 | browser_editor60.py, n3.test.cjs, numeric47.test.cjs: entry:null genesis, strict root | ACCEPT |
| HDBMS-33 | browser_editor60.py, browser_editor60_wide.py, browser_editor60_faults.py, browser_n3.py: explicit launch, lazy entry, fullscreen, native cash | ACCEPT |
| HDBMS-34 | browser_editor60.py, browser_preview49.py, browser_n3.py: inert text, clean save, export, no network | ACCEPT |
| HDBMS-35 | editor60-resources.cjs, editor60-mixed.test.cjs, browser_editor60_bench.py, browser_editor60_chunks.py: actual limits and samples, leases, logical/heap/RSS separate | ACCEPT |

## Принятые точные доказательства

[Subject CI](https://github.com/netkeep80/html_dbms/actions/runs/46259847059), [RepoGuard](https://github.com/netkeep80/html_dbms/actions/runs/46259847036) PASS. Changed statements 1238/1238, lines 441/441, functions 204/204, branches 632/632 (Python branch arcs), 0 regressions. Builder 122 statements/lines, 21 calls, 42 arcs. Оригинальные артефакты приняты и независимо проверены: structural 15309737399 SHA-256 329ab211fee3fc1ca8ab561b9dc5daed45d033c699ddab1fdc6924e9d12ad518; paired 15310095176 SHA-256 0727db49caaca9dbb3dd382127f3dbbf7960b03ee2ab7e1dce0d33ffd453f62c; compute 15310135021 SHA-256 c55972b076a3d79a601419aba69f0255957ca25cfcef5e98d0f59c34427dd829; cash 15309696981 SHA-256 4249a1e766ceb904e5f19dab13d3f798ab5b7ce6df81493f80f1819532810c34. ANet G43 authority cfe77545c7f99332ce6305b1f30f2de7f89195bb.

A01–A08 ACCEPT: mixed 10000 operations, exact oracle, deep wrapper, detail and full replay limit distinction, lazy entry, dirty Save, byte-bounded summaries 65280/204000 Б, search-to-tree, strict 8388611-byte import, zero IO on RECORD/aggregate denial. Native HTML and negative builder self-tests passed. Search chunk p95 0.8–2.9ms, page computation p95 1.7–2.1ms; measured fixtures only, not end-to-end or RAM guarantees.

Нормативная активация выполняется отдельной дельтой относительно принятого runtime; повторные CI и проверка Pages обязательны до закрытия #60. Финальный release gate полного покрытия #66 и #48/#4/#31/#50 сохраняются. #58, #66 и AES Studio не начинать без отдельного задания.

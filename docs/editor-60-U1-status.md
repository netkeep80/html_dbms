> Исторический отчёт исходной приёмки. Не является результатом новой HTML-only приёмки от 2026-12-02; оригинал сохранён в Git.

# #60/U1 — итоговая независимая приёмка

Независимый ACCEPT U1 (P1=P2=P3=0): HEAD `0289e2265825fa75a2e716a454b8c68f41279780`, TREE `e6114bc525bda87adc88fbb2057bd574e3c004fa`, BASE `c1148e7d00897cd2ead734d5d6e7b09b538a0836`. [Решение владельца](https://github.com/netkeep80/html_dbms/pull/68#issuecomment-7255843116). HDBMS-23–35 приняты и активированы; #58 и #66 выполняются отдельно.

[Окончательная матрица HDBMS-23–35 и A01–A05](https://github.com/netkeep80/html_dbms/pull/68#issuecomment-7255147960); [корректировка A06–A08](https://github.com/netkeep80/html_dbms/pull/68#issuecomment-7255600482). Все строки имеют независимый ACCEPT. Сводка проверок:

| ID | Основные фактические доказательства | Статус |
|---|---|---|
| HDBMS-23 | browser_editor60.py, browser_editor60_wide.py: свёрнутое состояние, viewport, отказ закрыть изменённый черновик, отложенное открытие | ACCEPT |
| HDBMS-24 | editor60.test.cjs, browser_editor60_boundaries.py: общий renderer, RO, depth32 + обёртка, ближайший предок | ACCEPT |
| HDBMS-25 | editor60.test.cjs, editor60-resources.cjs: 64 дочерних элемента/1024 дескриптора, Unicode, корень 400k, текст 30MiB, A06 | ACCEPT |
| HDBMS-26 | editor60-mixed.test.cjs, editor60-oracle.py, editor60-mutation.test.cjs, editor60-resources.cjs: 384 смешанные группы, 2500 смешанных групп/10000 операций, оракул префиксов, 5 мутантов | ACCEPT |
| HDBMS-27 | browser_editor60_faults.py, browser_preview49.py, editor60.test.cjs: устаревание/изменённый черновик/preview/occupied/сбой, crypto 2/1/0/1/0 | ACCEPT |
| HDBMS-28 | numeric47.test.cjs, browser_editor60.py, browser_editor60_boundaries.py: строгий N0, UTF8, импорт/экспорт, A08 допуск до IO | ACCEPT |
| HDBMS-29 | editor60.test.cjs, editor60-resources.cjs, browser_editor60_wide.py, browser_editor60_boundaries.py: продолжение, отмена, 32MiB/500000 посещений, A06/A07 | ACCEPT |
| HDBMS-30 | editor60-resources.cjs, n3-cash.cjs, browser_editor60_boundaries.py: 70/721/20000 событий, метаданные crypto0, снимок | ACCEPT |
| HDBMS-31 | editor60.test.cjs, editor60-resources.cjs, browser_editor60_faults.py: точные M/A/P, различие предела деталей и replay, сохранённый proof | ACCEPT |
| HDBMS-32 | browser_editor60.py, n3.test.cjs, numeric47.test.cjs: genesis entry:null, строгий корень | ACCEPT |
| HDBMS-33 | browser_editor60.py, browser_editor60_wide.py, browser_editor60_faults.py, browser_n3.py: явный запуск, отложенный entry, полноэкранный редактор, нативная касса | ACCEPT |
| HDBMS-34 | browser_editor60.py, browser_preview49.py, browser_n3.py: инертный текст, чистое сохранение, экспорт, отсутствие сети | ACCEPT |
| HDBMS-35 | editor60-resources.cjs, editor60-mixed.test.cjs, browser_editor60_bench.py, browser_editor60_chunks.py: фактические пределы и выборки, аренды, логический резерв/heap/RSS отдельно | ACCEPT |

## Принятые точные доказательства

[Subject CI](https://github.com/netkeep80/html_dbms/actions/runs/46259847059), [RepoGuard](https://github.com/netkeep80/html_dbms/actions/runs/46259847036) PASS. Changed statements 1238/1238, lines 441/441, functions 204/204, branches 632/632 (Python branch arcs), 0 regressions. Builder 122 statements/lines, 21 calls, 42 arcs. Оригинальные артефакты приняты и независимо проверены: structural 15309737399 SHA-256 329ab211fee3fc1ca8ab561b9dc5daed45d033c699ddab1fdc6924e9d12ad518; paired 15310095176 SHA-256 0727db49caaca9dbb3dd382127f3dbbf7960b03ee2ab7e1dce0d33ffd453f62c; compute 15310135021 SHA-256 c55972b076a3d79a601419aba69f0255957ca25cfcef5e98d0f59c34427dd829; cash 15309696981 SHA-256 4249a1e766ceb904e5f19dab13d3f798ab5b7ce6df81493f80f1819532810c34. ANet G43 authority cfe77545c7f99332ce6305b1f30f2de7f89195bb.

A01–A08 ACCEPT: 10000 смешанных операций, точный оракул, глубокая обёртка, различие пределов деталей и полного replay, отложенный entry, Save при изменённом черновике, сводки с ограничением размера 65280/204000 Б, переход из поиска к дереву, строгий импорт 8388611 байт, ноль IO при отказе RECORD/совокупного допуска. Нативный HTML и отрицательные самопроверки builder пройдены. p95 части поиска 0.8–2.9ms, p95 вычисления страницы 1.7–2.1ms; только измеренные наборы, не гарантии полного времени или RAM.

Нормативная активация выполняется отдельной дельтой относительно принятого runtime; повторные CI и проверка Pages обязательны до закрытия #60. Финальный release gate полного покрытия #66 и #48/#4/#31/#50 сохраняются. #58, #66 и AES Studio не начинать без отдельного задания.

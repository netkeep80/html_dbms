## N49-A01–A03 — готов к независимой итоговой приёмке

BASE `a81b7841be37837e4714ea6a1089f12191709097`, HEAD `16a92660ab72e5a1d6e9028327de02da5bb9aa3e`, tree `cb56ea107a4288eca5556ff54ef900b6b15e7ab2`. Main unchanged, Draft PR #67 open. No merge/deployment.

### A01 — точное разрешение 39 исходных пропусков

Исходный artifact 15278381591, ZIP SHA256 `123339cfeb1836c360f5276e8564fea08df619be7f668f103733c7271b856a57`, verified. Идентификаторы ниже из исходного report.json, не перенумерованные новые maps.

| Исходные элементы | Решение и witness |
|---|---|
| core branches 191:1,192:1 | Устранён избыточный fallback retained||0: trace создаётся только после безусловного присвоения retained в prepareInternal; temporary сохраняет проверку чисел и лимита. |
| core 254:1 | Необходимый отказ неизвестного op; реальный INVALID_PATCH, никаких записей. |
| core 329:1,330:1,332:1,333:1 | Необходимое различение отсутствующего entry и null, add/remove entry, точный old/new и entryChanged, commit/cancel. |
| core 345:0,346:2, statement 1047 | Необходимая защита Unicode границы: scalar уже проверен, высокую половину у границы переносим на соседний фрагмент; лишняя верхняя/нижняя проверка пары заменена high/low bit mask. Witness на 1023 и 4094 ASCII + emoji. |
| core 369:0,370:3,371:0, statements 1096,1097,1100 | Необходимая коррекция произвольного offset внутри surrogate и границы страницы. Проверены точный offset/substring, страницы в обе стороны и JSON.stringify equality. |
| app 7:1 | Реальный невалидный исходный контейнер, store не создан; отказ при open. |
| app 41:0 | Удалён неиспользуемый default collapse: все вызовы передают аргумент. |
| app 47:1,70:1,71:1,72:1 | Защитные проверки disabled next/prev, invalid jump (0, дробь, >count); фактический DOM event без изменения операции. |
| app 51:0, statement 187 | Удалена избыточная проверка второго preview: run и RPC удерживают busy на всём edit, до завершения stage. |
| app 52:0, statement 197 | Защита от повторного/устаревшего callback сохранена более точно — identity pendingPreview.stage; вызов ранее сохранённого cancel после открытия другого stage не закрывает новое окно. |
| app 54:0, statements 168,174,204,264,290,296,327, line 120 | Необходимые ошибки отображения: one-shot fault native textContent setter при первой отрисовке, navigation, prev/next; реальный stale field перед confirm; после commit ошибка обновления DOM не откатывает ciphertext, открытие точного IDH подтверждает запись. |
| app 66:0, statement 251 | Copy из корня, точный whole-source marker. |
| app 146:0, statement 558 | Реальный импорт entry:null, отзыв старого iframe, общий stage. |

### A02
Implicit else normalised to parent range and branch ordinal/type, stable identity after line shifts; no aggregate compensation. Independent real Istanbul maps/Git self-test 7 scenarios PASS (lost branch, compensated loss, implicit else, shifted lines, missing sample, wrong source hash, new production module). No runtime dependencies; existing locked dev dependencies unchanged.

### A03
Original local compiled core: Unicode 2,101,250 UTF16/514 pages 1668ms, array 100,000/144 pages 2066ms. First sequential cursor all gates PASS 999350eb9ac33d6e51611e3b11c6a84dd26bbe1c; then measured wide 400,000-field random seek 381ms and removed quadratic reverse traversal with single bidirectional stack of open ancestors, no full JSON duplicate/page index. Final CI: 400,000 fields/1606 pages forward 274.76ms/reverse 414.24ms, reverse max 0.56ms, first/max 66.06ms, arbitrary seek 153.25ms; 30MiB string/7681 pages forward 137.76ms/reverse 188.43ms, max 0.12/0.07ms. Logical reservation unchanged, physical peak heap/RSS not guaranteed; near-node/byte post-cancel+GC residual 36,424/36,616 B, maxRSS 403472/553492 KiB includes benchmark fixture/preparation; one arbitrary long seek still proportional to traversed distance, first Object.keys on very wide object can take tens of ms. Native Chromium 141.0.7390.37 514 forward/513 back pages, max handler HTML 0.3ms/XML 0.2ms; cancel preserves IDH/state.

### Evidence
Subject [46184333440](https://github.com/netkeep80/html_dbms/actions/runs/46184333440) PASS: unit 141100724267, structural 141100724476, native 141100724523. RepoGuard [46184333447](https://github.com/netkeep80/html_dbms/actions/runs/46184333447) PASS. Exact changed code statements 424/424, lines 181/181, functions 45/45, branches 297/297; zero uncoveredChanged and regressions. [Full structural artifact 15278334959](https://github.com/netkeep80/html_dbms/actions/runs/46184333440/artifacts/15278334959) 1,220,497 B SHA256 `359e696fb9f6374356729bcd7fd0544beea71805936f8510d06fcc02f7ca0388`, report.json SHA256 `ec27cf2f7cb4d3a286fe2508f82546dda7b65020037a2feeda2c982b3b2fe2f2`. Exact native ranges artifact 15278971711. HTML 96484 B SHA256 `d91b125158b93e23735075dc325b0d1e6409a2dcef7b1495480fb4a3abb70b6b`; XML 96656 B SHA256 `65b05bb1a219a813c6867cd08aacbbc90a14906ec827ff66970e9f314ea62b7d`; [cash artifact 15278099650](https://github.com/netkeep80/html_dbms/actions/runs/46184333440/artifacts/15278099650) HTML 171688 B SHA256 `a90c552195e30e1a5f4ce8d22f9e77f4d22df32744e8724f61fb821091edad98` downloaded verified manifest and exact shell. N3.1/HDBMS-20 PASS, N0/RFC oracle/golden/FIFO, 7200 rows 721 records 857322 B counters identical, 2 SHA/1 encrypt/0 decrypt/1 decode/0 scan, commit 0/0/0/0/0. Historical demo/fixtures unchanged. Full product coverage, independent audit, #4/#31/#48/#50 remain separate; #60/#58/#66 not started. STOP before merge, independent superauditor review required.

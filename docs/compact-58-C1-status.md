# #58/C1 — реализация кандидата (не независимый ACCEPT)

BASE `09923db4cdf7f10daae62c3ff2918517cea93fc0`; normative C0 `04aa5a303aae29552aa4070308a01323eadb5f1d`; A01/A02 `c1667cfed142e95eac1742a304326718b3ff6838`. Draft PR #69. HDBMS-36–41 lifecycle false. Окончательные измерения, exact HEAD/TREE, CI archive IDs и SHA-256 фиксируются в отчёте PR и ANet, не в самореферентном коммите.

## Реализация

- core.js: prepareCompact захватывает единственный opaque lease от актуального proof, ревизии, ticket, guard. Использует штатные newStore, prepareInternal (добавочный private reserve/guard), commitInternal только для T, detached с резервом и тем же verifier. Stage закрывается, T.proof освобождается до независимого replay. Проверяются complete, единственный genesis, slot, publication, размеры b/n и typed JSON equality; immutable physical snapshot. compactExport одноразово разрешает подготовить output, finishCompact одноразово проверяет размер/phase; cancelCompact идемпотентно освобождает lease. Конкурирующие heavy/read/editor/write paths защищены compactIdle. Никаких новых форматов, криптографии, RPC, внешних runtime dependencies.
- app.js: контекст epoch/session/store/head/revision, dirty close и отзыв активной RPC-сессии по согласию; pendingRpc исключает конфликт с уже начатой записью. Выбор private/public; exact immutable Blob строится до final consent, размер проверяется; preview различает source physical count и selected ancestry, normalized export bytes и размер исходного файла, показывает h/h', знаковую дельту. Перед dispatch повторный guard; тот же Blob передаётся createObjectURL, однократный click, revoke и освобождение кандидата в finally. Open ожидает завершения отменённого кандидата. Postdispatch UI fault не означает отмену состоявшегося dispatch. Нет автоматического запуска entry или изменения источника. Непубликация не отзывает доступ к известному IDH. Кнопка копирования показывает IDH только по действию пользователя.
- browser-core.js: только trusted shell API. index.html: системная кнопка и локальная разметка preview. Штатные sandbox.js, json-editor.js, build.py, codec/wire, N0 и утверждённые financial fixtures не меняются.

## Ресурсная модель

Общий предел 256 MiB logical reserve, не обещание heap/RSS. base=proofReservation(source)+2*sourceStoreBytes+16*physicalCount. До Object.keys/measure/serialization добавляется scratch=2*b+32*RECORD.nodes+32*n+16*MAX_DEPTH. Все стадии prepareInternal получают base+scratch; после commit в T stage proof освобождён; detached получает base+2*targetStoreBytes+16 и bounded parser scratch. Перед сравнением учитываются source и replayed proof, key arrays/work. Export до serialization допускается по base+2*targetStoreBytes+16+12*expectedBytes+4*templateBytes+32*templateNodes+EDITOR_LIMITS.uiBytes. Source учитывается консервативно; реальный RSS измеряется отдельно. Нормализованный размер текущего формата = размер чистого шаблона с пустым объектом минус 2 + точный размер canonical store. Shell уже проверяет допустимость нормализованного контейнера при открытии и записи. Нет обещания уменьшения размера, нового IDH или доступа к старому anchor в T.

### Liveness по фактическим call sites

| Call site | Что живо и где admission/release |
|---|---|
| prepareCompact: до Object.keys / prepareInternal | source proof + physical source, scratch для key vectors и parser; temporary(base,scratch) до обхода |
| prepareInternal: до JSON.stringify / strictBytes / strictText | retained=base+scratch; существующие 3*b+2W+16*n до сериализации и parse; transient decoded strings/key sets учтены scratch |
| prepareInternal: dictionaryDelta/applyDelta/compress/message | retained сохраняется, checks до C и M; фактическая C.buffer.byteLength в local.retained; native codec bounds не изменены |
| prepareInternal: eventApply/seal | p.S и next.S не клонируются второй раз для genesis; local.retained, proofReservation(next), B/C/M, GCM и encode64 bound в existing temporary; projected проверяет target physical cap до encrypt |
| prepareCompact: commitInternal | source base + stage proof + 2*res.storeBytes+16; commit только T, stage закрыт, T.proof=null до detached |
| detached: authenticated / reverse pass | extra=base+Rt, retained source/target и существующие ciphertext/M/reverse reservations; guard каждого await |
| detached: forward pass / strictBytes / eventApply | перед decompress/parse добавлен 2*U+32*RECORD.nodes в temporary и local retained, обычные work/record/state caps |
| prepareCompact: jsonEqual | base+Rt+replayed proof + 32*(n+n')+16*MAX_DEPTH; work <= patchWork; после возврата нет ссылок на T/replay proof в candidate |
| compactExport / exportDocument / Blob | единая 12*Ft+4*Tfmt+32*nt+UI над base+Rt до JSON.stringify, cloneNode, HTML/XML serialization, XML parse and Blob; actual Blob.size=Ft |
| dialog / dispatch / revoke | сохраняется тот же immutable Blob и physical envelope под одним lease; no competing operations, no crypto/serialization on confirm; release в finally после revoke, stale guard before dispatch |

Внешний observer compact58-reservation.cjs фиксирует реально вызванные temporary, measure, strict, seal, replay; production telemetry отсутствует. Свидетель отрицательного aggregate admission использует реальные source/candidate bytes, а template bounds синтетического core-test не являются измерением DOM. Native тесты проверяют exact same-format actual Blob.

## Трассировка witnesses

| Requirement | Реализация / фактические тесты |
|---|---|
| HDBMS-36 | core prepareCompact; compact58.test.cjs + compact58-oracle.py (independent crypto, Python strict equality/replay, dictionary and genesis bytes), property sequences, source typed root, mutation witnesses |
| HDBMS-37 | core source-bound snapshot; compact58.test.cjs historical/occupied/multiple slots/source unchanged, browser_compact58.py source file/save comparison |
| HDBMS-38 | core lease/phase and app guard/finally; compact58.test.cjs guard cutoffs/stale/competing/fault, compact58-reservation.cjs real calls; browser_compact58.py cancellation/late callback |
| HDBMS-39 | app preview and Blob dispatch; browser_compact58.py native exact HTML/XML file/HTTPS, positive/negative/zero deltas, exact identity, fault injection; separate rebuild-Blob mutant |
| HDBMS-40 | app explicit private/public and editor/entry consent; browser_compact58.py private reopen, no RPC compaction, no auto-run, offline, source unchanged; published→private warning and same genesis |
| HDBMS-41 | core reservations; compact58.test.cjs actual near-limit fixtures/full source, compact58-reservation.cjs independent observation of actual reserve calls, n3-cash.cjs 720/7200 samples, editor60-resources.cjs 20k events |
| C1-A01/A02 | compact58.test.cjs + browser_compact58.py exact genesis slot/ciphertext/IDH, head=null separate from access revocation |

Structural coverage: original HDBMS-22 gate, unchanged thresholds, exact BASE/HEAD instrumentation isolated from production builds. Native acceptance uses exact artifacts, test-only mutation/trace separate. Full-product gate #66 remains separate. No activation, merge, closure, publication or AES Studio before independent acceptance.

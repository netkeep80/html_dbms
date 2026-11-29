# #60 — действующая матрица приёмки U1

Статус: **ACCEPT U1**. Независимый ACCEPT U1 (P1=P2=P3=0): HEAD `0289e2265825fa75a2e716a454b8c68f41279780`, TREE `e6114bc525bda87adc88fbb2057bd574e3c004fa`, BASE `c1148e7d00897cd2ead734d5d6e7b09b538a0836`. [Решение владельца](https://github.com/netkeep80/html_dbms/pull/68#issuecomment-7255843116). HDBMS-23–35 приняты и активированы; #58 и #66 выполняются отдельно. Все критерии ниже приняты независимым супераудитом. Существующие N3/#49/HDBMS-20 и финальные релизные gates сохраняются; [фактические результаты и оригинальные архивы](editor-60-U1-status.md).

| ID | Принятый положительный и отрицательный witness |
|---|---|
| HDBMS-23 | Native fresh/fragment/publication open: editor collapsed, no eager root text/read; explicit open occupies viewport; keyboard focus/close/reopen; narrow layout, no forced OS fullscreen; dirty close refusal. |
| HDBMS-24 | One renderer on Data/History/Debug, six types incl null, root/doc empty key, special pointers, scalar/array/object; no separate editor; RO controls; no misleading DB pointer on metadata. Inspect module/UI wiring and measure DOM. |
| HDBMS-25 | Node bounded info/children/text/resolve: 64 children, ordering keys/index, huge key summary/exact pointer, Unicode page reverse oracle incl #49 A04, invalid pointer, stale/invalid handle, no mutable reference; native wide values and paged selection. |
| HDBMS-26 | Independent Python RFC6902 oracle, random deterministic actions (rename, insert, move shifts, copy, paste snapshot, cross-doc, raw six ops), duplicate/conflict, root constraints, invalid operation atomic local rollback; exact ordered P and authenticated payload after confirm, replay S equality. |
| HDBMS-27 | Clean/dirty/cancel/apply/stale/store switch/revision/pub/IDH/epoch/session/hash/fault; no physical mutation before confirm, canceled preview/occupied denial unchanged records/pub/S/D/proof/rev, exact successor overwrite, postcommit DOM failure no false rejection, one record and unchanged crypto metrics. Native actual stage. |
| HDBMS-28 | Strict raw input before parse: N0 oracle, -0/overflow/underflow/fraction-to-int/duplicate/UTF8/surrogate rejection, all six types/text mode, big strings/code, exact export/import and cancel; no shortened value serialization; plaintext warning and only selected committed subtree. |
| HDBMS-29 | Search bounded DFS literal key/value including Unicode, empty query refusal and exact empty-key pointer, nested arrays, cross chunk string match, exact pointer result, query/results/work limit incomplete, cancel/stale between yields; no records change; latency/DOM measurement. |
| HDBMS-30 | Multi-event verified history genesis/order/predecessor/timestamp (nonmonotone), metadata paging no decryption on next page, selected whole S reopen, historical RO then explicit edit, occupied confirmation, hidden orphan inaccessible, no cache of historical states; broken/limited/incompatible/invalid-content never complete. |
| HDBMS-31 | Actual decrypted M/ΔD/payload independent crypto+codec oracle, selected event only, debug RO; large event budget refusal, tamper and failure diagnostics, no private D/proof or record mutation. |
| HDBMS-32 | Native new clean container exact default genesis {entry:null}, explicit {} and arbitrary strict object, no starter source, no second genesis in nonempty store, N0 validation and reopen. |
| HDBMS-33 | Missing/null/nonJS/broken/custom entry, editor independent, auto-open fragment/publication no auto-run, explicit launch and consent for synthetic cash, editor open revokes active app only after agreement, refusal preserves active app, stale MessagePort, ACK and RPC8, no new RPC. Full available viewport in app mode, full viewport in editor mode; resize without restarting entry, narrow/wrapped toolbar, all system controls reachable, no outer scroll. Native matrix HTML/XML × file/HTTPS and approved cash, 1920×1080, 1440×900, 900×600, 480×640, 320×568 and 640×360. |
| HDBMS-34 | HTML/XML XSS strings including script/markup/event handlers/URLs/constructor/__proto__/empty keys, no execution/network on view/edit/search/history/debug; save while dirty and selected debug produces clean static template + store only, reopen parity, explicit JSON export only chosen value; no telemetry/storage. |
| HDBMS-35 | Numerical bounds §8, limit-1/at/+1 where feasible, wide array/object, long string/keys, deep nesting, cumulative draft/replay/retained, admission before dangerous allocation, cancellation release and stale async, one heavy job/stage; report observed timing/heap/RSS/DOM/bytes and exact norm counter parity. |

Test implementation mapping: tests/editor60.test.cjs (Node core/view/draft/actions, error and state table, property/mutation/independent oracle adapter); tests/browser_editor60.py (native dual format, file:// and local HTTPS, editor UI/action/context/entry/XSS/save/preview); tests/editor60-resources.cjs (boundary benchmark and actual reserves, not fake state); existing independent oracle augmented only where required. Дополнительные фактические тесты и relations перечислены в итоговой матрице. Test-only HTTPS harness may use Python stdlib TLS + ephemeral test cert or existing test tooling, no runtime deps; check actual secure context and native crypto, reject other network traffic. Test exact artifacts, no instrumented runtime for native acceptance. All data synthetic.

Structural coverage: действуют tests/coverage-structural.cjs/.sh and coverage-browser.py where required to include editor source and exact builder seam; BASE module absence supported explicitly, all new HEAD elements classified changed, no synthetic BASE hits; original hash/maps/samples, module observed required; independent self-test new module covered/uncovered/missing samples. Preserve A04 coverage classification and deletion-only regression. Full new/changed statements/lines/functions/branches 100%, individual unchanged regression 0, all old gates. API/error/state and requirement coverage independent matrix with evidence paths. Build twice, exact HTML/XML and source/license identity, no runtime deps. HDBMS-20 same approved cash exact shell + native CRUD, public deployment только по независимому ACCEPT и разрешению владельца (получены для #60). Release #48/#4/#31/#50/#66 separately. No #58 implementation.

U0 и U1 независимо приняты. При нормативной активации runtime сохраняется, все gates выполняются повторно.

## Обязательные дополнительные witnesses U1-A01–A05 (ACCEPT)

| Уточнение | Наблюдаемый критерий |
|---|---|
| A01 | При 1..10000 append измерить накопленную работу/размер P, включая невалидный большой ввод и длинные pointers; отказ не меняет X/P; после каждого успеха независимый oracle X=Patch(S0,P); завершение аннулирует все handles, continuations, callbacks, release logical reserve. Нет повторного O(P) scan на append. |
| A02 | Допустимый JSON depth=32 внутри genesis/patch payload с дополнительными wrapper уровнями, native HTML/XML reach leaf; недопустимая stored depth отклоняется прежним кодом. |
| A03 | Verified complete DB, detail превышает бюджет: локальный RESOURCE_LIMIT, DB остаётся readable и verified; full replay failure остаётся отличимым. Head=null и invalid open → diagnostic без proof, никакой recovery/record mutation. |
| A04 | Native open collapsed на широком root/большом entry: instrumentation подтверждает отсутствие root serialization и whole-entry clone; source read только после explicit launch/consent и admission, отказ не запускает iframe. |
| A05 | Dirty Save cancel сохраняет X/P и не создаёт файл; discard+Save сохраняет committed state, no new event, no plaintext; stale context отменяет draft, не переносит его. |

U0 и U1 ACCEPT; A01–A05 выполнены и независимо приняты.

## U1-A06–A08 — принятые уточнения независимого супераудита

- A06: каждый preview ключа и значения ≤256 UTF-16 и ≤512 UTF-8 Б; 64×1024≤64KiB, 200×1024≤256KiB. Считаются исходные строки summary/key, не метаданные DOM; Unicode scalar не разрезается, точный ключ/значение доступны через прежние handles. Количественная пагинация и search continuation неизменны.
- A07: явная навигация по документам, страницам и корню прекращает поиск и освобождает handles/continuation до children; committed state не изменяется.
- A08: перед File.arrayBuffer() проверяется RECORD и aggregate draft admission; ограничение 8MiB применяется к полнотекстовому редактированию, не к импорту. Strict UTF-8 и Patch wrapper проходят существующие проверки; отказ до записи.

# HTML_DBMS/5 — #60, U0: проект системного JSON-редактора

Статус: **предложение для независимого утверждения**, не описание реализованного редактора. BASE c1148e7d00897cd2ead734d5d6e7b09b538a0836, TREE 2f8ad7cd4543b3c90aec919f14f7748efc742d3f; #49 completed, G39. Источники: актуальное задание владельца #60/U0 и дополнение «на весь экран и по умолчанию свёрнут», #60, #63, #51, #66, HDBMS-01–22, docs/SRS.md, фактические src/core.js, browser-core.js, app.js, index.html, sandbox.js/html, build.py и тесты. При конфликте прежних текстов с принятыми /5/#49 действует принятый production baseline. Функциональная ориентация на JSONedit, без копирования его кода/дизайна. Все численные локальные бюджеты ниже — предлагаемые для U1, не измеренные характеристики.

## 1. Наблюдаемое исходное состояние и границы

| Факт BASE | Следствие для проекта |
|---|---|
| app.js create(): пустой patch-text → '{}' (не starter); db.genesis(...,{publish:true}); проверка пустого store и confirm | Меняется только значение по умолчанию на {"entry":null}, допускается явно введённый root object; необязательность entry в /5 не меняется |
| showValue/safeValue: readText всего выбранного pointer, root по умолчанию; #value/pre и raw Patch textarea всегда в основном экране | Убрать eager root serialization и постоянно раскрытый сырой JSON; редактор скрыт до явного открытия |
| renderEntry/launch: явное подтверждение для любого JS entry, включая synthetic demo | Нет автоисполнения; сохранить приложение как отдельную команду |
| openInitial: fragment #head=IDH имеет приоритет, иначе publication; open только complete устанавливает head | Auto-open сохраняется; auto-run не вводится |
| readState → clone(atPath(p.S,...)); readText → measureJson+JSON.stringify, 16MiB/250k nodes по умолчанию, full до STATE | RPC оставить; системному дереву нужны малые reads без clone целого контейнера |
| debugDatabase → detached(debug:true), накапливает все details, JSON.stringify; 16MiB/250k nodes; при отказе только report | Ограничить детализацию выбранным событием, не выдавать недопроверенное как complete |
| patchModel: единая COW семантика, path copies, промежуточные лимиты, norm Q; публичный Node patch клонирует всё | Повторно использовать внутренний patchModel для локального draft; не реализовывать второй interpreter |
| app.edit → preparePatch(...,{preview:true}) → trustedPreview → occupied confirm → commit того же stage; busy; context store/head/epoch/session/rev/field/hash | Один write path, не изменять #49. Draft не stage и не proof |
| detached: authenticated backward, forward decode/replay, один установленный proof, noStage/exclusive/guard | История и debug только по этой же verified ancestry, не сканировать физические slots |
| init cloneNode чистого шаблона до отображения данных, save/exportDocument только физический store | Не сериализовать живой редактор; при добавлении статического контейнера он пуст и скрыт в exportTemplate |
| build.py: ограниченный ESM seam core/browser-core, два script markers, XHTML namespace/CDATА, stdlib | Новый модуль подключить одним явным marker/seam, не универсальным bundler |
| HDBMS-20: свежий synthetic demo, exact shell и native CRUD; HDBMS-22: coverage gate | Не менять утверждённый fixture/entry, расширить coverage inventory без исключений |

Не существуют production child HEAD, alias catalog, $refs resolver, patchRoot/patchDocument/createDocument, независимые цепочки или встроенный starter. Ничего из этого не добавлять и не планировать «удаление» несуществующего кода. Исчезнут только фактические UI-дубликаты после функциональной замены. Никакой модификации wire, N0, FIFO W=16384, codec, формул, нормативных счётчиков, proof, криптографической стоимости штатной записи и #49.

## 2. Декомпозиция и направление зависимостей

```text
main shell (app.js): единственный store/head/epoch/session + busy
    |-- запуск entry -> существующий sandbox / MessageChannel / RPC
    |-- системный полноэкранный JSON editor (предлагаемый src/json-editor.js)
    |      |-- renderer: узлы, lazy tree, selection, свойства, search
    |      |-- controller: view / local draft / action-to-RFC6902
    |      +-- адаптер источника: Data | History | Debug
    |               -> browser-core: узкая доверенная поверхность
    |               -> core: private bounded view/draft/history lease
    |-- существующий edit(ops,ctx) -> #49 -> commit
    +-- validation/recovery/publication/save: существующие полномочия
core: current proof S/D, patchModel, detached, resource reservation
```

Один renderer, один набор DOM-виджетов, общие свойства и пагинация. Различие режимов определяется источником read и правом edit, а не копией компонента. Дерево: виртуальный корень источника; node descriptor не содержит ссылку на JSON object/array, S,D,proof. История и debug могут иметь служебный виртуальный root (event metadata + payload, technical details); это UI-JSON, не stored fields и не адреса для Patch. Pointer документа обозначается только для materialized state/draft; указатель metadata маркировать как «путь представления», не DB Pointer. #49 сохраняет собственное доверенное представление stage; общий bounded text reader можно выделить лишь если доказана identity и полная регрессия, не заменять trusted preview в U0/U1 ради унификации.

Минимум новых production-файлов: один json-editor.js (контроллер/renderer, замыкание, переданные capabilities), CSS в index.html; при необходимости вынести CSS только если объём оправдает. src/core.js — private read/draft/history mechanics, browser-core.js — строго выбранный trusted API, app.js — context/actions/edit/entry lifecycle. build.py добавляет ровно один marker с проверкой уникальности и точного исходника; XML-ветвь проходит тот же seam. Не создавать SDK, framework, service worker, persistence, iframe для редактора, новый формат. Модуль не доступен entry. При code review проверяется направление зависимости: только shell вправе вызвать edit/commit/save; editor получает callback, а не physical store.

## 3. Компактный интерфейс (схема, не готовый UI)

Свернуто при каждом открытии/загрузке контейнера (HDBMS-23):
```text
HTML DBMS 5.0  [Новая] [IDH ...] [Открыть] [Сохранить] [Инфо] [Валидация]
               [JSON-редактор ▸] [Приложение / Запустить]
Статус: БД проверена и открыта · текущая версия · публикация
┌───────────────────────────────────────────────────────────────────────┐
│ прикладное окно (после явного запуска) / нейтральная пустая область    │
└───────────────────────────────────────────────────────────────────────┘
```
Развернуто (весь доступный viewport CSS fixed/inset, не разрешение OS Fullscreen API):
```text
┌ JSON-редактор   IDH [точный, копировать] [verified / historical] [Свернуть ×] ┐
│ [Данные] [История] [Отладка]     [Поиск…] [Найти] [Стоп]   [Путь ↗]          │
│ [Редактировать] [Применить] [Отмена draft]  [Импорт] [Экспорт] [Raw Patch]   │
├ Документы ─────┬ Дерево JSON (страницы) ───────┬ Свойства / Текст ──────────┤
│ Вся БД  ''     │ ▾ {} root                     │ имя/индекс: ...            │
│ entry          │   ▸ entry  object             │ JSON Pointer [Копировать]│
│ transactions   │   ▾ transactions array (720)  │ тип [object/array/…]      │
│ справочники…   │     ▸ 0 object                │ значение / текст JSON     │
│ [ещё 64]       │     ▸ 1 object                │ [Изменить] [Переименовать] │
│                │     [следующие 64]            │ [Добавить] [Удалить]       │
│                │ [выбор/↑↓/←→]                 │ [Копировать] [Вставить]   │
├────────────────┴──────────────────────────────┴────────────────────────────┤
│ read-only / draft N операций / diagnostic; раскрытие не записывает БД      │
└─────────────────────────────────────────────────────────────────────────────┘
```
Только synthetic names в примере, никаких IDH/данных из скриншота. Root initially collapsed or root level only, без eager раскрытия. Список документов — страницы собственных полей корня, не отдельный каталог. В Истории слева страницы событий (ordinal/genesis/head/timestamp), дерево payload + metadata; в Отладке — тот же renderer с record M/A/payload/diagnosis. Узкая ширина: три области по вкладкам «Документы/Дерево/Свойства», selection/focus сохраняются. Keyboard: Tab, arrows, Home/End внутри видимой страницы, Enter раскрыть/выбрать, Escape свернуть только после проверки dirty; возврат focus к кнопке. Явные тексты статуса и aria, не только цвет. Read-only controls disabled, длинные ключи/строки с маркером и доступом к точному фрагменту, никогда не подставлять сокращённый текст как value. Preview #49 выводится поверх редактора доверенным host, фоновая панель inert; фокус подтверждения/отмены, no bypass. Не использовать системный Fullscreen API и не требовать разрешения браузера.

## 4. UI автомат и контекст (HDBMS-23/27/30/33)

Состояние базы: Empty/Unselected → Opening(ticket) → Complete(head,rev) или Failure(status,code). Failure не имеет доступного materialized S; только diagnostic (свернутый редактор можно открыть для Debug). Исторический выбор означает выбранный IDH предка явно проверенного anchor, либо вручную введённый IDH с unknown currentness. Не доказывать «последнюю версию» по timestamp или всем slots. Head без публикации, отличный от опубликованного, не обязательно исторический; любой выбранный IDH сначала read-only, кнопка «Редактировать эту версию» явная, для ancestor/unknown предупредить об overwrite и несохранении последующих состояний. Точный occupied устанавливается только #49.

| Состояние UI | Разрешённые переходы / эффект |
|---|---|
| Collapsed | Open editor → Visible read-only; нет read tree/debug до запроса. Auto-open БД не открывает редактор |
| Visible Data RO | select/expand/search → тот же контекст; start edit → DraftClean; History/Debug → RO; collapse → release view |
| History/Debug RO | запрос страницы/record; select historical snapshot → cancel leases/draft, open verified IDH, Data RO; diagnostic failure → без payload, no edit |
| DraftClean/Dirty | допустимое действие → новый локальный candidate+P; invalid/refusal → прежние candidate/P; отмена → release, Data RO |
| Dirty → context switch/collapse/entry launch/save | явный выбор «отменить действие / отбросить draft и продолжить»; save сохраняет только committed state, предупреждать о draft; не записывать draft автоматически |
| Dirty → Apply | check context; release read/search/history/clipboard/draft candidate; handoff P; busy → Preparing → Preview → confirm → occupied? отдельное согласие → commit |
| Preview cancel/denial/RESOURCE_LIMIT | no physical write; P освобождается (перед Apply явно сообщить, что отмена завершает draft); Data RO на прежней verified версии, если ещё current |
| Commit | один event; update selected IDH/revision, release old draft/handles; entry change → renderEntry; errors postcommit не превращают commit в отказ |
| External forced change (hashchange, input IDH, import/recovery, revision/session loss) | немедленно отменить draft, read jobs, search, stage; очистить plaintext UI; stale results suppressed. Не переносить P в другой IDH |
| Busy | не запускать competing heavy operation; open supersedes по существующему ticket; check after awaits, before publish/render |

Решение на утверждение: при раскрытии редактора, если iframe активен, предложить явно остановить приложение (отказ оставляет collapsed); revoke текущей сессии по существующему пути. При раскрытом редакторе приложение не работает; после сворачивания — обычная кнопка запуска, без auto-run. Это исключает одновременный RPC read/write и draft/retained view, не меняет RPC API. Внешний RPC/queued message после revoke отклоняется. При запуске entry из состояния с dirty draft требуется discard. Если #49 запущен из прикладного RPC, редактор не может перехватывать подтверждение; busy/lease как сейчас. При входе в editor или выходе из него не изменять store/revision/publication, допускается epoch/session revoke. Не блокировать повторный выбор UI из-за старого callback: все async результаты и handlers привязаны к view generation, store/rev/IDH/epoch + context field/hash/session существующего guard. Revision меняется также publication/recover: draft stale, не silently rebase.

## 5. Контракт read/draft API — проект, не экспорты BASE

Названия ниже условные до U1; capabilities возвращаются только доверенному shell. Существующие readState/readText остаются для RPC/export/тестов, debugDatabase сохраняется до доказанной эквивалентности совместимого диагностического интерфейса (не второй UI). Не расширять RPC. Новый view lease один на активный источник; draft lease один, не stage; history index максимум один. Все opaque handles frozen/WeakMap/private, проверка owner/rev/head/ticket/view generation перед каждым доступом; никакого доступа к JS-ссылкам S/D/proof. Открытие view не выполняет криптоработы для Data complete; чтение скалярных summary не копирует целое поддерево. read source выбирается доверенным shell, не произвольным callback от entry.

| Предлагаемый вызов | Результат / ограничения |
|---|---|
| beginView(store,head,source) / endView(handle) | root node handle, generation, source; только verified current proof для Data; draft/private event source согласно контракту |
| nodeInfo(view,node) | type, childCount или bounded count/paging hint, key/index preview, scalar summary, truncated; все primitive copies, exact key доступен отдельно |
| children(view,node,offset,limit<=64) | bounded page ordered children descriptors, next/previous ordinal; массив index; object own keys в порядке JSON.stringify, no inherited fields; один bounded transient key vector на выбранный объект, без permanent parallel index |
| textPage(view,node,field,offset) | точный фрагмент JSON value, key или pointer, offset/next/previous; #49 canonical Unicode boundary algorithm reuse, ≤4096 UTF-16, один курсор; произвольный seek bounded |
| resolvePointer(view,pointer) | node handle только действующего источника; RFC6901, собственные ключи, depth; error INVALID_POINTER; никаких $ref resolver |
| search(view,query,continuation) / cancelRead | bounded DFS в порядке дерева, cooperative chunks, выдача найденных node locator, reachedEnd/limited, без regex/backtracking |
| beginDraft(store,head) / appendDraft(draft,ops) / discardDraft | detached operations validated, patchModel on current candidate, cumulative bound, atomic local append; no prepare/crypto or physical mutation |
| takeDraft(draft) | передать ровно исходный ordered P в shell.edit; освободить draft/candidate/view до prepare; guard before handoff и prepare; один owner P |
| historyOpen(store,anchor,guard) / historyPage(lease,offset) / historyEvent(lease,ordinal,mode,guard) / endHistory | metadata after full verified two-pass; bounded selected record source; никакого raw ciphertext write, D или proof |
| existing readText(...,true) | explicit export committed exact selected value, resource admission incl Blob; draft export only after commit; plaintext warning |

Большой ключ не помещается в descriptor: handle хранит внутри ядра immutable own-key/token reference, наружу только короткий preview+длина. Exact RFC6901 pointer materialize только при явном copy/action (копируется собственно pointer, не JSON-строка с кавычками), bounded до действующего pointer/record cap; при превышении RESOURCE_LIMIT без сокращения. Полный pointer path строится стандартным escapePtr для каждого token; no alternate wire dialect. Приватные ordinal locators — только UI handle для поиска/навигации, не IDH или новый JSON Pointer. Handles не живут дольше страницы/selection/expanded ancestors; max 1024. Key vector на широком объекте O(k), измерить и отказать перед резервом; при переключении освобождается. Нельзя синхронно перебрать все строки/узлы при выборе; точное длительное чтение допускается через bounded chunks. Устаревший read → STALE_TRANSACTION, unverified → UNVERIFIED_HEAD, bad pointer → INVALID_POINTER, строгий текст → INVALID_JSON/INVALID_NUMBER, invalid patch/root → INVALID_PATCH/INVALID_ROOT, resource → RESOURCE_LIMIT. Существующие diagnose status не подменять.

## 6. Draft: одна семантика, последовательность действий (HDBMS-26/27/28)

Формально S0=current proof.S, P=[], X=S0. Для каждого атомарного UI действия образуется непустой список стандартных операций G. Строгий ввод parseJson до потери исходных лексем, validate V/RECORD и N0; новые значения отделены от UI. Внутри core, private patchModel(X,G, size(X), local, remainingNorm) выдаёт X', size, Q. Проверить итоговый root object и суммарные operation/node/byte/work/reserve limits. Только после успешного результата заменить X и дописать G к P, увеличивая накопленный Q. При ошибке ничего не менять. X — одна private COW projection с shared immutable subtrees, не clone всей S, не proof, не новая история; никаких криптографических вычислений и изменения counters. Для каждого действия выбор path относительно **текущего X**, не S0. Не сохранять промежуточные X; no undo stack (пользователь может отменить весь draft). Selection/handles invalidated при успешном append, восстанавливать выбранный указатель только если существует; при исчезновении выбрать ближайший действительный ancestor. No автоматического переписывания прикладных ссылок.

| Действие | RFC6902 G и ограничения |
|---|---|
| Добавить поле/документ | add /escapedKey; если существует, явно выбрать replace или отменить (raw Patch сохраняет RFC add overwrite) |
| Удалить | remove существующего path; корень удалить нельзя; удаление документа логическое, history остаётся |
| Rename ключа | move from old path to new path, только own object sibling, конфликт по exact decoded key → отказ либо отдельный явный выбор replace; same key → no-op без P; пустой допустим |
| Replace value/type | replace существующего path, строгий JSON; явный literal нового типа, без coercion; root replace только итоговым object |
| Вставка/перенос array | add index / '-' append; move from i to j означает **финальный** индекс j после удаления; [a,b,c,d], move /a/1→/a/3 даёт [a,c,d,b]; для «перед исходным k» вычислить j=k-(i<k?1:0); no move into descendant |
| Copy/paste | локальный один clipboard со строгим отделённым JSON subtree, paste add/replace; clipboard bound и discard при context change; raw RFC copy имеет точную semantics источника на момент операции (не ссылку на будущий X). Clipboard не постоянное хранилище |
| Text subtree | exact untruncated JSON read; заменить выбранное поддерево одной replace после strict parse; root object; no generic diff, no roundtrip через UI summaries |
| Import | standalone UTF-8 JSON, size preflight до file.arrayBuffer, decoded duplicate/N0/scalars; выбрать точное поле, add/replace в draft, отмена prompt no action |
| Advanced raw Patch | строгий nonempty array, все шесть операций, path/from global; применить G к X целиком; transient non-object допускается внутри G если итоговый root object; test-only допустим |
| Export | выбранное **committed** S по IDH, отдельный plaintext warning; не draft/debug/metadata; никаких дополнительных history/keys |

Не скрывать, что N0 хранит V, не исходную числовую лексему: точный ввод проверяется до parse, затем отображается JSON.stringify принятого binary64 (не исходное написание 1e0). UI number — один тип; integer/fraction только информативное отображение. Переименование $refs/entry/constructor/__proto__ обычными safe own-key операциями; entry impact предупреждается #49. Не использовать assign/setter для недоверенного ключа. Clipboard local paste distinct from RFC copy (снимок момента копирования). Нормативный Q накопленного P при final prepare вычисляется существующим движком заново до подтверждения; draft-оценка не меняет Q или proof. Exact stage после Apply — единственный доверенный источник commit, никакой повторной подготовки после confirm.

Предлагаемая память draft: не держать X при prepare; takeDraft переносит единственный P, освобождает X, view cursors, clipboard, history lease и DOM buffer, вызывает существующий edit(P,ctx) с исходным context. После отказа draft завершён, пользователь предупреждён до Apply. Это намеренный компромисс вместо удержания второго состояния через stage; повторный draft создаётся явно. При draft append сохраняется прежний X до atomic local success, учитывать оба candidate логическими резервами и COW slots до allocation. Принимается возможный RESOURCE_LIMIT для очень крупных изменений; не ослаблять accepted limits, не обещать, что всякая valid state редактируема в любой комбинации буферов.

## 7. История и отладка без второго replay-движка (HDBMS-30/31)

Один anchor — выбранный verified IDH при запросе Истории. Два существующих прохода detached с ограниченным observer: в backward после authenticated header сохранить metadata; только после полного forward success сделать её доступной. Metadata в genesis→anchor порядке: ordinal (UI, не wire), IDH, previous/null, timestamp/null, kind; счётчики/codes report. Не извлекать timestamp для определения порядка. Не сканировать records, не перечислять неизвестные HEAD и старые orphan slots. Локальный массив metadata <=20000 (8MiB logical reserve, см. §8), не постоянный физический индекс. Не хранить все payload, M или snapshots. Листание metadata не decrypt. При выборе события для tree payload/Debug выполнить существующий detached replay anchor с ограниченным collect-on-match для одного ordinal, затем открыть единственный view source после полного успеха. Может быть дорого для длинной истории; U1 измерить; не вводить cache/checkpoints без доказательства. Selected payload exact parse из admitted B; debug actual M canonical Base64url (или bounded view с точным доступом), ΔD A, dictionaryLength, predecessor, timestamp, IDH, counters/report; не отдавать D/private proof и не reserialize M из JSON. Metadata/record источник RO. Для больших M/payload, превышающих разрешённый budget detail, показывать RESOURCE_LIMIT с точным размером/метаданными и возможностью выбрать меньший record; не считать ограничение повреждением и не выдавать truncated data за полное. Предлагаемый targeted detail допускает до RECORD только при агрегатном резерве, не обязательная копия всей истории.

Исторический snapshot: explicit select known event → обычный openDatabase(store,IDH) → один новый complete proof, Data RO, старый proof/record lease освободить; сохранить только anchor IDH и при необходимости заново построить metadata (не держать два state). Вход через вручную указанный IDH/fragment аналогичен. Для broken/limited/invalid-content/incompatible — только существующий диагностический report, включая failedHead/authenticatedDescendants только если доказаны; не выставлять partial payload/ S и не инициировать recovery. Не обещать «историю поля» как стабильную идентичность: whole DB snapshots; поиск внутри выбранной версии. Если future filter по pointer, отдельное обоснование с ancestor replacement, move/copy и array shifts; не часть U0. Возврат к anchor — explicit verified open; если slot перезаписан, обычный failure.

## 8. Предлагаемые локальные бюджеты и доказательство необходимости (HDBMS-35)

Принятые caps неизменны: STATE 32MiB/500000/depth32, RECORD 40MiB/600000/depth32, max Patch10000, backward/forward128MiB, replay nodes1000000/events20000, PatchWork128MiB, ReplayWork1GiB, encoder512MiB, proofReservation=bytes(S)+16*nodes(S)+|D| (до ~39.65MiB), temporary256MiB, store/container64MiB, debug16MiB/250000, RPC8. Local UI limits ниже — **дополнительная политика**, не нормативная стоимость истории. 1 MiB=1048576 bytes. Logical reservation не обещание hard heap/CPU.

| Ресурс | Предложенный cap / единица |
|---|---|
| Страница children/history/documents | 64 descriptors; ≤64KiB UTF-8 summaries на страницу, каждая строка preview≤256 UTF-16; длинное поле отдельно exact textPage |
| Tree | ≤512 видимых строк в общей панели, ≤4096 DOM nodes редактора (elements/text/comments, включая controls), ≤1024 живых node handles, depth≤32; при cap collapse/evict незакреплённые ветки с явным маркером, no auto traversal |
| Exact text | ≤4096 UTF-16 units / page, symmetric boundary, 1 cursor; key vector + stack ≤16*RECORD.nodes+256KiB (~9.41MiB) по существующей оценке #49, один vector на открытого ancestor по необходимости; no page index |
| Search | literal case-sensitive Unicode substring keys/string/scalars canonical text, no normalization, no regex; один DFS continuation, ≤200 results/page set (≤256KiB descriptors), ≤2048 nodes или 256KiB UTF-16 scan/chunk (whichever first), ≤32MiB логически просмотренного UTF-16 текста (2 Б/единицу) и 500000 visits суммарно на один запрос; continuation для страниц результатов только явно внутри оставшегося бюджета; при исчерпании бюджета остановиться, mark incomplete и предложить сузить область; long scalar chunks carry bounded query overlap, query 1..256 UTF-16 (пустой поиск не запускается; пустой ключ доступен exact pointer '/'); check cancel at each chunk + yield |
| Draft | ≤10000 ops, P ≤40MiB/600000 nodes/depth32, cumulative norm Q≤128MiB, local work cumulative≤128MiB per draft (отдельно, без history counters); reserve retained X logical bytes+16*nodes, P 3*bytes+32*nodes+256/op, clipboard и text buffers; combined draft cap 96MiB до global admission. No retained candidate history/undo |
| Text editing | explicit full subtree JSON text ≤8MiB UTF-8 + ≤8Mi UTF-16 units, preflight before parse/copy; большие значения readable via pages, replace/import/advanced raw Patch under RECORD/aggregate limits; отказ editing full text не обрезает данные |
| Clipboard | one JSON subtree ≤8MiB UTF-8/100000 nodes, 3*bytes+16*nodes counted; system clipboard exact pointer/value only explicit, fallback plain download or bounded selectable text |
| History metadata | ≤20000 entries, charge 320 B per fixed record (6.1MiB) + ≤1MiB page/control reserve, cap8MiB; release before snapshot open/write; no M/S/D cache |
| Selected event detail | one event; payload≤RECORD, M≤accepted M cap, reserve actual logical sizes including Base64 expansion only on demand (bounded pages), report fields; proposed detail reserve≤64MiB, may refuse earlier by 256MiB aggregate. Never retain all debug records |
| Shell buffers | editor DOM/text/descriptors/search handles combined logical reserve≤16MiB excluding above draft/history/detail; use actual bounded strings + conservative node/handle charge (256 B/element/handle minimum), account file/import/export staging separately |
| Heavy job/cancel | one heavy job/stage, mutually exclusive history replay/draft stage; read chunks yield and check epoch/rev/ticket before/after awaits; no task queue retaining multiple large payloads |

Общая admission: существующие private temporary(...) проверки расширить на живые UI leases. R=proofReservation(current)+R_draft+R_view+R_history+R_detail+R_UI+R_io. Перед любым новым allocation/checkpoint требовать safe integer nonnegative, R + projected transient work buffers <=256MiB; существующие проверки detached/prepare/export учитывают R_extra либо сначала освобождают соответствующие leases. Не складывать дважды один уже учтённый allocation без необходимости, допускается явно консервативная оценка shared subtrees. Перед COW copy применять существующие проверки slots, total bytes/nodes; retained draft old X и proposed X учитываются одновременно до замены. Перед Object.keys/huge strings/JSON.stringify/parse/Blob проверять upper bounds из private sizes, exact measuring under local work; если нет доказуемого верхнего bound — отказ, не аллокация «для проверки». UI budget нельзя считать лимитом JS heap; actual RSS/heap/browser overhead измерять. Save/export при dirty release/explicit discard либо отложить, чтобы не складывать большие buffers. At apply R_draft/cursors/detail=0 except one transferred P; existing #49 trace already conservatively reserves caller P; incorporate any still-held UI buffers or release before prepare. No changes to accepted Q, counters, physical store cap or crypto; new UI reads/draft preflight local work only. No guarantee every valid 32MiB state fits all edit operations (core already can refuse). New caps must be independently accepted; U1 may propose numerical correction with evidence before acceptance, not silently relax.

Измерения U1: baseline exact main и candidate на одном runner/Chromium/Node; warm/cold отдельно, 5+ repetitions (median/p95/max, raw logs). Approved synthetic720/10 catalogs: first load collapsed/no root serialization, editor open/first expansion, import/edit/search/render, exact stage+commit, native CRUD. Long histories 721 records/7200 ops и synthetic near20k events within admitted budgets, history metadata initial/page/selected event/snapshot, count decrypt+CPU; no claims about invalid fixture. Boundary root width400k, array100k, 30MiB string, N0/Unicode/long keys, depth32, near500k nodes, oversized/aggregate denial; measure forward/reverse pages, first wide object cost, search chunk/yield latency, cancellation/stale and retained after GC (not guarantee), DOM/handles high-water, logical reserve, actual heap/RSS where supported, raw store/container/source bytes, build determinism. Proposed usability targets for synthetic: zero eager root serialization collapsed, <=512 rows, first expansion p95<=100ms, successive page p95<=50ms, search chunks p95<=50ms; wide keys/replay may exceed, report actual, independent decision if targets missed. No full JSON/DOM duplication or complexity merely to hit timing. Confirm same prepare/commit crypto 2/1/0/1/0 and 0 extra after confirm, replay counters parity.

## 9. Entry and privacy (HDBMS-32/33/34)

Default genesis exactly {"entry":null}, no embedded starter/JS. Explicit strict root input remains available; {} and arbitrary entry valid. Entry ordinary field; editor available without app. Default open is current verified fragment/publication unchanged, collapsed editor, application not executed automatically even on approved synthetic Pages. User explicitly launches valid JS entry with existing confirmation; for missing/null/invalid show neutral status, no failure of DB opening. No special trust flag based on name/URL, no synthetic allowlist bypass. Preserve actual cash entry and approved fixture hash. Sandbox allow-scripts/no same-origin, CSP, MessageChannel, 8 RPC, existing ACK/revoke semantics and read/patch/getHead unchanged. Editor not exposed to iframe; DOM textContent/createElementNS, safe inputs; no eval/innerHTML from data, script-looking strings/URLs inert, no hyperlinks automatically followed. Save clones clean exportTemplate (captured before editor render) and inserts only physical store; plaintext draft, selected values, debug, dictionary, proof, search, clipboard, iframe and UI expansion excluded. Export standalone JSON explicit plaintext warning, exact selected committed value only; no telemetry/network/localStorage. Do not copy private screenshot IDH into repo. Manual #31 Windows/MAX remains separate.

## 10. Requirement transition and actual removal map

Candidate HDBMS-23–35 are **not accepted/current/published**; lifecycle false, documents/requires relations only at U0. Normative text in respective YAML; §2–9 specify referenced design parameters and implementation rationale. Actual implemented_by/verified_by edges added only in U1 after artifacts exist, not bogus evidence. Existing HDBMS-01–22 files unchanged on U0 branch. U1 must revise existing requirements where actual behavior changes:
- HDBMS-02: default collapsed fullscreen editor, three modes, explicit entry/app separation and lifecycle; keep existing shell/security/RPC/save/recovery.
- HDBMS-11/16: new readable editor seam, dual parity, updated embedded architecture; no change to license/stdlib/no runtime dep.
- HDBMS-14: local bounded UI/draft/read/history reservations and cancellation; normative counters unchanged.
- HDBMS-18: obsolete factual status “N3 production в Draft PR… #49… не реализованы” correct to accepted integrated /5/#49 plus actual #60 status at U1. HDBMS-12 auto-open/URL unchanged, explicit tests; HDBMS-08/17/21 unchanged semantics, add verified_by relations to new witnesses, no new pipeline.
- HDBMS-20/13: retain exact synthetic approval/HDBMS-20, update tests for new editor launch path not cash fixture; HDBMS-22: extend coverage inventory and test structural gate on newly added source with no BASE map (treat entire new module changed; fail closed if missing HEAD samples). Current gate rejects unmeasured module; don't invent baseline coverage for it. No weakening deletion-only/implicit else gates.
- SRS/README/src/architecture.txt: correct actual stale status of #49 (SRS earlier text says preview not implemented despite HDBMS-21); replace UI descriptions only on actual implementation. Preserve old decisions via Git, not duplicate normative active claims. U0 does not assert implemented changes.
- Actual #pointer/#read/#value and eager showValue/safeValue, raw debug-panel/#debug-raw and debug-toggle currently duplicate general JSON UI: move into unified editor source and remove superseded DOM/handlers once replacement passes. Existing raw Patch/JSON import/export functions migrate to editor/controller and common edit; retain advanced capability. Existing validation/info/recovery/save/publication/IDH controls and #49 preview retained. No removing independent tests; update UI selectors to assert equivalent/stronger behaviors, retain semantic witnesses. debugDatabase public trusted function remains until reachability/compatibility inventory justifies replacement; targeted API not a second visible debugger. No cleanup of unrelated files/#66.

## 11. Acceptance matrix U1 (planned, not run)

See docs/editor-60-acceptance.md. U0 gate: independent agreement on proposed requirements, API/leases, numeric caps, fullscreen and entry behavior, exact baseline, no production changes. U1 gate: implemented/verified relations for each candidate requirement, complete API/error/state witnesses, 100% new/changed structural coverage and no regression, exact main baseline. Existing N3.1/#49/HDBMS-20 unchanged. Independent Patch oracle (Python or existing n3-oracle.py extended for UI-generated ordered operations) compares candidate, stage payload decrypt, committed state, reopen/replay; no comparison of only implementation to itself. Fuzz/property and mutation checks: generated object/array/scalar/key sequences with deterministic seeds, mutation of path escaping, move index, stale guard, XSS-safe DOM, budget and coverage gate; fail on killed essential mutant absence or report specific limitation. Tests run native HTML/XML file:// and test HTTPS origin on synthetic-only (TLS local test harness, not public Pages candidate); actual Pages deployment only after future acceptance and owner gate. Verify offline/no network other than requested HTTPS document. Full #31 manual Windows/MAX remains separate. STOP before implementing production editor.

## 12. Утверждение U0 и обязательные уточнения U1-A01–A05

Независимый вердикт владельца: ACCEPT U0, HEAD 5632fd1139836aa0afd6a8ad3f5e045869a2aee1, TREE f6031292366d4aa575a59a9ada448b1abf54a278, BASE c1148e7d00897cd2ead734d5d6e7b09b538a0836. Разрешена реализация U1 в Draft #68, не merge и не deployment. HDBMS-23–35 остаются не действующими до принятия фактического продукта; численные бюджеты §8 приняты как начальные. Следующие уточнения имеют приоритет над неоднозначностями проекта.

- U1-A01 (HDBMS-26/27/35): накопительная локальная работа учитывает входной строгий текст, измерение и отделение G, проверку P, pointers, COW и операции, включая неуспешные попытки. Размер P ведётся инкрементально по точно измеренным G, без повторного полного обхода/копирования P на каждом append. Любой отказ сохраняет прежние X и P, допустимо расходование бюджета локальной работы на отказ. При завершении draft освободить все удерживающие ссылки, node handles, continuations, callbacks; инвариант X=Patch(S0,P) после каждого успеха. Не менять нормативный Q.
- U1-A02 (HDBMS-24/25/31): stored JSON depth=MAX_DEPTH без изменений. Отдельная ограниченная глубина UI wrapper (до 4 служебных уровней сверх stored depth); genesis/patch/payload с полной допустимой глубиной доступны в History/Debug. Служебные пути не являются DB Pointers.
- U1-A03 (HDBMS-30/31): статус full replay отделён от локального detail RESOURCE_LIMIT. Отказ detail не отменяет ранее complete verified DB/proof. Диагностика доступна при head=null и при неуспешном open, без complete proof; recovery только существующее отдельное действие, не из просмотра.
- U1-A04 (HDBMS-23/33): убрать eager root serialization. Доступность entry определять по ограниченным свойствам, не clone всего /entry; полное source/export получать только при явном запуске после согласия и admission. Не запускать entry автоматически.
- U1-A05 (HDBMS-27/34): Save при dirty требует явного выбора: отменить сохранение и сохранить draft либо отбросить draft и сохранить только committed physical state. Никаких автоматических записей, утечки draft или молчаливого discard.

Утверждение U0 не является доказательством исполнения U1. Все дальнейшие измерения, acceptance и relations должны соответствовать фактическим исходникам и тестам.

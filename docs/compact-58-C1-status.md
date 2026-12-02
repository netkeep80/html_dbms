> Исторический отчёт исходной приёмки. Не является результатом новой HTML-only приёмки от 2026-12-02; оригинал сохранён в Git.

# #58/C1 — реализация кандидата (не независимый ACCEPT)

**Актуальный статус:** Независимый ACCEPT C1 (P1=P2=P3=0), HEAD `547ae04c07561d755578c541a175a257be071104`; активация HDBMS-36–41 коммитом `e8cf58a8c2cf660088214969ac76dc9fd843271d`, merge PR #69 `5c624bb45e9affacf70ccc9edc0163af0898776f`, Issue #58 closed/completed. [Приёмка интеграции](https://github.com/netkeep80/html_dbms/pull/69#issuecomment-7262542066). Ниже сохраняется исторический C0/C1 проект и исходные условия его приёмки; формулировки «кандидат», lifecycle false и STOP относятся к указанным историческим HEAD, не отменяют действующие HDBMS-36–41. Окончательная приёмка #66 и отдельные релизные gates остаются обязательными.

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
| compactExport / exportDocument / Blob | единая 12*Ft+4*Tfmt+32*nt+UI над base+Rt до JSON.stringify, cloneNode, сериализации HTML и Blob; фактическое Blob.size=Ft |
| dialog / dispatch / revoke | сохраняется тот же неизменяемый Blob и физический envelope под одной арендой; без конкурирующих операций, криптографии/сериализации при подтверждении; освобождение в finally после revoke, проверка устаревания перед передачей |

Внешний наблюдатель compact58-reservation.cjs фиксирует реально вызванные temporary, measure, strict, seal, replay; production-телеметрия отсутствует. Свидетель отрицательного совокупного допуска использует реальные байты источника/кандидата, а границы шаблона синтетического теста ядра не являются измерением DOM. Нативные тесты проверяют фактический точный Blob того же формата.

## Трассировка witnesses

| Требование | Реализация / фактические тесты |
|---|---|
| HDBMS-36 | prepareCompact ядра; compact58.test.cjs + compact58-oracle.py (независимая криптография, строгое равенство/replay Python, байты словаря и genesis), последовательности проверки свойств, типизированный корень источника, свидетельства мутаций |
| HDBMS-37 | снимок ядра, привязанный к источнику; compact58.test.cjs: исторический/occupied/несколько slots/источник неизменен, browser_compact58.py: сравнение исходного файла и сохранения |
| HDBMS-38 | аренда/фазы ядра и guard/finally оболочки; compact58.test.cjs: границы guard/устаревание/конкуренция/сбой, compact58-reservation.cjs: реальные вызовы; browser_compact58.py: отмена/запоздалый callback |
| HDBMS-39 | preview и передача Blob в оболочке; browser_compact58.py: точный нативный HTML file/HTTPS, положительные/отрицательные/нулевые разности, точная идентичность, внедрение сбоя; отдельный мутант повторной сборки Blob |
| HDBMS-40 | явный выбор приватности/публикации и согласие редактора/entry в оболочке; browser_compact58.py: приватное повторное открытие, без RPC компактификации, автозапуска, сети и изменения источника; предупреждение опубликованный→приватный и тот же genesis |
| HDBMS-41 | резервы ядра; compact58.test.cjs: фактические наборы близко к пределу/заполненный источник, compact58-reservation.cjs: независимое наблюдение реальных вызовов резервирования, n3-cash.cjs: выборки 720/7200, editor60-resources.cjs: 20k событий |
| C1-A01/A02 | compact58.test.cjs + browser_compact58.py: точный slot/шифротекст/IDH genesis, head=null отдельно от отзыва доступа |

Структурное покрытие: исходный критерий HDBMS-22, пороги неизменны, инструментирование точных BASE/HEAD изолировано от production-сборок. Нативная приёмка использует точные артефакты, тестовые мутации/трассировка отдельно. Общепродуктовый критерий #66 остаётся отдельным. Без активации, merge, закрытия, публикации или AES Studio до независимой приёмки.

<a id="58c1--sc2-targeted-witnesses-executor-no-accept"></a>

# #58/C1 — целевые проверки SC2 (исполнитель, не ACCEPT)
Production-код неизменен относительно принятого SC1. См. независимую матрицу приёмки и отчёты SC1. Дополнения SC2:
- SC2-A01: tests/browser_compact58.py, sc2_native, нативный HTML. Фактическая смена input/hash после кандидата, устаревшие callback, исключение сериализатора, повтор, повторное подтверждение, тот же Blob, точный stringify физического store, число клонирований и сериализаций экспортного шаблона, число URL/create/revoke/dispatch; байты источника и неопубликованный head неизменны.
- SC2-A02: ресурсы tests/compact58.test.cjs: хэш всего канонического источника до/после совокупного отказа, те же proof/rev, реальный повтор. Длинная история tests/editor60-resources.cjs: повторно использовать набор 20,000 событий, независимо выполнить seal стандартного successor вне допуска локального writer, реальный verifier ограничен на 20,001 аутентифицированном физическом событии, без кандидата и с явным отказом recovery; повтор на том же источнике с допущенным историческим якорем, сохранение SHA-256 всего источника.
- SC2-A03: tests/browser_compact58.py sc2_rpc: внешний наблюдатель MessageChannel установлен до фактического bootstrap sandbox с непрозрачным origin, реальный запрещённый метод на подлинном переданном канале, SecurityError доступа к DOM/API родителя, старое подлинное MessageEvent удержано на границе получателя и затем передано исходному обработчику после отзыва сессии и повторного запуска; байты источника/head неизменны, ноль скачиваний компактной копии без окончательного согласия. Удержанный callback — тестовое свидетельство планирования, не утверждение, что закрытый browser port ещё может доставлять сообщения.

<a id="cap-reachability"></a>

## Достижимость ресурсных границ
STATE 32 MiB / 500,000 узлов / глубина 32 — подмножество RECORD 40 MiB / 600,000 узлов / глубина 32. Проверенный материализованный корень не может превысить RECORD по байтам/узлам/глубине только при преобразовании в genesis с тем же корнем, без обёртки. ProofBytes 32 MiB + 16,384, proofNodes 500,000, словарь FIFO <= 16,384: genesis, удовлетворяющий STATE и пределу словаря, не может превысить эти пределы proof. Его единственное событие не может превысить replayEvents 20,000, replayBytes 128 MiB, replayNodes 1,000,000. Каноническая граница кодека C <= 4+B+ceil(B/128), genesis M <= 2+64+C, AES-GCM добавляет 16 байт, base64url расширяет до <=ceil(4*n/3); при B <= 32 MiB шифротекст/envelope строго меньше 64 MiB (с обычными фиксированными метаданными одного slot), также меньше reverseBytes 128 MiB. Поэтому допустимый проверенный корень не может превысить эти локальные пределы кандидата изолированно. Выражение работы сравнения b+q.size.bytes+32*(n+nn) ограничено 64 MiB + 32,000,000 байт < 128 MiB для двух допустимых STATE. Для одного genesis прогноз простой работы истории 6*b+16*n <= 6*32 MiB+8,000,000 B < 1 GiB. Иные фактические пути кодека/локальной работы не считаются достижимыми только из-за наличия guard; свидетельство достижения этих путей не заявляется. Доказуемо достижимые оси отказа: совокупный резерв источника+кандидата+временных данных/Blob (256 MiB), пределы replay истории источника, действительность proof/контекста и отмена. Предел экспортного контейнера — отдельное условие формата/шаблона, не большая нагрузка genesis. Одна лишь консервативная верхняя граница envelope единственного genesis не доказывает совокупный допуск. Не смешивать общую физическую ёмкость источника с ёмкостью кандидата, логический резерв с физическим RSS. История источника может превысить пределы replay при синтаксически допустимых и криптографически аутентифицированных записях; внешний пример 20,001 событий доказывает реальный отказ без изменения констант. Искусственный неверный корень не используется для утверждения достижимости STATE>RECORD.
 
Оригинальный структурный архив SC1 15318702294, 3322401 Б, SHA-256 ccd5e0de8d908b57c8bb36f50509ebc8f0d7a9488fc7aa87de30dfd77a669a09. Точные доказательства CI SC2 зафиксированы после исполнения в отчёте PR, не в самореферентной документации. Без активации/merge/Pages/закрытия/#66/AES Studio.

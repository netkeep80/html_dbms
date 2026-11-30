# #66/R0 — итог количественного исследования, перед независимым review

**Статус: измерительный пакет подготовлен; независимый ACCEPT R0 не получен.** Открытые пробелы доказательной трассировки указаны явно. Не считать полный 100% gate выполненным. BASE `5c624bb45e9affacf70ccc9edc0163af0898776f`, TREE `94a53c16d73ef8e02e34121a65805ec85ca08560`. Все 129 исходных blobs и mode остаются неизменными. Не активировать HDBMS-16/42; не выполнять R2 или AES Studio.

## Измерения и воспроизведение

Локально восстановлен точный tree из 129 Git blobs с проверкой SHA-1 и mode (artifact 15333806649, SHA-256 ниже). 2 533 005 Б, 128 UTF-8 файлов и один XLSX, 15 784 физических LOC. Измерено 31 JS/CJS, воспроизведены 124/124 таблицы AST/ownership/edges и лексический реестр. Для 26 Python: 239106 Б, 3720 LOC = 3428 SLOC + 115 пустых + 177 comment-only, 4236 AST-единиц, 4595 call expressions, 763 синтаксических decision candidates. CPython tokenize подтвердил все 180/180 комментариев с точными байтовыми диапазонами и текстом, 30 docstrings — не лексические комментарии. HTMLParser: 273 события; tinycss2: 292 rules/declarations; Bash syntax: 32 отдельных файла/run scalar. Два heredoc embedded языка (CI probe Python, Pages approval JS) выделены отдельно. Bash -n — не shell AST, не доказательство branch coverage. YAML и HTML/CSS структуры не приравниваются к JS statements. SLOC неприменим к неисполняемым документам, binary и историческим generated copies в собственном коде. Точные ranges, exclusive bytes/lines, методы и ограничения в пакете.

Повторный Python stdlib build: HTML 154101 Б SHA-256 be8e516125d777d3be1bb40e151ff099ac9c36f7519ac2ebf4ca8aea2fa91f76; XML 154302 Б SHA-256 1ea80aec5200bde9784abc0b3f344a5fa61d7a1784cffb53d35c228137914714. Оба совпали побайтово. 11 диаграмм воспроизведены исходным render-diagrams.cjs; граф core отдельно воспроизведён из измеренных arcs. Добавлена диаграмма 13 модулей.

## Scope покрытия

Оригинальный artifact 15329781864, exact main: 3298/3384 S, 1296/1300 L, 478/493 F, 1804/1883 B; повторное извлечение CSV/JSON из raw maps совпало. Supplemental artifact 15334505203, [run 46321141309](https://github.com/netkeep80/html_dbms/actions/runs/46321141309), exact analytical HEAD f460cb3d3c736508b8e986ccd10fdb1a1a8478f1: 7 ранее отсутствовавших JS/CJS (Node adapter и все шесть cash source/build modules). 612/841 S, 271/327 L, 91/125 F, 191/330 B. Изолированный instrumentation; actual SC2 collector сохранён, прогон PASS. Первый supplemental run 46320702892 failed из-за отсутствия штатного SC2 collector; не использовать его как финальное свидетельство.

Итого 13 subject modules, различные тестовые множества и непересекающиеся модули: S 3910/4225 (315 gaps), L 1567/1627 (60), F 569/618 (49), B 1995/2213 (218), всего 642 записи. Это не единый полный test union и не доказательство reachability. Исходные SHA-256, map identity, zero-hit координаты и ближайшие AST-функции/guard candidates в coverage-full-scope.json. Не объявлять недостижимость по нулевому счётчику. Не исключать код для достижения 100%.

Отдельно — 19 JS/CJS test/oracle/instrumentation modules: статические Istanbul S/L/F/B = 3298/1518/381/428; 25 Python infrastructure: 2889 executable lines, 285 AST functions, 616 coverage.py branch arcs (отдельная метрика); embedded Pages JS S16/F2/B3, embedded CI probe Python 15 executable lines/2 arcs/0 functions. Dynamic hit counts infrastructure не измерялись; не считать unobserved нулём. Shell/YAML control and CSS/DOM не имеют общего с Istanbul знаменателя, Bash AST не построен. Полнота продуктового scope не означает полноту нормативного или CI-platform coverage.

## Нормативная инвентаризация

Независимый YAML parse: 41 canonical ID, 436 declared predicate edges, 0 dangling; 231 clause review units, 132 source anchors, 120 test anchors, 69 supporting document sections, 20 state transition families. Прямые и обратные индексы file/function/range, source assertions и candidate test name/code references; review_function_reverse 608 уникальных path:function ключей. Исторические C0/C1 status/SRS формулировки конфликтуют с активными HDBMS-36–41; только фиксировать. HDBMS-04 и HDBMS-15 без declared verified_by; LICENSE witness в n3-build.py и ANet CAS/readback отдельно. #4/#31/#48/#50 остаются самостоятельными gates. 12 API/export records без прямой ссылки по имени, 15 error occurrences без прямой ссылки на код — кандидаты, не доказанное отсутствие поведения. Атомарность 231 clause units и entailment каждой нормы до конкретного тестового исхода не сертифицированы; requirement-level map и state transition families — основа самостоятельного review, а не подмена нормативного покрытия. 642 structural gaps и semantic/API/error/transition evidence gaps в реестрах; динамическая достижимость не полностью установлена.

## Source-as-data

164 исходных строки-кандидата, подтверждённые зависимости: entry-source.cjs:3–8 извлекает точный фрагмент classify..encode64 из core.js и присоединяет cash-entry; комментарии влияют на authenticated plaintext/IDH нового cash, fixture approval отдельно. tests/editor60-mutation.test.cjs:37,48–49 stale mutation seam содержит пояснительный русский комментарий; чистое удаление сломает свидетельство до запуска мутанта. tests/compact58.test.cjs:193–255 точные string substitutions и fault injection; tests/coverage-structural.cjs:13–49 сохраняет original source for cash, ESM, sandbox literal/JSON_EDITOR seam, hash/loc identity. tests/coverage-builder.py:39–159 source mutation/line mapping, tests/n3-build.py:17–30 exact scripts/license; build.py:40–165 exact markers and serializer; build-pages.cjs:3–11 exact shell excluding db-store and entry identity. Никакой адаптации production или тестов в R0; R1 review, включая 41 transfer-or-confirm, separately.

## Доказательный пакет и минимизация инфраструктуры

Полные расширенные таблицы (Python, markup, shell/YAML, inventory, coverage, trace, transitions, source-as-data, static infrastructure), скрипты и SHA256SUMS находятся в проверенном ANet G56 attachment **r0-evidence-G56.zip** (766885 Б SHA-256 `5738dec2f9165a298d7ffef33fac8702dd0b7a973bc671d76a118eddd8d72b0d`). Исходные архивы отдельно:
- r0-analytical-snapshot.zip 9040768 Б SHA-256 `5e528396c19349a48dc364d07f134b92d74cc36f4cd71518b2c8ad91b4db6a59`;
- original main artifact 15329781864 3323476 Б SHA-256 `4bf0103523c11e9470e3f9456476e73270b4b4f7285e0b949954885ac0fcb505`;
- supplemental artifact 15334505203 999010 Б SHA-256 `5b6f51905da5e7b63fef86b02c6264d319c89cef8bd9a6dc57a28032f67a59c9`.

Восстановить через ANet attachment descriptors; архивы readback verified, внутренний SHA256SUMS проверен. REPRODUCE.md в архиве. Не дублировать дополнительные большие таблицы в GitHub. Временный workflow удаляется из итогового дерева; его точная историческая версия f460cb3… остаётся воспроизводимым входом supplemental experiment. Аналитические файлы и инструменты #66 сами подлежат оценке необходимости в R1, не считать их постоянной инфраструктурой.

## CI и STOP

Exact f460cb3…: [quality 46321141326](https://github.com/netkeep80/html_dbms/actions/runs/46321141326) test/native/structural PASS; [RepoGuard 46321141328](https://github.com/netkeep80/html_dbms/actions/runs/46321141328) PASS; supplemental PASS. Последующий HEAD с отчётом и удалённым временным workflow требует отдельной exact CI-проверки. Публикация/merge запрещены. Передать независимому супераудитору с явными пределами доказательств; не выдавать неполное semantic entailment и Bash AST за завершённые. R1/R2 не начинать до решения владельца и независимого ACCEPT.

## Базовое состояние (аудит 2026-11-25)
main b7a2d0464a2297881e153acf062bfb39c4560e71; /4, HEAD64, один физический successor с отдельно подтверждаемой перезаписью, generic JSON, private storage, revision/overlay/proof, isolated entry RPC, автономные HTML/XML (исторический baseline до #55), external tests. #41 и #43 завершены. CI main 45357786450, Pages 45358178166 PASS. Публикация утверждённой синтетической кассы #38 завершена. Этот issue — индекс решений и зависимостей, не дублирующая задача реализации.

## P0 — сейчас
- [x] #45 Точная денежная модель: целые копейки, точные агрегаты и независимый oracle всех отчётов, убрать исключение 32-й категории. Первый функциональный PR.
- [ ] #50 Проверить происхождение старых публичных fixtures/истории Git. Параллельно #45, не доказательство утечки. Без новых приватных данных и без несогласованной очистки Git.

## P1 — надёжность /4
- [x] #46 Ограничение материализации и replay, atomic RESOURCE_LIMIT — принято, интегрировано и закрыто 2026-11-28.
- [ ] #47 Числовая семантика generic JSON (согласовать с #46; не финансовый движок).
- [ ] #48 Независимый oracle RFC6901/6902, fuzzing импорта, bounded benchmarks. Начать регрессии и oracle до исправлений #46/#47, завершить приёмку после них. Не откладывать локальные тесты отдельных PR.
- [ ] #49 Системный preview фактической транзакции после #45–47.
- [ ] #4 Независимый криптоаудит и threat model. Исследование можно вести параллельно; закрытие только после доказательных результатов, а не по одному зелёному CI. Ресурсные и privacy задачи вынесены отдельно.
- [ ] #31 Ручная приёмка полной HTML/XML сборки в Windows и через MAX. Автоматический native CI уже есть; не отмечать ручной тест PASS без фактического выполнения.

## P2 / RFC — после стабилизации
- [ ] #3 Безопасное имя сохраняемого файла (оставшийся старый критерий UX; не обязательное усложнение).
- [ ] #22 RVMDataSource v0.1 — отложенный draft, независимые системы и внешний адаптер, реализация только после отдельного утверждения.
- Позиционная реформа genesis и возможное усиление конфиденциальности — отдельные RFC, не включены автоматически в предлагаемый /5 (#47/#59). Checkpoint/worker, дополнительные оптимизации CI и декомпозиция — только по измеримым основаниям; пока без самостоятельных задач реализации.

## Release gates
- Демонстрация может публиковаться исключительно из утверждённого synthetic fixture, с hash approval и live HTTPS checks (#38); изменённые данные требуют повторного approval. При подтверждении частных данных действовать по #50.
- Для точной кассы обязательны #45 и её независимая финансовая сверка. Для чувствительных/реальных финансовых данных дополнительно закрыть #4, #50 и применимые reliability/approval gates #46–49, провести целевую эксплуатационную приёмку. Ни математическая минимальность, ни абсолютная безопасность из CI не следуют.
- Каждый PR: внешние unit/integration tests на конечных HTML/XML, CI/RepoGuard, воспроизводимая production-сборка с читаемым кодом и русскими комментариями после #55, без test runtime, измерение размера/операций, без ослабления криптографической или транзакционной проверки. Обычная проверенная child write baseline 4 SHA256, 2 AES encrypt, 0 decrypt, 2 HEAD decode, без full physical scan.
- После merge проверять CI main и актуальный Pages deploy. Не переписывать исторический ciphertext/HEAD ради исправления приложения.

## Архитектурные запреты
Без отдельного решения владельца не переходить на /5, DAG, подписанное авторство, распределённую синхронизацию, legacy/migrations, TypeScript-переписывание, RVM-специфические типы или денежную арифметику в core. Сохранить уникальный successor, HEAD64 и разделение shell/core/entry. Нормативный источник — актуальные SRS и requirements, не старые issues. #1/#2/#23 закрыты как superseded, #38 как completed. Исторические тексты сохранены.


## Приёмка #45 (2026-11-25)
Окончательная приёмка #45: PR #53 merged 2d77f39c0676d3fecf2e2920f6feb9c3c9370536; accepted HEAD 85a70d45b0b5e018fc14698bc341a9632b9b79e8; exact CI 45520677617 / RepoGuard 45520677669 PASS. Main CI 45521005681 PASS. Pages 45521243676 build/deploy/verify-live PASS; https://netkeep80.github.io/html_dbms/ actual HTTPS, SHA256 fadf9c1efec47011f9100cf53a1426b3db110a276ea2aeef93cf5f9a3e9a484e, native browser all rows/report/write/save/reopen/no external requests PASS. Approved synthetic dataset SHA unchanged. Root cause: old executable historical demo fixture; fixed production-only template, exact non-store bytes and negative controls, native full CRUD with DOM clear initial/reopen. 1641 XLSX rows, 720 synthetic, 48 seeded /4296 cells, 3662 native report/chart cells. Zero kopecks tolerance. Historical and universal artifacts unchanged. #50 remains open. Closing completed after all gates.
Следующий функциональный этап — #46. #50 остаётся параллельным P0.

## Уточнение плана владельца 2026-11-28: открытость, DEFLATE и компактификация
- [x] #55 / PR #56 — читаемая сборка и независимый artifact-only аудит приняты; интеграция, CI main и Pages PASS. Протокол /4 неизменён.
- [x] #46 — ресурсная целостность принята и интегрирована.
- [ ] #47 — числовая семантика; отдельное задание супераудитора. #48 и #4: oracle и независимый аудит вести с учётом последующего протокола; #50 остаётся P0 параллельно.
- #57 — **CANCELLED / not planned**. DEFLATE исключён; /5 только #47 + #59. Новый pin AES Studio только после приёмки /5; эквивалентное разделение AES может использовать прежний pin.
- [ ] #49 — доверенное подтверждение фактической транзакции; перед destructive compaction подтвердить preview/authorization. #48 завершить на действующем новом протоколе.
- [ ] #58 — явная разрушительная компактификация итогового JSON каждой актуальной цепочки до одного genesis. После #47/#59, #49 и #60; отдельно утвердить границу операции, refs, parent, shared/hidden records и preview. Предпочтительный безопасный кандидат — компактный новый контейнер выбранной БД, пользователь явно заменяет старый файл; in-place не утверждён. Не выдавать удаление истории за secure erase. Прежний anchor не доказывает новую ancestry.
- [ ] Финальная приёмка #4/#48/#31 и релизные gates на принятой версии /5; synthetic demo только из разрешённого synthetic source, новая проверка артефакта, запрет исторических Excel-derived данных (#50). #3 отдельно по приоритету.

Принципиальное решение (обновлено): обязательная компрессия отменена, компактификация сохраняется. /4 остаётся текущим до принятия #47/#59 в /5; после перехода никакой поддержки старых протоколов или миграторов. Этот roadmap не разрешает исполнение последующих этапов без задания супераудитора.


## Архитектурный критерий владельца: простота и компактность
Главный упор — минимальная совокупная сложность HTML DBMS и компактность данных. Один протокол, один production pipeline, без legacy, без дополнительных уровней/режимов без доказанной необходимости. Человекочитаемый исходный код и русские комментарии не минифицировать; экономить размер через компактный формат данных, минимальный JSON Patch и явную компактификацию (#58). При сравнении вариантов измерять физические байты, число записей, сложность реализации, зависимости, CPU/память и проверяемость; выбирать минимально достаточное решение без ослабления безопасности и атомарности. Не вводить новый SDK, GC, индексы или сложную конфигурацию без отдельного обоснования. Утверждение деталей протокола и компактификации остаётся отдельным gate.

## Независимая приёмка кандидата #55 (2026-11-28)
- HDBMS-16 artifact-only reconstruction PASS: исследователь сообщил exact HTML SHA-256 40f9a87376a794dc0c198e9a4f4852a1b76469b4fd5feaee11fd0a0e8e35b139 (97238 B), восстановил физический формат, криптографию, replay, historical refs, транзакции, API/RPC, границы доверия; независимо воспроизведён genesis vector на Python; супераудитор пересчитал 88 B plaintext, H/ID/HEAD/ciphertext+tag, EXACT. Браузерный эксперимент исследователя BLOCKED (ERR_BLOCKED_BY_ADMINISTRATOR); прежний exact-head native CI PASS, #31/#4 не закрыты. Отчёт получен от владельца, изолированность и сторонние запуски не наблюдались лично супераудитором.
- Кандидат PR #56 HEAD 80417da0b6ebd2f8079f13a072c8bba2ddcf4085 принят по #55; разрешено merge только этого HEAD при неизменном BASE, с post-merge main/Pages verification и соблюдением #50. Issue #55 закрыть только после post-merge gates; до этого не отмечать merged/completed. Не менять PR #54 до интеграции #55.
- [ ] #59 — минимальный строгий контракт корня, refs и JSON-представления: подтверждённый дефект root null, уточнение API и области verifier. Проектирование с #47, несовместимые изменения только в согласованном /5, до #58; без глобального eager resolve, без новых legacy ветвей. #49 проверяет точное подтверждение patch и lifecycle RPC, #48 — независимые tests. Прочие наблюдения исследования распределены по #46/#47/#48/#49/#4/#59. Не считать принятую возможность overwrite дефектом, не запрещать физическую перезапись. 
- Следующая задача после завершённой интеграции #55 (только по отдельному заданию супераудитора): #46 / Draft PR #54. Перенести принятый #55 на точный актуальный main, проверить конфликты и нормативно заменить прежний fixed-baseline AST/ciphertext witness #55 при изменении core; не ослаблять unrelated tests. Не начинать #57/#58/#59 преждевременно.


## Интеграция #55 (2026-11-28)
HDBMS-16 принят супераудитором. Независимая artifact-only реконструкция PASS; независимый Python-вектор SHA-256/ID/HEAD/AES-GCM ciphertext+tag EXACT. Браузер исследователя BLOCKED, не PASS. Нативные проверки точного HEAD и main — GitHub Actions PASS.
BASE `2d77f39c0676d3fecf2e2920f6feb9c3c9370536`; accepted HEAD `80417da0b6ebd2f8079f13a072c8bba2ddcf4085`; PR #56 merged `7e23101dd2bda0950eaeccf75e646e6031390c86`. Tree identical `07759eb7b628cc19e062b7582542462ecafb7095`, empty diff accepted HEAD/main, no source changes. Exact candidate [Subject CI](https://github.com/netkeep80/html_dbms/actions/runs/46149608538) and [RepoGuard](https://github.com/netkeep80/html_dbms/actions/runs/46149608525) PASS; [main CI](https://github.com/netkeep80/html_dbms/actions/runs/46151433940) PASS, both jobs.
Universal dist: HTML 97238 B SHA-256 `40f9a87376a794dc0c198e9a4f4852a1b76469b4fd5feaee11fd0a0e8e35b139`; XML 97431 B SHA-256 `b1617102e29ed4cee1eccef8461a080ea8c42d02e4ba2d75f7ab2e10eab4c8d2`, reproduced in main.
[Pages run 46151593002](https://github.com/netkeep80/html_dbms/actions/runs/46151593002) build/deploy/verify-live PASS. [Live HTTPS](https://netkeep80.github.io/html_dbms/) index.html 400154 B, SHA-256 `238a554d029f714fa47b87a81be0317a15aa6b5ff2d621ed07643a1a52c3d4bd`: independently calculated from downloaded artifact 15265153376 (only index.html in tar), equals live expected SHA, sha256sum --check OK, browser response byte equality and native Web Crypto/720 rows/report/validation/local write/save/reopen/unchanged remote/no unexpected network PASS. Approved synthetic fixture SHA-256 `56e7049ebb4244b3b4e20d57d128ce79239d462c398184839596dc60af011bd9`, 720 rows, 11 docs, 23 records. No historical Excel-derived artifact or fixture changed or published by this deployment; #50 remains open. Direct local live download blocked by DNS; live tests actually executed in GitHub Actions.
PR #54 untouched. #4/#31/#46–49/#50/#57–59 remain separate; no next implementation begun. All #55 post-merge gates passed; close completed.
Следующее задание выдаёт супераудитор; PR #54 не изменён.

## Системный редактор JSON — решение владельца 2026-11-28
- [ ] #60 — единственный встроенный JSON tree/editor, стандартный интерфейс открытой БД и единый read-only просмотр истории/отладки. Новые БД без дублирования кода starter в genesis (предлагаемый entry:null), приложение из entry отдельно, без изменения wire format по причине GUI. Сохранить изоляцию, автономность, UTF-8, HDBMS-16, минимальный размер/зависимости; не вводить legacy и не переписывать существующие записи. Сначала U0 нормативный дизайн: утвердить UX default/app launch, role-aware edit vs debug, scope и acceptance. 
- Порядок реализации: #46 (завершена) → #47 + #59 (единый /5 без компрессии) → #49 (точный trusted preview) → #60 (редактор/история/debug) → #58 (компактификация с системным UI) → финальные #48/#4/#31. #48 oracle и #4 threat analysis вести параллельно; #50 независимый P0. Проектировать UI можно раньше без production-изменений. В #49 предусмотреть переиспользуемый preview pipeline для RPC и системного редактора, без двух конкурирующих путей записи. Не блокировать #58 на косметических улучшениях редактора: минимальный принятый #60 достаточен. #60 не включает реализацию compaction или новый протокол.
- На каждом этапе сохранить точные CI/RepoGuard, independent acceptance, русскую самодокументацию, synthetic-only fixtures. #60 отдельный Draft PR после отдельного задания супераудитора.


## Интеграция #46 (2026-11-28)
PR #54 merged `6cc2c401e1fe6262cf811ff40e54a4e02b36c733`; accepted BASE `7e23101dd2bda0950eaeccf75e646e6031390c86`, HEAD `b68106894b3f3c0c0f3ae2e7c441b02970440849`, identical Git tree `96b7e3e00b9741b7e2e64502439da5a78b7a843e`. Independent [acceptance](https://github.com/netkeep80/html_dbms/pull/54#issuecomment-7240631658): 2312 Patch scenarios, 2032 accepted, 280 correct refusals, 34 measurements, zero mismatches. Candidate CI 46152907602 / RepoGuard 46152907587 PASS; [main CI](https://github.com/netkeep80/html_dbms/actions/runs/46154889643) PASS; [Pages](https://github.com/netkeep80/html_dbms/actions/runs/46155068307) build/deploy/verify-live PASS. Native resource HTML/XML, UI smoke, native Web Crypto, RPC/stability and exact scripts V8 PASS. Published only approved synthetic fixture 720 rows / 11 docs / 23 records, SHA-256 `56e7049ebb4244b3b4e20d57d128ce79239d462c398184839596dc60af011bd9`. Live HTTPS SHA-256 `89483d47267a848260876eb12138cd0c23a02b3ab8f8af9de4339510c2a20b3e` equals downloaded artifact index.html (418100 B); build log 417957 B, size discrepancy unexplained, exact hash check PASS. Local HTTPS blocked by DNS; actual remote browser and curl gates executed by Actions. Universal dist HTML 115184 B, XML 115377 B, SHA-256 unchanged from accepted HEAD. #46 closed completed after all gates, [closure evidence](https://github.com/netkeep80/html_dbms/issues/46#issuecomment-7240792958). No changes to accepted code, historical cash or /4; #50 remains open. Resource bounds logical, not RAM/CPU guarantees; earlier UI smoke root cause not independently established. Next task only by separate superauditor assignment; #47/#57/#58/#59/#60 not started.


## Решение владельца: отказ от нативного DEFLATE (2026-11-28; дополнено #62 ниже)
Решение владельца 2026-11-28: обязательное DEFLATE исключено из HTML DBMS. RFC1951 переносим, но C не каноничен; эксперименты N1/P0 показали разные C при одинаковом B и расхождение strict EOF Node22 vs conforming runtimes. Не ослаблять детерминированность HEAD/ciphertext ради сжатия и на этом этапе не вводить компрессионный слой. Сохраняется B=UTF8(JSON.stringify(record)), H=SHA256(B), AES-GCM(B), прежние ID/HEAD64 и криптографические формулы. /5 нужен для несовместимого строгого JSON-контракта #47/#59, не для компрессии. Никаких optional compression, flags, fallback, legacy, migrations. Эксперименты сохраняются в истории Git на 43733d73a455975dadad152f68774b534eacf464; не включать codec-only тесты/зависимости/нормы в актуальный кандидат. #58 компактификация остаётся отдельной явной операцией с предупреждением потери истории.
- Предыдущий порядок: #55/#46 completed → #47 + #59 (строгий /5 без компрессии, Draft PR #61) → #49 → #60 → #58 → финальная #48/#4/#31. #48 oracle/#4 threat analysis параллельно, #50 независимый P0.
- N0 Z+F остаётся принятым. N1/P0 compression design superseded; новый нормативный HEAD без компрессии требует независимой приёмки до production. Не merge #61 в текущем виде.


## Предыдущее исследовательское решение #62 (уточнено архитектурой #63 ниже)
- [ ] #62 — отдельный исследовательский gate перед активацией /5: собственный детерминированный bounded byte codec на чистом JS (LZSS/LZ77, LZ4-подобный вариант при необходимости), отдельно проверить фиксированный публичный и immutable encrypted per-DB dictionary против независимых записей. Нативный DEFLATE #57 остаётся отменённым, только внешний benchmark. Не возвращать платформозависимый compressor, не ослаблять детерминированность; одна реализация/один wire, никаких runtime fallback/legacy/migrations.
- При принятии кодека сжимать UTF-8 JSON ДО SHA256 и AES-GCM; хешировать всю authenticated compressed representation, в том числе ссылку на словарь, если он принят. Сохранить HEAD64 и successor. Общий словарь не утверждён: самостоятельный HEAD должен оставаться читаемым, dictionary bootstrap/immutability/acyclic dependency, confidentiality scope и old HEAD access обязательны. Шифрование словаря само по себе не защищает секреты от держателя его HEAD. При неприемлемой сложности или расширении доступа отказаться от общего словаря. #58 учитывает dependency closure и удалённые секретные фрагменты.
- N0 #47 Z+F остаётся принятым. N1 без сжатия #61 HEAD a5b5d4d677e85c2035f5debdf0c97b8b12b4cb17 — контрольный проект, production неизменна. Не merge и не активировать /5 до независимого решения #62; исследование отдельной веткой/Draft PR без src/dist/main. После gate согласовать выбранный единый /5 в #61 (#47/#59/#62), повторная normative acceptance, затем production.
- Актуальная последовательность: #55/#46 completed → #62 research → #47/#59 + принятый результат #62 (единый /5) → #49 → #60 → #58 → финальные #48/#4/#31. #48 oracle/#4 threat analysis могут идти параллельно; #50 отдельный P0. Не откладывать локальные тесты и не изменять прежние исходники до отдельного задания. Эффект оценивать по полным физическим байтам с overhead словаря и кода, а не по одному ratio. Сжатие оправдано только измеримым выигрышем при сохранении простоты и криптографических инвариантов.


## АКТУАЛЬНАЯ архитектура владельца — #63 (2026-11-28)
**Один HTML/XHTML = одна БД = один JSON object = одна криптографическая цепочка = один общий адаптивный словарь.** Поля корня — логические JSON-документы, импорт/экспорт поддеревьев, RFC6901/6902 без собственного диалекта, одна запись на транзакцию, сквозная темпоральность. Отдельные физические цепочки, $refs/alias/parent, multi-DB catalog и независимый доступ по дочернему HEAD отменены. Двухпроходное чтение: authenticated backward header/predecessor, затем forward decode/replay/derived dictionary. HEAD64 и AES-GCM/SHA-256/unique successor сохраняются; header||compressed payload хешируется и шифруется целиком. Shared dictionary derived bounded from exact admitted past payload bytes, not persisted plaintext or stored as independently addressed encrypted record. #62 исследует собственный deterministic JS codec и bounded rolling dictionary в этой архитектуре; native DEFLATE #57 closed. Новый wire, limits, entry/publish/format/API details согласовать нормативно, не реализовывать прежний multi-chain /5. #47 N0 Z+F сохраняется, #59 переориентирован на strict JSON/root object; #46 принятую семантику resource/atomicity сохранять, численные бюджеты обосновать для aggregate DB и two-pass/codec. #55 и #45 сохранены, #50 separate synthetic-only. #61 текущий HEAD a5b5d4d677e85c2035f5debdf0c97b8b12b4cb17 — historical/control design, не merge. BASE 6cc2c401e1fe6262cf811ff40e54a4e02b36c733.
- [ ] #63 архитектурный нормативный этап + #62 experiments, согласовать единый проект в Draft #61; #47/#59/#62/#63 единый /5 после независимой нормативной приёмки. Никаких legacy и миграции. Не активировать до approval.
- [ ] #49 exact transaction preview (одна запись, global patch, overwrite всей БД).
- [ ] #60 системный JSON tree/editor, logical documents import/export, whole-DB temporal snapshots/history/debug.
- [ ] #58 destructive compaction to one genesis with reset dictionary (if fits), source preserved until explicit replacement.
- [ ] #48/#4/#31 final release gates; независимые oracle и threat analysis параллельно. #50 P0 отдельно. AES Studio новый pin только после принятия /5 и отдельной интеграции.
Этот раздел замещает все несовместимые прежние архитектурные решения в roadmap. Следующее задание: #63 + #62 normative/research, не production. После отчёта остановиться для супераудита.


## АКТУАЛЬНЫЙ roadmap владельца — окончательное завершение HTML_DBMS/5 (2026-11-28)

N3.1 ACCEPT, PR #61 merged, #47/#59/#62/#63 completed; #57 not_planned. #64 completed: PR #65 merged, HDBMS-20 обязателен; Pages 46180782483 PASS, утверждённая синтетика /5; main a81b7841be37837e4714ea6a1089f12191709097. Предшествующие несовместимые положения выше — исторические записи, не действующий план.

- [x] #49 — единый trusted exact preview: независимая приёмка ACCEPT, PR #67 интегрирован, CI/Pages PASS, issue closed completed.
- [ ] #60 — системный JSON-редактор: U0 нормативный проект в Draft PR #68; ожидает независимого утверждения, U1 не начат.
- [ ] #58 — компактификация БД, только после #60.
- [ ] #66 — отдельная финальная нормализация требований и очистка репозитория после #49/#60/#58. Полная инвентаризация файлов, нормативных утверждений, компонентов, API, зависимостей и тестов; для каждого необходимость, источник, назначение, связи. Атомарные стабильные ID, один канонический источник нормы, полнота/корректность/осуществимость/необходимость/приоритетность/недвусмысленность/проверяемость, полнота/согласованность/модифицируемость/двунаправленная трассируемость спецификации, разделение продуктовых и проектных требований. Методология: Карл Вигерс, Джой Битти, «Разработка требований к программному обеспечению», 3-е изд., 2014, главы 1,10,11,14,17,27,28,29. RepoGuard без новой необоснованной системы. Удалять доказанно необязательные/устаревшие элементы, сохранять функциональность, доказательства, лицензию, воспроизводимость и защитные проверки. Не минифицировать, не обфусцировать, не переписывать Git history, не удалять исторические финансовые данные без решения #50. История старых решений в Git, не в действующем нормативном baseline. Принципы качества действуют уже сейчас.
- [ ] Окончательный baseline и независимый аудит полного продукта; отдельные релизные gates #48/#4/#31 и #50 не закрывать автоматически.
- [ ] AES Studio запрещено начинать до принятия окончательного состояния HTML_DBMS/5 и отдельного задания владельца.

#49 завершён; не начинать #60/#58/#66 без соответствующего задания и gates. Архитектура /5, codec, N0, нормативные счётчики, W и криптоформулы окончательно приняты, не пересматривать. Данный раздел имеет приоритет над всеми несовместимыми историческими roadmap-записями.


## Дополнение владельца: обязательный gate 100% покрытия

Критерии 100% нормативного и структурного покрытия закреплены в #66 (раздел «Обязательный release gate: 100% тестового покрытия»). Это блокирующее условие окончательной приёмки HTML_DBMS/5 и перехода к AES Studio. Применять к новому и изменённому коду уже при #49/#60/#58, не прерывая текущий #49. Полный gate выполнить в #66 до независимого итогового аудита. #50 сохраняет отдельный приоритет P0; #48/#4/#31 остаются обязательными релизными проверками.

## Интеграция #49 — окончательная приёмка (2026-11-28)

#49 completed: N49-A01–A04 independent ACCEPT (P1=P2=P3=0), PR #67 merged exact HEAD c53a9103b8d81e2466cbf44e427e513dfc69f2cf; main c1148e7d00897cd2ead734d5d6e7b09b538a0836, accepted TREE 2f8ad7cd4543b3c90aec919f14f7748efc742d3f. Main CI 46187158359 PASS, RepoGuard 46185957620 PASS на принятом HEAD/BASE (pull_request only); 100% changed statements/lines/functions/branches, 0 regressions; Pages 46187454109 build/deploy/verify-live PASS, утверждённая синтетика /5, live https://netkeep80.github.io/html_dbms/ SHA256 d4aa9bff30d0d584a31bdb14d667ca4397b04786a8daf5550c45d1f96841c029. HDBMS-20/21/22 сохранены. История и production-архитектура не изменялись после приёмки.

STOP: #60 — следующий этап, только по отдельному заданию владельца; #58 затем #66 и итоговый независимый аудит, все релизные gates #48/#4/#31/#50 сохраняются. AES Studio запрещено начинать до окончательной приёмки HTML_DBMS/5 и отдельного задания. Полное покрытие всего продукта — блокирующий gate #66. Данный раздел имеет приоритет над несовместимыми историческими roadmap-записями.


## #60 U0 (2026-11-29)

Владелец выдал отдельное задание нормативного проектирования. Draft #68: HEAD 5632fd1139836aa0afd6a8ad3f5e045869a2aee1, BASE c1148e7d00897cd2ead734d5d6e7b09b538a0836. Предлагаемые HDBMS-23–35, редактор на весь viewport, свёрнут по умолчанию, одно дерево Данные/История/Отладка, локальный draft и неизменный #49 stage. U0 STOP перед независимым утверждением, production не изменена, #60 открыта. #49 остаётся completed. #58/#66/AES Studio не начинать; HDBMS-20/22 и все релизные gates сохраняются.

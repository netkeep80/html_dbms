## Цель и статус — актуальное задание владельца (2026-11-29)

#49 окончательно принята, интегрирована и закрыта. #60: U0 — только нормативное проектирование, затем STOP до отдельного независимого утверждения. [Draft PR #68](https://github.com/netkeep80/html_dbms/pull/68), BASE c1148e7d00897cd2ead734d5d6e7b09b538a0836, TREE 2f8ad7cd4543b3c90aec919f14f7748efc742d3f, проект HEAD 5632fd1139836aa0afd6a8ad3f5e045869a2aee1. Предыдущая редакция Issue сохранена точным Git blob 1d44c3f92b338ff76381eae82c169c45c649e9ad и будет включена в ANet G40; прежние несовместимые требования отменены, не переносить их в U1.

## Принятые ограничения

Один root object, его собственные поля — логические JSON-документы, одна криптографическая цепочка, общий FIFO 16384 Б, RFC6901/RFC6902, сквозная темпоральность. Архитектура /5, N0, LZ, wire, crypto, proof, replay, нормативные счётчики и exact stage #49 заморожены. Нет child HEAD, alias, $refs resolver, multi-chain или нового диалекта Patch. Не переоткрывать #49.

## U0 — проект на утверждение

[Проект архитектуры и контрактов](https://github.com/netkeep80/html_dbms/blob/5632fd1139836aa0afd6a8ad3f5e045869a2aee1/docs/editor-60-U0.md) и [план приёмки U1](https://github.com/netkeep80/html_dbms/blob/5632fd1139836aa0afd6a8ad3f5e045869a2aee1/docs/editor-60-acceptance.md) — описание предложенного решения, не утверждение о реализации. Канонические кандидатные нормы HDBMS-23–35 (lifecycle false), requires/documents relations; implemented_by/verified_by только после фактической реализации/тестов.

- Один общий JSON renderer: Данные, История, Отладка. **Редактор на весь viewport, по умолчанию свёрнут**. Дерево, logical documents, свойства, шесть типов, строгие N0/Unicode, редактирование, rename/array move/copy/paste, текст, импорт/экспорт, поиск, JSON Pointer.
- Private bounded view и единственный локальный COW draft, существующая Patch семантика. После явного Apply один trusted #49 pipeline; stale/cancel атомарны. Исторический IDH read-only до явного перехода, occupied отдельно. Без DOM-копии всей БД, постоянного индекса, второго proof, кеша исторических S/D.
- Предлагаемый genesis по умолчанию {"entry":null}; явный {} и прочие strict root objects остаются допустимыми. Существующий auto-open fragment/publication сохранить; запуск произвольного entry и synthetic cash только явный, sandbox/MessageChannel/CSP/RPC без расширения. Поведение активного iframe при открытии редактора и численные локальные бюджеты — вопросы U0 acceptance, не реализованные изменения.
- History/Debug по authenticated ancestry/replay; технические данные только read-only, limited/broken/stale/invalid-content различать. Никаких destructive recovery из просмотра. Clean exportTemplate, no plaintext draft/debug/proof/D в контейнере; offline.

## Последующие gates (не начаты)

U1 после независимого U0 ACCEPT: implementation и relations, Node, независимый Patch oracle, fuzz/property/mutation, XSS/Unicode/N0/resource/stale/concurrent, native HTML/XML file:// и тестовый HTTPS, history/debug/entry, полная регрессия #49/N3.1/HDBMS-20. HDBMS-22 — 100% нового/изменённого production-кода без регрессий, новый editor module обязателен в coverage inventory. Полный продуктовый gate #66 остаётся отдельно. Читаемые исходники, deterministic stdlib build, no runtime dependencies, approved synthetic only. #4/#31/#48/#50 separate.

До утверждения U0 не реализовывать production-редактор, не merge PR, не закрывать #60 и не публиковать кандидат в Pages. #58/#66/AES Studio не начинать.

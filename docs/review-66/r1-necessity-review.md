# #66/R1 — промежуточное содержательное ревью

**R1 IN PROGRESS, не ACCEPT R1 и не разрешение R2.** Независимый супераудитор принял R0 и разрешил R1. Принятый HEAD `90a093d89a5fd804aa6d1d613fbd66c86cb24d09`, TREE `0d1b2749526d211c6e18dd697176e35b3d7da3f5`, production BASE `5c624bb45e9affacf70ccc9edc0163af0898776f`. G56, все четыре оригинальных архива проверены по SHA-256; exact R0 CI 4/4 PASS. Не переисследованы принятые проектные решения о помощи, HDBMS-42 и comment-only AST/token identity.

## Индекс и кандидаты

1284 функции (978 JS/CJS, 306 Python включая функциональные конструкции), 23802 структурные единицы, 4715 JS AST arms. Функции: KEEP609, INVESTIGATE672, REMOVE1, SIMPLIFY1, CONSOLIDATE1; блоки KEEP10472, INVESTIGATE13326, REMOVE4. **Это предварительная классификация по роли и диапазонам; не индивидуальное доказательство необходимости.** 544 JS observed calls, 48 exact mapped zero, 386 unmatched/no map (не zero); 21 builder Python calls, 285 without per-unit sample. Локальные AST edges и cross-file name references не дают полного графа dispatch.

Exact static candidates: private sameHead core:129 (единственный AST identifier, no call/export/direct eval; 51 Б), eventApply:395 unused default (оба caller передают 7 аргументов), cash-entry:185–186 unused number input arm (date/text only), :187 unused optional selectField callback (все 6 caller передают 4 аргумента), fold/norm AST equivalent after parameter alpha rename, TYPE_DOCUMENTS equal AST. Orphan exports unpackHead/rootId требуют проверки внешнего Node contract; не удалять по имени. Additional candidates: unused ty, локальный from remap, repeated read/validation, Math.max spread; проверить домен и error order before proposal. Independent Python oracle не объединять с production.

642 exact zero-hit records: 587 KEEP/46 INVESTIGATE/5 REMOVE candidates/4 SIMPLIFY candidates. 104 proposed scenario sets, not executed. Cash419, app113, core55, import28, sandbox16, others11. Full gate remains open, no new hit claims.

## Нормативная трассировка

41 requirements / 231 fragments: 18 partial direct witnesses, 209 entailment gaps, 4 separate gate fragments. 142 compound candidates, остальные не объявляются атомарными без анализа. Reverse candidates and direct partial refs. 12 API/export candidates, 15 error occurrences, 20 transition families — separate proposed witnesses, не исполнены. Все 41 transfer-or-confirm comments имеют конкретные предложения по сохранению смысла; не удалять до точной сверки. План нормализации сохраняет канонические источники, отдельные #4/#31/#48/#50, независимые oracles и historical artifacts.

Source-as-data: entry-source.cjs extract classify..encode64 and cash-entry; comments alter new encrypted entry plaintext/IDH, not approved dataset. editor60-mutation.test.cjs:37/48–49 contains Russian explanatory comment in exact mutation seam. Preserve existing mutation killed witness before/after any adaptation, preserve compaction seams and exact source instrumentation. Help and comments separate commits; no activation now.

## Аналитическая инфраструктура

Все 171 добавленный R0 файл учтены с exact blob/mode/bytes и индивидуальной предлагаемой retention policy в r1-analytical-retention.json. Общий объём 7291322 Б, из них 124 JS tables 5533803 Б. Предложение: минимальный долговременный отчёт/индекс, полные оригиналы и reproduction scripts в ANet; не удалять до принятия R1 и exact archive proof, не вводить постоянные analyzers ради временного исследования. Нормативный проект HDBMS-P66-01 inactive, согласовать retirement отдельно. Native exact distribution и structural instrumentation дают разные гарантии; keep both. Shell/YAML: offline mock/test branches, no real Pages deployment, no unnecessary AST analyzer.

## Пакет и ограничения

Verified Library attachment `/html_dbms/anet/g00000000000000000057/r1-evidence-G57.zip`, file_id `file_00000000f664822fae3cf2d7858feca1`, 1605766 Б, SHA-256 `a0f42c864a62a0a40b7a6a6a6d450c2ea0e4e334def94d9e47757c8a78d1624f`. ZIP includes unit functions/blocks/branch index, coverage plans, static candidate witness, normative/API/error/state/comment/file review, scripts, R1-PLAN.md, REPRODUCE.md and SHA256SUMS. Readback byte identity verified. Manual scenario/role classification is not automatically proven by reproduction. Additional artifacts kept in ANet, not expanded in Git.

R2 sequence proposal: archive temporary analysis, normalize requirements, close objective tests, isolated proven private dead code, individual simplify/consolidate, help-only, comment transfer and comment-only identity, exact full gates. Exact net dist reduction unknown; measure later. Individual function/block necessity, dynamic dispatch, complete clause entailment and confirmation of each proposed change remain unfinished. **STOP at intermediate R1 checkpoint, not independent ACCEPT request.** No production/current norms/test gates changed; no R2/merge/Pages/AES Studio.

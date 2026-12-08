# #79 — Выдача производного JSON из entry (принятый контракт)

BASE `c4c1586acdeaee4c76ce9c199065a77cc4062792`, TREE `75762f5e1b161943c6552de8124678b1ff730a91`. Потребитель: AES Studio ST-IF-03, PR netkeep80/aes-studio#52, native witness 47873176190. Независимый повторный ACCEPT: HEAD `0aaa302bff7ba31d330ea6d1681df90c81b355a6`, TREE `6817ebf2337932d47d1c990612d0681297931452`, P1=P2=P3=0, [решение приёмки](https://github.com/netkeep80/html_dbms/pull/80#issuecomment-7530860891). HDBMS-43 активирован; выпуск v5.1.0 только после полного CI активированного HEAD и current main Quality/RepoGuard/Pages PASS по HDBMS-20.

## 1. Необходимость и минимальность

В существующем /5 exportValue(pointer) экспортирует только существующее поддерево. Envelope {"projects":{"P1":...}} не равен /projects/P1 или /projects. Временная запись недопустима: добавляет физическое событие. Ручное сохранение текста не выполняет требование файла. Прямой Blob download из iframe с allow-scripts заблокирован Chromium; добавление allow-downloads выдаёт широкое полномочие, без доверенного согласия и проверки типа. Расширение sandbox, новые типы БД и AES-specific API не нужны. Выбран host-mediated RPC с одним ограниченным эффектом. Локальный изолированный прототип Chromium 144.0.7559.96: direct download BLOCKED, host cancel NO DOWNLOAD, host approval EXACT UTF8 (57 Б). Это эксперимент на set_content, не приёмка file://: локальная политика браузера блокирует file://; обязательный настоящий контейнер проверяет CI.

## 2. Принятый контракт

```js
await db.exportJson(JSON.stringify(value), "project-P1.json")
// {filename:"project-P1.json", bytes: N, initiated:true}
```

Аргумент — текст, а не произвольное JS-значение: потребитель уже имеет производный JSON-текст; сохраняются точные лексемы, whitespace и порядок ключей; существующий строгий parser проверяет N0 до JSON.parse. Не сериализовать дважды и не допускать преобразования NaN в null и -0 в 0 на стороне хоста. Происхождение текста до RPC не доказывается. Только JSON, любой валидный тип, безопасный ASCII basename .json, 1..64 символов до расширения, первый буквенно-цифровой, reserved names CON/PRN/AUX/NUL/COM1..9/LPT1..9 запрещены. Не произвольный путь, HTML, скрипт, MIME, сохранение без согласия. Имя не генерируется из IDH. Правила общих имён файлов #3 отдельно.

8MiB предел текста и итоговых UTF-8 байтов — консервативная начальная граница для производных файлов, не изменение формата или stateBytes. Лексический parser применяет текущие ограничения JSON. Общая RPC assertJson сохраняется. UTF-16 length ограничена до Blob; worst-case UTF-8 allocation не больше 24MiB, затем exact size <=8MiB до parser/preview. Text/Blob immutable; parse result не удерживается. Страницы 4096 UTF-16 code units, границы суррогатных пар не разрываются. Нет второго полного DOM, JSON.stringify или stage. Бюджеты логические, не hard RAM и не защита от структурированного клонирования до входа RPC. Существующий busy сериализует export/patch/системные операции, read/getHead остаются прежними. Один ожидающий RPC; остальные синхронны; pendingRpc<=1 на входе и <=2 внутри обработчика, A03 не расширяется. После подтверждения busy удерживается до освобождения URL (2s, как штатная загрузка). Никаких внешних зависимостей.

## 3. Состояния и доверие

REQUEST → strict validation → immutable Blob → trusted preview (точный текст, имя, bytes, plaintext) → explicit host click / cancel / stale. Привязка context() и guard() к store/revision/IDH/epoch/session/field/hash, stopApp отзывает ожидающий export до удаления iframe. Отмена и наблюдённый отзыв до click не создают URL. После click браузер уже контролирует выдачу; отмена после инициирования не обещается. Результат сообщает только initiated, не подтверждение записи диска. Отказ/ошибка — rejected RPC; уничтоженной сессии ответ не доставляется. No mutation of records, publication, revision, proof, S, D, head, history. Пользователь должен проверить предложенное содержимое; host не знает предметную семантику и не гарантирует выбор одного проекта. Никаких новых полномочий, CSP и sandbox атрибут неизменны. Изоляция не абсолютная DLP.

## 4. Приёмка

- Реальный native file:// / HTTPS smoke без shim: four RPC, прямой download из iframe блокирован; host preview открывается, файл появляется только после host click; байты UTF-8 сравниваются с независимым ожидаемым текстом, включая surrogate boundary, whitespace, N0.
- Отмена, отказ на invalid filename, missing/wrong fields, duplicate keys, invalid N0/BOM, превышение лимитов; отсутствие выдачи и повторное использование сессии. Busy export/patch не допускает второй candidate. Stale field и отзыв epoch/session до подтверждения без загрузки; старые обработчики не выдают файл. Ошибка DOM/anchor очищает candidate.
- Проверить точный сохранённый physical store до/после, root/head через штатный RPC, отсутствие preview plaintext в сохранённом контейнере; существующие тесты, structural coverage и RepoGuard без ослабления.
- Независимая повторная приёмка закрыла P2 (при синхронном исключении send удалить слот текущего RPC и отклонить Promise исходной ошибкой; девять отказов, фактический pending=0 и следующий RPC в той же сессии) и HTTPS (точный dist по TLS, отмена без скачивания, подтверждённый файл 95 Б, точные UTF-8 байты и имя, контейнер до/после побайтово неизменён). [Quality CI](https://github.com/netkeep80/html_dbms/actions/runs/48155624408), [RepoGuard CI](https://github.com/netkeep80/html_dbms/actions/runs/48155624388), [оригинальный архив покрытия](https://github.com/netkeep80/html_dbms/actions/runs/48155624408/artifacts/16213456121): 5/5 PASS, changed S/L/F/B 148/148, 46/46, 24/24, 44/44, без регрессий.
- Два воспроизводимых dist, RELEASE_VERSION v5.1.0. Merge только после полного exact CI нормативной активации; публикация только по HDBMS-20. Studio pin не изменять до проверенного публичного релиза. C06 HOLD, #3 отдельно.

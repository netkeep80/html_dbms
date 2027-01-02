# Candidate: native compensating history navigation

Research candidate, not an accepted/released change of HTML_DBMS 5.1.0.

A normal event (including a native no-op) pushes its native IDH on the logical
path. Undo selects the preceding logical IDH; Redo selects the following one.
A normal event after Undo discards the redo path **logically**, not physically.
Genesis is the boundary. Transient path and cursor are reconstructed by native
authenticated replay at each action; neither is persisted.

The first ordinary RFC6902 operation of a compensation carries an additional
member `html-dbms:history-move` with `direction` and `target`. This is part of
the existing authenticated Patch, not a document, RPC, event format or journal.
Its shape and target adjacency are checked when deriving the path. Ordinary
host writes reject that reserved member. Imported /5 Patch extensions still
replay as before; malformed/conflicting history metadata limits navigation,
not normal historical reading. Every marked event's resulting state is checked against its logical target during authenticated replay, using transient SHA-256 fingerprints of JSON values with recursively sorted object keys. No state snapshots or additional persisted structures. A forged interior marker fails navigation even after a later ordinary event. The marker is not a signature
of a particular human or host; a party able to construct an authenticated
container can choose its own history. The trusted preview remains authoritative.

The difference between current and target native proof states uses object
member add/remove/replace; arrays are replaced as native values. JSON object
order is insignificant. A no-op is recorded with a native test. No execution of
entry code is used. Stage, preview, confirmation, context lease and commit
are the standard host path. An occupied physical successor is refused before
preparing; compensation never requests overwrite. Old ciphertext bytes and
IDHs survive. An ordinary sandbox write also refuses an occupied successor; the separate administrative overwrite policy retains its explicit confirmation as approved by the owner after G152. In strict review, the trusted preview explicitly warns that confirming revokes the app and may discard unsaved input. On success the sandbox is revoked and explicit relaunch reads the
new root; cancellation retains the live session. The sandbox API is unchanged.

With an explicit session grant, the host classifies the prepared compensation
against the verified scope. Every effect must refer to the same direct record
or its descendants. The host displays the decoded key, checks membership
in the resulting dictionary, and asks for consent if that record disappears.
Refusal cancels the stage. A successful scoped move keeps the synchronized
application open. Multiple records, ambiguous targets and effects outside
the grant follow the full review path. A live draft blocks session navigation.

The fingerprint scan charges each state traversal and key comparison to existing local replay work and reserves temporary memory. Existing per-replay and Patch resource budgets apply. Worst-case navigation
requires repeated authenticated replay and can reject before writing when
limits are exceeded. This is intentionally not an incremental cache or journal.
Compaction into a separate container still discards preceding history by its
existing contract; it is not Undo. Release and production adopter pin require
a separate acceptance decision.

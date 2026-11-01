# Planner recovery and operational checks

The current module persists provider work before acknowledging it. It does not replay uncertain
calls. Owned status reads expire stale leases even while workers are offline; the original token
remains fenced for persisted-result reconciliation. History includes the caller's bounded unfinished
backlog plus recent terminal jobs, so newer completed work cannot conceal a job consuming quota.
Session detail restores the latest 200 messages in chronological order and reports whether earlier messages exist.
Repeated close requests return the recorded owner cancellation without creating another audit event.

Legacy synchronous generation/drawing APIs remain compatible, but cannot start against a session with
unfinished durable work. Concurrent on-demand drawing replacement re-reads the current image under the lock, preventing duplicate current rows.
The short persistence transaction shares the enqueue lock and rejects late
legacy output if a durable job was accepted after the provider call began. It never publishes that
older result over a newer job. A paid request already in flight cannot be cancelled retrospectively.
Failed-persistence cleanup removes only files proven unreferenced by committed image rows; a database outage defers cleanup rather than deleting possibly published bytes.

Diagnostics use fixed events/status/reason/count/queue-age fields through the central privacy-safe
helper. They omit prompts, identifiers, file keys and raw provider/storage errors. Request correlation
comes from the central context when available; worker signals remain aggregate operational facts.
Provider SDK retries are disabled for paid image/text calls: a timeout or bodyless gateway error does
not prove the first request was unprocessed. A failed reference-image edit never falls back to a
second paid text-image call. Missing floors remain visible for explicit user recovery. When only the
text narrative is unavailable, the deterministic layout summary says so; it reports Vastu as Not
assessed and never presents the user's supplied budget as a generated cost estimate.

The browser summary reports actual queued/running/uncertain and recent failed jobs, not completion
estimates. Hashed retry correlation is per canonical input, so concurrent floor requests cannot erase
each other's keys. Confirmed failures/owner cancellations permit an explicit new attempt; uncertain
status reads keep the original key.

## Legacy foreign key and timestamp migration plan

`audit/legacy-planner-audit.sql` is a read-only aggregate audit for PostgreSQL 16+. It is prepared for
review; no production audit, cleanup or migration is performed by this implementation. Run only in an
approved read-only environment or disposable fixture, after verifying the database target. Its output
contains no row content or identifiers. A noncanonical/missing-zone timestamp is not assumed invalid,
but cannot be assigned an offset by guesswork.

1. Inventory orphan counts, empty/invalid/missing-zone strings and tied message timestamps. Keep
   ambiguous raw values unchanged; use a separately authorized, access-controlled review to resolve
   individual historical rows if necessary. Never delete orphan messages or synthesize sessions merely
   to make constraint validation pass.
2. An approved owner must decide whether unresolved historical rows are repaired from trustworthy
   evidence, quarantined with provenance, or retained under the current schema. Preserve backups and
   an audit trail. The read-only counts do not authorize any cleanup policy.
3. Once referential integrity is established, add the FK in its own additive migration using
   PostgreSQL `NOT VALID`, validate it separately under a controlled lock/timeout budget, and update
   Prisma relations after validation. Avoid silently enabling cascading deletion of old messages.
4. Add nullable native timestamp columns in a separate additive migration; dual-write new canonical
   values, backfill only strings with an explicit timezone and valid input, in bounded resumable
   batches. Preserve the legacy string and record reconciliation counts. Do not cast all historical
   strings or assume that an offset-less time was UTC.
5. Verify counts and application reads in a replica/fixture, then switch reads with deterministic
   `(timestamp, id)` tie ordering. Keep fallback for unresolved historical rows until an explicit
   decision. Drop legacy columns only in a later reviewed migration after rollback/read compatibility
   and retention requirements are satisfied.

Current string-based reads now include the ID as a tie-breaker; this fixes nondeterministic ordering
without claiming lexicographic strings have been converted to native time.

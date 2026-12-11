# Runbook: Phase 0 enrollments backfill

Phase 0 makes the new `enrollments` collection the source of truth for "is this student
enrolled". `scripts/migrations/phase-0-enrollments.js` builds it from the legacy data
(`Course.studentsEnroled` ∪ `User.courses` of Student accounts). **Run it with the deploy:
until it has run, students only have access to courses bought after the deploy.**

What the script changes:

- Inserts one `enrollments` document per (student, course) pair that still exists.
- Merges duplicate `courseprogresses` records for the same student and course: it keeps
  the oldest record, gives it every completed lecture, and deletes the others. This is
  needed for the new unique index, and it is the only step that deletes documents.
- Creates a missing progress record for an enrolled pair.
- Adds students found only in `User.courses` to `Course.studentsEnroled`.
- Creates the indexes the models declare.

It is idempotent: a second run reports `enrollmentsCreated: 0`. It prints counts only,
never names, emails or ids.

## Prerequisites

- `kubectl` access to the kind cluster, plus `mongodump`/`mongorestore`
  (MongoDB Database Tools).
- Node 24 and the server's dependencies installed once: `npm ci --prefix server`
  (the script uses the MongoDB driver that ships with the server's mongoose).

## Steps (PowerShell, from the repo root)

1. Port-forward MongoDB (leave this running in its own terminal):

   ```powershell
   kubectl port-forward -n helloworld svc/mongodb 27018:27017
   ```

2. Back up the database to a folder **outside the repo** (it contains personal data):

   ```powershell
   mongodump --uri="mongodb://localhost:27018/test" --out "$HOME\helloworld-backups\before-phase-0"
   ```

3. Dry run. Nothing is written; check the counts look plausible:

   ```powershell
   $env:MONGODB_URL = "mongodb://localhost:27018/test"
   node scripts/migrations/phase-0-enrollments.js --dry-run
   ```

   - `danglingSkipped`: references to users or courses that were deleted (expected).
   - `duplicateProgressRemoved`: progress records that will be merged away.

4. Apply:

   ```powershell
   node scripts/migrations/phase-0-enrollments.js
   ```

5. Deploy the Phase 0 backend.

6. Run the script again. It picks up any purchase made between step 4 and the deploy
   (old code still wrote only the legacy fields), and does nothing else:

   ```powershell
   node scripts/migrations/phase-0-enrollments.js
   ```

7. Spot check: a student who bought a course before the migration sees it under
   *Enrolled Courses* and can open its lectures.

## Rollback

The old code ignores the `enrollments` collection, so rolling back the deploy is enough.
To undo the data changes as well (the progress-record merge), restore the backup:

```powershell
mongorestore --uri="mongodb://localhost:27018" --drop --nsInclude="test.*" "$HOME\helloworld-backups\before-phase-0"
```

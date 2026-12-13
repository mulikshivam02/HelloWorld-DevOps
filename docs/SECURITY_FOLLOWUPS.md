# Security follow-ups (owner only)

These steps are for the repository owner. Claude Code must not run them
(`CLAUDE.md`, plan §11): they rewrite history, rotate production secrets or touch
live data. Phase 0 fixed the code; this list covers what the code cannot fix.

## 1. Purge sensitive files from git history

Phase 0 stopped tracking `mongo-backup/` and `mongo-backup-kind/` (they hold real
user data); the files are still on disk and ignored. Phase 1 deletes `terraform/`.
**All of these remain in the git history**, and so does every clone and fork made
before the purge:

| Path | Why |
|---|---|
| `mongo-backup/`, `mongo-backup-kind/` | Real users: names, emails, bcrypt hashes, profiles |
| `terraform/terraform.tfstate`, `terraform/terraform.tfstate.backup` | Terraform state can contain Helm values and generated secrets |
| `terraform/.terraform/` | Provider binaries (bloat, not secret) |

`cmd.txt` and the `.env` files were never committed (checked with
`git rev-list --all --objects`).

Steps (needs [`git-filter-repo`](https://github.com/newren/git-filter-repo); do it after
Phase 1 so that it runs once):

```bash
git clone --mirror https://github.com/mulikshivam02/HelloWorld-DevOps.git helloworld-purge.git
cd helloworld-purge.git
git filter-repo --invert-paths \
  --path mongo-backup/ --path mongo-backup-kind/ \
  --path terraform/terraform.tfstate --path terraform/terraform.tfstate.backup \
  --path terraform/.terraform/
git push --force --mirror
```

Afterwards:

- Every working copy must be re-cloned. An old clone that pushes brings the data back.
- GitHub keeps cached views and pull-request refs. Ask GitHub Support to remove them
  ("Removing sensitive data from a repository").
- Treat the data as already exposed. A purge does not undo a clone made before it.

## 2. Rotate secrets

Rotate everything that was in `server/.env` if the repository or a zip of it was
ever shared, plus anything Terraform stored in its state:

- [ ] ArgoCD admin password. It was kept in plain text in `cmd.txt`.
- [ ] `JWT_SECRET`. Rotating it at the Phase 0 deploy costs nothing: tokens without
  `accountType` need a new login after Phase 0 anyway.
- [ ] Cloudinary `API_SECRET`, SMTP `MAIL_PASS`, Razorpay key secret, `GEMINI_API_KEY`.
- [ ] Grafana admin password (`admin123` default in `terraform/variables.tf`). In
  Phase 1 it comes from a SealedSecret.

## 3. Clean up after the vulnerabilities fixed in Phase 0

These bugs were exploitable on the deployed app until the Phase 0 deploy.

1. **Password-reset tokens were public.** `getAllCourses` / `getCourseDetails`
   returned the instructor's whole user document: email, bcrypt hash and the reset
   token. The reset email also linked to a third-party `vercel.app` domain. After
   the deploy, invalidate every outstanding reset token:

   ```js
   // mongosh, against the app database (test)
   db.users.updateMany({ token: { $exists: true } }, { $unset: { token: "", resetPasswordExpires: "" } })
   ```

   Consider asking instructors to change their passwords, because their bcrypt
   hashes were public.
2. **Anyone could sign up as Admin.** Review the admin accounts and remove any you
   did not create:
   `db.users.find({ accountType: "Admin" }, { email: 1, createdAt: 1 })`
3. **verifyPayment enrolled whatever courses the client listed.** A student could
   pay for one course and get others. Compare enrollments against payments
   received in the Razorpay dashboard for the affected period.
4. **deleteCourse needed no login.** If courses disappeared unexpectedly, restore
   them from a backup.
5. **The OTP was returned by `sendotp`.** Accounts could be created without owning
   the email address. They cannot be told apart afterwards.
6. **Lecture video URLs were available to any logged-in user.** The Cloudinary URLs
   are unsigned, so anyone who saved them keeps access. Signed or direct uploads are
   a Phase 4 stretch goal (D19).
7. **Reviewer emails were public** through `getReviews`. Nothing to undo; noted for
   completeness.

## 4. Later phases

- Phase 1: after Sealed Secrets is first installed, back up its sealing key
  **outside** the repository. `rebuild.ps1` restores it on every new cluster.
- Phase 4b: create the Razorpay webhook in the Razorpay dashboard and provide
  `RAZORPAY_WEBHOOK_SECRET`.

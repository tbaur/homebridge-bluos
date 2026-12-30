# Releasing

Releases are automated with [release-please](https://github.com/googleapis/release-please). Versions, `CHANGELOG.md`, git tags, GitHub Releases and `npm publish` all come from commit messages. None of them are edited or run by hand.

## Shipping a release

1. **Branch and commit.** Include the `dist/` build with the source. CI fails if the two have drifted.
2. **Open a PR with a Conventional Commit title.** The title picks the next version. See [Version bumps](#version-bumps).
3. **Let the checks pass, then squash-merge to `main`.** The PR title becomes the commit release-please reads.
4. **release-please opens a Release PR** titled `chore(main): release X.Y.Z`. Several merged PRs are batched into one.
5. **Read its diff.** It must change exactly four files. See [Read the Release PR diff](#read-the-release-pr-diff).
6. **Approve its checks.** They are held and will not run on their own. See [Approve the Release PR checks](#approve-the-release-pr-checks).
7. **Merge it.** `release.yml` then tags `vX.Y.Z`, publishes the GitHub Release, and runs the `build`, `verify` and `publish` jobs described in [Release jobs](#release-jobs).
8. **Confirm it landed:** `npm view homebridge-bluos version`. The registry can lag a few minutes behind a successful publish.

## Release jobs

A release runs in three jobs in `release.yml`, so that no development tool runs where it could change or publish the package:

- **`build`** installs with `--ignore-scripts`, audits the runtime dependencies, builds with `tsc`, checks the build against the committed `dist/`, and packs the tarball. Only npm and the TypeScript compiler run here. The `dist/` check makes the published files exactly the ones in git.
- **`verify`** runs the code checks and the tests on the same commit. It cannot publish and never touches the tarball.
- **`publish`** downloads that tarball and publishes it with provenance. It is the only job with `id-token: write`, and publishing a tarball runs none of the package's scripts.

`publish` runs only when `build` and `verify` both pass. The runtime audit in `build` is what stops a release when an advisory was published between the merge and the release.

### If a release job fails

release-please has already tagged `vX.Y.Z` and published the GitHub Release by the time these jobs run, so a failure leaves a release that never reached npm. The likeliest cause is the runtime audit, when an advisory was published after the Release PR merged.

1. Fix the cause on a branch. For an advisory, bump the affected runtime dependency. Dependabot's `fix:` prefix does this on its own.
2. Merge it. release-please opens the next Release PR, `vX.Y.Z+1`, and that release publishes normally.
3. Edit the GitHub Release for `vX.Y.Z` to say it was never published to npm. Do not delete or move the tag: release-please reads it.

## Approve the Release PR checks

The Release PR is authored by `github-actions[bot]`, because `release.yml` passes `github.token` to release-please. GitHub creates its Tests and OSV-Scanner runs but holds them until a user with write access approves.

**Approve the held runs before merging.** Either click "Approve and run" on the Release PR's Checks tab, or approve them from the CLI:

```bash
sha=$(gh pr view <PR> --json headRefOid --jq .headRefOid)
gh api "repos/tbaur/homebridge-bluos/actions/runs?head_sha=$sha" --jq '.workflow_runs[] | select(.conclusion=="action_required" or .status=="action_required") | .id'
gh api -X POST repos/tbaur/homebridge-bluos/actions/runs/<RUN_ID>/approve
```

- Approve each run id that the list returns. A Release PR usually has two.
- The approval does not stick. It is needed on every release, and again whenever release-please updates an open Release PR.
- **A Release PR cannot merge until they pass.** They are required checks, so an unapproved Release PR stays blocked. If its runs ever show `failure` with zero jobs and no logs, nobody approved them in time; approve the new ones, nothing broke.

The only way to remove this step is to author the Release PR as a different identity, which needs a GitHub App or a PAT. Neither is set up here, and approving each release is cheaper.

## Read the Release PR diff

A healthy Release PR changes exactly four files: `package.json`, `package-lock.json`, `CHANGELOG.md` and `.release-please-manifest.json`. Every change is a version number or changelog text.

**Anything else means the release branch was cut before some of the commits it is releasing, and merging it will *undo* them.** This is not hypothetical: at 0.1.1 a Release PR reverted two dependency bumps that had merged after its branch was created, and the published 1.0.0 tarball still carries the older `@homebridge/plugin-ui-utils`.

If the diff is wrong, do not fix it in place. Close the Release PR, delete its branch (`release-please--branches--main--components--homebridge-bluos`), and let the next push to `main` open a fresh one.

## Version bumps

| PR title prefix | Example | Version bump |
|---|---|---|
| `fix:` | `fix: treat level zero as unmuted` | patch (1.1.0 → 1.1.1) |
| `feat:` | `feat: add battery accessory` | minor (1.1.0 → 1.2.0) |
| `feat!:` / `fix!:` or a `BREAKING CHANGE:` footer | `feat!: drop Node 20` | major (1.1.0 → 2.0.0) |
| `chore:`, `docs:`, `refactor:`, `test:`, `ci:` | `docs: fix typo` | no release |

Dependabot titles runtime bumps `fix:` and development bumps `chore:` (see `.github/dependabot.yml`), so a dependency users install cuts a patch release on its own while a test dependency waits for the next release to carry it.

## Setup that is already done

- **Publishing** uses npm Trusted Publishing (OIDC), so there is no `NPM_TOKEN`. The package is linked on npmjs.com to this repo's `release.yml`, under Settings → Trusted Publisher. This is not reconfigured per release.
- **Actions may create pull requests** (Settings → Actions → General → Workflow permissions). Without it, release-please writes the branch but cannot open the PR.
- **`main` is protected** by the `main branch` ruleset, which matches the other Homebridge plugin repos: a PR is required (0 approvals), squash is the only merge method, history stays linear, force-pushes and deletions are blocked, and nobody can bypass it. These checks must pass before a PR can merge: `test (22.x)`, `test (24.x)`, `test (26.x)`, `Oldest supported Homebridge (2.0.0)`, `security` and `scan-pr / osv-scan`. The first five come from `test.yml` and the last from `osv-scanner.yml`; renaming a job there means updating the ruleset too, or every PR waits for a check that no longer exists. They are tied to GitHub Actions, so no other app can satisfy them. Branches have to be up to date with `main`, and that includes a Release PR. When `main` has moved, run `gh pr update-branch <PR>` and wait for the checks again. Squash commits take the PR title as their subject and have an empty body, which is what release-please reads.

## Notes

- **Version source of truth** is `.release-please-manifest.json`. The `package.json` version belongs to release-please and is never hand-edited.
- **Behaviour** is configured in `release-please-config.json`.
- **Accessory-affecting releases** deserve a note in the changelog body. Anything that changes an accessory's identity re-creates it in HomeKit and costs the user its room and automations. Prefer adopting over re-keying, and say so in the PR description when it cannot be avoided.

## Manual fallback

Rarely needed, and it bypasses CI provenance and manifest syncing. If unavoidable:

```bash
npm run clean && npm run build && npm run lint && npm test
npm publish --dry-run   # verify contents
npm publish             # requires npm login + OTP
```

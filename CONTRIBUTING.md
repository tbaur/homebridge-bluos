# Contributing to homebridge-bluos

Thanks for helping out. This page shows you how to get started.

## Getting Started

You need **Node.js 22, 24 or 26**, the versions that the plugin lists under `engines`. CI runs the tests on Node 22, 24 and 26, so your change must pass on all three.

1. Fork the repository
2. Clone your fork:
   ```bash
   git clone https://github.com/YOUR_USERNAME/homebridge-bluos.git
   cd homebridge-bluos
   ```
3. Install dependencies:
   ```bash
   npm install
   ```

## Development Workflow

### Running Tests

```bash
npm test              # Build, then Jest with coverage (NODE_ENV=test)
npm run lint          # Warnings are failures
npm run lint:fix      # Auto-fix style issues
npx tsc --noEmit -p tsconfig.test.json  # src + tests
```

### Code Style

- Use `const`/`let`, never `var`
- Prefer async/await to raw Promises
- Add a JSDoc comment to each public function
- Follow the patterns in the code around you

### Making Changes

1. Create a branch for your change:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Make your change
3. Add or update tests
4. Make sure all the tests pass: `npm test` (coverage must stay at 80% or more)
5. Make sure the linter passes: `npm run lint`
6. Run `npm run build`, then commit any changes under `dist/`. `dist/` is in git on purpose, so that you can install the plugin from a git URL, and CI fails if it doesn't match `src/`.
7. Commit with a message that says what you changed

### Commit Messages

Use [Conventional Commits](https://www.conventionalcommits.org). release-please makes the releases from the PR titles, so start the title with one of these:

- `feat:` for a new feature (a minor release)
- `fix:` / `perf:` for a bug fix or a speed-up (a patch release)
- `docs:` / `test:` / `refactor:` / `chore:` / `ci:` for anything that makes no release

Example: `feat: expose a battery sensor for portable players`

## Pull Request Process

1. Update the documentation if your change needs it
2. Make sure CI passes (build, lint, typecheck, tests, `dist/` in sync)
3. Ask the maintainers for a review

> release-please writes `CHANGELOG.md` from your Conventional Commit and PR titles, so don't edit it by hand. See [RELEASING.md](RELEASING.md).

### PR Checklist

- [ ] I added or updated tests
- [ ] The linter passes
- [ ] I rebuilt `dist/` and committed it (`npm run build`)
- [ ] I updated the documentation
- [ ] The PR title says what changed (Conventional Commits)

## Adding a Capability

New accessories are welcome. The plugin is meant to cover everything about a BluOS player that HomeKit can express well, and the [roadmap](docs/README-DETAILED.md#roadmap) is a list of things you can pick up, not a closed plan. [DEVELOPMENT.md](DEVELOPMENT.md#adding-a-capability) explains the steps, and [docs/PROTOCOL.md](docs/PROTOCOL.md) describes the part of the API that's already mapped. Three things are good to know before you start:

- **What counts is whether HomeKit can express it well, not whether the API offers it.** A tile, a scene, an automation trigger or a voice command is a good fit. Browsing a library, editing a queue or showing artwork isn't. HomeKit can't show any of that, so the result would be a worse version of the BluOS app. A PR like that will be declined for that reason, not because of its quality. If you aren't sure whether something fits, please open an issue first.
- **Test on real hardware.** If the specification and a real player disagree, the player wins. Write the measurement down in `docs/PROTOCOL.md`, and if the response has a new shape, add a fixture under `tests/fixtures/`. The tools are in `scripts/`: `smoke.js` checks the whole path, `capture-fixture.js` records a response, and `pseudonymise.js` replaces the addresses, MAC addresses and room names that you list, before you commit one. **Never commit a raw capture.** A test fails if the repository has an IP or MAC address that isn't on its list of allowed ones. But it can't recognise a room name, and it allows every address that starts with `192.168.1.`, even if it's your real one. So don't rely on it.
- **Don't break anyone's rooms.** An accessory's identity is what keeps its tile in its room, scenes and automations. A new capability must not change the identity of an existing accessory. If yours has to, say so clearly in the PR, so that it can be handled as a migration and doesn't come as a surprise.

## Reporting Bugs

Use the GitHub issue template, and include:
- Homebridge version
- Plugin version
- Node.js version
- How to reproduce the problem
- What you expected, and what happened instead
- The log lines that show it

## Feature Requests

Open an issue with:
- A clear description of the feature
- What you'd use it for
- Any ideas you have for how to build it

## Questions?

Look through the [existing issues](https://github.com/tbaur/homebridge-bluos/issues) first. If your question isn't there, open a new one.

---

Thanks for contributing.

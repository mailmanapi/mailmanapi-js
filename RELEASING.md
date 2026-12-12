# Releasing

Releases publish to npm from GitHub Actions with trusted publishing (OIDC), so no npm token lives in the repo or its
secrets. The workflow is `.github/workflows/publish.yml` and runs when a `v*` tag is pushed.

1. Bump `version` in `package.json` (and `package-lock.json`: `npm version <x.y.z> --no-git-tag-version`).
2. `npm test`, then `npm pack --dry-run`: the tarball holds only `dist`, `README.md`, `LICENSE` and `package.json`.
3. Commit, then tag and push: `git tag v<x.y.z> && git push origin main v<x.y.z>`.
4. Watch the run (`gh run watch`). The job fails if the tag and `package.json` version differ.
5. Check: `npm view mailmanapi version` and `npx -y --prefer-online mailmanapi@<x.y.z> --help`.

Setup on npm: package mailmanapi, Settings, Trusted Publisher, GitHub Actions, `mailmanapi/mailmanapi-js`, workflow
`publish.yml`, no environment, "Allow npm publish" ticked. npm requires 2FA on the publishing account before it saves
a trusted publisher.

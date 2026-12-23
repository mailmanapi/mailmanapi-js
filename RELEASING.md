# Releasing

A `v*` tag runs the tests on GitHub (`.github/workflows/publish.yml`). The upload to npm is done by hand with the
account's publish token until npm trusted publishing is set up, which needs a security key on the npm account.

1. Bump `version` in `package.json` (and `package-lock.json`: `npm version <x.y.z> --no-git-tag-version`).
2. `npm test`, then `npm pack --dry-run`: the tarball holds only `dist`, `README.md`, `LICENSE` and `package.json`.
3. Commit, then tag and push: `git tag v<x.y.z> && git push origin main v<x.y.z>`. The run fails if the tag and
   `package.json` version differ.
4. When it is green: `npm publish --access public`. npm can take a few minutes to show the new version.
5. Check: `npm view mailmanapi version` and `npx -y --prefer-online mailmanapi@<x.y.z> --help`.

To move to trusted publishing: on npm, package mailmanapi, Settings, Trusted Publisher, GitHub Actions,
`mailmanapi/mailmanapi-js`, workflow `publish.yml`, no environment, "Allow npm publish" ticked. Then put
`npm publish --provenance --access public` and `id-token: write` back in the workflow.

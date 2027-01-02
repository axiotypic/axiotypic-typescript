# Contribute a change

For a bug, [open an issue](https://github.com/axiotypic/axiotypic-typescript/issues/new/choose) or go straight to a pull
request. For a feature or a change to a public API, open an issue first and wait until a maintainer agrees. For a security
problem, follow the [security policy](SECURITY.md) instead.

## Set up

Install [Node.js](https://nodejs.org) 26 and the [pnpm](https://pnpm.io/installation) version named in the
`packageManager` field of [package.json](package.json). Run these commands at the repository root.

```shell
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs the build, lint, Node.js tests and package checks. CI also runs browser tests and checks the shared
standards.

| Command | What it does |
| --- | --- |
| `pnpm build` | Compiles the packages, checks the types of the samples, tests and scripts, and builds the static apps |
| `pnpm lint` | Checks code, format, Markdown, spelling and unused code |
| `pnpm format` | Corrects the format, and what the linter can |
| `pnpm test` | Runs the tests in Node.js |
| `pnpm test:browsers` | Tests the libraries, sample calculations and built apps in Chromium, Firefox and WebKit. First run `pnpm exec playwright install --only-shell`. |
| `pnpm check:packages` | Compares each public API with its record, then packs each package and checks the archive |
| `pnpm api` | Updates the records of the public APIs |

## Rules

- **Public API.** `packages/<name>/<name>.api.md` records what a package exports. After a build, run `pnpm api` and commit
  the change, so that a reviewer sees it.
- **Same behavior as .NET.** A package with a counterpart in
  [axiotypic-dotnet](https://github.com/axiotypic/axiotypic-dotnet) gives the same results. Where JavaScript can't, the
  package's README says so and a test covers it.
- **Dependencies.** A package has none at run time unless a maintainer agrees. `pnpm-workspace.yaml` holds the version of
  each tool.
- **Modules.** The packages are ES modules alone, and import nothing from Node.js.
- **Errors.** A message says where a problem is. It never contains the data, which can be personal.
- **Tests.** A bug fix needs a test that fails without it.
- **Commits and pull requests.** Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), with the
  package as the scope, such as `fix(data-frames): …`. Mark a breaking change with `!` and explain it in the body. If AI
  wrote any of a pull request, say so in its description.

`docs/agents`, the skills and some files at the root are copies from
[axiotypic/standards](https://github.com/axiotypic/standards), which a check in CI protects. Change them there.

## Test data from .NET

`test-data/axiotypic-dotnet` holds files from axiotypic-dotnet, and `source.json` names the commit. Both repositories test
them. To change a case, change it there first. After it merges, copy the files from a checkout of that repository:

```shell
pnpm test-data ../axiotypic-dotnet origin/main
```

`test-data/recorded` holds what published .NET packages do in cases that the shared files leave out. To add a case, change
the script in `eng/test-data`, then run it with the .NET SDK. Study Designer needs version 11. The other scripts need
version 10 or later.

```shell
pnpm test-data:statistics
pnpm test-data:study-designer
pnpm test-data:values
```

The [Study Designer reference cases](docs/study-designer-references.md) describe the inputs, the sources of the
expected results and how to compare them.

## Add a package

1. Copy `package.json` and `tsconfig.json` from `packages/data-frames`, and change the names.
2. Add the package to `references` in `tsconfig.json` and `tsconfig-tests.json` at the root, and to the table in
   [README.md](README.md).
3. Write its `README.md`, then run `pnpm install`, `pnpm build` and `pnpm api`.

## Release a version

Every package shares one version, which follows [Semantic Versioning](https://semver.org). Before 1.0.0, a breaking
change or a feature raises the second number, and a fix raises the third. A version that people should try before it is
final ends in `-preview.1` or `-rc.1`, and so on.

The release workflow needs two repository settings:

- A ruleset for tags that match `v*`, which lets only maintainers create, move or delete one. The tag starts the release,
  so without this anyone who can push could publish.
- An environment named `release` that accepts only `v*` tags. Its secret `FEEDZ_PUBLISH_TOKEN` holds the token of the feed.

For each release:

1. Run `pnpm version:set <version>`, and merge that change.
2. Run the Publish workflow by hand on `main`. It checks everything, including that the version is new, and publishes
   nothing.
3. Tag the commit on `main` as `v<version>` and push the tag. The workflow publishes every package and creates the GitHub
   release.
4. Describe each breaking change in the release notes, and say how to update code.

The workflow tags full releases as `latest` and previews and release candidates as `preview`. To install a preview, use
`@preview` or give the exact version. If the workflow fails part of the way, run its failed jobs again. It skips versions
already on the feed.

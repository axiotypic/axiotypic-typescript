# axiotypic-typescript

Open-source TypeScript libraries for browsers and Node.js. They give the same results as the .NET libraries in
[axiotypic-dotnet](https://github.com/axiotypic/axiotypic-dotnet), so that an app and its server can share data and
calculations.

| Package | What it does |
| --- | --- |
| [`@axiotypic/causal`](packages/causal/README.md) | Reads DAGitty graphs and checks which variables to adjust for when estimating a total effect |
| [`@axiotypic/data-frames`](packages/data-frames/README.md) | Reads and writes the JSON of Axiotypic data frames, with every value exact |
| [`@axiotypic/item-response`](packages/item-response/README.md) | Turns a person's answers to test items with known values into a score with an error |
| [`@axiotypic/statistics`](packages/statistics/README.md) | Summarizes samples, fits straight lines, estimates growth rates, plans t-tests and calculates with the normal, Student t, noncentral t, beta and gamma distributions |
| [`@axiotypic/values`](packages/values/README.md) | Reads, writes and calculates with dates, ages and decimals |

The packages have not reached version 1.0.0, so a new release can change an API. The
[release notes](https://github.com/axiotypic/axiotypic-typescript/releases) describe each breaking change.

## Try Study Designer

[Study Designer](samples/study-designer/README.md) is a React and TanStack sample that runs in the browser.
Compare the sizes needed to detect a gain, allow for uncertainty about the gain and explore a simple causal graph.

## Install a package

Until version 1.0.0, the packages are on a public feed on feedz.io, not on npmjs.com. The feed needs no sign-in. Tell
your package manager to use it for this scope. With pnpm or npm, add this line to `.npmrc`, next to your `package.json`:

```ini
@axiotypic:registry=https://f.feedz.io/axiotypic/axiotypic-typescript/npm/
```

Then add the package:

```shell
pnpm add @axiotypic/data-frames
```

All packages share one version. If you use several, give them all the same version. Only the latest release is supported.

### A new release with pnpm

From version 11, pnpm [waits a day](https://pnpm.io/settings/dependency-resolution#minimumreleaseage) before it takes a
new release, because a harmful one is usually found by then. During that day, `pnpm add` can install the release before
it. To use a new release of these packages at once, leave them out of the wait in `pnpm-workspace.yaml`:

```yaml
minimumReleaseAgeExclude:
  - '@axiotypic/*'
```

This also gives up that protection for these packages.

## What the packages need

- A bundler or runtime that takes ES modules. The packages have no CommonJS build.
- Browsers and runtimes that support ES2023 and `String.prototype.isWellFormed`. The tests run in Node.js 26, Chromium,
  Firefox and WebKit.
- For the types, TypeScript 6 or later, with `moduleResolution` set to `bundler`, `node16` or `nodenext`.

## Contribute

See the [contributor guide](CONTRIBUTING.md) and the [security policy](SECURITY.md). The code has the
[MIT license](LICENSE).

# Study Designer

This is the browser version of the [.NET Study Designer sample][original]. It runs entirely in TypeScript.
The app keeps your entries in memory as you switch pages. Reloading starts a new study.

- **Power and assurance** at `/power` currently compares the precision of different sample sizes.
  The standard error describes how much the estimate would vary across repeated studies.
  For two groups of 64 people and a score standard deviation of 10 points, it is 1.77 points.
  For paired changes, enter the standard deviation of the changes within pairs.
- **Causal graph** at `/causal` shows three variables from the tutoring example. Edit the labels to
  describe another study in which one variable affects both the cause and the outcome.

The [power calculations][power] and [graph editor][graph] are separate parts of the port.

## Run locally

Use Node.js 26 and the pnpm version in the root `package.json`. Run these commands at the repository root.

```shell
pnpm install --frozen-lockfile
pnpm --filter study-designer dev
```

Open the local URL that Vite prints. The root path opens `/power`.

## Build and serve the static files

```shell
pnpm build
pnpm --filter study-designer preview
```

The preview serves `samples/study-designer/dist`. To use another static host, serve the contents of that
directory at the site root. Return `index.html` for `/power` and `/causal` so that both links work on a
fresh visit or reload. Serve the files under `/assets/` directly, including the worker script.
The host needs no .NET or Node.js runtime.

## Test the sample

```shell
pnpm check
pnpm exec playwright install --only-shell chromium firefox webkit
pnpm test:browsers
```

Node.js and the three browsers run the same tests of [the calculation](src/precision.ts) against the
[recorded .NET examples](../../docs/study-designer-references.md). [The worker](src/precision.worker.ts)
calls that calculation. An edit stops the previous worker and discards any reply already on its way.
Playwright also opens the built app in each browser to test the routes, validation and edits.

The app is a private workspace package. React and TanStack are dependencies of the sample alone.

The [Bayesian benchmark](test/benchmark/README.md) measures the cost of fitting the two study
models in browser workers. It runs separately from the app and the timed runs stay out of CI.

[original]: https://github.com/axiotypic/axiotypic-dotnet/tree/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/samples/StudyDesigner
[power]: https://github.com/axiotypic/axiotypic-typescript/issues/26
[graph]: https://github.com/axiotypic/axiotypic-typescript/issues/28

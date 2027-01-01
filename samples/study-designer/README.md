# Study Designer

This is the browser version of the [.NET Study Designer sample][original]. It runs entirely in TypeScript.
The app keeps your entries in memory as you switch pages. Reloading starts a new study.

- **Power and assurance** at `/power` compares sizes for two equal groups, one group or paired changes.
  Start with a blank gain to compare precision. Enter the improvement you expect to see the full plan.
- **Causal graph** at `/causal` shows three variables from the tutoring example. Edit the labels to
  describe another study in which one variable affects both the cause and the outcome.

## Plan a study

Choose **Try a 5-point gain**. The example assumes a score standard deviation of 10 points, two groups
of 64 people and a one-sided t-test at level 0.025. If the true gain is exactly 5 points, the test
has an 80.1% chance of finding it. This is its **power**.

Suppose the true gain could vary. The example uses a normal distribution with mean 5 and standard
deviation 3. **Assurance** is the chance that the gain is real and the test finds it. At 64 people
per group this chance is 66.7%. An 80% target needs 148 people per group. Try 98%. Only 95.2% of the
plausible effects are gains, so even a study of unlimited size would fall short.

The planner accepts up to 100,000 people per group, people in one group or pairs. For paired changes,
enter the standard deviation of the changes within pairs. A size search stops at 1,000,000. If the
target is possible beyond that limit, the page says so.

For a two-sided test, power counts significant gains and losses. Assurance counts only a significant
gain when the true effect is positive. The planner uses a one-sided test at half the level for that
calculation. Clear **The gain is uncertain** to see the smallest gain detectable at the target power.

**Copy report** copies Markdown as plain text and HTML for a document editor. If the browser blocks
clipboard access, select either format and copy it manually. **Show code** gives the TypeScript for
the current inputs. After building, save it as `samples/study-designer/example.mts` and run
`node samples/study-designer/example.mts` from the repository root to use the workspace library.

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

Node.js and the three browsers run the same tests of [the planner](src/planner.ts) against the
[recorded .NET examples](../../docs/study-designer-references.md). [The worker](src/precision.worker.ts)
calls that calculation. An edit stops the previous worker and discards any reply already on its way.
Changing only the planned size reuses the previous size searches. Playwright opens the built app
in each browser to test the routes, validation, edits and report formats. The Chromium test also
compiles and runs the code from the page.

The app is a private workspace package. React and TanStack are dependencies of the sample alone.

## Fit one study in a browser worker

Call [fitStudy](src/fit-study.ts) with observations, prior settings and an unsigned 64-bit analysis
seed. Supply one array of measurements or paired changes in `changed` and set `usual` to `null`.
For two groups, supply both arrays with the same length. The simulated gain stays with the caller.

```ts
const controller = new AbortController()
const answer = await fitStudy(
  {
    data: { changed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], usual: null },
    prior: { priorMean: 0, priorStandardDeviation: 5, standardDeviation: 10 },
    seed: 1702n,
  },
  controller.signal,
)
```

A sound fit gives `probability`, the share of retained gains above zero, and `width`, the width
of the central 95% interval in score units. A failed or unavailable check gives `null`. Calling
`controller.abort()` stops the worker and rejects the promise. Other errors also reject it.
The [Bayesian benchmark](test/benchmark/README.md) runs the same worker in three browsers.
CI tests the calculations and worker behavior. Run the timing measurements separately.

## Simulate a set of study sizes

The [simulation](src/simulation.ts) runs in browser workers. The planner page does not yet
expose this option. The example runs 200 studies per assumption at each size.

```ts
import { simulate } from './src/simulation.ts'

const controller = new AbortController()
const run = await simulate(
  {
    design: 'TwoSample',
    gain: 5,
    gainStandardDeviation: 3,
    standardDeviation: 10,
    priorMean: 0,
    priorStandardDeviation: 5,
    claimAbove: 0.975,
    narrowWidth: 7,
    studies: 200,
    seed: 1702,
  },
  [50, 70, 90],
  {
    signal: controller.signal,
    onProgress: ({ running, finishedStudies, studiesPerSize }) => {
      console.log(running, finishedStudies, studiesPerSize)
    },
  },
)
console.table(run.finished)
```

The worker generates studies with zero gain and with the expected gain. If
`gainStandardDeviation` is positive, it also draws plausible gains from a normal distribution.
Set it to `null` to omit this third case. The prior describes what the analysis assumes.
Changing it leaves the generated observations unchanged.

Each [Philox stream](src/bayesian/philox.ts) depends on the seed, size and replicate index.
The first value seeds the fit. Worker count and completion order do not affect the results.
The runner uses up to four workers by default. Pass `workers` to set the count.
Call `controller.abort()` to stop. The promise resolves with `isStopped` and the completed
sizes in `finished`. An unexpected error stops the workers and rejects the promise.

The [six rates](src/bayesian/rates.ts) count claims and narrow intervals. A claim requires
probability strictly above `claimAbove`. A width equal to `narrowWidth` counts as narrow.
`lowest` and `highest` show what missing answers could change. For example, if 8 of 20 studies
claim a real gain and two fits fail, the rate is between 40% and 50%. If one failed study had
no real gain, the upper bound falls to 45%. `middle` is the midpoint of those bounds.
`lower` and `upper` extend the bounds with 95% Wilson intervals for simulation error.
The [browser tests](test/simulation.test.ts) compare all six rates with the
[.NET reference](../../docs/study-designer-references.md#simulations).

[original]: https://github.com/axiotypic/axiotypic-dotnet/tree/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/samples/StudyDesigner

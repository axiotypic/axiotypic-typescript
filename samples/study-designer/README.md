# Study Designer

This is the browser version of the [.NET Study Designer sample][original]. It runs entirely in TypeScript.
The app keeps your entries in memory as you switch pages. Reloading starts a new study.

- **Power and assurance** at `/power` compares sizes for two equal groups, one group, paired changes or
  a regression from the graph. For the first three designs, leave the gain blank to compare precision.
  Enter a gain to [simulate a Bayesian decision](#simulate-a-set-of-study-sizes).
- **Causal graph** at `/causal` starts with the seven-variable tutoring example. Edit the graph or start
  a new one. Choose a cause, an outcome and the variables to adjust for. The [causal package][causal]
  checks whether this choice allows you to estimate the total effect under the assumptions in the graph.

## Plan a study

Choose **Try a 5-point gain**. The example assumes a score standard deviation of 10 points, two groups
of 64 people and a one-sided t-test at level 0.025. If the true gain is exactly 5 points, the test
has an 80.1% chance of finding it. This is its **power**.

Suppose the true gain could vary. The example uses a normal distribution with mean 5 and standard
deviation 3. **Assurance** is the chance that the gain is real and the test finds it. At 64 people
per group this chance is 66.7%. An 80% target needs 148 people per group. Try 98%. Only 95.2% of the
plausible effects are gains, so even a study of unlimited size would fall short.

Return the target to 80% and set **Smallest gain that matters** to 2 points. A study now counts
as a success only if the true gain is at least 2 points and the test finds a significant gain.
The planner needs 189 people per group for 80% assurance. Only 84.1% of plausible gains meet the
minimum, so 85% assurance is out of reach. The minimum does not change the test or its power.
It applies only to the p-value analysis when the gain is uncertain.

The planner accepts up to 100,000 people per group, people in one group or pairs. For paired changes,
enter the standard deviation of the changes within pairs. A size search stops at 1,000,000. If the
target is possible beyond that limit, the page says so.

For a two-sided test, power counts significant gains and losses. Assurance counts gains in the
intended direction, so the planner uses a one-sided test at half the level for that calculation.
Clear **The gain is uncertain** to see the smallest gain detectable at the target power.

Choose **Gain or loss (two-sided)** and set the significance level to 0.05. The planner now shows
two more results for group studies, paired changes and regressions.

- **Narrow interval** gives the chance that the full 95% confidence interval fits within the width
  you set. With a maximum width of 7 points and 64 people per group, the chance is 52.0%. The
  first size to reach 80% is 71 per group, with a chance of 82.8%. The Bayesian simulation uses
  the same width for its 95% posterior interval.
- **Wrong direction** gives the share of significant results that would point to a loss if the
  expected gain were true. With a gain of 2 points and 20 people per group, that share is 5.3%.

**Copy report** copies Markdown as plain text and HTML for a document editor. If the browser blocks
clipboard access, select either format and copy it manually. **Show code** gives the TypeScript for
the current inputs. After building, save it as `samples/study-designer/example.mts` and run
`node samples/study-designer/example.mts` from the repository root to use the workspace library.

## Edit a causal graph

Add up to 15 variables. Names must be unique ignoring case and can have up to 40 characters.
Use **Selection** to reach an item even if another covers it. Clear **Measured** to mark a variable as
hidden. Only measured variables other than the cause and outcome can be adjustment variables.

| Action | How to do it |
| --- | --- |
| Select and edit | Click an item or Tab to it and press Enter. Press Enter again to edit the name or effect. |
| Move a variable | Drag it or use the arrow keys. The page scrolls to keep keyboard moves in view. Hold Shift for a larger step. Escape cancels a drag. |
| Draw an arrow | Drag the plus on a variable to another variable, or use **Add arrow** and choose both ends. |
| Reconnect an arrow | Drag either end of a selected arrow, or change **From** or **To**. If the handles overlap, drag closer to the end you want to move. The effect stays the same. |
| Reverse or delete | Select the arrow and press R to reverse it. Delete removes an arrow or a variable and its arrows. |
| Arrange | Place each cause above its effects. Moving variables leaves the results unchanged. |
| Undo or redo | Use Ctrl or Command with Z to undo. Add Shift to redo. Opening a graph also counts as an edit. |

Each arrow gives the change in the effect variable, in standard deviations, for a one-standard-deviation
increase in its cause. Enter a value from −2 to 2. A new arrow starts at 0.2. An arrow that would make a
loop leaves the graph unchanged. The editor shows the path that would close the loop.

On short arrows the effect appears beside the arrow. Select the number to edit the arrow.
If the drawing is too crowded for a clear label, use **Selection** or choose **Arrange**.

## Exchange graphs

Use **Save graph** to download a version 1 `study-designer-causal-graph` JSON file for the
[Windows app][files]. It keeps the names, measured states, positions, arrows, effects, cause, outcome,
adjustments, number of people and target power. You can save a study before you finish choosing the variables.

When you remove a variable or arrow, the diagram keeps its height so the remaining boxes stay apart.
The file includes an optional `lines` field only when the diagram needs that extra height. If an older
reader rejects the field, choose **Arrange** before saving. This also moves the boxes.

Use **Open** to choose a UTF-8 file or paste JSON or [DAGitty text][causal]. The limit is 1,000,000 bytes.
The reader rejects duplicate JSON keys, unknown fields and missing references. DAGitty stores no effects,
so check the initial value of 0.2 on each arrow. The editor fits a complete set of positions to the canvas.
If any are missing, it arranges the whole graph. If the file lists several causes or outcomes, the
planner leaves each ambiguous choice open. Select one cause and one outcome to see results. The
planner estimates the effect of one cause at a time.

For example, if X is the only outcome and both X and W are marked as causes, the planner keeps X as
the outcome and uses W as the cause. With another possible cause V, you choose between W and V.

## Run locally

Use Node.js 26 and the pnpm version in the root `package.json`. Run these commands at the repository root.

```shell
pnpm install --frozen-lockfile
pnpm --filter study-designer dev
```

Open the local URL that Vite prints. The root path opens `/power`.

## Plan a regression

Open **Causal graph**, choose **Compare** and select **Plan this study in Power and assurance**.
The action appears when the selected adjustment is valid, the spread is positive and the total
effect exceeds `1e-9` in magnitude. The planner starts with the same regression, number of people,
target and one-sided p-value test at level 0.025.

The planner converts the effect to points using the current score standard deviation. It uses a
standard deviation of 10 points if the field is empty or invalid, or if the gain would fall outside
the range from `1e-9` to 100,000 points.
The standard deviation of plausible gains starts at half the gain, with a minimum of `1e-9` points.
The planner keeps your choice of whether the gain is uncertain.

Switch pages to edit the graph or planner independently. Choose **Plan this study in Power and
assurance** again to replace the plan with your latest selection. You can try another design in
the planner and return to **From the causal graph**. Regression always uses a p-value. When you
switch back to a group or paired design, the planner restores your choice of analysis and keeps
your simulation settings. Shared inputs such as the expected gain and target keep their latest
values. **Reset** clears the plan and keeps the graph.

The [regression calculation](src/regression.ts) takes the spread and the number of variables to adjust
for from a causal graph. It needs no observations. The spread factor is the ratio of the remaining
variation in the outcome to that in the cause, measured in standard deviations after adjustment.
Multiply it by the score standard deviation to plan a study in points. A gain is a positive improvement,
even when a decrease in the outcome is better. Regression uses the p-value test only.

With `n` people and `k` adjustment variables, the regression estimates an intercept, the effect of the
cause and `k` other coefficients. That leaves `n - k - 2` degrees of freedom. The planned standard error
is `spread / sqrt(n - k - 3)`, so the search starts at `k + 4` people.

The cause varies more in some samples than in others. With more variation, the regression can
estimate its effect more precisely. The planner assumes the variables have normal distributions.
It [averages the chance of a significant result](src/coefficient-statistic.ts) over that variation
at each size. For assurance it also averages over the plausible gains and counts only real gains.

In the [tutoring example](../../docs/study-designer-references.md#graphs-and-regression), adjusting for
prior grade and exam version gives a spread factor of 0.79694. A gain of 2 points on a scale with a
standard deviation of 10 gives 85.1% power at 150 people. If the gain has a normal distribution with
mean 2 and standard deviation 1, assurance is 71.9%. The one-sided test at level 0.025 needs 132 people
for 80% power or 230 for 80% assurance.

To run this example on its own, save it as `samples/study-designer/example.mts` and run
`pnpm build` followed by `node samples/study-designer/example.mts` at the repository root.

```ts
import { NormalDistribution } from '@axiotypic/statistics'
import { regressionTest } from './src/regression.ts'

const test = regressionTest(10 * 0.7969435661444589, 2, 'Greater', 0.025)
const gains = new NormalDistribution(2, 1)
console.log(test.getPower(150, 2), test.getProbabilityOfSuccess(150, gains))
console.log(test.findSize(0.8, 2, 1_000_000).size, test.findSize(0.8, gains, 1_000_000).size)
```

## Build and serve the static files

```shell
pnpm build
pnpm --filter study-designer preview
```

The preview serves `samples/study-designer/dist`. To use another static host, serve the contents of that
directory at the site root. Return `index.html` for `/power` and `/causal` so that both links work on a
fresh visit or reload. Serve the files under `/assets/` directly, including the worker scripts.
The host needs no .NET or Node.js runtime.

## Compare adjustments

Start with the tutoring graph and choose **Compare**. With prior grade and exam version, 132 people
give 80% power. With prior grade alone, you need 178. Choose **Use** on the row with no adjustment.
The estimate rises to 0.36 even though the total effect is 0.20. Prior grade affects both tutoring
and score. Increasing the study size makes the wrong estimate more precise.

Solid green arrows carry the effect. Dashed orange arrows show a path that explains the bias. Select
**Prior grade** and clear **Measured**. No adjustment can then answer the question. Try measuring
prior grade or assigning tutoring at random. Random assignment removes incoming arrows and can change
the spread of other variables. The sample rescales each effect without rounding so opposing paths
can still cancel. It skips random assignment if the new effects leave too little unexplained variation.
Use **Undo** to return to the original design.

The [model](src/linear-model.ts) gives each variable variance one. It adds the products of the effects
along all causal paths. It builds the covariance matrix in causal order and uses a Cholesky factorization
to calculate the regression coefficient and spread after adjustment. If the causes of any variable
explain more than 99.9% of its variance, the sample asks you to reduce their effects and withholds the
estimates. The graph determines validity even when biases happen to cancel.

The [comparison](src/analysis.ts) uses a one-sided test at level 0.025 in the direction of the
estimated coefficient. A significant result can reflect bias. Only a valid choice with an effect
larger than `1e-9` in magnitude gets a size search, up to 100,000 people.

With up to ten eligible variables the sample checks every subset. For larger graphs it checks the
current choice, no adjustment, each variable alone, up to 50 minimal valid sets, the optimal set when
available and the measured causes of either endpoint that do not follow from the cause. A minimal
set loses validity if you remove any member.

**Predictions** lists up to 100 pairs that should be independent, sometimes only after holding other
variables constant. The page and report flag partial results. **Copy report** includes the assumptions,
the selected analysis, the comparison and predictions. **Show code** reproduces the report from the
graph in the workspace. It uses the same steps to run TypeScript as the power planner.

## Estimate an effect through a measured variable

When no adjustment works, the planner looks for a [front-door analysis](src/front-door.ts).
Choose **Open**, paste this DAGitty graph and choose **Open text**.

```text
dag { T [exposure] Y [outcome] U [latent] U -> T U -> Y T -> M M -> Y }
```

The hidden variable U affects both T and Y. A regression of Y on T gives 0.08, twice the total
effect. Every causal path from T to Y passes through M. Nothing else causes both T and M, and
holding T constant blocks the path from M back through T and U to Y.

Choose **Compare**. The planner fits `M ~ T` and `Y ~ T + M`. Multiply the coefficient of T in
the first regression by the coefficient of M in the second. With the default arrow effects,
the result is 0.20 × 0.20 = 0.04.

The planner looks for a smallest set of measured variables that meets these conditions. If several
variables carry the effect, it adds their products. Other members of the set enter the outcome
regression only. The power and sample size calculations apply to a single regression coefficient,
so the planner does not offer them for this estimate.

## Test the sample

```shell
pnpm check
pnpm exec playwright install --only-shell chromium firefox webkit
pnpm test:browsers
```

Node.js and the three browsers run the same tests of [the planner](src/planner.ts) against the
[recorded .NET examples](../../docs/study-designer-references.md). [The worker](src/precision.worker.ts)
calls that calculation. An edit stops the previous worker and discards any reply already on its way.
The graph tests check the [file format][files] and all 32 choices in the shared tutoring study.
Changing only the planned size reuses the previous size searches.

The [analysis worker](src/analysis.worker.ts) runs again when the question or assumptions change.
Moving or renaming a variable keeps the results.

To repeat just the checks of the built pages, install the browsers as above, then run these commands.

```shell
pnpm build
pnpm exec vitest run --project static
```

[Playwright](test/app.browser.ts) opens each workflow in a fresh browser context. The
[test host](test/static-host.ts) serves only the built HTML, scripts and CSS on the local machine.
It rejects query strings and accepts only GET requests for the page routes and assets. The page
and workers run with `connect-src 'none'`. The test host adds a listener to each worker script
to report blocked connections without logging the requested URL. A test in each browser checks
that a worker that catches a blocked fetch still fails the privacy check. The tests also check
for unexpected requests, page errors and data left in cookies, local storage or IndexedDB.
Navigation keeps edits in memory. Reloading starts over. Copying a report and saving a graph
are explicit ways to take data out of the page.

The tests compile each distinct TypeScript example with the ES2024 libraries and run it with
Node.js. They compare the results with the page, including the full graph report. They also run
the compiled simulation example in each browser to compare all the rates and intervals in that
engine. React and TanStack are dependencies of the sample alone.

## Comparison with .NET

The [planner tests](test/shared-plans.test.ts) use the same cases as the [.NET sample][original].
The [manifest](../../test-data/axiotypic-dotnet/source.json) records the revision. The browser tests
run without a .NET checkout.

| Study | Result in .NET and TypeScript |
| --- | --- |
| Two groups, 5-point gain, 80% target | 64 per group for power and 148 for assurance |
| Same study, 98% assurance | Out of reach because only 95.2% of the plausible effects are gains |
| Tutoring, adjusting for prior grade and exam version | 132 people for 80% power and 230 for 80% assurance |
| Tutoring, adjusting for prior grade alone | 178 people for 80% power |
| Tutoring, no adjustment | Estimate 0.36 for a true effect of 0.20. No recommended size. |

The [graph file](test/tutoring.dotnet.json) comes from
`GraphFile.Write(CausalInputs.Example with { People = 184, TargetPercent = 89.5 })`.
Each browser imports it, changes the number of people to 210 and saves it again. The test compares
every JSON field and checks that the graph recommends 172 people for 89.5% power.

The [shared simulation tests](test/shared-simulation.test.ts) check the generated scores, the model's
log density and its gradient, and the counts and intervals for each goal. The two implementations
use different random numbers for fitting. JavaScript engines can also take different sampling steps.
Repeating a seed in the same browser must reproduce the table. For larger runs, the
[reference checks](../../docs/study-designer-references.md#simulations) compare all six rates with .NET
within four standard errors.

The [default 1,800 fits](test/benchmark/README.md#full-planner-run) took 7.09 seconds in Chromium,
120.32 seconds in Firefox and 7.85 seconds in WebKit. These measurements include time waiting for
CPU on a busy machine.

## Fit one study in a browser worker

In the browser app, call [fitStudy](src/fit-study.ts) with observations, prior settings and an unsigned
64-bit analysis seed. For one group or paired changes, supply scores in `changed` and set `usual`
to `null`. For two groups, supply arrays of the same length. Each group needs at least two finite
scores with no missing entries. The simulated gain stays with the caller.

```ts
import { fitStudy } from './src/fit-study.ts'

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

Under **Analysis**, choose **Posterior probability**. Select **Try a 5-point gain** and **Run simulation**.
For the two-group example, the page runs 200 studies at each of 50, 70 and 90 people per group
for each of three assumptions. The gain is zero, exactly 5 points or a draw from a normal
distribution with mean 5 and standard deviation 3. That makes 1,800 studies. Clear **The gain
is uncertain** to omit the third assumption. For paired changes, enter sizes in pairs.

The prior describes what the analysis assumes about the gain before seeing a study's data. It
starts at a mean of 0 and a standard deviation of 5 points. Each analysis combines this prior
with the simulated scores. It claims a gain if the probability of a positive gain exceeds
0.975. It counts a 95% interval as narrow if the interval spans at most 7 points. You can change
both rules. The target line helps compare rates and does not affect either rule.

Enter up to six distinct sizes from 2 to 1,000 and 20 to 10,000 studies per assumption. The page
runs sizes in order and shows the latest completed size above the chart. **Stop** keeps completed
sizes. An edit or leaving the page stops the workers and clears the results. **Copy report** includes
the settings, rates, 95% intervals and the number of studies without an answer. **Show code** uses
the same TypeScript functions to run the requested sizes in sequence with Node.js.

The [timing results](test/benchmark/README.md#full-planner-run) compare all 1,800 fits with the trial.
To run the [simulation](src/simulation.ts) from browser code, use the following settings.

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
The form accepts seeds from 0 to 2,147,483,647, as in the Windows app. Code calling `simulate`
can use any unsigned 64-bit seed. Pass a `bigint` such as `9007199254740993n` for values above
`Number.MAX_SAFE_INTEGER`. When reading a seed from JSON, keep it as text until calling `BigInt`.
The runner uses up to four workers. To set the count, pass an integer from 1 to 4 in `workers`.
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

[original]: https://github.com/axiotypic/axiotypic-dotnet/tree/e923727896116c6e43b74b4d6d6a0b285a4eac09d7d692ed324fbe9df3081a08/samples/StudyDesigner
[causal]: ../../packages/causal/README.md
[files]: https://github.com/axiotypic/axiotypic-dotnet/blob/e923727896116c6e43b74b4d6d6a0b285a4eac09d7d692ed324fbe9df3081a08/samples/StudyDesigner/src/StudyDesigner.Core/Causal/GraphFile.cs

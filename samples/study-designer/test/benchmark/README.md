# Fitting the Study Designer models in a browser

The [study worker](../../src/fit.worker.ts) fits a single set of observations, checks the draws
and reports the probability of a positive gain and the width of its central 95% interval.
The benchmark exercises both models and counts fits without an answer separately.

## Repeat the measurement

Use `node samples/study-designer/test/benchmark/run.ts --full` to time 1,800 fits directly
with four workers in each browser. The [repeat measurements and independent calculation](verification.md)
show why the original trial projections depend on the machine and its load.

From the repository root with Node.js 26 and the repository's version of pnpm, run the following commands.

```shell
pnpm install --frozen-lockfile
pnpm build
pnpm exec playwright install --only-shell chromium firefox webkit
node samples/study-designer/test/benchmark/run.ts
```

[The runner](run.ts) prints one JSON line for the machine and one per browser, model and worker count.
Redirect the output to a file to keep all three timings, individual input delays and the reference
comparisons. It exits with an error for a failed comparison, missed input or late result after cancellation.
Timing varies with other work on the machine. The tests in CI check the calculations without a speed limit.

Vite bundles the worker from the sample. Playwright opens a fresh headless browser for each
configuration and gives the page the worker script. Only the browser fits the models. Each
worker takes one study at a time. Each job carries its own analysis seed, so worker assignment
does not affect the random stream.

## What the worker checks

The [models](../../src/bayesian/model.ts) follow [PosteriorSimulation][simulation]. A change in one group has mean
`gain`. In two equal groups, the means are `center - gain / 2` and `center + gain / 2`. Scores follow
normal distributions with a common unknown standard deviation. The job carries the scores and prior settings.
It carries no information about the true gain. In these tests, the prior for gain is normal with
mean 0 and standard deviation 5. The half-normal prior for noise and the zero-mean normal prior for
the midpoint both use twice the planned standard deviation, here 20 points.

The [No-U-Turn Sampler](../../src/bayesian/sampler.ts) runs four chains in sequence per fit.
Each starts at independent uniform coordinates between -2 and 2. It tunes its step size and
diagonal mass over 500 warmup steps and keeps 1,000 draws. The [.NET settings][settings] use
a target acceptance of 0.9, a maximum depth of 10 and a maximum energy increase of 1,000.
[Separate streams](../../src/bayesian/random.ts) use the full 64-bit analysis seed and chain
index. TypeScript uses `xoshiro128**` and .NET uses Philox, so compare samples statistically.

The [checks](../../src/bayesian/diagnostics.ts) apply the [.NET limits][checks] after warmup.

- No chain can have a divergence or reach the depth limit. In each chain, the sum of squared
  changes in energy divided by the sum of squared deviations from its mean must reach 0.3.
- For gain, noise and the midpoint when present, split each chain in half and compare ranks
  across halves. The larger R-hat for the ranks and for distances from the median must be at
  most 1.01. This checks agreement in both location and spread.
- Correlation between draws can reduce the information they provide. Each parameter needs at
  least 400 effective draws both for the bulk of the distribution and for the tails. The tail
  check uses the smaller available estimate for the lowest and highest 5% of draws.

If a required check fails or has no estimate, the worker returns a null answer. The runner
counts these in `profile.withoutAnswer`. All attempts count toward the elapsed time.
Unexpected errors stop the run. For sound fits, the worker counts the share of gains strictly
above zero and subtracts the 2.5th percentile from the 97.5th.

## Measured times

All 4,860 timed fits passed the checks. The browser handled all test keystrokes and no canceled
worker returned a late result. Four workers completed the batches fastest in all six cases.

**Timing caveat.** The machine was under heavy CPU load during the run. In particular, the
one-minute load average exceeded 400 during the Firefox batches. These timings include time
waiting for CPU. Repeat the benchmark on an idle machine before comparing engines or setting
a time budget for the planner.

The run used an Apple M3 Max with 16 CPU cores and 48 GiB of memory on macOS 27.3.1.
Node.js 26.15.1 and Playwright 1.66.1 drove Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2.

Start measures one worker from creation to its ready message. The first fit uses that worker with
70 observations per group and a true gain of 5. The last three columns show the median of three
90-fit batches after the reference checks. Each batch uses ten different data sets for each combination
of size (50, 70 or 90 per group) and true gain (0, 5 or a normal draw with mean 5 and standard
deviation 3). The score standard deviation is 10. Each run repeats the same batch. Times include
dispatching observations and receiving summaries. They exclude generating data, launching the browser
and building the script.

| Engine | Model | Start (ms) | First fit (ms) | 90 fits, 1 worker (ms) | 2 workers (ms) | 4 workers (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium | Changes | 15.5 | 40.9 | 982.5 | 481.7 | 250.6 |
| Chromium | Two groups | 11.8 | 38.5 | 1356.0 | 680.6 | 357.4 |
| Firefox | Changes | 21.0 | 379.0 | 37236.0 | 16195.0 | 7438.0 |
| Firefox | Two groups | 100.0 | 458.0 | 33465.0 | 13253.0 | 5954.0 |
| WebKit | Changes | 19.0 | 114.0 | 1059.0 | 514.0 | 265.0 |
| WebKit | Two groups | 2.0 | 98.0 | 1458.0 | 748.0 | 379.0 |

### Where the time goes

These are means per fit across the three batches with one worker. A leapfrog step updates the sampler's
position and momentum using the gradient of the log density. Steps count those updates during warmup
and retained draws, excluding the initial step size searches. Summary includes the rank checks and interval calculation.
The worker calculates the energy ratio at the end of each chain.

| Engine | Model | Steps | Warmup (ms) | Draws (ms) | Summary (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | Changes | 32,658 | 3.00 | 3.63 | 4.20 |
| Chromium | Two groups | 47,241 | 4.48 | 4.29 | 6.23 |
| Firefox | Changes | 32,691 | 103.27 | 139.96 | 93.31 |
| Firefox | Two groups | 47,321 | 124.31 | 98.41 | 97.81 |
| WebKit | Changes | 32,665 | 3.20 | 4.37 | 3.74 |
| WebKit | Two groups | 47,254 | 5.43 | 5.09 | 5.27 |

The worker summarizes each group once using its count, mean and sum of squared deviations.
This gives the same normal likelihood without scanning the scores at every step. [The tests](../benchmark.test.ts)
check the result and its derivatives against a sum over individual scores.

### Memory, input and cancellation

With four workers busy, Playwright typed 24 characters 25 ms apart and pressed Escape. Input delay
runs from the input event timestamp to the next animation frame callback. Stop measures Escape to the
return of all calls to `terminate()`. Ready measures Escape to a fresh worker's first message.
A zero means the time was below clock resolution. These measurements exclude physical keyboard
and display latency. They do not measure when the operating system recovers memory.

| Engine | Model | Idle / busy (MiB) | Slowest input (ms) | Stop (ms) | Ready (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | Changes | 231 / 352 | 14.5 | 0.1 | 11.6 |
| Chromium | Two groups | 165 / 351 | 15.4 | 0.3 | 11.9 |
| Firefox | Changes | 988 / 1143 | 98.0 | 0.0 | 11.0 |
| Firefox | Two groups | 932 / 1049 | 3.0 | 1.0 | 101.0 |
| WebKit | Changes | Unavailable | 12.0 | 1.0 | 2.0 |
| WebKit | Two groups | Unavailable | 15.0 | 0.0 | 3.0 |

The runner sums resident memory from `ps` for the browser process and its children before starting
workers and during a separate continuous load after the batches. These snapshots include the browser
and can count shared pages more than once. WebKit on macOS uses processes outside that tree.
Retained parameter draws occupy 64,000 bytes for one group and 96,000 bytes for two. Each chain
also uses 8,000 bytes for energies. The worker allocates scratch space for trajectories and ranks.
The benchmark records neither peak heap size nor individual allocation costs.

## Projected time for 1,800 fits

The default uses 200 studies for each of three sizes and three assumptions about the gain.
Each entry multiplies the median 90-fit time by 20. The estimate includes the checks.
It excludes worker startup, simulation of scores and the calculation of rates across studies.

| Engine | Model | 1 worker (s) | 2 workers (s) | 4 workers (s) |
| --- | --- | ---: | ---: | ---: |
| Chromium | Changes | 19.65 | 9.63 | 5.01 |
| Chromium | Two groups | 27.12 | 13.61 | 7.15 |
| Firefox | Changes | 744.72 | 323.90 | 148.76 |
| Firefox | Two groups | 669.30 | 265.06 | 119.08 |
| WebKit | Changes | 21.18 | 10.28 | 5.30 |
| WebKit | Two groups | 29.16 | 14.96 | 7.58 |

Use one fit per worker at a time. Assign the next study to the first free worker and keep the seed
with the study. On machines with fewer cores, start with `max(1, min(4, hardwareConcurrency - 1))`
and check input latency again. Smaller devices and background tabs remain unmeasured.

## Comparison with .NET

Each cell gives the mean probability of a positive gain and the mean 95% interval width in points.
The one-worker runs and .NET used the same 70 observations per group for each case, with analysis
seeds 1702 through 1709. The same seed can give different draws across implementations.

| Model | Gain | .NET | Chromium | Firefox | WebKit |
| --- | --- | ---: | ---: | ---: | ---: |
| Changes | 5 | 0.9995 / 5.256 | 0.9998 / 5.277 | 0.9997 / 5.285 | 0.9998 / 5.277 |
| Changes | 0 | 0.5976 / 5.328 | 0.5989 / 5.309 | 0.5998 / 5.302 | 0.5987 / 5.308 |
| Two groups | 5 | 0.9830 / 6.542 | 0.9835 / 6.577 | 0.9838 / 6.564 | 0.9835 / 6.583 |
| Two groups | 0 | 0.3063 / 6.536 | 0.3097 / 6.529 | 0.3110 / 6.544 | 0.3076 / 6.579 |

The [comparison](reference.ts) allows 0.04 absolute difference in mean probability and 5% relative
difference in mean width. All eight fits per case must pass the sampling checks.
Across all engines and worker counts, the largest differences from .NET were 0.004625 in mean
probability and less than 0.67% in mean width.
The [diagnostic tests](../diagnostics.test.ts) also compare fixed chains with ties, unequal
spreads or drift against .NET. For a separate failure case with observations 0 and 1 and
seed 1702, both samplers reported divergences and withheld an answer.

To reproduce the reference means, use .NET 11 and a sibling checkout of [axiotypic-dotnet][source]
at the linked commit. The [reference program](Reference.cs) prints the rows for gain 5 first, then
gain 0, with changes before two groups for each gain.

```shell
bench=samples/study-designer/test/benchmark
project=$(mktemp -d)/Comparison
dotnet new console -o "$project" --framework net11.0
cp "$bench/Reference.cs" "$project/Program.cs"
dotnet add "$project" reference ../axiotypic-dotnet/bayesian/src/Axiotypic.Statistics.Bayesian/Axiotypic.Statistics.Bayesian.csproj
node "$bench/run.ts" --scores | dotnet run --project "$project" -c Release
dotnet run --project "$project" -c Release -- --diagnostics
```

## Full planner run

On the same machine, the built [planner](../../README.md#simulate-a-set-of-study-sizes) ran
1,800 fits in each headless browser. The timer started with the click on **Run simulation** and
stopped when the page reported completion. This includes starting four workers, generating observations,
checking the fits and updating the page. The browser could load only local assets.

The run used a gain of 5, a standard deviation of 3 for plausible gains and 10 for scores, and
seed 1702. With 50, 70 and 90 people per group, each size has 200 studies with zero gain,
200 with a gain of 5 and 200 with a gain drawn from the plausible gains.

| Browser | Trial projection (s) | With fit checks, projected (s) | Planner, measured (s) | Without an answer |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 3.78 | 7.15 | 7.09 | 0 |
| Firefox | 6.20 | 119.08 | 120.32 | 0 |
| WebKit | 4.26 | 7.58 | 7.85 | 0 |

The projections multiply the four-worker median for 90 two-group fits by 20. The
[original trial][trial] omitted some of the checks described above. The second projection
uses the complete worker measurements above. The planner times are single runs under
heavy CPU load. At the start of the three runs, the one-minute load averages ranged from 251
to 292. The timings include time waiting for CPU, so they cannot isolate the cost of the
checks or predict performance on an idle machine.

[trial]: https://github.com/axiotypic/axiotypic-typescript/blob/9040c56b07bec4dd924af3a19cd5457b461310211ba33b97425d8ef9f15c78ec/samples/study-designer/test/benchmark/README.md

[source]: https://github.com/axiotypic/axiotypic-dotnet/tree/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057
[simulation]: https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/samples/StudyDesigner/src/StudyDesigner.Core/Simulation/PosteriorSimulation.cs
[settings]: https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian/src/Axiotypic.Statistics.Bayesian/NutsOptions.cs
[checks]: https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian/src/Axiotypic.Statistics.Bayesian/SamplingCheckOptions.cs

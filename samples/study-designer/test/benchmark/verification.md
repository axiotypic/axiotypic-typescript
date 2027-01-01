# Checking the browser trial

The original 90-fit batches underestimated the time for 1,800 fits on a busy machine.
Firefox took about 17 seconds in both models. The [original estimates](https://github.com/axiotypic/axiotypic-typescript/blob/9040c56b07bec4dd924af3a19cd5457b461310211ba33b97425d8ef9f15c78ec/samples/study-designer/test/benchmark/README.md#projected-time-for-1800-fits)
were 4.36 and 6.20 seconds. These figures cover the trial sampler alone. They exclude the
planner, the time to generate observations and the full checks on each fit.

## Time 1,800 distinct fits

After [installing the browsers](README.md#repeat-the-measurement), run the benchmark at the repository root.

```shell
node samples/study-designer/test/benchmark/run.ts --full
```

The runner measures batches of 90 fits with one, two and four workers. With four workers,
it then sends 200 different studies for each combination of three sizes and three assumptions about
the gain. The same workers handle all 1,800 studies. The timer runs from dispatch of the first study
to receipt of the last result. The JSON gives the original calculation in `projectedSeconds` and the
measured time in `full.elapsedMs`.

| Engine | Model | Original projection (s) | Repeat projection (s) | Measured (s) |
| --- | --- | ---: | ---: | ---: |
| Chromium | Changes | 2.77 | 3.20 | 2.99 |
| Chromium | Two groups | 3.78 | 4.36 | 4.20 |
| Firefox | Changes | 4.36 | 19.36 | 17.48 |
| Firefox | Two groups | 6.20 | 17.20 | 17.27 |
| WebKit | Changes | 2.88 | 3.52 | 3.35 |
| WebKit | Two groups | 4.26 | 4.84 | 4.73 |

Each projection uses 20 times the median of three 90-fit batches. Each measured time comes from
one run on the same 16-core M3 Max with the [same browser versions](README.md#measured-times).
The one-minute system load average ranged from 113 to 158 at the start of the six runs.
The measurements include time waiting for the CPU. They cannot separate browser costs from other work.
All 10,800 fits returned a result. No retained draw diverged or reached the depth limit.
All 432 test keystrokes arrived and no worker returned a result after cancellation.

## Check the results without random draws

The [test](../benchmark.test.ts) compares both the TypeScript and [.NET fits](README.md#comparison-with-net)
with a [numerical calculation](integrate.ts) that uses neither sampler. It uses the same four sets
of 70 observations per group. For a given noise level, the difference between two equal groups' means
is independent of their midpoint. Averaging over the prior for the center adds its variance of 400
to the variance of the midpoint. This leaves only the gain and noise level to consider.

The calculation sums probability weights for gains between -20 and 20 and noise levels between
0 and 40. Halving the steps from 0.04 to 0.02 for gain and 0.2 to 0.1 for noise changed each
probability by less than 0.00001 and each interval width by less than 0.001 points.
These bounds and grid sizes apply to the four reference studies only.

Each cell gives the probability of a positive gain and the width of its central 95% interval in points.
The sampler columns average eight fits per study with seeds 1702 through 1709. The browsers used four workers.

| Model | Gain | Numerical calculation | .NET | Chromium | Firefox | WebKit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Changes | 5 | 0.9998 / 5.328 | 0.9995 / 5.256 | 0.9998 / 5.333 | 0.9998 / 5.339 | 0.9998 / 5.333 |
| Two groups | 5 | 0.9844 / 6.555 | 0.9830 / 6.542 | 0.9847 / 6.547 | 0.9848 / 6.514 | 0.9844 / 6.542 |
| Changes | 0 | 0.5948 / 5.319 | 0.5976 / 5.328 | 0.5948 / 5.308 | 0.5945 / 5.312 | 0.5944 / 5.324 |
| Two groups | 0 | 0.3096 / 6.551 | 0.3063 / 6.536 | 0.3155 / 6.527 | 0.3094 / 6.534 | 0.3088 / 6.551 |

All 32 fits from the [pinned .NET revision](https://github.com/axiotypic/axiotypic-dotnet/tree/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian)
passed its sampling checks. The four means for each quantity matched the recorded values to the
precision shown in [the reference data](reference.ts). Across all three worker counts, the largest
browser difference from .NET was 0.92 percentage points for probability and 1.58% for width.

## What matches the .NET sampler

The [trial code](https://github.com/axiotypic/axiotypic-typescript/blob/9040c56b07bec4dd924af3a19cd5457b461310211ba33b97425d8ef9f15c78ec/samples/study-designer/test/benchmark/trial.ts)
and .NET both used four chains, 500 warmup steps, 1,000 retained draws per chain and a target
acceptance of 0.9. The [warmup rules](https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian/src/Axiotypic.Statistics.Bayesian/Sampling/NutsWarmup.cs)
restart step size tuning after [updates to the mass](https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian/src/Axiotypic.Statistics.Bayesian/Sampling/MassAdaptation.cs)
at steps 100, 150, 250 and 450. Both implementations use the same
[turn and selection rules](https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian/src/Axiotypic.Statistics.Bayesian/Sampling/NutsTrajectory.cs).
A turn inside a new section of the path discards that section. A turn across the whole path stops
further growth and keeps the completed step eligible for selection.

The trial limits the initial step size search to 60 attempts. .NET continues until it finds a step
or exhausts the numeric range. The two samplers also use different starting points and random streams.
The trial omits the .NET checks on chain agreement, effective sample size and energy.
Agreement on these four cases does not establish that every fit is reliable or that the draws match
across engines.

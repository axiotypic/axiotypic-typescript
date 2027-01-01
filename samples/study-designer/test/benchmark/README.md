# Fitting the Study Designer models in a browser

**Start with up to four workers.** On this Mac, four workers took 139 to 310 ms for 90 fits.
That puts 1,800 fits at about 2.8 to 6.2 seconds before the remaining fit checks. The browser
handled every test keystroke. These figures cover a trial of the sampler. The [full fit][fit]
still needs checks before the planner can use the results.

## Repeat the measurement

Use `node samples/study-designer/test/benchmark/run.ts --full` to time 1,800 fits directly
with four workers in each browser. The [repeat measurements and independent calculation](verification.md)
show why the original trial projections depend on the machine and its load.

From the repository root with Node.js 26 and the repository's version of pnpm, run the following commands.

```shell
pnpm install --frozen-lockfile
pnpm exec playwright install --only-shell chromium firefox webkit
node samples/study-designer/test/benchmark/run.ts
```

[The runner](run.ts) prints one JSON line for the machine and one per browser, model and worker count.
Redirect the output to a file to keep all three timings, individual input delays and the reference
comparisons. It exits with an error for a failed comparison, missed input or late result after cancellation.
Timing varies with other work on the machine. The tests in CI check the calculations without a speed limit.

Vite builds a standalone [worker](fit.worker.ts). Playwright opens a fresh headless browser for each
configuration and gives the page the worker script. Only the browser fits the models. The benchmark
runs outside the sample build. To retest the finished sampler, replace the trial call in the worker,
keep the same jobs, and report failed checks separately from completed fits.

## What the trial measures

The [models](model.ts) follow [PosteriorSimulation][simulation]. A change in one group has mean
`gain`. In two equal groups, the means are `center - gain / 2` and `center + gain / 2`. Scores follow
normal distributions with a common unknown standard deviation. The gain has a normal prior with
mean 0 and standard deviation 5. Noise has a half-normal prior with scale 20. The center has a
normal prior with mean 0 and standard deviation 20. Each job supplies only observations and a fit seed.

The [No-U-Turn Sampler trial](trial.ts) runs four chains in sequence per fit. Each chain tunes
its step size and diagonal mass over 500 warmup steps and keeps 1,000 draws. It uses the [.NET settings][settings]
of 0.9 target acceptance, maximum depth 10 and maximum energy increase 1,000. It counts divergences
and depth hits after warmup. It sorts the 4,000 gains to find the share above zero and the width
between the 2.5th and 97.5th percentiles.

This trial uses its own random streams and starting positions. It omits the [.NET checks][checks]
for agreement between chains, effective sample sizes and energy. It also omits the full simulation's
failure handling and rate calculations. **Do not use these trial estimates to decide whether a study
supports a claim.**

## Measured times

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
| Chromium | Changes | 2.7 | 11.7 | 542.6 | 266.4 | 138.6 |
| Chromium | Two groups | 2.3 | 16.1 | 685.0 | 360.9 | 188.9 |
| Firefox | Changes | 5.0 | 14.0 | 814.0 | 418.0 | 218.0 |
| Firefox | Two groups | 5.0 | 17.0 | 1185.0 | 603.0 | 310.0 |
| WebKit | Changes | 1.0 | 12.0 | 539.0 | 279.0 | 144.0 |
| WebKit | Two groups | 2.0 | 17.0 | 809.0 | 395.0 | 213.0 |

### Where the time goes

These are means per fit across the three batches with one worker. A leapfrog step updates the sampler's
position and momentum using the gradient of the log density. Steps count those updates during warmup
and retained draws, excluding the initial step size searches. Summary covers sorting and reporting.

| Engine | Model | Steps | Warmup (ms) | Draws (ms) | Summary (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | Changes | 33,417 | 2.63 | 3.08 | 0.21 |
| Chromium | Two groups | 48,770 | 3.94 | 3.47 | 0.21 |
| Firefox | Changes | 33,418 | 3.81 | 5.03 | 0.16 |
| Firefox | Two groups | 48,877 | 6.97 | 5.98 | 0.13 |
| WebKit | Changes | 33,425 | 2.49 | 3.10 | 0.19 |
| WebKit | Two groups | 48,756 | 4.77 | 3.90 | 0.22 |

The two-group model took about 46% more steps. Warmup and drawing took most of the time in both
models. The worker summarizes each group once using its count, mean and sum of squared deviations.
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
| Chromium | Changes | 230 / 303 | 15.8 | 0.1 | 2.4 |
| Chromium | Two groups | 231 / 304 | 16.1 | 0.1 | 2.0 |
| Firefox | Changes | 937 / 1085 | 2.0 | 0.0 | 6.0 |
| Firefox | Two groups | 941 / 1096 | 1.0 | 1.0 | 5.0 |
| WebKit | Changes | Unavailable | 16.0 | 0.0 | 2.0 |
| WebKit | Two groups | Unavailable | 16.0 | 1.0 | 2.0 |

The runner sums resident memory from `ps` for the browser process and its children before starting
workers and during a separate continuous load after the batches. These snapshots include the browser
and can count shared pages more than once. WebKit on macOS uses processes outside that tree.
Each fit holds 32,000 bytes of gains. Each leapfrog step also creates short-lived arrays and objects.
The benchmark records neither peak heap size nor individual allocation costs.

## Projected time for 1,800 fits

The default uses 200 studies for each of three sizes and three assumptions about the gain.
Each entry multiplies the median 90-fit time by 20. These are throughput estimates for the trial.
They exclude startup and the remaining diagnostics.

| Engine | Model | 1 worker (s) | 2 workers (s) | 4 workers (s) |
| --- | --- | ---: | ---: | ---: |
| Chromium | Changes | 10.85 | 5.33 | 2.77 |
| Chromium | Two groups | 13.70 | 7.22 | 3.78 |
| Firefox | Changes | 16.28 | 8.36 | 4.36 |
| Firefox | Two groups | 23.70 | 12.06 | 6.20 |
| WebKit | Changes | 10.78 | 5.58 | 2.88 |
| WebKit | Two groups | 16.18 | 7.90 | 4.26 |

Use one fit per worker at a time. Assign the next study to the first free worker and keep the seed
with the study. On machines with fewer cores, start with `max(1, min(4, hardwareConcurrency - 1))`
and check input latency again. Smaller devices and background tabs remain unmeasured.

Keep the group summaries and reuse scratch arrays for trajectory states. Keep all quantities needed
for diagnostics in the worker and return summaries only. Recheck against .NET after each change.
Retain the chain lengths and all fit checks, even if the full simulation takes longer.

## Comparison with .NET

Each cell gives the mean probability of a positive gain and the mean 95% interval width in points.
The one-worker runs and .NET used the same 70 observations per group for each case, with analysis
seeds 1702 through 1709. The same seed can give different draws across implementations.

| Model | Gain | .NET | Chromium | Firefox | WebKit |
| --- | --- | ---: | ---: | ---: | ---: |
| Changes | 5 | 0.9995 / 5.256 | 0.9998 / 5.333 | 0.9998 / 5.339 | 0.9998 / 5.333 |
| Changes | 0 | 0.5976 / 5.328 | 0.5948 / 5.308 | 0.5945 / 5.312 | 0.5944 / 5.324 |
| Two groups | 5 | 0.9830 / 6.542 | 0.9847 / 6.547 | 0.9848 / 6.514 | 0.9844 / 6.542 |
| Two groups | 0 | 0.3063 / 6.536 | 0.3155 / 6.527 | 0.3094 / 6.534 | 0.3088 / 6.551 |

The [comparison](reference.ts) allows 0.04 absolute difference in mean probability and 5% relative
difference in mean width, with no retained divergence or depth hit in the reference runs.
These are trial tolerances for variation between short runs. The largest observed differences across
all worker counts were under one percentage point and 2% of width. All 32 .NET fits passed their checks.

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
```

[fit]: https://github.com/axiotypic/axiotypic-typescript/issues/33
[source]: https://github.com/axiotypic/axiotypic-dotnet/tree/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057
[simulation]: https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/samples/StudyDesigner/src/StudyDesigner.Core/Simulation/PosteriorSimulation.cs
[settings]: https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian/src/Axiotypic.Statistics.Bayesian/NutsOptions.cs
[checks]: https://github.com/axiotypic/axiotypic-dotnet/blob/f76d9050f6184514cd3bb0029ad331c074b0e738834f04e0b3e74233352c2057/bayesian/src/Axiotypic.Statistics.Bayesian/SamplingCheckOptions.cs

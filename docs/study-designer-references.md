# Study Designer reference cases

Use the [shared inputs](../test-data/axiotypic-dotnet/source.json) and the
[recorded results](../test-data/recorded/study-designer.json) to test the TypeScript port. The .NET repository
supplies the first set. The second records calls to Axiotypic.Statistics and Axiotypic.Causal 0.27.0.
The [recorder](../eng/test-data/record-study-designer.cs) runs separately from the tests.

To reproduce both sets from the repository root, use the commit in `source.json` and the .NET 11 SDK.

```shell
commit=$(node -p "require('./test-data/axiotypic-dotnet/source.json').commit")
pnpm test-data ../axiotypic-dotnet "$commit"
pnpm test-data:study-designer
pnpm exec vitest run --project node eng/test/study-designer.test.ts samples/study-designer/test/shared-plans.test.ts
```

The [tests](../eng/test/study-designer.test.ts) check the data against existing distributions and relationships
between the cases. The tests for each new API should compare its results with these files directly.

## Distributions and plans

- `noncentral_t.json` gives densities, probabilities, moments and cases where only the log density fits in a number.
  Use the [per-point error limits][noncentral] for the 27 distributions. A fixed absolute tolerance could accept
  zero for a small tail. At zero, the sign depends only on the normal numerator. The data check allows a relative
  error of `1e-12` for either tail there.
- In `plans`, size counts people for one group, pairs for paired changes and people **per group** for two groups.
  Compare power, assurance, critical magnitude, detectable effect, wrong-sign rate and exaggeration within
  `1e-9` in absolute value. Check power again with a 20% larger standard deviation. Use `1e-12` for the standard
  error, ceiling and share of gains below zero. Check both tails for two-sided power.
  For assurance, use only the gain tail at half the level. The recorder calculates the two-sided power directly.
- Compare design, direction, degrees of freedom, sizes and statuses exactly. For `Found`, `previous` must fall
  below the target and `probability` must reach it. For `LargestSizeTooSmall` the search stopped at its limit.
  For `OutOfReach` the target is at or above the ceiling. Both have a null size and report the probability
  at the search limit.

In the [two-group example][plans], a gain of 5 with score standard deviation 10 and a one-sided level of 0.025
needs 64 per group for 80% power. With a normal gain of mean 5 and standard deviation 3, 80% assurance needs
148 per group. The ceiling is about 95.22%, so no size reaches 98% assurance.

## Graphs and regression

The [graph references][graphs] cover 41 graphs and 25 DAGitty texts. In `graphs.json`, compare sets by membership.
An empty list means no set works. A list containing an empty set allows no adjustment. In `dagitty.json`, 11 texts
have line and column zero. For the other 14, match the two error coordinates exactly. Preserve the original text.

The five-variable graph called `tutoring` in `graphs.json` differs from the [sample's seven-variable graph][choices].
The recording uses DAGitty text for the latter. Compare each of its 32 choices by adjusted names. Match validity
and fault codes exactly. The four valid choices include prior grade, exclude practice and survey reply, and can
include exam version, distance or both. In the sample, no adjustment estimates 0.36 instead of 0.20 and gets no
recommended size.

In [the shared graph cases][share-graphs], the [regression test][regression] assumes normal variables.
If there are `n` people and `k` adjustment variables, divide the spread by the square root of a
chi-squared variable with `n - k - 1` degrees of freedom to get the standard error for one study.
Average power over this variation. The reported standard error is the square root of the mean
squared standard error. Using that single value to calculate power can change the recommended size.

Compare estimated effects and spread factors within `1e-12` and power and assurance within `1e-9`.
With prior grade and exam version, 80% power needs 132 people and 80% assurance needs 230.
Prior grade alone needs 178 for power. Check the size just below each target.

## Simulations

The `simulations` rows stop before fitting. Compare the replicate index and the decimal text of each 64-bit seed
exactly. Use an absolute tolerance of `1e-12` for the true gain and scores. The same seed, size and replicate
give the same first random errors in both designs.

The [shared simulation cases][share-simulation] include six seeds, six model evaluations and six
sets of outcomes. Read the decimal seed strings directly as `bigint`. Converting them to JavaScript
numbers first can lose digits. Match the analysis seeds exactly and the true gains and scores within
`1e-12`. The model tests include all normal density constants, the factor of two for positive noise
and the change of variables from noise to log noise. For the log density and each component of its
gradient, allow `1e-12` times the larger of 1 and the absolute reference value.

For fixed outcomes, check each count and rate exactly and each Wilson limit within `1e-12`.
A failed sampling check leaves an unanswered study in the denominator. A program error stops the
simulation without reporting counts for that size.

For the [full simulation][simulation], use 70 per group, seed 1703 and 200 studies per assumption. The
[reference run][benchmark] used 2,000 and seed 1702. The scores have standard deviation 10.
For the uncertain case draw gains from a normal distribution with mean 5 and standard deviation 3.
The analysis always uses a normal prior with mean 0 and standard deviation 5 for the gain.
A claim needs probability above 0.975. A narrow 95% interval has
width at most 7. A correct claim also needs a positive true gain.

| True gain | Rate | Reference |
| --- | --- | ---: |
| Zero | Claims | 0.016 |
| Five | Claims | 0.801 |
| Five | Claims with narrow intervals | 0.785 |
| Five | Narrow intervals | 0.974 |
| Uncertain | Correct claims | 0.670 |
| Uncertain | Claims with narrow intervals | 0.653 |

For each reference rate `p`, allow an absolute difference of `4 * sqrt(p * (1 - p) * (1 / 200 + 1 / 2000))`.
This allows four standard errors for the difference between runs. Compare the midpoint of the possible rates
when fits fail. A missing fit with a known nonpositive gain cannot raise the upper bound for correct claims.

## Cases owned by the .NET sample

The manifest includes the [16 plans][share-plans], [graph files][share-files], [graph analyses and plans][share-graphs]
and [simulation cases][share-simulation]. Run `pnpm test-data` as above to copy all four files unchanged.
The [planner tests](../samples/study-designer/test/shared-plans.test.ts) use the tolerances from the files.
The [graph file tests](../samples/study-designer/test/shared-graph-files.test.ts) open [version 1 study JSON][files]
and DAGitty, check the question fields that need attention, then save and reopen the study. They pass invalid
input to the reader as raw text to preserve duplicate keys. They check each rejection reason, the line and column
of DAGitty errors and whether each suggested repair lets the reader open the file.

[noncentral]: https://github.com/axiotypic/axiotypic-dotnet/blob/f3b15824ac9f51049fdee57c57fc55aed99a697f69abec79599bc099a353cfea/numerics/test/Axiotypic.Statistics.Tests/Distributions/NoncentralStudentTReferenceTests.cs
[graphs]: https://github.com/axiotypic/axiotypic-dotnet/blob/f3b15824ac9f51049fdee57c57fc55aed99a697f69abec79599bc099a353cfea/causal/test/Axiotypic.Causal.Tests/ReferenceValues/README.md
[plans]: https://github.com/axiotypic/axiotypic-dotnet/blob/e923727896116c6e43b74b4d6d6a0b285a4eac09d7d692ed324fbe9df3081a08/samples/StudyDesigner/test/StudyDesigner.Core.Tests/StudyPlannerTests.cs
[choices]: https://github.com/axiotypic/axiotypic-dotnet/blob/e923727896116c6e43b74b4d6d6a0b285a4eac09d7d692ed324fbe9df3081a08/samples/StudyDesigner/test/StudyDesigner.Core.Tests/Causal/CausalAnalystTests.cs
[regression]: https://github.com/axiotypic/axiotypic-dotnet/blob/e923727896116c6e43b74b4d6d6a0b285a4eac09d7d692ed324fbe9df3081a08/samples/StudyDesigner/src/StudyDesigner.Core/CoefficientStatistic.cs
[files]: https://github.com/axiotypic/axiotypic-dotnet/blob/e923727896116c6e43b74b4d6d6a0b285a4eac09d7d692ed324fbe9df3081a08/samples/StudyDesigner/test/StudyDesigner.Core.Tests/Causal/GraphFileTests.cs
[simulation]: https://github.com/axiotypic/axiotypic-dotnet/blob/e923727896116c6e43b74b4d6d6a0b285a4eac09d7d692ed324fbe9df3081a08/samples/StudyDesigner/test/StudyDesigner.Core.Tests/Simulation/PosteriorSimulationTests.cs
[benchmark]: https://github.com/axiotypic/axiotypic-dotnet/blob/f3b15824ac9f51049fdee57c57fc55aed99a697f69abec79599bc099a353cfea/bayesian/samples/StudyPlanning/README.md#results
[share-plans]: ../test-data/axiotypic-dotnet/study-designer-plans.json
[share-files]: ../test-data/axiotypic-dotnet/study-designer-files.json
[share-graphs]: ../test-data/axiotypic-dotnet/study-designer-graphs.json
[share-simulation]: ../test-data/axiotypic-dotnet/study-designer-simulation.json

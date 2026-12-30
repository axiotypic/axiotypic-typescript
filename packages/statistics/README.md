# @axiotypic/statistics

Densities, probabilities and quantiles of the normal, Student t, beta and gamma distributions. They are those of
[Axiotypic.Statistics](https://github.com/axiotypic/axiotypic-dotnet), the .NET library, and match it closely. The package
has no dependencies.

```ts
import { BetaDistribution, NormalDistribution, StudentTDistribution } from '@axiotypic/statistics'

const time = new NormalDistribution(50, 10)
time.probabilityBetween(40, 60) // 0.683
time.upperProbability(70) // 0.0228
time.quantile(0.95) // 66.4

// The critical value of a two-sided t-test at 5%, with 10 degrees of freedom
new StudentTDistribution(10).upperQuantile(0.025) // 2.23

// The share of successes after 7 in 10 trials, from a uniform prior
new BetaDistribution(8, 4).getInterval(0.95) // From 0.390 to 0.891
```

## Distributions

| Class | Parameters |
| --- | --- |
| `NormalDistribution` | The mean and the standard deviation, which are 0 and 1 if you give none |
| `StudentTDistribution` | The degrees of freedom, from 0.01 to 1e15, then a location and a scale, which are 0 and 1 if you give none |
| `BetaDistribution` | The two shapes, each from 0.005 to 5e14 |
| `GammaDistribution` | The shape, from 0.005 to 5e14, and the rate, which is 1 over the scale |

Each one has its `mean`, `variance`, `standardDeviation`, `minimum` and `maximum`, and these functions:

| Function | What it gives |
| --- | --- |
| `density`, `logDensity` | The density at a value, or its natural logarithm |
| `cumulativeProbability`, `upperProbability` | The probability of a value at or below another, or above it |
| `logCumulativeProbability`, `logUpperProbability` | The natural logarithm of each probability |
| `probabilityBetween` | The probability of a value between two others |
| `quantile`, `upperQuantile` | The value with a probability at or below it, or above it |
| `getInterval` | The range that holds a value with a probability, with the same probability on each side |

For a small probability above a value, use `upperProbability` and `upperQuantile`. `1 - cumulativeProbability(x)` loses
digits, and can be 0. Where a density or a probability is itself too small for a number, use its logarithm.

An argument that is `NaN` gives `NaN`. A parameter, probability or level that isn't valid throws a `RangeError`. The message
never contains the value.

## Accuracy

The tests compare each distribution with values that mpmath calculated with at least 50 digits, for probabilities from
1e-300, and with results recorded from .NET. They run in Node.js, Chromium, Firefox and WebKit.

In 7,000 random cases, with parameters over the whole of each range, no relative error was larger than this:

| Result | Probability of 1e-10 or more | Probability from 1e-300 |
| --- | --- | --- |
| Probability or density | 3e-14 | 1e-12 |
| Quantile | 3e-13 | 3e-13 |

For the normal distribution, none was larger than 1e-15. A quantile is least accurate where the probability hardly changes
with the value, such as with 0.01 degrees of freedom.

## Size

After minification and gzip, `StudentTDistribution` alone adds 4.2 KB to an app. All four distributions together add
5.8 KB.

## Differences from .NET

- **Logarithms of probabilities.** .NET has none for these distributions.
- **Random values and fitting.** This package has no `Sample` or `FromInterval`.

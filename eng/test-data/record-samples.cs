// Records what .NET gives for summaries of samples and for straight lines, as test data for packages/statistics. Run
// `pnpm test-data:statistics`.
#:package Axiotypic.Statistics@0.26.0
#:property PublishAot=false

using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using Axiotypic.Statistics;

const string Source = "Axiotypic.Statistics 0.26.0";
const string Target = "test-data/recorded/samples.json";
const double NaN = double.NaN;
const double Max = double.MaxValue;
const double Tiny = double.Epsilon;
const double Infinity = double.PositiveInfinity;

// A fixed seed lets us repeat the draws with the same .NET runtime.
var random = new Random(20261230);
double[] Draw(int count, double center, double spread) =>
    [.. Enumerable.Range(0, count).Select(_ => center + (spread * (random.NextDouble() - random.NextDouble())))];
double[] Count(int count, double first = 0, double step = 1) => [.. Enumerable.Range(0, count).Select(i => first + (step * i))];

(string Name, double[] Values)[] samples =
[
    ("one value", [7]),
    ("two values", [1, 2]),
    ("three values", [2, 3, 7]),
    ("equal values", [0.1, 0.1, 0.1, 0.1]),
    ("zeros", [0, 0, 0]),
    ("values in no order", [9, -4, 2.5, 0, 13, -4, 8]),
    ("small counts", [3, 0, 1, 5, 2, 2, 0, 1, 4, 3, 0, 2]),
    ("random values", Draw(64, 100, 15)),
    ("many random values", Draw(500, 0.02, 3)),
    ("close to a large value", Draw(20, 1.7e12, 40)),
    ("values next to each other", [1e15, 1e15 + 0.125, 1e15 + 0.25, 1e15 + 0.5]),
    ("values that cancel", [1e16, 1, -1e16]),
    ("the largest numbers", [Max, Max, Max / 2]),
    ("the largest numbers of both signs", [Max, -Max, Max, 1]),
    ("a variance that is too large", [1e200, 2e200, 4e200]),
    ("a variance that is too small", [1e-200, 2e-200, 4e-200]),
    ("the smallest numbers", [Tiny, 2 * Tiny, 7 * Tiny]),
    ("numbers of every size", [1e-300, 1, 1e300, -1e150]),
    ("a missing value", [1, NaN, 3]),
    ("an infinite value", [1, Infinity, 3, 4]),
    ("both infinities", [1, Infinity, -Infinity, 4]),
    ("a large sum and an infinity", [Max, Max, -Infinity]),
];

(string Name, double[] X, double[] Y)[] lines =
[
    ("two points", [1, 3], [2, 5]),
    ("three points", [1, 2, 3], [3, 5, 10]),
    ("an exact line", Count(6), Count(6, 4, -0.5)),
    ("an exact line with fractions", Count(8, 0.1, 0.1), Count(8, 0.3, 0.7)),
    ("equal values", Count(5), [3, 3, 3, 3, 3]),
    ("no trend", [1, 2, 3, 4], [1, -1, -1, 1]),
    ("uneven times", [0, 1, 2, 7, 30, 31, 90], [12, 14, 13, 18, 25, 22, 41]),
    ("repeated times", [0, 0, 1, 1, 1, 5], [3, 4, 4, 6, 5, 9]),
    ("times in no order", [5, 1, 4, 2, 3], [10, 3, 9, 4, 4]),
    ("a steady rise", Count(30), [.. Draw(30, 0, 4).Select((e, i) => 20 + (0.5 * i) + e)]),
    ("a weak trend", Count(200), [.. Draw(200, 50, 10).Select((e, i) => e + (0.001 * i))]),
    ("almost a line", Count(12), [.. Draw(12, 0, 1e-6).Select((e, i) => 2 + (3 * i) + e)]),
    ("times in milliseconds", Count(10, 1.7e12, 86400000), Draw(10, 80, 9)),
    ("large values close together", Count(8, 1e15, 0.5), Draw(8, -1e9, 1)),
    ("large times and values", [1e200, 2e200, 4e200], [3e250, 5e250, 4e250]),
    ("small times and values", [1e-200, 2e-200, 4e-200], [3e-250, 5e-250, 4e-250]),
    ("the largest numbers", [-Max, 0, Max], [Max, -Max, Max / 2]),
    ("the smallest numbers", [Tiny, 2 * Tiny, 9 * Tiny], [Tiny, 5 * Tiny, 6 * Tiny]),
    ("a slope that is too small", [0, 1e200, 2e200], [1e-200, 2e-200, 4e-200]),
    ("a missing time", [1, NaN, 3], [1, 2, 3]),
    ("a missing value", [1, 2, 3], [1, NaN, 3]),
    ("an infinite value", [1, 2, 3], [1, Infinity, 3]),
    ("equal times and a missing value", [2, 2, 2], [1, NaN, 3]),
];

(string Name, double[] X, double[] Y)[] rejected =
[
    ("no points", [], []),
    ("one point", [1], [2]),
    ("one missing point", [NaN], [NaN]),
    ("more times than values", [1, 2, 3], [1, 2]),
    ("equal times", [2, 2, 2], [1, 2, 3]),
    ("equal times and values", [2, 2], [1, 1]),
];

double[] probabilities = [0, 1e-300, 0.01, 0.07, 0.1, 0.25, 1 / 3.0, 0.5, 0.6, 0.75, 0.9, 0.95, 0.999, 1];
double[] levels = [0.01, 0.5, 0.8, 0.95, 0.999];

var options = new JsonSerializerOptions
{
    NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals,
    PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    TypeInfoResolver = new DefaultJsonTypeInfoResolver(),
};
var json = new StringBuilder().Append(CultureInfo.InvariantCulture, $"{{\n  \"source\": \"{Source}\",\n  \"samples\": [\n");
json.AppendJoin(",\n", samples.Select(sample => $"    {JsonSerializer.Serialize(Summarize(sample.Name, sample.Values), options)}"));
json.Append("\n  ],\n  \"lines\": [\n");
json.AppendJoin(",\n", lines.Select(line => $"    {JsonSerializer.Serialize(Fit(line.Name, line.X, line.Y), options)}"));
json.Append(CultureInfo.InvariantCulture, $"\n  ],\n  \"rejected\": {JsonSerializer.Serialize(rejected.Select(Reject), options)}\n}}\n");
File.WriteAllText(Target, json.ToString());
Console.WriteLine($"Recorded {samples.Length} samples and {lines.Length} lines in {Target}.");

object Summarize(string name, double[] values)
{
    var summary = values.Describe();
    return new
    {
        name,
        values,
        summary = new
        {
            summary.Count,
            summary.Mean,
            Variance = values.Length < 2 ? NaN : values.Variance(),
            summary.StandardDeviation,
            summary.Minimum,
            summary.LowerQuartile,
            summary.Median,
            summary.UpperQuartile,
            summary.Maximum,
        },
        quantiles = probabilities.Select(p => new[] { p, values.Quantile(p) }),
    };
}

object Fit(string name, double[] x, double[] y)
{
    var fit = LinearRegression.Fit<double, double>(x, y);
    return new
    {
        name,
        x,
        y,
        fit = new
        {
            fit.Slope,
            fit.Intercept,
            fit.SlopeStandardError,
            fit.InterceptStandardError,
            fit.ResidualStandardDeviation,
            fit.DegreesOfFreedom,
        },
        correlation = fit.Correlation,
        slopeIntervals = levels.Select(level => new[] { level, fit.GetSlopeConfidenceInterval(level).Lower, fit.GetSlopeConfidenceInterval(level).Upper }),
        interceptIntervals = levels.Select(level => new[] { level, fit.GetInterceptConfidenceInterval(level).Lower, fit.GetInterceptConfidenceInterval(level).Upper }),
    };
}

static object Reject((string Name, double[] X, double[] Y) line)
{
    try
    {
        LinearRegression.Fit<double, double>(line.X, line.Y);
    }
    catch (ArgumentException)
    {
        return new { line.Name, line.X, line.Y };
    }

    throw new InvalidOperationException($".NET accepts {line.Name}.");
}

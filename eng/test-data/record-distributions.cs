// Records what .NET gives for distributions, as test data for packages/statistics. Run `pnpm test-data:statistics`.
#:package Axiotypic.Statistics@0.26.0
#:property PublishAot=false

using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using Axiotypic.Statistics.Distributions;

const string Source = "Axiotypic.Statistics 0.26.0";
const string Target = "test-data/recorded/distributions.json";

// The references in axiotypic-dotnet cover the usual parameters. Most of these are at or near the ends of a range, or where
// the method changes.
string[] names =
[
    "Normal 0 1", "Normal 50 10", "Normal -300000 0.001", "Normal 1e300 1e300", "Normal 0 1e-300",
    "Normal -1e308 1e308", "Normal 0 1e-310",
    "StudentT 0.01 0 1", "StudentT 0.01 0 1e-300", "StudentT 0.7 0 1", "StudentT 1 2 3",
    "StudentT 2 0 1", "StudentT 2 -1e308 1e308", "StudentT 2 0 1e-310", "StudentT 2.5 -7 0.1", "StudentT 9 100 15",
    "StudentT 200 0 1", "StudentT 2500 0 1", "StudentT 1e6 0 1e-9", "StudentT 1e15 0 1", "StudentT 4 0 1e300",
    "Gamma 0.005 1", "Gamma 0.005 1e-9", "Gamma 0.499 2", "Gamma 0.95 1e5", "Gamma 1 0.2", "Gamma 1.001 1", "Gamma 3.99 1",
    "Gamma 4 1", "Gamma 61 0.5", "Gamma 999 1", "Gamma 1000 1", "Gamma 1e8 3", "Gamma 5e14 7", "Gamma 2 1e300",
    "Gamma 1e14 1e305",
    "Beta 0.005 0.005", "Beta 0.005 5e14", "Beta 5e14 0.005", "Beta 0.499 0.51", "Beta 1 1", "Beta 1 3", "Beta 3.99 0.2",
    "Beta 4 60", "Beta 20 1e6", "Beta 990 1010", "Beta 2000 2010", "Beta 1e9 3", "Beta 5e14 5e14",
];

string[] rejected =
[
    "Normal NaN 1", "Normal Infinity 1", "Normal -Infinity 1", "Normal 0 0", "Normal 0 -1", "Normal 0 NaN", "Normal 0 Infinity",
    "StudentT 0.0099 0 1", "StudentT 1.01e15 0 1", "StudentT -1 0 1", "StudentT NaN 0 1", "StudentT Infinity 0 1",
    "StudentT 5 NaN 1", "StudentT 5 Infinity 1", "StudentT 5 0 0", "StudentT 5 0 -1", "StudentT 5 0 NaN", "StudentT 5 0 Infinity",
    "Gamma 0.0049 1", "Gamma 5.01e14 1", "Gamma NaN 1", "Gamma Infinity 1", "Gamma 1 0", "Gamma 1 -1", "Gamma 1 NaN",
    "Gamma 1 Infinity",
    "Beta 0.0049 1", "Beta 5.01e14 1", "Beta NaN 1", "Beta Infinity 1", "Beta 1 0.0049", "Beta 1 5.01e14", "Beta 1 NaN",
    "Beta 1 Infinity",
];

double[] probabilities =
    [0, 1e-300, 1e-100, 1e-30, 1e-15, 1e-6, 0.001, 0.025, 0.1, 0.2499, 0.2501, 0.4, 0.4999999, 0.5, 0.6, 0.9, 0.975, 0.9999, 1, double.NaN];
double[] arguments =
    [double.NegativeInfinity, -1e300, -1e9 - 3, -1, -1e-309, -5e-324, 0, 5e-324, 1e-309, 1e-300, 1e-12, 0.3, 0.5, 0.9, 1, 1.5, 30, 1e6, 1e9 + 3,
    1.5e154, 1e300, 1e306, 1e308, double.PositiveInfinity, double.NaN];
double[] levels = [1e-12, 0.01, 0.5, 0.8, 0.95, 0.999999];

var options = new JsonSerializerOptions
{
    NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals,
    TypeInfoResolver = new DefaultJsonTypeInfoResolver(),
};
var json = new StringBuilder().Append(CultureInfo.InvariantCulture, $"{{\n  \"source\": \"{Source}\",\n  \"distributions\": [\n");
json.AppendJoin(",\n", names.Select(name => $"    {JsonSerializer.Serialize(Record(name), options)}"));
json.Append(CultureInfo.InvariantCulture, $"\n  ],\n  \"rejected\": {JsonSerializer.Serialize(rejected.Select(Reject), options)}\n}}\n");
File.WriteAllText(Target, json.ToString());
Console.WriteLine($"Recorded {names.Length} distributions in {Target}.");

object Record(string name)
{
    var distribution = Create(name);
    var ends = levels.Select(distribution.GetInterval).ToArray();
    var quantiles = probabilities.Select(p => (P: p, Lower: distribution.Quantile(p), Upper: distribution.UpperQuantile(p))).ToArray();
    var all = arguments.Concat(quantiles.SelectMany(q => new[] { q.Lower, q.Upper })).Distinct();
    return new
    {
        name,
        moments = new[]
        {
            distribution.Mean, distribution.Variance, distribution.StandardDeviation, distribution.Minimum, distribution.Maximum,
        },
        points = all.Select(x => new[]
        {
            x, distribution.Density(x), distribution.LogDensity(x), distribution.CumulativeProbability(x),
            distribution.UpperProbability(x),
        }),
        quantiles = quantiles.Select(q => new[] { q.P, q.Lower, q.Upper }),
        intervals = levels.Zip(ends, (level, range) => new[] { level, range.Lower, range.Upper }),
        between = ends.Zip(ends.Skip(1), (inner, outer) => new[] { (outer.Lower, inner.Lower), (inner.Lower, outer.Upper) })
            .SelectMany(pairs => pairs)
            .Select(pair => new[] { pair.Item1, pair.Item2, distribution.ProbabilityBetween(pair.Item1, pair.Item2) }),
    };
}

static string Reject(string name)
{
    try
    {
        Create(name);
    }
    catch (ArgumentOutOfRangeException)
    {
        return name;
    }

    throw new InvalidOperationException($"{name} is valid.");
}

static ContinuousDistribution Create(string name)
{
    var parts = name.Split(' ');
    var parameters = parts.Skip(1).Select(p => double.Parse(p, CultureInfo.InvariantCulture)).ToArray();
    return parts[0] switch
    {
        "Normal" => new NormalDistribution(parameters[0], parameters[1]),
        "StudentT" => new StudentTDistribution(parameters[0], parameters[1], parameters[2]),
        "Gamma" => new GammaDistribution(parameters[0], parameters[1]),
        "Beta" => new BetaDistribution(parameters[0], parameters[1]),
        _ => throw new ArgumentException("There is no distribution with this name.", nameof(name)),
    };
}

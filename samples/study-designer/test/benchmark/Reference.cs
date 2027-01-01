// Optional .NET comparison for the four data sets from run.ts --scores. See README.md.
using System.Text.Json;
using Axiotypic.Statistics.Bayesian;

if (args.Contains("--diagnostics"))
{
    // Same three arrays as diagnostics.test.ts. Check ties, a change of scale and drift.
    for (int kind = 0; kind < 3; kind++)
    {
        double[][] chains = Enumerable.Range(0, 4).Select(c => Enumerable.Range(0, 1000).Select(i =>
        {
            double value = (i * 73 + c * 31 + i * i % 619) % 211 - 105;
            return value * (kind == 1 && c == 0 ? 3 : 1) + (kind == 2 ? i / 2 : 0);
        }).ToArray()).ToArray();
        Console.WriteLine(ChainDiagnostics.EvaluateRanks(chains));
    }

    var small = new Model();
    var location = small.Parameter("gain", new Normal(0, 5));
    var scale = small.Parameter("noise", new HalfNormal(20));
    small.Observe("change", new Normal(location, scale), new double[] { 0, 1 });
    var check = small.Sample(new NutsOptions(1702) { MaxDegreeOfParallelism = 1 }).CheckSampling();
    Console.WriteLine($"Two observations passed: {check.Passed}");
    foreach (var finding in check.Findings) Console.WriteLine(finding);
    return;
}

using var studies = JsonDocument.Parse(Console.In.ReadToEnd());
foreach (var input in studies.RootElement.EnumerateArray())
{
    double[] Scores(string group) => input.GetProperty(group).Deserialize<double[]>()!;
    var model = new Model();
    var gain = model.Parameter("gain", new Normal(0, 5));
    var noise = model.Parameter("noise", new HalfNormal(20));
    if (input.GetProperty("usual").ValueKind == JsonValueKind.Null)
    {
        model.Observe("change", new Normal(gain, noise), Scores("changed"));
    }
    else
    {
        var center = model.Parameter("center", new Normal(0, 20));
        model.Observe("usual", new Normal(center - gain / 2, noise), Scores("usual"));
        model.Observe("changed", new Normal(center + gain / 2, noise), Scores("changed"));
    }

    var probability = 0.0;
    var width = 0.0;
    for (ulong seed = 1702; seed < 1710; seed++)
    {
        var fit = model.Sample(new NutsOptions(seed) { MaxDegreeOfParallelism = 1 });
        if (!fit.CheckSampling().Passed)
        {
            throw new InvalidOperationException($"Sampling checks failed for seed {seed}.");
        }
        var draws = fit["gain"];
        probability += draws.Probability(x => x > 0);
        width += draws.Quantile(0.975) - draws.Quantile(0.025);
    }

    Console.WriteLine(FormattableString.Invariant($"{probability / 8} {width / 8}"));
}

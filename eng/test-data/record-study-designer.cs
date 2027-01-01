// Run pnpm test-data:study-designer. See the sources and comparison rules in docs/study-designer-references.md.
#:package Axiotypic.Statistics@0.27.0
#:package Axiotypic.Causal@0.27.0
#:property PublishAot=false

using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Axiotypic.Causal;
using Axiotypic.Statistics;
using Axiotypic.Statistics.Distributions;
using static Axiotypic.Statistics.AlternativeHypothesis;

const string Target = "test-data/recorded/study-designer.json";
var data = new
{
    sources = new[] { "Axiotypic.Statistics 0.27.0", "Axiotypic.Causal 0.27.0" },
    plans = new[]
    {
        Plan("TwoSample", 64),
        Plan("TwoSample", 40, level: 0.05),
        Plan("OneSample", 40),
        Plan("Paired", 40),
        Plan("TwoSample", 64, TwoSided, 0.05),
        Plan("TwoSample", 64, Less, gain: -5),
        Plan("TwoSample", 64, target: 0.98),
        Plan("TwoSample", 64, largestSize: 63),
    },
    tutoring = Tutoring(),
    regression = new[]
    {
        Regression(["Prior grade", "Exam version"], 0.7969435661444589, [131, 132, 150, 230, 231]),
        Regression(["Prior grade"], 0.9360504666899516, [150, 177, 178]),
    },
    simulations = new[] { Simulate(false), Simulate(true) },
};

var options = new JsonSerializerOptions
{
    PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    TypeInfoResolver = new DefaultJsonTypeInfoResolver(),
    WriteIndented = true,
};
File.WriteAllText(Target, JsonSerializer.Serialize(data, options) + "\n");
Console.WriteLine($"Recorded Study Designer cases in {Target}.");

static object Plan(string design, int size, AlternativeHypothesis alternative = Greater,
    double level = 0.025, double gain = 5, double target = 0.8, int largestSize = 1_000_000)
{
    const double deviation = 10;
    var effects = new NormalDistribution(gain, 3);
    PlannedTTest Test(AlternativeHypothesis direction, double alpha, double sd = deviation) => design switch
    {
        "OneSample" => PlannedTTest.OneSample(sd, direction, alpha),
        "Paired" => PlannedTTest.Paired(sd, direction, alpha),
        "TwoSample" => PlannedTTest.TwoSample(sd, direction, alpha),
        _ => throw new ArgumentException(nameof(design)),
    };

    var test = Test(alternative, level);
    // A two-sided test can also find a loss. Only its positive tail claims a gain.
    var claim = alternative == TwoSided ? Test(Greater, level / 2) : test;
    var result = test.GetResult(size, gain);
    return new
    {
        design, size, standardDeviation = deviation, gain, gainStandardDeviation = effects.StandardDeviation,
        alternative = alternative.ToString(), level, target, largestSize,
        result.StandardError, result.DegreesOfFreedom, result.Power, result.WrongSignRate, result.Exaggeration,
        powerWithLargerSpread = Test(alternative, level, 1.2 * deviation).GetPower(size, gain),
        shareBelowZero = effects.CumulativeProbability(0),
        criticalMagnitude = result.StandardError * new StudentTDistribution(result.DegreesOfFreedom).UpperQuantile(claim.Level),
        detectableEffect = test.FindEffect(size, target),
        assurance = claim.GetProbabilityOfSuccess(size, effects),
        forPower = Search(test.FindSize(target, gain, largestSize), n => test.GetPower(n, gain)),
        forAssurance = Search(claim.FindSize(target, effects, largestSize), n => claim.GetProbabilityOfSuccess(n, effects)),
    };
}

static object Search(PlannedSize found, Func<int, double> probability) => new
{
    status = found.Status.ToString(), found.Size, found.Probability, found.Ceiling,
    previous = found.Size is > 2 ? probability(found.Size.Value - 1) : (double?)null,
};

// StudyTest.At expresses a coefficient test as a one-sample test. Evaluate both sides of the two
// size thresholds directly, without implementing the sample's search here.
static object Regression(string[] adjusted, double spread, int[] sizes)
{
    const double points = 10;
    const double gain = 2;
    const double target = 0.8;
    const double level = 0.025;
    var effects = new NormalDistribution(gain, 1);
    return new
    {
        adjusted, spread, points, gain, gainStandardDeviation = effects.StandardDeviation, level, target,
        results = sizes.Select(At),
    };

    object At(int people)
    {
        var size = people - adjusted.Length - 1;
        var deviation = points * spread * Math.Sqrt(size / (size - 2.0));
        var test = PlannedTTest.OneSample(deviation, Greater, level);
        var result = test.GetResult(size, gain);
        return new
        {
            people, result.StandardError, result.DegreesOfFreedom, result.Power,
            powerWithLargerSpread = PlannedTTest.OneSample(1.2 * deviation, Greater, level).GetPower(size, gain),
            criticalMagnitude = result.StandardError * new StudentTDistribution(result.DegreesOfFreedom).UpperQuantile(level),
            detectableEffect = test.FindEffect(size, target),
            assurance = test.GetProbabilityOfSuccess(size, effects),
        };
    }
}

// The sample's seven variables, in declaration order. Adjustment depends on arrows, not their strengths.
static object Tutoring()
{
    const string text = """
        dag {
          "Prior grade" [adjusted] "Exam version" [adjusted] Distance
          Tutoring [exposure] Practice Score [outcome] "Survey reply"
          "Prior grade" -> Tutoring Distance -> Tutoring Tutoring -> Practice
          "Prior grade" -> Score "Exam version" -> Score Practice -> Score Tutoring -> Score
          Tutoring -> "Survey reply" Score -> "Survey reply"
        }
        """;
    var file = Dagitty.Read(text);
    var cause = file.Treatments.Single();
    var outcome = file.Outcomes.Single();
    var question = file.Graph.TotalEffect(cause, outcome);
    var candidates = file.Graph.Variables.Except([cause, outcome]).ToArray();
    var choices = Enumerable.Range(0, 1 << candidates.Length).Select(mask =>
    {
        var adjusted = candidates.Where((_, i) => (mask & (1 << i)) != 0).ToArray();
        var report = question.CheckAdjustment(adjusted).Report;
        return new
        {
            adjusted = adjusted.Select(v => v.Id),
            valid = report.Passed,
            faults = report.Diagnostics.Where(d => !d.IsAdvisory).Select(d => d.Code.ToString()),
        };
    });
    return new { text, cause = cause.Id, outcome = outcome.Id, adjusted = file.Adjusted.Select(v => v.Id), choices };
}

// Record the inputs to a fit separately from the statistical comparison of completed simulations.
static object Simulate(bool twoGroups)
{
    const int seed = 1702;
    const double deviation = 10;
    var effects = new NormalDistribution(5, 3);
    var report = StudySimulation.Run([4], 3, seed, (size, random) =>
    {
        var gain = effects.Sample(random);
        double[] Draw(double mean) => new NormalDistribution(mean, deviation).Sample(size, random);
        var usual = twoGroups ? Draw(-gain / 2) : null;
        var changed = Draw(twoGroups ? gain / 2 : gain);
        return new SimulatedStudy<(double[]? Usual, double[] Changed)>((usual, changed), gain);
    }, (data, _, _) => data, maxDegreeOfParallelism: 1).Single();
    return new
    {
        twoGroups, seed, report.Size, standardDeviation = deviation, gain = effects.Mean,
        gainStandardDeviation = effects.StandardDeviation,
        studies = report.Outcomes.Select(row => new
        {
            row.Study.Index,
            // A JavaScript number cannot represent every 64-bit seed.
            analysisSeed = row.Study.AnalysisSeed.ToString(CultureInfo.InvariantCulture),
            row.Truth, row.Result.Usual, row.Result.Changed,
        }),
    };
}

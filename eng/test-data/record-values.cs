// Records what .NET does with dates, ages and decimals, as test data for packages/values. Run `pnpm test-data:values`.
#:package Axiotypic.Values@0.26.0
#:package NodaTime@3.3.9
#:property PublishAot=false

using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Axiotypic.Values;
using NodaTime;

const string Source = "Axiotypic.Values 0.26.0, NodaTime 3.3.9";
const string Target = "test-data/recorded/values.json";

var options = new JsonSerializerOptions
{
    Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    TypeInfoResolver = new DefaultJsonTypeInfoResolver(),
};
var random = new Random(1);

WriteFile(new()
{
    ["ages"] = Ages(),
    ["yearDates"] = YearDates(),
    ["addDays"] = AddDays(),
    ["addMonths"] = AddMonths(),
    ["between"] = Between(),
    ["zones"] = Zones(),
    ["decimals"] = Decimals(),
    ["comparisons"] = Comparisons(),
});

// The result, or null where .NET refuses the input.
static T? Try<T>(Func<T> get) where T : class
{
    try
    {
        return get();
    }
    catch (Exception e) when (e is JsonException or ArgumentException or FormatException or OverflowException)
    {
        return null;
    }
}

IEnumerable<object> Ages()
{
    string[] inputs =
    [
        "2:3", "0:0", "0:11", "1:0", "1:12", "1:15", "0:27", "-1:-3", "-1:3", "1:-3", "0:-3", "-0:-0", "+2:+3", "02:003", "2:",
        ":3", ":", "2", "", "2:3:4", "2.5:0", "2:3.0", "2,000:0", "1e2:0", "a:b", " 2:3 ", "2 : 3", "\t2:\r\n3\v\f", "+ 2:3",
        "2:- 3", "--2:3", "2:3\0", "2\0:3", "\u00a02:3", "\u06622:3", "\uff12:3", "2\uff1a3", "178956970:7", "178956970:8",
        "-178956970:-8", "-178956970:-9", "0:2147483647", "0:2147483648", "0:-2147483648", "0:-2147483649", "2147483647:0",
        "2147483648:-2147483648", "178956971:-5", "-1:2147483648", "1:-2147483649", "99999999999999999999:0", "00000000000000000000000002:3",
        new string(' ', 1021) + "2:3", new string(' ', 1022) + "2:3",
    ];
    var generated = Enumerable.Range(0, 100).Select(_ => $"{random.Next(-120, 120)}:{random.Next(-40, 40)}");
    return inputs.Concat(generated).Select(x =>
    {
        var json = JsonSerializer.Serialize(x, options);
        var writes = Try(() => JsonSerializer.Serialize(JsonSerializer.Deserialize<AgeInMonths>(json, options), options));
        return new
        {
            json = x,
            months = writes is null ? (int?)null : JsonSerializer.Deserialize<AgeInMonths>(json, options).TotalMonths,
            writes = writes is null ? null : JsonSerializer.Deserialize<string>(writes, options),
        };
    });
}

// `text` is the value as .NET formats it.
IEnumerable<object> YearDates()
{
    string[] inputs =
    [
        "\"2020-05-17\"", "\"2020\"", "2020", "\"\"", "1", "2", "999", "9999", "10000", "0", "-1", "2020.5", "\"0001\"", "\"0999\"",
        "\"0000\"", "\"1\"", "\"999\"", "\"02020\"", "\"0001-01-01\"", "\"9999-12-31\"", "\"0000-01-01\"", "\"2024-02-29\"",
        "\"2023-02-29\"", "\"1900-02-29\"", "\"2000-02-29\"", "\"2020-04-31\"", "\"2020-13-01\"", "\"2020-00-10\"", "\"2020-01-00\"",
        "\"2020-5-17\"", "\"2020-05\"", "\"20200517\"", "\"text\"", "null", "true", "[]", "{}", "\"\uff12\uff10\uff12\uff10\"",
        "\" \"", "\"-2020\"", "\"+2020\"", "\"2020-05-17 \"", "\"17 May 2020\"", "\"05/17/2020\"", "\"2020/05/17\"",
        "\"2020-05-17T01:00:00+05:00\"", "\"2020-05-17T24:00\"", "\"2020-05-17T10:00:00Z\"", "2020.0", "2.02e3",
    ];
    return inputs.Select(x =>
    {
        // A struct can't be null, so the serializer refuses null itself.
        var writes = Try(() => JsonSerializer.Serialize(JsonSerializer.Deserialize<YearDate>(x, options), options));
        return new
        {
            json = x,
            text = writes is null ? null : JsonSerializer.Deserialize<YearDate>(x, options).ToString(),
            writes,
        };
    });
}

DateOnly RandomDate(int firstYear, int lastYear) =>
    new DateOnly(firstYear, 1, 1).AddDays(random.Next(new DateOnly(lastYear, 12, 31).DayNumber - new DateOnly(firstYear, 1, 1).DayNumber + 1));

static string Text(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

static DateOnly Date(string text) => DateOnly.ParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture);

IEnumerable<object> AddDays()
{
    (string Date, int Days)[] inputs =
    [
        ("2024-02-28", 1), ("2024-02-28", 2), ("2023-02-28", 1), ("2024-03-01", -1), ("1900-02-28", 1), ("2000-02-28", 1),
        ("2026-12-31", 1), ("2026-01-01", -1), ("2026-03-28", 2), ("0001-01-01", 0), ("0001-01-01", -1), ("0001-01-01", 3652058),
        ("0001-01-01", 3652059), ("9999-12-31", 0), ("9999-12-31", 1), ("9999-12-31", -3652058), ("9999-12-31", -3652059),
        ("0099-12-31", 1), ("0100-01-01", -1), ("1582-10-04", 1), ("1970-01-01", -1), ("2026-01-01", int.MaxValue), ("2026-01-01", int.MinValue),
    ];
    var generated = Enumerable.Range(0, 100).Select(_ => (Date: Text(RandomDate(1, 9999)), Days: random.Next(-400_000, 400_000)));
    return inputs.Concat(generated).Select(x => new { date = x.Date, days = x.Days, result = Try(() => Text(Date(x.Date).AddDays(x.Days))) });
}

IEnumerable<object> AddMonths()
{
    (string Date, int Months)[] inputs =
    [
        ("2026-01-31", 1), ("2024-01-31", 1), ("2026-03-31", -1), ("2024-02-29", 12), ("2024-02-29", 48), ("2024-02-29", -12),
        ("2026-12-31", 1), ("2026-01-15", -1), ("2026-05-31", 1), ("2026-05-31", 13), ("1900-01-31", 1), ("2000-01-31", 1),
        ("0001-01-31", 0), ("0001-01-31", -1), ("9999-12-31", 0), ("9999-12-31", 1), ("9999-12-31", -119987), ("9999-12-31", -119988),
        ("0099-12-31", 1), ("2026-01-01", 120000), ("2026-01-01", 120001),
    ];
    var generated = Enumerable.Range(0, 150).Select(_ => (Date: Text(RandomDate(1, 9999)), Months: random.Next(-20_000, 20_000)));
    return inputs.Concat(generated).Select(x => new { date = x.Date, months = x.Months, result = Try(() => Text(Date(x.Date).AddMonths(x.Months))) });
}

// The days between two dates, and the age in months of a person born on the first.
IEnumerable<object> Between()
{
    // Every day around the end of February, in leap years and others, and around the end of other months.
    string[] edges =
    [
        "2023-02-27", "2023-02-28", "2023-03-01", "2023-03-28", "2023-03-29", "2023-03-31", "2023-04-30", "2024-01-29", "2024-01-31",
        "2024-02-28", "2024-02-29", "2024-03-01", "2024-03-28", "2024-03-29", "2024-03-30", "2024-12-31", "2025-01-01", "2025-02-28",
        "2025-03-01", "2025-03-28", "2025-03-29", "2025-08-31", "2028-02-28", "2028-02-29",
    ];
    var pairs = edges.SelectMany(_ => edges, (from, to) => (From: Date(from), To: Date(to)))
        .Append((From: DateOnly.MinValue, To: DateOnly.MaxValue))
        .Append((From: DateOnly.MaxValue, To: DateOnly.MinValue))
        .Concat(Enumerable.Range(0, 200).Select(_ => (From: RandomDate(1990, 2050), To: RandomDate(1990, 2050))));
    return pairs.Select(x =>
    {
        var age = Period.Between(
            LocalDate.FromDateOnly(x.From), LocalDate.FromDateOnly(x.To), PeriodUnits.Years | PeriodUnits.Months | PeriodUnits.Days);
        return new
        {
            from = Text(x.From),
            to = Text(x.To),
            days = x.To.DayNumber - x.From.DayNumber,
            months = new AgeInMonths(age.Years, age.Months).TotalMonths,
        };
    });
}

IEnumerable<object> Zones()
{
    string[] names =
    [
        "UTC", "Europe/London", "America/New_York", "America/St_Johns", "Asia/Kolkata", "Asia/Tokyo", "Australia/Lord_Howe",
        "Pacific/Kiritimati", "Pacific/Pago_Pago",
    ];
    string[] times =
    [
        "2026-03-29T00:59:59Z", "2026-03-29T23:00:00Z", "2026-03-29T22:59:59Z", "2026-10-25T00:30:00Z", "2026-10-25T23:30:00Z",
        "2026-12-31T23:59:59Z", "2027-01-01T00:00:00Z", "2024-02-29T12:00:00Z", "2026-06-30T10:00:00Z", "2026-07-01T03:59:59Z",
        "2026-07-01T04:00:00Z", "1999-12-31T14:59:59Z", "1999-12-31T15:00:00Z", "2026-12-30T18:30:00Z",
    ];
    (string Zone, string Time)[] ends =
    [
        ("UTC", "0001-01-01T00:00:00Z"), ("Asia/Tokyo", "0001-01-01T00:00:00Z"), ("UTC", "9999-12-31T23:59:59Z"),
        ("America/New_York", "9999-12-31T23:59:59Z"),
    ];
    return names.SelectMany(_ => times, (zone, time) => (Zone: zone, Time: time)).Concat(ends).Select(x => new
    {
        zone = x.Zone,
        time = x.Time,
        date = Text(Instant.FromDateTimeOffset(DateTimeOffset.Parse(x.Time, CultureInfo.InvariantCulture))
            .InZone(DateTimeZoneProviders.Tzdb[x.Zone]).Date.ToDateOnly()),
    });
}

// Only numbers that .NET holds exactly. It rounds others, which the package refuses.
IEnumerable<object> Decimals()
{
    string[] inputs =
    [
        "0", "12.50", "-12.50", "+12.50", "1.10", "0.10", "007", "00.50", "1e3", "1E3", "1.5e3", "1.50e1", "15e-1", "1e-28", "1e28", "-1e+2",
        "79228162514264337593543950335", "-79228162514264337593543950335", "7.9228162514264337593543950335",
        "0.0000000000000000000000000001", "1.0000000000000000000000000000", "0.00", "0e5", "100", "1000000", "123456789.123456789",
        ".5", "-.5", "+.50", "5.", "-5.", ".5e1", "5.e1", ".0", "0.",
    ];
    var generated = Enumerable.Range(0, 100).Select(_ => Text(RandomDecimal()));
    return inputs.Concat(generated).Select(x => new { text = x, result = Text(decimal.Parse(x, NumberStyles.Float, CultureInfo.InvariantCulture)) });

    static string Text(decimal value) => value.ToString(CultureInfo.InvariantCulture);
}

IEnumerable<object> Comparisons()
{
    (decimal Left, decimal Right)[] inputs =
    [
        (1.5m, 1.50m), (1.5m, 1.51m), (-1.5m, 1.5m), (-1.5m, -1.6m), (0m, 0.00m), (0m, 0.0000000000000000000000000001m), (2m, 10m),
        (decimal.MaxValue, decimal.MinValue), (decimal.MaxValue, decimal.MaxValue - 1), (decimal.MaxValue, 0.0000000000000000000000000001m),
        (0.1m, 0.0999999999999999999999999999m), (9007199254740993m, 9007199254740992m),
    ];
    var generated = Enumerable.Range(0, 100).Select(_ => (Left: RandomDecimal(), Right: RandomDecimal()));
    return inputs.Concat(generated).Select(x => new
    {
        left = x.Left.ToString(CultureInfo.InvariantCulture),
        right = x.Right.ToString(CultureInfo.InvariantCulture),
        result = Math.Sign(decimal.Compare(x.Left, x.Right)),
    });
}

decimal RandomDecimal() => new(random.Next(), random.Next(2) * random.Next(), random.Next(2) * random.Next(), random.Next(2) == 0, (byte)random.Next(29));

void WriteFile(Dictionary<string, IEnumerable<object>> sections)
{
    var text = new StringBuilder($"{{\n  \"source\": \"{Source}\"");
    foreach (var (section, items) in sections)
    {
        _ = text.Append($",\n  \"{section}\": [\n    ")
            .AppendJoin(",\n    ", items.Select(item => JsonSerializer.Serialize(item, options)))
            .Append("\n  ]");
    }

    _ = Directory.CreateDirectory(Path.GetDirectoryName(Target)!);
    File.WriteAllText(Target, text.Append("\n}\n").ToString());
}

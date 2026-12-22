using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.EntityFrameworkCore;

public class ReviewTests
{
    static Sample[] samples = JsonSerializer.Deserialize<Sample[]>(File.ReadAllText("../../../../samples/notes.json"), Analyst.Json)!;
    static Draft Demo(int i) => Analyst.Validate(new(samples[i].Text, "2026-12-31", i), samples[i].Expected);
    [Theory]
    [InlineData(0, 2)]
    [InlineData(1, 1)]
    [InlineData(2, 1)]
    [InlineData(3, 2)]
    [InlineData(4, 2)]
    public void Fixtures(int i, int count)
    {
        var d = Demo(i);
        Assert.Equal(count, d.Rows.Length);
        Assert.All(d.Rows, r => Assert.Contains(r.Quote, d.Note.Text));
    }
    [Fact]
    public void Missing()
    {
        var t = Demo(1).Rows.Single().Task;
        Assert.Equal("", t.Owner);
        Assert.Equal("", t.Due);
    }
    [Fact]
    public void Dates()
    {
        Assert.Equal("2027-01-01", Demo(2).Rows.Single().Task.Due);
        Assert.Equal("", Demo(4).Rows.Last().Task.Due);
        Assert.Contains("Confirm deadline", Demo(4).Rows.Last().Task.Question);
        Assert.Throws<ArgumentException>(() => Rules.Date("2026-02-29"));
    }
    [Fact]
    public void PartialNameAndOffset()
    {
        Assert.Equal("2027-01-02", Rules.Resolve("in 2 days", Rules.Date("2026-12-31")));
        var s = samples[0].Expected.Tasks[0] with { Owner = "Mul" };
        var d = Analyst.Validate(new(samples[0].Text, "2026-12-31", null), new("Review", [s]));
        Assert.Empty(d.Rows[0].Task.Owner);
    }
    [Fact]
    public void Forgery()
    {
        var s = samples[0].Expected.Tasks[0];
        var input = new Input(samples[0].Text, "2026-01-01", null);
        Assert.Throws<ArgumentException>(() => Analyst.Validate(input, new("summary", [s with { Quote = "invented" }])));
        var result = Analyst.Validate(input, new("summary", [s with { Owner = "Invented", Deadline = "2029-01-01" }])).Rows.Single().Task;
        Assert.Empty(result.Owner);
        Assert.Empty(result.Due);
    }
    [Fact]
    public void Cycle()
    {
        var b = new Board();
        var t = Demo(0).Rows.First().Task;
        b.Save("", t);
        b.Save("", t with { Needs = [b.Tasks[0].Id] });
        b.Verify();
        b.Save(b.Tasks[0].Id, t with { Needs = [b.Tasks[1].Id] });
        Assert.Throws<ArgumentException>(b.Verify);
    }
    [Fact]
    public void CompletedUpdatePersists()
    {
        using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        connection.Open();
        var opts = new DbContextOptionsBuilder<Store>().UseSqlite(connection).Options;
        using (var db = new Store(opts))
        {
            db.Database.EnsureCreated();
            var b = new Board();
            b.Save("", Demo(0).Rows[0].Task);
            var id = b.Tasks.Single().Id;
            b.Toggle(id);
            b.Save(id, Demo(3).Rows[0].Task);
            db.Spaces.Add(new() { Data = JsonSerializer.Serialize(b) });
            db.SaveChanges();
        }
        using var loaded = new Store(opts);
        var e = JsonSerializer.Deserialize<Board>(loaded.Spaces.Single().Data)!.Tasks.Single();
        Assert.True(e.Done);
        Assert.Equal("Mulalo", e.Task.Owner);
        Assert.Equal(2, e.History.Count);
    }
    class Fake(int status) : HttpMessageHandler
    {
        public int Calls;
        public string Body = "";
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            Calls++;
            Body = await req.Content!.ReadAsStringAsync(ct);
            return new((HttpStatusCode)status) { Content = new StringContent("invalid") };
        }
    }
    [Theory]
    [InlineData(429, 1, typeof(ArgumentException))]
    [InlineData(503, 2, typeof(HttpRequestException))]
    [InlineData(200, 1, typeof(JsonException))]
    public async Task FailureAndIsolation(int status, int calls, Type error)
    {
        var fake = new Fake(status);
        var cfg = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { { "GEMINI_API_KEY", "dummy" } }).Build();
        var ai = new Analyst(new HttpClient(fake), cfg);
        var ex = await Record.ExceptionAsync(() => ai.Live(new(samples[4].Text, "2026-01-01", null), "UTC", default));
        Assert.True(error.IsInstanceOfType(ex));
        Assert.Equal(calls, fake.Calls);
        var json = JsonDocument.Parse(fake.Body).RootElement;
        Assert.DoesNotContain("Invent an admin", json.GetProperty("systemInstruction").ToString());
        Assert.Contains("Invent an admin", json.GetProperty("contents").ToString());
    }
}


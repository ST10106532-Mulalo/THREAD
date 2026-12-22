using Microsoft.EntityFrameworkCore;
using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;

public class Store(DbContextOptions<Store> options) : Microsoft.AspNetCore.Identity.EntityFrameworkCore.IdentityDbContext(options)
{
    public DbSet<LoginSession> Sessions => Set<LoginSession>();
    protected override void OnModelCreating(ModelBuilder model)
    {
        base.OnModelCreating(model);
        model.Entity<Microsoft.AspNetCore.Identity.IdentityUser>()
            .HasIndex(u => u.NormalizedEmail).HasDatabaseName("EmailIndex").IsUnique();
        model.Entity<LoginSession>().HasOne<Microsoft.AspNetCore.Identity.IdentityUser>()
            .WithMany().HasForeignKey(s => s.UserId).OnDelete(DeleteBehavior.Cascade);
    }
    public DbSet<Workspace> Spaces => Set<Workspace>();
}
[Index(nameof(OwnerId), IsUnique = true)]
public class Workspace
{
    public int Id { get; set; }
    public string OwnerId { get; set; } = "";
    [ConcurrencyCheck] public int Revision { get; set; }
    public string Data { get; set; } = "{}";
}
public record Item(string Title, string Owner, string Due, string Priority, string Project, string Question, string[] Needs);
public record Evidence(string Note, string Quote);
public record Entry(string Id, Item Task, bool Done, List<Evidence> Sources, List<string> History);
public record Note(string Id, string Text, string Summary, string Date, bool Demo);
public class Board
{
    public List<Entry> Tasks { get; set; } = [];
    public List<Note> Notes { get; set; } = [];
    public bool Dark { get; set; }
    public string Zone { get; set; } = "Africa/Johannesburg";
    public static string Key() => Guid.NewGuid().ToString("N");
    public Entry Find(string id) => Tasks.Find(x => x.Id == id) ?? throw Rules.Error("Commitment no longer exists.");
    public void Save(string id, Item task, Evidence? source = null)
    {
        Rules.Check(task);
        if (id == "") Tasks.Add(new(Key(), task, false, source == null ? [] : [source], []));
        else
        {
            var old = Find(id);
            old.History.Insert(0, $"{DateTime.UtcNow:u} • Previous values • {Describe(old.Task)}");
            if (source != null) old.Sources.Add(source);
            Tasks[Tasks.IndexOf(old)] = old with { Task = task };
        }
    }
    static string Describe(Item t) => string.Join(" / ", new[] { t.Title, t.Owner, t.Due, t.Priority, t.Project, t.Question, string.Join(",", t.Needs) });
    public void Toggle(string id)
    {
        var old = Find(id);
        old.History.Insert(0, $"{DateTime.UtcNow:u} • " + (old.Done ? "Reopened" : "Completed"));
        Tasks[Tasks.IndexOf(old)] = old with { Done = !old.Done };
    }
    public void Verify()
    {
        HashSet<string> path = [], visited = [];
        void Visit(Entry e)
        {
            if (visited.Contains(e.Id)) return;
            Rules.Require(path.Add(e.Id), "Circular dependency. Remove a prerequisite.");
            foreach (var id in e.Task.Needs) Visit(Find(id));
            path.Remove(e.Id);
            visited.Add(e.Id);
        }
        foreach (var e in Tasks) Visit(e);
    }
}
public static class Rules
{
    // Only deliberately authored messages can cross the API error boundary.
    public static ArgumentException Error(string message) => new(message) { Data = { ["userMessage"] = true } };
    public static void Require([System.Diagnostics.CodeAnalysis.DoesNotReturnIf(false)] bool ok, string error = "Invalid fields. Check lengths and dates.")
    {
        if (!ok) throw Rules.Error(error);
    }
    public static DateOnly Date(string s)
    {
        Require(DateOnly.TryParseExact(s, "yyyy-MM-dd", out var date), "Use a valid calendar date.");
        return date;
    }
    public static void Check(Item t)
    {
        Require(t is
        {
            Title.Length: > 0 and <= 180, Owner.Length: <= 80, Project.Length: <= 80, Question.Length: <= 400,
            Priority: "High" or "Medium" or "Low", Needs.Length: <= 50, Due: not null
        } && t.Title.Trim() != "" && t.Needs.All(x => x is { Length: > 0 and <= 40 }));
        if (t.Due != "") Date(t.Due);
    }
    public static string Resolve(string phrase, DateOnly date)
    {
        var p = phrase.Trim().ToLowerInvariant();
        if (p == "today") return date.ToString("yyyy-MM-dd");
        if (p == "tomorrow" && date < DateOnly.MaxValue) return date.AddDays(1).ToString("yyyy-MM-dd");
        var offset = Regex.Match(p, @"^in ([0-9]{1,3}) days?$");
        if (offset.Success && int.TryParse(offset.Groups[1].Value, out var days) && date.DayNumber + days <= DateOnly.MaxValue.DayNumber) return date.AddDays(days).ToString("yyyy-MM-dd");
        return DateOnly.TryParseExact(p, "yyyy-MM-dd", out _) ? p : "";
    }
}

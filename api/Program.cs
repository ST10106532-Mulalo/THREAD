using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.AspNetCore.Antiforgery;
var builder = WebApplication.CreateBuilder(args);
builder.Services.ConfigureAccounts();
var limits = AudioLimits.From(builder.Configuration);
builder.Services.AddSingleton(limits);
var voiceClient = builder.Services.AddHttpClient<Voice>(c => c.Timeout = TimeSpan.FromSeconds(90));
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore", LogLevel.Warning);
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 256000);
var reviewing = builder.Configuration["THREAD_TEST"] == "1";
var clockId = Guid.TryParseExact(builder.Configuration["THREAD_CLOCK"], "N", out var clockRun) && reviewing ? clockRun.ToString("N") : null;
var database = reviewing ? $"review-{clockId ?? Guid.NewGuid().ToString("N")}.db" : "private.db";
builder.Services.AddSingleton<TimeProvider>(clockId == null ? TimeProvider.System : new ReviewClock($"../.local/{clockId}.clock"));

builder.Services.AddMemoryCache();
var analystClient = builder.Services.AddHttpClient<Analyst>();
var simulated = builder.Configuration["THREAD_TEST"] == "1" && builder.Configuration["THREAD_FAKE"] == "1";
var hosted = builder.Configuration.GetValue<bool>("THREAD_POSTGRES") || builder.Configuration["RENDER"] == "true";
string? publicHost = null;
if (hosted) publicHost = Production.Configure(builder, analystClient, voiceClient);
else builder.Services.AddDbContext<Store>(o => o.UseSqlite($"Data Source={database}"));
if (simulated)
{
    builder.Configuration["GEMINI_API_KEY"] = "isolated-test";
    builder.Configuration["GEMINI_MODEL"] = "gemini-3.1-flash-lite";
    voiceClient.ConfigurePrimaryHttpMessageHandler(() => new ReviewProvider());
    analystClient.ConfigurePrimaryHttpMessageHandler(() => new ReviewProvider());
}
var app = builder.Build();
var samples = JsonSerializer.Deserialize<Sample[]>(File.ReadAllText("../samples/notes.json"), Analyst.Json)!;
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<Store>();
    if (hosted)
    {
        if (db.Database.GetPendingMigrations().Any())
            throw new InvalidOperationException("Apply pending database migrations with thread_migrator before starting THREAD.");
    }
    else
    {
        Accounts.CheckBeforeMigration(db, scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.ILookupNormalizer>());
        db.Database.Migrate();
    }
}
app.Use(async (ctx, next) =>
{
    if (ctx.Request.Path == "/api/transcribe")
        ctx.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpMaxRequestBodySizeFeature>()!.MaxRequestBodySize = limits.Bytes;
    await next();
});
app.FrontDoor(publicHost);
app.UseRouting();
app.UseAuthentication();
app.Use(async (ctx, next) =>
{
    if (ctx.Items.ContainsKey("idleExpired") && (ctx.Request.Path.StartsWithSegments("/api") || ctx.Request.Path == "/activity" || ctx.Request.Path == "/logout"))
    {
        ctx.Response.Headers.CacheControl = "no-store";
        ctx.Response.StatusCode = 401;
        return;
    }
    if (ctx.Request.Method == "POST" && !await ctx.RequestServices.GetRequiredService<IAntiforgery>().IsRequestValidAsync(ctx))
    {
        ctx.Response.StatusCode = 403; return;
    }
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'";
    ctx.Response.Headers.CacheControl = "no-store";
    try { await next(); }
    catch (Exception ex) when (!ctx.Response.HasStarted)
    {
        ctx.Response.StatusCode = 400;
        var message = ex switch
        {
            DbUpdateConcurrencyException => "Workspace changed. Reload first.",
            ArgumentException a when a.Data["userMessage"] is true => a.Message,
            OperationCanceledException => "This took longer than expected. Please try again.",
            _ when ctx.Request.Path == "/api/transcribe" => "Voice transcription temporarily unavailable",
            _ when ctx.Request.Path == "/api/analyse" => "AI analysis is temporarily unavailable. Please try again.",
            _ => "We could not complete that. Check your details and try again."
        };
        await ctx.Response.WriteAsJsonAsync(new { userMessage = message });
    }
});
app.UseRateLimiter();
app.UseAuthorization();
app.MapAccounts();
var secured = app.MapGroup("/api").RequireAuthorization();
app.UseDefaultFiles();
app.UseStaticFiles();
Board Read(Workspace w) => JsonSerializer.Deserialize<Board>(w.Data)!;
secured.MapGet("", (HttpContext ctx, Store db, IConfiguration cfg) =>
{
    var w = db.Mine(ctx);
    return new { simulated, limits, email = ctx.User.Identity!.Name, w.Revision, board = Read(w), samples = samples.Select(s => new { s.Name, s.Text }), live = !string.IsNullOrWhiteSpace(cfg["GEMINI_API_KEY"]) };
});
secured.MapGet("/voice-status", async (Voice voice, CancellationToken ct) => new { available = await voice.Available(ct) });
secured.MapPost("/analyse", async (HttpContext ctx, Input input, Store db, Analyst ai, IMemoryCache cache, CancellationToken token) =>
{
    Rules.Require(!string.IsNullOrWhiteSpace(input.Text) && input.Text.Length <= 12000, "Enter 1–12,000 characters.");
    Rules.Date(input.Date);
    Extraction result;
    if (input.Sample is int i)
    {
        Rules.Require(i >= 0 && i < samples.Length && input.Text == samples[i].Text, "Choose an unchanged sample for demonstration.");
        result = samples[i].Expected;
    }
    else result = await ai.Live(input, Read(db.Mine(ctx)).Zone, token);
    var draft = Analyst.Validate(input, result);
    cache.Set((ctx.Owner(), draft.Note.Id), draft, TimeSpan.FromMinutes(30));
    return draft;
});
secured.MapPost("", (HttpContext ctx, Command c, Store db, IMemoryCache cache) =>
{
    var w = db.Mine(ctx);
    Rules.Require(w.Revision == c.Revision, "Workspace changed. Reload first.");
    var b = Read(w);
    switch (c.Action)
    {
        case "theme": b.Dark = c.Id == "dark"; break;
        case "removeNote":
            Rules.Require(b.Notes.RemoveAll(n => n.Id == c.Id) == 1, "Note unavailable.");
            foreach (var entry in b.Tasks) entry.Sources.RemoveAll(s => s.Note == c.Id);
            break;
        case "zone":
            Rules.Require(TimeZoneInfo.TryFindSystemTimeZoneById(c.Id, out _), "Unknown timezone.");
            b.Zone = c.Id; break;
        case "save": b.Save(c.Id, c.Task!); break;
        case "toggle": b.Toggle(c.Id); break;
        case "delete":
            Rules.Require(!b.Tasks.Any(e => e.Task.Needs.Contains(c.Id)), "Remove dependent links first.");
            b.Tasks.Remove(b.Find(c.Id)); break;
        case "approve":
            var draft = cache.Get<Draft>((ctx.Owner(), c.Id)) ?? throw Rules.Error("Review expired. Analyse again.");
            Rules.Require(!b.Notes.Any(n => n.Id == c.Id), "Already saved.");
            var rows = c.Rows!;
            Rules.Require(rows.Select(r => r.Index).Distinct().Count() == rows.Length && rows.Where(r => r.Id != "").GroupBy(r => r.Id).All(g => g.Count() == 1), "Select a different target for each update.");
            var ids = rows.ToDictionary(r => "@" + r.Index, r => r.Id == "" ? Board.Key() : b.Find(r.Id).Id);
            foreach (var r in rows)
            {
                var item = r.Task with { Needs = r.Task.Needs.Select(n => ids.GetValueOrDefault(n, n)).Distinct().ToArray() };
                var source = new Evidence(c.Id, draft.Rows[r.Index].Quote);
                if (r.Id == "") b.Tasks.Add(new(ids["@" + r.Index], item, false, [source], []));
                else b.Save(r.Id, item, source);
                Rules.Check(item);
            }
            b.Notes.Insert(0, draft.Note with { Summary = c.Summary is { Length: > 0 and <= 1500 } ? c.Summary : throw Rules.Error("Enter a short summary.") });
            break;
        default: throw Rules.Error("Unknown action.");
    }
    b.Verify();
    w.Data = JsonSerializer.Serialize(b);
    w.Revision++;
    db.SaveChanges();
    if (c.Action == "approve") cache.Remove((ctx.Owner(), c.Id));
    return Results.Ok();
});
secured.MapPost("/transcribe", async (HttpContext ctx, Voice voice, CancellationToken ct) =>
{
    Rules.Require(ctx.Request.Headers["X-Audio-Consent"] == "yes", "Confirm external processing.");
    Rules.Require(ctx.Request.ContentLength is > 0 && ctx.Request.ContentLength <= limits.Bytes, "Check the recording size.");
    using var data = new MemoryStream();
    await ctx.Request.Body.CopyToAsync(data, ct);
    return new { text = await voice.Transcribe(ctx.Owner(), data.ToArray(), ct) };
});
app.Run();
public record Sample(string Name, string Text, Extraction Expected);
public record Change(int Index, string Id, Item Task);
public record Command(int Revision, string Action, string Id, Item? Task, Change[]? Rows, string? Summary);

using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using System.Security.Cryptography.X509Certificates;

public static class Production
{
    public static string Configure(WebApplicationBuilder builder, params IHttpClientBuilder[] clients)
    {
        var cfg = builder.Configuration;
        string Required(string name) => !string.IsNullOrWhiteSpace(cfg[name]) ? cfg[name]! :
            throw new InvalidOperationException($"Missing {name}");
        string host = Required("RENDER_EXTERNAL_HOSTNAME");
        if (Uri.CheckHostName(host) != UriHostNameType.Dns || cfg["THREAD_TEST"] == "1")
            throw new InvalidOperationException("Check production host and disable test mode.");
        var port = cfg.GetValue("PORT", 10000);
        if (port is < 1 or > 65535) throw new InvalidOperationException("Invalid PORT");
        builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
        var connection = new NpgsqlConnectionStringBuilder(Required("THREAD_DATABASE"))
        {
            SslMode = SslMode.VerifyFull, MaxPoolSize = 5,
            RootCertificate = Required("THREAD_DATABASE_CA"),
            Timeout = 30, CommandTimeout = 15, IncludeErrorDetail = false, PersistSecurityInfo = false
        };
        var services = builder.Services;
        services.AddDbContext<PostgresStore>(o => PostgresStore.Configure(o, connection.ConnectionString));
        services.AddScoped<Store>(s => s.GetRequiredService<PostgresStore>());
        var cert = new X509Certificate2(Convert.FromBase64String(Required("THREAD_KEY_PFX")), "",
            X509KeyStorageFlags.EphemeralKeySet);
        if (!cert.HasPrivateKey || cert.NotAfter.ToUniversalTime() <= DateTime.UtcNow)
            throw new InvalidOperationException("Invalid key encryption certificate.");
        services.AddDataProtection().SetApplicationName("THREAD")
            .PersistKeysToDbContext<PostgresStore>().ProtectKeysWithCertificate(cert)
            .UnprotectKeysWithAnyCertificate(cert);
        services.AddHttpContextAccessor();
        services.AddSingleton(new Budget(cfg.GetValue("THREAD_AI_MINUTE", 2),
            cfg.GetValue("THREAD_AI_DAY", 10), cfg.GetValue("THREAD_AI_USER_DAY", 4)));
        services.AddTransient<QuotaHandler>();
        foreach (var client in clients) client.AddHttpMessageHandler<QuotaHandler>();
        return host;
    }

    public static void FrontDoor(this WebApplication app, string? host)
    {
        app.Use(async (ctx, next) =>
        {
            var request = ctx.Request;
            if (HttpMethods.IsGet(request.Method) && (request.Path == "/healthz" || request.Path == "/readyz"))
            {
                ctx.Response.Headers.CacheControl = "no-store";
                if (request.Path == "/readyz")
                {
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);
                    timeout.CancelAfter(TimeSpan.FromSeconds(3));
                    try
                    {
                        var db = ctx.RequestServices.GetRequiredService<Store>();
                        await db.Spaces.AnyAsync(timeout.Token);
                    }
                    catch (Exception) { ctx.Response.StatusCode = 503; return; }
                }
                await ctx.Response.WriteAsync("ok");
                return;
            }
            if (host == null ? request.Host.Host is not ("localhost" or "127.0.0.1") :
                !string.Equals(request.Host.Host, host, StringComparison.OrdinalIgnoreCase))
            {
                ctx.Response.StatusCode = 403;
                return;
            }
            if (host != null)
            {
                // Render terminates TLS. Never accept forwarded host or client IP claims.
                if (!request.IsHttps && request.Headers["X-Forwarded-Proto"].ToString() != "https")
                {
                    ctx.Response.StatusCode = 403;
                    return;
                }
                request.Scheme = "https";
                ctx.Response.Headers.StrictTransportSecurity = "max-age=31536000";
            }
            await next();
        });
    }
}

public record Budget(int Minute, int Day, int UserDay)
{
    public async Task<bool> Reserve(PostgresStore db, string owner, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Serialize reservations across overlapping deploys. Release before the provider call.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(74619201)", ct);
        var now = await db.Database.SqlQueryRaw<DateTime>("SELECT clock_timestamp() AS \"Value\"").SingleAsync(ct);
        var rows = db.Generations;
        await rows.Where(x => x.At <= now.AddDays(-1)).ExecuteDeleteAsync(ct);
        if (await rows.CountAsync(ct) >= Day ||
            await rows.CountAsync(x => x.OwnerId == owner, ct) >= UserDay ||
            await rows.CountAsync(x => x.At > now.AddMinutes(-1), ct) >= Minute) return false;
        rows.Add(new Generation { At = now, OwnerId = owner });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }
}

public sealed class QuotaHandler(IHttpContextAccessor accessor, Budget budget) : DelegatingHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        if (request.Method == HttpMethod.Post)
        {
            var ctx = accessor.HttpContext ?? throw new InvalidOperationException();
            var db = ctx.RequestServices.GetRequiredService<PostgresStore>();
            if (!await budget.Reserve(db, ctx.Owner(), ct))
                throw Rules.Error("AI usage limit reached. Please try later or use a demo sample.");
        }
        return await base.SendAsync(request, ct);
    }
}

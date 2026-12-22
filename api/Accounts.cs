using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using Microsoft.Data.Sqlite;
using System.ComponentModel.DataAnnotations;

public record Login(string Email, string Password, string? Confirm, bool Remember);
public static class Accounts
{
    public static void ConfigureAccounts(this IServiceCollection services)
    {
        services.AddScoped<Sessions>();
        services.AddIdentity<IdentityUser, IdentityRole>(o =>
        {
            o.Password.RequiredLength = 10;
            o.User.RequireUniqueEmail = true;
            o.Lockout.MaxFailedAccessAttempts = 5;
            o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
        }).AddEntityFrameworkStores<Store>().AddDefaultTokenProviders();
        services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.Zero);
        services.ConfigureApplicationCookie(o =>
        {
            o.Cookie.Name = "__Host-Thread";
            o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
            o.Cookie.HttpOnly = true;
            o.Cookie.SameSite = SameSiteMode.Strict;
            o.ExpireTimeSpan = TimeSpan.FromDays(7);
            o.SlidingExpiration = false;
            o.Events.OnValidatePrincipal = ctx => ctx.HttpContext.RequestServices.GetRequiredService<Sessions>().Validate(ctx);
            o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
            o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
        });
        services.AddAuthorization();
        services.AddAntiforgery(o =>
        {
            o.HeaderName = "X-Thread";
            o.Cookie.Name = "__Host-ThreadCSRF";
            o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
            o.Cookie.SameSite = SameSiteMode.Strict;
        });
        services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = 429;
            o.AddFixedWindowLimiter("login", l => { l.PermitLimit = 15; l.Window = TimeSpan.FromMinutes(1); });
        });
    }

    public static void MapAccounts(this WebApplication app)
    {
        app.MapPost("/activity", (HttpContext ctx, Sessions sessions) => sessions.Activity(ctx)).RequireAuthorization();
        app.MapGet("/session", (HttpContext ctx, IAntiforgery csrf, Sessions sessions) => new
        {
            token = csrf.GetAndStoreTokens(ctx).RequestToken,
            email = ctx.User.Identity!.Name,
            now = sessions.Now,
            expiresAt = (ctx.Items["lastActivity"] as long?) + Sessions.IdleMilliseconds,
            expired = ctx.Items.ContainsKey("idleExpired"),
            signedIn = ctx.User.Identity.IsAuthenticated
        });
        app.MapPost("/register", async (Login form, UserManager<IdentityUser> users, SignInManager<IdentityUser> sign, Store db, Sessions sessions) =>
        {
            form = form with { Email = form.Email?.Trim() ?? "" };
            Rules.Require(form.Email is { Length: > 0 and <= 254 } && new EmailAddressAttribute().IsValid(form.Email), "Enter a valid email.");
            Rules.Require(form.Password is { Length: >= 10 and <= 128 } && form.Confirm == form.Password, "Check password length and confirmation.");
            var user = new IdentityUser { UserName = form.Email, Email = form.Email };
            await using var tx = await db.Database.BeginTransactionAsync();
            const string duplicate = "An account already uses this email. Sign in to continue.";
            IdentityResult result;
            try { result = await users.CreateAsync(user, form.Password); }
            catch (DbUpdateException ex) when (ex.InnerException is SqliteException { SqliteExtendedErrorCode: 2067 } or Npgsql.PostgresException { SqlState: "23505" })
            {
                throw Rules.Error(duplicate);
            }
            Rules.Require(!result.Errors.Any(e => e.Code is "DuplicateEmail" or "DuplicateUserName"), duplicate);
            Rules.Require(result.Succeeded, "Unable to register. Check the email and password requirements.");
            db.Spaces.Add(new Workspace { OwnerId = user.Id });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            await sessions.SignIn(sign, user, form.Remember);
            return Results.Ok();
        }).RequireRateLimiting("login");
        app.MapPost("/login", async (Login form, UserManager<IdentityUser> users, SignInManager<IdentityUser> sign, Sessions sessions) =>
        {
            form = form with { Email = form.Email?.Trim() ?? "" };
            Rules.Require(form.Email is { Length: > 0 and <= 254 } && form.Password is { Length: > 0 and <= 128 });
            var user = await users.FindByEmailAsync(form.Email);
            if (user == null || !(await sign.CheckPasswordSignInAsync(user, form.Password, true)).Succeeded)
                return Results.Text("Invalid details or temporarily locked. After five failures wait 15 minutes.", statusCode: 401);
            await sessions.SignIn(sign, user, form.Remember);
            return Results.Ok();
        }).RequireRateLimiting("login");
        app.MapPost("/logout", async (SignInManager<IdentityUser> sign, UserManager<IdentityUser> users, HttpContext ctx, Store db) =>
        {
            var account = await users.GetUserAsync(ctx.User);
            if (account != null)
            {
                await users.UpdateSecurityStampAsync(account);
                await db.Sessions.Where(s => s.UserId == account.Id).ExecuteDeleteAsync();
            }
            await sign.SignOutAsync();
        }).RequireAuthorization();
    }
    public static void CheckBeforeMigration(Store db, ILookupNormalizer normalizer)
    {
        if (!db.Database.GetAppliedMigrations().Any() || !db.Database.GetPendingMigrations().Any()) return;
        var seen = new HashSet<string>();
        foreach (var entry in db.Users.AsNoTracking().Select(u => new { u.Email, u.NormalizedEmail }))
        {
            var canonical = normalizer.NormalizeEmail(entry.Email?.Trim());
            if (string.IsNullOrEmpty(canonical) || canonical != entry.NormalizedEmail || !seen.Add(canonical))
                throw new InvalidOperationException("Migration stopped. Resolve duplicate or inconsistent account emails first. No accounts were changed.");
        }
    }
    public static string Owner(this HttpContext ctx) => ctx.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? throw new UnauthorizedAccessException();
    public static Workspace Mine(this Store db, HttpContext ctx)
    {
        var owner = ctx.Owner();
        return db.Spaces.Single(x => x.OwnerId == owner);
    }
}

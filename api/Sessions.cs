using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

public sealed class LoginSession
{
    public string Id { get; set; } = Board.Key();
    public required string UserId { get; set; }
    public long LastActivity { get; set; }
}

public sealed class Sessions(Store db, TimeProvider clock)
{
    public const long IdleMilliseconds = 4 * 60 * 60 * 1000;
    const string SessionKey = "thread.session";
    public long Now => clock.GetUtcNow().ToUnixTimeMilliseconds();

    public async Task SignIn(SignInManager<IdentityUser> manager, IdentityUser user, bool remember)
    {
        var session = new LoginSession { UserId = user.Id, LastActivity = Now };
        var cutoff = session.LastActivity - IdleMilliseconds;
        await db.Sessions.Where(s => s.LastActivity <= cutoff).ExecuteDeleteAsync();
        db.Sessions.Add(session);
        await db.SaveChangesAsync();
        var ticket = new AuthenticationProperties { IsPersistent = remember, AllowRefresh = false };
        ticket.Items[SessionKey] = session.Id;
        await manager.SignInAsync(user, ticket);
    }

    IQueryable<LoginSession> Owned(string userId, string id) =>
        db.Sessions.Where(s => s.Id == id && s.UserId == userId);

    public async Task<long?> Check(string userId, string id)
    {
        var row = Owned(userId, id);
        var last = await row.Select(s => (long?)s.LastActivity).SingleOrDefaultAsync();
        if (last == null) return null;
        var cutoff = Now - IdleMilliseconds;
        if (last > cutoff) return last;
        // Conditional deletion cannot erase a concurrent renewal made before expiry.
        if (await row.Where(s => s.LastActivity <= cutoff).ExecuteDeleteAsync() != 0) return null;
        return await row.Select(s => (long?)s.LastActivity).SingleOrDefaultAsync();
    }

    public async Task<long?> Touch(string userId, string id)
    {
        var now = Now;
        var cutoff = now - IdleMilliseconds;
        // Never revive an expired session or roll the timestamp back for reordered requests.
        var changed = await Owned(userId, id).Where(s => s.LastActivity > cutoff && s.LastActivity <= now)
            .ExecuteUpdateAsync(set => set.SetProperty(s => s.LastActivity, now));
        return changed == 1 ? now : await Check(userId, id);
    }

    public async Task Validate(CookieValidatePrincipalContext ctx)
    {
        var principal = ctx.Principal!;
        var manager = ctx.HttpContext.RequestServices.GetRequiredService<SignInManager<IdentityUser>>();
        if (!ctx.Properties.Items.TryGetValue(SessionKey, out var id) || id == null ||
            await manager.ValidateSecurityStampAsync(principal) == null)
        {
            ctx.RejectPrincipal();
            return;
        }
        var last = await Check(principal.FindFirstValue(ClaimTypes.NameIdentifier)!, id);
        if (last == null)
        {
            ctx.RejectPrincipal();
            ctx.HttpContext.Items["idleExpired"] = true;
            return;
        }
        ctx.HttpContext.Items[SessionKey] = id;
        ctx.HttpContext.Items["lastActivity"] = last.Value;
    }

    public async Task<IResult> Activity(HttpContext ctx)
    {
        var last = await Touch(ctx.Owner(), (string)ctx.Items[SessionKey]!);
        if (last == null) return Results.Unauthorized();
        // Only a validated interaction may extend the outer Identity ticket.
        var auth = await ctx.AuthenticateAsync(IdentityConstants.ApplicationScheme);
        if (auth.Properties?.ExpiresUtc < DateTimeOffset.UtcNow.AddDays(1))
        {
            auth.Properties.IssuedUtc = DateTimeOffset.UtcNow;
            auth.Properties.ExpiresUtc = DateTimeOffset.UtcNow.AddDays(7);
            await ctx.SignInAsync(IdentityConstants.ApplicationScheme, ctx.User, auth.Properties);
        }
        return Results.Ok(new { now = Now, expiresAt = last.Value + IdleMilliseconds });
    }
}

// A test-only clock read from a private fixture file. No network clock controls.
internal sealed class ReviewClock(string path) : TimeProvider
{
    public override DateTimeOffset GetUtcNow() =>
        DateTimeOffset.FromUnixTimeMilliseconds(long.Parse(File.ReadAllText(path)));
}

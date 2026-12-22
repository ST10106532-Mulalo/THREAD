using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

public class SessionTests : IDisposable
{
    sealed class Clock : TimeProvider
    {
        public long Millis = 1800000000000L;
        public override DateTimeOffset GetUtcNow() => DateTimeOffset.FromUnixTimeMilliseconds(Millis);
    }
    readonly Clock clock = new();
    readonly SqliteConnection connection = new("Data Source=:memory:");
    Store Open() => new(new DbContextOptionsBuilder<Store>().UseSqlite(connection).Options);
    public SessionTests() => connection.Open();
    public void Dispose() => connection.Dispose();

    static IdentityUser User(string name, string email) => new()
    {
        Id = name,
        UserName = name,
        NormalizedUserName = name.ToUpperInvariant(),
        Email = email,
        NormalizedEmail = email.Trim().ToUpperInvariant()
    };
    void Seed()
    {
        using var db = Open();
        db.Database.Migrate();
        db.Users.Add(User("a", "a@example.test"));
        db.Sessions.Add(new() { Id = "login", UserId = "a", LastActivity = clock.Millis });
        db.SaveChanges();
    }

    [Fact]
    public async Task ReadsDoNotRenewAndExpiredSessionCannotReturn()
    {
        Seed();
        var start = clock.Millis;
        for (int i = 1; i <= 4; i++)
        {
            using var db = Open();
            var sessions = new Sessions(db, clock);
            clock.Millis = start + i * 3600000 - 1;
            Assert.Equal(start, await sessions.Check("a", "login"));
            Assert.Null(await sessions.Touch("b", "login"));
        }
        clock.Millis++;
        using var reopened = Open();
        var later = new Sessions(reopened, clock);
        Assert.Null(await later.Touch("a", "login"));
        Assert.Empty(reopened.Sessions);
        clock.Millis = start;
        Assert.Null(await later.Check("a", "login"));
    }

    [Fact]
    public async Task ActiveSessionGetsFourHoursFromLastInteraction()
    {
        Seed();
        using (var db = Open())
        {
            clock.Millis += 14399999;
            Assert.Equal(clock.Millis, await new Sessions(db, clock).Touch("a", "login"));
        }
        using var reopened = Open();
        var later = new Sessions(reopened, clock);
        clock.Millis += 14399999;
        Assert.NotNull(await later.Check("a", "login"));
        clock.Millis++;
        Assert.Null(await later.Check("a", "login"));
    }

    [Fact]
    public void MigrationAbortsWithoutDeletingConflictingUsers()
    {
        using var db = Open();
        db.GetService<IMigrator>().Migrate("20261220121303_PrivateAccounts");
        db.Users.AddRange(User("first", "A@example.test"), User("second", " a@EXAMPLE.test "));
        db.SaveChanges();
        Assert.Throws<InvalidOperationException>(() => Accounts.CheckBeforeMigration(db, new UpperInvariantLookupNormalizer()));
        Assert.Equal(2, db.Users.Count());
        Assert.Single(db.Database.GetAppliedMigrations());
    }

    [Fact]
    public void EmailIndexProtectsDifferentUsernames()
    {
        using var db = Open();
        db.Database.Migrate();
        db.Users.Add(User("first", "A@example.test"));
        db.SaveChanges();
        db.Users.Add(User("second", "a@EXAMPLE.test"));
        Assert.Throws<DbUpdateException>(() => db.SaveChanges());
        Assert.Equal("first", db.Users.Single().Id);
    }
}

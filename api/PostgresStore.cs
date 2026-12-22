using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

public sealed class PostgresStore(DbContextOptions<PostgresStore> options) : Store(options), IDataProtectionKeyContext
{
    protected override void OnModelCreating(ModelBuilder model)
    {
        base.OnModelCreating(model);
        model.HasDefaultSchema("thread");
    }

    public static void Configure(DbContextOptionsBuilder options, string connection) =>
        options.UseNpgsql(connection, pg => pg.MigrationsHistoryTable("__EFMigrationsHistory", "thread"));

    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();
    public DbSet<Generation> Generations => Set<Generation>();
}

[Index(nameof(At))]
public sealed class Generation
{
    public long Id { get; set; }
    public required string OwnerId { get; set; }
    public DateTime At { get; set; }
}

// Only EF tooling uses this connection. Runtime credentials come from Render.
public sealed class PostgresDesign : IDesignTimeDbContextFactory<PostgresStore>
{
    public PostgresStore CreateDbContext(string[] args) => new(
        new DbContextOptionsBuilder<PostgresStore>().UseNpgsql("Host=localhost;Database=thread_design", pg => pg.MigrationsHistoryTable("__EFMigrationsHistory", "thread")).Options);
}

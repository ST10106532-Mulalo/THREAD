BEGIN READ ONLY;
SELECT current_user, has_schema_privilege('public','CREATE') AS public_create, has_schema_privilege('thread','CREATE') AS thread_create;
SELECT tablename, has_table_privilege(format('thread.%I',tablename),'SELECT') AS can_read,
has_table_privilege(format('thread.%I',tablename),'INSERT') AS can_insert,
has_table_privilege(format('thread.%I',tablename),'UPDATE') AS can_update,
has_table_privilege(format('thread.%I',tablename),'DELETE') AS can_delete FROM pg_tables WHERE schemaname='thread' ORDER BY 1;
SELECT sequencename, has_sequence_privilege(format('thread.%I',sequencename),'USAGE') AS can_use FROM pg_sequences WHERE schemaname='thread';
DO $$
BEGIN
  IF current_user <> 'thread_app' OR current_database() <> 'postgres'
     OR pg_has_role(current_user,'thread_migrator','MEMBER')
     OR has_database_privilege(current_user,current_database(),'CREATE')
     OR has_schema_privilege(current_user,'thread','CREATE')
     OR has_schema_privilege(current_user,'public','CREATE')
     OR has_table_privilege(current_user,'thread."__EFMigrationsHistory"','INSERT,UPDATE,DELETE,TRUNCATE')
     OR has_table_privilege(current_user,'thread."DataProtectionKeys"','UPDATE,DELETE,TRUNCATE')
     OR EXISTS (SELECT FROM pg_roles WHERE rolname=current_user AND
       (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication))
     OR EXISTS (SELECT FROM pg_tables WHERE schemaname='thread' AND tableowner <> 'thread_migrator')
     OR NOT EXISTS (SELECT FROM thread."__EFMigrationsHistory" WHERE "MigrationId"='20261222073811_Production')
  THEN RAISE EXCEPTION 'Role or schema check failed. Do not use this login until reviewed.';
  END IF;
END $$;
SELECT current_user, current_database(), "MigrationId" FROM thread."__EFMigrationsHistory";
SELECT tablename, tableowner FROM pg_tables WHERE schemaname='thread' ORDER BY 1;
SELECT 'PASS: restricted THREAD runtime' AS result;

COMMIT;

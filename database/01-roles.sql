BEGIN;
DO $$
BEGIN
  IF current_database() <> 'postgres' OR current_user <> 'postgres'
     OR to_regnamespace('thread') IS NOT NULL
     OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('thread_migrator','thread_app')) THEN
    RAISE EXCEPTION 'Expected an empty THREAD setup. Stop and inspect existing roles and schema.';
  END IF;
END $$;
CREATE ROLE thread_migrator LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
CREATE ROLE thread_app LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
GRANT thread_migrator TO postgres;
CREATE SCHEMA thread AUTHORIZATION thread_migrator;
REVOKE ALL ON SCHEMA thread FROM PUBLIC, anon, authenticated;
GRANT CONNECT ON DATABASE postgres TO thread_migrator, thread_app;
GRANT USAGE ON SCHEMA thread TO thread_app;
SET LOCAL password_encryption = 'scram-sha-256';
\password thread_migrator
\password thread_app
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('thread_app','thread_migrator')
      AND rolcanlogin AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
      AND has_database_privilege(rolname,'postgres','CONNECT')) <> 2
     OR pg_has_role('thread_app','thread_migrator','MEMBER')
     OR has_schema_privilege('thread_app','thread','CREATE')
     OR NOT has_schema_privilege('thread_app','thread','USAGE')
     OR has_schema_privilege('anon','thread','USAGE')
     OR has_schema_privilege('authenticated','thread','USAGE')
     OR NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='thread' AND pg_get_userbyid(nspowner)='thread_migrator')
  THEN RAISE EXCEPTION 'Unexpected privileges or ownership. Rolling back.'; END IF;
END $$;
COMMIT;
SELECT rolname, rolcanlogin, has_schema_privilege(rolname,'thread','USAGE') AS usage,
  has_schema_privilege(rolname,'thread','CREATE') AS can_create
FROM pg_roles WHERE rolname IN ('thread_app','thread_migrator');
SELECT nspname, pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname='thread';

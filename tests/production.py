"""Run after publishing to .local/prod/api. Uses a disposable TLS PostgreSQL cluster only."""
import base64
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
import time
from http.cookies import SimpleCookie

root = Path(__file__).resolve().parents[1]
api = root / ".local/prod/api"
env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("PG", "GEMINI_", "THREAD_", "RENDER"))}
env.update(PGHOST="127.0.0.1", PGPORT="55497", PGUSER="postgres", PGDATABASE="postgres",
           PGPASSWORD=secrets.token_hex(24), PORT="5197", THREAD_POSTGRES="true",
           RENDER_EXTERNAL_HOSTNAME="thread.example.test", THREAD_AI_DAY="1",
           HTTPS_PROXY="http://127.0.0.1:1", NO_PROXY="",
           GEMINI_API_KEY="disabled-for-test", ASPNETCORE_ENVIRONMENT="Production")
if os.name == "nt":
    env["PATH"] += r";C:\Program Files\PostgreSQL\16\bin;C:\Program Files\Git\usr\bin"
    os.environ["PATH"] = env["PATH"]


def run(*args, data=None):
    if args[0] == "pg_ctl":
        subprocess.run(args, cwd=work, env=env, check=True, stdout=log, stderr=log, timeout=90)
        return
    return subprocess.run(args, cwd=work, env=env, input=data, check=True,
                          capture_output=True, text=True, timeout=180).stdout.strip()


def sql(query):
    return run("psql", "-XAt", "-v", "ON_ERROR_STOP=1", data=query)


def request(path, body=None, expected=200, host="thread.example.test", proto="https", jar=None):
    headers = {"Host": host, "X-Forwarded-Proto": proto, "Content-Type": "application/json"}
    if jar is not None:
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in jar.items() if k.startswith("__Host-"))
        headers["X-Thread"] = jar.get("token", "")
    conn = http.client.HTTPConnection("127.0.0.1", 5197, timeout=45)
    conn.request("GET" if body is None else "POST", path, None if body is None else json.dumps(body), headers)
    res = conn.getresponse()
    raw = res.read()
    conn.close()
    assert res.status == expected, (path, res.status, expected, raw[:100])
    if jar is not None and res.status == 200:
        assert res.getheader("Strict-Transport-Security")
        for name, value in res.getheaders():
            if name.lower() == "set-cookie":
                assert "secure" in value.lower() and "httponly" in value.lower()
                jar.update({k: v.value for k, v in SimpleCookie(value).items()})
    if raw and "json" in res.getheader("Content-Type", ""):
        result = json.loads(raw)
        if path == "/session" and jar is not None:
            jar["token"] = result["token"]
        return result


def start():
    global server
    server = subprocess.Popen(["dotnet", "ThreadApi.dll"], cwd=api, env=env, stdout=log, stderr=log)
    for _ in range(120):
        if server.poll() is not None:
            raise RuntimeError("Server exited. See .local/production-test.log")
        try:
            request("/healthz", proto="")
            request("/readyz", proto="")
            return
        except ConnectionError:
            time.sleep(.5)
    raise TimeoutError("Startup")


def stop():
    if server and server.poll() is None:
        server.terminate()
        server.wait(timeout=15)


with tempfile.TemporaryDirectory(dir=root / ".local") as temp, (root / ".local/production-test.log").open("w") as log:
    work = Path(temp)
    shutil.copytree(root / "samples", api.parent / "samples", dirs_exist_ok=True)
    (work / "pw").write_text(env["PGPASSWORD"], encoding="ascii")
    run("initdb", "--no-sync", "-D", "db", "-U", "postgres", "-A", "scram-sha-256", "--pwfile=pw", "--encoding=UTF8", "--locale=C")
    for name in ("server", "keys"):
        run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
            "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
            "-keyout", name+".key", "-out", name+".crt")
        (work / (name+".key")).chmod(0o600)
    run("openssl", "pkcs12", "-export", "-inkey", "keys.key", "-in", "keys.crt",
        "-out", "keys.pfx", "-passout", "pass:")
    env["THREAD_KEY_PFX"] = base64.b64encode((work / "keys.pfx").read_bytes()).decode()
    with (work / "db/postgresql.conf").open("a") as conf:
        conf.write("\nssl=on\nssl_cert_file='../server.crt'\nssl_key_file='../server.key'\nlisten_addresses='127.0.0.1'\nport=55497\n")
    server = None
    run("pg_ctl", "-D", "db", "-l", "pg.log", "-w", "start")
    try:
        password = secrets.token_hex(24)
        def script(name):
            return (root / "database" / name).read_text(encoding="utf-8-sig")

        sql("CREATE ROLE anon; CREATE ROLE authenticated;")
        # Replace interactive psql password prompts only in this disposable cluster.
        sql("\n".join(line for line in script("01-roles.sql").splitlines() if not line.startswith(chr(92))))
        sql(f"ALTER ROLE thread_app PASSWORD '{password}';")
        sql('SET ROLE thread_migrator;\n' + script("02-migrate.sql"))
        sql('SET ROLE thread_app;\n' + script("04-check.sql"))
        env["THREAD_DATABASE_CA"] = str(work / "server.crt")
        env["THREAD_DATABASE"] = (f"Host=127.0.0.1;Port=55497;Database=postgres;Username=thread_app;"
                                  f"Password={password}")
        start()
        request("/", host="wrong.example.test", expected=403)
        request("/session", proto="http", expected=403)
        request("/register", {}, 403)
        jar = {}
        request("/session", jar=jar)
        pw = secrets.token_hex(15) + "A!2"
        form = dict(email=" Mulalo@example.test ", password=pw, confirm=pw, remember=True)
        request("/register", form, jar=jar)
        assert request("/session", jar=jar)["signedIn"]
        request("/api", expected=401)
        other = {}
        request("/session", jar=other)
        form["email"] = "MULALO@example.test"
        assert "already" in request("/register", form, 400, jar=other)["userMessage"]
        request("/api", dict(action="theme", id="dark", revision=0), jar=jar)
        board = request("/api", jar=jar)
        assert len(board["samples"]) == 5
        note = dict(text=board["samples"][0]["text"], date="2026-12-31")
        request("/api/analyse", dict(note, sample=0), jar=jar)
        # Route the first request to a closed loopback proxy. Even a failed attempt counts.
        assert sql('SELECT count(*) FROM thread."Generations"') == "0"
        request("/api/analyse", note, 400, jar=jar)
        assert sql('SELECT count(*) FROM thread."Generations"') == "1"
        assert "limit" in request("/api/analyse", note, 400, jar=jar)["userMessage"]
        assert sql("""SELECT count(*) FROM thread."DataProtectionKeys" WHERE "Xml" LIKE '%EncryptedData%'""") != "0"
        assert sql('SELECT count(*) FROM thread."__EFMigrationsHistory"') == "1"
        stop()
        start()
        assert request("/api", jar=jar)["board"]["dark"]
        assert "limit" in request("/api/analyse", note, 400, jar=jar)["userMessage"]
        sql('UPDATE thread."Sessions" SET "LastActivity" = 0')
        request("/api", expected=401, jar=jar)
        sql('ALTER TABLE thread."Spaces" RENAME TO unavailable')
        request("/readyz", expected=503)
        request("/healthz")
        print("PASS: PostgreSQL TLS, migrations, HTTPS, CSRF, registration, demos, quota, encrypted keys, restart, idle expiry and readiness")
    finally:
        stop()
        run("pg_ctl", "-D", "db", "-w", "stop", "-m", "fast")

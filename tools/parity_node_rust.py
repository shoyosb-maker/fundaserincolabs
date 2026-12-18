"""Paridad Node/Rust sobre copias SQLite temporales.

Uso: python tools/parity_node_rust.py [--suite core] [--rust-bin ruta]
Nunca usa la base real para escritura ni imprime secretos.
"""
import argparse, base64, hashlib, json, os, shutil, socket, sqlite3, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IGNORED_KEYS = {"actualizado", "updated", "creado", "creado_at", "created_at", "ultima_fecha", "cuando", "generado", "fecha", "ts", "updated_at", "ultimo_acceso", "expira", "timestamp", "keysUpdated", "voiceKeyUpdated", "updated_at", "ahora"}

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p

def fixture_db(tmp, name):
    d = os.path.join(tmp, name); os.makedirs(d)
    db = os.path.join(d, "crm.db")
    shutil.copy2(os.path.join(ROOT, "server", "data", "crm.db"), db)
    c = sqlite3.connect(db)
    salt = b"0123456789abcdef"
    dk = hashlib.scrypt(b"TestPass123!", salt=salt, n=16384, r=8, p=1, dklen=64)
    enc = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
    c.execute("UPDATE users SET password_hash=?, activo=1", (f"s1${enc(salt)}${enc(dk)}",))
    c.commit(); c.close()
    return d

def normalize(value, path=""):
    if isinstance(value, dict):
        return {k: normalize(v, path + "/" + k) for k, v in value.items() if k not in IGNORED_KEYS}
    if isinstance(value, list):
        return [normalize(v, path + f"/{i}") for i, v in enumerate(value)]
    if isinstance(value, str) and len(value) >= 19 and value[4:5] == "-" and value[10:11] == "T":
        return "<timestamp>"
    return value

def differences(a, b, path=""):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return [] if a == b else [(path, str(a)[:160], str(b)[:160])]
    if type(a) is not type(b): return [(path, str(a)[:160], str(b)[:160])]
    if isinstance(a, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b: out.append((path + "/" + k, "missing" if k not in a else str(a[k])[:80], "missing" if k not in b else str(b[k])[:80]))
            else: out.extend(differences(a[k], b[k], path + "/" + k))
        return out
    if isinstance(a, list):
        out = []
        if len(a) != len(b): out.append((path + "/length", str(len(a)), str(len(b))))
        for i, (x, y) in enumerate(zip(a, b)): out.extend(differences(x, y, path + f"/{i}"))
        return out
    return [] if a == b else [(path, str(a)[:160], str(b)[:160])]

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--suite", default="smoke"); ap.add_argument("--rust-bin", default=os.path.join(ROOT, "rust-backend", "target", "debug", "fundaserinco-rust.exe")); ap.add_argument("--max-diffs", type=int, default=30); args = ap.parse_args()
    if not os.path.exists(args.rust_bin): sys.exit("Falta binario Rust: " + args.rust_bin)
    tmp = tempfile.mkdtemp(prefix="fundaserinco_parity_"); procs = []
    try:
        # Arranca una vez Node sobre la copia base para aplicar sus migraciones de esquema/roles;
        # luego esa base ya migrada se copia intacta a ambos backends.
        base = fixture_db(tmp, "base"); env = os.environ.copy(); secret = "parity-local-secret-0123456789-abcdefgh"; env.update(AUTH_SECRET=secret, FILES_DIR=os.path.join(tmp, "files"), DRY_RUN="1")
        bp = free_port(); pre = subprocess.Popen(["node", os.path.join(ROOT, "server", "server.js")], cwd=ROOT, env={**env, "DB_PATH": os.path.join(base, "crm.db"), "PORT": str(bp)}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                try: urllib.request.urlopen(f"http://127.0.0.1:{bp}/api/health", timeout=1); break
                except Exception: time.sleep(.2)
        finally:
            pre.terminate()
            try: pre.wait(timeout=8)
            except Exception: pre.kill()
        nd, rd = fixture_db(tmp, "node"), fixture_db(tmp, "rust")
        for dst in (nd, rd):
            shutil.copy2(os.path.join(base, "crm.db"), os.path.join(dst, "crm.db"))
            for suffix in ("-wal", "-shm"):
                if os.path.exists(os.path.join(base, "crm.db" + suffix)): shutil.copy2(os.path.join(base, "crm.db" + suffix), os.path.join(dst, "crm.db" + suffix))
        ai_port = free_port(); ai_server = None
        if args.suite == "ai":
            class StubAI(BaseHTTPRequestHandler):
                def do_POST(self):
                    length = int(self.headers.get("Content-Length", "0")); self.rfile.read(length)
                    body = {"id": "chatcmpl-parity", "object": "chat.completion", "model": "qwen4-max", "choices": [{"index": 0, "message": {"role": "assistant", "content": "Conexión verificada con éxito."}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 12, "completion_tokens": 6, "total_tokens": 18}}
                    raw = json.dumps(body).encode(); self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(raw))); self.end_headers(); self.wfile.write(raw)
                def log_message(self, *a): pass
            ai_server = ThreadingHTTPServer(("127.0.0.1", ai_port), StubAI); threading.Thread(target=ai_server.serve_forever, daemon=True).start()
        for dst in (nd, rd):
            c = sqlite3.connect(os.path.join(dst, "crm.db"))
            for k, v in (("meta_app_secret", "parity-webhook-secret"), ("meta_verify_token", "verify-parity"), ("dry_run", "true")):
                c.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (k, v))
            if args.suite == "ai":
                for k, v in (("ai_provider", "qwen"), ("ai_key_qwen", "sk-parity-test-key"), ("qwen_base_url", f"http://127.0.0.1:{ai_port}/v1")):
                    c.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (k, v))
            c.commit(); c.close()
        pn, pr = free_port(), free_port()
        env_n = {**env, "DB_PATH": os.path.join(nd, "crm.db"), "PORT": str(pn)}
        env_r = {**env, "DB_PATH": os.path.join(rd, "crm.db"), "PORT": str(pr)}
        procs.append(subprocess.Popen(["node", os.path.join(ROOT, "server", "server.js")], cwd=ROOT, env=env_n, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        procs.append(subprocess.Popen([args.rust_bin], cwd=ROOT, env=env_r, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        for port in (pn, pr):
            for _ in range(100):
                try: urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1); break
                except Exception: time.sleep(.2)
            else: raise RuntimeError(f"Backend no arrancó en {port}")
        def login(port):
            req = urllib.request.Request(f"http://127.0.0.1:{port}/api/login", data=json.dumps({"usuario": "admin", "password": "TestPass123!"}).encode(), headers={"Content-Type": "application/json", "X-Forwarded-For": "10.1.0." + str(port % 200)})
            return urllib.request.urlopen(req, timeout=10).headers.get("Set-Cookie").split(";")[0]
        def rpc(port, cookie, method, payload):
            req = urllib.request.Request(f"http://127.0.0.1:{port}/api/rpc/{method}", data=json.dumps(payload).encode(), headers={"Content-Type": "application/json", "Cookie": cookie, "X-Forwarded-For": "10.1.0." + str(port % 200)})
            try:
                with urllib.request.urlopen(req, timeout=20) as r: return r.status, json.loads(r.read())
            except urllib.error.HTTPError as e:
                try: return e.code, json.loads(e.read())
                except Exception: return e.code, {"raw": e.read().decode(errors="replace")[:300]}
        cn, cr = login(pn), login(pr)
        core = [("aiConfig", {}), ("aiUsageData", {}), ("aiMarketStudyData", {}), ("metaData", {}), ("webhookInfo", {}), ("settingsData", {}), ("accountsList", {}), ("assignableUsers", {}), ("pipelineData", {}), ("quotesData", {}), ("analyticsData", {}), ("reportsData", {}), ("demosData", {}), ("projectsData", {}), ("libraryData", {}), ("agendaData", {}), ("usersData", {}), ("notificacionesData", {})]
        smoke = [("aiConfig", {}), ("aiUsageData", {}), ("metaData", {}), ("webhookInfo", {}), ("settingsData", {}), ("accountsList", {}), ("assignableUsers", {}), ("pipelineData", {}), ("quotesData", {}), ("demosData", {}), ("projectsData", {}), ("usersData", {})]
        write_checks = [
            ("metaSaveConfig", {"ownerId": "USR-MXMQ4NX862", "autoDeal": False, "ownerMode": "round"}),
            ("metaSaveConfig", {"ownerId": "USR-MXMQ4NX862", "autoDeal": True, "ownerMode": "fixed"}),
            ("metaSaveTemplate", {"key": "wa_bienvenida", "cuerpo": "Hola {{cliente}}, mensaje de paridad"}),
            ("saveDeal", {"cuenta": "Cliente Paridad", "contacto": "Ana", "valor": 125000}),
            ("pipelineData", {}),
            ("metaData", {}),
        ]
        passed = 0; failures = []
        if args.suite == "ai":
            checks = [("aiTest", {"provider": "qwen", "prompt": "Prueba de conexión"}), ("aiAgent", {"history": [{"role": "user", "content": "Hola"}], "entorno": "real", "attachments": []}),
                      ("aiClientSummary", {"id": "NO-EXISTE"}), ("aiExtractDocument", {"attachmentId": "NO-EXISTE"})]
        elif args.suite == "webhook":
            checks = []
            raw_body = json.dumps({"object": "whatsapp_business_account", "entry": [{"id": "WABA1", "changes": [{"field": "messages", "value": {"messaging_product": "whatsapp", "metadata": {"display_phone_number": "573001112233", "phone_number_id": "PHONE1"}, "contacts": [{"profile": {"name": "Cliente Paridad"}, "wa_id": "573001112233"}], "messages": [{"from": "573001112233", "id": "wamid.parity.1", "timestamp": "1700000000", "type": "text", "text": {"body": "Hola paridad"}}]}}]}]}, separators=(",", ":")).encode()
            def wh(port, raw_body):
                sig = "sha256=" + __import__("hmac").new(b"parity-webhook-secret", raw_body, hashlib.sha256).hexdigest()
                req = urllib.request.Request(f"http://127.0.0.1:{port}/api/webhooks/meta", data=raw_body, headers={"Content-Type": "application/json", "X-Hub-Signature-256": sig, "X-Forwarded-For": "10.9.0.1"})
                try:
                    with urllib.request.urlopen(req, timeout=15) as r: return r.status, r.read().decode()
                except urllib.error.HTTPError as e: return e.code, e.read().decode(errors="replace")
            a, b = wh(pn, raw_body), wh(pr, raw_body)
            diffs = []
            if a[0] != b[0]: diffs.append(("/status", str(a[0]), str(b[0])))
            diffs += differences(normalize(json.loads(a[1])), normalize(json.loads(b[1])))
            if diffs:
                failures.append(("webhook POST firmado", diffs)); print(f"FAIL webhook POST status {a[0]}/{b[0]}")
            else: passed += 1; print(f"PASS webhook POST firmado ({a[0]})")
            time.sleep(1.2)
            ra, rb = rpc(pn, cn, "webhookInfo", {}), rpc(pr, cr, "webhookInfo", {})
            # Solo se compara el último evento del webhook, no el estado global de conversaciones.
            ea = (ra[1].get("result", {}).get("eventos") or ra[1].get("result", {}).get("events") or [{}])[0]
            eb = (rb[1].get("result", {}).get("eventos") or rb[1].get("result", {}).get("events") or [{}])[0]
            diffs = differences(normalize(ea), normalize(eb))
            if diffs:
                failures.append(("webhookInfo", diffs)); print("FAIL webhookInfo")
            else: passed += 1; print("PASS webhookInfo")
        elif args.suite == "write": checks = write_checks
        elif args.suite == "core": checks = core
        else: checks = smoke
        if args.suite == "permissions":
            users = ["comercial.a", "gerente.c", "admin"]
            methods = [("settingsData", {}), ("usersData", {}), ("aiConfig", {}), ("aiSaveConfig", {"provider": "openai"}), ("metaSaveConfig", {"ownerId": ""}), ("saveDeal", {"cuenta": "Permiso", "valor": 1}), ("reportsData", {}), ("analyticsData", {})]
            def user_login(port, usuario):
                req = urllib.request.Request(f"http://127.0.0.1:{port}/api/login", data=json.dumps({"usuario": usuario, "password": "TestPass123!"}).encode(), headers={"Content-Type": "application/json", "X-Forwarded-For": "10.2.0." + str(port % 200)})
                return urllib.request.urlopen(req, timeout=10).headers.get("Set-Cookie").split(";")[0]
            for usuario in users:
                un, ur = user_login(pn, usuario), user_login(pr, usuario)
                for method, payload in methods:
                    a, b = rpc(pn, un, method, payload), rpc(pr, ur, method, payload)
                    label = f"{usuario}:{method}"
                    if a[0] != b[0]: failures.append((label, [("/status", str(a[0]), str(b[0]))])); print(f"FAIL {label} status {a[0]}/{b[0]}")
                    else: passed += 1; print(f"PASS {label} ({a[0]})")
        else:
            for method, payload in checks:
                a, b = rpc(pn, cn, method, payload), rpc(pr, cr, method, payload)
                diffs = []
                if a[0] != b[0]: diffs.append(("/status", str(a[0]), str(b[0])))
                diffs += differences(normalize(a[1]), normalize(b[1]))
                if diffs:
                    failures.append((method, diffs)); print(f"FAIL {method} status {a[0]}/{b[0]} diffs={len(diffs)}")
                else: passed += 1; print(f"PASS {method} ({a[0]})")
        for method, diffs in failures:
            print(f"\n[{method}]")
            for p, x, y in diffs[:args.max_diffs]: print(f"  {p}: NODE={x!r} RUST={y!r}")
        print(f"\nRESULTADO suite={args.suite}: {passed} PASS / {len(failures)} FAIL")
        sys.exit(1 if failures else 0)
    finally:
        if 'ai_server' in locals() and ai_server is not None: ai_server.shutdown(); ai_server.server_close()
        for p in procs:
            try: p.terminate(); p.wait(timeout=5)
            except Exception:
                try: p.kill()
                except Exception: pass
        for _ in range(20):
            try: shutil.rmtree(tmp); break
            except Exception: time.sleep(.2)

if __name__ == "__main__": main()

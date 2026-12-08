from __future__ import annotations

import calendar
import os
import hmac
import secrets
import logging
import hashlib
import html as html_lib
import base64
import platform
import sqlite3
import re
import threading
import time as monotonic_time
from collections import OrderedDict
import json
import urllib.parse
import urllib.request
import unicodedata
from contextlib import contextmanager
from datetime import date, datetime, timedelta, time
from zoneinfo import ZoneInfo
from pathlib import Path
from typing import Any, Optional
from uuid import uuid4
from project_registry import ensure_schema as ensure_project_schema, sync_project

from fastapi import FastAPI, HTTPException, Query, Request, Form, Response, Body
from fastapi.responses import FileResponse, RedirectResponse, JSONResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from functools import lru_cache
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent

def load_env_file() -> None:
    env_path = Path(os.getenv("PULSEOS_LOCAL_HOME") or BASE_DIR) / ".env"
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('\"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value
    except Exception:
        pass

load_env_file()
STATIC_DIR = BASE_DIR / "static"
ASSET_HASHES = json.loads((BASE_DIR / "asset-manifest.json").read_text(encoding="utf-8")) if (BASE_DIR / "asset-manifest.json").exists() else {}
DATA_DIR = Path(os.getenv("PULSEOS_LOCAL_HOME") or BASE_DIR) / "data"
DB_FILE = DATA_DIR / "agenda_gp.db"
DATABASE_MODE = (os.getenv("DATABASE_MODE") or os.getenv("MODO_DE_BANCO_DE_DADOS") or "sqlite").strip().lower()
DATABASE_URL = (os.getenv("DATABASE_URL") or "").strip()
OUTLOOK_SYNC_MIN_DATE = date(2026, 5, 18)
OUTLOOK_V21_AUTO_SYNC_LOCK = threading.Lock()
OUTLOOK_V21_AUTO_SYNC_STATE: dict[str, Any] = {
    "running": False,
    "last_started": "",
    "last_finished": "",
    "last_status": "idle",
    "last_message": "Aguardando sincronizao automtica.",
    "last_result": None,
    "last_error": "",
}


def outlook_sync_all_calendars_enabled() -> bool:
    value = normalize_text(os.getenv("OUTLOOK_SYNC_ALL_CALENDARS", "true")).lower()
    return value not in {"0", "false", "nao", "no", "no", "principal", "main"}




def outlook_sync_include_cancelled_enabled() -> bool:
    # A partir da v14.29.2, itens visveis no Outlook devem ser sincronizados
    # mesmo quando esto recusados/cancelados no calendrio, porque a tela deve
    # refletir o que o usurio enxerga no Outlook.
    value = normalize_text(os.getenv("OUTLOOK_SYNC_INCLUDE_CANCELLED", "true")).lower()
    return value not in {"0", "false", "nao", "no", "no"}


def outlook_sync_bruteforce_enabled() -> bool:
    # Fallback para capturar eventos recorrentes que o Restrict do Outlook pode
    # no expandir corretamente em alguns perfis corporativos.
    value = normalize_text(os.getenv("OUTLOOK_SYNC_BRUTEFORCE", "true")).lower()
    return value not in {"0", "false", "nao", "no", "no"}


def outlook_sync_max_items_per_calendar() -> int:
    try:
        return max(50, min(int(os.getenv("OUTLOOK_SYNC_MAX_ITEMS_PER_CALENDAR", "2500")), 20000))
    except Exception:
        return 2500


def outlook_sync_max_depth() -> int:
    try:
        return max(1, min(int(os.getenv("OUTLOOK_SYNC_MAX_DEPTH", "3")), 8))
    except Exception:
        return 3


def outlook_sync_max_calendars() -> int:
    try:
        return max(1, min(int(os.getenv("OUTLOOK_SYNC_MAX_CALENDARS", "25")), 100))
    except Exception:
        return 25


def outlook_sync_verbose_enabled() -> bool:
    value = normalize_text(os.getenv("OUTLOOK_SYNC_VERBOSE", "true")).lower()
    return value not in {"0", "false", "nao", "no", "no"}

def outlook_hide_classified_enabled() -> bool:
    value = normalize_text(os.getenv("OUTLOOK_SYNC_HIDE_CLASSIFIED", "false")).lower()
    return value in {"1", "true", "sim", "yes"}


def using_postgres() -> bool:
    return DATABASE_MODE in {"postgres", "postgresql", "supabase"} and bool(DATABASE_URL)


def outlook_live_enabled() -> bool:
    """Controla a leitura direta do Outlook Desktop via COM.

    Em produo no Render/Linux essa leitura no existe. Para evitar duplicidade
    quando as reunies j foram sincronizadas para o Supabase, o padro :
    - SQLite/local: ativo, preservando o comportamento antigo.
    - Postgres/Supabase: inativo, exceto quando OUTLOOK_LIVE_ENABLED=true.
    """
    if not OUTLOOK_INTEGRATION_READY:
        return False
    flag = (os.getenv("OUTLOOK_LIVE_ENABLED") or "").strip().lower()
    if flag in {"1", "true", "yes", "sim", "on"}:
        return True
    if flag in {"0", "false", "no", "nao", "no", "off"}:
        return False
    return not using_postgres()


def synced_outlook_mode() -> bool:
    return using_postgres() and not outlook_live_enabled()


def outlook_personal_sync_enabled() -> bool:
    if not OUTLOOK_INTEGRATION_READY:
        return False
    value = normalize_text(os.getenv("OUTLOOK_PERSONAL_SYNC_ENABLED", "true")).lower()
    return value not in {"0", "false", "nao", "no", "no", "off"}


def outlook_personal_calendar_name() -> str:
    return normalize_text(os.getenv("OUTLOOK_PERSONAL_CALENDAR_NAME", ""))


def outlook_personal_default_minutes() -> int:
    try:
        return max(15, min(int(os.getenv("OUTLOOK_PERSONAL_DEFAULT_MINUTES", "45")), 480))
    except Exception:
        return 45


def outlook_personal_subject_prefix() -> str:
    return normalize_text(os.getenv("OUTLOOK_PERSONAL_SUBJECT_PREFIX", "[Jackeline]"))

def outlook_browser_auto_sync_enabled() -> bool:
    if not OUTLOOK_INTEGRATION_READY:
        return False
    value = normalize_text(os.getenv("OUTLOOK_BROWSER_AUTO_SYNC_ENABLED", "true")).lower()
    return value not in {"0", "false", "nao", "no", "no", "off", "disabled"}


def outlook_browser_auto_sync_on_load_enabled() -> bool:
    if not OUTLOOK_INTEGRATION_READY:
        return False
    value = normalize_text(os.getenv("OUTLOOK_BROWSER_AUTO_SYNC_ON_LOAD", "true")).lower()
    return value not in {"0", "false", "nao", "no", "no", "off", "disabled"}


def outlook_browser_auto_sync_interval_minutes() -> int:
    try:
        return max(5, min(int(os.getenv("OUTLOOK_BROWSER_AUTO_SYNC_INTERVAL_MINUTES", "15")), 240))
    except Exception:
        return 15

def microsoft_graph_configured() -> bool:
    return graph_feature_enabled() and all(normalize_text(os.getenv(k)) for k in ["MICROSOFT_CLIENT_ID", "MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_SECRET", "MICROSOFT_REDIRECT_URI"])


def microsoft_graph_timezone() -> str:
    return normalize_text(os.getenv("MICROSOFT_GRAPH_TIMEZONE", "E. South America Standard Time")) or "E. South America Standard Time"


def microsoft_graph_scopes() -> str:
    return "offline_access User.Read Calendars.Read"


DONE_STATUSES = {
    "concluida", "concluda", "concluido", "concluído", "concluída",
    "cancelada", "cancelado", "arquivada", "finalizada",
    "participei", "nao participei", "não participei", "no participei",
}

APP_VERSION = "5.0.0-rc1-railway.1"
APP_ENV = os.getenv("AGENDA_GP_ENV", "production" if (os.getenv("RENDER") or os.getenv("RAILWAY_ENVIRONMENT_ID")) else "local")
PRODUCTION = APP_ENV.lower() != "local" or bool(os.getenv("RENDER") or os.getenv("RAILWAY_ENVIRONMENT_ID"))
if PRODUCTION and not using_postgres():
    raise RuntimeError("Producao exige DATABASE_MODE=postgres e DATABASE_URL configurada.")

DB_INITIALIZED = False
REPROGRAMACOES_SCHEMA_READY = False
PAUTAS_SCHEMA_READY = False
DB_INIT_LOCK = threading.Lock()
PG_POOL = None
PG_POOL_LOCK = threading.Lock()
PG_POOL_MAX = max(2, int(os.getenv("DB_POOL_MAX", "12")))
PG_POOL_SEMAPHORE = threading.BoundedSemaphore(PG_POOL_MAX)

app = FastAPI(title="Assistente de Projetos", version=APP_VERSION)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=4)


@app.exception_handler(Exception)
async def app_exception_handler(request: Request, exc: Exception):
    path = request.url.path
    if path.startswith(("/api", "/metricas/dados", "/agenda/dados", "/atividades", "/resumo", "/outlook")):
        logging.getLogger(__name__).exception("Erro interno em %s", path)
        return JSONResponse(status_code=500, content={"detail": "Erro interno do servidor.", "path": path})
    return Response("Internal Server Error", status_code=500, media_type="text/plain")


# ===== v14.30.31 - Autenticao simples por login/senha =====
AUTH_ENABLED = os.getenv("AGENDA_GP_AUTH_ENABLED", "1").strip().lower() not in {"0", "false", "no", "off"}
AUTH_USER = os.getenv("AGENDA_GP_USER", "jackeline").strip()
AUTH_PASSWORD = os.getenv("AGENDA_GP_PASSWORD", "").strip()
AUTH_SESSION_SECRET = os.getenv("AGENDA_GP_SESSION_SECRET", "").strip()
if AUTH_SESSION_SECRET in {"", "troque-este-segredo-em-producao", "troque-este-segredo-longo-e-aleatorio"} or len(AUTH_SESSION_SECRET) < 32:
    if PRODUCTION:
        raise RuntimeError("Configure AGENDA_GP_SESSION_SECRET com pelo menos 32 caracteres aleatorios.")
    AUTH_SESSION_SECRET = secrets.token_hex(32)
if PRODUCTION and (not AUTH_ENABLED or os.getenv("AGENDA_GP_SECURE_COOKIE", "0") != "1"):
    raise RuntimeError("Producao exige autenticacao e cookie seguro.")
AUTH_COOKIE_NAME = "agenda_gp_session"

# v27 - acesso delegado: permite que um usuário externo crie tarefas para a agenda principal
# sem visualizar a agenda completa. Configure no Render:
# AGENDA_GP_DELEGATE_USER / AGENDA_GP_DELEGATE_PASSWORD / AGENDA_GP_DELEGATE_NAME
DELEGATE_USER = os.getenv("AGENDA_GP_DELEGATE_USER", "").strip()
DELEGATE_PASSWORD = os.getenv("AGENDA_GP_DELEGATE_PASSWORD", "").strip()
DELEGATE_NAME = os.getenv("AGENDA_GP_DELEGATE_NAME", DELEGATE_USER or "Delegado").strip()
DELEGATE_ENABLED = False  # Legacy records are preserved, access is disabled.
DELEGATE_SOURCE_PREFIX = "Delegada"
DB_AUTH_ENABLED = os.getenv("AGENDA_GP_DB_AUTH_ENABLED", "1").strip().lower() not in {"0", "false", "no", "off"}
if PRODUCTION and not DB_AUTH_ENABLED:
    raise RuntimeError("Producao exige autenticacao pelo banco.")
PASSWORD_HASH_ITERATIONS = 180000


def auth_sign(value: str) -> str:
    value = f"{value}|{int(datetime.now().timestamp()) + 43200}"
    digest = hmac.new(AUTH_SESSION_SECRET.encode("utf-8"), value.encode("utf-8"), hashlib.sha256).hexdigest()
    raw = f"{value}.{digest}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("utf-8")


def auth_unsign(token: str) -> str:
    try:
        raw = base64.urlsafe_b64decode(token.encode("utf-8")).decode("utf-8")
        value, digest = raw.rsplit(".", 1)
        expected = hmac.new(AUTH_SESSION_SECRET.encode("utf-8"), value.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(digest, expected):
            return ""
        login, expires = value.rsplit("|", 1)
        return login if int(expires) > datetime.now().timestamp() else ""
    except Exception:
        return ""


def hash_password(password: str, salt: str | None = None) -> str:
    password = str(password or "")
    salt = salt or base64.urlsafe_b64encode(os.urandom(18)).decode("ascii")
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), PASSWORD_HASH_ITERATIONS)
    digest = base64.urlsafe_b64encode(dk).decode("ascii")
    return f"pbkdf2_sha256${PASSWORD_HASH_ITERATIONS}${salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    stored_hash = str(stored_hash or "")
    try:
        scheme, iter_s, salt, digest = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_s)
        dk = hashlib.pbkdf2_hmac("sha256", str(password or "").encode("utf-8"), salt.encode("utf-8"), iterations)
        expected = base64.urlsafe_b64encode(dk).decode("ascii")
        return hmac.compare_digest(expected, digest)
    except Exception:
        return False


def ensure_auth_tables_schema(conn: Any) -> None:
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS usuarios (
                id BIGSERIAL PRIMARY KEY,
                nome TEXT DEFAULT '',
                login TEXT UNIQUE NOT NULL,
                email TEXT DEFAULT '',
                senha_hash TEXT NOT NULL,
                perfil TEXT DEFAULT 'usuario',
                ativo INTEGER DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT '',
                ultimo_acesso_em TEXT DEFAULT ''
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS agenda_delegacoes (
                id BIGSERIAL PRIMARY KEY,
                dono_login TEXT NOT NULL,
                delegado_login TEXT NOT NULL,
                pode_criar_tarefa INTEGER DEFAULT 1,
                pode_ver_status INTEGER DEFAULT 1,
                pode_editar_tarefa_criada INTEGER DEFAULT 1,
                pode_cancelar_tarefa_criada INTEGER DEFAULT 1,
                ativo INTEGER DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS usuarios (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT DEFAULT '',
                login TEXT UNIQUE NOT NULL,
                email TEXT DEFAULT '',
                senha_hash TEXT NOT NULL,
                perfil TEXT DEFAULT 'usuario',
                ativo INTEGER DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT '',
                ultimo_acesso_em TEXT DEFAULT ''
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS agenda_delegacoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                dono_login TEXT NOT NULL,
                delegado_login TEXT NOT NULL,
                pode_criar_tarefa INTEGER DEFAULT 1,
                pode_ver_status INTEGER DEFAULT 1,
                pode_editar_tarefa_criada INTEGER DEFAULT 1,
                pode_cancelar_tarefa_criada INTEGER DEFAULT 1,
                ativo INTEGER DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
    ensure_table_columns(conn, "usuarios", {
        "nome": "TEXT DEFAULT ''", "login": "TEXT", "email": "TEXT DEFAULT ''", "senha_hash": "TEXT DEFAULT ''",
        "perfil": "TEXT DEFAULT 'usuario'", "ativo": "INTEGER DEFAULT 1", "criado_em": "TEXT DEFAULT ''",
        "atualizado_em": "TEXT DEFAULT ''", "ultimo_acesso_em": "TEXT DEFAULT ''",
    })
    ensure_table_columns(conn, "agenda_delegacoes", {
        "dono_login": "TEXT DEFAULT ''", "delegado_login": "TEXT DEFAULT ''", "pode_criar_tarefa": "INTEGER DEFAULT 1",
        "pode_ver_status": "INTEGER DEFAULT 1", "pode_editar_tarefa_criada": "INTEGER DEFAULT 1",
        "pode_cancelar_tarefa_criada": "INTEGER DEFAULT 1", "ativo": "INTEGER DEFAULT 1",
        "criado_em": "TEXT DEFAULT ''", "atualizado_em": "TEXT DEFAULT ''",
    })
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_login ON usuarios(login)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_agenda_delegacoes_dono ON agenda_delegacoes(dono_login)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_agenda_delegacoes_delegado ON agenda_delegacoes(delegado_login)")


def bootstrap_auth_users(conn: Any) -> None:
    ensure_auth_tables_schema(conn)
    timestamp = now_iso()
    auth_user = normalize_text(AUTH_USER or "admin")
    if auth_user:
        row = conn.execute("SELECT id FROM usuarios WHERE login = ?", (auth_user,)).fetchone()
        if not row and AUTH_PASSWORD and len(AUTH_PASSWORD) >= 12 and AUTH_PASSWORD != "troque-esta-senha":
            conn.execute(
                "INSERT INTO usuarios (nome, login, email, senha_hash, perfil, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (auth_user, auth_user, "", hash_password(AUTH_PASSWORD), "admin", 1, timestamp, timestamp),
            )
    if DELEGATE_ENABLED:
        delegate_login = normalize_text(DELEGATE_USER)
        row = conn.execute("SELECT id FROM usuarios WHERE login = ?", (delegate_login,)).fetchone()
        if not row:
            conn.execute(
                "INSERT INTO usuarios (nome, login, email, senha_hash, perfil, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (DELEGATE_NAME or delegate_login, delegate_login, "", hash_password(DELEGATE_PASSWORD), "delegado", 1, timestamp, timestamp),
            )
        exists = conn.execute(
            "SELECT id FROM agenda_delegacoes WHERE dono_login = ? AND delegado_login = ?",
            (auth_user, delegate_login),
        ).fetchone()
        if not exists and auth_user:
            conn.execute(
                """
                INSERT INTO agenda_delegacoes (dono_login, delegado_login, pode_criar_tarefa, pode_ver_status, pode_editar_tarefa_criada, pode_cancelar_tarefa_criada, ativo, criado_em, atualizado_em)
                VALUES (?, ?, 1, 1, 1, 1, 1, ?, ?)
                """,
                (auth_user, delegate_login, timestamp, timestamp),
            )


AUTH_USER_CACHE: dict[str, tuple[float, dict[str, Any] | None]] = {}
AUTH_USER_CACHE_TTL_SECONDS = 60.0

def clear_auth_user_cache(login: str | None = None) -> None:
    try:
        if login:
            AUTH_USER_CACHE.pop(normalize_text(login), None)
        else:
            AUTH_USER_CACHE.clear()
    except Exception:
        pass

def get_user_by_login(login: str) -> dict[str, Any] | None:
    login = normalize_text(login)
    if not login or not DB_AUTH_ENABLED:
        return None
    # Schema initialization belongs to init_db, not to every authentication read.
    # Never reuse account status across requests: revocations must take effect immediately.
    try:
        init_db()
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM usuarios WHERE login = ?", (login,)).fetchone()
            return dict(row) if row else None
    except Exception:
        logging.getLogger(__name__).exception("Falha na consulta de autenticacao")
        return None


def current_auth_user(request: Request) -> str:
    if not AUTH_ENABLED:
        return AUTH_USER
    token = request.cookies.get(AUTH_COOKIE_NAME, "")
    return auth_unsign(token)


def current_user_info(request: Request) -> dict[str, Any]:
    login = current_auth_user(request)
    user = get_user_by_login(login) if login else None
    return user if user and int(user.get("ativo") or 0) == 1 else {}


def user_profile(login: str) -> str:
    user = get_user_by_login(login) if login else None
    return normalize_text(user.get("perfil") or "usuario").lower() if user and int(user.get("ativo") or 0) == 1 else ""


def valid_auth_user(user: str) -> bool:
    return user_profile(user) in {"admin", "usuario"}


def is_admin_user_value(user: str) -> bool:
    return user_profile(user) == "admin"


def is_delegate_user_value(user: str) -> bool:
    return user_profile(user) == "delegado" or bool(DELEGATE_ENABLED and user == DELEGATE_USER)


def is_delegate_request(request: Request) -> bool:
    return is_delegate_user_value(current_auth_user(request))


def delegate_source_for(user: str) -> str:
    safe_user = normalize_text(user or DELEGATE_USER or "delegado")
    return f"{DELEGATE_SOURCE_PREFIX}:{safe_user}"


def is_authenticated(request: Request) -> bool:
    if not AUTH_ENABLED:
        return True
    user = current_auth_user(request)
    return bool(user and valid_auth_user(user))


def wants_json(request: Request) -> bool:
    path = request.url.path
    accept = request.headers.get("accept", "")
    return path.startswith(("/api", "/outlook", "/atividades", "/agenda", "/metricas/dados", "/resumo")) or "application/json" in accept


PUBLIC_PATH_PREFIXES = (
    "/api/outlook/local-sync",
    "/login",
    "/logout",
    "/health",
    "/versao",
    "/favicon.ico",
    "/manifest.webmanifest",
    "/static/favicon",
    "/static/app-icon",
    "/static/apple-touch-icon",
    "/static/manifest.webmanifest",
)


# Temporary containment: the legacy agenda and Graph storage are shared.
# Do not enable collaborative access until ownership checks exist across all routes.
COLLABORATION_READY = False
# Temporary freeze of shared external credentials until ownership migration.
OUTLOOK_INTEGRATION_READY = False  # Keep legacy local/automatic routes frozen.
GRAPH_ROUTES = {"/api/microsoft/login", "/api/microsoft/callback", "/api/microsoft/status", "/api/microsoft/sync"}
GRAPH_SYNC_LOCK = threading.Lock()
GRAPH_OAUTH_COOKIE = "pulseos_graph_oauth"

def graph_feature_enabled() -> bool:
    return AUTH_ENABLED and DB_AUTH_ENABLED and os.getenv("PULSEOS_GRAPH_ENABLED", "0") == "1" and bool(os.getenv("PULSEOS_GRAPH_OWNER_LOGIN", "").strip()) and bool(os.getenv("PULSEOS_GRAPH_OWNER_EMAIL", "").strip())

def graph_owner_login() -> str:
    return os.getenv("PULSEOS_GRAPH_OWNER_LOGIN", "").strip()

def graph_email_matches(email: str) -> bool:
    expected = os.getenv("PULSEOS_GRAPH_OWNER_EMAIL", "").strip().casefold()
    return bool(expected and email and email.strip().casefold() == expected)

def graph_oauth_state(request: Request, verifier: str, stamp: str) -> str:
    payload = "|".join((request.cookies.get(AUTH_COOKIE_NAME, ""), verifier, stamp))
    return hmac.new(AUTH_SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()


@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    path = request.url.path
    # Reject cross-site browser mutations, including legacy GET synchronization routes.
    if request.method not in {"GET", "HEAD", "OPTIONS"} or path in {"/outlook/sincronizar", "/outlook/v2/sincronizar", "/logout"}:
        origin = request.headers.get("origin")
        site = request.headers.get("sec-fetch-site", "")
        if site == "cross-site" or (origin and origin.rstrip("/") != str(request.base_url).rstrip("/")):
            return JSONResponse({"detail": "Origem da requisicao nao autorizada."}, status_code=403)
    if not OUTLOOK_INTEGRATION_READY and (path.startswith(("/api/microsoft/", "/api/outlook/", "/outlook/"))):
        # Status endpoints remain available to the authenticated UI; no external calls.
        if path not in GRAPH_ROUTES and path not in {"/outlook/v2/status", "/outlook/v2/auto-status"}:
            return JSONResponse({"detail": "Integração Outlook temporariamente suspensa para adequação de privacidade."}, status_code=503)
    if path in GRAPH_ROUTES:
        actor = current_auth_user(request) if AUTH_ENABLED else ""
        profile = await run_in_threadpool(user_profile, actor) if actor else ""
        if not actor or not profile:
            return JSONResponse({"detail": "Sessao nao autenticada."}, status_code=401)
        if profile != "admin" or (actor != graph_owner_login() and (path != "/api/microsoft/status" or bool(graph_owner_login()))):
            return JSONResponse({"detail": "Integracao restrita ao administrador titular."}, status_code=403)
        if path != "/api/microsoft/status" and not microsoft_graph_configured():
            return JSONResponse({"detail": "Microsoft Graph desabilitado ou nao configurado."}, status_code=503)
    if not AUTH_ENABLED:
        return await call_next(request)
    if path.startswith(("/api/delegado", "/api/admin/delegacoes", "/delegar-tarefas")) or path == "/static/delegar-tarefas.html":
        return JSONResponse({"detail": "Delegacao descontinuada."}, status_code=410)
    if path in PUBLIC_PATH_PREFIXES or path.startswith(("/static/favicon", "/static/app-icon", "/static/apple-touch-icon")):
        return await call_next(request)

    if path.startswith("/static/") and not path.endswith((".html", ".htm")):
        return await call_next(request)

    actor = current_auth_user(request)
    if path == "/api/auth/me" and actor:
        request.state.session_user = await run_in_threadpool(get_user_by_login, actor)
        user = request.state.session_user
        profile = normalize_text(user.get("perfil") or "usuario").lower() if user and int(user.get("ativo") or 0) == 1 else ""
    else:
        profile = await run_in_threadpool(user_profile, actor) if actor else ""
    if profile in {"admin", "usuario"}:
        admin = profile == "admin"
        if not admin and not COLLABORATION_READY and path not in {"/api/auth/me", "/colaborador", "/api/colaborador/agenda", "/api/colaborador/projetos"} and not re.fullmatch(r"/api/colaborador/agenda/[0-9a-f]{32}", path) and not (request.method in {"GET", "PATCH"} and re.fullmatch(r"/api/colaborador/projetos/[0-9a-f-]{36}", path)) and not (request.method == "GET" and path == "/api/colaborador/carteira"):
            return JSONResponse({"detail": "Acesso colaborativo temporariamente suspenso ate a segregacao dos dados."}, status_code=403)
        restricted = path.startswith(("/api/microsoft/", "/api/outlook/", "/outlook/", "/api/acompanhamentos/resgate-torniquetes/", "/api/agenda/recuperar-", "/api/agenda/debug-", "/api/agenda/linha-dia-resgate", "/recuperar-cards", "/static/recuperar-cards", "/static/pulseos-diagnostico", "/static/pulseos-importar", "/static/pulseos-resgate", "/api/caderno-executivo/diagnostico"))
        destructive = ((request.method == "DELETE" and not re.fullmatch(r"/api/colaborador/agenda/[0-9a-f]{32}", path)) or path in {"/api/agenda/excluir-item", "/api/agenda/arquivar-item"})
        if not admin and (restricted or destructive):
            return JSONResponse({"detail": "Operacao restrita ao administrador."}, status_code=403)
        # Usuário delegado só acessa a página/rotas de delegação, logout e assets estáticos.
        if profile == "delegado":
            delegate_allowed = (
                path.startswith("/delegar-tarefas")
                or path.startswith("/api/delegado")
                or path.startswith("/logout")
                or (path.startswith("/static/") and not path.endswith((".html", ".htm")))
            )
            if not delegate_allowed:
                if wants_json(request):
                    return JSONResponse({"detail": "Perfil delegado sem permissão para esta área."}, status_code=403)
                return RedirectResponse(url="/delegar-tarefas", status_code=303)
        response = await call_next(request)
        if request.method in {"POST", "PUT", "PATCH", "DELETE"} and 200 <= response.status_code < 400:
            route = getattr(request.scope.get("route"), "path", "unknown")
            try:
                await run_in_threadpool(record_audit_event, actor, request.method, route, response.status_code)
            except Exception:
                logging.getLogger(__name__).exception("Falha no registro de auditoria")
        return response

    if wants_json(request):
        return JSONResponse({"detail": "Sessão expirada ou não autenticada."}, status_code=401)

    next_url = request.url.path
    if request.url.query:
        next_url += "?" + request.url.query
    return RedirectResponse(url=f"/login?next={next_url}", status_code=303)


@app.middleware("http")
async def static_cache_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    try:
        path = request.url.path
        if path in {"/login", "/logout", "/admin", "/admin.html", "/colaborador"}:
            response.headers["Cache-Control"] = "private, no-store"
        if wants_json(request):
            response.headers["Cache-Control"] = "private, no-store"
        asset = path.removeprefix("/static/")
        if (path.startswith("/static/") and request.method in {"GET", "HEAD"}
                and response.status_code in {200, 304} and ASSET_HASHES.get(asset)
                and request.query_params.get("v") == ASSET_HASHES[asset]):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            return response
        if (path.startswith("/static/") and path.endswith((".html", ".htm"))) or path in ("/acompanhamentos", "/acompanhamentos.html") or path.endswith("/acompanhamentos.html") or path == "/static/acompanhamentos.js" or path == "/static/acompanhamentos-pendencias.js" or path == "/static/acompanhamentos-standalone.js" or path == "/static/acompanhamentos.html":
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
        elif path.startswith("/static/") and not path.endswith((".html", ".htm")):
            response.headers.setdefault("Cache-Control", "public, max-age=300, must-revalidate")
        elif path.endswith((".html", ".htm")) or path in ("/", "/agenda-executiva", "/acompanhamentos", "/reprogramacoes", "/metricas"):
            response.headers.setdefault("Cache-Control", "private, no-store")
    except Exception:
        pass
    return response


# Bounded, process-local login rate limit. Never trust client-supplied forwarding headers.
LOGIN_LIMIT = 10
LOGIN_WINDOW = 300
LOGIN_BUCKETS = OrderedDict()
LOGIN_LIMIT_LOCK = threading.Lock()

def allow_login_attempt(request: Request) -> bool:
    key = request.client.host if request.client else "unknown"
    now = monotonic_time.monotonic()
    with LOGIN_LIMIT_LOCK:
        start, count = LOGIN_BUCKETS.get(key, (now, 0))
        if now - start >= LOGIN_WINDOW:
            start, count = now, 0
        if count >= LOGIN_LIMIT:
            return False
        LOGIN_BUCKETS[key] = (start, count + 1)
        LOGIN_BUCKETS.move_to_end(key)
        while len(LOGIN_BUCKETS) > 4096:
            LOGIN_BUCKETS.popitem(last=False)
        return True


@app.get("/login", include_in_schema=False)
def login_page(erro: str = ""):
    page = (STATIC_DIR / "login.html").read_text(encoding="utf-8")
    messages = {"1": "Usuario ou senha incorretos, ou acesso inativo.", "2": "Falha interna na autenticacao. Consulte o terminal do servidor."}
    message = messages.get(erro, "")
    banner = f'<p role="alert" style="color:#ffb4b4;background:#412631;padding:12px;border-radius:8px">{message}</p>' if message else ""
    return HTMLResponse(page.replace("<!-- LOGIN_ERROR -->", banner), headers={"Cache-Control": "no-store"})


@app.post("/login", include_in_schema=False)
def login_submit(request: Request, usuario: str = Form(""), senha: str = Form(""), next: str = Form("/")):
    if not allow_login_attempt(request):
        return HTMLResponse("Muitas tentativas de acesso. Tente novamente em cinco minutos.", status_code=429, headers={"Retry-After": str(LOGIN_WINDOW), "Cache-Control": "no-store"})
    usuario = normalize_text(usuario)
    senha = str(senha or "")
    if len(usuario) > 254 or len(senha) > 1024:
        return RedirectResponse(url="/login?erro=1", status_code=303)

    authenticated_user = ""
    if DB_AUTH_ENABLED:
        try:
            init_db()
            with get_conn() as conn:
                row = conn.execute("SELECT * FROM usuarios WHERE login = ? AND ativo = 1", (usuario,)).fetchone()
                if row and dict(row).get("perfil") in {"admin", "usuario"} and verify_password(senha, dict(row).get("senha_hash", "")):
                    authenticated_user = usuario
                    conn.execute("UPDATE usuarios SET ultimo_acesso_em = ? WHERE login = ?", (now_iso(), usuario))
        except Exception:
            logging.getLogger(__name__).exception("Falha interna na autenticacao")
            return RedirectResponse(url="/login?erro=2", status_code=303)

    if not authenticated_user:
        return RedirectResponse(url="/login?erro=1", status_code=303)

    target_url = next or "/"
    if not target_url.startswith("/") or target_url.startswith("//") or "\\" in target_url or any(ord(c) < 32 for c in target_url):
        target_url = "/"
    if user_profile(authenticated_user) == "usuario":
        target_url = "/colaborador"
    if is_delegate_user_value(authenticated_user):
        target_url = "/delegar-tarefas"

    redirect = RedirectResponse(url=target_url, status_code=303)
    secure_cookie = os.getenv("AGENDA_GP_SECURE_COOKIE", "0").strip().lower() in {"1", "true", "yes", "on"}
    redirect.set_cookie(
        key=AUTH_COOKIE_NAME,
        value=auth_sign(authenticated_user),
        httponly=True,
        samesite="lax",
        secure=secure_cookie,
        max_age=60 * 60 * 12,
    )
    return redirect


@app.get("/logout", include_in_schema=False)
def logout():
    redirect = RedirectResponse(url="/login?saiu=1", status_code=303)
    redirect.delete_cookie(AUTH_COOKIE_NAME)
    return redirect


@app.get("/api/auth/me")
def auth_me(request: Request):
    info = getattr(request.state, "session_user", None) if hasattr(request.state, "session_user") else current_user_info(request)
    if info and int(info.get("ativo") or 0) != 1:
        info = None
    if not info:
        raise HTTPException(status_code=401, detail="Sessão expirada ou não autenticada.")
    perfil = normalize_text(info.get("perfil") or "usuario").lower()
    return {
        "ok": True,
        "login": normalize_text(info.get("login")),
        "nome": normalize_text(info.get("nome") or info.get("login")),
        "email": normalize_text(info.get("email")),
        "perfil": perfil,
        "ativo": int(info.get("ativo") or 0),
        "is_admin": perfil == "admin",
    }




@app.get("/health")
def health_check():
    if PRODUCTION:
        try:
            with get_conn() as conn:
                conn.execute("SELECT 1 AS ok").fetchone()
        except Exception:
            return JSONResponse({"status": "erro", "version": APP_VERSION}, status_code=503)
    return {
        "status": "ok",
        "app": "Assistente de Projetos",
        "version": APP_VERSION,
        "environment": APP_ENV,
        "database_mode": "postgres" if using_postgres() else "sqlite",
        "database_configured": bool(DATABASE_URL) if using_postgres() else bool(DB_FILE),
        "database_exists": True if using_postgres() else DB_FILE.exists(),
        "outlook_live_enabled": outlook_live_enabled(),
        "python": platform.python_version(),
    }


@app.get("/versao")
def versao():
    return {
        "versao": APP_VERSION,
        "nome": "Assistente de Projetos",
        "baseline": "PulseOS V4213 - identidade consistente e transicao entre modulos",
    }


class AtividadeCreate(BaseModel):
    data: str
    hora_inicio: str = ""
    hora_fim: str = ""
    titulo: str
    tipo: str = ""
    status: str = "Planejada"
    prioridade: str = "Mdia"
    projeto: str = ""
    pessoas: str = ""
    outlook_emails: str = ""
    descricao: str = ""
    objetivo: str = ""
    pauta: str = ""
    decisao_esperada: str = ""
    checklist: str = ""
    proximo_passo: str = ""
    teams_link: str = ""
    recorrente: bool = False
    frequencia_recorrencia: str = ""
    ocorrencias_recorrencia: int = Field(default=1, ge=1, le=60)


class StatusUpdate(BaseModel):
    status: str


class AnotacoesUpdate(BaseModel):
    anotacoes: str = ""


class AgendaItemActionRequest(BaseModel):
    atividade_id: Optional[int] = None
    id: str = ""
    outlook_entry_id: str = ""
    titulo: str = ""
    projeto: str = ""
    tipo: str = ""
    status: str = ""
    data: str = ""
    hora: str = ""
    loose_key: str = ""
    motivo: str = ""


class PautaReuniãoCreate(BaseModel):
    titulo: str
    data: str
    pauta: str = ""
    anotacoes: str = ""
    status: str = "Aberta"
    atividade_id: Optional[int] = None
    origem: str = ""


class PautaReuniãoUpdate(BaseModel):
    titulo: str = ""
    data: str = ""
    pauta: str = ""
    anotacoes: str = ""
    status: str = "Aberta"
    atividade_id: Optional[int] = None
    origem: str = ""


class ReuniãoRastreadaCreate(BaseModel):
    projeto: str
    titulo_reunião: str
    tipo_reunião: str = "Regra de negcio"
    area_principal: str = ""
    marco_afetado: str = ""
    status: str = "Ativa"


class ReprogramacaoCreate(BaseModel):
    reunião_id: Optional[int] = None
    projeto: Optional[str] = None
    titulo_reunião: Optional[str] = None
    tipo_registro: str = "Reprogramao de reunio"
    tipo_reunião: str = "Regra de negcio"
    area_principal: str = ""
    marco_afetado: str = ""
    data_original: str
    nova_data: str = ""
    data_pendente: bool = False
    solicitante: str = ""
    area_solicitante: str = ""
    justificativa: str
    dias_impacto_cronograma: int = 0
    impacto_cronograma: str = "Mdio"
    observacoes: str = ""
    evidencia: str = ""
    status: str = "Registrada"


class TextoRequest(BaseModel):
    texto: str
    acao: str = ""
    tom: str = "profissional"


class OutlookDeleteRequest(BaseModel):
    entry_id: str = ""


class OutlookParticipacaoRequest(BaseModel):
    entry_id: str = ""
    classificacao: str = ""
    data_reunião: str = ""
    titulo: str = ""
    atividade_id: Optional[int] = None


class OutlookSyncRequest(BaseModel):
    data: str = ""
    inicio: str = ""
    fim: str = ""
    dias_anteriores: int = Field(default=7, ge=0, le=365)
    dias_futuros: int = Field(default=30, ge=0, le=365)
    trazer_reunioes: bool = True
    sincronizar_agenda_pessoal: bool = True


class OutlookLocalSyncEvent(BaseModel):
    outlook_entry_id: str
    data: str
    hora_inicio: str = ""
    hora_fim: str = ""
    titulo: str
    tipo: str = "Reunião"
    status: str = "Agendada"
    prioridade: str = "Média"
    projeto: str = ""
    pessoas: str = ""
    descricao: str = ""
    teams_link: str = ""
    recorrente: bool = False
    frequencia_recorrencia: str = "Outlook"


class OutlookLocalSyncPayload(BaseModel):
    source: str = "outlook_desktop_local"
    machine: str = ""
    user: str = ""
    synced_at: str = ""
    inicio: str = ""
    fim: str = ""
    events: list[OutlookLocalSyncEvent] = Field(default_factory=list)


def now_iso() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def parse_date(value: str) -> date:
    raw = normalize_text(value).strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Data inválida: valor vazio")
    raw = raw[:10]
    formats = ("%Y-%m-%d", "%d/%m/%Y")
    for fmt in formats:
        try:
            return datetime.strptime(raw, fmt).date()
        except Exception:
            pass
    raise HTTPException(status_code=400, detail=f"Data inválida: {value}")


def normalize_request_date(value: Any) -> str:
    return parse_date(str(value)).isoformat()


def add_months(data_iso: str, months: int = 1) -> str:
    base = parse_date(data_iso)
    month = base.month - 1 + months
    year = base.year + month // 12
    month = month % 12 + 1
    day = min(base.day, calendar.monthrange(year, month)[1])
    return date(year, month, day).isoformat()


def next_recurrence_date(data_iso: str, frequencia: str, index: int) -> str:
    freq = (frequencia or "Semanal").strip().lower()
    if "di" in freq:
        return (parse_date(data_iso) + timedelta(days=index)).isoformat()
    if "mens" in freq:
        return add_months(data_iso, index)
    return (parse_date(data_iso) + timedelta(days=7 * index)).isoformat()


def is_done(status: str) -> bool:
    value = normalize_text(status).strip().lower()
    replacements = {
        "á": "a", "à": "a", "â": "a", "ã": "a",
        "é": "e", "ê": "e",
        "í": "i",
        "ó": "o", "ô": "o", "õ": "o",
        "ú": "u",
        "ç": "c",
    }
    value_ascii = "".join(replacements.get(ch, ch) for ch in value)
    value_ascii = value_ascii.encode("ascii", "ignore").decode("ascii")
    return value in DONE_STATUSES or value_ascii in DONE_STATUSES


class PostgresCursor:
    def __init__(self, cursor: Any):
        self.cursor = cursor
        self.rowcount = getattr(cursor, "rowcount", -1)
        self.lastrowid: Optional[int] = None

    def fetchall(self) -> list[Any]:
        return list(self.cursor.fetchall())

    def fetchone(self) -> Any:
        return self.cursor.fetchone()


class PostgresConnection:
    def __init__(self, conn: Any):
        self.conn = conn

    def execute(self, sql: str, params: Any = None) -> PostgresCursor:
        cur = self.conn.cursor()

        def convert_sqlite_sql_to_psycopg2(query: str) -> tuple[str, int]:
            # Converte placeholders SQLite (?) para psycopg2 (%s) e escapa
            # percentuais literais. Isso evita o erro:
            # "not all arguments converted during string formatting".
            out: list[str] = []
            in_single = False
            i = 0
            qmarks = 0
            while i < len(query):
                ch = query[i]
                if ch == "'":
                    out.append(ch)
                    if i + 1 < len(query) and query[i + 1] == "'":
                        out.append("'")
                        i += 2
                        continue
                    in_single = not in_single
                elif ch == "?" and not in_single:
                    out.append("%s")
                    qmarks += 1
                elif ch == "%":
                    out.append("%%")
                else:
                    out.append(ch)
                i += 1
            return "".join(out), qmarks

        def normalize_params(values: Any) -> tuple[Any, ...]:
            if values is None:
                return tuple()
            if isinstance(values, tuple):
                return values
            if isinstance(values, list):
                return tuple(values)
            # Evita tuple('2026-06-03') virar 10 parâmetros e quebrar o psycopg2.
            return (values,)

        sql_pg, placeholder_count = convert_sqlite_sql_to_psycopg2(sql)
        sql_pg = sql_pg.replace("COALESCE(hora_inicio, '')", "COALESCE(hora_inicio::text, '')")
        sql_pg = sql_pg.replace("COALESCE(data_reunião, '')", "COALESCE(data_reunião::text, '')")
        values = normalize_params(params)
        if placeholder_count <= 0:
            cur.execute(sql.replace("COALESCE(hora_inicio, '')", "COALESCE(hora_inicio::text, '')").replace("COALESCE(data_reunião, '')", "COALESCE(data_reunião::text, '')"))
        else:
            cur.execute(sql_pg, values)
        wrapper = PostgresCursor(cur)
        wrapper.rowcount = getattr(cur, "rowcount", -1)
        # UPDATE/DDL sem retorno não precisam manter cursor aberto; isso reduz
        # pressão no pool em páginas que fazem muitas consultas sequenciais.
        if getattr(cur, "description", None) is None:
            try:
                cur.close()
            except Exception:
                pass
        return wrapper

    def commit(self) -> None:
        self.conn.commit()

    def close(self) -> None:
        self.conn.close()


def get_postgres_pool():
    global PG_POOL
    if PG_POOL is not None:
        return PG_POOL
    try:
        from psycopg2.pool import ThreadedConnectionPool  # type: ignore
        from psycopg2.extras import RealDictCursor  # type: ignore
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Driver PostgreSQL no instalado. Execute: pip install -r requirements.txt") from exc
    # Pool controlado para Render/Supabase. O semáforo evita estourar conexões quando várias telas chamam APIs ao mesmo tempo.
    with PG_POOL_LOCK:
        if PG_POOL is None:
            minimum = max(1, min(PG_POOL_MAX, int(os.getenv("DB_POOL_MIN", "2"))))
            PG_POOL = ThreadedConnectionPool(minimum, PG_POOL_MAX, dsn=DATABASE_URL, cursor_factory=RealDictCursor, connect_timeout=10)
    return PG_POOL


@contextmanager
def get_conn():
    if using_postgres():
        pool = get_postgres_pool()
        acquired = PG_POOL_SEMAPHORE.acquire(timeout=float(os.getenv("DB_POOL_WAIT_SECONDS", "15")))
        if not acquired:
            raise HTTPException(status_code=503, detail="Banco ocupado no momento. Tente novamente em alguns segundos.")
        conn = None
        try:
            conn = pool.getconn()
            wrapper = PostgresConnection(conn)
            try:
                yield wrapper
                wrapper.commit()
            except Exception:
                try:
                    conn.rollback()
                except Exception:
                    pass
                raise
        finally:
            if conn is not None:
                try:
                    pool.putconn(conn)
                except Exception:
                    try:
                        conn.close()
                    except Exception:
                        pass
            PG_POOL_SEMAPHORE.release()
        return

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_FILE, timeout=10)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 10000")
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()


def ensure_table_columns(conn: Any, table_name: str, required_columns: dict[str, str]) -> None:
    if using_postgres():
        rows = conn.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ?",
            (table_name,),
        ).fetchall()
        existing = {row["column_name"] for row in rows}
        for column_name, column_sql in required_columns.items():
            if column_name not in existing:
                conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_sql}")
        return

    existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table_name})").fetchall()}
    for column_name, column_sql in required_columns.items():
        if column_name not in existing:
            conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_sql}")



def ensure_pautas_reunioes_schema(conn: Any) -> None:
    """Garante a estrutura da tabela de pautas em bancos j existentes.

    v14.30.7 refora a migrao porque algumas bases podem ter sido criadas com
    `arquivada` como boolean. O backend padroniza `arquivada` como INTEGER 0/1
    para ser compatvel com SQLite e PostgreSQL via o wrapper atual.
    """
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pautas_reunioes (
                id BIGSERIAL PRIMARY KEY,
                titulo TEXT NOT NULL,
                data DATE NOT NULL,
                pauta TEXT DEFAULT '',
                anotacoes TEXT DEFAULT '',
                status TEXT DEFAULT 'Aberta',
                arquivada INTEGER DEFAULT 0,
                criado_em TEXT,
                atualizado_em TEXT,
                arquivado_em TEXT,
                atividade_id INTEGER,
                origem TEXT DEFAULT 'Manual'
            )
            """
        )
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pautas_reunioes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                titulo TEXT NOT NULL,
                data TEXT NOT NULL,
                pauta TEXT DEFAULT '',
                anotacoes TEXT DEFAULT '',
                status TEXT DEFAULT 'Aberta',
                arquivada INTEGER DEFAULT 0,
                criado_em TEXT,
                atualizado_em TEXT,
                arquivado_em TEXT,
                atividade_id INTEGER,
                origem TEXT DEFAULT 'Manual'
            )
            """
        )

    ensure_table_columns(conn, "pautas_reunioes", {
        "titulo": "TEXT DEFAULT ''",
        "data": "DATE" if using_postgres() else "TEXT",
        "pauta": "TEXT DEFAULT ''",
        "anotacoes": "TEXT DEFAULT ''",
        "status": "TEXT DEFAULT 'Aberta'",
        "arquivada": "INTEGER DEFAULT 0",
        "criado_em": "TEXT DEFAULT ''",
        "atualizado_em": "TEXT DEFAULT ''",
        "arquivado_em": "TEXT DEFAULT ''",
        "atividade_id": "INTEGER",
        "origem": "TEXT DEFAULT 'Manual'",
    })

    if using_postgres():
        # Corrige bases em que arquivada foi criada como boolean.
        try:
            rows = conn.execute(
                """
                SELECT data_type
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = 'pautas_reunioes'
                  AND column_name = 'arquivada'
                """
            ).fetchall()
            data_type = normalize_text(rows[0]["data_type"]).lower() if rows else ""
            if data_type and data_type not in {"integer", "bigint", "smallint"}:
                conn.execute(
                    """
                    ALTER TABLE pautas_reunioes
                    ALTER COLUMN arquivada TYPE integer
                    USING CASE
                        WHEN arquivada::text IN ('true', 't', '1', 'yes', 'sim') THEN 1
                        ELSE 0
                    END
                    """
                )
                conn.execute("ALTER TABLE pautas_reunioes ALTER COLUMN arquivada SET DEFAULT 0")
        except Exception:
            # Se a converso falhar, os endpoints ainda retornaro detail legvel.
            pass

    conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_data ON pautas_reunioes(data)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_status ON pautas_reunioes(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_atividade_id ON pautas_reunioes(atividade_id)")

def ensure_pautas_reunioes_ready() -> None:
    """Executa a migracao da tabela de pautas apenas uma vez por processo."""
    global PAUTAS_SCHEMA_READY
    init_db()
    if PAUTAS_SCHEMA_READY:
        return
    with DB_INIT_LOCK:
        if PAUTAS_SCHEMA_READY:
            return
        with get_conn() as conn:
            ensure_pautas_reunioes_schema(conn)
        PAUTAS_SCHEMA_READY = True



def ensure_reprogramacoes_schema(conn: Any) -> None:
    """Garante as tabelas de rastreabilidade de reprogramaes."""
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS reunioes_rastreadas (
                id BIGSERIAL PRIMARY KEY,
                projeto TEXT NOT NULL,
                titulo_reunião TEXT NOT NULL,
                tipo_reunião TEXT DEFAULT '',
                area_principal TEXT DEFAULT '',
                marco_afetado TEXT DEFAULT '',
                status TEXT DEFAULT 'Ativa',
                criado_em TEXT,
                atualizado_em TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS reprogramacoes (
                id BIGSERIAL PRIMARY KEY,
                reunião_id INTEGER NOT NULL,
                reuniao_id INTEGER NOT NULL,
                tipo_registro TEXT DEFAULT 'Reprogramao de reunio',
                data_original DATE NOT NULL,
                nova_data DATE NOT NULL,
                solicitante TEXT DEFAULT '',
                area_solicitante TEXT DEFAULT '',
                justificativa TEXT NOT NULL,
                dias_deslocados INTEGER DEFAULT 0,
                dias_impacto_cronograma INTEGER DEFAULT 0,
                impacto_cronograma TEXT DEFAULT 'Mdio',
                observacoes TEXT DEFAULT '',
                evidencia TEXT DEFAULT '',
                status TEXT DEFAULT 'Registrada',
                criado_em TEXT,
                atualizado_em TEXT
            )
            """
        )
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS reunioes_rastreadas (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                projeto TEXT NOT NULL,
                titulo_reunião TEXT NOT NULL,
                tipo_reunião TEXT DEFAULT '',
                area_principal TEXT DEFAULT '',
                marco_afetado TEXT DEFAULT '',
                status TEXT DEFAULT 'Ativa',
                criado_em TEXT,
                atualizado_em TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS reprogramacoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                reunião_id INTEGER NOT NULL,
                reuniao_id INTEGER NOT NULL,
                tipo_registro TEXT DEFAULT 'Reprogramao de reunio',
                data_original TEXT NOT NULL,
                nova_data TEXT NOT NULL,
                solicitante TEXT DEFAULT '',
                area_solicitante TEXT DEFAULT '',
                justificativa TEXT NOT NULL,
                dias_deslocados INTEGER DEFAULT 0,
                dias_impacto_cronograma INTEGER DEFAULT 0,
                impacto_cronograma TEXT DEFAULT 'Mdio',
                observacoes TEXT DEFAULT '',
                evidencia TEXT DEFAULT '',
                status TEXT DEFAULT 'Registrada',
                criado_em TEXT,
                atualizado_em TEXT
            )
            """
        )

    ensure_table_columns(conn, "reunioes_rastreadas", {
        "projeto": "TEXT DEFAULT ''",
        "titulo_reunião": "TEXT DEFAULT ''",
        "titulo_reuniao": "TEXT DEFAULT ''",
        "tipo_reunião": "TEXT DEFAULT ''",
        "tipo_reuniao": "TEXT DEFAULT ''",
        "area_principal": "TEXT DEFAULT ''",
        "marco_afetado": "TEXT DEFAULT ''",
        "status": "TEXT DEFAULT 'Ativa'",
        "criado_em": "TEXT DEFAULT ''",
        "atualizado_em": "TEXT DEFAULT ''",
    })
    if using_postgres():
        try:
            conn.execute("ALTER TABLE reunioes_rastreadas ALTER COLUMN titulo_reuniao SET DEFAULT ''")
            conn.execute("ALTER TABLE reunioes_rastreadas ALTER COLUMN titulo_reunião SET DEFAULT ''")
            conn.execute("ALTER TABLE reunioes_rastreadas ALTER COLUMN tipo_reuniao SET DEFAULT ''")
            conn.execute("ALTER TABLE reunioes_rastreadas ALTER COLUMN tipo_reunião SET DEFAULT ''")
            conn.execute("UPDATE reunioes_rastreadas SET titulo_reuniao = COALESCE(NULLIF(titulo_reuniao,''), titulo_reunião, '')")
            conn.execute("UPDATE reunioes_rastreadas SET titulo_reunião = COALESCE(NULLIF(titulo_reunião,''), titulo_reuniao, '')")
            conn.execute("UPDATE reunioes_rastreadas SET tipo_reuniao = COALESCE(NULLIF(tipo_reuniao,''), tipo_reunião, '')")
            conn.execute("UPDATE reunioes_rastreadas SET tipo_reunião = COALESCE(NULLIF(tipo_reunião,''), tipo_reuniao, '')")
        except Exception:
            pass
    ensure_table_columns(conn, "reprogramacoes", {
        "reunião_id": "INTEGER",
        "reuniao_id": "INTEGER",
        "tipo_registro": "TEXT DEFAULT 'Reprogramao de reunio'",
        "data_original": "DATE" if using_postgres() else "TEXT DEFAULT ''",
        "nova_data": "DATE" if using_postgres() else "TEXT DEFAULT ''",
        "data_pendente": "INTEGER DEFAULT 0",
        "solicitante": "TEXT DEFAULT ''",
        "area_solicitante": "TEXT DEFAULT ''",
        "justificativa": "TEXT DEFAULT ''",
        "dias_deslocados": "INTEGER DEFAULT 0",
        "dias_impacto_cronograma": "INTEGER DEFAULT 0",
        "impacto_cronograma": "TEXT DEFAULT 'Mdio'",
        "observacoes": "TEXT DEFAULT ''",
        "evidencia": "TEXT DEFAULT ''",
        "status": "TEXT DEFAULT 'Registrada'",
        "criado_em": "TEXT DEFAULT ''",
        "atualizado_em": "TEXT DEFAULT ''",
    })
    # Compatibilidade Supabase/Postgres: bases antigas podem ter criado a coluna
    # sem acento (reuniao_id), enquanto versões recentes passaram a usar
    # reunião_id. Mantemos as duas preenchidas para evitar violação de NOT NULL
    # e para os relatórios continuarem funcionando em bancos já existentes.
    try:
        conn.execute("UPDATE reprogramacoes SET reunião_id = COALESCE(NULLIF(reunião_id, 0), reuniao_id) WHERE (reunião_id IS NULL OR reunião_id = 0) AND reuniao_id IS NOT NULL")
        conn.execute("UPDATE reprogramacoes SET reuniao_id = COALESCE(NULLIF(reuniao_id, 0), reunião_id) WHERE (reuniao_id IS NULL OR reuniao_id = 0) AND reunião_id IS NOT NULL")
    except Exception:
        pass
    conn.execute("CREATE INDEX IF NOT EXISTS idx_reunioes_rastreadas_projeto ON reunioes_rastreadas(projeto)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_reprogramacoes_reunião_id ON reprogramacoes(reunião_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_reprogramacoes_reuniao_id ON reprogramacoes(reuniao_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_reprogramacoes_datas ON reprogramacoes(data_original, nova_data)")


def ensure_reprogramacoes_ready() -> None:
    global REPROGRAMACOES_SCHEMA_READY
    init_db()
    if REPROGRAMACOES_SCHEMA_READY:
        return
    with DB_INIT_LOCK:
        if REPROGRAMACOES_SCHEMA_READY:
            return
        with get_conn() as conn:
            ensure_reprogramacoes_schema(conn)
        REPROGRAMACOES_SCHEMA_READY = True


def reprogramacao_date_diff(data_original: str, nova_data: str) -> int:
    try:
        return max(0, (parse_date(nova_data) - parse_date(data_original)).days)
    except Exception:
        return 0


def reunião_row_to_item(row: Any) -> dict[str, Any]:
    item = dict(row)
    # Compatibilidade Supabase/Postgres: algumas versões antigas criaram colunas
    # sem acento (titulo_reuniao/tipo_reuniao), enquanto o backend novo usa
    # titulo_reunião/tipo_reunião. Mantemos ambas sincronizadas para não violar
    # NOT NULL e para a tela sempre receber o título correto.
    item["titulo_reunião"] = normalize_text(item.get("titulo_reunião") or item.get("titulo_reuniao"))
    item["titulo_reuniao"] = normalize_text(item.get("titulo_reuniao") or item.get("titulo_reunião"))
    item["tipo_reunião"] = normalize_text(item.get("tipo_reunião") or item.get("tipo_reuniao"))
    item["tipo_reuniao"] = normalize_text(item.get("tipo_reuniao") or item.get("tipo_reunião"))
    for key in ["projeto", "area_principal", "marco_afetado", "status", "criado_em", "atualizado_em"]:
        item[key] = normalize_text(item.get(key))
    try:
        item["id"] = int(item.get("id"))
    except Exception:
        pass
    return item


def reprogramacao_row_to_item(row: Any) -> dict[str, Any]:
    item = dict(row)
    for key in ["tipo_registro", "solicitante", "area_solicitante", "justificativa", "impacto_cronograma", "observacoes", "evidencia", "status", "criado_em", "atualizado_em"]:
        item[key] = normalize_text(item.get(key))
    item["data_original"] = normalize_db_date(item.get("data_original"))
    item["nova_data"] = normalize_db_date(item.get("nova_data"))
    item["reunião_id"] = item.get("reunião_id") or item.get("reuniao_id")
    item["reuniao_id"] = item.get("reuniao_id") or item.get("reunião_id")
    for key in ["id", "reunião_id", "reuniao_id", "dias_deslocados", "dias_impacto_cronograma"]:
        try:
            item[key] = int(item.get(key) or 0)
        except Exception:
            item[key] = 0
    return item


def init_db() -> None:
    global DB_INITIALIZED
    if DB_INITIALIZED:
        return
    with DB_INIT_LOCK:
        if DB_INITIALIZED:
            return
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        with get_conn() as conn:
            if using_postgres():
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS atividades (
                        id BIGSERIAL PRIMARY KEY,
                        data DATE NOT NULL,
                        hora_inicio TIME,
                        hora_fim TIME,
                        titulo TEXT NOT NULL,
                        tipo TEXT,
                        status TEXT DEFAULT 'Planejada',
                        prioridade TEXT DEFAULT 'Mdia',
                        projeto TEXT,
                        pessoas TEXT,
                        outlook_emails TEXT,
                        descricao TEXT,
                        anotacoes TEXT DEFAULT '',
                        objetivo TEXT,
                        pauta TEXT,
                        decisao_esperada TEXT,
                        checklist TEXT,
                        proximo_passo TEXT,
                        teams_link TEXT,
                        fonte TEXT DEFAULT 'Local',
                        outlook_entry_id TEXT DEFAULT '',
                        outlook_last_sync TEXT DEFAULT '',
                        personal_outlook_entry_id TEXT DEFAULT '',
                        personal_outlook_last_sync TEXT DEFAULT '',
                        recorrente INTEGER DEFAULT 0,
                        frequencia_recorrencia TEXT,
                        ocorrencias_recorrencia INTEGER DEFAULT 1,
                        recorrencia_grupo TEXT DEFAULT '',
                        recorrencia_indice INTEGER DEFAULT 0,
                        criado_em TEXT,
                        atualizado_em TEXT
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS outlook_concluidas (
                        entry_id TEXT PRIMARY KEY,
                        concluido_em TEXT,
                        classificacao TEXT DEFAULT '',
                        data_reunião DATE,
                        titulo TEXT DEFAULT ''
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS agenda_excluidas (
                        entry_id TEXT PRIMARY KEY,
                        excluido_em TEXT,
                        titulo TEXT DEFAULT '',
                        data_reunião DATE,
                        motivo TEXT DEFAULT 'excluido_usuario'
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS outlook_graph_tokens (
                        id INTEGER PRIMARY KEY,
                        access_token TEXT DEFAULT '',
                        refresh_token TEXT DEFAULT '',
                        expires_at TEXT DEFAULT '',
                        scope TEXT DEFAULT '',
                        token_type TEXT DEFAULT '',
                        usuario_email TEXT DEFAULT '',
                        criado_em TEXT DEFAULT '',
                        atualizado_em TEXT DEFAULT ''
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS pautas_reunioes (
                        id BIGSERIAL PRIMARY KEY,
                        titulo TEXT NOT NULL,
                        data DATE NOT NULL,
                        pauta TEXT DEFAULT '',
                        anotacoes TEXT DEFAULT '',
                        status TEXT DEFAULT 'Aberta',
                        arquivada INTEGER DEFAULT 0,
                        criado_em TEXT,
                        atualizado_em TEXT,
                        arquivado_em TEXT,
                        atividade_id INTEGER,
                        origem TEXT DEFAULT 'Manual'
                    )
                    """
                )
                ensure_table_columns(conn, "atividades", {
                    "hora_inicio": "TIME", "hora_fim": "TIME", "outlook_emails": "TEXT DEFAULT ''", "anotacoes": "TEXT DEFAULT ''",
                    "objetivo": "TEXT DEFAULT ''", "pauta": "TEXT DEFAULT ''", "decisao_esperada": "TEXT DEFAULT ''",
                    "checklist": "TEXT DEFAULT ''", "proximo_passo": "TEXT DEFAULT ''", "teams_link": "TEXT DEFAULT ''",
                    "fonte": "TEXT DEFAULT 'Local'", "outlook_entry_id": "TEXT DEFAULT ''", "outlook_last_sync": "TEXT DEFAULT ''",
                    "personal_outlook_entry_id": "TEXT DEFAULT ''", "personal_outlook_last_sync": "TEXT DEFAULT ''",
                    "recorrente": "INTEGER DEFAULT 0", "frequencia_recorrencia": "TEXT DEFAULT ''",
                    "ocorrencias_recorrencia": "INTEGER DEFAULT 1", "recorrencia_grupo": "TEXT DEFAULT ''", "recorrencia_indice": "INTEGER DEFAULT 0", "criado_em": "TEXT DEFAULT ''", "atualizado_em": "TEXT DEFAULT ''",
                    "arquivada": "INTEGER DEFAULT 0", "arquivado_em": "TEXT DEFAULT ''",
                    "linked_entity_type": "TEXT DEFAULT ''", "linked_entity_id": "INTEGER DEFAULT 0",
                    "linked_entity_label": "TEXT DEFAULT ''", "linked_acompanhamento_id": "INTEGER DEFAULT 0",
                    "usuario_login": "TEXT DEFAULT ''", "criado_por_login": "TEXT DEFAULT ''", "delegado_para_login": "TEXT DEFAULT ''",
                    "concluido_em": "TEXT DEFAULT ''", "concluido_por": "TEXT DEFAULT ''",
                    "resumo_encerramento": "TEXT DEFAULT ''", "licoes_aprendidas": "TEXT DEFAULT ''", "status_final": "TEXT DEFAULT ''",
                })
                ensure_table_columns(conn, "outlook_concluidas", {
                    "concluido_em": "TEXT DEFAULT ''", "classificacao": "TEXT DEFAULT ''", "data_reunião": "DATE", "titulo": "TEXT DEFAULT ''",
                })
                ensure_table_columns(conn, "agenda_excluidas", {
                    "excluido_em": "TEXT DEFAULT ''", "titulo": "TEXT DEFAULT ''", "data_reunião": "DATE", "motivo": "TEXT DEFAULT 'excluido_usuario'",
                })
                ensure_table_columns(conn, "outlook_graph_tokens", {
                    "access_token": "TEXT DEFAULT ''", "refresh_token": "TEXT DEFAULT ''", "expires_at": "TEXT DEFAULT ''",
                    "scope": "TEXT DEFAULT ''", "token_type": "TEXT DEFAULT ''", "usuario_email": "TEXT DEFAULT ''",
                    "criado_em": "TEXT DEFAULT ''", "atualizado_em": "TEXT DEFAULT ''",
                })
                ensure_table_columns(conn, "pautas_reunioes", {
                    "titulo": "TEXT DEFAULT ''", "data": "DATE", "pauta": "TEXT DEFAULT ''", "anotacoes": "TEXT DEFAULT ''",
                    "status": "TEXT DEFAULT 'Aberta'", "arquivada": "INTEGER DEFAULT 0", "criado_em": "TEXT DEFAULT ''",
                    "atualizado_em": "TEXT DEFAULT ''", "arquivado_em": "TEXT DEFAULT ''",
                    "atividade_id": "INTEGER", "origem": "TEXT DEFAULT 'Manual'",
                })
                conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_data ON pautas_reunioes(data)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_status ON pautas_reunioes(status)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_atividade_id ON pautas_reunioes(atividade_id)")
                ensure_pautas_reunioes_schema(conn)
                ensure_reprogramacoes_schema(conn)
                ensure_acompanhamento_pontos_focais_schema(conn)
                ensure_acompanhamento_pontos_focais_v2_schema(conn)
                ensure_acompanhamento_pendencias_schema(conn)
                ensure_acompanhamento_marcos_schema(conn)
                ensure_acompanhamento_gestao_schema(conn)
                ensure_acompanhamento_painel_schema(conn)
                ensure_project_schema(conn)
                for project_row in conn.execute("SELECT * FROM atividades WHERE LOWER(COALESCE(tipo, '')) LIKE '%acomp%' OR LOWER(COALESCE(fonte, '')) LIKE '%acompanh%'").fetchall():
                    sync_project(conn, project_row, now_iso())
                bootstrap_auth_users(conn)
                conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_atividades_outlook_entry_id ON atividades(outlook_entry_id) WHERE outlook_entry_id IS NOT NULL AND outlook_entry_id <> ''")
            # Performance: índices leves para telas principais e Acompanhamentos.
            # Não alteram dados; apenas reduzem tempo de leitura em Render/SQLite/PostgreSQL.
            try:
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_data ON atividades(data)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_tipo ON atividades(tipo)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_status ON atividades(status)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_arquivada ON atividades(arquivada)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_atualizado_em ON atividades(atualizado_em)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_titulo_data ON atividades(titulo, data)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_data_titulo ON atividades(data, titulo)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_outlook_lookup ON atividades(outlook_entry_id)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_agenda_excluidas_entry_lookup ON agenda_excluidas(entry_id)")
            except Exception:
                pass
            # Se o Render estiver usando PostgreSQL, encerra aqui.
            # Abaixo deste ponto ficam apenas comandos SQLite, como AUTOINCREMENT.
            if using_postgres():
                conn.commit()
                DB_INITIALIZED = True
                return

                # Performance: índices leves para telas principais e Acompanhamentos.
                # Não alteram dados; apenas reduzem tempo de leitura em Render/SQLite/PostgreSQL.
                try:
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_data ON atividades(data)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_tipo ON atividades(tipo)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_status ON atividades(status)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_arquivada ON atividades(arquivada)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_atualizado_em ON atividades(atualizado_em)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_titulo_data ON atividades(titulo, data)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_data_titulo ON atividades(data, titulo)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_outlook_lookup ON atividades(outlook_entry_id)")
                    conn.execute("CREATE INDEX IF NOT EXISTS idx_agenda_excluidas_entry_lookup ON agenda_excluidas(entry_id)")
                except Exception:
                    pass
                DB_INITIALIZED = True
                return

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS atividades (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    data TEXT NOT NULL,
                    hora_inicio TEXT,
                    hora_fim TEXT,
                    titulo TEXT NOT NULL,
                    tipo TEXT,
                    status TEXT DEFAULT 'Planejada',
                    prioridade TEXT DEFAULT 'Mdia',
                    projeto TEXT,
                    pessoas TEXT,
                    outlook_emails TEXT,
                    descricao TEXT,
                    anotacoes TEXT DEFAULT '',
                    objetivo TEXT,
                    pauta TEXT,
                    decisao_esperada TEXT,
                    checklist TEXT,
                    proximo_passo TEXT,
                    teams_link TEXT,
                    fonte TEXT DEFAULT 'Local',
                    outlook_entry_id TEXT DEFAULT '',
                    outlook_last_sync TEXT DEFAULT '',
                    recorrente INTEGER DEFAULT 0,
                    frequencia_recorrencia TEXT,
                    ocorrencias_recorrencia INTEGER DEFAULT 1,
                    recorrencia_grupo TEXT DEFAULT '',
                    recorrencia_indice INTEGER DEFAULT 0,
                    criado_em TEXT,
                    atualizado_em TEXT
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS outlook_concluidas (
                    entry_id TEXT PRIMARY KEY,
                    concluido_em TEXT
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS agenda_excluidas (
                    entry_id TEXT PRIMARY KEY,
                    excluido_em TEXT,
                    titulo TEXT DEFAULT '',
                    data_reunião TEXT DEFAULT '',
                    motivo TEXT DEFAULT 'excluido_usuario'
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS pautas_reunioes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    titulo TEXT NOT NULL,
                    data TEXT NOT NULL,
                    pauta TEXT DEFAULT '',
                    anotacoes TEXT DEFAULT '',
                    status TEXT DEFAULT 'Aberta',
                    arquivada INTEGER DEFAULT 0,
                    criado_em TEXT,
                    atualizado_em TEXT,
                    arquivado_em TEXT
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS outlook_graph_tokens (
                    id INTEGER PRIMARY KEY,
                    access_token TEXT DEFAULT '',
                    refresh_token TEXT DEFAULT '',
                    expires_at TEXT DEFAULT '',
                    scope TEXT DEFAULT '',
                    token_type TEXT DEFAULT '',
                    usuario_email TEXT DEFAULT '',
                    criado_em TEXT DEFAULT '',
                    atualizado_em TEXT DEFAULT ''
                )
                """
            )
            ensure_table_columns(conn, "atividades", {
                "hora_inicio": "TEXT", "hora_fim": "TEXT", "outlook_emails": "TEXT DEFAULT ''", "anotacoes": "TEXT DEFAULT ''",
                "objetivo": "TEXT DEFAULT ''", "pauta": "TEXT DEFAULT ''", "decisao_esperada": "TEXT DEFAULT ''",
                "checklist": "TEXT DEFAULT ''", "proximo_passo": "TEXT DEFAULT ''", "teams_link": "TEXT DEFAULT ''",
                "fonte": "TEXT DEFAULT 'Local'", "outlook_entry_id": "TEXT DEFAULT ''", "outlook_last_sync": "TEXT DEFAULT ''",
                "recorrente": "INTEGER DEFAULT 0", "frequencia_recorrencia": "TEXT DEFAULT ''",
                "ocorrencias_recorrencia": "INTEGER DEFAULT 1", "recorrencia_grupo": "TEXT DEFAULT ''", "recorrencia_indice": "INTEGER DEFAULT 0", "criado_em": "TEXT DEFAULT ''", "atualizado_em": "TEXT DEFAULT ''",
                "arquivada": "INTEGER DEFAULT 0", "arquivado_em": "TEXT DEFAULT ''",
                "linked_entity_type": "TEXT DEFAULT ''", "linked_entity_id": "INTEGER DEFAULT 0",
                "linked_entity_label": "TEXT DEFAULT ''", "linked_acompanhamento_id": "INTEGER DEFAULT 0",
                "usuario_login": "TEXT DEFAULT ''", "criado_por_login": "TEXT DEFAULT ''", "delegado_para_login": "TEXT DEFAULT ''",
                "concluido_em": "TEXT DEFAULT ''", "concluido_por": "TEXT DEFAULT ''",
                "resumo_encerramento": "TEXT DEFAULT ''", "licoes_aprendidas": "TEXT DEFAULT ''", "status_final": "TEXT DEFAULT ''",
            })
            ensure_table_columns(conn, "outlook_concluidas", {
                "classificacao": "TEXT DEFAULT ''", "data_reunião": "TEXT DEFAULT ''", "titulo": "TEXT DEFAULT ''",
            })
            ensure_table_columns(conn, "agenda_excluidas", {
                "excluido_em": "TEXT DEFAULT ''", "titulo": "TEXT DEFAULT ''", "data_reunião": "TEXT DEFAULT ''", "motivo": "TEXT DEFAULT 'excluido_usuario'",
            })
            ensure_table_columns(conn, "outlook_graph_tokens", {
                "access_token": "TEXT DEFAULT ''", "refresh_token": "TEXT DEFAULT ''", "expires_at": "TEXT DEFAULT ''",
                "scope": "TEXT DEFAULT ''", "token_type": "TEXT DEFAULT ''", "usuario_email": "TEXT DEFAULT ''",
                "criado_em": "TEXT DEFAULT ''", "atualizado_em": "TEXT DEFAULT ''",
            })
            ensure_table_columns(conn, "pautas_reunioes", {
                "titulo": "TEXT DEFAULT ''", "data": "TEXT DEFAULT ''", "pauta": "TEXT DEFAULT ''", "anotacoes": "TEXT DEFAULT ''",
                "status": "TEXT DEFAULT 'Aberta'", "arquivada": "INTEGER DEFAULT 0", "criado_em": "TEXT DEFAULT ''",
                "atualizado_em": "TEXT DEFAULT ''", "arquivado_em": "TEXT DEFAULT ''",
            })
            conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_data ON pautas_reunioes(data)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_status ON pautas_reunioes(status)")
            conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_atividades_outlook_entry_id ON atividades(outlook_entry_id) WHERE outlook_entry_id IS NOT NULL AND outlook_entry_id <> ''")
            ensure_acompanhamento_pontos_focais_schema(conn)
            ensure_acompanhamento_pontos_focais_v2_schema(conn)
            ensure_acompanhamento_pendencias_schema(conn)
            ensure_acompanhamento_marcos_schema(conn)
            ensure_acompanhamento_gestao_schema(conn)
            ensure_acompanhamento_painel_schema(conn)
            ensure_project_schema(conn)
            for project_row in conn.execute("SELECT * FROM atividades WHERE LOWER(COALESCE(tipo, '')) LIKE '%acomp%' OR LOWER(COALESCE(fonte, '')) LIKE '%acompanh%'").fetchall():
                sync_project(conn, project_row, now_iso())
            bootstrap_auth_users(conn)
            conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_data ON atividades(data)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_data_titulo ON atividades(data, titulo)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_status ON atividades(status)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_atividades_arquivada ON atividades(arquivada)")

        DB_INITIALIZED = True


def ensure_acompanhamento_marcos_schema(conn: Any) -> None:
    """Marcos do projeto e histórico imutável de reprogramações de data fim."""
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_marcos (
                id BIGSERIAL PRIMARY KEY,
                atividade_id BIGINT NOT NULL,
                marco TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'A fazer',
                data_inicio DATE NULL,
                data_fim_original DATE NULL,
                data_fim DATE NULL,
                ordem INTEGER NOT NULL DEFAULT 0,
                ativo BOOLEAN NOT NULL DEFAULT TRUE,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_marcos_reprogramacoes (
                id BIGSERIAL PRIMARY KEY,
                marco_id BIGINT NOT NULL,
                atividade_id BIGINT NOT NULL,
                data_fim_anterior DATE NULL,
                data_fim_nova DATE NULL,
                justificativa TEXT NOT NULL,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_marcos", {
            "atividade_id": "BIGINT NOT NULL",
            "marco": "TEXT NOT NULL DEFAULT ''",
            "status": "TEXT NOT NULL DEFAULT 'A fazer'",
            "data_inicio": "DATE NULL",
            "data_fim_original": "DATE NULL",
            "data_fim": "DATE NULL",
            "ordem": "INTEGER NOT NULL DEFAULT 0",
            "ativo": "BOOLEAN NOT NULL DEFAULT TRUE",
            "criado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
            "atualizado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        })
        ensure_table_columns(conn, "acompanhamento_marcos_reprogramacoes", {
            "marco_id": "BIGINT NOT NULL",
            "atividade_id": "BIGINT NOT NULL",
            "data_fim_anterior": "DATE NULL",
            "data_fim_nova": "DATE NULL",
            "justificativa": "TEXT NOT NULL DEFAULT ''",
            "criado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        })
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_marcos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                atividade_id INTEGER NOT NULL,
                marco TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'A fazer',
                data_inicio TEXT DEFAULT '',
                data_fim_original TEXT DEFAULT '',
                data_fim TEXT DEFAULT '',
                ordem INTEGER NOT NULL DEFAULT 0,
                ativo INTEGER NOT NULL DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_marcos_reprogramacoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                marco_id INTEGER NOT NULL,
                atividade_id INTEGER NOT NULL,
                data_fim_anterior TEXT DEFAULT '',
                data_fim_nova TEXT DEFAULT '',
                justificativa TEXT NOT NULL DEFAULT '',
                criado_em TEXT DEFAULT ''
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_marcos", {
            "atividade_id": "INTEGER NOT NULL",
            "marco": "TEXT NOT NULL DEFAULT ''",
            "status": "TEXT NOT NULL DEFAULT 'A fazer'",
            "data_inicio": "TEXT DEFAULT ''",
            "data_fim_original": "TEXT DEFAULT ''",
            "data_fim": "TEXT DEFAULT ''",
            "ordem": "INTEGER NOT NULL DEFAULT 0",
            "ativo": "INTEGER NOT NULL DEFAULT 1",
            "criado_em": "TEXT DEFAULT ''",
            "atualizado_em": "TEXT DEFAULT ''",
        })
        ensure_table_columns(conn, "acompanhamento_marcos_reprogramacoes", {
            "marco_id": "INTEGER NOT NULL",
            "atividade_id": "INTEGER NOT NULL",
            "data_fim_anterior": "TEXT DEFAULT ''",
            "data_fim_nova": "TEXT DEFAULT ''",
            "justificativa": "TEXT NOT NULL DEFAULT ''",
            "criado_em": "TEXT DEFAULT ''",
        })
    ensure_table_columns(conn, "acompanhamento_marcos", {"data_inicio_original": "DATE NULL" if using_postgres() else "TEXT NULL"})
    # Existing start dates cannot be reconstructed reliably; capture only new milestones.
    # Atividades filhas: tabela propria, sem misturar com a Agenda Executiva.
    # Exclusoes usam ativo = 0 / FALSE para preservar o historico.
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_marcos_atividades (
                id BIGSERIAL PRIMARY KEY,
                marco_id BIGINT NOT NULL,
                titulo TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'A fazer',
                prioridade TEXT NOT NULL DEFAULT 'Média',
                responsavel TEXT NOT NULL DEFAULT '',
                data_inicio DATE NULL,
                data_fim DATE NULL,
                ordem INTEGER NOT NULL DEFAULT 0,
                ativo BOOLEAN NOT NULL DEFAULT TRUE,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_marcos_atividades", {
            "marco_id": "BIGINT NOT NULL",
            "titulo": "TEXT NOT NULL DEFAULT ''",
            "status": "TEXT NOT NULL DEFAULT 'A fazer'",
            "prioridade": "TEXT NOT NULL DEFAULT 'Média'",
            "responsavel": "TEXT NOT NULL DEFAULT ''",
            "data_inicio": "DATE NULL",
            "data_fim": "DATE NULL",
            "ordem": "INTEGER NOT NULL DEFAULT 0",
            "parent_id": "BIGINT NOT NULL DEFAULT 0",
            "ativo": "BOOLEAN NOT NULL DEFAULT TRUE",
            "criado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
            "atualizado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        })
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_marcos_atividades (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                marco_id INTEGER NOT NULL,
                titulo TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'A fazer',
                prioridade TEXT NOT NULL DEFAULT 'Média',
                responsavel TEXT NOT NULL DEFAULT '',
                data_inicio TEXT DEFAULT '',
                data_fim TEXT DEFAULT '',
                ordem INTEGER NOT NULL DEFAULT 0,
                ativo INTEGER NOT NULL DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_marcos_atividades", {
            "marco_id": "INTEGER NOT NULL",
            "titulo": "TEXT NOT NULL DEFAULT ''",
            "status": "TEXT NOT NULL DEFAULT 'A fazer'",
            "prioridade": "TEXT NOT NULL DEFAULT 'Média'",
            "responsavel": "TEXT NOT NULL DEFAULT ''",
            "data_inicio": "TEXT DEFAULT ''",
            "data_fim": "TEXT DEFAULT ''",
            "ordem": "INTEGER NOT NULL DEFAULT 0",
            "parent_id": "INTEGER NOT NULL DEFAULT 0",
            "ativo": "INTEGER NOT NULL DEFAULT 1",
            "criado_em": "TEXT DEFAULT ''",
            "atualizado_em": "TEXT DEFAULT ''",
        })
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_atividades_marco_ativo ON acompanhamento_marcos_atividades(marco_id, ativo)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_atividades_ordem ON acompanhamento_marcos_atividades(marco_id, ordem, id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_atividades_parent ON acompanhamento_marcos_atividades(marco_id, parent_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_atividade ON acompanhamento_marcos(atividade_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_atividade_ativo ON acompanhamento_marcos(atividade_id, ativo)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_data_fim ON acompanhamento_marcos(data_fim)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_reprog_marco ON acompanhamento_marcos_reprogramacoes(marco_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_marcos_reprog_atividade ON acompanhamento_marcos_reprogramacoes(atividade_id)")


def _normalize_marco_status(value: Any) -> str:
    text = normalize_text(value).strip() or "A fazer"
    low = text.lower()
    if low.startswith("concl"):
        return "Concluído"
    if low.startswith("and") or "andamento" in low:
        return "Em andamento"
    if low.startswith("paus"):
        return "Pausado"
    return "A fazer"


def _optional_marco_date(value: Any) -> str:
    text = normalize_text(value).strip()
    if not text:
        return ""
    parsed = parse_date(text[:10])
    return parsed.isoformat()


def acompanhamento_marco_to_dict(row: Any, reprogramacoes: int = 0) -> dict[str, Any]:
    data = dict(row or {})
    original = normalize_db_date(data.get("data_fim_original"))[:10]
    current = normalize_db_date(data.get("data_fim"))[:10]
    try:
        deviation = (date.fromisoformat(current)-date.fromisoformat(original)).days if current and original else None
    except ValueError:
        deviation = None
    return {
        "data_inicio_original": normalize_db_date(data.get("data_inicio_original"))[:10],
        "desvio_dias": deviation,
        "concluido_em": normalize_text(data.get("concluido_em")),
        "id": int(data.get("id") or 0),
        "atividade_id": int(data.get("atividade_id") or 0),
        "marco": normalize_text(data.get("marco")),
        "status": _normalize_marco_status(data.get("status")),
        "data_inicio": normalize_db_date(data.get("data_inicio"))[:10],
        "data_fim_original": normalize_db_date(data.get("data_fim_original"))[:10],
        "data_fim": normalize_db_date(data.get("data_fim"))[:10],
        "ordem": int(data.get("ordem") or 0),
        "ativo": bool(data.get("ativo", 1)),
        "reprogramacoes": int(reprogramacoes or 0),
        "atividades_total": int(data.get("atividades_total") or 0),
        "criado_em": normalize_text(data.get("criado_em")),
        "atualizado_em": normalize_text(data.get("atualizado_em")),
    }


def acompanhamento_marco_atividade_to_dict(row: Any) -> dict[str, Any]:
    data = dict(row or {})
    return {
        "id": int(data.get("id") or 0),
        "marco_id": int(data.get("marco_id") or 0),
        "parent_id": int(data.get("parent_id") or 0),
        "titulo": normalize_text(data.get("titulo")),
        "status": _normalize_marco_status(data.get("status")),
        "prioridade": _normalize_pendencia_prioridade(data.get("prioridade")),
        "responsavel": normalize_text(data.get("responsavel")),
        "data_inicio": normalize_db_date(data.get("data_inicio"))[:10],
        "data_fim": normalize_db_date(data.get("data_fim"))[:10],
        "ordem": int(data.get("ordem") or 0),
        "criado_em": normalize_text(data.get("criado_em")),
        "atualizado_em": normalize_text(data.get("atualizado_em")),
    }


def _marco_atividade_input(payload: "AcompanhamentoMarcoAtividadePayload") -> tuple[str, str, str, str, str, str]:
    titulo = normalize_text(payload.titulo).strip()
    if not titulo:
        raise HTTPException(status_code=400, detail="Informe o nome da atividade.")
    if len(titulo) > 180:
        raise HTTPException(status_code=400, detail="O nome da atividade deve ter no máximo 180 caracteres.")
    responsavel = normalize_text(payload.responsavel).strip()
    if len(responsavel) > 140:
        raise HTTPException(status_code=400, detail="O responsável deve ter no máximo 140 caracteres.")
    try:
        inicio = _optional_marco_date(payload.data_inicio)
        fim = _optional_marco_date(payload.data_fim)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Informe datas válidas para a atividade.")
    if inicio and fim and fim < inicio:
        raise HTTPException(status_code=400, detail="A data fim não pode ser anterior à data de início.")
    return (titulo, _normalize_marco_status(payload.status),
            _normalize_pendencia_prioridade(payload.prioridade), responsavel, inicio, fim)


def acompanhamento_marco_reprogramacao_to_dict(row: Any) -> dict[str, Any]:
    data = dict(row or {})
    return {
        "id": int(data.get("id") or 0),
        "marco_id": int(data.get("marco_id") or 0),
        "atividade_id": int(data.get("atividade_id") or 0),
        "data_fim_anterior": normalize_db_date(data.get("data_fim_anterior"))[:10],
        "data_fim_nova": normalize_db_date(data.get("data_fim_nova"))[:10],
        "justificativa": normalize_text(data.get("justificativa")),
        "criado_em": normalize_text(data.get("criado_em")),
    }


def ensure_acompanhamento_painel_schema(conn: Any) -> None:
    """Preferencias visuais do painel: ordem manual e tags por acompanhamento."""
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_painel_preferencias (
                acompanhamento_id BIGINT PRIMARY KEY,
                ordem INTEGER NOT NULL DEFAULT 0,
                tags TEXT NOT NULL DEFAULT '[]',
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_painel_preferencias", {
            "acompanhamento_id": "BIGINT",
            "ordem": "INTEGER NOT NULL DEFAULT 0",
            "tags": "TEXT NOT NULL DEFAULT '[]'",
            "atualizado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        })
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_painel_preferencias (
                acompanhamento_id INTEGER PRIMARY KEY,
                ordem INTEGER NOT NULL DEFAULT 0,
                tags TEXT NOT NULL DEFAULT '[]',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_painel_preferencias", {
            "acompanhamento_id": "INTEGER",
            "ordem": "INTEGER NOT NULL DEFAULT 0",
            "tags": "TEXT NOT NULL DEFAULT '[]'",
            "atualizado_em": "TEXT DEFAULT ''",
        })
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_painel_ordem ON acompanhamento_painel_preferencias(ordem, acompanhamento_id)")


def _acomp_clean_tags(value: Any) -> list[str]:
    """Normaliza tags e garante uma única classificação de portfólio.

    As tags Descoberta, Ativo, Backlog, Pausado e Descartado são mutuamente exclusivas.
    Registros legados sem uma dessas tags são tratados como Ativo.
    """
    import json
    raw = value
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = [part.strip() for part in raw.split(',')]
    if not isinstance(raw, list):
        raw = []

    portfolio_names = {
        "descoberta": "Descoberta",
        "ativo": "Ativo",
        "backlog": "Backlog",
        "pausado": "Pausado",
        "descartado": "Descartado",
    }
    result: list[str] = []
    seen: set[str] = set()
    selected_portfolio = ""

    for item in raw:
        tag = normalize_text(item).strip()[:40]
        key = tag.casefold()
        if not tag or key in seen:
            continue
        if key in portfolio_names:
            if selected_portfolio:
                continue
            selected_portfolio = portfolio_names[key]
            tag = selected_portfolio
            key = tag.casefold()
        seen.add(key)
        result.append(tag)
        if len(result) >= 8:
            break

    if not selected_portfolio:
        result.insert(0, "Ativo")
    return result[:8]


def ensure_acompanhamento_pontos_focais_schema(conn: Any) -> None:
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_pontos_focais (
                id BIGSERIAL PRIMARY KEY,
                atividade_id INTEGER NOT NULL,
                nome TEXT DEFAULT '',
                area TEXT DEFAULT '',
                contato TEXT DEFAULT '',
                ordem INTEGER DEFAULT 0,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_pontos_focais", {
            "atividade_id": "INTEGER",
            "nome": "TEXT DEFAULT ''",
            "area": "TEXT DEFAULT ''",
            "contato": "TEXT DEFAULT ''",
            "ordem": "INTEGER DEFAULT 0",
            "criado_em": "TEXT DEFAULT ''",
            "atualizado_em": "TEXT DEFAULT ''",
        })
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_pontos_focais (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                atividade_id INTEGER NOT NULL,
                nome TEXT DEFAULT '',
                area TEXT DEFAULT '',
                contato TEXT DEFAULT '',
                ordem INTEGER DEFAULT 0,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_pontos_focais", {
            "atividade_id": "INTEGER",
            "nome": "TEXT DEFAULT ''",
            "area": "TEXT DEFAULT ''",
            "contato": "TEXT DEFAULT ''",
            "ordem": "INTEGER DEFAULT 0",
            "criado_em": "TEXT DEFAULT ''",
            "atualizado_em": "TEXT DEFAULT ''",
        })
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acompanhamento_pontos_focais_atividade_id ON acompanhamento_pontos_focais(atividade_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acompanhamento_pontos_focais_ordem ON acompanhamento_pontos_focais(atividade_id, ordem, id)")


def acompanhamento_ponto_focal_to_dict(row: Any) -> dict[str, Any]:
    data = dict(row or {})
    item = {
        "id": int(data.get("id") or 0),
        "atividade_id": int(data.get("atividade_id") or 0),
        "nome": normalize_text(data.get("nome")),
        "area": normalize_text(data.get("area")),
        "contato": normalize_text(data.get("contato")),
        "ordem": int(data.get("ordem") or 0),
        "criado_em": normalize_text(data.get("criado_em")),
        "atualizado_em": normalize_text(data.get("atualizado_em")),
    }
    return item







def ensure_acompanhamento_pontos_focais_v2_schema(conn: Any) -> None:
    """Tabela definitiva dos pontos focais dos acompanhamentos.

    Esta versão não depende da tabela antiga `acompanhamento_pontos_focais` e
    preserva o vínculo por acompanhamento_id, projeto_ref e titulo_ref para
    evitar desaparecimento após atualização da página.
    """
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_pontos_focais_v2 (
                id BIGSERIAL PRIMARY KEY,
                acompanhamento_id BIGINT NOT NULL,
                projeto_ref TEXT DEFAULT '',
                titulo_ref TEXT DEFAULT '',
                nome TEXT NOT NULL,
                area TEXT DEFAULT '',
                contato TEXT DEFAULT '',
                observacao TEXT DEFAULT '',
                ativo BOOLEAN NOT NULL DEFAULT TRUE,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_pontos_focais_v2", {
            "acompanhamento_id": "BIGINT DEFAULT 0",
            "projeto_ref": "TEXT DEFAULT ''",
            "titulo_ref": "TEXT DEFAULT ''",
            "nome": "TEXT DEFAULT ''",
            "area": "TEXT DEFAULT ''",
            "contato": "TEXT DEFAULT ''",
            "observacao": "TEXT DEFAULT ''",
            "ativo": "BOOLEAN NOT NULL DEFAULT TRUE",
            "criado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
            "atualizado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        })
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_pontos_focais_v2 (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                acompanhamento_id INTEGER NOT NULL,
                projeto_ref TEXT DEFAULT '',
                titulo_ref TEXT DEFAULT '',
                nome TEXT NOT NULL,
                area TEXT DEFAULT '',
                contato TEXT DEFAULT '',
                observacao TEXT DEFAULT '',
                ativo INTEGER NOT NULL DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_pontos_focais_v2", {
            "acompanhamento_id": "INTEGER DEFAULT 0",
            "projeto_ref": "TEXT DEFAULT ''",
            "titulo_ref": "TEXT DEFAULT ''",
            "nome": "TEXT DEFAULT ''",
            "area": "TEXT DEFAULT ''",
            "contato": "TEXT DEFAULT ''",
            "observacao": "TEXT DEFAULT ''",
            "ativo": "INTEGER NOT NULL DEFAULT 1",
            "criado_em": "TEXT DEFAULT ''",
            "atualizado_em": "TEXT DEFAULT ''",
        })
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_pontos_focais_v2_acomp ON acompanhamento_pontos_focais_v2(acompanhamento_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_pontos_focais_v2_refs ON acompanhamento_pontos_focais_v2(projeto_ref, titulo_ref)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_pontos_focais_v2_ativo ON acompanhamento_pontos_focais_v2(ativo)")


def acompanhamento_ponto_focal_v2_to_dict(row: Any) -> dict[str, Any]:
    data = dict(row or {})
    return {
        "id": int(data.get("id") or 0),
        "acompanhamento_id": int(data.get("acompanhamento_id") or 0),
        "projeto_ref": normalize_text(data.get("projeto_ref")),
        "titulo_ref": normalize_text(data.get("titulo_ref")),
        "nome": normalize_text(data.get("nome")),
        "area": normalize_text(data.get("area")),
        "contato": normalize_text(data.get("contato")),
        "observacao": normalize_text(data.get("observacao")),
        "ativo": bool(data.get("ativo", True)),
        "criado_em": normalize_text(data.get("criado_em")),
        "atualizado_em": normalize_text(data.get("atualizado_em")),
    }


def ensure_acompanhamento_gestao_schema(conn: Any) -> None:
    """Estruturas PMO: riscos, decisões, dependências e conclusão real dos marcos."""
    if using_postgres():
        conn.execute("""
            CREATE TABLE IF NOT EXISTS acompanhamento_riscos (
                id BIGSERIAL PRIMARY KEY,
                atividade_id BIGINT NOT NULL,
                risco TEXT NOT NULL,
                probabilidade TEXT NOT NULL DEFAULT 'Média',
                impacto TEXT NOT NULL DEFAULT 'Médio',
                criticidade TEXT NOT NULL DEFAULT 'Média',
                resposta TEXT DEFAULT '',
                responsavel TEXT DEFAULT '',
                prazo DATE NULL,
                status TEXT NOT NULL DEFAULT 'Aberto',
                ativo BOOLEAN NOT NULL DEFAULT TRUE,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS acompanhamento_decisoes (
                id BIGSERIAL PRIMARY KEY,
                atividade_id BIGINT NOT NULL,
                decisao TEXT NOT NULL,
                responsavel TEXT DEFAULT '',
                prazo DATE NULL,
                status TEXT NOT NULL DEFAULT 'Pendente',
                decisao_tomada TEXT DEFAULT '',
                decidido_em TIMESTAMPTZ NULL,
                ativo BOOLEAN NOT NULL DEFAULT TRUE,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS acompanhamento_dependencias (
                id BIGSERIAL PRIMARY KEY,
                atividade_id BIGINT NOT NULL,
                tipo_origem TEXT NOT NULL DEFAULT 'Pendência',
                origem_id BIGINT NULL,
                tipo_destino TEXT NOT NULL DEFAULT 'Marco',
                destino_id BIGINT NULL,
                descricao TEXT DEFAULT '',
                responsavel TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'Ativa',
                ativo BOOLEAN NOT NULL DEFAULT TRUE,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        ensure_table_columns(conn, "acompanhamento_marcos", {"concluido_em": "TIMESTAMPTZ NULL"})
    else:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS acompanhamento_riscos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                atividade_id INTEGER NOT NULL,
                risco TEXT NOT NULL,
                probabilidade TEXT DEFAULT 'Média',
                impacto TEXT DEFAULT 'Médio',
                criticidade TEXT DEFAULT 'Média',
                resposta TEXT DEFAULT '',
                responsavel TEXT DEFAULT '',
                prazo TEXT NULL,
                status TEXT DEFAULT 'Aberto',
                ativo INTEGER DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS acompanhamento_decisoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                atividade_id INTEGER NOT NULL,
                decisao TEXT NOT NULL,
                responsavel TEXT DEFAULT '',
                prazo TEXT NULL,
                status TEXT DEFAULT 'Pendente',
                decisao_tomada TEXT DEFAULT '',
                decidido_em TEXT NULL,
                ativo INTEGER DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS acompanhamento_dependencias (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                atividade_id INTEGER NOT NULL,
                tipo_origem TEXT DEFAULT 'Pendência',
                origem_id INTEGER NULL,
                tipo_destino TEXT DEFAULT 'Marco',
                destino_id INTEGER NULL,
                descricao TEXT DEFAULT '',
                responsavel TEXT DEFAULT '',
                status TEXT DEFAULT 'Ativa',
                ativo INTEGER DEFAULT 1,
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
        """)
        ensure_table_columns(conn, "acompanhamento_marcos", {"concluido_em": "TEXT NULL"})
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_riscos_atividade ON acompanhamento_riscos(atividade_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_riscos_status ON acompanhamento_riscos(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_decisoes_atividade ON acompanhamento_decisoes(atividade_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_decisoes_prazo ON acompanhamento_decisoes(prazo)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_dependencias_atividade ON acompanhamento_dependencias(atividade_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_dependencias_status ON acompanhamento_dependencias(status)")


def _norm_risk_probability(value: Any) -> str:
    raw = normalize_text(value).strip().lower()
    if raw.startswith('alt'): return 'Alta'
    if raw.startswith('baix'): return 'Baixa'
    return 'Média'


def _norm_risk_impact(value: Any) -> str:
    raw = normalize_text(value).strip().lower()
    if raw.startswith('alt'): return 'Alto'
    if raw.startswith('baix'): return 'Baixo'
    return 'Médio'


def _risk_criticality(prob: Any, impact: Any) -> str:
    p={'Baixa':1,'Média':2,'Alta':3}.get(_norm_risk_probability(prob),2)
    i={'Baixo':1,'Médio':2,'Alto':3}.get(_norm_risk_impact(impact),2)
    score=p*i
    if score >= 9: return 'Crítica'
    if score >= 6: return 'Alta'
    if score >= 3: return 'Média'
    return 'Baixa'


def _active_db_clause(alias: str = '') -> str:
    prefix = f"{alias}." if alias else ''
    return f"LOWER(COALESCE(CAST({prefix}ativo AS TEXT), '1')) IN ('1','true','t','yes','sim')"


def _risk_to_dict(row: Any) -> dict[str, Any]:
    d=dict(row or {})
    return {**d, 'id':int(d.get('id') or 0), 'atividade_id':int(d.get('atividade_id') or 0),
            'prazo':normalize_db_date(d.get('prazo'))[:10], 'criticidade':normalize_text(d.get('criticidade')) or _risk_criticality(d.get('probabilidade'),d.get('impacto'))}


def _decision_to_dict(row: Any) -> dict[str, Any]:
    d=dict(row or {})
    return {**d, 'id':int(d.get('id') or 0), 'atividade_id':int(d.get('atividade_id') or 0),
            'prazo':normalize_db_date(d.get('prazo'))[:10], 'decidido_em':normalize_text(d.get('decidido_em'))}


def _dependency_label(conn: Any, tipo: str, item_id: Any) -> str:
    item_id=_parse_positive_int(item_id)
    if not item_id: return 'Item externo'
    t=normalize_text(tipo).lower()
    if 'pend' in t:
        row=conn.execute('SELECT descricao FROM acompanhamento_pendencias WHERE id = ?', (item_id,)).fetchone()
        return normalize_text(dict(row).get('descricao')) if row else 'Pendência removida'
    if 'marco' in t:
        row=conn.execute('SELECT marco FROM acompanhamento_marcos WHERE id = ?', (item_id,)).fetchone()
        return normalize_text(dict(row).get('marco')) if row else 'Marco removido'
    return 'Item externo'


def _dependency_to_dict(conn: Any, row: Any) -> dict[str, Any]:
    d=dict(row or {})
    return {**d, 'id':int(d.get('id') or 0), 'atividade_id':int(d.get('atividade_id') or 0),
            'origem_label':_dependency_label(conn,d.get('tipo_origem'),d.get('origem_id')),
            'destino_label':_dependency_label(conn,d.get('tipo_destino'),d.get('destino_id'))}


def ensure_acompanhamento_pendencias_schema(conn: Any) -> None:
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_pendencias (
                id BIGSERIAL PRIMARY KEY,
                atividade_id BIGINT NOT NULL,
                descricao TEXT NOT NULL,
                responsavel TEXT DEFAULT '',
                prazo DATE NULL,
                prioridade TEXT NOT NULL DEFAULT 'Média',
                status TEXT NOT NULL DEFAULT 'Aberta',
                observacao TEXT DEFAULT '',
                concluida_em TIMESTAMPTZ NULL,
                cancelada_em TIMESTAMPTZ NULL,
                criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_pendencias", {
            "atividade_id": "BIGINT NOT NULL",
            "descricao": "TEXT NOT NULL DEFAULT ''",
            "responsavel": "TEXT DEFAULT ''",
            "prazo": "DATE NULL",
            "prioridade": "TEXT NOT NULL DEFAULT 'Média'",
            "status": "TEXT NOT NULL DEFAULT 'Aberta'",
            "observacao": "TEXT DEFAULT ''",
            "concluida_em": "TIMESTAMPTZ NULL",
            "cancelada_em": "TIMESTAMPTZ NULL",
            "criado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
            "atualizado_em": "TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        })
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS acompanhamento_pendencias (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                atividade_id INTEGER NOT NULL,
                descricao TEXT NOT NULL DEFAULT '',
                responsavel TEXT DEFAULT '',
                prazo TEXT DEFAULT '',
                prioridade TEXT NOT NULL DEFAULT 'Média',
                status TEXT NOT NULL DEFAULT 'Aberta',
                observacao TEXT DEFAULT '',
                concluida_em TEXT DEFAULT '',
                cancelada_em TEXT DEFAULT '',
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
        ensure_table_columns(conn, "acompanhamento_pendencias", {
            "atividade_id": "INTEGER NOT NULL",
            "descricao": "TEXT NOT NULL DEFAULT ''",
            "responsavel": "TEXT DEFAULT ''",
            "prazo": "TEXT DEFAULT ''",
            "prioridade": "TEXT NOT NULL DEFAULT 'Média'",
            "status": "TEXT NOT NULL DEFAULT 'Aberta'",
            "observacao": "TEXT DEFAULT ''",
            "concluida_em": "TEXT DEFAULT ''",
            "cancelada_em": "TEXT DEFAULT ''",
            "criado_em": "TEXT DEFAULT ''",
            "atualizado_em": "TEXT DEFAULT ''",
        })
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_pendencias_atividade ON acompanhamento_pendencias(atividade_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_pendencias_status ON acompanhamento_pendencias(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_pendencias_prazo ON acompanhamento_pendencias(prazo)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_acomp_pendencias_atividade_status ON acompanhamento_pendencias(atividade_id, status)")


def acompanhamento_pendencia_to_dict(row: Any) -> dict[str, Any]:
    data = dict(row or {})
    return {
        "id": int(data.get("id") or 0),
        "atividade_id": int(data.get("atividade_id") or 0),
        "descricao": normalize_text(data.get("descricao")),
        "responsavel": normalize_text(data.get("responsavel")),
        "prazo": normalize_text(data.get("prazo")),
        "prioridade": normalize_text(data.get("prioridade") or "Média"),
        "status": normalize_text(data.get("status") or "Aberta"),
        "observacao": normalize_text(data.get("observacao")),
        "concluida_em": normalize_text(data.get("concluida_em")),
        "cancelada_em": normalize_text(data.get("cancelada_em")),
        "criado_em": normalize_text(data.get("criado_em")),
        "atualizado_em": normalize_text(data.get("atualizado_em")),
    }


def _normalize_pendencia_status(value: Any) -> str:
    text = normalize_text(value) or "Aberta"
    low = text.lower()
    if low.startswith("concl"):
        return "Concluída"
    if low.startswith("cancel"):
        return "Cancelada"
    return "Aberta"


def _normalize_pendencia_prioridade(value: Any) -> str:
    text = normalize_text(value) or "Média"
    low = text.lower()
    if low.startswith("baix"):
        return "Baixa"
    if low.startswith("alt"):
        return "Alta"
    if low.startswith("crit") or low.startswith("crít"):
        return "Crítica"
    return "Média"



def _date_key_safe(value: Any) -> str:
    raw = normalize_db_date(value)[:10]
    try:
        return parse_date(raw).isoformat() if raw else ""
    except Exception:
        return ""


def _acomp_parent_is_active(data: dict[str, Any]) -> bool:
    status = normalize_text(data.get("acomp_status") or data.get("status")).lower()
    archived = normalize_text(data.get("acomp_arquivada") or data.get("arquivada")).lower()
    if status in {"cancelado", "cancelada", "concluído", "concluido", "arquivada", "arquivado", "finalizado", "finalizada"}:
        return False
    if archived in {"1", "true", "t", "yes", "sim", "s"}:
        return False
    return True


def acompanhamento_pendencia_agenda_to_dict(row: Any, line_day: str = "") -> dict[str, Any]:
    data = dict(row or {})
    prazo = _date_key_safe(data.get("prazo"))
    pendencia_id = int(data.get("id") or 0)
    atividade_id = int(data.get("atividade_id") or 0)
    projeto = normalize_text(data.get("acomp_projeto")) or normalize_text(data.get("acomp_titulo")) or "Projeto não informado"
    item = {
        "id": f"acomp-pendencia-{pendencia_id}",
        "atividade_id": "",
        "pendencia_id": pendencia_id,
        "acompanhamento_id": atividade_id,
        "source_kind": "acompanhamento_pendencia",
        "titulo": normalize_text(data.get("descricao")) or "Pendência do projeto",
        "projeto": projeto,
        "tipo": "Pendência",
        "status": "Pendente",
        "prioridade": _normalize_pendencia_prioridade(data.get("prioridade")),
        "data": prazo,
        "hora": "",
        "descricao": normalize_text(data.get("observacao")),
        "responsaveis": normalize_text(data.get("responsavel")),
        "origem": "Acompanhamentos",
        "fonte": "Acompanhamentos",
        "prazo_original": prazo,
    }
    if line_day:
        item["linha_dia_data"] = line_day
        if prazo and prazo < line_day:
            item["data_original"] = prazo
            item["carregado_como_atrasada"] = True
            item["status_visual"] = "Atrasada"
    return item




def acompanhamento_decisao_agenda_to_dict(row: Any, line_day: str = "") -> dict[str, Any]:
    data=dict(row or {})
    prazo=_date_key_safe(data.get("prazo")); decisao_id=int(data.get("id") or 0); atividade_id=int(data.get("atividade_id") or 0)
    projeto=normalize_text(data.get("acomp_projeto")) or normalize_text(data.get("acomp_titulo")) or "Projeto não informado"
    item={"id":f"acomp-decisao-{decisao_id}","atividade_id":"","decision_id":decisao_id,"acompanhamento_id":atividade_id,"source_kind":"acompanhamento_decisao",
          "titulo":normalize_text(data.get("decisao")) or "Decisão pendente","projeto":projeto,"tipo":"Decisão","status":"Pendente",
          "prioridade":"Alta" if prazo and prazo <= date.today().isoformat() else "Média","data":prazo,"hora":"","descricao":"Decisão pendente do projeto",
          "responsaveis":normalize_text(data.get("responsavel")),"origem":"Acompanhamentos","fonte":"Acompanhamentos","prazo_original":prazo}
    if line_day:
        item["linha_dia_data"]=line_day
        if prazo and prazo < line_day:
            item["data_original"]=prazo; item["carregado_como_atrasada"]=True; item["status_visual"]="Atrasada"
    return item

def query_acompanhamento_pendencias_agenda(*, data_value: str = "", inicio: str = "", fim: str = "", incluir_atrasadas_hoje: bool = True) -> list[dict[str, Any]]:
    """Retorna pendências com responsável e prazo como cards virtuais da Agenda.

    A pendência continua pertencendo ao Acompanhamento; não é criada uma segunda
    linha em ``atividades``. Isso mantém uma única fonte de verdade.
    """
    init_db()
    params: list[Any] = []
    where = ["LOWER(COALESCE(p.status, '')) IN ('aberta', 'pendente')", "p.prazo IS NOT NULL", "TRIM(CAST(p.prazo AS TEXT)) <> ''", "TRIM(COALESCE(p.responsavel, '')) <> ''"]
    line_day = ""
    if data_value:
        selected = normalize_request_date(data_value)
        line_day = selected
        if incluir_atrasadas_hoje and selected == date.today().isoformat():
            where.append("SUBSTR(CAST(p.prazo AS TEXT), 1, 10) <= ?")
            params.append(selected)
        else:
            where.append("SUBSTR(CAST(p.prazo AS TEXT), 1, 10) = ?")
            params.append(selected)
    elif inicio or fim:
        start = normalize_request_date(inicio or "1900-01-01")
        end = normalize_request_date(fim or "2999-12-31")
        where.append("SUBSTR(CAST(p.prazo AS TEXT), 1, 10) BETWEEN ? AND ?")
        params.extend([start, end])
    sql = f"""
        SELECT p.*, a.titulo AS acomp_titulo, a.projeto AS acomp_projeto,
               a.status AS acomp_status, a.arquivada AS acomp_arquivada
          FROM acompanhamento_pendencias p
          JOIN atividades a ON a.id = p.atividade_id
         WHERE {' AND '.join(where)}
         ORDER BY SUBSTR(CAST(p.prazo AS TEXT), 1, 10) ASC,
                  CASE p.prioridade WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Média' THEN 2 ELSE 3 END,
                  p.id DESC
    """
    out: list[dict[str, Any]] = []

    # Decisões pendentes com responsável e prazo também entram como lembretes virtuais.
    dparams: list[Any] = []
    dwhere = ["LOWER(COALESCE(d.status, '')) IN ('pendente', 'em análise', 'em analise')", "d.prazo IS NOT NULL", "TRIM(CAST(d.prazo AS TEXT)) <> ''", "TRIM(COALESCE(d.responsavel, '')) <> ''", _active_db_clause('d')]
    if data_value:
        selected = normalize_request_date(data_value)
        if incluir_atrasadas_hoje and selected == date.today().isoformat():
            dwhere.append("SUBSTR(CAST(d.prazo AS TEXT), 1, 10) <= ?"); dparams.append(selected)
        else:
            dwhere.append("SUBSTR(CAST(d.prazo AS TEXT), 1, 10) = ?"); dparams.append(selected)
    elif inicio or fim:
        start = normalize_request_date(inicio or "1900-01-01"); end = normalize_request_date(fim or "2999-12-31")
        dwhere.append("SUBSTR(CAST(d.prazo AS TEXT), 1, 10) BETWEEN ? AND ?"); dparams.extend([start,end])
    dsql=f"""SELECT d.*,a.titulo AS acomp_titulo,a.projeto AS acomp_projeto,a.status AS acomp_status,a.arquivada AS acomp_arquivada
              FROM acompanhamento_decisoes d JOIN atividades a ON a.id=d.atividade_id
              WHERE {' AND '.join(dwhere)} ORDER BY SUBSTR(CAST(d.prazo AS TEXT),1,10),d.id DESC"""
    with get_conn() as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
        drows=conn.execute(dsql,tuple(dparams)).fetchall()
        portfolio_active_ids=_portfolio_active_ids(conn) if rows or drows else set()
    for row in rows:
        data = dict(row or {})
        if not _acomp_parent_is_active(data) or int(data.get('atividade_id') or 0) not in portfolio_active_ids:
            continue
        out.append(acompanhamento_pendencia_agenda_to_dict(data, line_day=line_day))
    for row in drows:
        data=dict(row or {})
        if _acomp_parent_is_active(data) and int(data.get('atividade_id') or 0) in portfolio_active_ids: out.append(acompanhamento_decisao_agenda_to_dict(data,line_day=line_day))
    return out


def _health_signal(level: str, label: str, detail: str = "") -> dict[str, str]:
    return {"nivel": level, "label": label, "detail": detail}


def _days_since_value(value: Any) -> Optional[int]:
    raw = normalize_text(value)[:10]
    if not raw:
        return None
    try:
        return max(0, (date.today() - parse_date(raw)).days)
    except Exception:
        return None


def _parse_positive_int(value: Any) -> int:
    try:
        parsed = int(str(value).strip())
    except Exception:
        parsed = 0
    return parsed if parsed > 0 else 0


def repair_mojibake_text(value: Any) -> str:
    """Preserva texto Unicode correto e só tenta reparar mojibake real.

    Correção importante: versões anteriores usavam marcadores vazios e, por isso,
    textos válidos com acentuação eram reprocessados como latin1/cp1252,
    removendo caracteres como ã, ç, é, ó e ú ao salvar notas.
    """
    if value is None:
        return ""
    text = str(value)
    if not text:
        return ""

    # Sinais comuns de UTF-8 interpretado como Latin-1/Windows-1252.
    markers = ("Ã", "Â", "â€", "â€“", "â€”", "â€œ", "â€�", "â€™", "�")

    # Texto normal em português deve passar intacto: ação, reunião, instalação etc.
    if not any(marker in text for marker in markers):
        return text.strip()

    best = text
    best_score = sum(best.count(m) for m in markers)
    for encoding in ("latin1", "cp1252"):
        try:
            candidate = text.encode(encoding, errors="strict").decode("utf-8", errors="strict")
            score = sum(candidate.count(m) for m in markers)
            if candidate and score < best_score:
                best = candidate
                best_score = score
        except Exception:
            continue

    replacements = {
        "â€“": "–",
        "â€”": "—",
        "â€œ": "“",
        "â€�": "”",
        "â€˜": "‘",
        "â€™": "’",
        "â€¦": "…",
        "Âº": "º",
        "Âª": "ª",
        "Â°": "°",
        "Â·": "·",
        "Â": "",
    }
    for wrong, right in replacements.items():
        best = best.replace(wrong, right)
    return best.strip()


def normalize_text(value: Any) -> str:
    if value is None:
        return ""
    return repair_mojibake_text(value)


def normalize_db_date(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value).strip()


def normalize_db_time(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "strftime"):
        return value.strftime("%H:%M")
    text = str(value).strip()
    return text[:5] if len(text) >= 5 and ":" in text else text


def db_time_value(value: str) -> Any:
    clean = normalize_text(value)
    if using_postgres():
        return clean or None
    return clean



def db_archived_value(value: bool | int) -> Any:
    """Valor compatvel para a coluna arquivada.

    A estrutura oficial usa INTEGER 0/1. Este helper centraliza a converso para
    reduzir risco de tipo divergente no SQLite/PostgreSQL.
    """
    return 1 if bool(value) else 0


def db_date_value(value: str) -> Any:
    clean = normalize_text(value)
    if using_postgres() and not clean:
        return None
    return clean


def row_to_item(row: Any, reference_date: Optional[str] = None) -> dict[str, Any]:
    item = dict(row)
    defaults = {
        "hora_inicio": "", "hora_fim": "", "tipo": "", "status": "Planejada", "prioridade": "Média",
        "projeto": "", "pessoas": "", "outlook_emails": "", "descricao": "", "anotacoes": "", "objetivo": "",
        "pauta": "", "decisao_esperada": "", "checklist": "", "proximo_passo": "", "teams_link": "",
        "fonte": "Local", "outlook_entry_id": "", "outlook_last_sync": "",
        "personal_outlook_entry_id": "", "personal_outlook_last_sync": "",
        "recorrente": 0, "frequencia_recorrencia": "", "ocorrencias_recorrencia": 1, "recorrencia_grupo": "", "recorrencia_indice": 0,
        "linked_entity_type": "", "linked_entity_id": 0, "linked_entity_label": "", "linked_acompanhamento_id": 0,
    }
    for key, value in defaults.items():
        item.setdefault(key, value)
    item["data"] = normalize_db_date(item.get("data"))
    item["hora_inicio"] = normalize_db_time(item.get("hora_inicio"))
    item["hora_fim"] = normalize_db_time(item.get("hora_fim"))
    item["fonte"] = normalize_text(item.get("fonte")) or "Local"
    item["outlook_entry_id"] = normalize_text(item.get("outlook_entry_id"))
    item["somente_leitura"] = bool(item["outlook_entry_id"]) or item["fonte"].lower() == "outlook"
    item["recorrente"] = bool(item.get("recorrente"))
    item["ocorrencias_recorrencia"] = item.get("ocorrencias_recorrencia") or 1
    item["status"] = normalize_text(item.get("status")) or "Planejada"
    item["prioridade"] = normalize_text(item.get("prioridade")) or "Mdia"
    item["linked_entity_type"] = normalize_text(item.get("linked_entity_type"))
    item["linked_entity_label"] = normalize_text(item.get("linked_entity_label"))
    for _key in ("linked_entity_id", "linked_acompanhamento_id"):
        try:
            item[_key] = int(item.get(_key) or 0)
        except Exception:
            item[_key] = 0
    item["descricao_destacada"] = normalize_text(item.get("descricao")) or normalize_text(item.get("objetivo")) or "Sem descrição informada."

    try:
        ref = parse_date(reference_date) if reference_date else date.today()
    except Exception:
        ref = date.today()
    item_date = parse_date(item["data"])
    item["atraso_dias"] = 0
    # Atraso calculado contra a referência informada pela tela quando existir.
    # Isso evita que o filtro Atrasadas misture itens posteriores à data selecionada.
    if not is_done(item["status"]) and item_date < ref:
        item["atraso_dias"] = (ref - item_date).days
    return item

def insert_activity(conn: Any, payload: AtividadeCreate, data_value: str, recorrencia_grupo: str = "", recorrencia_indice: int = 0) -> int:
    if not payload.titulo.strip():
        raise HTTPException(status_code=400, detail="O título da atividade é obrigatório.")
    parse_date(data_value)
    timestamp = now_iso()
    sql = """
        INSERT INTO atividades (
            data, hora_inicio, hora_fim, titulo, tipo, status, prioridade,
            projeto, pessoas, outlook_emails, descricao, objetivo, pauta,
            decisao_esperada, checklist, proximo_passo, teams_link,
            recorrente, frequencia_recorrencia, ocorrencias_recorrencia,
            recorrencia_grupo, recorrencia_indice,
            criado_em, atualizado_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """
    if using_postgres():
        sql += " RETURNING id"
    cursor = conn.execute(sql, (
        db_date_value(data_value), db_time_value(payload.hora_inicio), db_time_value(payload.hora_fim),
        payload.titulo.strip(), payload.tipo, payload.status or "Planejada", payload.prioridade or "Mdia",
        payload.projeto, payload.pessoas, payload.outlook_emails, payload.descricao, payload.objetivo, payload.pauta,
        payload.decisao_esperada, payload.checklist, payload.proximo_passo, payload.teams_link,
        1 if payload.recorrente else 0, payload.frequencia_recorrencia if payload.recorrente else "",
        payload.ocorrencias_recorrencia if payload.recorrente else 1,
        recorrencia_grupo if payload.recorrente else "",
        recorrencia_indice if payload.recorrente else 0,
        timestamp, timestamp,
    ))
    if using_postgres():
        row = cursor.fetchone()
        return int(row["id"])
    return int(cursor.lastrowid)

def _done_status_placeholders() -> tuple[str, list[str]]:
    statuses = sorted(DONE_STATUSES)
    return ", ".join(["?"] * len(statuses)), statuses


def agenda_carryover_days() -> int:
    try:
        return max(0, min(int(os.getenv("AGENDA_CARRYOVER_DAYS", "45")), 365))
    except Exception:
        return 45


def agenda_carryover_limit() -> int:
    try:
        return max(50, min(int(os.getenv("AGENDA_CARRYOVER_LIMIT", "250")), 1000))
    except Exception:
        return 250


def _not_archived_condition() -> str:
    return "LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) NOT IN ('1', 'true', 't', 'yes', 'sim')"


def _archived_condition() -> str:
    return "LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) IN ('1', 'true', 't', 'yes', 'sim')"


def _activity_archived_python(row_or_item: Any) -> bool:
    try:
        data = dict(row_or_item or {})
    except Exception:
        data = row_or_item or {}
    raw = normalize_text(data.get("arquivada") if isinstance(data, dict) else "").lower()
    status = normalize_text(data.get("status") if isinstance(data, dict) else "").lower()
    if raw in {"1", "true", "t", "yes", "sim", "s"}:
        return True
    if status in {"arquivada", "arquivado", "cancelada", "cancelado", "finalizada", "finalizado"}:
        return True
    return False


def _row_date_iso_safe(row_or_item: Any) -> str:
    try:
        data = dict(row_or_item or {})
    except Exception:
        data = row_or_item or {}
    raw = data.get("data") if isinstance(data, dict) else ""
    if raw is None:
        return ""
    if hasattr(raw, "isoformat"):
        try:
            return raw.isoformat()[:10]
        except Exception:
            pass
    txt = normalize_text(raw).strip()
    if not txt:
        return ""
    # Tolerância total: DATE, TIMESTAMP ISO, texto DD/MM/YYYY e variações comuns.
    for candidate in (txt[:10], txt.split("T", 1)[0].strip(), txt.split(" ", 1)[0].strip()):
        if not candidate:
            continue
        try:
            return parse_date(candidate).isoformat()
        except Exception:
            pass
    return ""


def _line_day_candidate_rows(conn: Any, limit: int = 20000) -> list[Any]:
    # Fallback robusto: não depende de CAST(data AS TEXT), tipo booleano/texto em arquivada
    # nem de filtros SQL que variam entre SQLite/Postgres/Supabase.
    queries = [
        "SELECT * FROM atividades ORDER BY COALESCE(atualizado_em, '') DESC, COALESCE(criado_em, '') DESC, id DESC LIMIT ?",
        "SELECT * FROM atividades ORDER BY id DESC LIMIT ?",
    ]
    for sql in queries:
        try:
            return list(conn.execute(sql, (limit,)).fetchall())
        except Exception:
            continue
    return []


def _activity_is_acompanhamento_python(row_or_item: Any) -> bool:
    try:
        data = dict(row_or_item or {})
    except Exception:
        data = row_or_item or {}
    tipo = normalize_text(data.get("tipo") if isinstance(data, dict) else "").lower()
    fonte = normalize_text(data.get("fonte") if isinstance(data, dict) else "").lower()
    return "acomp" in tipo or "acompanh" in fonte


def _activity_is_done_python(row_or_item: Any) -> bool:
    try:
        data = dict(row_or_item or {})
    except Exception:
        data = row_or_item or {}
    status = normalize_text(data.get("status") if isinstance(data, dict) else "").lower()
    return status in DONE_STATUSES or is_done(status)


def _sort_rows_line_day(rows: list[Any]) -> list[Any]:
    def key(row: Any) -> tuple[str, str, str]:
        try:
            item = dict(row or {})
        except Exception:
            item = {}
        data_key = _row_date_iso_safe(item) or "9999-12-31"
        hora_key = normalize_db_time(item.get("hora_inicio")) or "99:99"
        title_key = normalize_text(item.get("titulo"))
        return (data_key, hora_key, title_key)
    return sorted(rows, key=key)


def query_rows_open_recovery(data_value: str, include_done: bool = False) -> list[Any]:
    """Recuperação ampla para evitar Linha do Dia zerada.

    Quando a data exata não encontra itens, esta função traz tarefas/reuniões abertas
    próximas ao período, sem depender do formato de data no banco. Ela não traz
    Acompanhamentos, pois estes pertencem ao painel próprio.
    """
    selected = normalize_request_date(data_value or date.today().isoformat())
    selected_date = parse_date(selected)
    start_date = selected_date - timedelta(days=max(agenda_carryover_days(), 90))
    end_date = selected_date + timedelta(days=30)
    rows_out: list[Any] = []
    seen: set[str] = set()
    with get_conn() as conn:
        candidates = _line_day_candidate_rows(conn, limit=max(agenda_carryover_limit() * 40, 12000))
        for row in candidates:
            item = dict(row)
            rid = str(item.get("id") or "")
            if rid and rid in seen:
                continue
            if _activity_archived_python(item):
                continue
            if _activity_is_acompanhamento_python(item):
                continue
            if not include_done and _activity_is_done_python(item):
                continue
            row_iso = _row_date_iso_safe(item)
            if row_iso:
                try:
                    row_date = parse_date(row_iso)
                    if not (start_date <= row_date <= end_date):
                        continue
                except Exception:
                    pass
            if rid:
                seen.add(rid)
            rows_out.append(row)
            if len(rows_out) >= agenda_carryover_limit():
                break
    return _sort_rows_line_day(rows_out)


def query_rows_for_line_day_failsafe(data_value: str, include_done: bool = False) -> list[Any]:
    """Resgate definitivo da Linha do Dia.

    Tenta primeiro a data exata + carryover. Se nada for encontrado, usa uma
    recuperação ampla de registros abertos para impedir que a tela esconda tarefas
    e anotações existentes por divergência de formato de data/schema.
    """
    selected = normalize_request_date(data_value or date.today().isoformat())
    today_str = date.today().isoformat()
    carryover_limit_date = min(selected, today_str)
    carryover_start = (parse_date(carryover_limit_date) - timedelta(days=agenda_carryover_days())).isoformat()
    rows_out: list[Any] = []
    seen: set[str] = set()
    with get_conn() as conn:
        for row in _line_day_candidate_rows(conn, limit=max(agenda_carryover_limit() * 40, 12000)):
            item = dict(row)
            rid = str(item.get("id") or "")
            if rid and rid in seen:
                continue
            row_date = _row_date_iso_safe(item)
            if not row_date:
                continue
            if _activity_archived_python(item):
                continue
            if _activity_is_acompanhamento_python(item):
                continue
            if not include_done and _activity_is_done_python(item):
                continue
            exact_day = row_date == selected
            carryover = carryover_start <= row_date < carryover_limit_date
            if exact_day or carryover:
                if rid:
                    seen.add(rid)
                rows_out.append(row)
            if len(rows_out) >= agenda_carryover_limit():
                break
    rows_out = _sort_rows_line_day(rows_out)
    if rows_out:
        return rows_out
    return query_rows_open_recovery(selected, include_done=include_done)

def query_rows_exact_date_failsafe(data_value: str, include_done: bool = False) -> list[Any]:
    selected = normalize_request_date(data_value or date.today().isoformat())
    rows_out: list[Any] = []
    with get_conn() as conn:
        for row in _line_day_candidate_rows(conn, limit=max(agenda_carryover_limit() * 8, 1200)):
            item = dict(row)
            if _row_date_iso_safe(item) != selected:
                continue
            if _activity_archived_python(item):
                continue
            if not include_done and normalize_text(item.get("status")).lower() in DONE_STATUSES:
                continue
            rows_out.append(row)
            if len(rows_out) >= agenda_carryover_limit():
                break
    return rows_out

def _items_from_rows_with_visibility_rescue(rows: list[Any], allow_acompanhamentos: bool = False) -> list[dict[str, Any]]:
    """Converte rows para itens e evita Linha do Dia zerada por bloqueio legado.

    Em algumas bases antigas, a tabela agenda_excluidas pode conter fingerprints
    ou entry_id de sincronização que acabam ocultando tudo no front. Para a Linha
    do Dia, quando há registros reais no banco e o filtro de ocultos remove 100%,
    devolvemos os itens reais como resgate, preservando a exclusão de concluídos e
    arquivados já feita nas queries.
    """
    raw_items = _dedupe_agenda_items_in_memory([row_to_item(row) for row in rows])
    if not allow_acompanhamentos:
        raw_items = [item for item in raw_items if not _activity_is_acompanhamento_python(item)]
    visible = filter_hidden_agenda_items(raw_items)
    if visible:
        return visible
    if raw_items:
        return raw_items
    return []


def _items_exact_day_rescue(data_value: str, include_done: bool = False, allow_acompanhamentos: bool = False) -> list[dict[str, Any]]:
    try:
        return _items_from_rows_with_visibility_rescue(query_rows_exact_date(data_value, include_done=include_done), allow_acompanhamentos=allow_acompanhamentos)
    except Exception:
        return _items_from_rows_with_visibility_rescue(query_rows_exact_date_failsafe(data_value, include_done=include_done), allow_acompanhamentos=allow_acompanhamentos)


def _row_archived_loose(row_or_item: Any) -> bool:
    try:
        data = dict(row_or_item or {})
    except Exception:
        data = row_or_item or {}
    raw = normalize_text(data.get("arquivada") if isinstance(data, dict) else "").lower()
    status = normalize_text(data.get("status") if isinstance(data, dict) else "").lower()
    return raw in {"1", "true", "t", "yes", "sim", "s"} or status in {"arquivada", "arquivado", "cancelada", "cancelado", "finalizada", "finalizado"}


def _row_done_loose(row_or_item: Any) -> bool:
    try:
        data = dict(row_or_item or {})
    except Exception:
        data = row_or_item or {}
    status = normalize_text(data.get("status") if isinstance(data, dict) else "").lower()
    return status in DONE_STATUSES or is_done(status)


def _direct_recent_activity_rows(limit: int = 1200) -> list[Any]:
    """Leitura direta, sem filtros SQL frágeis, para resgate visual da Linha do Dia."""
    with get_conn() as conn:
        attempts = [
            "SELECT * FROM atividades ORDER BY id DESC LIMIT ?",
            "SELECT * FROM atividades ORDER BY COALESCE(atualizado_em, '') DESC, id DESC LIMIT ?",
        ]
        for sql in attempts:
            try:
                rows = list(conn.execute(sql, (limit,)).fetchall())
                if rows:
                    return rows
            except Exception:
                continue
    return []


def _force_line_day_items_from_db(data_value: str, include_done: bool = False, allow_acompanhamentos: bool = False) -> list[dict[str, Any]]:
    """Resgate final: se as queries padrão/ocultos falharem, monta itens direto do banco.

    A prioridade é mostrar o dia selecionado. Se o dia exato não tiver retorno por
    divergência de data/schema, traz itens abertos recentes/próximos para impedir
    perda visual de tarefas e reuniões na Linha do Dia.
    """
    selected = normalize_request_date(data_value or date.today().isoformat())
    selected_date = parse_date(selected)
    start_date = selected_date - timedelta(days=max(agenda_carryover_days(), 90))
    end_date = selected_date + timedelta(days=45)
    rows = _direct_recent_activity_rows(limit=max(agenda_carryover_limit() * 60, 15000))

    def to_items(rows_in: list[Any]) -> list[dict[str, Any]]:
        raw: list[dict[str, Any]] = []
        for row in rows_in:
            try:
                item_row = dict(row)
            except Exception:
                item_row = row
            if _row_archived_loose(item_row):
                continue
            if not include_done and _row_done_loose(item_row):
                continue
            if not allow_acompanhamentos and _activity_is_acompanhamento_python(item_row):
                continue
            try:
                raw.append(row_to_item(item_row))
            except Exception:
                try:
                    raw.append(row_to_item(row))
                except Exception:
                    continue
        return _dedupe_agenda_items_in_memory(raw)

    exact_rows: list[Any] = []
    window_rows: list[Any] = []
    open_rows: list[Any] = []
    for row in rows:
        try:
            item_row = dict(row)
        except Exception:
            item_row = row
        row_iso = _row_date_iso_safe(item_row)
        if row_iso == selected:
            exact_rows.append(row)
            continue
        if row_iso:
            try:
                row_date = parse_date(row_iso)
                if start_date <= row_date <= end_date:
                    window_rows.append(row)
            except Exception:
                pass
        else:
            open_rows.append(row)

    for chosen in (exact_rows, window_rows, open_rows, rows):
        items = to_items(chosen)
        if items:
            # Ordenação visual: data, hora, tipo/título. Mantém as reuniões do dia em ordem.
            items.sort(key=lambda it: (normalize_text(it.get("data")) or "9999-12-31", normalize_db_time(it.get("hora") or it.get("hora_inicio")) or "99:99", normalize_text(it.get("titulo"))))
            return items[:agenda_carryover_limit()]
    return []


def query_rows_for_period(data: Optional[str], inicio: Optional[str], fim: Optional[str], include_done: bool) -> list[sqlite3.Row]:
    """Consulta leve para a Linha do Dia.

    Correção v32:
    - evita comparar `arquivada` como inteiro, pois em alguns bancos Supabase a coluna
      pode existir como boolean/texto legado;
    - compara datas por `SUBSTR(CAST(data AS TEXT), 1, 10)`, tolerando DATE, TEXT e TIMESTAMP;
    - mantém carryover limitado para não travar a página inicial.
    """
    archived_ok = _not_archived_condition()
    with get_conn() as conn:
        if inicio and fim:
            inicio = normalize_request_date(inicio)
            fim = normalize_request_date(fim)
            if include_done:
                sql = """
                    SELECT * FROM atividades
                     WHERE SUBSTR(CAST(data AS TEXT), 1, 10) BETWEEN ? AND ?
                     ORDER BY SUBSTR(CAST(data AS TEXT), 1, 10) ASC, COALESCE(hora_inicio, '') ASC, titulo ASC
                     LIMIT ?
                """
                return list(conn.execute(sql, (inicio, fim, agenda_carryover_limit())).fetchall())

            placeholders, statuses = _done_status_placeholders()
            sql = f"""
                SELECT * FROM atividades
                 WHERE SUBSTR(CAST(data AS TEXT), 1, 10) BETWEEN ? AND ?
                   AND LOWER(COALESCE(status, '')) NOT IN ({placeholders})
                   AND LOWER(COALESCE(tipo, '')) NOT LIKE '%acomp%'
                   AND {archived_ok}
                 ORDER BY SUBSTR(CAST(data AS TEXT), 1, 10) ASC, COALESCE(hora_inicio, '') ASC, titulo ASC
                 LIMIT ?
            """
            return list(conn.execute(sql, (inicio, fim, *statuses, agenda_carryover_limit())).fetchall())

        selected = normalize_request_date(data or date.today().isoformat())
        selected = normalize_request_date(selected)
        if include_done:
            sql = """
                SELECT * FROM atividades
                 WHERE SUBSTR(CAST(data AS TEXT), 1, 10) = ?
                 ORDER BY COALESCE(hora_inicio, '') ASC, titulo ASC
                 LIMIT ?
            """
            return list(conn.execute(sql, (selected, agenda_carryover_limit())).fetchall())

        today_str = date.today().isoformat()
        carryover_limit_date = min(selected, today_str)
        carryover_start = (parse_date(carryover_limit_date) - timedelta(days=agenda_carryover_days())).isoformat()
        placeholders, statuses = _done_status_placeholders()

        sql = f"""
            SELECT * FROM atividades
             WHERE (
                    SUBSTR(CAST(data AS TEXT), 1, 10) = ?
                    AND LOWER(COALESCE(status, '')) NOT IN ({placeholders})
                    AND {archived_ok}
                   )
                OR (
                    SUBSTR(CAST(data AS TEXT), 1, 10) >= ?
                    AND SUBSTR(CAST(data AS TEXT), 1, 10) < ?
                    AND LOWER(COALESCE(status, '')) NOT IN ({placeholders})
                    AND LOWER(COALESCE(tipo, '')) NOT LIKE '%acomp%'
                    AND {archived_ok}
                   )
             ORDER BY SUBSTR(CAST(data AS TEXT), 1, 10) ASC, COALESCE(hora_inicio, '') ASC, titulo ASC
             LIMIT ?
        """
        return list(conn.execute(sql, (selected, *statuses, carryover_start, carryover_limit_date, *statuses, agenda_carryover_limit())).fetchall())

def query_rows_exact_date(data_value: str, include_done: bool = True) -> list[sqlite3.Row]:
    data_value = normalize_request_date(data_value)
    with get_conn() as conn:
        if include_done:
            sql = """
                SELECT * FROM atividades
                 WHERE SUBSTR(CAST(data AS TEXT), 1, 10) = ?
                 ORDER BY COALESCE(hora_inicio, ''), titulo
                 LIMIT ?
            """
            return list(conn.execute(sql, (data_value, agenda_carryover_limit())).fetchall())
        placeholders, statuses = _done_status_placeholders()
        sql = f"""
            SELECT * FROM atividades
             WHERE SUBSTR(CAST(data AS TEXT), 1, 10) = ?
               AND LOWER(COALESCE(status, '')) NOT IN ({placeholders})
               AND {_not_archived_condition()}
             ORDER BY COALESCE(hora_inicio, ''), titulo
             LIMIT ?
        """
        return list(conn.execute(sql, (data_value, *statuses, agenda_carryover_limit())).fetchall())

def query_rows_between_dates(inicio: str, fim: str, include_done: bool = True) -> list[sqlite3.Row]:
    parse_date(inicio)
    parse_date(fim)
    with get_conn() as conn:
        if include_done:
            sql = "SELECT * FROM atividades WHERE data BETWEEN ? AND ? ORDER BY data ASC, COALESCE(hora_inicio, ''), titulo"
            return list(conn.execute(sql, (inicio, fim)).fetchall())
        placeholders, statuses = _done_status_placeholders()
        sql = f"SELECT * FROM atividades WHERE data BETWEEN ? AND ? AND LOWER(COALESCE(status, '')) NOT IN ({placeholders}) ORDER BY data ASC, COALESCE(hora_inicio, ''), titulo"
        return list(conn.execute(sql, (inicio, fim, *statuses)).fetchall())


def query_overdue_open_rows(reference_date: Optional[str] = None, tipo: str = "all") -> list[Any]:
    """Retorna pendências vencidas com base na data de referência escolhida na tela.

    Esta função evita depender de comparações SQL frágeis entre DATE/TEXT/TIMESTAMP
    e corrige o bug do filtro Atrasadas: a referência deve ser a data selecionada
    no campo da Linha do Dia, não sempre a data atual do servidor/navegador.
    """
    ref_iso = normalize_request_date(reference_date or date.today().isoformat())
    ref = parse_date(ref_iso)
    tipo_norm = normalize_text(tipo).lower()
    if tipo_norm in {"all", "todos", ""}:
        tipo_norm = "tarefas"
    rows_out: list[Any] = []
    seen: set[str] = set()

    def _fetch_overdue_candidates() -> list[Any]:
        """Busca diretamente todos os itens anteriores à referência.

        A versão anterior dependia dos registros mais recentes (_line_day_candidate_rows).
        Em bases com muitos cards, tarefas antigas podiam ficar fora da amostra e o filtro
        Atrasadas aparecia vazio mesmo existindo pendências vencidas.
        """
        limit = max(agenda_carryover_limit() * 120, 30000)
        placeholders, statuses = _done_status_placeholders()
        archived_ok = _not_archived_condition()
        sql = f"""
            SELECT * FROM atividades
             WHERE SUBSTR(CAST(data AS TEXT), 1, 10) < ?
               AND LOWER(COALESCE(status, '')) NOT IN ({placeholders})
               AND LOWER(COALESCE(tipo, '')) NOT LIKE '%acomp%'
               AND {archived_ok}
             ORDER BY SUBSTR(CAST(data AS TEXT), 1, 10) ASC, COALESCE(hora_inicio, '') ASC, titulo ASC
             LIMIT ?
        """
        with get_conn() as conn:
            try:
                return list(conn.execute(sql, (ref_iso, *statuses, limit)).fetchall())
            except Exception:
                return _line_day_candidate_rows(conn, limit=limit)

    candidates = _fetch_overdue_candidates()

    for row in candidates:
        try:
            item = dict(row)
        except Exception:
            item = row
        rid = str(item.get("id") if isinstance(item, dict) else "")
        if rid and rid in seen:
            continue
        if _activity_archived_python(item) or _activity_is_done_python(item):
            continue
        if _activity_is_acompanhamento_python(item):
            continue
        row_iso = _row_date_iso_safe(item)
        if not row_iso:
            continue
        try:
            row_date = parse_date(row_iso)
        except Exception:
            continue
        if not row_date < ref:
            continue

        item_tipo = normalize_text(item.get("tipo") if isinstance(item, dict) else "").lower()
        item_fonte = normalize_text(item.get("fonte") if isinstance(item, dict) else "").lower()
        item_title = normalize_text(item.get("titulo") if isinstance(item, dict) else "").lower()
        is_meeting = (
            "reuni" in item_tipo
            or "meeting" in item_tipo
            or "outlook" in item_fonte
            or "teams" in item_fonte
            or bool(item.get("outlook_entry_id") if isinstance(item, dict) else False)
        )
        is_task = ("tarefa" in item_tipo or "pend" in item_tipo or "task" in item_tipo) or not is_meeting
        if tipo_norm in {"tasks", "tarefas", "tarefa"} and not is_task:
            continue
        if tipo_norm in {"meetings", "reunioes", "reuniões", "reuniao", "reunião"} and not is_meeting:
            continue

        if rid:
            seen.add(rid)
        rows_out.append(row)
        if len(rows_out) >= agenda_carryover_limit():
            break

    return _sort_rows_line_day(rows_out)


def _ascii_norm(value: Any) -> str:
    text = normalize_text(value).strip().lower()
    text = text.replace("ã", "a").replace("á", "a").replace("à", "a").replace("â", "a")
    text = text.replace("é", "e").replace("ê", "e").replace("í", "i")
    text = text.replace("ó", "o").replace("ô", "o").replace("õ", "o").replace("ú", "u")
    text = text.replace("ç", "c")
    return text.encode("ascii", "ignore").decode("ascii")


def is_meeting_type(tipo: str) -> bool:
    value = _ascii_norm(tipo)
    return any(token in value for token in ["reuni", "comite", "comit", "meeting", "alinhamento"])


def is_meeting_row(row: Any) -> bool:
    def get(key: str) -> Any:
        try:
            return row[key]
        except Exception:
            return getattr(row, key, "")
    tipo = get("tipo")
    fonte = _ascii_norm(get("fonte"))
    outlook_id = normalize_text(get("outlook_entry_id"))
    titulo = _ascii_norm(get("titulo"))
    descricao = _ascii_norm(get("descricao"))
    if is_meeting_type(normalize_text(tipo)):
        return True
    if fonte in {"outlook", "teams", "microsoft outlook", "microsoft teams"}:
        return True
    if outlook_id:
        return True
    # Apenas sinais fortes: evita transformar tarefas locais como "Enviar resumo daily" em reunião.
    if any(token in titulo for token in ["war room", "comite", "comit", "alinhamento tecnico", "reuniao "]):
        return True
    if "microsoft teams" in descricao or "teams" in descricao and any(token in titulo for token in ["war room", "alinhamento", "reuniao"]):
        return True
    return False


def _agenda_dedupe_project(value: Any) -> str:
    project = " ".join(_ascii_norm(value or "Projeto nao informado").split())
    if not project or ("projeto" in project and "informado" in project):
        return "projeto nao informado"
    return project

def _dedupe_agenda_items_in_memory(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Remove duplicidades visuais sem descartar o item mais rico.

    V3: alem de deduplicar reunioes Outlook por data/hora/titulo, tambem
    consolida cards manuais por titulo + data + projeto. A duplicidade atual
    nasce quando uma copia local/pendente e uma copia gravada no banco ficam
    com tipo ou hora diferentes; por isso, para cards manuais, hora e tipo nao
    podem fazer parte da chave principal.
    """
    grouped: dict[str, dict[str, Any]] = {}

    def is_manual(item: dict[str, Any]) -> bool:
        origin = _ascii_norm(item.get("origem") or item.get("fonte") or "")
        desc = _ascii_norm(item.get("descricao") or item.get("pauta") or item.get("anotacoes") or "")
        if item.get("outlook_entry_id"):
            return False
        return (
            "agenda executiva" in origin
            or "manual" in origin
            or "local" in origin
            or "registro criado manualmente" in desc
            or not item.get("outlook_entry_id")
        )

    def clean_title(item: dict[str, Any]) -> str:
        title = _ascii_norm(item.get("titulo", ""))
        title = title.replace("[jackeline]", "").replace("jackeline", "").strip()
        return " ".join(title.split())

    def key(item: dict[str, Any]) -> str:
        title = clean_title(item)
        data = normalize_db_date(item.get("data"))
        projeto = _agenda_dedupe_project(item.get("projeto"))
        outlook_id = normalize_text(item.get("outlook_entry_id"))
        if is_manual(item) and title and data:
            return "manual|" + "|".join([data, title, projeto])
        if outlook_id:
            return "outlook:" + outlook_id
        return "outlook-loose|" + "|".join([
            data,
            normalize_db_time(item.get("hora_inicio")),
            normalize_db_time(item.get("hora_fim")),
            title,
        ])

    def score(item: dict[str, Any]) -> tuple[int, str, int]:
        richness = 0
        for field in ["anotacoes", "pauta", "proximo_passo", "descricao", "pessoas", "teams_link", "outlook_entry_id"]:
            if normalize_text(item.get(field)):
                richness += 1
        if normalize_text(item.get("status")) not in {"", "Planejada"}:
            richness += 2
        if normalize_db_time(item.get("hora_inicio")):
            richness += 3
        if normalize_text(item.get("tipo")):
            richness += 1
        if item.get("tem_pauta_vinculada"):
            richness += 5
        return (richness, normalize_text(item.get("atualizado_em")), _parse_positive_int(item.get("id")))

    for item in items:
        k = key(item)
        if not k.strip("|"):
            k = "id:" + str(item.get("id"))
        current = grouped.get(k)
        if current is None or score(item) > score(current):
            grouped[k] = item
    return list(grouped.values())

def cleanup_duplicate_outlook_items(data: Optional[str] = None, inicio: Optional[str] = None, fim: Optional[str] = None) -> int:
    """Remove duplicidades Outlook/Teams do periodo preservando o card mais completo.

    Nao remove atividades locais puras. Quando houver anotacao/pauta, o item com
    mais conteudo e mantido. Isso evita a agenda duplicada apos sincronizar varios
    calendarios acessiveis.
    """
    try:
        rows = query_rows_for_period(data, inicio, fim, include_done=True)
    except Exception:
        return 0

    candidates: list[dict[str, Any]] = []
    for row in rows:
        try:
            item = row_to_item(row)
        except Exception:
            continue
        if is_meeting_row(row) and (normalize_text(item.get("outlook_entry_id")) or _ascii_norm(item.get("fonte")) in {"outlook", "teams", "microsoft outlook", "microsoft teams"}):
            candidates.append(item)

    if not candidates:
        return 0

    # Marca itens que ja possuem pauta vinculada para preservar o melhor registro.
    ids = [int(i.get("id") or 0) for i in candidates if int(i.get("id") or 0)]
    linked: set[int] = set()
    if ids:
        try:
            placeholders = ",".join(["?"] * len(ids))
            with get_conn() as conn:
                rows_link = conn.execute(f"SELECT atividade_id FROM pautas_reunioes WHERE atividade_id IN ({placeholders})", tuple(ids)).fetchall()
            linked = {int(r["atividade_id"]) for r in rows_link if r["atividade_id"] is not None}
        except Exception:
            linked = set()
    for item in candidates:
        item["tem_pauta_vinculada"] = int(item.get("id") or 0) in linked

    grouped: dict[str, list[dict[str, Any]]] = {}
    for item in candidates:
        title = _ascii_norm(item.get("titulo", "")).replace("[jackeline]", "").replace("jackeline", "")
        title = " ".join(title.split())
        key = "|".join([normalize_db_date(item.get("data")), normalize_db_time(item.get("hora_inicio")), normalize_db_time(item.get("hora_fim")), title])
        grouped.setdefault(key, []).append(item)

    delete_ids: list[int] = []
    for group in grouped.values():
        if len(group) <= 1:
            continue
        keep = _dedupe_agenda_items_in_memory(group)[0]
        keep_id = int(keep.get("id") or 0)
        for item in group:
            item_id = int(item.get("id") or 0)
            if item_id and item_id != keep_id:
                delete_ids.append(item_id)

    if not delete_ids:
        return 0
    try:
        placeholders = ",".join(["?"] * len(delete_ids))
        with get_conn() as conn:
            conn.execute(f"DELETE FROM atividades WHERE id IN ({placeholders})", tuple(delete_ids))
        return len(delete_ids)
    except Exception:
        return 0


def clamp_outlook_sync_start(value: Optional[str]) -> str:
    """Garante que a sincronizao Outlook nunca busque reunies anteriores a 18/05/2026."""
    if value:
        parsed = parse_date(value)
        return max(parsed, OUTLOOK_SYNC_MIN_DATE).isoformat()
    return OUTLOOK_SYNC_MIN_DATE.isoformat()


def outlook_participacao_map() -> dict[str, dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT entry_id, concluido_em, classificacao, data_reunião, titulo FROM outlook_concluidas").fetchall()
    return {
        normalize_text(row["entry_id"]): {
            "entry_id": normalize_text(row["entry_id"]),
            "concluido_em": normalize_text(row["concluido_em"]),
            "classificacao": normalize_text(row["classificacao"]) or "Participei",
            "data_reunião": normalize_text(row["data_reunião"]),
            "titulo": normalize_text(row["titulo"]),
        }
        for row in rows
        if normalize_text(row["entry_id"])
    }


def resumo_participacao_outlook(inicio: str, fim: str) -> dict[str, int]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT classificacao, COUNT(*) AS total
            FROM outlook_concluidas
            WHERE COALESCE(data_reunião, '') BETWEEN ? AND ?
            GROUP BY classificacao
            """,
            (inicio, fim),
        ).fetchall()
    resumo = {"participei": 0, "nao_participei": 0, "classificadas": 0}
    for row in rows:
        classificacao = normalize_text(row["classificacao"]).lower()
        total = int(row["total"] or 0)
        if classificacao == "participei":
            resumo["participei"] += total
        elif classificacao == "no participei" or classificacao == "nao participei":
            resumo["nao_participei"] += total
    resumo["classificadas"] = resumo["participei"] + resumo["nao_participei"]
    return resumo


def resumo_dia(data_value: str) -> dict[str, Any]:
    local_rows = query_rows_exact_date(data_value, include_done=True)
    concluidas = sum(1 for row in local_rows if is_done(row["status"]) and normalize_text(row["status"]).lower() != "cancelada")
    concluidas_ou_canceladas_locais = sum(1 for row in local_rows if is_done(row["status"]))
    atrasadas = sum(1 for row in local_rows if (not is_done(row["status"])) and parse_date(row["data"]) < date.today())
    reunioes_locais = sum(1 for row in local_rows if is_meeting_type(row["tipo"]))
    if outlook_live_enabled():
        reunioes_outlook, outlook_status = buscar_reunioes_outlook(data=data_value)
        participacao = resumo_participacao_outlook(data_value, data_value)
    else:
        reunioes_outlook, outlook_status = [], "Outlook: reunies sincronizadas via Supabase."
        participacao = {"participei": 0, "nao_participei": 0, "classificadas": 0}

    total_reunioes_periodo = reunioes_locais + len(reunioes_outlook) + participacao["classificadas"]
    total_itens_dia = len(local_rows) + len(reunioes_outlook) + participacao["classificadas"]
    pendentes_dia = max(total_itens_dia - concluidas_ou_canceladas_locais - participacao["classificadas"], 0)

    return {
        "total": total_itens_dia,
        "concluidas": concluidas,
        "atrasadas": atrasadas,
        "reunioes": total_reunioes_periodo,
        "pendentes": pendentes_dia,
        "participei": participacao["participei"],
        "nao_participei": participacao["nao_participei"],
        "outlook_status": outlook_status,
        "base_local": len(local_rows),
        "base_outlook": len(reunioes_outlook),
    }


def montar_metricas_periodo(inicio: str, fim: str) -> dict[str, Any]:
    start_date = parse_date(inicio)
    end_date = parse_date(fim)
    if end_date < start_date:
        raise HTTPException(status_code=400, detail="Perodo invlido: data final menor que data inicial.")

    local_rows = query_rows_between_dates(inicio, fim, include_done=True)
    local_items = [row_to_item(row) for row in local_rows]
    if outlook_live_enabled():
        outlook_items, outlook_status = buscar_reunioes_outlook(inicio=inicio, fim=fim)
        participacao = resumo_participacao_outlook(inicio, fim)
    else:
        outlook_items, outlook_status = [], "Outlook: reunies sincronizadas via Supabase."
        participacao = {"participei": 0, "nao_participei": 0, "classificadas": 0}

    from collections import Counter
    total = len(local_items) + len(outlook_items) + participacao["classificadas"]
    concluidas = sum(1 for item in local_items if is_done(item["status"]) and normalize_text(item["status"]).lower() != "cancelada")
    concluidas_ou_canceladas_locais = sum(1 for item in local_items if is_done(item["status"]))
    pendentes = max(total - concluidas_ou_canceladas_locais - participacao["classificadas"], 0)
    atrasadas = sum(1 for item in local_items if (not is_meeting_type(item.get("tipo", ""))) and (not is_done(item["status"])) and parse_date(item["data"]) < date.today())
    reunioes = sum(1 for item in local_items if is_meeting_type(item["tipo"])) + len(outlook_items) + participacao["classificadas"]

    status_counter = Counter()
    tipo_counter = Counter()
    origem_counter = Counter()
    dia_map: dict[str, dict[str, Any]] = {}

    current = start_date
    while current <= end_date:
        dia_map[current.isoformat()] = {
            "data": current.isoformat(),
            "total": 0,
            "concluidas": 0,
            "reunioes": 0,
            "atrasadas": 0,
            "atividades": 0,
            "reunioes_teams": 0,
            "participei": 0,
            "nao_participei": 0,
        }
        current += timedelta(days=1)

    for item in local_items:
        status = normalize_text(item["status"]) or "Planejada"
        tipo = normalize_text(item["tipo"]) or "Sem tipo"
        origem = normalize_text(item.get("fonte")) or "Local"
        origem_counter[origem] += 1
        status_counter[status] += 1
        tipo_counter[tipo] += 1
        bucket = dia_map.get(item["data"])
        if bucket:
            bucket["total"] += 1
            if is_meeting_type(tipo):
                bucket["reunioes"] += 1
                bucket["reunioes_teams"] += 1 if origem.lower() == "outlook" else 0
            else:
                bucket["atividades"] += 1
            if is_done(status) and status.lower() != 'cancelada':
                bucket["concluidas"] += 1
            if (not is_meeting_type(tipo)) and (not is_done(status)) and parse_date(item["data"]) < date.today():
                bucket["atrasadas"] += 1

    for item in outlook_items:
        origem_counter["Outlook"] += 1
        status_counter[normalize_text(item.get("status")) or "Outlook"] += 1
        tipo_counter["Reunio Outlook"] += 1
        bucket = dia_map.get(item.get("data") or "")
        if bucket:
            bucket["total"] += 1
            bucket["reunioes"] += 1
            bucket["reunioes_teams"] += 1

    if outlook_live_enabled():
        with get_conn() as conn:
            rows_participacao = conn.execute(
                "SELECT data_reunião, classificacao, COUNT(*) AS total FROM outlook_concluidas WHERE COALESCE(data_reunião, '') BETWEEN ? AND ? GROUP BY data_reunião, classificacao",
                (inicio, fim),
            ).fetchall()
    else:
        rows_participacao = []
    for row in rows_participacao:
        data_reunião = normalize_text(row["data_reunião"])
        classificacao = normalize_text(row["classificacao"]) or "Participei"
        quantidade = int(row["total"] or 0)
        status_counter[classificacao] += quantidade
        tipo_counter["Reunio Outlook"] += quantidade
        origem_counter["Outlook Classificado"] += quantidade
        bucket = dia_map.get(data_reunião)
        if bucket:
            bucket["total"] += quantidade
            bucket["reunioes"] += quantidade
            bucket["reunioes_teams"] += quantidade
            if classificacao.lower() == "participei":
                bucket["participei"] = bucket.get("participei", 0) + quantidade
            if classificacao.lower() in {"no participei", "nao participei"}:
                bucket["nao_participei"] = bucket.get("nao_participei", 0) + quantidade

    por_dia = [dia_map[key] for key in sorted(dia_map)]
    return {
        "periodo": {"inicio": inicio, "fim": fim},
        "resumo": {
            "total": total,
            "concluidas": concluidas,
            "pendentes": pendentes,
            "atrasadas": atrasadas,
            "reunioes": reunioes,
            "participei": participacao["participei"],
            "nao_participei": participacao["nao_participei"],
            "locais": len(local_rows),
            "outlook": len(outlook_items) + participacao["classificadas"],
            "outlook_status": outlook_status,
        },
        "por_status": [{"label": k, "valor": v} for k, v in status_counter.most_common()],
        "por_tipo": [{"label": k, "valor": v} for k, v in tipo_counter.most_common()],
        "por_origem": [{"label": k, "valor": v} for k, v in origem_counter.most_common()],
        "por_dia": por_dia,
    }


def metricas_fallback_payload(inicio: str, fim: str, erro: str = "") -> dict[str, Any]:
    """Resposta segura para a tela de métricas quando a base externa falha."""
    return {
        "periodo": {"inicio": inicio, "fim": fim},
        "resumo": {
            "total": 0, "concluidas": 0, "pendentes": 0, "atrasadas": 0,
            "reunioes": 0, "participei": 0, "nao_participei": 0,
            "locais": 0, "outlook": 0, "outlook_status": "Indisponível",
            "aviso": erro or "Métricas temporariamente indisponíveis.",
        },
        "por_status": [],
        "por_tipo": [],
        "por_origem": [],
        "por_dia": [],
        "warnings": [erro] if erro else [],
    }


def ensure_audit_schema(conn):
    pk = "BIGSERIAL PRIMARY KEY" if using_postgres() else "INTEGER PRIMARY KEY AUTOINCREMENT"
    conn.execute(f"CREATE TABLE IF NOT EXISTS auditoria_operacoes (id {pk}, ocorrido_em TEXT NOT NULL, usuario TEXT NOT NULL, metodo TEXT NOT NULL, rota TEXT NOT NULL, status_http INTEGER NOT NULL)")


def record_audit_event(actor, method, route, status):
    with get_conn() as conn:
        conn.execute("INSERT INTO auditoria_operacoes (ocorrido_em, usuario, metodo, rota, status_http) VALUES (?, ?, ?, ?, ?)", (now_iso(), actor, method, route, status))


@app.get("/api/admin/auditoria")
def listar_auditoria(request: Request, limite: int = Query(100, ge=1, le=500)):
    _require_admin(request)
    with get_conn() as conn:
        rows = conn.execute("SELECT id, ocorrido_em, usuario, metodo, rota, status_http FROM auditoria_operacoes ORDER BY id DESC LIMIT ?", (limite,)).fetchall()
    return {"items": [dict(row) for row in rows]}


@app.on_event("startup")
def startup() -> None:
    init_db()
    with get_conn() as conn:
        ensure_audit_schema(conn)
        if PRODUCTION:
            admin = conn.execute("SELECT id FROM usuarios WHERE perfil = ? AND ativo = 1 LIMIT 1", ("admin",)).fetchone()
            if not admin:
                raise RuntimeError("Nenhum administrador ativo. Configure o usuario inicial antes do deploy.")




ADMIN_SIDEBAR_SCRIPT_TAG = '<script src="/static/ae-admin-sidebar.js?v=41d4a4baf16c0f8e"></script>'

@lru_cache(maxsize=64)
def _read_static_html(filename: str) -> str:
    return (STATIC_DIR / filename).read_text(encoding="utf-8")

def html_page_with_admin_sidebar(filename: str) -> HTMLResponse:
    path = STATIC_DIR / filename
    try:
        html = _read_static_html(filename) if PRODUCTION else path.read_text(encoding="utf-8", errors="ignore")
        if "ae-navigation-boost.js" not in html:
            lower = html.lower()
            idx = lower.rfind("</body>")
            if idx >= 0:
                html = html[:idx] + '<script src="/static/ae-navigation-boost.js?v=6cfb0bc736d0e5a5"></script>' + html[idx:]
            else:
                html = html.rstrip() + '<script src="/static/ae-navigation-boost.js?v=6cfb0bc736d0e5a5"></script>'
        if filename != "admin.html" and "ae-admin-sidebar.js" not in html:
            lower = html.lower()
            idx = lower.rfind("</body>")
            if idx >= 0:
                html = html[:idx] + ADMIN_SIDEBAR_SCRIPT_TAG + html[idx:]
            else:
                html = html.rstrip() + ADMIN_SIDEBAR_SCRIPT_TAG
        if os.getenv("RAILWAY_ENVIRONMENT_ID"):
            html = html.replace("</head>", "<script>window.__PULSEOS_ALWAYS_ON__=true;</script></head>", 1)
        return HTMLResponse(content=html, headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
        })
    except Exception:
        return HTMLResponse(content="<h1>Erro ao carregar página</h1>", status_code=500)

@app.get("/favicon.ico", include_in_schema=False)
def favicon_ico():
    return FileResponse(STATIC_DIR / "favicon.ico", media_type="image/x-icon")


@app.get("/manifest.webmanifest", include_in_schema=False)
def manifest_webmanifest():
    return FileResponse(STATIC_DIR / "manifest.webmanifest", media_type="application/manifest+json")


@app.get("/")
def index():
    return html_page_with_admin_sidebar("index.html")


@app.get("/agenda")
def legacy_agenda_redirect():
    return RedirectResponse(url="/", status_code=303)


@app.get("/agenda-executiva")
def agenda_executiva_page():
    return html_page_with_admin_sidebar("index.html")


@app.get("/recuperar-cards.html", include_in_schema=False)
def recuperar_cards_html_page():
    return FileResponse(STATIC_DIR / "recuperar-cards.html")


@app.get("/recuperar-cards", include_in_schema=False)
def recuperar_cards_page():
    return FileResponse(STATIC_DIR / "recuperar-cards.html")



@app.get("/delegar-tarefas")
def delegar_tarefas_page():
    return FileResponse(STATIC_DIR / "delegar-tarefas.html")


@app.get("/acompanhamentos")
def acompanhamentos_page():
    return html_page_with_admin_sidebar("acompanhamentos.html")

@app.get("/acompanhamentos.html", include_in_schema=False)
def acompanhamentos_html_page():
    return html_page_with_admin_sidebar("acompanhamentos.html")


@app.get("/api/acompanhamentos/pendencias/status")
def api_acompanhamentos_pendencias_status():
    try:
        init_db()
        with get_conn() as conn:
            row = conn.execute("SELECT COUNT(*) AS total FROM acompanhamento_pendencias").fetchone()
            total = int((dict(row) if not isinstance(row, dict) else row).get("total", 0)) if row else 0
        return {"ok": True, "build": "4000-acompanhamentos-prod", "schema": "ok", "total": total}
    except Exception as exc:
        return {"ok": False, "build": "4000-acompanhamentos-prod", "schema": "erro", "error": str(exc)}

@app.get("/admin", include_in_schema=False)
def admin_page(request: Request):
    if not is_admin_user_value(current_auth_user(request)):
        if wants_json(request):
            raise HTTPException(status_code=403, detail="Acesso restrito ao administrador.")
        return RedirectResponse(url="/", status_code=303)
    return html_page_with_admin_sidebar("admin.html")


@app.get("/admin.html", include_in_schema=False)
def admin_html_page(request: Request):
    return admin_page(request)

@app.get("/metricas")
def metricas_page():
    return html_page_with_admin_sidebar("metricas.html")


@app.get("/pautas")
def pautas_page():
    return RedirectResponse(url="/", status_code=303)


@app.get("/reprogramacoes")
def reprogramacoes_page():
    # v4021: modulo independente de Reprogramacoes descontinuado.
    # Dados e APIs legadas permanecem preservados temporariamente para rastreabilidade.
    return RedirectResponse(url="/acompanhamentos", status_code=303)


@app.get("/carregando")
def loading_page():
    # Rota legada: evita splash antigo e redirecionamento demorado.
    return RedirectResponse(url="/", status_code=303)



def pauta_row_to_item(row: Any) -> dict[str, Any]:
    item = dict(row)
    item.setdefault("titulo", "")
    item.setdefault("data", "")
    item.setdefault("pauta", "")
    item.setdefault("anotacoes", "")
    item.setdefault("status", "Aberta")
    item.setdefault("arquivada", 0)
    item.setdefault("criado_em", "")
    item.setdefault("atualizado_em", "")
    item.setdefault("arquivado_em", "")
    item.setdefault("atividade_id", None)
    item.setdefault("origem", "Manual")
    item["data"] = normalize_db_date(item.get("data"))
    item["titulo"] = normalize_text(item.get("titulo"))
    item["pauta"] = normalize_text(item.get("pauta"))
    item["anotacoes"] = normalize_text(item.get("anotacoes"))
    item["status"] = normalize_text(item.get("status")) or "Aberta"
    item["arquivada"] = bool(item.get("arquivada"))
    item["origem"] = normalize_text(item.get("origem")) or "Manual"
    try:
        item["atividade_id"] = int(item["atividade_id"]) if item.get("atividade_id") not in (None, "") else None
    except Exception:
        item["atividade_id"] = None
    item["tipo_item"] = "pauta"
    return item


@app.post("/api/pautas-reunioes")
def criar_pauta_reunião(payload: PautaReuniãoCreate):
    ensure_pautas_reunioes_ready()
    titulo = normalize_text(payload.titulo)
    if not titulo:
        raise HTTPException(status_code=400, detail="Informe o projeto ou título da reunião.")
    parse_date(payload.data)
    timestamp = now_iso()
    status = normalize_text(payload.status) or "Aberta"
    arquivada = db_archived_value(status.lower() == "arquivada")
    arquivado_em = timestamp if arquivada else ""
    with get_conn() as conn:
        sql = """
            INSERT INTO pautas_reunioes (
                titulo, data, pauta, anotacoes, status, arquivada, criado_em, atualizado_em, arquivado_em,
                atividade_id, origem
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """
        if using_postgres():
            sql += " RETURNING id"
        cursor = conn.execute(sql, (
            titulo,
            db_date_value(payload.data),
            normalize_text(payload.pauta),
            normalize_text(payload.anotacoes),
            status,
            arquivada,
            timestamp,
            timestamp,
            arquivado_em,
            payload.atividade_id,
            normalize_text(payload.origem) or ("Reunio" if payload.atividade_id else "Manual"),
        ))
        if using_postgres():
            row = cursor.fetchone()
            pauta_id = int(row["id"])
        else:
            pauta_id = int(cursor.lastrowid)
    return {"mensagem": "Pauta salva com sucesso.", "id": pauta_id}


@app.get("/api/pautas-reunioes")
def listar_pautas_reunioes(
    q: str = "",
    inicio: str = "",
    fim: str = "",
    incluir_arquivadas: bool = False,
):
    ensure_pautas_reunioes_ready()
    filtros: list[str] = []
    params: list[Any] = []

    if inicio:
        parse_date(inicio)
        filtros.append("data >= ?")
        params.append(db_date_value(inicio))
    if fim:
        parse_date(fim)
        filtros.append("data <= ?")
        params.append(db_date_value(fim))
    if not incluir_arquivadas:
        filtros.append("LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) NOT IN ('1', 'true', 't', 'yes', 'sim')")
    termo = normalize_text(q)
    if termo:
        filtros.append("(LOWER(COALESCE(titulo, '')) LIKE ? OR LOWER(COALESCE(pauta, '')) LIKE ? OR LOWER(COALESCE(anotacoes, '')) LIKE ?)")
        like = f"%{termo.lower()}%"
        params.extend([like, like, like])

    where = " WHERE " + " AND ".join(filtros) if filtros else ""
    sql = f"""
        SELECT * FROM pautas_reunioes
        {where}
        ORDER BY data DESC, atualizado_em DESC, id DESC
        LIMIT 120
    """
    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    return {"items": [pauta_row_to_item(row) for row in rows]}


@app.get("/api/pautas-reunioes/{pauta_id}")
def obter_pauta_reunião(pauta_id: int):
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Pauta no encontrada.")
    return pauta_row_to_item(row)


@app.put("/api/pautas-reunioes/{pauta_id}")
def atualizar_pauta_reunião(pauta_id: int, payload: PautaReuniãoUpdate):
    init_db()
    if payload.data:
        parse_date(payload.data)
    try:
        with get_conn() as conn:
            ensure_minimal_pautas_table(conn)
            row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Pauta no encontrada.")
            # Preserva título/data se o frontend mandar vazio.
            if not normalize_text(payload.titulo):
                payload.titulo = normalize_text(row["titulo"])
            if not normalize_text(payload.data):
                payload.data = normalize_db_date(row["data"])
            safe_update_pauta(conn, pauta_id, payload, normalize_text(payload.status) or "Aberta")
        return {"mensagem": "Pauta atualizada com sucesso.", "id": pauta_id}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erro ao atualizar pauta: {exc}") from exc



@app.delete("/api/pautas-reunioes/{pauta_id}")
def excluir_pauta_reunião(pauta_id: int):
    """Exclui definitivamente uma pauta/anotao.

    Importante: quando a pauta est vinculada a uma reunio, a excluso remove
    apenas o registro do Caderno Executivo. A reunio original em `atividades`
    permanece preservada.
    """
    init_db()
    try:
        with get_conn() as conn:
            ensure_minimal_pautas_table(conn)
            row = conn.execute("SELECT id FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Pauta no encontrada.")
            conn.execute("DELETE FROM pautas_reunioes WHERE id = ?", (pauta_id,))
        return {"mensagem": "Pauta excluda com sucesso.", "id": pauta_id}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erro ao excluir pauta: {exc}") from exc


@app.patch("/api/pautas-reunioes/{pauta_id}/arquivar")
def arquivar_pauta_reunião(pauta_id: int):
    init_db()
    try:
        with get_conn() as conn:
            ensure_minimal_pautas_table(conn)
            row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Pauta no encontrada.")
            now = now_iso()
            columns = safe_get_table_columns(conn, "pautas_reunioes")
            pairs = []
            vals = []
            if "status" in columns:
                pairs.append("status = ?")
                vals.append("Arquivada")
            if "arquivada" in columns:
                pairs.append("arquivada = ?")
                vals.append("1")
            if "arquivado_em" in columns:
                pairs.append("arquivado_em = ?")
                vals.append(now)
            if "atualizado_em" in columns:
                pairs.append("atualizado_em = ?")
                vals.append(now)
            vals.append(pauta_id)
            conn.execute(f"UPDATE pautas_reunioes SET {', '.join(pairs)} WHERE id = ?", tuple(vals))
        return {"mensagem": "Pauta arquivada com sucesso.", "id": pauta_id, "status": "Arquivada"}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erro ao arquivar pauta: {exc}") from exc



def safe_pauta_bool(value: Any) -> bool:
    text = normalize_text(value).lower()
    if text in {"1", "true", "t", "yes", "sim", "arquivada"}:
        return True
    if text in {"0", "false", "f", "no", "nao", "no", "", "none", "null"}:
        return False
    return bool(value)


def safe_get_table_columns(conn: Any, table_name: str) -> set[str]:
    try:
        if using_postgres():
            rows = conn.execute(
                """
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = ?
                """,
                (table_name,),
            ).fetchall()
            return {normalize_text(row["column_name"]) for row in rows}
        rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
        return {normalize_text(row[1]) for row in rows}
    except Exception:
        return set()


def ensure_minimal_pautas_table(conn: Any) -> None:
    """Cria o mnimo necessrio para o Caderno Executivo funcionar sem 500."""
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pautas_reunioes (
                id BIGSERIAL PRIMARY KEY,
                titulo TEXT NOT NULL,
                data DATE NOT NULL,
                pauta TEXT DEFAULT '',
                anotacoes TEXT DEFAULT '',
                status TEXT DEFAULT 'Aberta',
                arquivada TEXT DEFAULT '0',
                criado_em TEXT,
                atualizado_em TEXT,
                arquivado_em TEXT
            )
            """
        )
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pautas_reunioes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                titulo TEXT NOT NULL,
                data TEXT NOT NULL,
                pauta TEXT DEFAULT '',
                anotacoes TEXT DEFAULT '',
                status TEXT DEFAULT 'Aberta',
                arquivada TEXT DEFAULT '0',
                criado_em TEXT,
                atualizado_em TEXT,
                arquivado_em TEXT
            )
            """
        )
    for column_name, definition in {
        "pauta": "TEXT DEFAULT ''",
        "anotacoes": "TEXT DEFAULT ''",
        "status": "TEXT DEFAULT 'Aberta'",
        "arquivada": "TEXT DEFAULT '0'",
        "criado_em": "TEXT DEFAULT ''",
        "atualizado_em": "TEXT DEFAULT ''",
        "arquivado_em": "TEXT DEFAULT ''",
        "atividade_id": "INTEGER",
        "origem": "TEXT DEFAULT 'Manual'",
    }.items():
        try:
            ensure_table_columns(conn, "pautas_reunioes", {column_name: definition})
        except Exception:
            pass


def pauta_row_to_item_safe(row: Any, columns: set[str] | None = None) -> dict[str, Any]:
    item = dict(row)
    item.setdefault("id", None)
    item.setdefault("titulo", "")
    item.setdefault("data", "")
    item.setdefault("pauta", "")
    item.setdefault("anotacoes", "")
    item.setdefault("status", "Aberta")
    item.setdefault("arquivada", False)
    item.setdefault("criado_em", "")
    item.setdefault("atualizado_em", "")
    item.setdefault("arquivado_em", "")
    item.setdefault("atividade_id", None)
    item.setdefault("origem", "Manual")
    item["data"] = normalize_db_date(item.get("data"))
    item["arquivada"] = safe_pauta_bool(item.get("arquivada"))
    item["origem"] = normalize_text(item.get("origem")) or "Manual"
    try:
        item["atividade_id"] = int(item["atividade_id"]) if item.get("atividade_id") not in (None, "") else None
    except Exception:
        item["atividade_id"] = None
    item["tipo_item"] = "pauta"
    return item


def safe_insert_pauta(conn: Any, payload: PautaReuniãoCreate, status: str = "Aberta") -> int:
    """Insere pauta com fallback para schemas antigos."""
    timestamp = now_iso()
    titulo = normalize_text(payload.titulo)
    data_value = db_date_value(payload.data)
    pauta = normalize_text(payload.pauta)
    anotacoes = normalize_text(payload.anotacoes)
    origem = normalize_text(getattr(payload, "origem", "")) or ("Reunio" if getattr(payload, "atividade_id", None) else "Manual")
    atividade_id = getattr(payload, "atividade_id", None)
    arquivada_value = "1" if status.lower() == "arquivada" else "0"
    columns = safe_get_table_columns(conn, "pautas_reunioes")

    base_cols = ["titulo", "data", "pauta", "anotacoes", "status", "arquivada", "criado_em", "atualizado_em", "arquivado_em"]
    base_vals = [titulo, data_value, pauta, anotacoes, status, arquivada_value, timestamp, timestamp, timestamp if status.lower() == "arquivada" else ""]

    if "atividade_id" in columns:
        base_cols.append("atividade_id")
        base_vals.append(atividade_id)
    if "origem" in columns:
        base_cols.append("origem")
        base_vals.append(origem)

    placeholders = ", ".join(["?"] * len(base_cols))
    col_sql = ", ".join(base_cols)
    sql = f"INSERT INTO pautas_reunioes ({col_sql}) VALUES ({placeholders})"
    if using_postgres():
        sql += " RETURNING id"
    cursor = conn.execute(sql, tuple(base_vals))
    if using_postgres():
        row = cursor.fetchone()
        return int(row["id"])
    return int(cursor.lastrowid)


def safe_update_pauta(conn: Any, pauta_id: int, payload: PautaReuniãoUpdate | PautaReuniãoCreate, status: str | None = None) -> None:
    """Atualiza pauta com fallback para schemas antigos."""
    timestamp = now_iso()
    final_status = normalize_text(status or payload.status) or "Aberta"
    arquivada_value = "1" if final_status.lower() == "arquivada" else "0"
    columns = safe_get_table_columns(conn, "pautas_reunioes")

    pairs: list[str] = []
    values: list[Any] = []
    for col, val in [
        ("titulo", normalize_text(payload.titulo)),
        ("data", db_date_value(payload.data)),
        ("pauta", normalize_text(payload.pauta)),
        ("anotacoes", normalize_text(payload.anotacoes)),
        ("status", final_status),
        ("arquivada", arquivada_value),
        ("atualizado_em", timestamp),
    ]:
        if col in columns:
            pairs.append(f"{col} = ?")
            values.append(val)

    if "arquivado_em" in columns and final_status.lower() == "arquivada":
        pairs.append("arquivado_em = ?")
        values.append(timestamp)
    if "atividade_id" in columns and getattr(payload, "atividade_id", None) is not None:
        pairs.append("atividade_id = ?")
        values.append(getattr(payload, "atividade_id", None))
    if "origem" in columns:
        pairs.append("origem = ?")
        values.append(normalize_text(getattr(payload, "origem", "")) or "Manual")

    if not pairs:
        return
    values.append(pauta_id)
    conn.execute(f"UPDATE pautas_reunioes SET {', '.join(pairs)} WHERE id = ?", tuple(values))


@app.get("/api/caderno-executivo/diagnostico")
def diagnosticar_caderno_executivo():
    """Diagnstico rpido da tabela de pautas para suporte."""
    try:
        init_db()
        with get_conn() as conn:
            ensure_minimal_pautas_table(conn)
            if using_postgres():
                rows = conn.execute(
                    """
                    SELECT column_name, data_type
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'pautas_reunioes'
                    ORDER BY ordinal_position
                    """
                ).fetchall()
                columns = [dict(row) for row in rows]
            else:
                rows = conn.execute("PRAGMA table_info(pautas_reunioes)").fetchall()
                columns = [{"column_name": row[1], "data_type": row[2]} for row in rows]
            total = conn.execute("SELECT COUNT(*) AS total FROM pautas_reunioes").fetchone()["total"]
        return {"status": "ok", "database": "postgres" if using_postgres() else "sqlite", "total": total, "columns": columns}
    except Exception as exc:
        return {"status": "erro", "erro": str(exc), "database": "postgres" if using_postgres() else "sqlite", "columns": []}


# v14.30.27 arquivadas ocultas por padro

def filtrar_pautas_arquivadas_padrao(items: list[dict[str, Any]], incluir_arquivadas: bool = False) -> list[dict[str, Any]]:
    if incluir_arquivadas:
        return items
    filtradas: list[dict[str, Any]] = []
    for item in items:
        status = normalize_text(item.get("status")).lower()
        arquivada = item.get("arquivada")
        if status == "arquivada" or arquivada is True:
            continue
        filtradas.append(item)
    return filtradas

@app.get("/api/caderno-executivo")
def listar_caderno_executivo(
    q: str = "",
    inicio: str = "",
    fim: str = "",
    incluir_arquivadas: bool = False,
):
    """Lista pautas e reunies sem derrubar a pgina por schema legado."""
    init_db()
    termo = normalize_text(q).lower()
    if inicio:
        parse_date(inicio)
    if fim:
        parse_date(fim)

    items: list[dict[str, Any]] = []
    warnings: list[str] = []

    with get_conn() as conn:
        try:
            ensure_minimal_pautas_table(conn)
            pauta_filters: list[str] = []
            pauta_params: list[Any] = []
            if inicio:
                pauta_filters.append("data >= ?")
                pauta_params.append(db_date_value(inicio))
            if fim:
                pauta_filters.append("data <= ?")
                pauta_params.append(db_date_value(fim))
            if termo:
                pauta_filters.append("(LOWER(COALESCE(titulo, '')) LIKE ? OR LOWER(COALESCE(pauta, '')) LIKE ? OR LOWER(COALESCE(anotacoes, '')) LIKE ?)")
                like = f"%{termo}%"
                pauta_params.extend([like, like, like])
            pauta_where = " WHERE " + " AND ".join(pauta_filters) if pauta_filters else ""
            pauta_rows = conn.execute(f"SELECT * FROM pautas_reunioes {pauta_where} ORDER BY data DESC, atualizado_em DESC, id DESC LIMIT 300", tuple(pauta_params)).fetchall()
            for row in pauta_rows:
                item = pauta_row_to_item_safe(row)
                if not incluir_arquivadas and item.get("arquivada"):
                    continue
                items.append(item)
        except Exception as exc:
            warnings.append(f"pautas_reunioes: {exc}")

        pauta_by_atividade = {int(i["atividade_id"]): i for i in items if i.get("atividade_id")}

        try:
            atividade_filters = ["(LOWER(COALESCE(tipo, '')) LIKE ? OR LOWER(COALESCE(fonte, '')) LIKE ? OR COALESCE(outlook_entry_id, '') <> '')"]
            atividade_params: list[Any] = ["%reuni%", "%outlook%"]
            if inicio:
                atividade_filters.append("data >= ?")
                atividade_params.append(db_date_value(inicio))
            if fim:
                atividade_filters.append("data <= ?")
                atividade_params.append(db_date_value(fim))
            if termo:
                atividade_filters.append("(LOWER(COALESCE(titulo, '')) LIKE ? OR LOWER(COALESCE(projeto, '')) LIKE ? OR LOWER(COALESCE(pessoas, '')) LIKE ? OR LOWER(COALESCE(descricao, '')) LIKE ?)")
                like = f"%{termo}%"
                atividade_params.extend([like, like, like, like])
            atividade_where = " WHERE " + " AND ".join(atividade_filters)
            rows = conn.execute(f"SELECT * FROM atividades {atividade_where} ORDER BY data DESC, hora_inicio DESC, id DESC LIMIT 500", tuple(atividade_params)).fetchall()
            for row in rows:
                atividade = row_to_item(row)
                atividade_id = int(atividade.get("id"))
                if atividade_id in pauta_by_atividade:
                    pauta_by_atividade[atividade_id]["reunião"] = atividade
                    continue
                items.append({
                    "id": None,
                    "atividade_id": atividade_id,
                    "origem": "Reunio",
                    "tipo_item": "reunião_sem_pauta",
                    "titulo": atividade.get("titulo", ""),
                    "data": atividade.get("data", ""),
                    "pauta": normalize_text(atividade.get("pauta", "")),
                    "anotacoes": normalize_text(atividade.get("anotacoes", "")),
                    "status": "Aberta",
                    "arquivada": False,
                    "criado_em": "",
                    "atualizado_em": "",
                    "arquivado_em": "",
                    "reunião": atividade,
                })
        except Exception as exc:
            warnings.append(f"atividades: {exc}")

    if termo:
        def match_item(item: dict[str, Any]) -> bool:
            hay = " ".join([
                normalize_text(item.get("titulo", "")),
                normalize_text(item.get("pauta", "")),
                normalize_text(item.get("anotacoes", "")),
                normalize_text(item.get("status", "")),
                normalize_text(item.get("origem", "")),
            ]).lower()
            return termo in hay
        items = [item for item in items if match_item(item)]

    items.sort(key=lambda x: (x.get("data") or "", x.get("atualizado_em") or "", str(x.get("id") or "")), reverse=True)
    return {"items": items[:500], "warnings": warnings}


@app.post("/api/caderno-executivo/salvar")
def salvar_caderno_executivo(payload: PautaReuniãoCreate):
    """Cria ou atualiza pauta de forma tolerante a schema legado."""
    init_db()
    titulo = normalize_text(payload.titulo)
    if not titulo:
        raise HTTPException(status_code=400, detail="Informe o projeto ou título da reunião.")
    parse_date(payload.data)
    status = normalize_text(payload.status) or "Aberta"
    atividade_id = payload.atividade_id

    try:
        with get_conn() as conn:
            ensure_minimal_pautas_table(conn)
            existing_id = None
            if atividade_id:
                try:
                    row = conn.execute("SELECT id FROM pautas_reunioes WHERE atividade_id = ? ORDER BY id DESC LIMIT 1", (atividade_id,)).fetchone()
                    if row:
                        existing_id = int(row["id"])
                except Exception:
                    existing_id = None
            if existing_id:
                safe_update_pauta(conn, existing_id, payload, status)
                return {"mensagem": "Pauta atualizada com sucesso.", "id": existing_id, "status": status, "atividade_id": atividade_id}
            pauta_id = safe_insert_pauta(conn, payload, status)
        return {"mensagem": "Pauta salva com sucesso.", "id": pauta_id, "status": status, "atividade_id": atividade_id}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erro ao salvar pauta no Caderno Executivo: {exc}") from exc



def resumo_from_items(items: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(items)
    concluidas = sum(1 for item in items if is_done(item.get("status", "")) and normalize_text(item.get("status", "")).lower() != "cancelada")
    concluidas_ou_canceladas = sum(1 for item in items if is_done(item.get("status", "")))
    atrasadas = sum(1 for item in items if int(item.get("atraso_dias") or 0) > 0)
    reunioes = sum(1 for item in items if is_meeting_row(item))
    return {
        "total": total,
        "concluidas": concluidas,
        "atrasadas": atrasadas,
        "reunioes": reunioes,
        "pendentes": max(total - concluidas_ou_canceladas, 0),
        "participei": 0,
        "nao_participei": 0,
        "outlook_status": "Outlook: reunies sincronizadas via Supabase.",
        "base_local": total,
        "base_outlook": sum(1 for item in items if _ascii_norm(item.get("fonte", "")) == "outlook" or normalize_text(item.get("outlook_entry_id", ""))),
    }



@app.get("/api/reprogramacoes/projetos")
def listar_reprogramacoes_projetos():
    ensure_reprogramacoes_ready()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT r.projeto, COUNT(DISTINCT r.id) AS total_reunioes, COUNT(p.id) AS total_reprogramacoes,
                   COALESCE(SUM(p.dias_deslocados), 0) AS dias_deslocados,
                   COALESCE(SUM(p.dias_impacto_cronograma), 0) AS dias_impacto,
                   MAX(p.criado_em) AS ultima_atualizacao
            FROM reunioes_rastreadas r
            LEFT JOIN reprogramacoes p ON p.reunião_id = r.id
            GROUP BY r.projeto
            ORDER BY total_reprogramacoes DESC, r.projeto ASC
            """
        ).fetchall()
    items = []
    for row in rows:
        item = dict(row)
        item["projeto"] = normalize_text(item.get("projeto")) or "Sem projeto"
        for key in ["total_reunioes", "total_reprogramacoes", "dias_deslocados", "dias_impacto"]:
            item[key] = int(item.get(key) or 0)
        item["criticidade"] = "Crtico" if item["dias_impacto"] >= 15 or item["total_reprogramacoes"] >= 5 else "Ateno" if item["dias_impacto"] >= 5 or item["total_reprogramacoes"] >= 2 else "Baixo"
        items.append(item)
    return {"items": items}


@app.get("/api/reprogramacoes/reunioes")
def listar_reprogramacoes_reunioes(projeto: Optional[str] = Query(default=None)):
    ensure_reprogramacoes_ready()
    params: list[Any] = []
    where = ""
    if projeto:
        where = "WHERE r.projeto = ?"
        params.append(projeto)
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT r.*, COUNT(p.id) AS total_reprogramacoes,
                   COALESCE(SUM(p.dias_deslocados), 0) AS dias_deslocados,
                   COALESCE(SUM(p.dias_impacto_cronograma), 0) AS dias_impacto,
                   MIN(p.data_original) AS primeira_data_original,
                   MAX(p.nova_data) AS ultima_nova_data,
                   MAX(COALESCE(p.data_pendente, 0)) AS ultima_data_pendente,
                   MAX(p.criado_em) AS ultima_atualizacao
            FROM reunioes_rastreadas r
            LEFT JOIN reprogramacoes p ON p.reunião_id = r.id
            {where}
            GROUP BY r.id, r.projeto, r.titulo_reunião, r.tipo_reunião, r.area_principal, r.marco_afetado, r.status, r.criado_em, r.atualizado_em
            ORDER BY total_reprogramacoes DESC, COALESCE(NULLIF(r.titulo_reunião,''), r.titulo_reuniao, '') ASC
            """,
            tuple(params),
        ).fetchall()
    items = []
    for row in rows:
        item = reunião_row_to_item(row)
        for key in ["total_reprogramacoes", "dias_deslocados", "dias_impacto"]:
            item[key] = int(item.get(key) or 0)
        item["primeira_data_original"] = normalize_db_date(item.get("primeira_data_original"))
        item["ultima_nova_data"] = normalize_db_date(item.get("ultima_nova_data"))
        try:
            item["ultima_data_pendente"] = int(item.get("ultima_data_pendente") or 0)
        except Exception:
            item["ultima_data_pendente"] = 0
        item["criticidade"] = "Crtica" if item["dias_impacto"] >= 10 or item["total_reprogramacoes"] >= 4 else "Ateno" if item["dias_impacto"] >= 3 or item["total_reprogramacoes"] >= 2 else "Baixa"
        items.append(item)
    return {"items": items}


@app.get("/api/reprogramacoes/reunioes/{reunião_id}")
def detalhe_reprogramacoes_reunião(reunião_id: int):
    ensure_reprogramacoes_ready()
    with get_conn() as conn:
        reunião = conn.execute("SELECT * FROM reunioes_rastreadas WHERE id = ?", (reunião_id,)).fetchone()
        if not reunião:
            raise HTTPException(status_code=404, detail="Reunio rastreada no encontrada.")
        rows = conn.execute("SELECT * FROM reprogramacoes WHERE reunião_id = ? ORDER BY data_original ASC, criado_em ASC", (reunião_id,)).fetchall()
    historico = [reprogramacao_row_to_item(row) for row in rows]
    return {"reunião": reunião_row_to_item(reunião), "historico": historico, "resumo": {"total_reprogramacoes": len(historico), "dias_deslocados": sum(i["dias_deslocados"] for i in historico), "dias_impacto": sum(i["dias_impacto_cronograma"] for i in historico)}}


@app.post("/api/reprogramacoes/reunioes")
def criar_reunião_rastreada(payload: ReuniãoRastreadaCreate):
    ensure_reprogramacoes_ready()
    projeto = normalize_text(payload.projeto)
    titulo = normalize_text(payload.titulo_reunião)
    if not projeto:
        raise HTTPException(status_code=400, detail="Informe o projeto.")
    if not titulo:
        raise HTTPException(status_code=400, detail="Informe o título da reunião.")
    timestamp = now_iso()
    with get_conn() as conn:
        # Garante schema real no Render antes de salvar. Em algumas bases antigas
        # a tabela atividades existe sem arquivada/arquivado_em, o que fazia o
        # INSERT falhar e o card sumir no refresh.
        ensure_table_columns(conn, "atividades", {
            "hora_inicio": "TIME" if using_postgres() else "TEXT",
            "hora_fim": "TIME" if using_postgres() else "TEXT",
            "outlook_emails": "TEXT DEFAULT ''",
            "descricao": "TEXT DEFAULT ''",
            "objetivo": "TEXT DEFAULT ''",
            "pauta": "TEXT DEFAULT ''",
            "decisao_esperada": "TEXT DEFAULT ''",
            "checklist": "TEXT DEFAULT ''",
            "proximo_passo": "TEXT DEFAULT ''",
            "teams_link": "TEXT DEFAULT ''",
            "fonte": "TEXT DEFAULT 'Local'",
            "outlook_entry_id": "TEXT DEFAULT ''",
            "recorrente": "INTEGER DEFAULT 0",
            "frequencia_recorrencia": "TEXT DEFAULT ''",
            "ocorrencias_recorrencia": "INTEGER DEFAULT 1",
            "recorrencia_grupo": "TEXT DEFAULT ''",
            "recorrencia_indice": "INTEGER DEFAULT 0",
            "arquivada": "INTEGER DEFAULT 0",
            "linked_entity_type": "TEXT DEFAULT ''", "linked_entity_id": "INTEGER DEFAULT 0",
            "linked_entity_label": "TEXT DEFAULT ''", "linked_acompanhamento_id": "INTEGER DEFAULT 0",
            "criado_em": "TEXT DEFAULT ''",
            "atualizado_em": "TEXT DEFAULT ''",
            "arquivado_em": "TEXT DEFAULT ''",
        })
        row = conn.execute("SELECT * FROM reunioes_rastreadas WHERE projeto = ? AND (titulo_reunião = ? OR titulo_reuniao = ?)", (projeto, titulo, titulo)).fetchone()
        if row:
            return {"item": reunião_row_to_item(row), "created": False}
        conn.execute(
            """
            INSERT INTO reunioes_rastreadas (projeto, titulo_reunião, titulo_reuniao, tipo_reunião, tipo_reuniao, area_principal, marco_afetado, status, criado_em, atualizado_em)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (projeto, titulo, titulo, normalize_text(payload.tipo_reunião), normalize_text(payload.tipo_reunião), normalize_text(payload.area_principal), normalize_text(payload.marco_afetado), normalize_text(payload.status) or "Ativa", timestamp, timestamp),
        )
        row = conn.execute("SELECT * FROM reunioes_rastreadas WHERE projeto = ? AND (titulo_reunião = ? OR titulo_reuniao = ?) ORDER BY id DESC LIMIT 1", (projeto, titulo, titulo)).fetchone()
    return {"item": reunião_row_to_item(row), "created": True}


@app.post("/api/reprogramacoes")
def criar_reprogramacao(payload: ReprogramacaoCreate):
    ensure_reprogramacoes_ready()
    data_original_norm = normalize_db_date(payload.data_original)
    parse_date(data_original_norm)
    nova_data_raw = normalize_text(payload.nova_data)
    data_pendente = bool(getattr(payload, "data_pendente", False)) or not nova_data_raw
    nova_data_norm = normalize_db_date(nova_data_raw) if nova_data_raw else data_original_norm
    if not data_pendente:
        parse_date(nova_data_norm)
    justificativa = normalize_text(payload.justificativa)
    if not justificativa:
        raise HTTPException(status_code=400, detail="Informe a justificativa da reprogramao.")
    timestamp = now_iso()
    dias_deslocados = 0 if data_pendente else reprogramacao_date_diff(data_original_norm, nova_data_norm)
    # v14.30.43: impacto real calculado automaticamente para tirar este clculo do usurio.
    dias_impacto_automatico = dias_deslocados
    tipo_registro = normalize_text(payload.tipo_registro) or "Reprogramao de reunio"
    reunião_id = payload.reunião_id
    with get_conn() as conn:
        if not reunião_id:
            projeto = normalize_text(payload.projeto)
            titulo = normalize_text(payload.titulo_reunião)
            if not projeto or not titulo:
                raise HTTPException(status_code=400, detail="Informe projeto e reunio ou selecione uma reunio rastreada.")
            row = conn.execute("SELECT * FROM reunioes_rastreadas WHERE projeto = ? AND (titulo_reunião = ? OR titulo_reuniao = ?)", (projeto, titulo, titulo)).fetchone()
            if row:
                reunião_id = int(row["id"])
            else:
                conn.execute(
                    """
                    INSERT INTO reunioes_rastreadas (projeto, titulo_reunião, titulo_reuniao, tipo_reunião, tipo_reuniao, area_principal, marco_afetado, status, criado_em, atualizado_em)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'Ativa', ?, ?)
                    """,
                    (projeto, titulo, titulo, normalize_text(payload.tipo_reunião), normalize_text(payload.tipo_reunião), normalize_text(payload.area_principal), normalize_text(payload.marco_afetado), timestamp, timestamp),
                )
                row = conn.execute("SELECT * FROM reunioes_rastreadas WHERE projeto = ? AND (titulo_reunião = ? OR titulo_reuniao = ?) ORDER BY id DESC LIMIT 1", (projeto, titulo, titulo)).fetchone()
                reunião_id = int(row["id"])
        conn.execute(
            """
            INSERT INTO reprogramacoes (reunião_id, reuniao_id, tipo_registro, data_original, nova_data, data_pendente, solicitante, area_solicitante, justificativa, dias_deslocados, dias_impacto_cronograma, impacto_cronograma, observacoes, evidencia, status, criado_em, atualizado_em)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (reunião_id, reunião_id, tipo_registro, db_date_value(data_original_norm), db_date_value(nova_data_norm), 1 if data_pendente else 0, normalize_text(payload.solicitante), normalize_text(payload.area_solicitante), justificativa, dias_deslocados, dias_impacto_automatico, normalize_text(payload.impacto_cronograma) or "Mdio", normalize_text(payload.observacoes), normalize_text(payload.evidencia), normalize_text(payload.status) or ("Data pendente" if data_pendente else "Registrada"), timestamp, timestamp),
        )
        row = conn.execute("SELECT * FROM reprogramacoes WHERE reunião_id = ? ORDER BY id DESC LIMIT 1", (reunião_id,)).fetchone()
    return {"item": reprogramacao_row_to_item(row), "reunião_id": reunião_id}


@app.get("/api/reprogramacoes/reunioes-dia")
def listar_reunioes_do_dia(data: Optional[str] = Query(default=None)):
    init_db()
    data_ref = data or date.today().isoformat()
    parse_date(data_ref)
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, data, hora_inicio, hora_fim, titulo, tipo, projeto, pessoas, status, fonte
            FROM atividades
            WHERE data = ? AND (LOWER(COALESCE(tipo,'')) LIKE ? OR LOWER(COALESCE(fonte,'')) LIKE ?)
            ORDER BY COALESCE(hora_inicio,''), titulo
            """,
            (db_date_value(data_ref), "%reuni%", "%outlook%"),
        ).fetchall()
    items = []
    for row in rows:
        item = dict(row)
        item["data"] = normalize_db_date(item.get("data"))
        item["hora_inicio"] = normalize_db_time(item.get("hora_inicio"))
        item["hora_fim"] = normalize_db_time(item.get("hora_fim"))
        for key in ["titulo", "tipo", "projeto", "pessoas", "status", "fonte"]:
            item[key] = normalize_text(item.get(key))
        items.append(item)
    return {"data": data_ref, "items": items}


@app.get("/api/reprogramacoes/projetos/{projeto}/historico")
def historico_reprogramacoes_projeto(projeto: str):
    ensure_reprogramacoes_ready()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT p.*, r.projeto, r.titulo_reunião, r.tipo_reunião, r.area_principal, r.marco_afetado
            FROM reprogramacoes p
            JOIN reunioes_rastreadas r ON r.id = p.reunião_id
            WHERE r.projeto = ?
            ORDER BY p.nova_data DESC, p.data_original DESC, p.criado_em DESC, p.id DESC
            """,
            (projeto,),
        ).fetchall()
    items: list[dict[str, Any]] = []
    for row in rows:
        base = dict(row)
        item = reprogramacao_row_to_item(row)
        item.update({
            "projeto": normalize_text(base.get("projeto")),
            "titulo_reunião": normalize_text(base.get("titulo_reunião")),
            "tipo_reunião": normalize_text(base.get("tipo_reunião")),
            "area_principal": normalize_text(base.get("area_principal")),
            "marco_afetado": normalize_text(base.get("marco_afetado")),
        })
        items.append(item)
    return {"projeto": projeto, "items": items, "total": len(items)}


@app.get("/api/reprogramacoes/resumo-executivo")
def resumo_executivo_reprogramacoes(projeto: Optional[str] = Query(default=None)):
    ensure_reprogramacoes_ready()
    params: list[Any] = []
    where = ""
    if projeto:
        where = "WHERE r.projeto = ?"
        params.append(projeto)
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT r.projeto, r.titulo_reunião, r.marco_afetado, r.area_principal,
                   COUNT(p.id) AS total_reprogramacoes,
                   COALESCE(SUM(p.dias_deslocados),0) AS dias_deslocados,
                   COALESCE(SUM(p.dias_impacto_cronograma),0) AS dias_impacto
            FROM reunioes_rastreadas r
            LEFT JOIN reprogramacoes p ON p.reunião_id = r.id
            {where}
            GROUP BY r.projeto, r.titulo_reunião, r.marco_afetado, r.area_principal
            ORDER BY total_reprogramacoes DESC, dias_impacto DESC
            """,
            tuple(params),
        ).fetchall()
    items = [dict(row) for row in rows]
    total_reprogramacoes = sum(int(i.get("total_reprogramacoes") or 0) for i in items)
    dias_deslocados = sum(int(i.get("dias_deslocados") or 0) for i in items)
    dias_impacto = sum(int(i.get("dias_impacto") or 0) for i in items)
    projeto_txt = projeto or "os projetos analisados"
    mais = next((i for i in items if int(i.get("total_reprogramacoes") or 0) > 0), None)
    destaque = ""
    if mais:
        destaque = f" A reunio mais afetada foi '{normalize_text(mais.get('titulo_reunião'))}', com {int(mais.get('total_reprogramacoes') or 0)} reprogramao(es)."
    texto = f"No perodo consolidado, {projeto_txt} registrou {total_reprogramacoes} reprogramao(es) de reunies/entregas crticas, com {dias_deslocados} dia(s) deslocado(s) e {dias_impacto} dia(s) de impacto calculado automaticamente no cronograma.{destaque} Recomenda-se considerar estes registros como evidncia de postergao de agendas ou materiais necessrios para definio, validao ou tomada de deciso do projeto."
    return {"texto": texto, "items": items, "total_reprogramacoes": total_reprogramacoes, "dias_deslocados": dias_deslocados, "dias_impacto": dias_impacto}




@app.delete("/api/reprogramacoes/{reprogramacao_id}")
def excluir_reprogramacao(reprogramacao_id: int):
    ensure_reprogramacoes_ready()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM reprogramacoes WHERE id = ?", (reprogramacao_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Reprogramao no encontrada.")
        reunião_id = int(row["reunião_id"])
        conn.execute("DELETE FROM reprogramacoes WHERE id = ?", (reprogramacao_id,))
        restante = conn.execute("SELECT COUNT(*) AS total FROM reprogramacoes WHERE reunião_id = ?", (reunião_id,)).fetchone()
    return {"ok": True, "reunião_id": reunião_id, "reprogramacoes_restantes": int(restante["total"] or 0)}


@app.delete("/api/reprogramacoes/reunioes/{reuniao_id}")
def excluir_reuniao_reprogramacoes(reuniao_id: str):
    ensure_reprogramacoes_ready()
    if not str(reuniao_id).isdigit():
        return {"ok": True, "reuniao_id": reuniao_id, "local_only": True}
    reuniao_int = int(reuniao_id)
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM reunioes_rastreadas WHERE id = ?", (reuniao_int,)).fetchone()
        if not row:
            return {"ok": True, "reuniao_id": reuniao_int, "not_found": True}
        conn.execute("DELETE FROM reprogramacoes WHERE reunião_id = ?", (reuniao_int,))
        conn.execute("DELETE FROM reunioes_rastreadas WHERE id = ?", (reuniao_int,))
    return {"ok": True, "reuniao_id": reuniao_int}

@app.post("/api/reprogramacoes/reunioes/{reuniao_id}/arquivar")
def arquivar_reuniao_reprogramacoes(reuniao_id: str):
    ensure_reprogramacoes_ready()
    if not str(reuniao_id).isdigit():
        return {"ok": True, "reuniao_id": reuniao_id, "status": "Arquivada", "local_only": True}
    reuniao_int = int(reuniao_id)
    timestamp = now_iso()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM reunioes_rastreadas WHERE id = ?", (reuniao_int,)).fetchone()
        if not row:
            return {"ok": True, "reuniao_id": reuniao_int, "status": "Arquivada", "not_found": True}
        conn.execute("UPDATE reunioes_rastreadas SET status = ?, atualizado_em = ? WHERE id = ?", ("Arquivada", timestamp, reuniao_int))
    return {"ok": True, "reuniao_id": reuniao_int, "status": "Arquivada"}


def _pdf_escape(value: str) -> str:
    value = normalize_text(value).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    return value


def _wrap_pdf_line(value: str, width: int = 92) -> list[str]:
    value = normalize_text(value)
    if not value:
        return [""]
    words = value.split()
    lines: list[str] = []
    line = ""
    for word in words:
        test = f"{line} {word}".strip()
        if len(test) > width and line:
            lines.append(line)
            line = word
        else:
            line = test
    if line:
        lines.append(line)
    return lines or [""]


def build_simple_pdf(title: str, lines: list[str]) -> bytes:
    """Gera um PDF simples sem dependncias externas para anexos executivos."""
    safe_lines: list[str] = []
    for raw in lines:
        safe_lines.extend(_wrap_pdf_line(raw, 92))
    pages: list[list[str]] = []
    current: list[str] = []
    for line in safe_lines:
        if len(current) >= 46:
            pages.append(current)
            current = []
        current.append(line)
    if current:
        pages.append(current)
    if not pages:
        pages = [[title]]

    objects: list[bytes] = []
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    kids = " ".join(f"{3 + i*2} 0 R" for i in range(len(pages)))
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode("latin-1"))
    for idx, page_lines in enumerate(pages):
        page_obj_num = 3 + idx * 2
        content_obj_num = page_obj_num + 1
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> >> >> /Contents {content_obj_num} 0 R >>".encode("latin-1"))
        content = ["BT", "/F2 16 Tf", "50 792 Td", f"({_pdf_escape(title)}) Tj", "/F1 10 Tf", "0 -24 Td"]
        for line in page_lines:
            content.append(f"({_pdf_escape(line)}) Tj")
            content.append("0 -15 Td")
        content.append("ET")
        stream = "\n".join(content).encode("latin-1", "replace")
        objects.append(b"<< /Length " + str(len(stream)).encode("ascii") + b" >>\nstream\n" + stream + b"\nendstream")
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf.extend(f"{i} 0 obj\n".encode("ascii"))
        pdf.extend(obj)
        pdf.extend(b"\nendobj\n")
    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objects)+1}\n".encode("ascii"))
    pdf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    pdf.extend(f"trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF".encode("ascii"))
    return bytes(pdf)


@app.get("/api/reprogramacoes/relatorio/pdf")
def relatorio_reprogramacoes_pdf(projeto: str = Query(..., min_length=1)):
    ensure_reprogramacoes_ready()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT r.projeto, r.titulo_reunião, r.tipo_reunião, r.area_principal, r.marco_afetado,
                   p.id, p.tipo_registro, p.data_original, p.nova_data, p.solicitante, p.area_solicitante, p.justificativa,
                   p.dias_deslocados, p.dias_impacto_cronograma, p.impacto_cronograma, p.observacoes, p.evidencia, p.criado_em
            FROM reunioes_rastreadas r
            JOIN reprogramacoes p ON p.reunião_id = r.id
            WHERE r.projeto = ?
            ORDER BY r.titulo_reunião ASC, p.data_original ASC, p.criado_em ASC
            """,
            (projeto,),
        ).fetchall()
    if not rows:
        raise HTTPException(status_code=404, detail="No h reprogramaes registradas para este projeto.")
    total = len(rows)
    dias_deslocados = sum(int(dict(row).get("dias_deslocados") or 0) for row in rows)
    dias_impacto = sum(int(dict(row).get("dias_impacto_cronograma") or 0) for row in rows)
    reunioes = sorted({normalize_text(dict(row).get("titulo_reunião")) for row in rows if normalize_text(dict(row).get("titulo_reunião"))})
    title = f"Relatório de Reprogramações - {normalize_text(projeto)}"
    lines = [
        f"Projeto: {normalize_text(projeto)}",
        f"Gerado em: {datetime.now().strftime('%d/%m/%Y %H:%M')}",
        "",
        "Resumo executivo",
        f"Total de reunies impactadas: {len(reunioes)}",
        f"Total de reprogramaes: {total}",
        f"Dias deslocados acumulados: {dias_deslocados}",
        f"Dias de impacto calculados automaticamente: {dias_impacto}",
        "Critrio: impacto calculado pela diferena entre nova data e data original.",
        "",
        "Histrico detalhado",
    ]
    current_title = ""
    count = 0
    for row in rows:
        item = dict(row)
        titulo = normalize_text(item.get("titulo_reunião")) or "Reunião sem título"
        if titulo != current_title:
            current_title = titulo
            lines.extend(["", f"Reunio: {titulo}"])
            if normalize_text(item.get("marco_afetado")):
                lines.append(f"Marco afetado: {normalize_text(item.get('marco_afetado'))}")
            count = 0
        count += 1
        data_original = normalize_db_date(item.get("data_original"))
        nova_data = normalize_db_date(item.get("nova_data"))
        lines.extend([
            f"{count}. {normalize_text(item.get('tipo_registro')) or 'Registro'} | {data_original} -> {nova_data} | {int(item.get('dias_deslocados') or 0)} dia(s) deslocado(s) | impacto automtico: {int(item.get('dias_impacto_cronograma') or 0)} dia(s)",
            f"Solicitante: {normalize_text(item.get('solicitante')) or '-'} | rea: {normalize_text(item.get('area_solicitante')) or '-'} | Criticidade: {normalize_text(item.get('impacto_cronograma')) or '-'}",
            f"Justificativa: {normalize_text(item.get('justificativa'))}",
        ])
        if normalize_text(item.get("observacoes")):
            lines.append(f"Observaes: {normalize_text(item.get('observacoes'))}")
        if normalize_text(item.get("evidencia")):
            lines.append(f"Evidncia: {normalize_text(item.get('evidencia'))}")
    filename = re.sub(r"[^A-Za-z0-9_-]+", "_", normalize_text(projeto)).strip("_") or "projeto"
    pdf = build_simple_pdf(title, lines)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=relatorio_reprogramacoes_{filename}.pdf"},
    )

def pauta_status_for_activity_ids(activity_ids: list[int]) -> dict[str, dict[str, Any]]:
    """Retorna o estado da pauta executiva vinculada a cada atividade da agenda.

    Performance v31: substitui N consultas por uma consulta em lote.
    """
    result: dict[str, dict[str, Any]] = {}
    clean_ids = []
    seen = set()
    for raw in activity_ids:
        try:
            value = int(raw or 0)
        except Exception:
            value = 0
        if value and value not in seen:
            seen.add(value)
            clean_ids.append(value)
    if not clean_ids:
        return result
    try:
        ensure_caderno_v2_ready()
    except Exception:
        try:
            init_db()
        except Exception:
            return result
    with get_conn() as conn:
        columns = safe_get_table_columns(conn, "pautas_reunioes")
        if "atividade_id" not in columns:
            return result
        placeholders = ",".join(["?"] * len(clean_ids))
        rows = conn.execute(
            f"""
            SELECT *
              FROM pautas_reunioes
             WHERE atividade_id IN ({placeholders})
             ORDER BY atividade_id ASC, atualizado_em DESC, id DESC
            """,
            tuple(clean_ids),
        ).fetchall()
        for row in rows:
            atividade_key = str(int((dict(row).get("atividade_id") or 0)))
            if not atividade_key or atividade_key in result:
                continue
            item = caderno_pauta_v2_from_row(row)
            result[atividade_key] = {
                "id": item.get("id"),
                "titulo": item.get("titulo", ""),
                "projeto": item.get("projeto", ""),
                "data": item.get("data", ""),
                "status": item.get("status", "Aberta"),
                "tem_pauta": bool(normalize_text(item.get("pauta"))),
                "tem_anotacoes": bool(normalize_text(item.get("anotacoes"))),
                "tem_decisoes": bool(normalize_text(item.get("decisoes"))),
                "tem_proximos_passos": bool(normalize_text(item.get("proximos_passos"))),
                "arquivada": bool(item.get("arquivada")),
                "atualizado_em": item.get("atualizado_em", ""),
            }
    return result


@app.get("/agenda/dados")
def agenda_dados(data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    """Agenda agregada.

    V2.9.17: endpoint defensivo para não derrubar a tela nem ocultar anotações
    quando uma consulta acessória falhar no PostgreSQL/Render.
    """
    selected = normalize_request_date(data or date.today().isoformat())
    try:
        init_db()
    except Exception:
        pass

    # V2.9.25: a tela inicial precisa ser leve.
    # Limpezas/correções de duplicidade não devem rodar em toda leitura da agenda,
    # porque isso cria carga no banco, aumenta latência e deixa o navegador parecendo
    # que está "tremendo". Use sincronização manual/local ou rotinas específicas para manutenção.

    fallback_used = False
    try:
        rows = query_rows_for_period(data or selected, inicio, fim, include_done=False)
        items = _items_from_rows_with_visibility_rescue(rows, allow_acompanhamentos=False)
        if not items and not (inicio or fim):
            fallback_used = True
            rows = query_rows_for_line_day_failsafe(selected, include_done=False)
            items = _items_from_rows_with_visibility_rescue(rows, allow_acompanhamentos=False)
    except Exception:
        # Fallback efetivo: filtra em Python e tolera DATE/TEXT/TIMESTAMP/DD/MM/YYYY.
        try:
            fallback_used = True
            rows = query_rows_for_line_day_failsafe(selected, include_done=False)
            items = _items_from_rows_with_visibility_rescue(rows, allow_acompanhamentos=False)
        except Exception:
            items = []

    if not items:
        try:
            fallback_used = True
            items = _force_line_day_items_from_db(selected, include_done=False, allow_acompanhamentos=False)
        except Exception:
            pass

    activity_ids: list[int] = []
    for item in items:
        try:
            activity_id = int(item.get("id") or 0)
            if activity_id:
                activity_ids.append(activity_id)
        except Exception:
            pass

    try:
        pautas_por_atividade = pauta_status_for_activity_ids(activity_ids)
    except Exception:
        pautas_por_atividade = {}

    try:
        exact_rows = query_rows_exact_date(selected, include_done=False)
        exact_items = _items_from_rows_with_visibility_rescue(exact_rows, allow_acompanhamentos=False)
        if not exact_items:
            exact_items = _items_from_rows_with_visibility_rescue(query_rows_exact_date_failsafe(selected, include_done=False), allow_acompanhamentos=False)
        resumo = resumo_from_items(exact_items or items)
        resumo["atrasadas"] = sum(1 for item in items if int(item.get("atraso_dias") or 0) > 0)
    except Exception:
        resumo = resumo_from_items(items)

    return {
        "items": items,
        "resumo": resumo,
        "pautas_por_atividade": pautas_por_atividade,
        "status": "ok",
        "fallback_usado": fallback_used,
        "fallback_tipo": "resgate_amplo" if fallback_used else "consulta_padrao",
        "data_normalizada": selected,
    }





def query_items_by_date_text(data_value: str) -> list[dict[str, Any]]:
    """Busca exata por dia, tolerando DATE/TEXT/TIMESTAMP no banco.

    Alguns ambientes PostgreSQL/Supabase retornam `data` como DATE, enquanto versões
    anteriores gravavam como texto. Comparar por CAST(data AS TEXT) evita que o
    calendário executivo deixe de mostrar reuniões importadas do Outlook local.
    """
    day = parse_date(data_value)
    if not using_postgres() and day.isoformat() == data_value and day < date.max:
        with get_conn() as conn:
            rows = conn.execute("SELECT * FROM atividades WHERE data >= ? AND data < ? AND data LIKE ? ORDER BY COALESCE(hora_inicio, '') ASC, titulo ASC", (data_value, (day + timedelta(days=1)).isoformat(), f"{data_value}%")).fetchall()
        return _items_from_rows_with_visibility_rescue(list(rows), allow_acompanhamentos=False)
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT * FROM atividades
            WHERE CAST(data AS TEXT) LIKE ?
            ORDER BY COALESCE(hora_inicio, '') ASC, titulo ASC
            """,
            (f"{data_value}%",),
        ).fetchall()
    return _items_from_rows_with_visibility_rescue(list(rows), allow_acompanhamentos=False)


def query_items_by_period_text(inicio_value: str, fim_value: str) -> list[dict[str, Any]]:
    """Busca período por texto ISO para alimentar o calendário mensal."""
    parse_date(inicio_value)
    parse_date(fim_value)
    if parse_date(fim_value) < parse_date(inicio_value):
        raise HTTPException(status_code=400, detail="Período inválido: data final menor que data inicial.")
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT * FROM atividades
            WHERE SUBSTR(CAST(data AS TEXT), 1, 10) BETWEEN ? AND ?
            ORDER BY data ASC, COALESCE(hora_inicio, '') ASC, titulo ASC
            """,
            (inicio_value, fim_value),
        ).fetchall()
    return _items_from_rows_with_visibility_rescue(list(rows), allow_acompanhamentos=False)


def _agenda_today_carryover_items(data_value: str) -> list[dict[str, Any]]:
    """Traz tarefas abertas de dias anteriores para a Linha do Dia atual.

    A data original nunca e alterada. O campo ``linha_dia_data`` informa apenas
    em qual Linha do Dia o card deve aparecer. Assim uma tarefa permanece
    atrasada todos os dias ate ser concluida/arquivada/cancelada. Reunioes nao
    participam do carry-over automatico.
    """
    selected = normalize_request_date(data_value)
    if selected != date.today().isoformat():
        return []
    try:
        rows = query_overdue_open_rows(reference_date=selected, tipo="tarefas")
    except Exception:
        return []
    overdue: list[dict[str, Any]] = []
    for row in rows:
        try:
            item = row_to_item(row, reference_date=selected)
        except Exception:
            continue
        if _activity_archived_python(item) or _activity_is_done_python(item):
            continue
        if _activity_is_acompanhamento_python(item) or is_meeting_row(item):
            continue
        original = _row_date_iso_safe(item)
        if not original or original >= selected:
            continue
        item["data_original"] = original
        item["linha_dia_data"] = selected
        item["carregado_como_atrasada"] = True
        item["status_visual"] = "Atrasada"
        overdue.append(item)
    return _dedupe_agenda_items_in_memory(overdue)


@app.get("/api/agenda/dia")
def api_agenda_dia(data: str = Query(...)):
    """Retorna a Linha do Dia. Hoje inclui tarefas vencidas ainda abertas."""
    started = monotonic_time.perf_counter()
    init_db()
    data = normalize_request_date(data)
    items = query_items_by_date_text(data)
    if not items:
        try:
            items = _items_from_rows_with_visibility_rescue(query_rows_exact_date_failsafe(data, include_done=False), allow_acompanhamentos=False)
        except Exception:
            items = []
    # Nao usa resgate amplo aqui: ele pode trazer itens de outras datas.
    # A consulta exata + failsafe acima e suficiente para a Linha do Dia.
    exact_items = list(items)
    exact_end = monotonic_time.perf_counter()
    carryover_items = _agenda_today_carryover_items(data)
    carry_end = monotonic_time.perf_counter()
    pendencias_projeto = query_acompanhamento_pendencias_agenda(data_value=data, incluir_atrasadas_hoje=True)
    logging.getLogger("uvicorn.error").info("LinhaDia HF2: exata_ms=%.0f atrasadas_ms=%.0f pendencias_ms=%.0f total_ms=%.0f", (exact_end-started)*1000, (carry_end-exact_end)*1000, (monotonic_time.perf_counter()-carry_end)*1000, (monotonic_time.perf_counter()-started)*1000)
    if carryover_items or pendencias_projeto:
        items = _dedupe_agenda_items_in_memory([*exact_items, *carryover_items, *pendencias_projeto])

    reunioes = [item for item in items if is_meeting_type(normalize_text(item.get("tipo")))]
    tarefas = [item for item in items if not is_meeting_type(normalize_text(item.get("tipo")))]
    return {
        "status": "ok",
        "data": data,
        "items": items,
        "total_dia_exato": len(exact_items),
        "total_atrasadas_carregadas": len(carryover_items),
        "resumo": {
            "total": len(items),
            "reunioes": len(reunioes),
            "reuniões": len(reunioes),
            "tarefas": len(tarefas),
            "atrasadas_carregadas": len(carryover_items),
            "pendencias_projeto": len(pendencias_projeto),
        },
    }


@app.get("/api/agenda/periodo")
def api_agenda_periodo(inicio: str = Query(...), fim: str = Query(...)):
    """Retorna itens do período para montar o calendário executivo mensal."""
    init_db()
    items = query_items_by_period_text(inicio, fim)
    if not items:
        try:
            # Usa a data inicial como base para resgate do calendário quando a consulta do período falhar.
            items = _force_line_day_items_from_db(inicio, include_done=False, allow_acompanhamentos=False)
        except Exception:
            items = []
    pendencias_projeto = query_acompanhamento_pendencias_agenda(inicio=inicio, fim=fim, incluir_atrasadas_hoje=False)
    if pendencias_projeto:
        items = _dedupe_agenda_items_in_memory([*items, *pendencias_projeto])
    return {
        "status": "ok",
        "inicio": inicio,
        "fim": fim,
        "total": len(items),
        "items": items,
        "pendencias_projeto": len(pendencias_projeto),
    }


@app.get("/agenda/atrasadas")
def agenda_atrasadas(tipo: str = Query("tarefas"), data: Optional[str] = Query(None), referencia: Optional[str] = Query(None)):
    """Lista de pendências atrasadas pela data de referência da Linha do Dia.

    `data`/`referencia` representam a data escolhida no filtro. Ex.: se a tela está
    em 30/06/2026, só retornamos itens abertos anteriores a 30/06/2026.
    """
    try:
        init_db()
    except Exception:
        pass
    ref = normalize_request_date(data or referencia or date.today().isoformat())
    try:
        rows = query_overdue_open_rows(reference_date=ref, tipo=tipo)
        items = filter_hidden_agenda_items(_dedupe_agenda_items_in_memory([row_to_item(row, reference_date=ref) for row in rows]))
    except Exception as exc:
        return {"items": [], "resumo": {"total": 0, "reunioes": 0, "sem_pauta": 0, "atrasadas": 0}, "status": "erro", "detail": str(exc), "referencia": ref}

    def _is_meeting_item(item: dict[str, Any]) -> bool:
        tipo_txt = normalize_text(item.get("tipo")).lower()
        fonte_txt = normalize_text(item.get("fonte")).lower()
        titulo_txt = normalize_text(item.get("titulo")).lower()
        return bool(item.get("outlook_entry_id")) or bool(item.get("teams_link")) or "outlook" in fonte_txt or "teams" in fonte_txt or "reuni" in tipo_txt or "comit" in tipo_txt or "alinhamento" in tipo_txt or "daily" in titulo_txt

    if str(tipo or "").lower() not in {"reunioes", "reuniões", "reuniao", "reunião"}:
        pendencias_projeto = query_acompanhamento_pendencias_agenda(data_value=ref, incluir_atrasadas_hoje=True)
        pendencias_projeto = [p for p in pendencias_projeto if _date_key_safe(p.get("prazo_original") or p.get("data")) and _date_key_safe(p.get("prazo_original") or p.get("data")) < ref]
        items = _dedupe_agenda_items_in_memory([*items, *pendencias_projeto])
    reunioes = [item for item in items if _is_meeting_item(item)]
    return {
        "items": items,
        "resumo": {
            "total": len(items),
            "reunioes": len(reunioes),
            "reuniões": len(reunioes),
            "sem_pauta": 0,
            "atrasadas": len(items),
        },
        "status": "ok",
        "modo": "atrasadas_por_referencia",
        "referencia": ref,
    }


@app.get("/pautas/from-atividade/{atividade_id}")
def abrir_pauta_da_atividade(atividade_id: int):
    """Abre/prepara pauta por link simples na agenda."""
    try:
        result = criar_ou_obter_pauta_da_atividade(atividade_id)
        pauta_id = result.get("id") or (result.get("item") or {}).get("id")
        if not pauta_id:
            raise HTTPException(status_code=500, detail="Não foi possível localizar a pauta criada.")
        return RedirectResponse(url=f"/pautas?pauta_id={pauta_id}", status_code=303)
    except Exception as exc:
        # Evita tela branca/500 no clique. O Caderno abre com o erro na query para suporte.
        msg = re.sub(r"[^A-Za-z0-9_. -]+", " ", str(exc))[:160]
        return RedirectResponse(url=f"/pautas?erro_preparacao={atividade_id}&mensagem={msg}", status_code=303)


@app.post("/api/caderno-executivo/v2/pautas/from-atividade/{atividade_id}")
def criar_ou_obter_pauta_da_atividade(atividade_id: int):
    """Cria ou retorna a pauta executiva oficial de uma reunião/atividade da agenda.

    Implementação defensiva para produção: se o schema V2 de projetos falhar,
    a pauta ainda é criada diretamente em pautas_reunioes usando as colunas disponíveis.
    """
    try:
        try:
            ensure_caderno_v2_ready()
        except Exception:
            init_db()
        with get_conn() as conn:
            try:
                ensure_minimal_pautas_table(conn)
            except Exception:
                pass
            atividade = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
            if not atividade:
                raise HTTPException(status_code=404, detail="Atividade não encontrada.")
            columns = safe_get_table_columns(conn, "pautas_reunioes")
            if not columns:
                ensure_minimal_pautas_table(conn)
                columns = safe_get_table_columns(conn, "pautas_reunioes")
            if "atividade_id" in columns:
                existing = conn.execute(
                    "SELECT * FROM pautas_reunioes WHERE atividade_id = ? ORDER BY atualizado_em DESC, id DESC LIMIT 1",
                    (atividade_id,),
                ).fetchone()
                if existing:
                    return {"mensagem": "Pauta já existente.", "id": existing["id"], "item": caderno_pauta_v2_from_row(existing), "created": False}

            item = row_to_item(atividade)
            ts = now_iso()
            descricao = normalize_text(item.get("descricao"))
            horario = " - ".join([x for x in [item.get("hora_inicio"), item.get("hora_fim")] if x])
            if descricao:
                pauta_base = f"Contexto importado da agenda:\n{descricao}"
            elif horario:
                pauta_base = f"Reunião prevista para {horario}."
            else:
                pauta_base = "Pauta criada a partir da agenda para preparação prévia."

            projeto_nome = normalize_text(item.get("projeto")) or "Sem projeto"
            projeto_id = None
            try:
                projeto = get_or_create_caderno_project(conn, projeto_nome, responsavel=normalize_text(item.get("pessoas")))
                projeto_id = projeto.get("id")
                projeto_nome = projeto.get("nome") or projeto_nome
            except Exception:
                projeto_id = None

            col_vals = {
                "titulo": normalize_text(item.get("titulo")) or "Reunião sem título",
                "data": db_date_value(item.get("data") or date.today().isoformat()),
                "pauta": pauta_base,
                "anotacoes": "",
                "status": "Aberta",
                "arquivada": 0,
                "criado_em": ts,
                "atualizado_em": ts,
                "arquivado_em": "",
                "atividade_id": atividade_id,
                "origem": normalize_text(item.get("fonte")) or "Agenda",
                "projeto_id": projeto_id,
                "projeto": projeto_nome,
                "tipo": "Reunião",
                "decisoes": "",
                "proximos_passos": normalize_text(item.get("proximo_passo")),
                "responsaveis": normalize_text(item.get("pessoas")),
                "tags": "agenda;reunião;preparação",
            }
            insert_cols = [col for col in col_vals if col in columns]
            if not insert_cols:
                raise HTTPException(status_code=500, detail="Tabela de pautas sem colunas disponíveis.")
            placeholders = ", ".join(["?"] * len(insert_cols))
            sql = f"INSERT INTO pautas_reunioes ({', '.join(insert_cols)}) VALUES ({placeholders})"
            if using_postgres():
                sql += " RETURNING id"
            cur = conn.execute(sql, tuple(col_vals[col] for col in insert_cols))
            pauta_id = int(cur.fetchone()["id"]) if using_postgres() else int(cur.lastrowid)
            row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
            return {"mensagem": "Pauta criada a partir da agenda.", "id": pauta_id, "item": caderno_pauta_v2_from_row(row), "created": True}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Falha ao preparar pauta: {exc}") from exc


@app.get("/atividades")
def listar_atividades(data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    init_db()
    # Performance v31: rota de leitura não executa limpeza/manutenção de Outlook.
    # Manutenções devem rodar somente em sincronização ou endpoints dedicados.
    rows = query_rows_for_period(data, inicio, fim, include_done=False)
    items = [row_to_item(row) for row in rows]
    return filter_hidden_agenda_items(items)





# Build 3953: consolidação real da atualização dos acompanhamentos no backend.
def _acomp_norm_key(value: Any) -> str:
    txt = normalize_text(value)
    try:
        txt = _ascii_norm(txt)
    except Exception:
        txt = txt.lower()
    return " ".join("".join(ch if ch.isalnum() else " " for ch in txt).split())


def _acomp_title_key(item: dict[str, Any]) -> str:
    projeto = normalize_text(item.get("projeto"))
    titulo = normalize_text(item.get("titulo"))
    base = projeto if projeto and projeto.lower() != "projeto não informado" else titulo
    return _acomp_norm_key(base or titulo or projeto or item.get("id"))


def _acomp_is_project_record(item: dict[str, Any]) -> bool:
    """Evita que tarefas/reunioes da Agenda sejam consolidadas como projetos.

    Na V4231 a varredura de duplicados selecionava qualquer linha com o mesmo
    nome em `projeto`, inclusive uma reuniao Outlook ou tarefa da Agenda. O
    resultado podia trocar ID, descricao e classificacao do acompanhamento.
    """
    kind = _acomp_norm_key(item.get('tipo'))
    source = _acomp_norm_key(item.get('fonte') or item.get('origem'))
    if kind in {'reuniao', 'tarefa', 'compromisso', 'evento', 'lembrete'}:
        return False
    if 'outlook' in source or normalize_text(item.get('outlook_entry_id')):
        return False
    if 'acomp' in kind or 'acomp' in source or kind == 'projeto':
        return True
    # Legado sem tipo: somente quando titulo e projeto coincidem, sem horario.
    titulo = _acomp_norm_key(item.get('titulo'))
    projeto = _acomp_norm_key(item.get('projeto'))
    return (not kind and source in {'', 'local'} and bool(titulo)
            and titulo == projeto and not normalize_text(item.get('hora_inicio')))


def _acomp_parse_ts(value: Any) -> float:
    txt = normalize_text(value)
    if not txt:
        return 0.0
    import re
    from datetime import datetime
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?", txt)
    if m:
        try:
            return datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4) or 0), int(m.group(5) or 0), int(m.group(6) or 0)).timestamp()
        except Exception:
            return 0.0
    m = re.search(r"(\d{2})/(\d{2})/(\d{4})(?:,?\s*(\d{2}):(\d{2})(?::(\d{2}))?)?", txt)
    if m:
        try:
            return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), int(m.group(4) or 0), int(m.group(5) or 0), int(m.group(6) or 0)).timestamp()
        except Exception:
            return 0.0
    try:
        return datetime.fromisoformat(txt.replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0


def _acomp_latest_ts(item: dict[str, Any]) -> float:
    import re
    values = [
        item.get("atualizado_em"), item.get("updated_at"), item.get("ultima_atualizacao"),
        item.get("data_atualizacao"), item.get("data"), item.get("criado_em"),
    ]
    max_ts = 0.0
    for v in values:
        max_ts = max(max_ts, _acomp_parse_ts(v))
    text = " ".join([normalize_text(item.get("descricao")), normalize_text(item.get("pauta")), normalize_text(item.get("anotacoes"))])
    for m in re.finditer(r"\d{2}/\d{2}/\d{4}(?:,?\s*\d{2}:\d{2}(?::\d{2})?)?", text):
        max_ts = max(max_ts, _acomp_parse_ts(m.group(0)))
    for m in re.finditer(r"\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?", text):
        max_ts = max(max_ts, _acomp_parse_ts(m.group(0)))
    return max_ts


def _acomp_ts_to_date(ts: float) -> str:
    if not ts:
        return date.today().isoformat()
    from datetime import datetime
    try:
        return datetime.fromtimestamp(ts).date().isoformat()
    except Exception:
        return date.today().isoformat()


def _acomp_ts_to_iso(ts: float) -> str:
    if not ts:
        return now_iso()
    from datetime import datetime
    try:
        return datetime.fromtimestamp(ts).isoformat()
    except Exception:
        return now_iso()


def _acomp_days_since(ts: float) -> int:
    if not ts:
        return 0
    from datetime import datetime
    try:
        d = datetime.fromtimestamp(ts).date()
        return max(0, (date.today() - d).days)
    except Exception:
        return 0


def _acomp_status_from_days(item: dict[str, Any], days: int) -> str:
    raw = normalize_text(item.get("status"))
    raw_norm = _acomp_norm_key(raw)
    # Estados terminais nao devem ser convertidos novamente para "Em acompanhamento".
    if raw_norm in {"cancelada", "cancelado"}:
        return "Cancelado"
    if raw_norm in {"concluida", "concluido", "concluda"}:
        return "Concluído"
    if raw_norm in {"arquivada", "arquivado"}:
        return "Arquivada"
    if raw_norm in {"finalizada", "finalizado"}:
        return "Finalizada"
    if "aguard" in raw_norm:
        return "Aguardando retorno"
    if days >= 15:
        return "Atenção"
    if days >= 7:
        return "Precisa atualização"
    if "aten" in raw_norm or "alta" in raw_norm:
        return "Atenção"
    return "Em acompanhamento"


def _merge_acompanhamentos_panel_items(items: list[dict[str, Any]], preferred_marco_owner: Optional[dict[str, int]] = None) -> list[dict[str, Any]]:
    grouped: dict[str, dict[str, Any]] = {}
    for item in items:
        key = _acomp_title_key(item)
        if not key:
            key = "id:" + normalize_text(item.get("id"))
        cur = grouped.get(key)
        if cur is None:
            grouped[key] = dict(item)
            continue
        item_ts = _acomp_latest_ts(item)
        cur_ts = _acomp_latest_ts(cur)
        winner, other = (item, cur) if item_ts >= cur_ts else (cur, item)
        merged = dict(other)
        merged.update(winner)
        # Preserva a descrição mais completa quando a mais recente veio resumida.
        if len(normalize_text(other.get("descricao"))) > len(normalize_text(winner.get("descricao"))):
            merged["descricao"] = other.get("descricao")
            if normalize_text(other.get("pauta")):
                merged["pauta"] = other.get("pauta")
        grouped[key] = merged

    result: list[dict[str, Any]] = []
    for key, item in grouped.items():
        # Marco/atividade filha pertencem ao ID fisico da atividade, nao ao
        # nome do projeto. A consolidacao por data pode escolher outro ID e
        # exibir "0 marcos" apesar dos registros ainda existirem no banco.
        # Priorizar somente o ID de origem que tenha marcos ATIVOS.
        # Nenhuma linha e alterada/reassociada no banco nesta leitura.
        owner_id = int((preferred_marco_owner or {}).get(key) or 0)
        if owner_id:
            item["id"] = owner_id
            item["atividade_id"] = owner_id
        latest_ts = _acomp_latest_ts(item)
        days = _acomp_days_since(latest_ts)
        item["ultima_atualizacao_real"] = _acomp_ts_to_iso(latest_ts)
        item["dias_sem_atualizacao"] = days
        item["status_calculado"] = _acomp_status_from_days(item, days)
        # Para a tela usar a data correta mesmo se status/data antiga estiverem gravados.
        item["data"] = _acomp_ts_to_date(latest_ts)
        item["atualizado_em"] = _acomp_ts_to_iso(latest_ts)
        if item["status_calculado"] == "Em acompanhamento":
            item["status"] = "Em acompanhamento"
        result.append(item)
    return result


@app.get("/api/acompanhamentos/painel-preferencias")
def api_acompanhamentos_painel_preferencias():
    init_db()
    import json
    with get_conn() as conn:
        rows = conn.execute("SELECT acompanhamento_id, ordem, tags, atualizado_em FROM acompanhamento_painel_preferencias ORDER BY ordem, acompanhamento_id").fetchall()
    items = []
    for row in rows:
        data = dict(row or {})
        items.append({
            "acompanhamento_id": int(data.get("acompanhamento_id") or 0),
            "ordem": int(data.get("ordem") or 0),
            "tags": _acomp_clean_tags(data.get("tags")),
            "atualizado_em": normalize_text(data.get("atualizado_em")),
        })
    return {"ok": True, "items": items, "build": "4000-acompanhamentos-prod"}


@app.post("/api/acompanhamentos/painel-reordenar")
def api_acompanhamentos_painel_reordenar(payload: dict[str, Any] = Body(...)):
    init_db()
    ids = payload.get("ids") or []
    clean_ids: list[int] = []
    seen: set[int] = set()
    for value in ids:
        try:
            item_id = int(value)
        except Exception:
            continue
        if item_id > 0 and item_id not in seen:
            seen.add(item_id)
            clean_ids.append(item_id)
    if not clean_ids:
        raise HTTPException(status_code=400, detail="Nenhum acompanhamento válido para reordenar.")
    with get_conn() as conn:
        for ordem, item_id in enumerate(clean_ids, start=1):
            if using_postgres():
                conn.execute(
                    """INSERT INTO acompanhamento_painel_preferencias (acompanhamento_id, ordem, tags, atualizado_em)
                       VALUES (?, ?, '[]', NOW())
                       ON CONFLICT (acompanhamento_id) DO UPDATE SET ordem = EXCLUDED.ordem, atualizado_em = NOW()""",
                    (item_id, ordem),
                )
            else:
                conn.execute(
                    """INSERT INTO acompanhamento_painel_preferencias (acompanhamento_id, ordem, tags, atualizado_em)
                       VALUES (?, ?, '[]', ?)
                       ON CONFLICT(acompanhamento_id) DO UPDATE SET ordem = excluded.ordem, atualizado_em = excluded.atualizado_em""",
                    (item_id, ordem, now_iso()),
                )
    return {"ok": True, "total": len(clean_ids), "build": "4000-acompanhamentos-prod"}


@app.post("/api/acompanhamentos/{acompanhamento_id}/tags")
def api_acompanhamentos_salvar_tags(acompanhamento_id: int, payload: dict[str, Any] = Body(...)):
    init_db()
    if acompanhamento_id <= 0:
        raise HTTPException(status_code=400, detail="Acompanhamento inválido.")
    import json
    tags = _acomp_clean_tags(payload.get("tags"))
    tags_json = json.dumps(tags, ensure_ascii=False)
    with get_conn() as conn:
        existing = conn.execute("SELECT ordem FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?", (acompanhamento_id,)).fetchone()
        ordem = int(dict(existing).get("ordem") or 0) if existing else 0
        if using_postgres():
            conn.execute(
                """INSERT INTO acompanhamento_painel_preferencias (acompanhamento_id, ordem, tags, atualizado_em)
                   VALUES (?, ?, ?, NOW())
                   ON CONFLICT (acompanhamento_id) DO UPDATE SET tags = EXCLUDED.tags, atualizado_em = NOW()""",
                (acompanhamento_id, ordem, tags_json),
            )
        else:
            conn.execute(
                """INSERT INTO acompanhamento_painel_preferencias (acompanhamento_id, ordem, tags, atualizado_em)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(acompanhamento_id) DO UPDATE SET tags = excluded.tags, atualizado_em = excluded.atualizado_em""",
                (acompanhamento_id, ordem, tags_json, now_iso()),
            )
    return {"ok": True, "acompanhamento_id": acompanhamento_id, "tags": tags, "build": "4000-acompanhamentos-prod"}


@app.get("/api/acompanhamentos/listar")
def api_acompanhamentos_listar(
    titulo: str = Query(""),
    incluir_arquivadas: bool = Query(False),
    limite: int = Query(250, ge=1),
):
    """Lista acompanhamentos consolidando a última atualização real.

    Build 3953:
    - busca os acompanhamentos formais;
    - consulta também registros legados/duplicados do mesmo projeto;
    - consolida por chave semântica do projeto/título;
    - calcula no backend a última atualização real considerando histórico, atualizado_em e data;
    - corrige status/tag/lista de atenção sem depender apenas do front.
    """
    init_db()
    try:
        limite = max(1, min(int(limite), 500))
    except Exception:
        limite = 250

    def row_is_archived_expr() -> str:
        return "LOWER(COALESCE(status, '')) NOT IN ('arquivada', 'arquivado', 'concluida', 'concluída', 'concluda', 'cancelada', 'cancelado', 'finalizada') AND LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) NOT IN ('1', 'true', 't', 'yes', 'sim')"

    term = normalize_text(titulo).lower()
    like = f"%{term}%" if term else ""

    def add_term(where: list[str], params: list[Any]) -> None:
        if term:
            where.append("(LOWER(COALESCE(titulo, '')) LIKE ? OR LOWER(COALESCE(projeto, '')) LIKE ? OR LOWER(COALESCE(descricao, '')) LIKE ? OR LOWER(COALESCE(anotacoes, '')) LIKE ? OR LOWER(COALESCE(pessoas, '')) LIKE ? OR LOWER(COALESCE(fonte, '')) LIKE ?)")
            params.extend([like, like, like, like, like, like])

    with get_conn() as conn:
        where = ["(LOWER(COALESCE(tipo, '')) LIKE ? OR LOWER(COALESCE(fonte, '')) LIKE ?)"]
        params: list[Any] = ["%acomp%", "%acomp%"]
        if not incluir_arquivadas:
            where.append(row_is_archived_expr())
        add_term(where, params)
        sql = "SELECT * FROM atividades WHERE " + " AND ".join(where) + " ORDER BY COALESCE(NULLIF(TRIM(CAST(atualizado_em AS TEXT)), ''), NULLIF(TRIM(CAST(criado_em AS TEXT)), ''), CAST(data AS TEXT)) DESC, data DESC, titulo ASC LIMIT ?"
        params.append(limite)
        formal_rows = conn.execute(sql, params).fetchall()

        formal_items = []
        formal_keys: set[str] = set()
        for row in formal_rows:
            item = row_to_item(row)
            if not _acomp_is_project_record(item):
                continue
            item["tipo"] = "Acompanhamento"
            item.setdefault("origem", "Acompanhamentos")
            formal_items.append(item)
            k = _acomp_title_key(item)
            if k:
                formal_keys.add(k)

        candidate_items: list[dict[str, Any]] = list(formal_items)
        # Varredura controlada para capturar duplicados/legados do mesmo projeto.
        if formal_keys:
            broad_where = ["(TRIM(COALESCE(projeto, '')) <> '' OR TRIM(COALESCE(titulo, '')) <> '' OR TRIM(COALESCE(descricao, '')) <> '' OR TRIM(COALESCE(anotacoes, '')) <> '')"]
            if not incluir_arquivadas:
                broad_where.append(row_is_archived_expr())
            broad_sql = "SELECT * FROM atividades WHERE " + " AND ".join(broad_where) + " ORDER BY COALESCE(NULLIF(TRIM(CAST(atualizado_em AS TEXT)), ''), NULLIF(TRIM(CAST(criado_em AS TEXT)), ''), CAST(data AS TEXT)) DESC, data DESC LIMIT ?"
            broad_rows = conn.execute(broad_sql, (max(500, min(limite * 10, 1500)),)).fetchall()
            for row in broad_rows:
                item = row_to_item(row)
                k = _acomp_title_key(item)
                if k in formal_keys and _acomp_is_project_record(item):
                    item["tipo"] = "Acompanhamento"
                    item.setdefault("origem", "Acompanhamentos")
                    candidate_items.append(item)

        if not candidate_items:
            where2 = ["(TRIM(COALESCE(projeto, '')) <> '' OR TRIM(COALESCE(titulo, '')) <> '' OR TRIM(COALESCE(descricao, '')) <> '' OR TRIM(COALESCE(anotacoes, '')) <> '')"]
            if not incluir_arquivadas:
                where2.append(row_is_archived_expr())
            params2: list[Any] = []
            if term:
                where2.append("(LOWER(COALESCE(titulo, '')) LIKE ? OR LOWER(COALESCE(projeto, '')) LIKE ? OR LOWER(COALESCE(descricao, '')) LIKE ? OR LOWER(COALESCE(anotacoes, '')) LIKE ? OR LOWER(COALESCE(pessoas, '')) LIKE ? OR LOWER(COALESCE(fonte, '')) LIKE ?)")
                params2.extend([like, like, like, like, like, like])
            sql2 = "SELECT * FROM atividades WHERE " + " AND ".join(where2) + " ORDER BY COALESCE(NULLIF(TRIM(CAST(atualizado_em AS TEXT)), ''), NULLIF(TRIM(CAST(criado_em AS TEXT)), ''), CAST(data AS TEXT)) DESC, data DESC, titulo ASC LIMIT ?"
            params2.append(limite)
            for row in conn.execute(sql2, params2).fetchall():
                item = row_to_item(row)
                if not _acomp_is_project_record(item):
                    continue
                item["tipo"] = "Acompanhamento"
                item.setdefault("origem", "Acompanhamentos")
                candidate_items.append(item)

        # V4219: escolha estavel da identidade dos projetos consolidados.
        # Duas atividades com o mesmo projeto podem existir por historico de
        # importacao/atualizacao. O plano de entregas e referenciado por ID.
        # Busca em lote (somente SELECT) quais IDs ainda possuem marcos ativos.
        # Isso evita que uma atualizacao de outro card oculte o plano anterior.
        ids_por_chave: dict[str, set[int]] = {}
        for item in candidate_items:
            try:
                item_id = int(item.get("atividade_id") or item.get("id") or 0)
            except (ValueError, TypeError):
                continue
            if item_id > 0:
                ids_por_chave.setdefault(_acomp_title_key(item), set()).add(item_id)
        ids_duplicados = sorted({item_id for ids in ids_por_chave.values() if len(ids) > 1 for item_id in ids})
        marco_totais: dict[int, int] = {}
        for off in range(0, len(ids_duplicados), 400):
            sub = ids_duplicados[off:off+400]
            marks = ",".join("?" for _ in sub)
            rows = conn.execute(
                f"SELECT atividade_id, COUNT(*) AS total FROM acompanhamento_marcos "
                f"WHERE {_active_db_clause()} AND atividade_id IN ({marks}) GROUP BY atividade_id",
                tuple(sub),
            ).fetchall()
            for row in rows:
                r = dict(row)
                marco_totais[int(r["atividade_id"])] = int(r["total"])
        preferred_marco_owner: dict[str, int] = {}
        for key, ids in ids_por_chave.items():
            if len(ids) <= 1:
                continue
            owners = [(marco_totais.get(item_id, 0), item_id) for item_id in ids if marco_totais.get(item_id, 0) > 0]
            if owners:
                # Se houver multiplos registros com marcos, esta escolha e
                # apenas visual; a auditoria SQL deve avaliar os demais IDs.
                preferred_marco_owner[key] = sorted(owners, key=lambda p: (-p[0], p[1]))[0][1]

    items = _merge_acompanhamentos_panel_items(candidate_items, preferred_marco_owner)
    items = sorted(items, key=lambda x: (_acomp_latest_ts(x), _acomp_title_key(x)), reverse=True)
    items = items[:limite]
    return {"ok": True, "total": len(items), "items": items, "build": "4000-acompanhamentos-prod"}

@app.get("/atividades/buscar")
def buscar_atividades(
    data: Optional[str] = Query(None),
    inicio: Optional[str] = Query(None),
    fim: Optional[str] = Query(None),
    titulo: str = Query(""),
    limite: int = Query(80, ge=1, le=300),
    incluir_arquivadas: bool = Query(False),
):
    """Busca histrica de cards, incluindo concluídos, reunies e tarefas.

    A busca foi criada para resgatar anotaes e histrico operacional por data
    e/ou por título. Diferente da agenda do dia, ela inclui itens concluídos e
    cancelados para permitir consulta posterior.
    """
    init_db()
    # Performance: a limpeza de prefixos do Outlook não deve rodar em toda consulta da tela.
    where: list[str] = []
    params: list[Any] = []

    if data:
        data = normalize_request_date(data)
        where.append("SUBSTR(CAST(data AS TEXT), 1, 10) = ?")
        params.append(data)
    elif inicio or fim:
        start = normalize_request_date(inicio or "1900-01-01")
        end = normalize_request_date(fim or "2999-12-31")
        if parse_date(end) < parse_date(start):
            raise HTTPException(status_code=400, detail="Perodo invlido: data final menor que data inicial.")
        where.append("SUBSTR(CAST(data AS TEXT), 1, 10) BETWEEN ? AND ?")
        params.extend([start, end])

    if not incluir_arquivadas:
        where.append("LOWER(COALESCE(status, '')) NOT IN ('arquivada', 'concluida', 'concluída', 'concluda', 'cancelada', 'cancelado', 'finalizada')")
        where.append("LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) NOT IN ('1', 'true', 't', 'yes', 'sim')")

    term = normalize_text(titulo).lower()
    if term:
        like = f"%{term}%"
        where.append("(LOWER(COALESCE(titulo, '')) LIKE ? OR LOWER(COALESCE(descricao, '')) LIKE ? OR LOWER(COALESCE(anotacoes, '')) LIKE ? OR LOWER(COALESCE(pessoas, '')) LIKE ?)")
        params.extend([like, like, like, like])

    sql = "SELECT * FROM atividades"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY data DESC, COALESCE(hora_inicio, '') DESC, titulo ASC LIMIT ?"
    params.append(limite)

    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    items = filter_hidden_agenda_items(_dedupe_agenda_items_in_memory([row_to_item(row) for row in rows]))
    return {"total": len(items), "items": items}


@app.post("/atividades")
def criar_atividade(payload: AtividadeCreate):
    init_db()
    parse_date(payload.data)

    quantidade = int(payload.ocorrencias_recorrencia or 1) if payload.recorrente else 1
    if quantidade < 1:
        quantidade = 1
    if quantidade > 60:
        raise HTTPException(status_code=400, detail="O limite mximo  de 60 ocorrncias recorrentes.")

    # Recorrncia  aplicada na criao. Cada ocorrncia vira um card prprio,
    # preservando o vnculo por recorrencia_grupo para evolues futuras.
    grupo = f"rec-{uuid4().hex[:12]}" if payload.recorrente and quantidade > 1 else ""
    ids: list[int] = []
    with get_conn() as conn:
        for indice in range(quantidade):
            data_ocorrencia = next_recurrence_date(payload.data, payload.frequencia_recorrencia, indice) if payload.recorrente else payload.data
            ids.append(insert_activity(conn, payload, data_ocorrencia, grupo, indice))

    return {
        "mensagem": "Atividade salva com sucesso.",
        "quantidade": len(ids),
        "ids": ids,
        "recorrente": bool(payload.recorrente),
        "recorrencia_grupo": grupo,
    }


@app.put("/atividades/{atividade_id}")
def atualizar_atividade(atividade_id: int, payload: AtividadeCreate):
    init_db()
    parse_date(payload.data)
    with get_conn() as conn:
        exists = conn.execute("SELECT id FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Atividade no encontrada.")
        conn.execute(
            """
            UPDATE atividades SET
                data = ?, hora_inicio = ?, hora_fim = ?, titulo = ?, tipo = ?,
                status = ?, prioridade = ?, projeto = ?, pessoas = ?, outlook_emails = ?,
                descricao = ?, objetivo = ?, pauta = ?, decisao_esperada = ?, checklist = ?,
                proximo_passo = ?, teams_link = ?, recorrente = ?, frequencia_recorrencia = ?,
                ocorrencias_recorrencia = ?, recorrencia_grupo = ?, recorrencia_indice = ?, atualizado_em = ?
            WHERE id = ?
            """,
            (
                db_date_value(payload.data),
                db_time_value(payload.hora_inicio),
                db_time_value(payload.hora_fim),
                payload.titulo.strip(),
                payload.tipo,
                payload.status or "Planejada",
                payload.prioridade or "Mdia",
                payload.projeto,
                payload.pessoas,
                payload.outlook_emails,
                payload.descricao,
                payload.objetivo,
                payload.pauta,
                payload.decisao_esperada,
                payload.checklist,
                payload.proximo_passo,
                payload.teams_link,
                1 if payload.recorrente else 0,
                payload.frequencia_recorrencia if payload.recorrente else "",
                payload.ocorrencias_recorrencia if payload.recorrente else 1,
                '',
                0,
                now_iso(),
                atividade_id,
            ),
        )
    return {"mensagem": "Atividade atualizada com sucesso."}


@app.patch("/atividades/{atividade_id}/status")
def atualizar_status(atividade_id: int, payload: StatusUpdate):
    init_db()
    novo_status = normalize_text(payload.status) or "Concluda"
    with get_conn() as conn:
        cursor = conn.execute("UPDATE atividades SET status = ?, atualizado_em = ? WHERE id = ?", (novo_status, now_iso(), atividade_id))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Atividade no encontrada.")
    return {"mensagem": "Status atualizado com sucesso.", "id": atividade_id, "status": novo_status}


@app.patch("/atividades/{atividade_id}/anotacoes")
def atualizar_anotacoes(atividade_id: int, payload: AnotacoesUpdate):
    init_db()
    with get_conn() as conn:
        cursor = conn.execute(
            "UPDATE atividades SET anotacoes = ?, atualizado_em = ? WHERE id = ?",
            (payload.anotacoes, now_iso(), atividade_id),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Atividade no encontrada.")
    return {"mensagem": "Anotaes salvas com sucesso.", "id": atividade_id}




def delete_agenda_matching_rows_for_action(conn: Any, *, row: Optional[dict[str, Any]], payload: AgendaItemActionRequest) -> int:
    """Remove também duplicatas/reimportações equivalentes ao card excluído."""
    deleted = 0
    ids_to_delete: list[int] = []

    if row and row.get("id") is not None:
        try:
            ids_to_delete.append(int(row["id"]))
        except Exception:
            pass

    entry_id = normalize_text((row or {}).get("outlook_entry_id") or payload.outlook_entry_id)
    if entry_id:
        try:
            rows = conn.execute("SELECT id FROM atividades WHERE outlook_entry_id = ?", (entry_id,)).fetchall()
            ids_to_delete.extend([int(r["id"]) for r in rows if r and r["id"] is not None])
        except Exception:
            pass

    titulo = normalize_text((row or {}).get("titulo") or payload.titulo)
    data_ref = normalize_db_date((row or {}).get("data") or payload.data)
    hora = normalize_text((row or {}).get("hora_inicio") or payload.hora)[:5]
    projeto = normalize_text((row or {}).get("projeto") or payload.projeto)
    tipo = normalize_text((row or {}).get("tipo") or payload.tipo)

    # Primeiro tenta assinatura mais específica.
    if titulo and data_ref:
        clauses = ["titulo = ?", "data = ?"]
        params: list[Any] = [titulo, db_date_value(data_ref)]
        if hora:
            clauses.append("substr(cast(hora_inicio as text), 1, 5) = ?")
            params.append(hora)
        if projeto:
            clauses.append("COALESCE(projeto, '') = ?")
            params.append(projeto)
        if tipo:
            clauses.append("COALESCE(tipo, '') = ?")
            params.append(tipo)
        try:
            rows = conn.execute("SELECT id FROM atividades WHERE " + " AND ".join(clauses), tuple(params)).fetchall()
            ids_to_delete.extend([int(r["id"]) for r in rows if r and r["id"] is not None])
        except Exception:
            pass

    # Fallback intencional: mesmo título no mesmo dia. Evita que o Outlook recrie
    # o card com outro id/projeto/hora e ele volte depois do refresh.
    if titulo and data_ref:
        try:
            rows = conn.execute("SELECT id FROM atividades WHERE titulo = ? AND data = ?", (titulo, db_date_value(data_ref))).fetchall()
            ids_to_delete.extend([int(r["id"]) for r in rows if r and r["id"] is not None])
        except Exception:
            pass

    for item_id in sorted(set(ids_to_delete)):
        try:
            cur = conn.execute("DELETE FROM atividades WHERE id = ?", (item_id,))
            deleted += int(getattr(cur, "rowcount", 0) or 0)
        except Exception:
            pass
    return deleted



def archive_agenda_matching_rows_for_action(conn: Any, *, row: Optional[dict[str, Any]], payload: AgendaItemActionRequest) -> int:
    """Arquiva todos os registros equivalentes ao card acionado.

    Isso evita que reuniões importadas/duplicadas continuem aparecendo na linha
    do dia quando o usuário arquiva um card sem id estável ou reimportado.
    """
    ids: set[int] = set()
    if row and row.get("id") is not None:
        try:
            ids.add(int(row.get("id")))
        except Exception:
            pass
    entry_id = normalize_text((row or {}).get("outlook_entry_id") or payload.outlook_entry_id)
    titulo = normalize_text((row or {}).get("titulo") or payload.titulo)
    data_ref = normalize_db_date((row or {}).get("data") or payload.data)
    hora = normalize_text((row or {}).get("hora_inicio") or payload.hora)[:5]
    projeto = normalize_text((row or {}).get("projeto") or payload.projeto)
    tipo = normalize_text((row or {}).get("tipo") or payload.tipo)
    try:
        if entry_id:
            for r in conn.execute("SELECT id FROM atividades WHERE outlook_entry_id = ?", (entry_id,)).fetchall():
                ids.add(int(r["id"]))
        if titulo and data_ref:
            clauses = ["titulo = ?", "data = ?"]
            params: list[Any] = [titulo, db_date_value(data_ref)]
            if hora:
                clauses.append("substr(cast(hora_inicio as text), 1, 5) = ?")
                params.append(hora)
            if projeto:
                clauses.append("projeto = ?")
                params.append(projeto)
            if tipo:
                clauses.append("tipo = ?")
                params.append(tipo)
            for r in conn.execute("SELECT id FROM atividades WHERE " + " AND ".join(clauses), tuple(params)).fetchall():
                ids.add(int(r["id"]))
            for r in conn.execute("SELECT id FROM atividades WHERE titulo = ? AND data = ?", (titulo, db_date_value(data_ref))).fetchall():
                ids.add(int(r["id"]))
    except Exception:
        pass
    count = 0
    for item_id in ids:
        try:
            cur = conn.execute("UPDATE atividades SET status = ?, arquivada = 1, arquivado_em = ?, atualizado_em = ? WHERE id = ?", ("Arquivada", now_iso(), now_iso(), item_id))
            count += int(cur.rowcount or 0)
        except Exception:
            try:
                cur = conn.execute("UPDATE atividades SET status = ?, atualizado_em = ? WHERE id = ?", ("Arquivada", now_iso(), item_id))
                count += int(cur.rowcount or 0)
            except Exception:
                pass
    return count

def complete_agenda_matching_rows_for_action(conn: Any, *, row: Optional[dict[str, Any]], payload: AgendaItemActionRequest) -> int:
    """Conclui todos os registros equivalentes ao card acionado, preservando a semantica de conclusao."""
    ids: set[int] = set()
    if row and row.get("id") is not None:
        try:
            ids.add(int(row.get("id")))
        except Exception:
            pass
    entry_id = normalize_text((row or {}).get("outlook_entry_id") or payload.outlook_entry_id)
    titulo = normalize_text((row or {}).get("titulo") or payload.titulo)
    data_ref = normalize_db_date((row or {}).get("data") or payload.data)
    hora = normalize_text((row or {}).get("hora_inicio") or payload.hora)[:5]
    projeto = normalize_text((row or {}).get("projeto") or payload.projeto)
    tipo = normalize_text((row or {}).get("tipo") or payload.tipo)
    try:
        if entry_id:
            for r in conn.execute("SELECT id FROM atividades WHERE outlook_entry_id = ?", (entry_id,)).fetchall():
                ids.add(int(r["id"]))
        if titulo and data_ref:
            clauses = ["titulo = ?", "data = ?"]
            params: list[Any] = [titulo, db_date_value(data_ref)]
            if hora:
                clauses.append("substr(cast(hora_inicio as text), 1, 5) = ?")
                params.append(hora)
            if projeto:
                clauses.append("projeto = ?")
                params.append(projeto)
            if tipo:
                clauses.append("tipo = ?")
                params.append(tipo)
            for r in conn.execute("SELECT id FROM atividades WHERE " + " AND ".join(clauses), tuple(params)).fetchall():
                ids.add(int(r["id"]))
            for r in conn.execute("SELECT id FROM atividades WHERE titulo = ? AND data = ?", (titulo, db_date_value(data_ref))).fetchall():
                ids.add(int(r["id"]))
    except Exception:
        pass

    count = 0
    timestamp = now_iso()
    for item_id in ids:
        try:
            cur = conn.execute(
                "UPDATE atividades SET status = ?, arquivada = 1, arquivado_em = ?, atualizado_em = ? WHERE id = ?",
                ("Concluído", timestamp, timestamp, item_id),
            )
            count += int(cur.rowcount or 0)
        except Exception:
            try:
                cur = conn.execute(
                    "UPDATE atividades SET status = ?, atualizado_em = ? WHERE id = ?",
                    ("Concluído", timestamp, item_id),
                )
                count += int(cur.rowcount or 0)
            except Exception:
                pass
    return count


def find_agenda_item_for_action(conn: Any, payload: AgendaItemActionRequest) -> Optional[dict[str, Any]]:
    candidate_id = payload.atividade_id
    if candidate_id is None and str(payload.id or "").isdigit():
        candidate_id = int(str(payload.id))
    if candidate_id is not None:
        row = conn.execute("SELECT id, outlook_entry_id, titulo, data, hora_inicio, projeto, tipo FROM atividades WHERE id = ?", (candidate_id,)).fetchone()
        if row:
            return dict(row)

    entry_id = normalize_text(payload.outlook_entry_id)
    if entry_id:
        row = conn.execute("SELECT id, outlook_entry_id, titulo, data, hora_inicio, projeto, tipo FROM atividades WHERE outlook_entry_id = ?", (entry_id,)).fetchone()
        if row:
            return dict(row)

    titulo = normalize_text(payload.titulo)
    data = normalize_db_date(payload.data)
    hora = normalize_text(payload.hora)[:5]
    if titulo and data:
        params: list[Any] = [titulo, db_date_value(data)]
        sql = "SELECT id, outlook_entry_id, titulo, data, hora_inicio, projeto, tipo FROM atividades WHERE titulo = ? AND data = ?"
        if hora:
            sql += " AND substr(cast(hora_inicio as text), 1, 5) = ?"
            params.append(hora)
        sql += " ORDER BY id DESC LIMIT 1"
        row = conn.execute(sql, tuple(params)).fetchone()
        if row:
            return dict(row)
    return None


@app.post("/api/agenda/excluir-item")
def excluir_item_agenda(payload: AgendaItemActionRequest):
    init_db()
    with get_conn() as conn:
        row = find_agenda_item_for_action(conn, payload)
        entry_id = normalize_text((row or {}).get("outlook_entry_id") or payload.outlook_entry_id)
        titulo = normalize_text((row or {}).get("titulo") or payload.titulo)
        data_ref = normalize_db_date((row or {}).get("data") or payload.data)
        hora = normalize_text((row or {}).get("hora_inicio") or payload.hora)[:5]
        projeto = normalize_text((row or {}).get("projeto") or payload.projeto)
        tipo = normalize_text((row or {}).get("tipo") or payload.tipo)
        remember_agenda_hidden_item(conn, entry_id=entry_id, titulo=titulo, data_reuniao=data_ref, hora=hora, projeto=projeto, tipo=tipo, motivo="excluido_usuario")
        deleted_count = delete_agenda_matching_rows_for_action(conn, row=row, payload=payload)
        if row or entry_id or titulo:
            return {
                "mensagem": "Item excluido/ocultado com sucesso.",
                "id": (row or {}).get("id"),
                "entry_id": entry_id,
                "hidden": True,
                "ok": True,
                "confirmed": True,
                "deleted_count": deleted_count,
            }
        raise HTTPException(status_code=404, detail="Item no encontrado para excluso.")


@app.post("/api/agenda/concluir-item")
def concluir_item_agenda(payload: AgendaItemActionRequest):
    init_db()
    with get_conn() as conn:
        row = find_agenda_item_for_action(conn, payload)
        entry_id = normalize_text((row or {}).get("outlook_entry_id") or payload.outlook_entry_id)
        titulo = normalize_text((row or {}).get("titulo") or payload.titulo)
        data_ref = normalize_db_date((row or {}).get("data") or payload.data)
        hora = normalize_text((row or {}).get("hora_inicio") or payload.hora)[:5]
        projeto = normalize_text((row or {}).get("projeto") or payload.projeto)
        tipo = normalize_text((row or {}).get("tipo") or payload.tipo)
        remember_agenda_hidden_item(
            conn,
            entry_id=entry_id,
            titulo=titulo,
            data_reuniao=data_ref,
            hora=hora,
            projeto=projeto,
            tipo=tipo,
            motivo="concluido_usuario",
        )
        completed_count = complete_agenda_matching_rows_for_action(conn, row=row, payload=payload)
        if row or entry_id or titulo:
            return {
                "ok": True,
                "confirmed": True,
                "mensagem": "Item concluído com sucesso.",
                "id": (row or {}).get("id"),
                "entry_id": entry_id,
                "hidden": True,
                "completed_count": completed_count,
                "status": "Concluído",
            }
        raise HTTPException(status_code=404, detail="Item não encontrado para conclusão.")


@app.post("/api/agenda/arquivar-item")
def arquivar_item_agenda(payload: AgendaItemActionRequest):
    init_db()
    with get_conn() as conn:
        row = find_agenda_item_for_action(conn, payload)
        entry_id = normalize_text((row or {}).get("outlook_entry_id") or payload.outlook_entry_id)
        titulo = normalize_text((row or {}).get("titulo") or payload.titulo)
        data_ref = normalize_db_date((row or {}).get("data") or payload.data)
        hora = normalize_text((row or {}).get("hora_inicio") or payload.hora)[:5]
        projeto = normalize_text((row or {}).get("projeto") or payload.projeto)
        tipo = normalize_text((row or {}).get("tipo") or payload.tipo)
        remember_agenda_hidden_item(conn, entry_id=entry_id, titulo=titulo, data_reuniao=data_ref, hora=hora, projeto=projeto, tipo=tipo, motivo="arquivado_usuario")
        archived_count = archive_agenda_matching_rows_for_action(conn, row=row, payload=payload)
        if row:
            return {"ok": True, "confirmed": True, "mensagem": "Item arquivado/ocultado com sucesso.", "id": row["id"], "entry_id": entry_id, "hidden": True, "archived_count": archived_count}
        if entry_id or titulo:
            return {"ok": True, "confirmed": True, "mensagem": "Item ocultado/arquivado com sucesso.", "id": None, "entry_id": entry_id, "hidden": True, "archived_count": archived_count}
        raise HTTPException(status_code=404, detail="Item no encontrado para arquivamento.")


@app.delete("/atividades/{atividade_id}")
def excluir_atividade(atividade_id: int):
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT id, outlook_entry_id, titulo, data, hora_inicio, projeto, tipo FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Atividade no encontrada.")
        row_dict = dict(row)
        entry_id = normalize_text(row_dict.get("outlook_entry_id"))
        remember_agenda_hidden_item(
            conn,
            entry_id=entry_id,
            titulo=normalize_text(row_dict.get("titulo")),
            data_reuniao=normalize_db_date(row_dict.get("data")),
            hora=normalize_text(row_dict.get("hora_inicio"))[:5],
            projeto=normalize_text(row_dict.get("projeto")),
            tipo=normalize_text(row_dict.get("tipo")),
            motivo="excluido_usuario",
        )
        cursor = conn.execute("DELETE FROM atividades WHERE id = ?", (atividade_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Atividade no encontrada.")
    return {"mensagem": "Atividade excluída da agenda com sucesso.", "id": atividade_id, "entry_id": entry_id}




def period_bounds(data: Optional[str], inicio: Optional[str], fim: Optional[str]) -> tuple[date, date]:
    if inicio and fim:
        start = parse_date(inicio)
        end = parse_date(fim)
        if end < start:
            raise HTTPException(status_code=400, detail="Perodo invlido: data final menor que data inicial.")
        return start, end
    selected = parse_date(data or date.today().isoformat())
    return selected, selected


def safe_attr(obj: Any, name: str, default: Any = "") -> Any:
    try:
        value = getattr(obj, name)
        return default if value is None else value
    except Exception:
        return default


def outlook_to_datetime(value: Any) -> Optional[datetime]:
    """Converte Start/End do Outlook para datetime local sem timezone.

    O Outlook COM pode devolver pywintypes.Time, datetime ou string com timezone.
    A comparao da Agenda do Dia precisa ser feita com datetime local e sem
    depender do formato regional exibido pelo Windows.
    """
    if not value:
        return None
    try:
        if hasattr(value, "year") and hasattr(value, "month") and hasattr(value, "day"):
            return datetime(
                int(value.year), int(value.month), int(value.day),
                int(getattr(value, "hour", 0)), int(getattr(value, "minute", 0)), int(getattr(value, "second", 0))
            )
    except Exception:
        pass

    text = str(value).strip()
    candidates = [text, text.replace("Z", "+00:00")]
    if "+" in text:
        candidates.append(text.split("+")[0].strip())
    if text.endswith("-00:00"):
        candidates.append(text[:-6].strip())

    for candidate in candidates:
        try:
            parsed = datetime.fromisoformat(candidate)
            return parsed.replace(tzinfo=None)
        except Exception:
            pass

    clean = text.split("+")[0].strip()
    for fmt in (
        "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M",
        "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M",
        "%m/%d/%Y %I:%M:%S %p", "%m/%d/%Y %I:%M %p",
        "%m/%d/%Y %H:%M:%S", "%m/%d/%Y %H:%M",
        "%d/%m/%y %H:%M:%S", "%d/%m/%y %H:%M",
        "%m/%d/%y %I:%M:%S %p", "%m/%d/%y %I:%M %p",
    ):
        try:
            return datetime.strptime(clean, fmt)
        except Exception:
            continue
    return None


def outlook_item_overlaps_period(item: Any, start_date: date, end_date: date) -> tuple[bool, str]:
    start_dt = outlook_to_datetime(safe_attr(item, "Start"))
    end_dt = outlook_to_datetime(safe_attr(item, "End"))
    if not start_dt:
        return False, "sem_data_inicio"
    start_boundary = datetime.combine(start_date, time.min)
    end_boundary = datetime.combine(end_date + timedelta(days=1), time.min)
    if end_dt is None:
        end_dt = start_dt
    if start_dt < end_boundary and end_dt >= start_boundary:
        return True, "dentro_do_periodo"
    return False, "fora_do_periodo"


def format_outlook_datetime(dt: Any) -> tuple[str, str]:
    """Converte datas do Outlook COM para data/hora ISO."""
    parsed = outlook_to_datetime(dt)
    if not parsed:
        return "", ""
    return parsed.strftime("%Y-%m-%d"), parsed.strftime("%H:%M")


def outlook_restriction_datetime(value: datetime) -> str:
    """Formato usado no Outlook em ambiente PT-BR.

    A verso anterior usava MM/DD/YYYY. No Windows/Outlook em portugus,
    `05/08/2026` pode ser interpretado como 05 de agosto, no 08 de maio.
    Por isso o diagnstico trazia reunies de agosto/setembro quando a data
    selecionada era maio. Usar DD/MM/YYYY corrige o filtro inicial.
    """
    return value.strftime("%d/%m/%Y %H:%M")


def build_outlook_restriction(start_date: date, end_date: date) -> str:
    start_boundary = datetime.combine(start_date, time.min)
    end_boundary = datetime.combine(end_date + timedelta(days=1), time.min)
    # Eventos que comeam antes do fim do perodo e terminam depois do incio.
    # Isso captura reunies comuns, recorrentes e eventos que atravessam meia-noite.
    return "[Start] < '{}' AND [End] >= '{}'".format(
        outlook_restriction_datetime(end_boundary),
        outlook_restriction_datetime(start_boundary),
    )


def normalize_outlook_folder_name(folder: Any) -> str:
    try:
        return normalize_text(getattr(folder, "Name", ""))
    except Exception:
        return ""


def outlook_folder_display_name(folder: Any) -> str:
    try:
        path = normalize_text(getattr(folder, "FolderPath", ""))
        if path:
            return path
    except Exception:
        pass
    try:
        return normalize_text(getattr(folder, "Name", "")) or "Calendrio sem nome"
    except Exception:
        return "Calendrio sem nome"


def outlook_folder_key(folder: Any) -> str:
    """Chave estvel para deduplicar pastas de calendrio do Outlook."""
    for attr in ("EntryID", "StoreID", "FolderPath"):
        try:
            value = normalize_text(getattr(folder, attr, ""))
            if value:
                return value
        except Exception:
            pass
    try:
        return normalize_text(getattr(folder, "Name", ""))
    except Exception:
        return ""


def is_outlook_calendar_folder(folder: Any) -> bool:
    """Identifica pastas de calendrio, incluindo calendrios de contas e grupos."""
    try:
        # 1 = olAppointmentItem
        if int(getattr(folder, "DefaultItemType", -1)) == 1:
            return True
    except Exception:
        pass
    try:
        name = normalize_outlook_folder_name(folder).lower()
        return any(token in name for token in ("calend", "calendar", "agenda"))
    except Exception:
        return False


def walk_outlook_folders(folder: Any, depth: int = 0, max_depth: Optional[int] = None) -> list[Any]:
    """Percorre recursivamente a rvore de pastas do Outlook em busca de calendrios."""
    if max_depth is None:
        max_depth = outlook_sync_max_depth()
    found: list[Any] = []
    if depth > max_depth or folder is None:
        return found
    try:
        if is_outlook_calendar_folder(folder):
            found.append(folder)
    except Exception:
        pass
    try:
        children = getattr(folder, "Folders", None)
        if children:
            for child in children:
                found.extend(walk_outlook_folders(child, depth + 1, max_depth))
    except Exception:
        pass
    return found


def iter_outlook_calendar_folders(namespace: Any, include_all: Optional[bool] = None) -> list[Any]:
    """Retorna calendrios acessveis do Outlook.

    A v14.29 muda a estratgia: antes o sincronizador lia apenas o calendrio
    principal. Isso deixava de fora reunies do Teams em calendrios secundrios,
    grupos, contas adicionais e calendrios compartilhados adicionados ao Outlook.

    Por padro a V2.9.2 busca somente o calendrio principal do usurio.
    Para varrer calendrios compartilhados, configure OUTLOOK_SYNC_ALL_CALENDARS=true.
    """
    if include_all is None:
        include_all = outlook_sync_all_calendars_enabled()

    calendars: list[Any] = []
    seen: set[str] = set()

    def add(folder: Any) -> None:
        if folder is None:
            return
        key = outlook_folder_key(folder)
        if key and key in seen:
            return
        if key:
            seen.add(key)
        calendars.append(folder)

    try:
        default_folder = namespace.GetDefaultFolder(9)  # 9 = olFolderCalendar
        if default_folder is not None:
            add(default_folder)
    except Exception:
        pass

    if not include_all:
        return calendars

    # Contas/razes visveis no perfil Outlook.
    try:
        for root in namespace.Folders:
            for folder in walk_outlook_folders(root, max_depth=outlook_sync_max_depth()):
                add(folder)
    except Exception:
        pass

    # Algumas instalaes expem calendrios melhor via Stores.
    try:
        for store in namespace.Stores:
            try:
                root = store.GetRootFolder()
                for folder in walk_outlook_folders(root, max_depth=outlook_sync_max_depth()):
                    add(folder)
            except Exception:
                continue
    except Exception:
        pass

    return calendars[:outlook_sync_max_calendars()]


def outlook_item_status(item: Any) -> tuple[bool, str]:
    """Define o status de um item visvel no Outlook.

    v14.29.2: a sincronizao ficou mais fiel ao Outlook. Itens visveis no
    calendrio passam a ser sincronizados por padro, inclusive recusados ou
    cancelados, para evitar "sumir" com reunies que o usurio ainda enxerga.
    """
    response_status = int(safe_attr(item, "ResponseStatus", 0) or 0)
    meeting_status = int(safe_attr(item, "MeetingStatus", 0) or 0)
    busy_status = int(safe_attr(item, "BusyStatus", 2) or 2)
    subject = normalize_text(safe_attr(item, "Subject"))
    is_cancelled = bool(safe_attr(item, "IsCancelled", False))

    cancelled_by_text = subject.lower().startswith(("cancelada:", "cancelado:", "canceled:", "cancelled:"))
    cancelled = is_cancelled or meeting_status in (5, 7) or cancelled_by_text

    if cancelled and not outlook_sync_include_cancelled_enabled():
        return False, "Cancelada"
    if cancelled:
        return True, "Cancelada"
    if response_status == 3:
        return True, "Confirmada"
    if response_status == 2:
        return True, "Tentativa"
    if response_status == 1:
        return True, "Organizada"
    if response_status == 4:
        return True, "Recusada no Outlook"
    if busy_status == 0:
        return True, "Livre"
    return True, "Agendada"


def extract_meeting_link(location: str, body: str) -> str:
    candidates: list[str] = []
    for source in [location or "", body or ""]:
        if not source:
            continue
        candidates.extend(
            re.findall(r"""https?://[^\s<>()"']+""", source, flags=re.IGNORECASE)
        )

    if not candidates:
        return ""

    preferred_domains = [
        "teams.microsoft.com",
        "teams.live.com",
        "meet.google.com",
        "zoom.us",
        "webex.com",
    ]

    for domain in preferred_domains:
        for url in candidates:
            if domain in url.lower():
                return url.rstrip('.,;')

    return candidates[0].rstrip('.,;')


def outlook_ignore_personal_prefix_imports_enabled() -> bool:
    """Evita reimportar na Agenda os eventos que o prprio Assistente criou na agenda pessoal.

    Sem esta trava, uma tarefa local enviada para o Outlook como "[Jackeline] ..."
    volta na prxima sincronizao como um compromisso Outlook duplicado.
    """
    value = normalize_text(os.getenv("OUTLOOK_IGNORE_PERSONAL_PREFIX_IMPORTS", "true")).lower()
    return value not in {"0", "false", "no", "nao", "no", "off"}


def outlook_subject_prefix_clean(subject: str) -> str:
    prefix = outlook_personal_subject_prefix()
    clean = normalize_text(subject)
    if prefix and clean.lower().startswith(prefix.lower()):
        return clean[len(prefix):].strip(" -:\t") or clean
    return clean


def outlook_subject_has_personal_prefix(subject: str) -> bool:
    prefix = outlook_personal_subject_prefix()
    return bool(prefix and normalize_text(subject).lower().startswith(prefix.lower()))


def outlook_attendee_tokens(value: str) -> list[str]:
    raw = normalize_text(value)
    if not raw:
        return []
    parts = re.split(r"[;,\n]+", raw)
    return [normalize_text(x).lower() for x in parts if normalize_text(x)]


def classify_outlook_calendar_item(
    subject: str,
    required: str,
    optional: str,
    organizer: str,
    location: str,
    body: str,
    teams_link: str,
    folder_name: str,
    status_text: str,
) -> dict[str, str]:
    """Classificao V2.9 para eventos do Outlook.

    Regras centrais:
    - eventos gerados pelo prprio Assistente com o prefixo pessoal so tarefas/itens locais e,
      por padro, nem voltam para a Agenda para evitar duplicidade;
    - Teams/link/participantes/palavras de reunio continuam como Reunio;
    - lembretes/aes pessoais viram Tarefa;
    - demais blocos de calendrio viram Compromisso.
    """
    subj = normalize_text(subject)
    subj_clean = outlook_subject_prefix_clean(subj)
    subj_l = subj_clean.lower()
    location_l = normalize_text(location).lower()
    body_l = normalize_text(body).lower()
    folder_clean = normalize_text(folder_name) or "Calendrio"

    attendee_blob = " ".join(outlook_attendee_tokens(required) + outlook_attendee_tokens(optional))
    organizer_l = normalize_text(organizer).lower()
    self_markers = {
        "jackeline.brito@gtf.com.br",
        "jackeline ribeiro brito",
        "jackeline.brito",
        "jackeline",
    }
    external_attendees = [x for x in outlook_attendee_tokens(required + ";" + optional) if x and x not in self_markers and x != organizer_l]
    has_multiple_people = len(external_attendees) > 0 or ";" in required or ";" in optional or "," in required or "," in optional
    has_online_meeting = bool(teams_link) or any(x in (location_l + " " + body_l) for x in ["teams.microsoft", "microsoft teams", "zoom.us", "meet.google", "webex.com"])
    has_personal_prefix = outlook_subject_has_personal_prefix(subj)

    meeting_words = [
        "reuni", "daily", "comit", "comite", "alinhamento", "kickoff", "workshop", "agenda quinzenal",
        "governanca", "governana", "checkpoint", "status report", "call", "comercial", "credito", "crdito",
    ]
    task_words = [
        "tarefa", "acao", "ao", "pendencia", "pendncia", "validar", "revisar", "preparar", "enviar",
        "cobrar", "acompanhar", "responder", "ler e-mail", "ler email", "otimizar", "ajustar", "fazer",
        "corrigir", "atualizar", "conferir", "documentar", "publicar",
    ]

    if has_personal_prefix:
        return {
            "tipo": "Tarefa",
            "status": "Planejada" if status_text == "Agendada" else status_text,
            "projeto": folder_clean,
            "descricao": "Tarefa pessoal sincronizada com a agenda do Outlook.",
            "titulo": subj_clean,
            "classificacao_outlook": "tarefa_pessoal_prefixo",
        }

    if any(w in subj_l for w in task_words) and not has_online_meeting and not has_multiple_people:
        return {
            "tipo": "Tarefa",
            "status": "Planejada" if status_text == "Agendada" else status_text,
            "projeto": folder_clean,
            "descricao": normalize_text(location) or "Tarefa pessoal importada do calendrio do Outlook.",
            "titulo": subj_clean,
            "classificacao_outlook": "tarefa_pessoal",
        }

    if has_online_meeting or has_multiple_people or any(w in subj_l for w in meeting_words):
        descricao = "Reunio do Microsoft Teams" if has_online_meeting else (normalize_text(location) or "Reunio importada do Outlook")
        return {
            "tipo": "Reunio",
            "status": status_text or "Agendada",
            "projeto": normalize_text(location) or folder_clean,
            "descricao": descricao,
            "titulo": subj_clean,
            "classificacao_outlook": "reunião",
        }

    return {
        "tipo": "Compromisso",
        "status": status_text or "Agendado",
        "projeto": normalize_text(location) or folder_clean,
        "descricao": normalize_text(location) or "Compromisso importado do calendrio do Outlook.",
        "titulo": subj_clean,
        "classificacao_outlook": "compromisso",
    }


def cleanup_outlook_personal_prefix_imports(data: Optional[str] = None, inicio: Optional[str] = None, fim: Optional[str] = None) -> int:
    """Remove cards Outlook duplicados gerados por eventos pessoais prefixados com [Jackeline].

    V2.9.1: esta limpeza passou a rodar tambm quando a Agenda  consultada.
    Assim, itens antigos j gravados no banco como `tipo = Reunio` somem mesmo quando
    o Outlook local est indisponvel no Render. A condio  propositalmente restrita:
    s remove registros que vieram do Outlook ou que tm `outlook_entry_id` preenchido.
    """
    if not outlook_ignore_personal_prefix_imports_enabled():
        return 0
    prefix = outlook_personal_subject_prefix()
    if not prefix:
        return 0
    period_where: list[str] = []
    params: list[Any] = []
    if data:
        period_where.append("data = ?")
        params.append(db_date_value(data))
    else:
        if inicio:
            period_where.append("data >= ?")
            params.append(db_date_value(inicio))
        if fim:
            period_where.append("data <= ?")
            params.append(db_date_value(fim))
    period_sql = " AND ".join(period_where) if period_where else "1=1"
    sql = f"""
        DELETE FROM atividades
        WHERE {period_sql}
          AND (
                LOWER(COALESCE(fonte, '')) = 'outlook'
                OR COALESCE(outlook_entry_id, '') <> ''
              )
          AND LOWER(COALESCE(titulo, '')) LIKE ?
    """
    params.append(prefix.lower() + "%")
    with get_conn() as conn:
        cursor = conn.execute(sql, tuple(params))
        try:
            return int(cursor.rowcount or 0)
        except Exception:
            return 0


def cleanup_outlook_personal_prefix_imports_safe(data: Optional[str] = None, inicio: Optional[str] = None, fim: Optional[str] = None) -> int:
    """Executa a limpeza sem derrubar a tela caso o banco esteja temporariamente indisponvel."""
    try:
        return cleanup_outlook_personal_prefix_imports(data=data, inicio=inicio, fim=fim)
    except Exception:
        return 0


def build_outlook_meeting(item: Any, folder_name: str, start_date: date, end_date: date) -> Optional[dict[str, Any]]:
    subject = normalize_text(safe_attr(item, "Subject"))
    if not subject:
        return None

    should_include, status_text = outlook_item_status(item)
    if not should_include:
        return None

    inside_period, _reason = outlook_item_overlaps_period(item, start_date, end_date)
    if not inside_period:
        return None

    start_dt = safe_attr(item, "Start")
    end_dt = safe_attr(item, "End")
    data_ini, hora_ini = format_outlook_datetime(start_dt)
    _, hora_fim = format_outlook_datetime(end_dt)
    if not data_ini:
        return None

    required = normalize_text(safe_attr(item, "RequiredAttendees"))
    optional = normalize_text(safe_attr(item, "OptionalAttendees"))
    organizer = normalize_text(safe_attr(item, "Organizer"))
    pessoas = "; ".join([x for x in [organizer, required, optional] if x])
    location = normalize_text(safe_attr(item, "Location"))
    body = normalize_text(safe_attr(item, "Body"))
    teams_link = extract_meeting_link(location, body)

    # V2.9: eventos criados pelo prprio Assistente na agenda pessoal usam prefixo
    # [Jackeline]. Por padro eles so ignorados na importao para no voltarem
    # como cards duplicados do Outlook.
    if outlook_subject_has_personal_prefix(subject) and outlook_ignore_personal_prefix_imports_enabled():
        return None

    classification = classify_outlook_calendar_item(
        subject=subject,
        required=required,
        optional=optional,
        organizer=organizer,
        location=location,
        body=body,
        teams_link=teams_link,
        folder_name=folder_name,
        status_text=status_text,
    )
    subject = classification["titulo"]
    descricao = classification["descricao"]

    raw_entry_id = normalize_text(safe_attr(item, "EntryID"))
    global_id = normalize_text(safe_attr(item, "GlobalAppointmentID")) or normalize_text(safe_attr(item, "GlobalObjectID"))
    is_recurring = bool(safe_attr(item, "IsRecurring", False))

    # Ponto crtico da v14.29.2:
    # Em alguns perfis Outlook, ocorrncias recorrentes podem compartilhar EntryID
    # ou GlobalAppointmentID. Se usarmos s o ID mestre, uma ocorrncia sobrescreve
    # outra no Supabase. Por isso, para recorrentes, a chave inclui data/hora.
    base_id = global_id or raw_entry_id or f"{subject}-{folder_name}"
    if is_recurring:
        outlook_key = "|".join([base_id, data_ini, hora_ini, subject])[:240]
    else:
        outlook_key = (raw_entry_id or global_id or "|".join([data_ini, hora_ini, subject]))[:240]

    unique_id = outlook_key[:48]
    return {
        "id": f"outlook-{unique_id}",
        "data": data_ini,
        "hora_inicio": hora_ini,
        "hora_fim": hora_fim,
        "titulo": subject,
        "tipo": classification["tipo"],
        "status": classification["status"],
        "prioridade": "Média",
        "projeto": classification["projeto"],
        "pessoas": pessoas,
        "descricao": descricao,
        "descricao_destacada": descricao,
        "proximo_passo": "",
        "teams_link": teams_link,
        "objetivo": "",
        "pauta": "",
        "fonte": "Outlook",
        "somente_leitura": True,
        "outlook_entry_id": outlook_key,
        "recorrente": is_recurring,
        "frequencia_recorrencia": "Outlook" if is_recurring else "",
        "classificacao_outlook": classification.get("classificacao_outlook", ""),
        "atraso_dias": 0,
    }


def outlook_concluidas_ids() -> set[str]:
    init_db()
    with get_conn() as conn:
        rows = conn.execute("SELECT entry_id FROM outlook_concluidas").fetchall()
    return {normalize_text(row["entry_id"]) for row in rows if normalize_text(row["entry_id"])}


def agenda_excluidas_ids() -> set[str]:
    init_db()
    with get_conn() as conn:
        rows = conn.execute("SELECT entry_id FROM agenda_excluidas").fetchall()
    return {normalize_text(row["entry_id"]) for row in rows if normalize_text(row["entry_id"])}


def iter_outlook_items_for_period(folder: Any, restriction: str, start_date: date, end_date: date) -> list[Any]:
    """Retorna itens do calendrio combinando Restrict e fallback bruto.

    O Restrict  rpido, mas em alguns Outlook corporativos falha com ocorrncias
    recorrentes ou calendrios compartilhados. O fallback bruto varre os itens do
    calendrio e usa outlook_item_overlaps_period() para capturar o que o Restrict
    deixou passar.
    """
    results: list[Any] = []
    seen: set[str] = set()

    def item_key(item: Any) -> str:
        try:
            entry = normalize_text(safe_attr(item, "EntryID"))
            start = str(safe_attr(item, "Start"))
            subject = normalize_text(safe_attr(item, "Subject"))
            return "|".join([entry, start, subject])
        except Exception:
            return str(id(item))

    try:
        items = folder.Items
        items.IncludeRecurrences = True
        items.Sort("[Start]")
        restricted_items = items.Restrict(restriction)
        for item in restricted_items:
            key = item_key(item)
            if key not in seen:
                seen.add(key)
                results.append(item)
    except Exception:
        pass

    if outlook_sync_bruteforce_enabled():
        try:
            raw_items = folder.Items
            raw_items.IncludeRecurrences = True
            raw_items.Sort("[Start]")
            max_items = outlook_sync_max_items_per_calendar()
            count = 0
            for item in raw_items:
                count += 1
                if count > max_items:
                    break
                try:
                    inside, _reason = outlook_item_overlaps_period(item, start_date, end_date)
                    if not inside:
                        continue
                    key = item_key(item)
                    if key not in seen:
                        seen.add(key)
                        results.append(item)
                except Exception:
                    continue
        except Exception:
            pass

    return results


def buscar_reunioes_outlook(
    data: Optional[str] = None,
    inicio: Optional[str] = None,
    fim: Optional[str] = None,
    diagnostico: bool = False,
    force_live: bool = False,
) -> tuple[list[dict[str, Any]], str] | tuple[list[dict[str, Any]], str, dict[str, Any]]:
    start_date, end_date = period_bounds(data, inicio, fim)
    if not OUTLOOK_INTEGRATION_READY or (not force_live and not outlook_live_enabled()):
        msg = "Outlook: leitura direta desativada. Integração suspensa para adequação de privacidade."
        debug = {"periodo": {"inicio": start_date.isoformat(), "fim": end_date.isoformat()}, "pastas": [], "erros": [], "observacao": msg}
        return ([], msg, debug) if diagnostico else ([], msg)
    participacoes_outlook = outlook_participacao_map()
    debug: dict[str, Any] = {
        "periodo": {"inicio": start_date.isoformat(), "fim": end_date.isoformat()},
        "pastas": [],
        "erros": [],
        "observacao": "V2.9.2: busca somente o calendrio principal do usurio por padro, evitando duplicidade vinda de calendrios compartilhados, grupos e subcalendrios.",
    }

    try:
        import pythoncom  # type: ignore
        import win32com.client  # type: ignore
    except Exception as exc:
        msg = "Outlook: integrao indisponvel. Instale o pacote pywin32 e execute no Windows com Outlook configurado."
        debug["erros"].append(str(exc))
        return ([], msg, debug) if diagnostico else ([], msg)

    meetings: list[dict[str, Any]] = []
    seen: set[str] = set()
    hidden_entry_ids = outlook_concluidas_ids() | agenda_excluidas_ids()
    try:
        pythoncom.CoInitialize()
        namespace = win32com.client.Dispatch("Outlook.Application").GetNamespace("MAPI")
        folders = iter_outlook_calendar_folders(namespace)
        if not folders:
            msg = "Outlook: nenhum calendrio acessvel foi encontrado no perfil atual."
            return ([], msg, debug) if diagnostico else ([], msg)

        restriction = build_outlook_restriction(start_date, end_date)
        debug["restriction"] = restriction

        for folder in folders:
            folder_name = normalize_outlook_folder_name(folder) or "Calendrio"
            folder_display = outlook_folder_display_name(folder)
            if outlook_sync_verbose_enabled():
                print(f"Outlook/Teams: lendo calendrio {len(debug['pastas']) + 1}/{len(folders)} - {folder_display}", flush=True)
            folder_debug = {"nome": folder_name, "caminho": folder_display, "lidos": 0, "incluidos": 0, "ignorados": 0, "fora_do_periodo": 0, "cancelados": 0, "erro": ""}
            debug["pastas"].append(folder_debug)
            try:
                restricted_items = iter_outlook_items_for_period(folder, restriction, start_date, end_date)
                for item in restricted_items:
                    folder_debug["lidos"] += 1
                    meeting = build_outlook_meeting(item, folder_name, start_date, end_date)
                    if not meeting:
                        folder_debug["ignorados"] += 1
                        inside_period, reason = outlook_item_overlaps_period(item, start_date, end_date)
                        should_include, _status_text = outlook_item_status(item)
                        if reason == "fora_do_periodo":
                            folder_debug["fora_do_periodo"] += 1
                        if not should_include:
                            folder_debug["cancelados"] += 1
                        if diagnostico:
                            try:
                                exemplos = folder_debug.setdefault("exemplos_ignorados", [])
                                if len(exemplos) < 8:
                                    exemplos.append({
                                        "motivo": "cancelado" if not should_include else reason,
                                        "assunto": normalize_text(safe_attr(item, "Subject")),
                                        "inicio": str(safe_attr(item, "Start")),
                                        "fim": str(safe_attr(item, "End")),
                                        "inicio_convertido": str(outlook_to_datetime(safe_attr(item, "Start"))),
                                        "fim_convertido": str(outlook_to_datetime(safe_attr(item, "End"))),
                                        "response_status": int(safe_attr(item, "ResponseStatus", 0) or 0),
                                        "meeting_status": int(safe_attr(item, "MeetingStatus", 0) or 0),
                                        "busy_status": int(safe_attr(item, "BusyStatus", 0) or 0),
                                        "is_cancelled": bool(safe_attr(item, "IsCancelled", False)),
                                    })
                            except Exception:
                                pass
                        continue
                    if outlook_hide_classified_enabled() and (meeting.get("outlook_entry_id") or "") in participacoes_outlook:
                        folder_debug["ignorados"] += 1
                        if diagnostico:
                            exemplos = folder_debug.setdefault("exemplos_ignorados", [])
                            if len(exemplos) < 8:
                                exemplos.append({
                                    "motivo": "classificada_localmente_oculta_por_configuracao",
                                    "assunto": meeting.get("titulo", ""),
                                    "inicio": meeting.get("data", ""),
                                })
                        continue
                    outlook_entry_id = normalize_text(meeting.get("outlook_entry_id"))
                    hidden_by_entry = bool(outlook_entry_id and outlook_entry_id in hidden_entry_ids)
                    hidden_by_fingerprint = False
                    try:
                        with get_conn() as _hidden_conn:
                            hidden_by_fingerprint = agenda_item_hidden_by_user(
                                _hidden_conn,
                                entry_id=outlook_entry_id,
                                titulo=meeting.get("titulo", ""),
                                data_reuniao=meeting.get("data", ""),
                                hora=meeting.get("hora_inicio", ""),
                                projeto=meeting.get("projeto", ""),
                                tipo=meeting.get("tipo", "Reunião"),
                            )
                    except Exception:
                        hidden_by_fingerprint = False
                    if hidden_by_entry or hidden_by_fingerprint:
                        folder_debug["ignorados"] += 1
                        if diagnostico:
                            exemplos = folder_debug.setdefault("exemplos_ignorados", [])
                            if len(exemplos) < 8:
                                exemplos.append({
                                    "motivo": "oculto_localmente",
                                    "assunto": meeting.get("titulo", ""),
                                    "inicio": meeting.get("data", ""),
                                    "entry_id": outlook_entry_id,
                                })
                        continue
                    dedupe_key = "|".join([
                        meeting.get("outlook_entry_id") or "",
                        meeting.get("data") or "",
                        meeting.get("hora_inicio") or "",
                        meeting.get("titulo") or "",
                    ])
                    if dedupe_key in seen:
                        continue
                    seen.add(dedupe_key)
                    meetings.append(meeting)
                    folder_debug["incluidos"] += 1
                if outlook_sync_verbose_enabled():
                    print(f"Outlook/Teams: calendrio concludo - lidas={folder_debug.get('lidos', 0)}, includas={folder_debug.get('incluidos', 0)}, ignoradas={folder_debug.get('ignorados', 0)}", flush=True)
            except Exception as folder_exc:
                folder_debug["erro"] = str(folder_exc)
                debug["erros"].append(f"{folder_name}: {folder_exc}")
                if outlook_sync_verbose_enabled():
                    print(f"Outlook/Teams: erro no calendrio {folder_name}: {folder_exc}", flush=True)
                continue

        meetings.sort(key=lambda x: f"{x.get('data', '')} {x.get('hora_inicio', '')} {x.get('titulo', '')}")
        msg = f"Outlook V2.9.3: {len(meetings)} item(ns) carregado(s) em {len(folders)} calendrio(s). Modo: {'todos' if outlook_sync_all_calendars_enabled() else 'principal'}."
        return (meetings, msg, debug) if diagnostico else (meetings, msg)
    except Exception as exc:
        msg = f"Outlook: no foi possvel carregar reunies ({exc})."
        debug["erros"].append(str(exc))
        return ([], msg, debug) if diagnostico else ([], msg)
    finally:
        try:
            pythoncom.CoUninitialize()  # type: ignore[name-defined]
        except Exception:
            pass



def meeting_to_synced_payload(meeting: dict[str, Any]) -> dict[str, Any]:
    return {
        "data": normalize_text(meeting.get("data")),
        "hora_inicio": normalize_text(meeting.get("hora_inicio")),
        "hora_fim": normalize_text(meeting.get("hora_fim")),
        "titulo": normalize_text(meeting.get("titulo")) or "Item Outlook",
        "tipo": normalize_text(meeting.get("tipo")) or "Reunio",
        "status": normalize_text(meeting.get("status")) or "Agendada",
        "prioridade": normalize_text(meeting.get("prioridade")) or "Mdia",
        "projeto": normalize_text(meeting.get("projeto")),
        "pessoas": normalize_text(meeting.get("pessoas")),
        "descricao": normalize_text(meeting.get("descricao")) or "Item importado do Outlook",
        "teams_link": normalize_text(meeting.get("teams_link")),
        "outlook_entry_id": normalize_text(meeting.get("outlook_entry_id")),
        "recorrente": 1 if meeting.get("recorrente") else 0,
        "frequencia_recorrencia": normalize_text(meeting.get("frequencia_recorrencia")) or "Outlook",
        "outlook_last_sync": now_iso(),
    }




def agenda_action_fingerprint(titulo: Any = "", data_reuniao: Any = "", hora: Any = "", projeto: Any = "", tipo: Any = "") -> str:
    fingerprints = agenda_action_fingerprints(titulo, data_reuniao, hora, projeto, tipo)
    return fingerprints[0] if fingerprints else ""


def agenda_action_fingerprints(titulo: Any = "", data_reuniao: Any = "", hora: Any = "", projeto: Any = "", tipo: Any = "") -> list[str]:
    """Gera assinaturas progressivas para bloquear cards excluídos.

    O mesmo card pode voltar do Outlook ou do banco com pequenas diferenças:
    sem hora, projeto diferente, tipo normalizado ou novo id. Por isso a exclusão
    não pode depender de uma assinatura única. A assinatura mais ampla
    titulo+data é intencional para impedir o efeito de card zumbi após refresh.
    """
    titulo_n = _ascii_norm(titulo)
    data_n = normalize_db_date(data_reuniao)
    hora_n = normalize_text(hora)[:5]
    projeto_n = _ascii_norm(projeto)
    tipo_n = _ascii_norm(tipo)
    if not titulo_n or not data_n:
        return []

    variants = [
        [titulo_n, data_n, hora_n, projeto_n, tipo_n],
        [titulo_n, data_n, hora_n, projeto_n],
        [titulo_n, data_n, hora_n, tipo_n],
        [titulo_n, data_n, projeto_n, tipo_n],
        [titulo_n, data_n, projeto_n],
        [titulo_n, data_n, tipo_n],
        [titulo_n, data_n],
    ]
    seen: set[str] = set()
    out: list[str] = []
    for parts in variants:
        key = "fp|" + "|".join([p for p in parts if p])[:230]
        if key and key not in seen:
            seen.add(key)
            out.append(key)
    return out


def remember_agenda_hidden_item(conn: Any, *, entry_id: str = "", titulo: str = "", data_reuniao: str = "", hora: str = "", projeto: str = "", tipo: str = "", motivo: str = "acao_usuario") -> None:
    entry_id = normalize_text(entry_id)
    titulo = normalize_text(titulo)
    data_reuniao = normalize_db_date(data_reuniao)
    hora = normalize_text(hora)[:5]
    projeto = normalize_text(projeto)
    tipo = normalize_text(tipo)
    if entry_id:
        remember_agenda_exclusion(conn, entry_id, titulo, data_reuniao, motivo=motivo)
    for fingerprint in agenda_action_fingerprints(titulo, data_reuniao, hora, projeto, tipo):
        remember_agenda_exclusion(conn, fingerprint, titulo, data_reuniao, motivo=motivo)


def agenda_item_hidden_by_user(conn: Any, *, entry_id: str = "", titulo: str = "", data_reuniao: str = "", hora: str = "", projeto: str = "", tipo: str = "", strict: bool = False) -> bool:
    ids: list[str] = []
    entry_id = normalize_text(entry_id)
    if entry_id:
        ids.append(entry_id)
    ids.extend(agenda_action_fingerprints(titulo, data_reuniao, hora, projeto, tipo))
    ids = list(dict.fromkeys([x for x in ids if x]))
    if not ids:
        return False
    placeholders = ", ".join(["?"] * len(ids))
    try:
        row = conn.execute(f"SELECT entry_id FROM agenda_excluidas WHERE entry_id IN ({placeholders}) LIMIT 1", tuple(ids)).fetchone()
        return bool(row)
    except Exception:
        if strict:
            raise
        return False




def filter_hidden_agenda_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Resolve as mesmas chaves de exclusao em lotes, sem cache entre requests."""
    if not items:
        return []
    try:
        keys_by_item = []
        all_keys = set()
        for item in items:
            raw_id = normalize_text(item.get("atividade_id") or item.get("id") or "")
            entry_id = normalize_text(item.get("outlook_entry_id") or item.get("entry_id") or "")
            keys = {raw_id, f"id:{raw_id}", f"atividade:{raw_id}"} if raw_id else set()
            if not (raw_id.isdigit() and not entry_id):
                if entry_id:
                    keys.add(entry_id)
                keys.update(agenda_action_fingerprints(
                    normalize_text(item.get("titulo") or item.get("title") or ""),
                    normalize_db_date(item.get("data") or item.get("data_reuniao") or item.get("date") or ""),
                    normalize_text(item.get("hora_inicio") or item.get("hora") or item.get("time") or "")[:5],
                    normalize_text(item.get("projeto") or item.get("project") or ""),
                    normalize_text(item.get("tipo") or item.get("type") or ""),
                ))
            keys_by_item.append(keys)
            all_keys.update(keys)
        candidates = sorted(all_keys)
        hidden = set()
        if candidates:
            with get_conn() as conn:
                for offset in range(0, len(candidates), 500):
                    batch = candidates[offset:offset + 500]
                    placeholders = ", ".join(["?"] * len(batch))
                    rows = conn.execute(f"SELECT entry_id FROM agenda_excluidas WHERE entry_id IN ({placeholders})", tuple(batch)).fetchall()
                    hidden.update(row["entry_id"] for row in rows)
        return [item for item, keys in zip(items, keys_by_item) if not keys.intersection(hidden)]
    except Exception:
        logging.getLogger(__name__).warning("Filtro em lote indisponivel; usando filtro legado")
        return _filter_hidden_agenda_items_legacy(items)


def _filter_hidden_agenda_items_legacy(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Remove da resposta itens ocultados pelo usuário sem esconder cards novos.

    Ajuste v2: a versão anterior usava fingerprint amplo (ex.: título + data)
    para qualquer item. Isso resolvia itens do Outlook que voltavam após
    sincronização, mas também fazia uma tarefa nova sumir após refresh quando
    ela tinha o mesmo título/data de algo já excluído.

    Regra segura:
    - atividade local gravada no banco, com id numérico e sem outlook_entry_id:
      só pode ser ocultada por id explícito;
    - item Outlook/importado, ou item sem id estável: pode usar fingerprints.
    """
    if not items:
        return []
    try:
        with get_conn() as conn:
            visible: list[dict[str, Any]] = []
            for item in items:
                try:
                    raw_id = normalize_text(item.get("atividade_id") or item.get("id") or "")
                    entry_id = normalize_text(item.get("outlook_entry_id") or item.get("entry_id") or "")
                    has_numeric_local_id = raw_id.isdigit() and not entry_id

                    hidden = False
                    if raw_id:
                        # compatibilidade com possíveis exclusões por id gravadas no futuro
                        id_candidates = [raw_id, f"id:{raw_id}", f"atividade:{raw_id}"]
                        placeholders = ", ".join(["?"] * len(id_candidates))
                        row = conn.execute(
                            f"SELECT entry_id FROM agenda_excluidas WHERE entry_id IN ({placeholders}) LIMIT 1",
                            tuple(id_candidates),
                        ).fetchone()
                        hidden = bool(row)

                    if not hidden and not has_numeric_local_id:
                        hidden = agenda_item_hidden_by_user(
                            conn,
                            entry_id=entry_id,
                            titulo=normalize_text(item.get("titulo") or item.get("title") or ""),
                            data_reuniao=normalize_db_date(item.get("data") or item.get("data_reuniao") or item.get("date") or ""),
                            hora=normalize_text(item.get("hora_inicio") or item.get("hora") or item.get("time") or "")[:5],
                            projeto=normalize_text(item.get("projeto") or item.get("project") or ""),
                            tipo=normalize_text(item.get("tipo") or item.get("type") or ""),
                        )
                except Exception:
                    hidden = False
                if not hidden:
                    visible.append(item)
            return visible
    except Exception:
        return items


def outlook_entry_excluded(conn: Any, entry_id: str) -> bool:
    entry_id = normalize_text(entry_id)
    if not entry_id:
        return False
    try:
        row = conn.execute("SELECT entry_id FROM agenda_excluidas WHERE entry_id = ?", (entry_id,)).fetchone()
        return bool(row)
    except Exception:
        return False


def remember_agenda_exclusion(conn: Any, entry_id: str, titulo: str = "", data_reuniao: str = "", motivo: str = "excluido_usuario") -> None:
    entry_id = normalize_text(entry_id)
    if not entry_id:
        return
    try:
        if using_postgres():
            conn.execute(
                """
                INSERT INTO agenda_excluidas (entry_id, excluido_em, titulo, data_reunião, motivo)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (entry_id) DO UPDATE SET
                    excluido_em = EXCLUDED.excluido_em,
                    titulo = EXCLUDED.titulo,
                    data_reunião = EXCLUDED.data_reunião,
                    motivo = EXCLUDED.motivo
                """,
                (entry_id, now_iso(), normalize_text(titulo), db_date_value(data_reuniao) if data_reuniao else None, motivo),
            )
        else:
            conn.execute(
                """
                INSERT OR REPLACE INTO agenda_excluidas (entry_id, excluido_em, titulo, data_reunião, motivo)
                VALUES (?, ?, ?, ?, ?)
                """,
                (entry_id, now_iso(), normalize_text(titulo), data_reuniao, motivo),
            )
    except Exception:
        pass




def outlook_dedupe_key_text(value: Any) -> str:
    """Normaliza texto para comparação forte sem depender de acento/caixa/pontuação."""
    raw = normalize_text(value).strip().lower()
    if not raw:
        return ""
    try:
        raw = unicodedata.normalize("NFKD", raw)
        raw = "".join(ch for ch in raw if not unicodedata.combining(ch))
    except Exception:
        pass
    raw = re.sub(r"[^a-z0-9]+", " ", raw)
    return re.sub(r"\s+", " ", raw).strip()


def outlook_minutes(value: Any) -> Optional[int]:
    text = normalize_db_time(value)
    if not text or ":" not in text:
        return None
    try:
        hh, mm = text[:5].split(":", 1)
        return int(hh) * 60 + int(mm)
    except Exception:
        return None


def outlook_times_match(a: Any, b: Any, tolerance_minutes: int = 10) -> bool:
    ma = outlook_minutes(a)
    mb = outlook_minutes(b)
    if ma is None or mb is None:
        # Se algum lado não tem hora, não podemos usar hora para impedir o casamento.
        return True
    return abs(ma - mb) <= tolerance_minutes


def outlook_is_recurring_daily_like_title(value: Any) -> bool:
    """Identifica títulos recorrentes que costumam duplicar por diferença de horário/calendário.

    Ex.: Daily Salesforce pode aparecer uma vez no calendário principal e outra
    cópia no calendário Teams/compartilhado, com diferença de 30 minutos. Para
    esses títulos, a chave de deduplicação deve aceitar tolerância maior de hora.
    """
    title = outlook_dedupe_key_text(value)
    if not title:
        return False
    tokens = (
        "daily", "daili", "standup", "stand up", "scrum",
        "reuniao diaria", "reuniao diaria", "rotina diaria",
        "checkpoint diario", "check point diario", "alinhamento diario",
    )
    return any(token in title for token in tokens)


def outlook_time_tolerance_for_title(value: Any) -> int:
    return 90 if outlook_is_recurring_daily_like_title(value) else 10


def outlook_time_bucket_for_cleanup(title: Any, hora: Any) -> str:
    mins = outlook_minutes(hora)
    if mins is None:
        return "semhora"
    if outlook_is_recurring_daily_like_title(title):
        # Agrupa por janela de 2 horas para remover cópias da mesma daily no dia.
        return "daily-window-" + str(mins // 120)
    return str(round(mins / 10) * 10)


def row_get(row: Any, key: str, default: Any = "") -> Any:
    try:
        return row[key]
    except Exception:
        try:
            return getattr(row, key)
        except Exception:
            return default


def find_existing_outlook_event_by_fingerprint(conn: Any, meeting: dict[str, Any]) -> Optional[Any]:
    """Localiza reunião já gravada para evitar duplicidade.

    A versão anterior casava apenas por data + hora exata + título literal. Isso
    falhava quando a reunião já existia criada manualmente, importada por rotina
    antiga, com acento/pontuação diferente, ou sem outlook_entry_id. Agora o
    casamento é feito em duas camadas:
      1) outlook_entry_id, quando existir;
      2) data + título normalizado + hora aproximada/opcional.
    """
    data = normalize_text(meeting.get("data"))
    hora_inicio = normalize_text(meeting.get("hora_inicio"))
    titulo = normalize_text(meeting.get("titulo"))
    outlook_id = normalize_text(meeting.get("outlook_entry_id"))
    titulo_key = outlook_dedupe_key_text(titulo)
    if not data or not titulo_key:
        return None

    # Primeiro: match direto por ID Outlook.
    if outlook_id:
        try:
            row = conn.execute("SELECT id, outlook_entry_id, fonte, status, titulo, hora_inicio FROM atividades WHERE outlook_entry_id = ? LIMIT 1", (outlook_id,)).fetchone()
            if row:
                return row
        except Exception:
            pass

    # Segundo: match robusto por data + título normalizado + hora aproximada.
    try:
        rows = conn.execute(
            """
            SELECT id, titulo, data, hora_inicio, hora_fim, tipo, status, fonte, outlook_entry_id,
                   projeto, pessoas, descricao, anotacoes, pauta, proximo_passo, teams_link
            FROM atividades
            WHERE data = ?
              AND LOWER(COALESCE(status, '')) NOT IN ('excluído', 'excluido', 'deletado')
            ORDER BY id ASC
            """,
            (db_date_value(data),),
        ).fetchall()
    except Exception:
        return None

    best = None
    best_score = -1
    for row in rows:
        row_title_key = outlook_dedupe_key_text(row_get(row, "titulo"))
        if not row_title_key or row_title_key != titulo_key:
            continue
        if not outlook_times_match(hora_inicio, row_get(row, "hora_inicio"), outlook_time_tolerance_for_title(titulo)):
            continue
        tipo_key = outlook_dedupe_key_text(row_get(row, "tipo"))
        fonte_key = outlook_dedupe_key_text(row_get(row, "fonte"))
        # Não restringe só a tipo reunião, porque cards antigos podem ter vindo
        # como tarefa ou tipo vazio. Mas prioriza reuniões/outlook.
        score = 10
        if tipo_key in {"reuniao", "meeting"}:
            score += 10
        if fonte_key != "outlook":
            score += 20  # preserva card manual/original em vez do duplicado novo
        if not normalize_text(row_get(row, "outlook_entry_id")):
            score += 15
        if normalize_text(row_get(row, "anotacoes")) or normalize_text(row_get(row, "pauta")) or normalize_text(row_get(row, "proximo_passo")):
            score += 30
        if best is None or score > best_score:
            best = row
            best_score = score

    if not best:
        return None

    if outlook_id:
        try:
            conn.execute(
                """
                UPDATE atividades
                   SET outlook_entry_id = CASE WHEN COALESCE(outlook_entry_id, '') = '' THEN ? ELSE outlook_entry_id END,
                       outlook_last_sync = ?,
                       fonte = CASE WHEN COALESCE(fonte, '') = '' OR LOWER(fonte) = 'local' THEN 'Outlook' ELSE fonte END,
                       atualizado_em = ?
                 WHERE id = ?
                """,
                (outlook_id, normalize_text(meeting.get("outlook_last_sync")) or now_iso(), now_iso(), row_get(best, "id")),
            )
        except Exception:
            pass
    return best


def update_synced_outlook_meeting_existing_id(conn: Any, existing_id: Any, meeting: dict[str, Any]) -> str:
    """Atualiza uma reunião já existente encontrada por fingerprint.

    Este ponto é crítico: quando o card antigo ainda não tinha outlook_entry_id,
    não podemos chamar o upsert por outlook_entry_id novo, porque isso cria uma
    segunda linha. Atualizamos a linha existente e apenas vinculamos o ID Outlook.
    """
    try:
        keep_id = int(existing_id or 0)
    except Exception:
        keep_id = 0
    if not keep_id:
        return "ignored"
    payload = meeting_to_synced_payload(meeting)
    if not payload.get("data"):
        return "ignored"
    conn.execute(
        """
        UPDATE atividades
           SET data = ?,
               hora_inicio = CASE WHEN COALESCE(hora_inicio, '') = '' THEN ? ELSE hora_inicio END,
               hora_fim = CASE WHEN COALESCE(hora_fim, '') = '' THEN ? ELSE hora_fim END,
               titulo = CASE WHEN COALESCE(titulo, '') = '' THEN ? ELSE titulo END,
               tipo = CASE WHEN COALESCE(tipo, '') = '' THEN ? ELSE tipo END,
               status = CASE WHEN COALESCE(status, '') IN ('', 'Planejada', 'Agendada', 'Em andamento') THEN ? ELSE status END,
               prioridade = CASE WHEN COALESCE(prioridade, '') = '' THEN ? ELSE prioridade END,
               projeto = CASE WHEN COALESCE(projeto, '') = '' OR LOWER(COALESCE(projeto, '')) LIKE '%não informado%' OR LOWER(COALESCE(projeto, '')) LIKE '%nao informado%' THEN ? ELSE projeto END,
               pessoas = CASE WHEN COALESCE(pessoas, '') = '' THEN ? ELSE pessoas END,
               descricao = CASE WHEN COALESCE(descricao, '') = '' OR LOWER(COALESCE(descricao, '')) LIKE '%importado pelo sincronizador%' THEN ? ELSE descricao END,
               teams_link = CASE WHEN COALESCE(teams_link, '') = '' THEN ? ELSE teams_link END,
               fonte = 'Outlook',
               outlook_entry_id = CASE WHEN COALESCE(outlook_entry_id, '') = '' THEN ? ELSE outlook_entry_id END,
               outlook_last_sync = ?,
               recorrente = ?,
               frequencia_recorrencia = CASE WHEN COALESCE(frequencia_recorrencia, '') = '' THEN ? ELSE frequencia_recorrencia END,
               atualizado_em = ?
         WHERE id = ?
        """,
        (
            db_date_value(payload["data"]),
            db_time_value(payload["hora_inicio"]),
            db_time_value(payload["hora_fim"]),
            payload["titulo"],
            payload["tipo"],
            payload["status"],
            payload["prioridade"],
            payload["projeto"],
            payload["pessoas"],
            payload["descricao"],
            payload["teams_link"],
            payload["outlook_entry_id"],
            payload["outlook_last_sync"],
            payload["recorrente"],
            payload["frequencia_recorrencia"],
            payload["outlook_last_sync"],
            keep_id,
        ),
    )
    return "updated"


def cleanup_outlook_duplicate_rows(conn: Any, inicio: str = "", fim: str = "") -> int:
    """Remove duplicados criados pela sincronização local preservando o card original.

    Mantém o registro mais valioso do grupo (anotações/pauta/proximo passo/manual)
    e remove apenas duplicatas de fonte Outlook. Também transfere o outlook_entry_id
    para o card mantido quando necessário.
    """
    params: list[Any] = []
    where = "WHERE LOWER(COALESCE(status, '')) NOT IN ('excluído', 'excluido', 'deletado')"
    if inicio and fim:
        where += " AND data >= ? AND data <= ?"
        params.extend([db_date_value(inicio), db_date_value(fim)])
    elif inicio:
        where += " AND data >= ?"
        params.append(db_date_value(inicio))
    elif fim:
        where += " AND data <= ?"
        params.append(db_date_value(fim))
    try:
        rows = conn.execute(
            f"""
            SELECT id, titulo, data, hora_inicio, tipo, status, fonte, outlook_entry_id,
                   projeto, pessoas, descricao, anotacoes, pauta, proximo_passo, teams_link,
                   criado_em, atualizado_em
            FROM atividades
            {where}
            ORDER BY data ASC, hora_inicio ASC, id ASC
            """,
            tuple(params),
        ).fetchall()
    except Exception:
        return 0

    groups: dict[str, list[Any]] = {}
    for row in rows:
        title_key = outlook_dedupe_key_text(row_get(row, "titulo"))
        data_key = normalize_db_date(row_get(row, "data"))[:10]
        if not title_key or not data_key:
            continue
        fonte_key = outlook_dedupe_key_text(row_get(row, "fonte"))
        tipo_key = outlook_dedupe_key_text(row_get(row, "tipo"))
        outlook_like = bool(normalize_text(row_get(row, "outlook_entry_id"))) or fonte_key in {"outlook", "teams", "microsoft outlook", "microsoft teams"} or "reuniao" in tipo_key or "meeting" in tipo_key
        if not outlook_like:
            continue
        # V3913: para itens Outlook/Teams, duplicidade real deve ser por data + titulo.
        # O mesmo compromisso pode chegar por calendarios diferentes com outro entry_id,
        # mesma hora, ou deslocado 30 min. Hora/projeto nao entram mais na chave de limpeza.
        key = "outlook-title-date|" + "|".join([data_key, title_key])
        groups.setdefault(key, []).append(row)

    removed = 0
    for group_rows in groups.values():
        if len(group_rows) <= 1:
            continue

        def score(row: Any) -> int:
            fonte = outlook_dedupe_key_text(row_get(row, "fonte"))
            s = 0
            # Preserva conteúdo humano acima de qualquer importação Outlook.
            if normalize_text(row_get(row, "anotacoes")):
                s += 500
            if normalize_text(row_get(row, "pauta")):
                s += 400
            if normalize_text(row_get(row, "proximo_passo")):
                s += 300
            if fonte != "outlook":
                s += 120
            if normalize_text(row_get(row, "descricao")) and "importad" not in outlook_dedupe_key_text(row_get(row, "descricao")):
                s += 30
            if normalize_text(row_get(row, "teams_link")):
                s += 20
            # Em empate, preserva o mais antigo.
            try:
                s += max(0, 1000000 - int(row_get(row, "id", 0))) // 100000
            except Exception:
                pass
            return s

        keep = max(group_rows, key=score)
        keep_id = int(row_get(keep, "id"))
        outlook_ids = [normalize_text(row_get(r, "outlook_entry_id")) for r in group_rows if normalize_text(row_get(r, "outlook_entry_id"))]
        chosen_outlook_id = normalize_text(row_get(keep, "outlook_entry_id")) or (outlook_ids[0] if outlook_ids else "")
        if chosen_outlook_id and not normalize_text(row_get(keep, "outlook_entry_id")):
            try:
                conn.execute("UPDATE atividades SET outlook_entry_id = ?, outlook_last_sync = ?, fonte = 'Outlook', atualizado_em = ? WHERE id = ?", (chosen_outlook_id, now_iso(), now_iso(), keep_id))
            except Exception:
                pass

        for row in group_rows:
            row_id = int(row_get(row, "id"))
            if row_id == keep_id:
                continue
            has_user_content = bool(normalize_text(row_get(row, "anotacoes")) or normalize_text(row_get(row, "pauta")) or normalize_text(row_get(row, "proximo_passo")))
            # Remove duplicatas Outlook/Teams e cópias sem conteúdo humano.
            # Se houver conteúdo humano nos dois, preserva para evitar perda de anotação.
            if not has_user_content:
                try:
                    conn.execute("DELETE FROM atividades WHERE id = ?", (row_id,))
                    removed += 1
                except Exception:
                    pass
    return removed

def upsert_synced_outlook_meeting(conn: Any, meeting: dict[str, Any]) -> str:
    payload = meeting_to_synced_payload(meeting)
    if not payload["outlook_entry_id"]:
        payload["outlook_entry_id"] = "|".join([
            payload["data"], payload["hora_inicio"], payload["titulo"]
        ])[:240]
    if not payload["data"]:
        return "ignored"
    if agenda_item_hidden_by_user(conn, entry_id=payload["outlook_entry_id"], titulo=payload["titulo"], data_reuniao=payload["data"], hora=payload["hora_inicio"], projeto=payload["projeto"], tipo=payload["tipo"]):
        return "ignored"
    parse_date(payload["data"])
    if using_postgres():
        conn.execute(
            """
            INSERT INTO atividades (
                data, hora_inicio, hora_fim, titulo, tipo, status, prioridade,
                projeto, pessoas, outlook_emails, descricao, objetivo, pauta,
                decisao_esperada, checklist, proximo_passo, teams_link,
                fonte, outlook_entry_id, outlook_last_sync,
                recorrente, frequencia_recorrencia, ocorrencias_recorrencia,
                criado_em, atualizado_em
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (outlook_entry_id) WHERE outlook_entry_id IS NOT NULL AND outlook_entry_id <> ''
            DO UPDATE SET
                data = EXCLUDED.data,
                hora_inicio = EXCLUDED.hora_inicio,
                hora_fim = EXCLUDED.hora_fim,
                titulo = EXCLUDED.titulo,
                tipo = EXCLUDED.tipo,
                status = CASE WHEN atividades.status IN ('Concluda', 'Concluida', 'Concluída', 'Cancelada', 'Arquivada') THEN atividades.status ELSE EXCLUDED.status END,
                prioridade = EXCLUDED.prioridade,
                projeto = EXCLUDED.projeto,
                pessoas = EXCLUDED.pessoas,
                descricao = EXCLUDED.descricao,
                teams_link = EXCLUDED.teams_link,
                fonte = EXCLUDED.fonte,
                outlook_last_sync = EXCLUDED.outlook_last_sync,
                recorrente = EXCLUDED.recorrente,
                frequencia_recorrencia = EXCLUDED.frequencia_recorrencia,
                atualizado_em = EXCLUDED.atualizado_em
            """,
            (
                db_date_value(payload["data"]), db_time_value(payload["hora_inicio"]), db_time_value(payload["hora_fim"]),
                payload["titulo"], payload["tipo"], payload["status"], payload["prioridade"],
                payload["projeto"], payload["pessoas"], "", payload["descricao"], "", "", "", "", "",
                payload["teams_link"], "Outlook", payload["outlook_entry_id"], payload["outlook_last_sync"],
                payload["recorrente"], payload["frequencia_recorrencia"], 1, payload["outlook_last_sync"], payload["outlook_last_sync"],
            ),
        )
        return "upserted"

    # SQLite: fazer upsert manual para manter compatibilidade local.
    existing = conn.execute("SELECT id FROM atividades WHERE outlook_entry_id = ?", (payload["outlook_entry_id"],)).fetchone()
    if existing:
        conn.execute(
            """
            UPDATE atividades SET data = ?, hora_inicio = ?, hora_fim = ?, titulo = ?, tipo = ?, status = CASE WHEN status IN ('Concluda', 'Concluida', 'Concluída', 'Cancelada', 'Arquivada') THEN status ELSE ? END,
                prioridade = ?, projeto = ?, pessoas = ?, descricao = ?, teams_link = ?, fonte = ?,
                outlook_last_sync = ?, recorrente = ?, frequencia_recorrencia = ?, atualizado_em = ?
            WHERE outlook_entry_id = ?
            """,
            (
                payload["data"], payload["hora_inicio"], payload["hora_fim"], payload["titulo"], payload["tipo"], payload["status"],
                payload["prioridade"], payload["projeto"], payload["pessoas"], payload["descricao"], payload["teams_link"], "Outlook",
                payload["outlook_last_sync"], payload["recorrente"], payload["frequencia_recorrencia"], payload["outlook_last_sync"], payload["outlook_entry_id"],
            ),
        )
        return "updated"
    conn.execute(
        """
        INSERT INTO atividades (
            data, hora_inicio, hora_fim, titulo, tipo, status, prioridade, projeto, pessoas,
            outlook_emails, descricao, objetivo, pauta, decisao_esperada, checklist, proximo_passo,
            teams_link, fonte, outlook_entry_id, outlook_last_sync, recorrente, frequencia_recorrencia,
            ocorrencias_recorrencia, criado_em, atualizado_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload["data"], payload["hora_inicio"], payload["hora_fim"], payload["titulo"], payload["tipo"], payload["status"],
            payload["prioridade"], payload["projeto"], payload["pessoas"], "", payload["descricao"], "", "", "", "", "",
            payload["teams_link"], "Outlook", payload["outlook_entry_id"], payload["outlook_last_sync"], payload["recorrente"],
            payload["frequencia_recorrencia"], 1, payload["outlook_last_sync"], payload["outlook_last_sync"],
        ),
    )
    return "inserted"





def outlook_required_user_matches(meeting: dict[str, Any], required_user: str) -> bool:
    required = normalize_text(required_user).lower() or "jackeline.brito@gtf.com.br"
    target_name = "jackeline ribeiro brito"

    participant_keys = {
        "outlook_emails",
        "emails",
        "email",
        "organizer_email",
        "organizador_email",
        "required_attendees",
        "optional_attendees",
        "attendees",
        "participantes",
        "pessoas",
        "organizer",
        "organizador",
        "responsavel",
        "owner_email",
        "conta_email",
        "account_email",
    }
    ignored_context_keys = {
        "calendar",
        "calendario",
        "calendar_name",
        "calendar_path",
        "folder",
        "folder_path",
        "pasta",
        "pasta_calendario",
        "store",
        "store_id",
        "source_calendar",
        "origem_calendario",
    }

    def flatten(value: Any) -> str:
        if value is None:
            return ""
        if isinstance(value, dict):
            return " ".join(flatten(v) for v in value.values())
        if isinstance(value, (list, tuple, set)):
            return " ".join(flatten(v) for v in value)
        return str(value)

    parts: list[str] = []
    for key, value in meeting.items():
        key_norm = normalize_text(key).lower()
        if key_norm in ignored_context_keys:
            continue
        if key_norm in participant_keys or "email" in key_norm or "attendee" in key_norm or "organizer" in key_norm or "particip" in key_norm or "pessoa" in key_norm:
            parts.append(flatten(value))

    blob = " ".join(parts).lower()
    return required in blob or target_name in blob




def cleanup_outlook_meetings_without_required_user(data: Optional[str], inicio: Optional[str], fim: Optional[str], required_user: str) -> int:
    """Remove reunies Outlook/Teams j gravadas que no pertencem  Jackeline.

    Compatvel com SQLite/PostgreSQL: todos os LIKE usam parmetros para evitar
    conflito de percentuais literais no psycopg2.
    """
    required = normalize_text(required_user).lower() or "jackeline.brito@gtf.com.br"
    target_name = "jackeline ribeiro brito"

    period_where: list[str] = []
    params: list[Any] = []
    if data:
        period_where.append("data = ?")
        params.append(db_date_value(data))
    else:
        if inicio:
            period_where.append("data >= ?")
            params.append(db_date_value(inicio))
        if fim:
            period_where.append("data <= ?")
            params.append(db_date_value(fim))
    period_sql = " AND ".join(period_where) if period_where else "1=1"

    haystack = """
        LOWER(
            COALESCE(outlook_emails, '') || ' ' ||
            COALESCE(pessoas, '') || ' ' ||
            COALESCE(anotacoes, '') || ' ' ||
            COALESCE(descricao, '')
        )
    """

    sql = f"""
        DELETE FROM atividades
        WHERE {period_sql}
          AND (
                LOWER(COALESCE(fonte, '')) LIKE ?
             OR LOWER(COALESCE(fonte, '')) LIKE ?
             OR COALESCE(outlook_entry_id, '') <> ''
          )
          AND {haystack} NOT LIKE ?
          AND {haystack} NOT LIKE ?
    """
    params.extend([
        "%outlook%",
        "%teams%",
        f"%{required}%",
        f"%{target_name}%",
    ])

    with get_conn() as conn:
        cursor = conn.execute(sql, tuple(params))
        try:
            return int(cursor.rowcount or 0)
        except Exception:
            return 0


def resolve_outlook_personal_calendar(namespace: Any) -> Any:
    """Resolve o calendrio pessoal de destino para a sincronizao V2.

    Se OUTLOOK_PERSONAL_CALENDAR_NAME estiver vazio, usa o calendrio padro do
    Outlook. Se estiver preenchido, procura por nome/caminho entre calendrios
    acessveis. Isso evita gravar sem querer em calendrio compartilhado.
    """
    target = outlook_personal_calendar_name().lower()
    try:
        default_folder = namespace.GetDefaultFolder(9)  # olFolderCalendar
    except Exception:
        default_folder = None
    if not target:
        if default_folder is None:
            raise RuntimeError("Calendrio pessoal padro no encontrado no Outlook.")
        return default_folder
    for folder in iter_outlook_calendar_folders(namespace, include_all=True):
        display = outlook_folder_display_name(folder).lower()
        name = normalize_outlook_folder_name(folder).lower()
        if target in display or target == name:
            return folder
    if default_folder is None:
        raise RuntimeError(f"Calendrio pessoal '{target}' no encontrado.")
    return default_folder


def activity_should_sync_to_personal_outlook(item: dict[str, Any]) -> bool:
    fonte = normalize_text(item.get("fonte")).lower()
    if fonte == "outlook" or normalize_text(item.get("outlook_entry_id")):
        return False
    status = normalize_text(item.get("status"))
    if status in DONE_STATUSES or status.lower() in {"cancelada", "cancelado", "arquivada"}:
        return False
    if not normalize_text(item.get("data")) or not normalize_text(item.get("titulo")):
        return False
    return True


def combine_activity_datetime(data_value: str, hora_value: str, fallback_hour: int = 9) -> datetime:
    base = parse_date(data_value)
    clean_time = normalize_text(hora_value)
    if clean_time:
        try:
            h, m = clean_time[:5].split(":", 1)
            return datetime.combine(base, time(int(h), int(m)))
        except Exception:
            pass
    return datetime.combine(base, time(fallback_hour, 0))


def outlook_personal_subject(item: dict[str, Any]) -> str:
    prefix = outlook_personal_subject_prefix()
    title = normalize_text(item.get("titulo")) or "Atividade Jackeline"
    return f"{prefix} {title}" if prefix and not title.startswith(prefix) else title


def build_personal_outlook_body(item: dict[str, Any]) -> str:
    lines = [
        "Criado/sincronizado pelo Jackeline - Assistente de Projetos.",
        "",
        f"Tipo: {normalize_text(item.get('tipo')) or 'Atividade'}",
        f"Status: {normalize_text(item.get('status')) or 'Planejada'}",
        f"Prioridade: {normalize_text(item.get('prioridade')) or 'Mdia'}",
    ]
    for label, key in [
        ("Projeto", "projeto"),
        ("Pessoas", "pessoas"),
        ("Descrio", "descricao"),
        ("Próximo passo", "proximo_passo"),
        ("Anotaes", "anotacoes"),
    ]:
        value = normalize_text(item.get(key))
        if value:
            lines.extend(["", f"{label}: {value}"])
    return "\r\n".join(lines)


def sync_activity_to_personal_outlook(namespace: Any, calendar_folder: Any, item: dict[str, Any]) -> tuple[str, str]:
    start_dt = combine_activity_datetime(item["data"], item.get("hora_inicio", ""))
    if normalize_text(item.get("hora_fim")):
        end_dt = combine_activity_datetime(item["data"], item.get("hora_fim", ""), fallback_hour=start_dt.hour)
        if end_dt <= start_dt:
            end_dt = start_dt + timedelta(minutes=outlook_personal_default_minutes())
    else:
        end_dt = start_dt + timedelta(minutes=outlook_personal_default_minutes())

    entry_id = normalize_text(item.get("personal_outlook_entry_id"))
    appointment = None
    if entry_id:
        try:
            appointment = namespace.GetItemFromID(entry_id)
        except Exception:
            appointment = None
    if appointment is None:
        appointment = calendar_folder.Items.Add(1)  # 1 = olAppointmentItem

    appointment.Subject = outlook_personal_subject(item)
    appointment.Start = start_dt
    appointment.End = end_dt
    appointment.Location = normalize_text(item.get("projeto"))
    appointment.Body = build_personal_outlook_body(item)
    appointment.BusyStatus = 2  # olBusy
    appointment.ReminderSet = True
    appointment.ReminderMinutesBeforeStart = 15
    try:
        appointment.Categories = "Jackeline"
    except Exception:
        pass
    appointment.Save()
    return normalize_text(getattr(appointment, "EntryID", "")), "updated" if entry_id else "created"


def query_activities_for_personal_outlook(inicio: str, fim: str) -> list[dict[str, Any]]:
    rows = query_rows_between_dates(inicio, fim, include_done=False)
    return [row_to_item(row) for row in rows]


def sincronizar_agenda_pessoal_outlook(inicio: str, fim: str) -> dict[str, Any]:
    init_db()
    if not outlook_personal_sync_enabled():
        return {"habilitado": False, "criadas": 0, "atualizadas": 0, "ignoradas": 0, "erros": [], "mensagem": "Sincronizao com agenda pessoal desabilitada."}
    if platform.system().lower() != "windows":
        return {"habilitado": False, "criadas": 0, "atualizadas": 0, "ignoradas": 0, "erros": ["Windows/Outlook Desktop no disponvel."], "mensagem": "Agenda pessoal: disponvel apenas no Windows com Outlook Desktop."}
    try:
        import pythoncom  # type: ignore
        import win32com.client  # type: ignore
    except Exception as exc:
        return {"habilitado": False, "criadas": 0, "atualizadas": 0, "ignoradas": 0, "erros": [str(exc)], "mensagem": "Agenda pessoal: pywin32 no disponvel."}

    parse_date(inicio)
    parse_date(fim)
    stats = {"habilitado": True, "criadas": 0, "atualizadas": 0, "ignoradas": 0, "erros": [], "mensagem": ""}
    pythoncom.CoInitialize()
    try:
        namespace = win32com.client.Dispatch("Outlook.Application").GetNamespace("MAPI")
        calendar_folder = resolve_outlook_personal_calendar(namespace)
        atividades = query_activities_for_personal_outlook(inicio, fim)
        with get_conn() as conn:
            for item in atividades:
                if not activity_should_sync_to_personal_outlook(item):
                    stats["ignoradas"] += 1
                    continue
                try:
                    entry_id, action = sync_activity_to_personal_outlook(namespace, calendar_folder, item)
                    if entry_id:
                        conn.execute(
                            "UPDATE atividades SET personal_outlook_entry_id = ?, personal_outlook_last_sync = ?, atualizado_em = ? WHERE id = ?",
                            (entry_id, now_iso(), now_iso(), int(item["id"])),
                        )
                    if action == "created":
                        stats["criadas"] += 1
                    else:
                        stats["atualizadas"] += 1
                except Exception as exc:
                    stats["erros"].append(f"{item.get('titulo', 'Atividade')}: {exc}")
        stats["mensagem"] = f"Agenda pessoal: {stats['criadas']} criada(s), {stats['atualizadas']} atualizada(s), {stats['ignoradas']} ignorada(s)."
        return stats
    except Exception as exc:
        stats["erros"].append(str(exc))
        stats["mensagem"] = f"Agenda pessoal: falha na sincronizao ({exc})."
        return stats
    finally:
        try:
            pythoncom.CoUninitialize()  # type: ignore[name-defined]
        except Exception:
            pass


def sincronizar_outlook_v2(data: Optional[str] = None, inicio: Optional[str] = None, fim: Optional[str] = None, trazer_reunioes: bool = True, sincronizar_pessoal: bool = True) -> dict[str, Any]:
    init_db()
    if data:
        data = clamp_outlook_sync_start(data)
        periodo_inicio = data
        periodo_fim = data
    else:
        inicio = clamp_outlook_sync_start(inicio)
        periodo_inicio = inicio or max(date.today() - timedelta(days=7), OUTLOOK_SYNC_MIN_DATE).isoformat()
        periodo_fim = fim or (date.today() + timedelta(days=30)).isoformat()

    resultado_importacao: dict[str, Any] = {"mensagem": "Importao de reunies no executada.", "lidas": 0, "gravadas": 0, "ignoradas": 0}
    if trazer_reunioes:
        resultado_importacao = sincronizar_reunioes_outlook_para_banco(data=data, inicio=None if data else periodo_inicio, fim=None if data else periodo_fim)

    resultado_pessoal: dict[str, Any] = {"mensagem": "Sincronizao com agenda pessoal no executada.", "criadas": 0, "atualizadas": 0, "ignoradas": 0, "erros": []}
    if sincronizar_pessoal:
        resultado_pessoal = sincronizar_agenda_pessoal_outlook(periodo_inicio, periodo_fim)

    return {
        "versao": "2.9.6",
        "periodo": {"inicio": periodo_inicio, "fim": periodo_fim, "data": data},
        "importacao_reunioes": resultado_importacao,
        "agenda_pessoal": resultado_pessoal,
        "mensagem": "Sincronizao Outlook V2.9.6 concluda.",
    }


def sincronizar_reunioes_outlook_para_banco(data: Optional[str] = None, inicio: Optional[str] = None, fim: Optional[str] = None) -> dict[str, Any]:
    init_db()
    if data:
        data = clamp_outlook_sync_start(data)
    else:
        inicio = clamp_outlook_sync_start(inicio)
    reunioes, mensagem = buscar_reunioes_outlook(data=data, inicio=inicio, fim=fim, force_live=True)
    reunioes = [m for m in reunioes if parse_date(normalize_text(m.get("data"))) >= OUTLOOK_SYNC_MIN_DATE]
    required_user = os.getenv("OUTLOOK_SYNC_REQUIRED_USER", "jackeline.brito@gtf.com.br").strip().lower()
    ignoradas_usuario = 0
    if required_user:
        antes = len(reunioes)
        reunioes = [m for m in reunioes if outlook_required_user_matches(m, required_user)]
        ignoradas_usuario = antes - len(reunioes)
    total = len(reunioes) + ignoradas_usuario
    gravadas = 0
    ignoradas = ignoradas_usuario
    with get_conn() as conn:
        for meeting in reunioes:
            result = upsert_synced_outlook_meeting(conn, meeting)
            if result == "ignored":
                ignoradas += 1
            else:
                gravadas += 1
    limpas_usuario = cleanup_outlook_meetings_without_required_user(data, inicio, fim, required_user)
    limpas_prefixo = cleanup_outlook_personal_prefix_imports(data, inicio, fim)
    return {
        "mensagem": mensagem,
        "lidas": total,
        "gravadas": gravadas,
        "ignoradas": ignoradas,
        "ignoradas_usuario": ignoradas_usuario,
        "limpas_usuario": limpas_usuario,
        "limpas_prefixo_pessoal": limpas_prefixo,
        "usuario_obrigatorio": required_user,
        "classificacao": "V2.9.6: correo global de acentuao + auto-sync tolerante + calendrio principal",
    }






def microsoft_graph_authorize_url(request: Request, state: str, verifier: str) -> str:
    if not microsoft_graph_configured():
        raise HTTPException(status_code=500, detail="Microsoft Graph não configurado no Render.")
    params = {
        "client_id": os.getenv("MICROSOFT_CLIENT_ID", ""),
        "response_type": "code",
        "redirect_uri": os.getenv("MICROSOFT_REDIRECT_URI", ""),
        "response_mode": "query",
        "scope": microsoft_graph_scopes(),
        "state": state,
        "code_challenge": base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("="),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    base = f"https://login.microsoftonline.com/{os.getenv('MICROSOFT_TENANT_ID', '').strip()}/oauth2/v2.0/authorize"
    return base + "?" + urllib.parse.urlencode(params)


def microsoft_graph_token_url() -> str:
    tenant = os.getenv("MICROSOFT_TENANT_ID", "").strip()
    return f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"


def http_post_form_json(url: str, data: dict[str, Any], timeout: int = 25) -> dict[str, Any]:
    body = urllib.parse.urlencode(data).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            error_code = json.loads(exc.read()).get("error")
        except Exception:
            error_code = None
        if error_code == "invalid_grant":
            raise HTTPException(status_code=401, detail="Autorizacao Microsoft expirada. Reconecte a conta.")
        raise HTTPException(status_code=502, detail="Falha na autenticacao Microsoft. Confira credenciais e consentimento.")


def http_get_graph_json(url: str, token: str, timeout: int = 30) -> dict[str, Any]:
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
        "Prefer": f'outlook.timezone="{microsoft_graph_timezone()}"',
    }
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise HTTPException(status_code=401, detail="Microsoft Graph sem autorizacao valida.")
        raise HTTPException(status_code=502, detail="Falha na consulta Microsoft Graph.")


def graph_token_expires_at(seconds: Any) -> str:
    try:
        sec = int(seconds or 3600)
    except Exception:
        sec = 3600
    # margem de segurança de 2 minutos
    return (datetime.utcnow() + timedelta(seconds=max(60, sec - 120))).isoformat()


def save_graph_tokens(token_payload: dict[str, Any], usuario_email: str = "", *, allow_existing_refresh: bool = False) -> None:
    if not graph_email_matches(usuario_email):
        raise HTTPException(status_code=403, detail="Conta Microsoft diferente da conta autorizada.")
    init_db()
    now = now_iso()
    access_token = normalize_text(token_payload.get("access_token"))
    refresh_token = normalize_text(token_payload.get("refresh_token"))
    token_type = normalize_text(token_payload.get("token_type"))
    scope = normalize_text(token_payload.get("scope"))
    expires_at = graph_token_expires_at(token_payload.get("expires_in"))
    if not access_token:
        raise HTTPException(status_code=502, detail="Microsoft não retornou access_token.")
    with get_conn() as conn:
        existing = conn.execute("SELECT refresh_token, usuario_email FROM outlook_graph_tokens WHERE id = 1").fetchone()
        if allow_existing_refresh and not refresh_token and existing and graph_email_matches(dict(existing).get("usuario_email") or ""):
            refresh_token = normalize_text(dict(existing).get("refresh_token"))
        if using_postgres():
            conn.execute(
                """
                INSERT INTO outlook_graph_tokens (id, access_token, refresh_token, expires_at, scope, token_type, usuario_email, criado_em, atualizado_em)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET
                    access_token = EXCLUDED.access_token,
                    refresh_token = EXCLUDED.refresh_token,
                    expires_at = EXCLUDED.expires_at,
                    scope = EXCLUDED.scope,
                    token_type = EXCLUDED.token_type,
                    usuario_email = EXCLUDED.usuario_email,
                    atualizado_em = EXCLUDED.atualizado_em
                """,
                (access_token, refresh_token, expires_at, scope, token_type, usuario_email, now, now),
            )
        else:
            conn.execute(
                """
                INSERT OR REPLACE INTO outlook_graph_tokens (id, access_token, refresh_token, expires_at, scope, token_type, usuario_email, criado_em, atualizado_em)
                VALUES (1, ?, ?, ?, ?, ?, ?, COALESCE((SELECT criado_em FROM outlook_graph_tokens WHERE id = 1), ?), ?)
                """,
                (access_token, refresh_token, expires_at, scope, token_type, usuario_email, now, now),
            )


def get_graph_token_row() -> Optional[dict[str, Any]]:
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM outlook_graph_tokens WHERE id = 1").fetchone()
        return dict(row) if row else None


def graph_token_is_expired(row: dict[str, Any]) -> bool:
    raw = normalize_text(row.get("expires_at"))
    if not raw:
        return True
    try:
        return datetime.utcnow() >= datetime.fromisoformat(raw)
    except Exception:
        return True


def refresh_graph_access_token(row: dict[str, Any]) -> str:
    refresh_token = normalize_text(row.get("refresh_token"))
    if not refresh_token:
        raise HTTPException(status_code=401, detail="Conexão Microsoft expirada. Faça login novamente.")
    token_payload = http_post_form_json(microsoft_graph_token_url(), {
        "client_id": os.getenv("MICROSOFT_CLIENT_ID", ""),
        "client_secret": os.getenv("MICROSOFT_CLIENT_SECRET", ""),
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "redirect_uri": os.getenv("MICROSOFT_REDIRECT_URI", ""),
        "scope": microsoft_graph_scopes(),
    })
    save_graph_tokens(token_payload, normalize_text(row.get("usuario_email")), allow_existing_refresh=True)
    return normalize_text(token_payload.get("access_token"))


def get_valid_graph_access_token() -> str:
    row = get_graph_token_row()
    if not row or not normalize_text(row.get("refresh_token")) or not graph_email_matches(row.get("usuario_email") or ""):
        raise HTTPException(status_code=401, detail="Reconecte a conta Microsoft autorizada.")
    if graph_token_is_expired(row):
        return refresh_graph_access_token(row)
    return normalize_text(row.get("access_token"))


def graph_datetime_to_parts(value: dict[str, Any]) -> tuple[str, str]:
    raw = normalize_text((value or {}).get("dateTime"))
    if not raw:
        return "", ""
    raw = raw.replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(raw)
        return dt.date().isoformat(), dt.strftime("%H:%M")
    except Exception:
        return raw[:10], raw[11:16] if len(raw) >= 16 else ""


def graph_extract_teams_link(event: dict[str, Any]) -> str:
    for key in ["onlineMeetingUrl", "webLink"]:
        val = normalize_text(event.get(key))
        if val:
            return val
    body = normalize_text(event.get("bodyPreview"))
    m = re.search(r"https://teams\.microsoft\.com/[^\s<]+", body)
    return m.group(0) if m else ""


def graph_event_to_meeting(event: dict[str, Any]) -> Optional[dict[str, Any]]:
    if bool(event.get("isCancelled")) or normalize_text(event.get("sensitivity")).lower() != "normal":
        return None
    start_date, start_time = graph_datetime_to_parts(event.get("start") or {})
    end_date, end_time = graph_datetime_to_parts(event.get("end") or {})
    if not start_date:
        return None
    subject = normalize_text(event.get("subject")) or "Reunião Outlook"
    attendees = []
    for attendee in event.get("attendees") or []:
        email = ((attendee.get("emailAddress") or {}).get("address") or "").strip()
        name = ((attendee.get("emailAddress") or {}).get("name") or "").strip()
        attendees.append(name or email)
    organizer = ((event.get("organizer") or {}).get("emailAddress") or {})
    org = normalize_text(organizer.get("name") or organizer.get("address"))
    if org and org not in attendees:
        attendees.insert(0, org)
    event_id = normalize_text(event.get("id"))
    ical = normalize_text(event.get("iCalUId"))
    stable_id = "graph:" + (event_id or (ical + "|" + start_date + "|" + start_time))
    location = normalize_text(((event.get("location") or {}).get("displayName")))
    desc_parts = ["Item sincronizado via Microsoft Graph."]
    if location:
        desc_parts.append("Local: " + location)
    preview = normalize_text(event.get("bodyPreview"))
    if preview:
        desc_parts.append(preview[:1200])
    return {
        "data": start_date,
        "hora_inicio": start_time,
        "hora_fim": end_time,
        "titulo": subject,
        "tipo": "Reunião",
        "status": "Confirmada",
        "prioridade": "Média",
        "projeto": "Outlook",
        "pessoas": "/".join([a for a in attendees if a])[:500],
        "descricao": "\n".join(desc_parts),
        "teams_link": graph_extract_teams_link(event),
        "outlook_entry_id": stable_id,
        "recorrente": bool(event.get("seriesMasterId")),
        "frequencia_recorrencia": "Microsoft Graph",
        "graph_ical_uid": ical,
        "graph_event_id": event_id,
    }


def graph_fetch_calendar_events(access_token: str, inicio: str, fim: str) -> list[dict[str, Any]]:
    tz = ZoneInfo("America/Sao_Paulo")
    start = datetime.combine(parse_date(inicio), time.min, tzinfo=tz).isoformat()
    end = datetime.combine(parse_date(fim) + timedelta(days=1), time.min, tzinfo=tz).isoformat()
    select = "id,iCalUId,subject,start,end,location,attendees,organizer,bodyPreview,webLink,isCancelled,isOnlineMeeting,onlineMeetingUrl,seriesMasterId,lastModifiedDateTime,sensitivity"
    params = urllib.parse.urlencode({
        "startDateTime": start,
        "endDateTime": end,
        "$select": select,
        "$top": "50",
        "$orderby": "start/dateTime",
    })
    url = "https://graph.microsoft.com/v1.0/me/calendarView?" + params
    events: list[dict[str, Any]] = []
    safety = 0
    while url and safety < 20:
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != "https" or parsed.netloc != "graph.microsoft.com":
            raise HTTPException(status_code=502, detail="Paginacao Graph invalida.")
        payload = http_get_graph_json(url, access_token)
        events.extend(payload.get("value") or [])
        url = normalize_text(payload.get("@odata.nextLink"))
        safety += 1
    if url:
        raise HTTPException(status_code=502, detail="Limite de paginacao Graph atingido; reduza o periodo.")
    return events


class GraphIgnoreEvent(Exception):
    pass


def count_existing_outlook_graph(conn: Any, meeting: dict[str, Any]) -> tuple[bool, bool]:
    oid = normalize_text(meeting.get("outlook_entry_id"))
    if oid:
        row = conn.execute("SELECT * FROM atividades WHERE outlook_entry_id = ?", (oid,)).fetchone()
        if row:
            if int(dict(row).get("arquivada") or 0) or int(dict(row).get("excluido") or 0):
                raise GraphIgnoreEvent()
            return True, False
    # Only link an unambiguous legacy Outlook record, never another Graph event.
    rows = conn.execute(
        """
        SELECT * FROM atividades
         WHERE CAST(data AS TEXT) = ?
           AND SUBSTR(COALESCE(CAST(hora_inicio AS TEXT), ''), 1, 5) = ?
           AND LOWER(COALESCE(titulo, '')) = LOWER(?)
           AND (LOWER(COALESCE(fonte, '')) LIKE '%outlook%' OR COALESCE(outlook_entry_id, '') <> '')
           AND LOWER(COALESCE(outlook_entry_id, '')) NOT LIKE 'graph:%'
         LIMIT 2
        """,
        (db_date_value(meeting.get("data")), normalize_db_time(meeting.get("hora_inicio")), normalize_text(meeting.get("titulo"))),
    ).fetchall()
    if len(rows) > 1:
        raise ValueError("Correspondencia legada ambigua.")
    if rows and oid:
        if int(dict(rows[0]).get("arquivada") or 0) or int(dict(rows[0]).get("excluido") or 0):
            raise GraphIgnoreEvent()
        conn.execute("UPDATE atividades SET outlook_entry_id = ?, outlook_last_sync = ?, atualizado_em = ? WHERE id = ?", (oid, now_iso(), now_iso(), int(dict(rows[0]).get("id"))))
        return True, True
    return False, False


def sync_graph_calendar_to_db(inicio: str, fim: str) -> dict[str, Any]:
    init_db()
    access_token = get_valid_graph_access_token()
    profile = http_get_graph_json("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", access_token)
    if not graph_email_matches(normalize_text(profile.get("mail") or profile.get("userPrincipalName"))):
        raise HTTPException(status_code=403, detail="Conta Microsoft diferente da conta autorizada.")
    graph_events = graph_fetch_calendar_events(access_token, inicio, fim)
    meetings = [m for m in (graph_event_to_meeting(e) for e in graph_events) if m]
    created = updated = ignored = linked = 0
    errors: list[dict[str, Any]] = []
    for meeting in meetings:
        try:
            with get_conn() as conn:
                if agenda_item_hidden_by_user(conn, entry_id=meeting["outlook_entry_id"], titulo=meeting["titulo"], data_reuniao=meeting["data"], hora=meeting["hora_inicio"], projeto=meeting["projeto"], tipo=meeting["tipo"], strict=True):
                    ignored += 1
                    continue
                existed, linked_existing = count_existing_outlook_graph(conn, meeting)
                result = upsert_synced_outlook_meeting(conn, meeting)
            if result == "ignored":
                ignored += 1
            elif existed:
                updated += 1
                linked += 1 if linked_existing else 0
            else:
                created += 1
        except GraphIgnoreEvent:
            ignored += 1
        except Exception:
            logging.getLogger(__name__).warning("Falha ao persistir evento Graph", exc_info=False)
            ignored += 1
            errors.append({"erro": "Falha ao persistir evento."})
    OUTLOOK_V21_AUTO_SYNC_STATE.update({
        "running": False,
        "last_started": now_iso(),
        "last_finished": now_iso(),
        "last_status": "ok" if not errors else "partial",
        "last_message": f"Microsoft Graph: {created} novos, {updated} atualizados, {ignored} ignorados.",
        "last_result": {"source": "microsoft_graph", "read": len(graph_events), "created": created, "updated": updated, "ignored": ignored},
        "last_error": "" if not errors else f"{len(errors)} falha(s)",
    })
    return {
        "status": "ok" if not errors else "partial",
        "source": "microsoft_graph",
        "periodo": {"inicio": inicio, "fim": fim},
        "events_read": len(graph_events),
        "meetings_valid": len(meetings),
        "created": created,
        "updated": updated,
        "linked_existing": linked,
        "ignored": ignored,
        "errors": errors[:20],
        "message": "Sincronização Microsoft Graph concluída." if not errors else "Sincronização parcial: existem eventos não gravados.",
    }


@app.get("/api/microsoft/login")
def microsoft_login(request: Request):
    verifier = secrets.token_urlsafe(48)
    stamp = str(int(datetime.now().timestamp()))
    state = graph_oauth_state(request, verifier, stamp)
    response = RedirectResponse(microsoft_graph_authorize_url(request, state, verifier), status_code=302)
    response.set_cookie(GRAPH_OAUTH_COOKIE, stamp + "." + verifier, max_age=600, secure=True, httponly=True, samesite="lax", path="/api/microsoft/callback")
    return response


@app.get("/api/microsoft/callback")
def microsoft_callback(request: Request, code: Optional[str] = Query(None), state: Optional[str] = Query(None), error: Optional[str] = Query(None)):
    response = RedirectResponse("/agenda-executiva?outlook=connected", status_code=302)
    def fail(message: str, status: int = 400):
        r = HTMLResponse("<h2>Falha na conexao Microsoft</h2><p>" + html_lib.escape(message) + "</p><a href='/agenda-executiva'>Voltar</a>", status_code=status)
        r.delete_cookie(GRAPH_OAUTH_COOKIE, path="/api/microsoft/callback", secure=True, httponly=True, samesite="lax")
        return r
    try:
        stamp, verifier = request.cookies.get(GRAPH_OAUTH_COOKIE, "").split(".", 1)
        age = datetime.now().timestamp() - int(stamp)
        if not state or not 0 <= age <= 600 or not hmac.compare_digest(state, graph_oauth_state(request, verifier, stamp)):
            return fail("Solicitacao expirada ou invalida. Inicie novamente.")
    except (ValueError, TypeError):
        return fail("Solicitacao expirada ou invalida. Inicie novamente.")
    if error or not code:
        return fail("Autorizacao Microsoft nao concluida.")
    if not GRAPH_SYNC_LOCK.acquire(blocking=False):
        return fail("Sincronizacao em andamento. Tente novamente.", 409)
    try:
        token_payload = http_post_form_json(microsoft_graph_token_url(), {
            "client_id": os.getenv("MICROSOFT_CLIENT_ID", ""),
            "client_secret": os.getenv("MICROSOFT_CLIENT_SECRET", ""),
            "grant_type": "authorization_code",
            "code": code,
            "code_verifier": verifier,
            "redirect_uri": os.getenv("MICROSOFT_REDIRECT_URI", ""),
            "scope": microsoft_graph_scopes(),
        })
        profile = http_get_graph_json("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", normalize_text(token_payload.get("access_token")))
        email = normalize_text(profile.get("mail") or profile.get("userPrincipalName"))
        if not graph_email_matches(email):
            return fail("Selecione a conta Microsoft autorizada para este administrador.", 403)
        if not normalize_text(token_payload.get("refresh_token")):
            return fail("Microsoft nao concedeu acesso offline. Revise o consentimento.")
        save_graph_tokens(token_payload, email)
    except Exception:
        return fail("Nao foi possivel concluir a conexao. Confira credenciais e consentimento no Microsoft Entra.", 502)
    finally:
        GRAPH_SYNC_LOCK.release()
    response.delete_cookie(GRAPH_OAUTH_COOKIE, path="/api/microsoft/callback", secure=True, httponly=True, samesite="lax")
    return response


@app.get("/api/microsoft/status")
def microsoft_status(request: Request):
    configured = microsoft_graph_configured()
    row = get_graph_token_row() if configured else None
    connected = bool(row and graph_email_matches(row.get("usuario_email") or "") and normalize_text(row.get("refresh_token")))
    if not connected:
        row = None
    return {
        "ok": True,
        "configured": configured,
        "enabled": graph_feature_enabled(),
        "connected": connected,
        "usuario_email": normalize_text((row or {}).get("usuario_email")),
        "expires_at": normalize_text((row or {}).get("expires_at")),
        "needs_login": configured and not connected,
        "auth_url": "/api/microsoft/login" if configured and not connected else "",
        "last_sync": outlook_v21_auto_sync_status_payload().get("state"),
    }


@app.post("/api/microsoft/sync")
def microsoft_sync(request: Request, payload: Optional[OutlookSyncRequest] = Body(default=None), data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    if not microsoft_graph_configured():
        raise HTTPException(status_code=500, detail="Microsoft Graph não configurado no Render.")
    payload = payload or OutlookSyncRequest()
    data = normalize_text(data or payload.data) or None
    inicio = normalize_text(inicio or payload.inicio) or None
    fim = normalize_text(fim or payload.fim) or None
    if data:
        inicio = data
        fim = data
    if not inicio or not fim:
        hoje = datetime.now(ZoneInfo("America/Sao_Paulo")).date()
        inicio = (hoje - timedelta(days=max(int(payload.dias_anteriores or 0), 0))).isoformat()
        fim = (hoje + timedelta(days=max(int(payload.dias_futuros or 0), 0))).isoformat()
    try:
        if not 0 <= (parse_date(fim) - parse_date(inicio)).days <= 60:
            raise ValueError()
    except (ValueError, HTTPException):
        raise HTTPException(status_code=400, detail="Periodo invalido ou superior a 61 dias.")
    if not GRAPH_SYNC_LOCK.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Sincronizacao em andamento.")
    try:
        return sync_graph_calendar_to_db(inicio, fim)
    except HTTPException as exc:
        if exc.status_code == 401:
            return JSONResponse({"status": "auth_required", "message": "Conecte sua conta Microsoft para sincronizar o Outlook.", "auth_url": "/api/microsoft/login"}, status_code=200)
        raise
    finally:
        GRAPH_SYNC_LOCK.release()

def validate_local_sync_token(request: Request) -> None:
    expected = normalize_text(os.getenv("AGENDA_SYNC_TOKEN", ""))
    if not expected:
        raise HTTPException(status_code=503, detail="Sincronizacao local nao configurada.")
    received = normalize_text(request.headers.get("x-agenda-sync-token") or request.headers.get("X-Agenda-Sync-Token") or "")
    if not received or not hmac.compare_digest(received, expected):
        raise HTTPException(status_code=401, detail="Token de sincronização inválido.")


@app.post("/api/outlook/local-sync")
def outlook_local_sync(payload: OutlookLocalSyncPayload, request: Request):
    """Recebe reuniões exportadas pelo sincronizador local do Outlook Desktop.

    Uso recomendado: rodar `outlook_local_sync/sincronizar_agora.bat` no Windows.
    A deduplicação é feita por `outlook_entry_id`, usando upsert na tabela `atividades`.
    """
    validate_local_sync_token(request)
    init_db()
    received = len(payload.events or [])
    created = 0
    updated = 0
    ignored = 0
    errors: list[dict[str, Any]] = []
    now_sync = now_iso()
    with get_conn() as conn:
        for event in payload.events or []:
            try:
                item = event.model_dump() if hasattr(event, "model_dump") else event.dict()
                outlook_id = normalize_text(item.get("outlook_entry_id"))
                if not outlook_id:
                    ignored += 1
                    continue
                existing = None
                try:
                    existing = conn.execute("SELECT id FROM atividades WHERE outlook_entry_id = ?", (outlook_id,)).fetchone()
                except Exception:
                    existing = None
                meeting = {
                    "data": normalize_text(item.get("data")),
                    "hora_inicio": normalize_text(item.get("hora_inicio")),
                    "hora_fim": normalize_text(item.get("hora_fim")),
                    "titulo": normalize_text(item.get("titulo")) or "Item Outlook",
                    "tipo": normalize_text(item.get("tipo")) or "Reunião",
                    "status": normalize_text(item.get("status")) or "Agendada",
                    "prioridade": normalize_text(item.get("prioridade")) or "Média",
                    "projeto": normalize_text(item.get("projeto")),
                    "pessoas": normalize_text(item.get("pessoas")),
                    "descricao": normalize_text(item.get("descricao")) or "Item importado pelo sincronizador local do Outlook.",
                    "teams_link": normalize_text(item.get("teams_link")),
                    "outlook_entry_id": outlook_id,
                    "recorrente": bool(item.get("recorrente")),
                    "frequencia_recorrencia": normalize_text(item.get("frequencia_recorrencia")) or "Outlook",
                    "outlook_last_sync": now_sync,
                }
                if not existing:
                    existing = find_existing_outlook_event_by_fingerprint(conn, meeting)
                if existing:
                    result = update_synced_outlook_meeting_existing_id(conn, row_get(existing, "id"), meeting)
                else:
                    result = upsert_synced_outlook_meeting(conn, meeting)
                if result == "ignored":
                    ignored += 1
                elif existing or result in {"updated", "upserted"}:
                    updated += 1
                else:
                    created += 1
            except Exception as exc:
                ignored += 1
                errors.append({"titulo": normalize_text(getattr(event, "titulo", "")), "erro": str(exc)[:300]})
    duplicates_removed = cleanup_outlook_duplicate_rows(conn, payload.inicio, payload.fim)
    OUTLOOK_V21_AUTO_SYNC_STATE.update({
        "running": False,
        "last_started": payload.synced_at or now_sync,
        "last_finished": now_iso(),
        "last_status": "ok" if not errors else "partial",
        "last_message": f"Sincronização local recebida: {created} novos, {updated} atualizados, {ignored} ignorados, {duplicates_removed} duplicado(s) removido(s).",
        "last_result": {"received": received, "created": created, "updated": updated, "ignored": ignored, "duplicates_removed": duplicates_removed},
        "last_error": "" if not errors else f"{len(errors)} item(ns) com falha",
    })
    return {
        "status": "ok" if not errors else "partial",
        "source": payload.source,
        "machine": payload.machine,
        "user": payload.user,
        "periodo": {"inicio": payload.inicio, "fim": payload.fim},
        "received": received,
        "created": created,
        "updated": updated,
        "ignored": ignored,
        "duplicates_removed": duplicates_removed,
        "errors": errors[:20],
        "message": "Sincronização local concluída com deduplicação rígida por data e título.",
    }


@app.post("/api/outlook/cleanup-duplicates")
def api_outlook_cleanup_duplicates(request: Request, inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    """Limpa duplicidades Outlook já criadas no período informado.

    Usa o mesmo token do sincronizador local no cabeçalho X-Agenda-Sync-Token.
    """
    validate_local_sync_token(request)
    init_db()
    inicio_norm = normalize_text(inicio) or ""
    fim_norm = normalize_text(fim) or ""
    if inicio_norm:
        parse_date(inicio_norm)
    if fim_norm:
        parse_date(fim_norm)
    with get_conn() as conn:
        removed = cleanup_outlook_duplicate_rows(conn, inicio_norm, fim_norm)
    return {"status": "ok", "duplicates_removed": removed, "periodo": {"inicio": inicio_norm, "fim": fim_norm}}


@app.post("/outlook/v2/limpar-prefixo-pessoal")
def outlook_v2_limpar_prefixo_pessoal(data: Optional[str] = None, inicio: Optional[str] = None, fim: Optional[str] = None):
    """Remove do banco cards Outlook prefixados com [Jackeline].

    til para bases que j tinham registros antigos importados como Reunio antes da V2.9.
    """
    init_db()
    total = cleanup_outlook_personal_prefix_imports(data=data, inicio=inicio, fim=fim)
    return {
        "mensagem": "Limpeza de itens pessoais importados do Outlook concluda.",
        "removidos": total,
        "prefixo": outlook_personal_subject_prefix(),
        "regra": "remove registros com fonte Outlook/outlook_entry_id e título iniciado pelo prefixo pessoal",
    }


@app.get("/resumo")
def resumo(data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    init_db()
    # As mtricas do painel principal so sempre do dia selecionado.
    # Mesmo que a visualizao esteja em semana/ms, o card resume apenas a data filtrada.
    selected = data or date.today().isoformat()
    return resumo_dia(selected)


@app.get("/metricas/dados")
def metricas_dados(inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    end_date = parse_date(fim or date.today().isoformat())
    start_date = parse_date(inicio or (end_date - timedelta(days=29)).isoformat())
    if end_date < start_date:
        raise HTTPException(status_code=400, detail="Período inválido: data final menor que a inicial.")
    try:
        init_db()
        return montar_metricas_periodo(start_date.isoformat(), end_date.isoformat())
    except Exception as exc:
        # A tela de métricas sempre espera JSON. Em produção, qualquer falha de schema/conexão
        # deve virar payload seguro, não HTML de Internal Server Error.
        return metricas_fallback_payload(start_date.isoformat(), end_date.isoformat(), str(exc))


@app.get("/outlook/reunioes")
def outlook_reunioes(data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    reunioes, mensagem = buscar_reunioes_outlook(data=data, inicio=inicio, fim=fim)
    # Defesa final: mesmo que a origem do Outlook retorne um item já ocultado,
    # a API pública não devolve mais esse card para a Home.
    return {"reunioes": filter_hidden_agenda_items(reunioes), "mensagem": mensagem}


@app.get("/outlook/diagnostico")
def outlook_diagnostico(data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None)):
    reunioes, mensagem, diagnostico = buscar_reunioes_outlook(data=data, inicio=inicio, fim=fim, diagnostico=True, force_live=True)  # type: ignore[misc]
    return {"mensagem": mensagem, "total": len(reunioes), "reunioes": reunioes, "diagnostico": diagnostico}




@app.post("/outlook/limpar-nao-usuario")
def outlook_limpar_nao_usuario(data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None), usuario: str = Query("jackeline.brito@gtf.com.br")):
    init_db()
    usuario = normalize_text(usuario).lower() or "jackeline.brito@gtf.com.br"
    if data:
        data = clamp_outlook_sync_start(data)
    else:
        inicio = clamp_outlook_sync_start(inicio)
    removidas = cleanup_outlook_meetings_without_required_user(data, inicio, fim, usuario)
    return {"mensagem": "Limpeza concluda.", "removidas": removidas, "usuario_obrigatorio": usuario, "data": data, "inicio": inicio, "fim": fim}

@app.post("/outlook/sincronizar")
def outlook_sincronizar(payload: OutlookSyncRequest):
    data = normalize_text(payload.data) or None
    inicio = normalize_text(payload.inicio) or None
    fim = normalize_text(payload.fim) or None
    if not data and not (inicio and fim):
        hoje = date.today()
        inicio = max(hoje - timedelta(days=payload.dias_anteriores), OUTLOOK_SYNC_MIN_DATE).isoformat()
        fim = (hoje + timedelta(days=payload.dias_futuros)).isoformat()
    if microsoft_graph_configured() and get_graph_token_row():
        return sync_graph_calendar_to_db(data or inicio, data or fim)
    return sincronizar_reunioes_outlook_para_banco(data=data, inicio=inicio, fim=fim)


@app.get("/outlook/sincronizar")
def outlook_sincronizar_get(data: Optional[str] = Query(None), inicio: Optional[str] = Query(None), fim: Optional[str] = Query(None), dias_anteriores: int = Query(7), dias_futuros: int = Query(30)):
    if not data and not (inicio and fim):
        hoje = date.today()
        inicio = (hoje - timedelta(days=max(dias_anteriores, 0))).isoformat()
        fim = (hoje + timedelta(days=max(dias_futuros, 0))).isoformat()
    if microsoft_graph_configured() and get_graph_token_row():
        return sync_graph_calendar_to_db(data or inicio, data or fim)
    return sincronizar_reunioes_outlook_para_banco(data=data, inicio=inicio, fim=fim)


def outlook_v21_auto_sync_status_payload() -> dict[str, Any]:
    state = dict(OUTLOOK_V21_AUTO_SYNC_STATE)
    return {
        "versao": "2.1",
        "browser_auto_sync_enabled": outlook_browser_auto_sync_enabled(),
        "browser_auto_sync_on_load": outlook_browser_auto_sync_on_load_enabled(),
        "browser_auto_sync_interval_minutes": outlook_browser_auto_sync_interval_minutes(),
        "windows": platform.system().lower() == "windows",
        "outlook_live_enabled": outlook_live_enabled(),
        "personal_sync_enabled": outlook_personal_sync_enabled(),
        "personal_calendar_name": outlook_personal_calendar_name() or "Calendrio padro",
        "database_mode": "postgres" if using_postgres() else "sqlite",
        "state": state,
        "observacao": "A sincronizao automtica V2.1 roda enquanto o app est aberto no navegador e o backend local est ativo no Windows.",
    }


def run_outlook_v21_sync_guarded(payload: OutlookSyncRequest, origem: str = "browser-auto") -> dict[str, Any]:
    if not outlook_browser_auto_sync_enabled() and origem != "manual":
        return {
            "versao": "2.1",
            "status": "disabled",
            "mensagem": "Sincronizao automtica pelo navegador est desativada.",
            "auto_status": outlook_v21_auto_sync_status_payload(),
        }

    acquired = OUTLOOK_V21_AUTO_SYNC_LOCK.acquire(blocking=False)
    if not acquired:
        return {
            "versao": "2.1",
            "status": "running",
            "mensagem": "J existe uma sincronizao Outlook em andamento. Nenhuma nova execuo foi iniciada.",
            "auto_status": outlook_v21_auto_sync_status_payload(),
        }

    OUTLOOK_V21_AUTO_SYNC_STATE.update({
        "running": True,
        "last_started": now_iso(),
        "last_status": "running",
        "last_message": "Sincronizao Outlook V2.1 em andamento.",
        "last_error": "",
    })

    try:
        data = normalize_text(payload.data) or None
        inicio = normalize_text(payload.inicio) or None
        fim = normalize_text(payload.fim) or None
        if not data and not (inicio and fim):
            hoje = date.today()
            inicio = max(hoje - timedelta(days=payload.dias_anteriores), OUTLOOK_SYNC_MIN_DATE).isoformat()
            fim = (hoje + timedelta(days=payload.dias_futuros)).isoformat()

        result = sincronizar_outlook_v2(
            data=data,
            inicio=inicio,
            fim=fim,
            trazer_reunioes=payload.trazer_reunioes,
            sincronizar_pessoal=payload.sincronizar_agenda_pessoal,
        )
        result["versao"] = "2.1"
        result["origem"] = origem
        result["status"] = "ok"
        OUTLOOK_V21_AUTO_SYNC_STATE.update({
            "running": False,
            "last_finished": now_iso(),
            "last_status": "ok",
            "last_message": result.get("mensagem") or "Sincronizao Outlook V2.1 concluda.",
            "last_result": result,
            "last_error": "",
        })
        return result
    except Exception as exc:
        OUTLOOK_V21_AUTO_SYNC_STATE.update({
            "running": False,
            "last_finished": now_iso(),
            "last_status": "error",
            "last_message": f"Falha na sincronizao Outlook V2.1: {exc}",
            "last_error": str(exc),
        })
        raise
    finally:
        try:
            OUTLOOK_V21_AUTO_SYNC_LOCK.release()
        except Exception:
            pass


@app.get("/outlook/v2/auto-status")
def outlook_v21_auto_status():
    return outlook_v21_auto_sync_status_payload()


@app.post("/outlook/v2/auto-sync")
def outlook_v21_auto_sync(
    payload: Optional[OutlookSyncRequest] = Body(default=None),
    data: Optional[str] = Query(None),
    inicio: Optional[str] = Query(None),
    fim: Optional[str] = Query(None),
):
    """Sincronizao tolerante para clique manual e troca de dia.

    V2.9.5: o frontend pode chamar este endpoint sem corpo JSON.
    Quando data/inicio/fim vierem por query string, eles prevalecem.
    """
    payload = payload or OutlookSyncRequest()
    if data:
        payload.data = data
    if inicio:
        payload.inicio = inicio
    if fim:
        payload.fim = fim
    return run_outlook_v21_sync_guarded(payload, origem="browser-auto")


@app.post("/outlook/v2/sincronizar")
def outlook_v2_sincronizar(payload: OutlookSyncRequest):
    data = normalize_text(payload.data) or None
    inicio = normalize_text(payload.inicio) or None
    fim = normalize_text(payload.fim) or None
    if not data and not (inicio and fim):
        hoje = date.today()
        inicio = max(hoje - timedelta(days=payload.dias_anteriores), OUTLOOK_SYNC_MIN_DATE).isoformat()
        fim = (hoje + timedelta(days=payload.dias_futuros)).isoformat()
    return sincronizar_outlook_v2(
        data=data,
        inicio=inicio,
        fim=fim,
        trazer_reunioes=payload.trazer_reunioes,
        sincronizar_pessoal=payload.sincronizar_agenda_pessoal,
    )


@app.get("/outlook/v2/sincronizar")
def outlook_v2_sincronizar_get(
    data: Optional[str] = Query(None),
    inicio: Optional[str] = Query(None),
    fim: Optional[str] = Query(None),
    dias_anteriores: int = Query(7),
    dias_futuros: int = Query(30),
    trazer_reunioes: bool = Query(True),
    sincronizar_agenda_pessoal: bool = Query(True),
):
    if not data and not (inicio and fim):
        hoje = date.today()
        inicio = max(hoje - timedelta(days=max(dias_anteriores, 0)), OUTLOOK_SYNC_MIN_DATE).isoformat()
        fim = (hoje + timedelta(days=max(dias_futuros, 0))).isoformat()
    return sincronizar_outlook_v2(data=data, inicio=inicio, fim=fim, trazer_reunioes=trazer_reunioes, sincronizar_pessoal=sincronizar_agenda_pessoal)


@app.get("/outlook/v2/status")
def outlook_v2_status():
    payload = outlook_v21_auto_sync_status_payload()
    try:
        row = None  # Graph status is available only on owner-restricted endpoint.
        payload["microsoft_graph"] = {
            "configured": False,
            "connected": bool(row and normalize_text(row.get("refresh_token"))),
            "usuario_email": normalize_text((row or {}).get("usuario_email")),
            "expires_at": normalize_text((row or {}).get("expires_at")),
            "auth_url": "",
        }
    except Exception as exc:
        payload["microsoft_graph"] = {"configured": microsoft_graph_configured(), "connected": False, "error": str(exc)[:200]}
    payload["observacao"] = "Integração Outlook temporariamente suspensa para adequação de privacidade."
    return payload


@app.post("/outlook/classificar")
def classificar_outlook(payload: OutlookParticipacaoRequest):
    init_db()
    entry_id = normalize_text(payload.entry_id)
    classificacao = normalize_text(payload.classificacao)
    data_reunião = normalize_text(payload.data_reunião)
    titulo = normalize_text(payload.titulo)
    atividade_id = payload.atividade_id

    if classificacao not in {"Participei", "No participei", "Nao participei"}:
        raise HTTPException(status_code=400, detail="Classificao invlida para a reunio.")
    if classificacao == "Nao participei":
        classificacao = "No participei"
    if data_reunião:
        parse_date(data_reunião)

    if not entry_id and not atividade_id:
        raise HTTPException(status_code=400, detail="Identificador da reunio no informado.")

    with get_conn() as conn:
        # Quando o card no trouxer outlook_entry_id, recupera pelo id da atividade.
        if atividade_id and not entry_id:
            row = conn.execute("SELECT outlook_entry_id, titulo, data FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Reunio no encontrada.")
            row_dict = dict(row)
            entry_id = normalize_text(row_dict.get("outlook_entry_id"))
            titulo = titulo or normalize_text(row_dict.get("titulo"))
            data_reunião = data_reunião or normalize_db_date(row_dict.get("data"))

        # Registra classificao quando existe entry_id.
        if entry_id:
            if using_postgres():
                conn.execute(
                    """
                    INSERT INTO outlook_concluidas (entry_id, concluido_em, classificacao, data_reunião, titulo)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT (entry_id) DO UPDATE SET
                        concluido_em = EXCLUDED.concluido_em,
                        classificacao = EXCLUDED.classificacao,
                        data_reunião = EXCLUDED.data_reunião,
                        titulo = EXCLUDED.titulo
                    """,
                    (entry_id, now_iso(), classificacao, db_date_value(data_reunião) if data_reunião else None, titulo),
                )
            else:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO outlook_concluidas (entry_id, concluido_em, classificacao, data_reunião, titulo)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (entry_id, now_iso(), classificacao, data_reunião, titulo),
                )

        # Atualiza o card por id quando possvel;  o caminho mais confivel.
        if atividade_id:
            conn.execute(
                "UPDATE atividades SET status = ?, atualizado_em = ? WHERE id = ?",
                ("Concluida", now_iso(), atividade_id),
            )
        elif entry_id:
            conn.execute(
                "UPDATE atividades SET status = ?, atualizado_em = ? WHERE outlook_entry_id = ?",
                ("Concluida", now_iso(), entry_id),
            )

    return {
        "mensagem": f"Reunio classificada como '{classificacao}'.",
        "entry_id": entry_id,
        "atividade_id": atividade_id,
        "classificacao": classificacao,
    }

@app.post("/outlook/concluir")
def concluir_outlook(payload: OutlookDeleteRequest):
    return classificar_outlook(OutlookParticipacaoRequest(entry_id=payload.entry_id, classificacao="Participei"))


@app.post("/outlook/excluir")
def excluir_outlook(payload: OutlookDeleteRequest):
    if not payload.entry_id:
        raise HTTPException(status_code=400, detail="Identificador da reunio no informado.")
    try:
        import pythoncom  # type: ignore
        import win32com.client  # type: ignore
        pythoncom.CoInitialize()
        outlook = win32com.client.Dispatch("Outlook.Application").GetNamespace("MAPI")
        item = outlook.GetItemFromID(payload.entry_id)
        item.Delete()
        return {"mensagem": "Reunio excluda do Outlook.", "entry_id": payload.entry_id}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"No foi possvel excluir a reunio do Outlook: {exc}") from exc
    finally:
        try:
            pythoncom.CoUninitialize()  # type: ignore[name-defined]
        except Exception:
            pass



def ajustar_texto_local(texto: str, acao: str, tom: str) -> str:
    """Assistente local/rule-based para V14.x: sem API externa."""
    original = texto or ""
    clean = re.sub(r"\s+", " ", original.strip())
    if not clean:
        return ""

    replacements = [
        (r"\bcomo Edson\b", "com o Edson"),
        (r"\bcomo ([A-Z][\w]+)\b", r"com \1"),
        (r"\bsolicitao da melhoria\b", "solicitao de melhoria"),
        (r"\bfabrica\b", "fbrica"),
        (r"\bda senior\b", "da Senior"),
        (r"\bno caso o\b", "no caso do"),
        (r"\bcaso o\b", "caso do"),
        (r"\bnos retorna\b", "nos retorne"),
        (r"\boutllok\b", "Outlook"),
        (r"\boutlook\b", "Outlook"),
        (r"\bteans\b", "Teams"),
        (r"\bteams\b", "Teams"),
        (r"\bassitente\b", "assistente"),
        (r"\bassintes\b", "assistente"),
        (r"\blayot\b", "layout"),
        (r"\bcompomentes\b", "componentes"),
        (r"\bkambam\b", "kanban"),
        (r"\bativdade\b", "atividade"),
        (r"\bativdades\b", "atividades"),
        (r"\batidade\b", "atividade"),
        (r"\batitidade\b", "atividade"),
        (r"\bconclusas\b", "concludas"),
        (r"\bimforma(?:)?oes\b", "informaes"),
        (r"\bimformaes\b", "informaes"),
        (r"\bvizualisar\b", "visualizar"),
        (r"\bvizualizar\b", "visualizar"),
        (r"\bapneas\b", "apenas"),
        (r"\bexclir\b", "excluir"),
        (r"\bincluri\b", "incluir"),
        (r"\binclir\b", "incluir"),
        (r"\bjunto a agenda\b", "junto  agenda"),
        (r"\b partir\b", "a partir"),
        (r"\ba partir do dia\b", "a partir do dia"),
    ]
    for pattern, repl in replacements:
        clean = re.sub(pattern, repl, clean, flags=re.IGNORECASE)

    # Pontuao e capitalizao simples
    clean = re.sub(r"\s+([,.;:!?])", r"\1", clean)
    clean = re.sub(r"([,.;:!?])([^\s])", r"\1 \2", clean)
    clean = clean.strip()
    if clean:
        clean = clean[0].upper() + clean[1:]

    acao_lower = (acao or "").lower()
    tom_lower = (tom or "neutro").lower()

    def aplicar_tom(msg: str) -> str:
        if "urgente" in tom_lower:
            return f"Pessoal, preciso de apoio com prioridade neste ponto.\n\n{msg}\n\nFico no aguardo do retorno."
        if "firme" in tom_lower:
            return f"Ol, pessoal.\n\n{msg}\n\nPeo, por gentileza, retorno com posicionamento e prazo para encaminhamento."
        if "diplom" in tom_lower:
            return f"Ol, pessoal.\n\n{msg}\n\nAgradeo se puderem nos apoiar com o retorno assim que possvel."
        if "cordial" in tom_lower:
            return f"Ol, pessoal.\n\n{msg}\n\nObrigada pelo apoio."
        if "executivo" in tom_lower:
            return f"Resumo executivo:\n\n{msg}"
        if "humano" in tom_lower:
            return f"Ol, pessoal.\n\n{msg}\n\nPodem me ajudar com esse retorno?"
        return msg

    if "resum" in acao_lower:
        partes = re.split(r"(?<=[.!?])\s+", clean)
        resumo = " ".join(partes[:2]).strip() or clean
        return aplicar_tom(f"Resumo: {resumo}")

    if "follow" in acao_lower:
        return aplicar_tom(f"Poderiam nos atualizar sobre o seguinte ponto?\n\n{clean}")

    if "cobran" in acao_lower:
        return aplicar_tom(f"Gostaria de reforar a necessidade de retorno sobre o ponto abaixo:\n\n{clean}\n\nConseguem nos posicionar sobre o status e o prazo previsto?")

    if "e-mail" in acao_lower or "email" in acao_lower:
        return f"Ol,\n\n{aplicar_tom(clean)}\n\nAtenciosamente,"

    if "teams" in acao_lower:
        return aplicar_tom(clean).replace("\n\n", "\n")

    if "ata" in acao_lower or "direcionamento" in acao_lower:
        return (
            "Contexto:\n"
            f"- {clean}\n\n"
            "Direcionamento:\n"
            "- Validar responsável, prazo e prximo passo.\n\n"
            "Próximo passo:\n"
            "- Solicitar retorno da rea envolvida e registrar evoluo na agenda."
        )

    if "objetivo" in acao_lower:
        msg = clean
        msg = re.sub(r"\b(sobre|conforme|apenas reforando que|gostaria de informar que)\b", "", msg, flags=re.IGNORECASE)
        msg = re.sub(r"\s+", " ", msg).strip()
        return aplicar_tom(msg)

    if "clareza" in acao_lower or "melhorar" in acao_lower:
        return aplicar_tom(clean)

    if "executivo" in acao_lower:
        return f"Resumo executivo:\n\n{clean}\n\nPróximo passo: confirmar status, responsável e prazo de retorno."

    return aplicar_tom(clean)


@app.post("/assistente-texto")
def assistente_texto(payload: TextoRequest):
    return {"texto_ajustado": ajustar_texto_local(payload.texto, payload.acao, payload.tom)}


# =============================================================================
# Caderno Executivo V2.0 - Projetos, pautas abertas e arquivo historico
# =============================================================================

class CadernoProjetoPayload(BaseModel):
    nome: str
    descricao: str = ""
    status: str = "Ativo"
    responsavel: str = ""


class CadernoPautaV2Payload(BaseModel):
    projeto_id: Optional[int] = None
    projeto: str = ""
    titulo: str
    data: str
    tipo: str = "Pauta"
    status: str = "Aberta"
    pauta: str = ""
    anotacoes: str = ""
    decisoes: str = ""
    proximos_passos: str = ""
    responsaveis: str = ""
    tags: str = ""
    atividade_id: Optional[int] = None
    origem: str = "Manual"


def ensure_caderno_v2_schema(conn: Any) -> None:
    """Estrutura V2 do Caderno Executivo: projetos + pautas por projeto."""
    if using_postgres():
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS caderno_projetos (
                id BIGSERIAL PRIMARY KEY,
                nome TEXT NOT NULL UNIQUE,
                descricao TEXT DEFAULT '',
                status TEXT DEFAULT 'Ativo',
                responsavel TEXT DEFAULT '',
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS caderno_projetos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT NOT NULL UNIQUE,
                descricao TEXT DEFAULT '',
                status TEXT DEFAULT 'Ativo',
                responsavel TEXT DEFAULT '',
                criado_em TEXT DEFAULT '',
                atualizado_em TEXT DEFAULT ''
            )
            """
        )

    ensure_table_columns(conn, "caderno_projetos", {
        "nome": "TEXT DEFAULT ''",
        "descricao": "TEXT DEFAULT ''",
        "status": "TEXT DEFAULT 'Ativo'",
        "responsavel": "TEXT DEFAULT ''",
        "criado_em": "TEXT DEFAULT ''",
        "atualizado_em": "TEXT DEFAULT ''",
    })

    ensure_minimal_pautas_table(conn)
    ensure_pautas_reunioes_schema(conn)
    ensure_table_columns(conn, "pautas_reunioes", {
        "projeto_id": "INTEGER",
        "projeto": "TEXT DEFAULT ''",
        "tipo": "TEXT DEFAULT 'Pauta'",
        "decisoes": "TEXT DEFAULT ''",
        "proximos_passos": "TEXT DEFAULT ''",
        "responsaveis": "TEXT DEFAULT ''",
        "tags": "TEXT DEFAULT ''",
    })
    conn.execute("CREATE INDEX IF NOT EXISTS idx_caderno_projetos_nome ON caderno_projetos(nome)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_projeto ON pautas_reunioes(projeto)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pautas_reunioes_projeto_id ON pautas_reunioes(projeto_id)")


def ensure_caderno_v2_ready() -> None:
    init_db()
    with get_conn() as conn:
        ensure_caderno_v2_schema(conn)


def caderno_project_from_row(row: Any) -> dict[str, Any]:
    item = dict(row)
    item.setdefault("id", None)
    item.setdefault("nome", "")
    item.setdefault("descricao", "")
    item.setdefault("status", "Ativo")
    item.setdefault("responsavel", "")
    item.setdefault("criado_em", "")
    item.setdefault("atualizado_em", "")
    item.setdefault("pautas_abertas", 0)
    item.setdefault("arquivadas", 0)
    item.setdefault("ultima_atualizacao", "")
    return item


def caderno_pauta_v2_from_row(row: Any) -> dict[str, Any]:
    item = pauta_row_to_item_safe(row)
    for key, default in {
        "projeto_id": None,
        "projeto": "",
        "tipo": "Pauta",
        "decisoes": "",
        "proximos_passos": "",
        "responsaveis": "",
        "tags": "",
    }.items():
        item.setdefault(key, default)
    item["data"] = normalize_db_date(item.get("data"))
    item["projeto"] = normalize_text(item.get("projeto"))
    item["tipo"] = normalize_text(item.get("tipo")) or "Pauta"
    item["decisoes"] = normalize_text(item.get("decisoes"))
    item["proximos_passos"] = normalize_text(item.get("proximos_passos"))
    item["responsaveis"] = normalize_text(item.get("responsaveis"))
    item["tags"] = normalize_text(item.get("tags"))
    try:
        item["projeto_id"] = int(item["projeto_id"]) if item.get("projeto_id") not in (None, "") else None
    except Exception:
        item["projeto_id"] = None
    return item



def caderno_pauta_v2_summary_from_row(row: Any) -> dict[str, Any]:
    item = caderno_pauta_v2_from_row(row)
    return {
        "id": item.get("id"),
        "projeto_id": item.get("projeto_id"),
        "projeto": item.get("projeto", ""),
        "titulo": item.get("titulo", ""),
        "data": item.get("data", ""),
        "status": item.get("status", "Aberta"),
        "responsaveis": item.get("responsaveis", ""),
        "atualizado_em": item.get("atualizado_em", ""),
        "_resumo": True,
    }


def get_or_create_caderno_project(conn: Any, nome: str, descricao: str = "", responsavel: str = "") -> dict[str, Any]:
    nome = normalize_text(nome) or "Sem projeto"
    row = conn.execute("SELECT * FROM caderno_projetos WHERE LOWER(nome) = LOWER(?) LIMIT 1", (nome,)).fetchone()
    if row:
        return caderno_project_from_row(row)
    ts = now_iso()
    sql = "INSERT INTO caderno_projetos (nome, descricao, status, responsavel, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)"
    if using_postgres():
        sql += " RETURNING *"
    cur = conn.execute(sql, (nome, normalize_text(descricao), "Ativo", normalize_text(responsavel), ts, ts))
    if using_postgres():
        return caderno_project_from_row(cur.fetchone())
    row = conn.execute("SELECT * FROM caderno_projetos WHERE id = ?", (cur.lastrowid,)).fetchone()
    return caderno_project_from_row(row)


def caderno_project_stats(conn: Any, projeto_id: int | None, nome: str) -> dict[str, Any]:
    clauses: list[str] = []
    params: list[Any] = []
    if projeto_id:
        clauses.append("projeto_id = ?")
        params.append(projeto_id)
    if nome:
        clauses.append("LOWER(COALESCE(projeto, '')) = LOWER(?)")
        params.append(nome)
    if not clauses:
        return {"pautas_abertas": 0, "arquivadas": 0, "ultima_atualizacao": ""}
    where = " OR ".join(clauses)
    rows = conn.execute(f"SELECT * FROM pautas_reunioes WHERE {where}", tuple(params)).fetchall()
    abertas = 0
    arquivadas = 0
    ultima = ""
    for row in rows:
        item = caderno_pauta_v2_from_row(row)
        if item.get("arquivada") or normalize_text(item.get("status")).lower() == "arquivada":
            arquivadas += 1
        else:
            abertas += 1
        current = normalize_text(item.get("atualizado_em")) or normalize_text(item.get("criado_em")) or normalize_text(item.get("data"))
        if current and current > ultima:
            ultima = current
    return {"pautas_abertas": abertas, "arquivadas": arquivadas, "ultima_atualizacao": ultima}


def build_pauta_v2_filters(
    projeto: str = "",
    projeto_id: Optional[int] = None,
    inicio: str = "",
    fim: str = "",
    q: str = "",
    arquivadas: Optional[bool] = None,
) -> tuple[str, list[Any]]:
    filters: list[str] = []
    params: list[Any] = []
    if projeto_id:
        filters.append("projeto_id = ?")
        params.append(projeto_id)
    elif normalize_text(projeto):
        filters.append("LOWER(COALESCE(projeto, '')) = LOWER(?)")
        params.append(normalize_text(projeto))
    if inicio:
        filters.append("data >= ?")
        params.append(db_date_value(inicio))
    if fim:
        filters.append("data <= ?")
        params.append(db_date_value(fim))
    if q:
        like = f"%{normalize_text(q).lower()}%"
        filters.append("(" + " OR ".join([
            "LOWER(COALESCE(titulo, '')) LIKE ?",
            "LOWER(COALESCE(projeto, '')) LIKE ?",
            "LOWER(COALESCE(pauta, '')) LIKE ?",
            "LOWER(COALESCE(anotacoes, '')) LIKE ?",
            "LOWER(COALESCE(decisoes, '')) LIKE ?",
            "LOWER(COALESCE(proximos_passos, '')) LIKE ?",
            "LOWER(COALESCE(tags, '')) LIKE ?",
            "LOWER(COALESCE(responsaveis, '')) LIKE ?",
        ]) + ")")
        params.extend([like] * 8)
    if arquivadas is not None:
        if arquivadas:
            filters.append("(LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) IN ('1','true','t','yes','sim') OR LOWER(COALESCE(status, '')) = 'arquivada')")
        else:
            filters.append("NOT (LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) IN ('1','true','t','yes','sim') OR LOWER(COALESCE(status, '')) = 'arquivada')")
    where = " WHERE " + " AND ".join(filters) if filters else ""
    return where, params


@app.get("/api/caderno-executivo/v2/projetos")
def listar_caderno_projetos_v2(fast: bool = False):
    try:
        ensure_caderno_v2_ready()
        with get_conn() as conn:
            rows = conn.execute("SELECT * FROM caderno_projetos ORDER BY LOWER(nome)").fetchall()
            projetos = [caderno_project_from_row(row) for row in rows]
            known = {normalize_text(p.get("nome")).lower() for p in projetos}
            try:
                legacy_rows = conn.execute("SELECT DISTINCT COALESCE(projeto, '') AS projeto FROM pautas_reunioes WHERE COALESCE(projeto, '') <> ''").fetchall()
                for row in legacy_rows:
                    nome = normalize_text(row["projeto"])
                    if nome and nome.lower() not in known:
                        projetos.append({"id": None, "nome": nome, "descricao": "", "status": "Ativo", "responsavel": "", "criado_em": "", "atualizado_em": ""})
                        known.add(nome.lower())
            except Exception:
                pass
            if not fast:
                for projeto in projetos:
                    try:
                        projeto.update(caderno_project_stats(conn, projeto.get("id"), normalize_text(projeto.get("nome"))))
                    except Exception:
                        projeto.update({"pautas_abertas": 0, "arquivadas": 0, "ultima_atualizacao": ""})
            projetos.sort(key=lambda p: (normalize_text(p.get("nome")).lower()))
            return {"items": projetos}
    except Exception as exc:
        return JSONResponse(status_code=200, content={"items": [], "erro": f"Não foi possível carregar os projetos: {exc}"})


@app.post("/api/caderno-executivo/v2/projetos")
def criar_caderno_projeto_v2(payload: CadernoProjetoPayload):
    nome = normalize_text(payload.nome)
    if not nome:
        raise HTTPException(status_code=400, detail="Informe o nome do projeto.")
    ensure_caderno_v2_ready()
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM caderno_projetos WHERE LOWER(nome) = LOWER(?) LIMIT 1", (nome,)).fetchone()
        ts = now_iso()
        if existing:
            conn.execute(
                "UPDATE caderno_projetos SET descricao = ?, status = ?, responsavel = ?, atualizado_em = ? WHERE id = ?",
                (normalize_text(payload.descricao), normalize_text(payload.status) or "Ativo", normalize_text(payload.responsavel), ts, existing["id"]),
            )
            row = conn.execute("SELECT * FROM caderno_projetos WHERE id = ?", (existing["id"],)).fetchone()
        else:
            sql = "INSERT INTO caderno_projetos (nome, descricao, status, responsavel, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)"
            if using_postgres():
                sql += " RETURNING *"
            cur = conn.execute(sql, (nome, normalize_text(payload.descricao), normalize_text(payload.status) or "Ativo", normalize_text(payload.responsavel), ts, ts))
            row = cur.fetchone() if using_postgres() else conn.execute("SELECT * FROM caderno_projetos WHERE id = ?", (cur.lastrowid,)).fetchone()
        return {"mensagem": "Projeto salvo com sucesso.", "item": caderno_project_from_row(row)}


@app.get("/api/caderno-executivo/v2/pautas")
def listar_caderno_pautas_v2(
    projeto: str = "",
    projeto_id: Optional[int] = None,
    incluir_arquivadas: bool = False,
    inicio: str = "",
    fim: str = "",
    q: str = "",
    pauta_id: Optional[int] = None,
    resumo: bool = False,
):
    try:
        ensure_caderno_v2_ready()
        with get_conn() as conn:
            if pauta_id:
                row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ? LIMIT 1", (pauta_id,)).fetchone()
                return {"items": [caderno_pauta_v2_from_row(row)] if row else []}
            where, params = build_pauta_v2_filters(
                projeto=projeto,
                projeto_id=projeto_id,
                inicio=inicio,
                fim=fim,
                q=q,
                arquivadas=None if incluir_arquivadas else False,
            )
            select_cols = "*"
            if resumo:
                available = safe_get_table_columns(conn, "pautas_reunioes")
                wanted = ["id", "projeto_id", "projeto", "titulo", "data", "status", "responsaveis", "atualizado_em"]
                selected = [col for col in wanted if col in available]
                select_cols = ", ".join(selected) if selected else "*"
            rows = conn.execute(f"SELECT {select_cols} FROM pautas_reunioes {where} ORDER BY data DESC, atualizado_em DESC, id DESC LIMIT 400", tuple(params)).fetchall()
            mapper = caderno_pauta_v2_summary_from_row if resumo else caderno_pauta_v2_from_row
            return {"items": [mapper(row) for row in rows]}
    except Exception as exc:
        return JSONResponse(status_code=200, content={"items": [], "erro": f"Não foi possível carregar as pautas: {exc}"})


@app.get("/api/caderno-executivo/v2/arquivo")
def buscar_caderno_arquivo_v2(
    projeto: str = "",
    projeto_id: Optional[int] = None,
    inicio: str = "",
    fim: str = "",
    q: str = "",
):
    ensure_caderno_v2_ready()
    with get_conn() as conn:
        where, params = build_pauta_v2_filters(projeto=projeto, projeto_id=projeto_id, inicio=inicio, fim=fim, q=q, arquivadas=True)
        rows = conn.execute(f"SELECT * FROM pautas_reunioes {where} ORDER BY arquivado_em DESC, data DESC, atualizado_em DESC, id DESC LIMIT 200", tuple(params)).fetchall()
        return {"items": [caderno_pauta_v2_from_row(row) for row in rows]}


@app.post("/api/caderno-executivo/v2/pautas")
def criar_caderno_pauta_v2(payload: CadernoPautaV2Payload):
    if not normalize_text(payload.titulo):
        raise HTTPException(status_code=400, detail="Informe o título da pauta.")
    if not normalize_text(payload.data):
        raise HTTPException(status_code=400, detail="Informe a data da pauta/reunio.")
    ensure_caderno_v2_ready()
    with get_conn() as conn:
        projeto = get_or_create_caderno_project(conn, payload.projeto, responsavel=payload.responsaveis)
        ts = now_iso()
        status = normalize_text(payload.status) or "Aberta"
        arquivada = "1" if status.lower() == "arquivada" else "0"
        columns = safe_get_table_columns(conn, "pautas_reunioes")
        col_vals = {
            "titulo": normalize_text(payload.titulo),
            "data": db_date_value(payload.data),
            "pauta": normalize_text(payload.pauta),
            "anotacoes": normalize_text(payload.anotacoes),
            "status": status,
            "arquivada": arquivada,
            "criado_em": ts,
            "atualizado_em": ts,
            "arquivado_em": ts if arquivada == "1" else "",
            "atividade_id": payload.atividade_id,
            "origem": normalize_text(payload.origem) or "Manual",
            "projeto_id": projeto.get("id"),
            "projeto": projeto.get("nome"),
            "tipo": normalize_text(payload.tipo) or "Pauta",
            "decisoes": normalize_text(payload.decisoes),
            "proximos_passos": normalize_text(payload.proximos_passos),
            "responsaveis": normalize_text(payload.responsaveis),
            "tags": normalize_text(payload.tags),
        }
        insert_cols = [col for col in col_vals if col in columns]
        placeholders = ", ".join(["?"] * len(insert_cols))
        sql = f"INSERT INTO pautas_reunioes ({', '.join(insert_cols)}) VALUES ({placeholders})"
        if using_postgres():
            sql += " RETURNING id"
        cur = conn.execute(sql, tuple(col_vals[col] for col in insert_cols))
        pauta_id = int(cur.fetchone()["id"]) if using_postgres() else int(cur.lastrowid)
        row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
        return {"mensagem": "Pauta criada com sucesso.", "id": pauta_id, "item": caderno_pauta_v2_from_row(row)}


@app.put("/api/caderno-executivo/v2/pautas/{pauta_id}")
def atualizar_caderno_pauta_v2(pauta_id: int, payload: CadernoPautaV2Payload):
    ensure_caderno_v2_ready()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pauta no encontrada.")
        projeto = get_or_create_caderno_project(conn, payload.projeto, responsavel=payload.responsaveis)
        ts = now_iso()
        status = normalize_text(payload.status) or "Aberta"
        arquivada = "1" if status.lower() == "arquivada" else "0"
        columns = safe_get_table_columns(conn, "pautas_reunioes")
        col_vals = {
            "titulo": normalize_text(payload.titulo),
            "data": db_date_value(payload.data),
            "pauta": normalize_text(payload.pauta),
            "anotacoes": normalize_text(payload.anotacoes),
            "status": status,
            "arquivada": arquivada,
            "atualizado_em": ts,
            "arquivado_em": ts if arquivada == "1" else "",
            "atividade_id": payload.atividade_id,
            "origem": normalize_text(payload.origem) or "Manual",
            "projeto_id": projeto.get("id"),
            "projeto": projeto.get("nome"),
            "tipo": normalize_text(payload.tipo) or "Pauta",
            "decisoes": normalize_text(payload.decisoes),
            "proximos_passos": normalize_text(payload.proximos_passos),
            "responsaveis": normalize_text(payload.responsaveis),
            "tags": normalize_text(payload.tags),
        }
        pairs = []
        vals = []
        for col, val in col_vals.items():
            if col in columns:
                pairs.append(f"{col} = ?")
                vals.append(val)
        vals.append(pauta_id)
        conn.execute(f"UPDATE pautas_reunioes SET {', '.join(pairs)} WHERE id = ?", tuple(vals))
        row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
        return {"mensagem": "Pauta atualizada com sucesso.", "id": pauta_id, "item": caderno_pauta_v2_from_row(row)}


@app.patch("/api/caderno-executivo/v2/pautas/{pauta_id}/arquivar")
def arquivar_caderno_pauta_v2(pauta_id: int):
    ensure_caderno_v2_ready()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pauta no encontrada.")
        columns = safe_get_table_columns(conn, "pautas_reunioes")
        ts = now_iso()
        pairs = []
        vals = []
        for col, val in [("status", "Arquivada"), ("arquivada", "1"), ("arquivado_em", ts), ("atualizado_em", ts)]:
            if col in columns:
                pairs.append(f"{col} = ?")
                vals.append(val)
        vals.append(pauta_id)
        conn.execute(f"UPDATE pautas_reunioes SET {', '.join(pairs)} WHERE id = ?", tuple(vals))
        return {"mensagem": "Pauta arquivada com sucesso.", "id": pauta_id}


@app.patch("/api/caderno-executivo/v2/pautas/{pauta_id}/reabrir")
def reabrir_caderno_pauta_v2(pauta_id: int):
    ensure_caderno_v2_ready()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pauta no encontrada.")
        columns = safe_get_table_columns(conn, "pautas_reunioes")
        ts = now_iso()
        pairs = []
        vals = []
        for col, val in [("status", "Aberta"), ("arquivada", "0"), ("arquivado_em", ""), ("atualizado_em", ts)]:
            if col in columns:
                pairs.append(f"{col} = ?")
                vals.append(val)
        vals.append(pauta_id)
        conn.execute(f"UPDATE pautas_reunioes SET {', '.join(pairs)} WHERE id = ?", tuple(vals))
        return {"mensagem": "Pauta reaberta com sucesso.", "id": pauta_id}


@app.delete("/api/caderno-executivo/v2/pautas/{pauta_id}")
def excluir_caderno_pauta_v2(pauta_id: int):
    ensure_caderno_v2_ready()
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM pautas_reunioes WHERE id = ?", (pauta_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pauta no encontrada.")
        conn.execute("DELETE FROM pautas_reunioes WHERE id = ?", (pauta_id,))
        return {"mensagem": "Pauta excluda com sucesso.", "id": pauta_id}


class AgendaRecoverySnapshot(BaseModel):
    id: str = ""
    atividade_id: str = ""
    outlook_entry_id: str = ""
    titulo: str = ""
    projeto: str = ""
    tipo: str = "Reunião"
    data: str = ""
    hora: str = ""
    status: str = "Planejada"
    descricao: str = ""
    responsaveis: str = ""
    origem: str = "Recuperação"
    fonte: str = "Recuperação"


class AgendaRecoveryRequest(BaseModel):
    items: list[AgendaRecoverySnapshot] = Field(default_factory=list)
    limpar_ocultos: bool = True
    tornar_visivel: bool = True


def agenda_recovery_row_exists(conn: Any, item: AgendaRecoverySnapshot) -> bool:
    entry_id = normalize_text(item.outlook_entry_id)
    titulo = normalize_text(item.titulo)
    data_ref = normalize_db_date(item.data)
    hora = normalize_text(item.hora)[:5]
    try:
        if entry_id:
            row = conn.execute("SELECT id FROM atividades WHERE outlook_entry_id = ? LIMIT 1", (entry_id,)).fetchone()
            if row:
                return True
        if titulo and data_ref:
            if hora:
                row = conn.execute(
                    "SELECT id FROM atividades WHERE titulo = ? AND data = ? AND substr(cast(hora_inicio as text), 1, 5) = ? LIMIT 1",
                    (titulo, db_date_value(data_ref), hora),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT id FROM atividades WHERE titulo = ? AND data = ? LIMIT 1",
                    (titulo, db_date_value(data_ref)),
                ).fetchone()
            return bool(row)
    except Exception:
        return False
    return False


def agenda_recovery_insert_snapshot(conn: Any, item: AgendaRecoverySnapshot) -> bool:
    titulo = normalize_text(item.titulo)
    data_ref = normalize_db_date(item.data)
    if not titulo or not data_ref:
        return False
    if agenda_recovery_row_exists(conn, item):
        return False
    timestamp = now_iso()
    tipo = normalize_text(item.tipo) or "Reunião"
    hora = normalize_text(item.hora)[:5]
    projeto = normalize_text(item.projeto)
    pessoas = normalize_text(item.responsaveis)
    descricao = normalize_text(item.descricao)
    outlook_entry_id = normalize_text(item.outlook_entry_id)
    status = "Planejada"
    fonte = "Recuperação"
    try:
        columns = table_columns(conn, "atividades")
    except Exception:
        columns = set()
    base = {
        "data": db_date_value(data_ref),
        "hora_inicio": db_time_value(hora),
        "hora_fim": "",
        "titulo": titulo,
        "tipo": tipo,
        "status": status,
        "prioridade": "Média",
        "projeto": projeto,
        "pessoas": pessoas,
        "outlook_emails": "",
        "descricao": descricao,
        "anotacoes": "",
        "objetivo": "",
        "pauta": "",
        "decisao_esperada": "",
        "checklist": "",
        "proximo_passo": "",
        "teams_link": "",
        "fonte": fonte,
        "outlook_entry_id": outlook_entry_id,
        "recorrente": 0,
        "frequencia_recorrencia": "",
        "ocorrencias_recorrencia": 1,
        "recorrencia_grupo": "",
        "recorrencia_indice": 0,
        "arquivada": 0,
        "arquivado_em": "",
        "criado_em": timestamp,
        "atualizado_em": timestamp,
    }
    payload = {k: v for k, v in base.items() if not columns or k in columns}
    cols = list(payload.keys())
    placeholders = ", ".join(["?"] * len(cols))
    sql = f"INSERT INTO atividades ({', '.join(cols)}) VALUES ({placeholders})"
    conn.execute(sql, tuple(payload[c] for c in cols))
    return True


@app.post("/api/agenda/recuperar-ocultos")
def recuperar_ocultos_agenda():
    """Remove bloqueios criados pela correção e reabre cards arquivados.

    Use apenas para recuperação depois de uma correção agressiva: limpa a tabela
    agenda_excluidas e tira atividades de Arquivada/Concluída/Cancelada para que
    voltem a aparecer na linha do dia e nas buscas.
    """
    init_db()
    with get_conn() as conn:
        deleted_hidden = 0
        reopened = 0
        try:
            cur = conn.execute("DELETE FROM agenda_excluidas")
            deleted_hidden = int(getattr(cur, "rowcount", 0) or 0)
        except Exception:
            deleted_hidden = 0
        try:
            cur = conn.execute(
                """
                UPDATE atividades
                   SET status = 'Planejada', arquivada = 0, arquivado_em = '', atualizado_em = ?
                 WHERE LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) IN ('1', 'true', 't', 'yes', 'sim')
                    OR LOWER(COALESCE(status, '')) IN ('arquivada', 'concluida', 'concluída', 'concluda', 'cancelada', 'cancelado', 'finalizada')
                """,
                (now_iso(),),
            )
            reopened = int(getattr(cur, "rowcount", 0) or 0)
        except Exception:
            cur = conn.execute(
                """
                UPDATE atividades
                   SET status = 'Planejada', atualizado_em = ?
                 WHERE LOWER(COALESCE(status, '')) IN ('arquivada', 'concluida', 'concluída', 'concluda', 'cancelada', 'cancelado', 'finalizada')
                """,
                (now_iso(),),
            )
            reopened = int(getattr(cur, "rowcount", 0) or 0)
    return {"mensagem": "Recuperação executada.", "ocultos_removidos": deleted_hidden, "atividades_reabertas": reopened}


def recovery_scalar(value: Any) -> str:
    """Converte valores vindos do localStorage em texto seguro.

    Alguns snapshots antigos gravaram arrays/objetos em campos como projeto,
    responsaveis ou status. Se o endpoint usa Pydantic estrito, o FastAPI
    devolve detail=[{...}] e a tela mostra [object Object]. Esta função aceita
    esses formatos e preserva o máximo de informação recuperável.
    """
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float, bool)):
        return str(value)
    if isinstance(value, list):
        parts = [recovery_scalar(v) for v in value]
        return ", ".join([p for p in parts if p])
    if isinstance(value, dict):
        for key in ("nome", "name", "titulo", "title", "label", "value", "text", "email"):
            if key in value and value.get(key) not in (None, ""):
                return recovery_scalar(value.get(key))
        try:
            return json.dumps(value, ensure_ascii=False)
        except Exception:
            return str(value)
    return str(value)


def recovery_snapshot_from_any(raw: Any) -> AgendaRecoverySnapshot | None:
    if not isinstance(raw, dict):
        return None
    def pick(*names: str) -> str:
        for name in names:
            if name in raw and raw.get(name) not in (None, ""):
                return recovery_scalar(raw.get(name))
        return ""
    item = AgendaRecoverySnapshot(
        id=pick("id"),
        atividade_id=pick("atividade_id", "activity_id"),
        outlook_entry_id=pick("outlook_entry_id", "entry_id", "outlookId", "outlook_id"),
        titulo=pick("titulo", "title", "assunto", "subject", "nome"),
        projeto=pick("projeto", "project"),
        tipo=pick("tipo", "type") or "Reunião",
        data=pick("data", "date", "start_date", "card_data"),
        hora=pick("hora", "hora_inicio", "time", "start_time"),
        status=pick("status") or "Planejada",
        descricao=pick("descricao", "description", "body", "observacao"),
        responsaveis=pick("responsaveis", "pessoas", "participantes", "attendees"),
        origem=pick("origem", "source") or "Recuperação",
        fonte=pick("fonte", "source") or "Recuperação",
    )
    return item


@app.post("/api/agenda/recuperar-localstorage")
def recuperar_agenda_localstorage(payload: dict[str, Any]):
    """Recria cards a partir dos snapshots salvos no navegador.

    Aceita payload flexível para recuperar snapshots antigos do localStorage,
    inclusive quando campos vierem como objetos/arrays.
    """
    init_db()
    raw_items = payload.get("items", []) if isinstance(payload, dict) else []
    if not isinstance(raw_items, list):
        raw_items = []
    limpar_ocultos = bool(payload.get("limpar_ocultos", True)) if isinstance(payload, dict) else True
    tornar_visivel = bool(payload.get("tornar_visivel", True)) if isinstance(payload, dict) else True
    parsed_items = []
    invalidos = 0
    for raw in raw_items[:1000]:
        item = recovery_snapshot_from_any(raw)
        if item is None:
            invalidos += 1
        else:
            parsed_items.append(item)
    inserted = 0
    skipped = 0
    with get_conn() as conn:
        if limpar_ocultos:
            try:
                conn.execute("DELETE FROM agenda_excluidas")
            except Exception:
                pass
        if tornar_visivel:
            try:
                conn.execute(
                    """
                    UPDATE atividades
                       SET status = 'Planejada', arquivada = 0, arquivado_em = '', atualizado_em = ?
                     WHERE LOWER(COALESCE(CAST(arquivada AS TEXT), '0')) IN ('1', 'true', 't', 'yes', 'sim')
                        OR LOWER(COALESCE(status, '')) IN ('arquivada', 'concluida', 'concluída', 'concluda', 'cancelada', 'cancelado', 'finalizada')
                    """,
                    (now_iso(),),
                )
            except Exception:
                conn.execute(
                    """
                    UPDATE atividades
                       SET status = 'Planejada', atualizado_em = ?
                     WHERE LOWER(COALESCE(status, '')) IN ('arquivada', 'concluida', 'concluída', 'concluda', 'cancelada', 'cancelado', 'finalizada')
                    """,
                    (now_iso(),),
                )
        for item in parsed_items:
            try:
                if agenda_recovery_insert_snapshot(conn, item):
                    inserted += 1
                else:
                    skipped += 1
            except Exception:
                skipped += 1
    return {
        "mensagem": "Importação de recuperação concluída.",
        "snapshots_recebidos": len(raw_items),
        "snapshots_validos": len(parsed_items),
        "invalidos": invalidos,
        "inseridos": inserted,
        "ignorados_ou_duplicados": skipped,
    }


# --- HOTFIX: criação/edição persistente de cards da Agenda Executiva ---
@app.post("/api/agenda/salvar-card")
def salvar_card_agenda_executiva(payload: dict[str, Any]):
    """Cria ou atualiza um card manual da Agenda Executiva de forma direta.

    Este endpoint é intencionalmente tolerante ao payload vindo do front para
    eliminar o falso positivo de "salvo na tela, mas não salvo no banco".
    Ele retorna o card já lido da tabela atividades, sem depender das rotas de
    busca/filtros usadas na linha do dia.
    """
    init_db()

    def clean(value: Any, default: str = "") -> str:
        value = normalize_text(value)
        return value if value else default

    titulo = clean(payload.get("titulo") or payload.get("title"), "Novo item")
    projeto = clean(payload.get("projeto") or payload.get("project"), "Projeto não informado")
    tipo = clean(payload.get("tipo") or payload.get("type"), "Tarefa")
    status = clean(payload.get("status"), "Em andamento")
    prioridade = clean(payload.get("prioridade") or payload.get("priority"), "Média")
    data_value = normalize_db_date(payload.get("data") or payload.get("date") or date.today().isoformat())
    hora_inicio = clean(payload.get("hora_inicio") or payload.get("hora") or "")[:5]
    pessoas = clean(payload.get("pessoas") or payload.get("responsaveis") or payload.get("responsáveis") or "")
    descricao = clean(payload.get("descricao") or payload.get("descrição") or payload.get("anotacoes") or payload.get("anotações") or "")
    origem = clean(payload.get("origem") or payload.get("fonte"), "Agenda Executiva")
    outlook_entry_id = clean(payload.get("outlook_entry_id") or payload.get("entry_id"), "")
    linked_entity_type = clean(payload.get("linked_entity_type"), "")
    linked_entity_label = clean(payload.get("linked_entity_label"), "")
    try:
        linked_entity_id = int(payload.get("linked_entity_id") or 0)
    except Exception:
        linked_entity_id = 0
    try:
        linked_acompanhamento_id = int(payload.get("linked_acompanhamento_id") or 0)
    except Exception:
        linked_acompanhamento_id = 0
    if linked_entity_type != "acompanhamento_pendencia":
        linked_entity_type = ""
        linked_entity_id = 0
        linked_entity_label = ""
        linked_acompanhamento_id = 0

    if not titulo:
        raise HTTPException(status_code=400, detail="Título obrigatório para salvar o card.")
    parse_date(data_value)

    raw_id = clean(payload.get("atividade_id") or payload.get("id"), "")
    atividade_id: Optional[int] = None
    if raw_id.isdigit():
        atividade_id = int(raw_id)

    timestamp = now_iso()
    with get_conn() as conn:
        if linked_entity_type == "acompanhamento_pendencia" and linked_entity_id:
            linked_row = conn.execute("SELECT id, atividade_id, descricao FROM acompanhamento_pendencias WHERE id = ?", (linked_entity_id,)).fetchone()
            if not linked_row:
                raise HTTPException(status_code=400, detail="A pendência selecionada não existe mais.")
            linked_data = dict(linked_row)
            real_acomp_id = int(linked_data.get("atividade_id") or 0)
            if linked_acompanhamento_id and real_acomp_id != linked_acompanhamento_id:
                raise HTTPException(status_code=400, detail="A pendência selecionada não pertence ao projeto informado.")
            linked_acompanhamento_id = real_acomp_id
            if not linked_entity_label:
                linked_entity_label = normalize_text(linked_data.get("descricao"))
        if atividade_id:
            existing = conn.execute("SELECT id FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE atividades
                       SET data = ?, hora_inicio = ?, titulo = ?, tipo = ?, status = ?, prioridade = ?,
                           projeto = ?, pessoas = ?, descricao = ?, pauta = ?, fonte = ?,
                           outlook_entry_id = ?, linked_entity_type = ?, linked_entity_id = ?,
                           linked_entity_label = ?, linked_acompanhamento_id = ?,
                           arquivada = 0, atualizado_em = ?
                     WHERE id = ?
                    """,
                    (
                        db_date_value(data_value),
                        db_time_value(hora_inicio),
                        titulo,
                        tipo,
                        status,
                        prioridade,
                        projeto,
                        pessoas,
                        descricao,
                        descricao,
                        origem,
                        outlook_entry_id,
                        linked_entity_type,
                        linked_entity_id,
                        linked_entity_label,
                        linked_acompanhamento_id,
                        timestamp,
                        atividade_id,
                    ),
                )
            else:
                atividade_id = None

        if not atividade_id:
            sql = """
                INSERT INTO atividades (
                    data, hora_inicio, hora_fim, titulo, tipo, status, prioridade,
                    projeto, pessoas, outlook_emails, descricao, objetivo, pauta,
                    decisao_esperada, checklist, proximo_passo, teams_link,
                    recorrente, frequencia_recorrencia, ocorrencias_recorrencia,
                    recorrencia_grupo, recorrencia_indice, fonte, outlook_entry_id,
                    linked_entity_type, linked_entity_id, linked_entity_label, linked_acompanhamento_id,
                    arquivada, criado_em, atualizado_em
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """
            if using_postgres():
                sql += " RETURNING id"
            cur = conn.execute(
                sql,
                (
                    db_date_value(data_value),
                    db_time_value(hora_inicio),
                    db_time_value(""),
                    titulo,
                    tipo,
                    status,
                    prioridade,
                    projeto,
                    pessoas,
                    "",
                    descricao,
                    "",
                    descricao,
                    "",
                    "",
                    "",
                    "",
                    0,
                    "",
                    1,
                    "",
                    0,
                    origem,
                    outlook_entry_id,
                    linked_entity_type,
                    linked_entity_id,
                    linked_entity_label,
                    linked_acompanhamento_id,
                    0,
                    timestamp,
                    timestamp,
                ),
            )
            if using_postgres():
                row = cur.fetchone()
                atividade_id = int(row["id"])
            else:
                atividade_id = int(cur.lastrowid)

        # remove bloqueios antigos por id local para o card recém-salvo não sumir
        candidates = [str(atividade_id), f"id:{atividade_id}", f"atividade:{atividade_id}"]
        placeholders = ", ".join(["?"] * len(candidates))
        try:
            conn.execute(f"DELETE FROM agenda_excluidas WHERE entry_id IN ({placeholders})", tuple(candidates))
        except Exception:
            pass

        # Evita duplicidade persistente de cards manuais criados mais de uma vez.
        # Preserva o registro atual e remove copias manuais equivalentes do mesmo titulo/data/projeto,
        # inclusive quando o projeto veio como "Projeto no informado" ou "Projeto não informado".
        try:
            dup_rows = conn.execute(
                """
                SELECT * FROM atividades
                 WHERE data = ?
                   AND LOWER(TRIM(COALESCE(titulo, ''))) = LOWER(TRIM(?))
                 ORDER BY id DESC
                """,
                (db_date_value(data_value), titulo),
            ).fetchall()
            current_project_key = _agenda_dedupe_project(projeto)
            delete_ids = []
            for r in dup_rows:
                rid = int(r["id"])
                if rid == int(atividade_id):
                    continue
                item = row_to_item(r)
                if normalize_text(item.get("outlook_entry_id")):
                    continue
                if _agenda_dedupe_project(item.get("projeto")) == current_project_key:
                    delete_ids.append(rid)
            if delete_ids:
                placeholders = ",".join(["?"] * len(delete_ids))
                conn.execute(f"DELETE FROM atividades WHERE id IN ({placeholders})", tuple(delete_ids))
        except Exception:
            pass

        try:
            extra_pairs = []
            extra_values: list[Any] = []
            for col in ("usuario_login", "criado_por_login", "delegado_para_login"):
                if col in payload:
                    extra_pairs.append(f"{col} = ?")
                    extra_values.append(normalize_text(payload.get(col)))
            if extra_pairs:
                extra_values.append(atividade_id)
                conn.execute(f"UPDATE atividades SET {', '.join(extra_pairs)} WHERE id = ?", tuple(extra_values))
        except Exception:
            pass

        saved = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not saved:
            raise HTTPException(status_code=500, detail="Card foi inserido, mas não foi relido do banco.")
        item = row_to_item(saved)

    return {"ok": True, "id": atividade_id, "item": item, "mensagem": "Card salvo no banco."}








class AcompanhamentoRiscoPayload(BaseModel):
    risco: str = ''
    probabilidade: str = 'Média'
    impacto: str = 'Médio'
    resposta: str = ''
    responsavel: str = ''
    prazo: str = ''
    status: str = 'Aberto'


class AcompanhamentoDecisaoPayload(BaseModel):
    decisao: str = ''
    responsavel: str = ''
    prazo: str = ''
    status: str = 'Pendente'
    decisao_tomada: str = ''


class AcompanhamentoDependenciaPayload(BaseModel):
    tipo_origem: str = 'Pendência'
    origem_id: int = 0
    tipo_destino: str = 'Marco'
    destino_id: int = 0
    descricao: str = ''
    responsavel: str = ''
    status: str = 'Ativa'


def _insert_and_return_id(conn: Any, sql: str, params: tuple[Any, ...]) -> int:
    if using_postgres():
        row=conn.execute(sql+' RETURNING id',params).fetchone()
        return int(row['id'])
    cur=conn.execute(sql,params)
    return int(cur.lastrowid)


@app.get('/api/acompanhamentos/{atividade_id}/riscos')
def listar_riscos_acompanhamento(atividade_id: int):
    init_db()
    with get_conn() as conn:
        rows=conn.execute(f"SELECT * FROM acompanhamento_riscos WHERE atividade_id = ? AND {_active_db_clause()} ORDER BY CASE criticidade WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Média' THEN 2 ELSE 3 END, id DESC",(atividade_id,)).fetchall()
    items=[_risk_to_dict(r) for r in rows]
    return {'ok':True,'items':items,'total':len(items)}


@app.post('/api/acompanhamentos/{atividade_id}/riscos')
def criar_risco_acompanhamento(atividade_id: int, payload: AcompanhamentoRiscoPayload):
    init_db(); risco=normalize_text(payload.risco).strip()
    if not risco: raise HTTPException(status_code=400, detail='Descreva o risco.')
    prob=_norm_risk_probability(payload.probabilidade); imp=_norm_risk_impact(payload.impacto); crit=_risk_criticality(prob,imp)
    prazo=normalize_text(payload.prazo)[:10] or None; ts=now_iso()
    with get_conn() as conn:
        rid=_insert_and_return_id(conn,"INSERT INTO acompanhamento_riscos (atividade_id,risco,probabilidade,impacto,criticidade,resposta,responsavel,prazo,status,ativo,criado_em,atualizado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (atividade_id,risco,prob,imp,crit,normalize_text(payload.resposta),normalize_text(payload.responsavel),db_date_value(prazo),normalize_text(payload.status) or 'Aberto',True if using_postgres() else 1,ts,ts))
        row=conn.execute('SELECT * FROM acompanhamento_riscos WHERE id = ?',(rid,)).fetchone()
    return {'ok':True,'item':_risk_to_dict(row)}


@app.put('/api/acompanhamentos/riscos/{risco_id}')
def atualizar_risco_acompanhamento(risco_id: int, payload: AcompanhamentoRiscoPayload):
    init_db(); risco=normalize_text(payload.risco).strip()
    if not risco: raise HTTPException(status_code=400, detail='Descreva o risco.')
    prob=_norm_risk_probability(payload.probabilidade); imp=_norm_risk_impact(payload.impacto); crit=_risk_criticality(prob,imp); prazo=normalize_text(payload.prazo)[:10] or None
    with get_conn() as conn:
        if not conn.execute('SELECT id FROM acompanhamento_riscos WHERE id = ?',(risco_id,)).fetchone(): raise HTTPException(status_code=404,detail='Risco não encontrado.')
        conn.execute('UPDATE acompanhamento_riscos SET risco=?,probabilidade=?,impacto=?,criticidade=?,resposta=?,responsavel=?,prazo=?,status=?,atualizado_em=? WHERE id=?',
            (risco,prob,imp,crit,normalize_text(payload.resposta),normalize_text(payload.responsavel),db_date_value(prazo),normalize_text(payload.status) or 'Aberto',now_iso(),risco_id))
        row=conn.execute('SELECT * FROM acompanhamento_riscos WHERE id = ?',(risco_id,)).fetchone()
    return {'ok':True,'item':_risk_to_dict(row)}


@app.delete('/api/acompanhamentos/riscos/{risco_id}')
def excluir_risco_acompanhamento(risco_id: int):
    init_db()
    with get_conn() as conn:
        conn.execute('UPDATE acompanhamento_riscos SET ativo = ?, atualizado_em = ? WHERE id = ?', (False if using_postgres() else 0,now_iso(),risco_id))
    return {'ok':True,'id':risco_id}


@app.get('/api/acompanhamentos/{atividade_id}/decisoes')
def listar_decisoes_acompanhamento(atividade_id: int):
    init_db()
    with get_conn() as conn:
        rows=conn.execute(f"SELECT * FROM acompanhamento_decisoes WHERE atividade_id = ? AND {_active_db_clause()} ORDER BY CASE status WHEN 'Pendente' THEN 0 WHEN 'Em análise' THEN 1 WHEN 'Decidida' THEN 2 ELSE 3 END, COALESCE(prazo,'9999-12-31'), id DESC",(atividade_id,)).fetchall()
    items=[_decision_to_dict(r) for r in rows]
    return {'ok':True,'items':items,'total':len(items)}


@app.post('/api/acompanhamentos/{atividade_id}/decisoes')
def criar_decisao_acompanhamento(atividade_id: int, payload: AcompanhamentoDecisaoPayload):
    init_db(); decisao=normalize_text(payload.decisao).strip()
    if not decisao: raise HTTPException(status_code=400,detail='Descreva a decisão necessária.')
    status=normalize_text(payload.status) or 'Pendente'; tomada=normalize_text(payload.decisao_tomada); ts=now_iso(); decidido=ts if status=='Decidida' else None; prazo=normalize_text(payload.prazo)[:10] or None
    if status=='Decidida' and not tomada: raise HTTPException(status_code=400,detail='Registre a decisão tomada.')
    with get_conn() as conn:
        did=_insert_and_return_id(conn,"INSERT INTO acompanhamento_decisoes (atividade_id,decisao,responsavel,prazo,status,decisao_tomada,decidido_em,ativo,criado_em,atualizado_em) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (atividade_id,decisao,normalize_text(payload.responsavel),db_date_value(prazo),status,tomada,decidido,True if using_postgres() else 1,ts,ts))
        row=conn.execute('SELECT * FROM acompanhamento_decisoes WHERE id = ?',(did,)).fetchone()
    return {'ok':True,'item':_decision_to_dict(row)}


@app.put('/api/acompanhamentos/decisoes/{decisao_id}')
def atualizar_decisao_acompanhamento(decisao_id: int, payload: AcompanhamentoDecisaoPayload):
    init_db(); decisao=normalize_text(payload.decisao).strip()
    if not decisao: raise HTTPException(status_code=400,detail='Descreva a decisão necessária.')
    status=normalize_text(payload.status) or 'Pendente'; tomada=normalize_text(payload.decisao_tomada); prazo=normalize_text(payload.prazo)[:10] or None
    if status=='Decidida' and not tomada: raise HTTPException(status_code=400,detail='Registre a decisão tomada.')
    with get_conn() as conn:
        old=conn.execute('SELECT * FROM acompanhamento_decisoes WHERE id = ?',(decisao_id,)).fetchone()
        if not old: raise HTTPException(status_code=404,detail='Decisão não encontrada.')
        decidido=dict(old).get('decidido_em')
        if status=='Decidida' and not decidido: decidido=now_iso()
        if status!='Decidida': decidido=None
        conn.execute('UPDATE acompanhamento_decisoes SET decisao=?,responsavel=?,prazo=?,status=?,decisao_tomada=?,decidido_em=?,atualizado_em=? WHERE id=?',
            (decisao,normalize_text(payload.responsavel),db_date_value(prazo),status,tomada,decidido,now_iso(),decisao_id))
        row=conn.execute('SELECT * FROM acompanhamento_decisoes WHERE id = ?',(decisao_id,)).fetchone()
    return {'ok':True,'item':_decision_to_dict(row)}


@app.delete('/api/acompanhamentos/decisoes/{decisao_id}')
def excluir_decisao_acompanhamento(decisao_id: int):
    init_db()
    with get_conn() as conn: conn.execute('UPDATE acompanhamento_decisoes SET ativo=?, atualizado_em=? WHERE id=?',(False if using_postgres() else 0,now_iso(),decisao_id))
    return {'ok':True,'id':decisao_id}


@app.get('/api/acompanhamentos/{atividade_id}/dependencias')
def listar_dependencias_acompanhamento(atividade_id: int):
    init_db()
    with get_conn() as conn:
        rows=conn.execute(f"SELECT * FROM acompanhamento_dependencias WHERE atividade_id=? AND {_active_db_clause()} ORDER BY CASE status WHEN 'Ativa' THEN 0 ELSE 1 END,id DESC",(atividade_id,)).fetchall()
        items=[_dependency_to_dict(conn,r) for r in rows]
    return {'ok':True,'items':items,'total':len(items)}


@app.post('/api/acompanhamentos/{atividade_id}/dependencias')
def criar_dependencia_acompanhamento(atividade_id: int, payload: AcompanhamentoDependenciaPayload):
    init_db(); ts=now_iso()
    if not _parse_positive_int(payload.destino_id): raise HTTPException(status_code=400,detail='Selecione o item impactado pela dependência.')
    with get_conn() as conn:
        did=_insert_and_return_id(conn,"INSERT INTO acompanhamento_dependencias (atividade_id,tipo_origem,origem_id,tipo_destino,destino_id,descricao,responsavel,status,ativo,criado_em,atualizado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (atividade_id,normalize_text(payload.tipo_origem) or 'Pendência',_parse_positive_int(payload.origem_id) or None,normalize_text(payload.tipo_destino) or 'Marco',_parse_positive_int(payload.destino_id),normalize_text(payload.descricao),normalize_text(payload.responsavel),normalize_text(payload.status) or 'Ativa',True if using_postgres() else 1,ts,ts))
        row=conn.execute('SELECT * FROM acompanhamento_dependencias WHERE id=?',(did,)).fetchone(); item=_dependency_to_dict(conn,row)
    return {'ok':True,'item':item}


@app.put('/api/acompanhamentos/dependencias/{dep_id}')
def atualizar_dependencia_acompanhamento(dep_id: int, payload: AcompanhamentoDependenciaPayload):
    init_db()
    with get_conn() as conn:
        if not conn.execute('SELECT id FROM acompanhamento_dependencias WHERE id=?',(dep_id,)).fetchone(): raise HTTPException(status_code=404,detail='Dependência não encontrada.')
        conn.execute('UPDATE acompanhamento_dependencias SET tipo_origem=?,origem_id=?,tipo_destino=?,destino_id=?,descricao=?,responsavel=?,status=?,atualizado_em=? WHERE id=?',
            (normalize_text(payload.tipo_origem) or 'Pendência',_parse_positive_int(payload.origem_id) or None,normalize_text(payload.tipo_destino) or 'Marco',_parse_positive_int(payload.destino_id) or None,normalize_text(payload.descricao),normalize_text(payload.responsavel),normalize_text(payload.status) or 'Ativa',now_iso(),dep_id))
        row=conn.execute('SELECT * FROM acompanhamento_dependencias WHERE id=?',(dep_id,)).fetchone(); item=_dependency_to_dict(conn,row)
    return {'ok':True,'item':item}


@app.delete('/api/acompanhamentos/dependencias/{dep_id}')
def excluir_dependencia_acompanhamento(dep_id: int):
    init_db()
    with get_conn() as conn: conn.execute('UPDATE acompanhamento_dependencias SET ativo=?,atualizado_em=? WHERE id=?',(False if using_postgres() else 0,now_iso(),dep_id))
    return {'ok':True,'id':dep_id}


def _portfolio_active_ids(conn: Any) -> set[int]:
    rows=conn.execute("SELECT id,status,arquivada FROM atividades WHERE tipo='Acompanhamento'").fetchall()
    pref_rows=conn.execute("SELECT acompanhamento_id,tags FROM acompanhamento_painel_preferencias").fetchall()
    prefs={int(dict(r).get('acompanhamento_id') or 0):dict(r).get('tags') for r in pref_rows}
    active=set()
    for row in rows:
        d=dict(row); aid=int(d.get('id') or 0)
        if not _is_project_active_row(d): continue
        raw=prefs.get(aid)
        try:
            tags=json.loads(raw) if isinstance(raw,str) and raw.strip() else (raw if isinstance(raw,list) else [])
        except Exception:
            tags=[]
        low={normalize_text(x).lower() for x in tags}
        if low & {'descoberta','backlog','pausado','descartado'}: continue
        active.add(aid)
    return active


def _is_project_active_row(d: dict[str, Any]) -> bool:
    status=normalize_text(d.get('status')).lower(); archived=normalize_text(d.get('arquivada')).lower()
    return status not in {'cancelado','cancelada','concluído','concluido','arquivado','arquivada','finalizado','finalizada'} and archived not in {'1','true','t','yes','sim','s'}


@app.get('/api/acompanhamentos/portfolio/proximos-marcos')
def proximos_marcos_portfolio(dias: int = Query(15, ge=1, le=120)):
    init_db(); hoje=date.today(); limite=(hoje+timedelta(days=dias)).isoformat(); hoje_s=hoje.isoformat()
    with get_conn() as conn:
        active_ids=_portfolio_active_ids(conn)
        rows=conn.execute(f"""SELECT m.*,a.titulo AS projeto_titulo,a.projeto AS projeto_nome,a.status AS projeto_status,a.arquivada AS projeto_arquivada,
          (SELECT COUNT(*) FROM acompanhamento_marcos_reprogramacoes r WHERE r.marco_id=m.id) AS reprogramacoes
          FROM acompanhamento_marcos m JOIN atividades a ON a.id=m.atividade_id
          WHERE {_active_db_clause('m')} AND COALESCE(m.data_fim,'')<>'' AND LOWER(COALESCE(m.status,'')) NOT IN ('concluído','concluido')
          ORDER BY m.data_fim ASC""").fetchall()
    atrasados=[]; proximos=[]
    for r in rows:
        d=dict(r)
        if int(d.get('atividade_id') or 0) not in active_ids: continue
        item={'id':int(d.get('id') or 0),'atividade_id':int(d.get('atividade_id') or 0),'projeto':normalize_text(d.get('projeto_nome')) or normalize_text(d.get('projeto_titulo')),'marco':normalize_text(d.get('marco')),'status':normalize_text(d.get('status')),'data_fim':normalize_db_date(d.get('data_fim'))[:10],'reprogramacoes':int(d.get('reprogramacoes') or 0)}
        if item['data_fim'] < hoje_s: atrasados.append(item)
        elif item['data_fim'] <= limite: proximos.append(item)
    return {'ok':True,'dias':dias,'atrasados':atrasados,'proximos':proximos,'total_atrasados':len(atrasados),'total_proximos':len(proximos)}


def _strip_html_text(value: Any) -> str:
    raw=normalize_text(value)
    raw=re.sub(r'<br\\s*/?>','\\n',raw,flags=re.I)
    raw=re.sub(r'</p\\s*>','\\n',raw,flags=re.I)
    raw=re.sub(r'<[^>]+>',' ',raw)
    raw=re.sub(r'\\s+',' ',raw).strip()
    return raw


def _report_iso_date(value: Any) -> str:
    raw = normalize_text(value).strip()
    if not raw:
        return ''
    if re.match(r'^\d{4}-\d{2}-\d{2}', raw):
        return raw[:10]
    m = re.search(r'(\d{2})/(\d{2})/(\d{4})', raw)
    if m:
        return f'{m.group(3)}-{m.group(2)}-{m.group(1)}'
    return ''


def _report_meta_attr(raw_html: Any, attr: str) -> str:
    raw = str(raw_html or '')
    meta = re.search(r'<section[^>]*data-acomp-meta=["\']1["\'][^>]*>', raw, flags=re.I | re.S)
    if not meta:
        return ''
    tag = meta.group(0)
    m = re.search(rf'{re.escape(attr)}=(["\'])(.*?)\1', tag, flags=re.I | re.S)
    return html_lib.unescape(m.group(2)).strip() if m else ''


def _report_history_entries(raw_html: Any) -> list[dict[str, Any]]:
    raw = str(raw_html or '')
    raw = re.sub(r'<section[^>]*data-acomp-meta=["\']1["\'][^>]*>.*?</section>', '', raw, flags=re.I | re.S)
    segments = [x for x in re.split(r'<hr\s*/?\s*>', raw, flags=re.I) if normalize_text(x).strip()]
    items: list[dict[str, Any]] = []
    for idx, seg in enumerate(segments):
        if 'note-history-entry' not in seg and idx > 0:
            continue
        plain = _strip_html_text(seg)
        if not plain:
            continue
        header_match = re.search(r'<strong[^>]*>(.*?)</strong>', seg, flags=re.I | re.S)
        header = _strip_html_text(header_match.group(1)) if header_match else ''
        date_iso = _report_iso_date(header)
        badge_match = re.search(r'<span[^>]*class=["\'][^"\']*badge[^"\']*["\'][^>]*>(.*?)</span>', seg, flags=re.I | re.S)
        tipo = _strip_html_text(badge_match.group(1)) if badge_match else ('Registro inicial' if idx == 0 else 'Atualização geral')
        title_match = re.search(r'<h3[^>]*>(.*?)</h3>', seg, flags=re.I | re.S)
        titulo = _strip_html_text(title_match.group(1)) if title_match else ''
        text_match = re.search(r'<div[^>]*class=["\'][^"\']*acomp-history-text[^"\']*["\'][^>]*>(.*?)</div>', seg, flags=re.I | re.S)
        texto = _strip_html_text(text_match.group(1)) if text_match else plain
        # Remove cabeçalhos repetidos da leitura executiva.
        for token in (header, tipo, titulo):
            if token and texto.startswith(token):
                texto = texto[len(token):].strip(' —:-')
        texto = re.sub(r'\s+', ' ', texto).strip()
        items.append({'indice': idx, 'data': date_iso, 'cabecalho': header, 'tipo': tipo, 'titulo': titulo, 'texto': texto[:1600]})
    items.sort(key=lambda x: (x.get('data') or '', x.get('indice') or 0), reverse=True)
    return items


@app.get('/api/acompanhamentos/{atividade_id}/report-executivo')
def report_executivo_acompanhamento(atividade_id: int, dias: int = Query(15, ge=1, le=90)):
    init_db(); hoje_dt=date.today(); hoje=hoje_dt.isoformat(); inicio=(hoje_dt-timedelta(days=max(dias-1,0))).isoformat()
    with get_conn() as conn:
        a=conn.execute('SELECT * FROM atividades WHERE id=?',(atividade_id,)).fetchone()
        if not a: raise HTTPException(status_code=404,detail='Acompanhamento não encontrado.')
        pend_all=conn.execute("SELECT * FROM acompanhamento_pendencias WHERE atividade_id=? ORDER BY COALESCE(prazo,'9999-12-31')",(atividade_id,)).fetchall()
        marcos=conn.execute(f"SELECT * FROM acompanhamento_marcos WHERE atividade_id=? AND {_active_db_clause()} ORDER BY COALESCE(data_fim,'9999-12-31')",(atividade_id,)).fetchall()
        riscos_all=conn.execute(f"SELECT * FROM acompanhamento_riscos WHERE atividade_id=? AND {_active_db_clause()} ORDER BY CASE criticidade WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 ELSE 2 END",(atividade_id,)).fetchall()
        decisoes_all=conn.execute(f"SELECT * FROM acompanhamento_decisoes WHERE atividade_id=? AND {_active_db_clause()} ORDER BY COALESCE(prazo,'9999-12-31')",(atividade_id,)).fetchall()
        reprogs=conn.execute("SELECT * FROM acompanhamento_marcos_reprogramacoes WHERE atividade_id=? ORDER BY criado_em DESC,id DESC",(atividade_id,)).fetchall()
        eap_rows = conn.execute(f"SELECT a.id, a.marco_id, a.parent_id, a.status FROM acompanhamento_marcos_atividades a JOIN acompanhamento_marcos m ON m.id=a.marco_id WHERE m.atividade_id=? AND {_active_db_clause('a')} AND {_active_db_clause('m')}",(atividade_id,)).fetchall()
    ad=dict(a); projeto=normalize_text(ad.get('projeto')) or normalize_text(ad.get('titulo'))
    marcos_d=[acompanhamento_marco_to_dict(x) for x in marcos]
    pend_all_d=[acompanhamento_pendencia_to_dict(x) for x in pend_all]
    riscos_all_d=[_risk_to_dict(x) for x in riscos_all]
    dec_all_d=[_decision_to_dict(x) for x in decisoes_all]
    reprog_d=[dict(x) for x in reprogs]
    marco_map={int(m.get('id') or 0):m for m in marcos_d}

    pend_d=[p for p in pend_all_d if _normalize_pendencia_status(p.get('status'))=='Aberta']
    riscos_d=[r for r in riscos_all_d if normalize_text(r.get('status')).lower() not in ('encerrado','mitigado')]
    dec_d=[d for d in dec_all_d if normalize_text(d.get('status')).lower() not in ('decidida','cancelada')]
    concluidos=[m for m in marcos_d if normalize_text(m.get('status')).lower() in ('concluído','concluido')]
    proximos=sorted([m for m in marcos_d if normalize_text(m.get('status')).lower() not in ('concluído','concluido')],key=lambda m:_date_key_safe(m.get('data_fim')) or '9999-12-31')

    ultimas=[f"Entrega concluída: {m.get('marco')}" for m in concluidos[-3:]]
    if not ultimas: ultimas=['Sem entrega concluída registrada no Plano de Entregas.']
    destaques=[]
    atras=[m for m in proximos if _date_key_safe(m.get('data_fim')) and _date_key_safe(m.get('data_fim'))<hoje]
    if atras: destaques.append(f"{len(atras)} entrega(s) atrasada(s).")
    if riscos_d: destaques.append(f"{len(riscos_d)} risco(s) ativo(s), sendo {sum(1 for r in riscos_d if r.get('criticidade') in ('Alta','Crítica'))} de alta criticidade.")
    if dec_d: destaques.append(f"{len(dec_d)} decisão(ões) pendente(s).")
    if not destaques: destaques=['Sem alerta crítico identificado nos registros estruturados.']

    passos=[]
    for p in pend_d[:5]: passos.append(f"{p.get('descricao')} — {p.get('responsavel') or 'responsável não informado'} — {p.get('prazo') or 'data em aberto'}")
    for m in proximos[:3]: passos.append(f"Entrega: {m.get('marco')} — {m.get('data_fim') or 'data em aberto'}")
    if not passos: passos=['Sem próximo passo estruturado registrado.']

    # Última atualização registrada no histórico do projeto.
    historico=_report_history_entries(ad.get('descricao'))
    ultima=historico[0] if historico else {'data':_report_iso_date(ad.get('atualizado_em') or ad.get('data')),'tipo':'Atualização','titulo':'','texto':_strip_html_text(ad.get('descricao'))[:1000]}
    atualizacoes_periodo=[h for h in historico if h.get('data') and inicio<=h.get('data')<=hoje]

    # Resumo executivo estruturado, evitando repetir todo o histórico HTML.
    resumo=_report_meta_attr(ad.get('descricao'),'data-summary')
    if not resumo:
        raw_desc=str(ad.get('descricao') or '')
        raw_desc=re.sub(r'<section[^>]*data-acomp-meta=["\']1["\'][^>]*>.*?</section>', '', raw_desc, flags=re.I | re.S)
        first_segment=(re.split(r'<hr\s*/?\s*>', raw_desc, maxsplit=1, flags=re.I)[0] if raw_desc else '')
        resumo=_strip_html_text(first_segment)[:500]

    # Evolução dos últimos N dias.
    entregas_periodo=[]
    for m in concluidos:
        ref=_report_iso_date(m.get('concluido_em') or m.get('atualizado_em'))
        if ref and inicio<=ref<=hoje:
            entregas_periodo.append({'marco':m.get('marco'),'data':ref})
    pend_concluidas=[]
    for p in pend_all_d:
        ref=_report_iso_date(p.get('concluida_em'))
        if ref and inicio<=ref<=hoje:
            pend_concluidas.append({'descricao':p.get('descricao'),'data':ref})
    novos_riscos=[]
    for r in riscos_all_d:
        ref=_report_iso_date(r.get('criado_em'))
        if ref and inicio<=ref<=hoje:
            novos_riscos.append({'risco':r.get('risco'),'criticidade':r.get('criticidade'),'data':ref})
    decisoes_tomadas=[]
    for d in dec_all_d:
        ref=_report_iso_date(d.get('decidido_em'))
        if ref and inicio<=ref<=hoje:
            decisoes_tomadas.append({'decisao':d.get('decisao'),'decisao_tomada':d.get('decisao_tomada'),'data':ref})
    reprog_periodo=[]
    for r in reprog_d:
        ref=_report_iso_date(r.get('criado_em'))
        if not ref or not (inicio<=ref<=hoje): continue
        marco=marco_map.get(int(r.get('marco_id') or 0),{})
        reprog_periodo.append({'marco':marco.get('marco') or 'Entrega','data_anterior':_report_iso_date(r.get('data_fim_anterior')),'data_nova':_report_iso_date(r.get('data_fim_nova')),'justificativa':normalize_text(r.get('justificativa')),'data':ref})
    evolucao=[]
    if entregas_periodo: evolucao.append(f"{len(entregas_periodo)} entrega(s) concluída(s)")
    if pend_concluidas: evolucao.append(f"{len(pend_concluidas)} pendência(s) encerrada(s)")
    if reprog_periodo: evolucao.append(f"{len(reprog_periodo)} replanejamento(s) de prazo")
    if novos_riscos: evolucao.append(f"{len(novos_riscos)} risco(s) registrado(s)")
    if decisoes_tomadas: evolucao.append(f"{len(decisoes_tomadas)} decisão(ões) tomada(s)")
    if atualizacoes_periodo: evolucao.append(f"{len(atualizacoes_periodo)} atualização(ões) de status registrada(s)")
    if not evolucao: evolucao=['Nenhuma mudança estruturada registrada no período.']

    # Próximas entregas em bloco próprio.
    proximas_entregas=[{'marco':m.get('marco'),'data':m.get('data_fim'),'status':m.get('status'),'atrasada':bool(_date_key_safe(m.get('data_fim')) and _date_key_safe(m.get('data_fim'))<hoje)} for m in proximos[:6]]

    # Pendências que merecem espaço no report, sem listar todo o operacional.
    pend_atencao=[]
    for p in pend_d:
        prazo=_date_key_safe(p.get('prazo')); prioridade=normalize_text(p.get('prioridade')).lower(); resp=normalize_text(p.get('responsavel'))
        motivos=[]
        if prazo and prazo<hoje: motivos.append('Atrasada')
        elif prazo:
            try:
                delta=(parse_date(prazo)-hoje_dt).days
                if delta<=3: motivos.append(f'Vence em {max(delta,0)} dia(s)')
            except Exception: pass
        if prioridade in ('alta','crítica','critica'): motivos.append(f'Prioridade {p.get("prioridade")}')
        if not resp: motivos.append('Sem responsável')
        if motivos:
            pend_atencao.append({'descricao':p.get('descricao'),'responsavel':resp or 'Não informado','prazo':p.get('prazo'),'prioridade':p.get('prioridade'),'motivo':' · '.join(motivos)})
    pend_atencao=pend_atencao[:6]

    saude=calcular_saude_acompanhamento(atividade_id)
    return {'ok':True,'progresso_eap':_progresso_eap(marcos,eap_rows),'projeto':projeto,'resumo':resumo,'ultimas_entregas':ultimas,'temas_destaque':destaques,'proximos_passos':passos,
            'riscos':[{'risco':r.get('risco'),'criticidade':r.get('criticidade'),'responsavel':r.get('responsavel'),'prazo':r.get('prazo'),'resposta':r.get('resposta')} for r in riscos_d[:6]],
            'decisoes':[{'decisao':d.get('decisao'),'responsavel':d.get('responsavel'),'prazo':d.get('prazo')} for d in dec_d[:6]],
            'periodo':{'dias':dias,'inicio':inicio,'fim':hoje},'ultima_atualizacao':ultima,'evolucao_periodo':evolucao,
            'entregas_periodo':entregas_periodo[-6:],'pendencias_concluidas_periodo':pend_concluidas[-6:],'riscos_novos_periodo':novos_riscos[-6:],'decisoes_tomadas_periodo':decisoes_tomadas[-6:],
            'proximas_entregas':proximas_entregas,'pendencias_atencao':pend_atencao,'replanejamentos_periodo':reprog_periodo[:6],
            'saude':{'geral':saude.get('geral'),'prazo':saude.get('prazo'),'pendencias':saude.get('pendencias'),'riscos':saude.get('riscos'),'decisoes':saude.get('decisoes'),'atualizacao':saude.get('atualizacao'),'indicadores':saude.get('indicadores'),'proximo_marco':saude.get('proximo_marco')},
            'gerado_em':now_iso()}


def _progresso_eap(marcos, atividades):
    """Unidades finais de trabalho: folhas da EAP ou marco sem filhos."""
    grupos = {}
    for raw in atividades:
        a = dict(raw)
        grupos.setdefault(int(a['marco_id']), []).append(a)
    total = concluidas = 0
    for raw in marcos:
        m = dict(raw)
        filhos = grupos.get(int(m['id']), [])
        pais = {int(a.get('parent_id') or 0) for a in filhos}
        unidades = [a for a in filhos if int(a['id']) not in pais] if filhos else [m]
        total += len(unidades)
        concluidas += sum(_normalize_marco_status(a.get('status')) == 'Concluído' for a in unidades)
    return {'total': total, 'concluidas': concluidas,
            'percentual': int(concluidas * 100 / total + 0.5) if total else None}


@app.get('/api/metricas/portfolio')
def metricas_portfolio():
    init_db(); hoje=date.today(); hoje_s=hoje.isoformat(); limite7=(hoje-timedelta(days=7)).isoformat()
    with get_conn() as conn:
        projetos=[dict(r) for r in conn.execute("SELECT * FROM atividades WHERE tipo='Acompanhamento'").fetchall()]
        marcos=[dict(r) for r in conn.execute(f"SELECT * FROM acompanhamento_marcos WHERE {_active_db_clause()}").fetchall()]
        reprog_rows=[dict(r) for r in conn.execute('SELECT atividade_id, marco_id FROM acompanhamento_marcos_reprogramacoes').fetchall()]
        riscos=[dict(r) for r in conn.execute(f"SELECT * FROM acompanhamento_riscos WHERE {_active_db_clause()}").fetchall()]
        decisoes=[dict(r) for r in conn.execute(f"SELECT * FROM acompanhamento_decisoes WHERE {_active_db_clause()}").fetchall()]
        pend=[dict(r) for r in conn.execute("SELECT * FROM acompanhamento_pendencias").fetchall()]
        active_ids=_portfolio_active_ids(conn)
        eap_rows=conn.execute(f"SELECT id, marco_id, parent_id, status FROM acompanhamento_marcos_atividades WHERE {_active_db_clause()}").fetchall()
    ativos=[p for p in projetos if int(p.get('id') or 0) in active_ids]
    mm=[m for m in marcos if int(m.get('atividade_id') or 0) in active_ids]
    riscos=[r for r in riscos if int(r.get('atividade_id') or 0) in active_ids and normalize_text(r.get('status')).lower() not in ('encerrado','mitigado')]
    decisoes=[d for d in decisoes if int(d.get('atividade_id') or 0) in active_ids and normalize_text(d.get('status')).lower() not in ('decidida','cancelada')]
    pend=[p for p in pend if int(p.get('atividade_id') or 0) in active_ids and _normalize_pendencia_status(p.get('status'))=='Aberta']
    atrasados=[m for m in mm if normalize_text(m.get('status')).lower() not in ('concluído','concluido') and _date_key_safe(m.get('data_fim')) and _date_key_safe(m.get('data_fim'))<hoje_s]
    active_marco_ids={int(m['id']) for m in mm}
    reprogramados_ids={int(r['marco_id']) for r in reprog_rows if int(r['marco_id']) in active_marco_ids}
    # Tambem contempla baselines legadas sem registro de reprogramacao.
    for m in mm:
        if _date_key_safe(m.get('data_fim_original')) and _date_key_safe(m.get('data_fim')) and _date_key_safe(m.get('data_fim_original'))!=_date_key_safe(m.get('data_fim')): reprogramados_ids.add(int(m.get('id') or 0))
    concluidos=[m for m in mm if normalize_text(m.get('status')).lower() in ('concluído','concluido')]
    concluidos_com_data=[m for m in concluidos if normalize_text(m.get('concluido_em')) and (_date_key_safe(m.get('data_fim_original')) or _date_key_safe(m.get('data_fim')))]
    no_prazo=0
    for m in concluidos_com_data:
        try:
            baseline=_date_key_safe(m.get('data_fim_original')) or _date_key_safe(m.get('data_fim'))
            if normalize_text(m.get('concluido_em'))[:10] <= baseline: no_prazo+=1
        except Exception: pass
    pct=round((no_prazo/len(concluidos_com_data))*100) if concluidos_com_data else None
    dec_venc=[d for d in decisoes if _date_key_safe(d.get('prazo')) and _date_key_safe(d.get('prazo'))<hoje_s]
    pend_venc=[p for p in pend if _date_key_safe(p.get('prazo')) and _date_key_safe(p.get('prazo'))<hoje_s]
    sem_update=[p for p in ativos if normalize_text(p.get('atualizado_em') or p.get('data'))[:10] and normalize_text(p.get('atualizado_em') or p.get('data'))[:10] < limite7]
    return {'ok':True,'projetos_ativos':len(ativos),'progresso_eap':_progresso_eap(mm,eap_rows),'marcos_total':len(mm),'marcos_atrasados':len(atrasados),'marcos_reprogramados':len(reprogramados_ids),
            'percentual_marcos_concluidos_no_prazo':pct,'marcos_concluidos_com_data':len(concluidos_com_data),
            'media_reprogramacoes_por_projeto':round(sum(1 for r in reprog_rows if int(r.get('marco_id') or 0) in active_marco_ids)/max(len(ativos),1),1),'riscos_altos':sum(1 for r in riscos if normalize_text(r.get('criticidade')) in ('Alta','Crítica')),
            'decisoes_pendentes':len(decisoes),'decisoes_vencidas':len(dec_venc),'pendencias_vencidas':len(pend_venc),'projetos_sem_atualizacao_7d':len(sem_update)}


def calcular_saude_acompanhamento(atividade_id: int) -> dict[str, Any]:
    """Saúde 2.0: prazo, pendências, riscos, decisões, dependências e atualização."""
    init_db(); hoje=date.today().isoformat()
    with get_conn() as conn:
        atividade=conn.execute('SELECT * FROM atividades WHERE id=?',(atividade_id,)).fetchone()
        if not atividade: raise HTTPException(status_code=404,detail='Acompanhamento não encontrado.')
        pend_rows=conn.execute('SELECT * FROM acompanhamento_pendencias WHERE atividade_id=?',(atividade_id,)).fetchall()
        marco_rows=conn.execute(f"SELECT * FROM acompanhamento_marcos WHERE atividade_id=? AND {_active_db_clause()}",(atividade_id,)).fetchall()
        reprog_row=conn.execute('SELECT COUNT(*) AS total FROM acompanhamento_marcos_reprogramacoes WHERE atividade_id=?',(atividade_id,)).fetchone()
        risco_rows=conn.execute(f"SELECT * FROM acompanhamento_riscos WHERE atividade_id=? AND {_active_db_clause()}",(atividade_id,)).fetchall()
        dec_rows=conn.execute(f"SELECT * FROM acompanhamento_decisoes WHERE atividade_id=? AND {_active_db_clause()}",(atividade_id,)).fetchall()
        dep_rows=conn.execute(f"SELECT * FROM acompanhamento_dependencias WHERE atividade_id=? AND {_active_db_clause()}",(atividade_id,)).fetchall()
    adata=dict(atividade); pendencias=[acompanhamento_pendencia_to_dict(r) for r in pend_rows]; marcos=[acompanhamento_marco_to_dict(r) for r in marco_rows]; riscos=[_risk_to_dict(r) for r in risco_rows]; decisoes=[_decision_to_dict(r) for r in dec_rows]; deps=[dict(r) for r in dep_rows]
    return _calcular_saude_dados(atividade_id, adata, pendencias, marcos, riscos, decisoes, deps, int(dict(reprog_row or {}).get('total') or 0), hoje)


def _calcular_saude_dados(atividade_id, adata, pendencias, marcos, riscos, decisoes, deps, reprogramacoes, hoje):
    """Regra unica de saude, compartilhada pelo dashboard e API individual."""
    abertas=[p for p in pendencias if _normalize_pendencia_status(p.get('status'))=='Aberta']; pend_atrasadas=[p for p in abertas if _date_key_safe(p.get('prazo')) and _date_key_safe(p.get('prazo'))<hoje]; integradas=[p for p in abertas if _date_key_safe(p.get('prazo')) and normalize_text(p.get('responsavel'))]
    marcos_abertos=[m for m in marcos if _normalize_marco_status(m.get('status'))!='Concluído']; marcos_atrasados=[m for m in marcos_abertos if _date_key_safe(m.get('data_fim')) and _date_key_safe(m.get('data_fim'))<hoje]
    futuros=sorted([m for m in marcos_abertos if _date_key_safe(m.get('data_fim')) and _date_key_safe(m.get('data_fim'))>=hoje],key=lambda m:_date_key_safe(m.get('data_fim'))); proximo=futuros[0] if futuros else (sorted(marcos_atrasados,key=lambda m:_date_key_safe(m.get('data_fim')))[0] if marcos_atrasados else None)
    dias_proximo=(parse_date(_date_key_safe(proximo.get('data_fim')))-date.today()).days if proximo and _date_key_safe(proximo.get('data_fim')) else None
    riscos_ativos=[r for r in riscos if normalize_text(r.get('status')).lower() not in ('encerrado','mitigado')]; riscos_altos=[r for r in riscos_ativos if r.get('criticidade') in ('Alta','Crítica')]
    dec_pend=[d for d in decisoes if normalize_text(d.get('status')).lower() not in ('decidida','cancelada')]; dec_venc=[d for d in dec_pend if _date_key_safe(d.get('prazo')) and _date_key_safe(d.get('prazo'))<hoje]
    dep_ativas=[d for d in deps if normalize_text(d.get('status')).lower()!='resolvida']
    prazo_signal=_health_signal('critico','Crítico',f'{len(marcos_atrasados)} marco(s) atrasado(s)') if marcos_atrasados else (_health_signal('atencao','Atenção',f'Próximo marco em {max(0,dias_proximo)} dia(s)') if proximo and dias_proximo is not None and dias_proximo<=7 else (_health_signal('saudavel','No prazo','Nenhum marco atrasado') if marcos else _health_signal('neutro','Sem marcos','Cadastre marcos para medir prazo')))
    pend_signal=_health_signal('critico','Crítico',f'{len(pend_atrasadas)} pendência(s) atrasada(s)') if pend_atrasadas else (_health_signal('atencao','Atenção',f'{len(abertas)} pendência(s) aberta(s)') if abertas else _health_signal('saudavel','Em dia','Sem pendências abertas'))
    risco_signal=_health_signal('critico','Crítico',f'{len(riscos_altos)} risco(s) alto(s)/crítico(s)') if riscos_altos else (_health_signal('atencao','Atenção',f'{len(riscos_ativos)} risco(s) ativo(s)') if riscos_ativos else _health_signal('saudavel','Controlado','Sem riscos ativos'))
    decisao_signal=_health_signal('critico','Crítico',f'{len(dec_venc)} decisão(ões) vencida(s)') if dec_venc else (_health_signal('atencao','Atenção',f'{len(dec_pend)} decisão(ões) pendente(s)') if dec_pend else _health_signal('saudavel','Em dia','Sem decisões pendentes'))
    dep_signal=_health_signal('atencao','Atenção',f'{len(dep_ativas)} dependência(s) ativa(s)') if dep_ativas else _health_signal('saudavel','Livre','Sem dependências ativas')
    update_days=_days_since_value(adata.get('atualizado_em') or adata.get('data'))
    update_signal=_health_signal('neutro','Sem referência','Sem data de atualização') if update_days is None else (_health_signal('critico','Desatualizado',f'Há {update_days} dias') if update_days>14 else (_health_signal('atencao','Atenção',f'Há {update_days} dias') if update_days>7 else _health_signal('saudavel','Atualizado','Hoje' if update_days==0 else f'Há {update_days} dia(s)')))
    levels=[prazo_signal['nivel'],pend_signal['nivel'],risco_signal['nivel'],decisao_signal['nivel'],dep_signal['nivel'],update_signal['nivel']]
    geral=_health_signal('critico','Crítico','Existe ao menos um indicador crítico') if 'critico' in levels else (_health_signal('atencao','Atenção','Há pontos que exigem acompanhamento') if 'atencao' in levels else (_health_signal('neutro','Sem dados suficientes','Cadastre dados estruturados') if all(x=='neutro' for x in levels) else _health_signal('saudavel','Saudável','Indicadores sob controle')))
    return {'ok':True,'atividade_id':atividade_id,'projeto':normalize_text(adata.get('projeto')) or normalize_text(adata.get('titulo')),'geral':geral,'prazo':prazo_signal,'pendencias':pend_signal,'riscos':risco_signal,'decisoes':decisao_signal,'dependencias':dep_signal,'atualizacao':update_signal,
      'indicadores':{'marcos_total':len(marcos),'marcos_atrasados':len(marcos_atrasados),'pendencias_abertas':len(abertas),'pendencias_atrasadas':len(pend_atrasadas),'pendencias_na_agenda':len(integradas),'reprogramacoes':reprogramacoes,'riscos_ativos':len(riscos_ativos),'riscos_altos':len(riscos_altos),'decisoes_pendentes':len(dec_pend),'decisoes_vencidas':len(dec_venc),'dependencias_ativas':len(dep_ativas),'dias_sem_atualizacao':update_days},
      'proximo_marco':({'id':proximo.get('id'),'marco':proximo.get('marco'),'data_fim':_date_key_safe(proximo.get('data_fim')),'status':proximo.get('status'),'dias':dias_proximo} if proximo else None)}


class AcompanhamentoPendenciaPayload(BaseModel):
    id: int = 0
    atividade_id: int = Field(default=0, alias="atividade_id")
    descricao: str = ""
    responsavel: str = ""
    prazo: str = ""
    prioridade: str = "Média"
    status: str = "Aberta"
    observacao: str = ""


@app.get("/api/acompanhamentos/{atividade_id}/saude")
def saude_acompanhamento(atividade_id: int):
    return calcular_saude_acompanhamento(atividade_id)


@app.get("/api/acompanhamentos/{atividade_id}/dashboard")
def dashboard_acompanhamento(atividade_id: int):
    """Carga agregada do detalhe do projeto.

    Reduz os round-trips do navegador ao carregar Saúde, Plano de Entregas,
    Pendências, Governança e Pontos Focais. O histórico de atualizações segue
    no registro principal e é renderizado depois no front-end.
    """
    init_db()
    atividade_id = _parse_positive_int(atividade_id)
    if atividade_id <= 0:
        raise HTTPException(status_code=400, detail="Acompanhamento inválido.")

    hoje = date.today().isoformat()
    with get_conn() as conn:
        atividade = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not atividade:
            raise HTTPException(status_code=404, detail="Acompanhamento não encontrado.")

        pend_rows = conn.execute(
            """
            SELECT * FROM acompanhamento_pendencias
             WHERE atividade_id = ?
             ORDER BY CASE status WHEN 'Aberta' THEN 0 WHEN 'Concluída' THEN 1 WHEN 'Cancelada' THEN 2 ELSE 3 END,
                      CASE prioridade WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Média' THEN 2 WHEN 'Baixa' THEN 3 ELSE 4 END,
                      COALESCE(prazo, '9999-12-31'), id DESC
            """, (atividade_id,)
        ).fetchall()

        marco_rows = conn.execute(
            f"""
            SELECT m.*,
                   (SELECT COUNT(*) FROM acompanhamento_marcos_reprogramacoes r WHERE r.marco_id = m.id) AS reprogramacoes,
                   (SELECT COUNT(*) FROM acompanhamento_marcos_atividades a
                     WHERE a.marco_id = m.id AND LOWER(COALESCE(CAST(a.ativo AS TEXT), '1')) IN ('1','true','t','yes','sim')) AS atividades_total
              FROM acompanhamento_marcos m
             WHERE m.atividade_id = ? AND {_active_db_clause('m')}
             ORDER BY COALESCE(m.data_inicio, '9999-12-31'), m.ordem, m.id
            """, (atividade_id,)
        ).fetchall()

        eap_rows = conn.execute(f"SELECT a.id, a.marco_id, a.parent_id, a.status FROM acompanhamento_marcos_atividades a JOIN acompanhamento_marcos m ON m.id=a.marco_id WHERE m.atividade_id=? AND {_active_db_clause('a')} AND {_active_db_clause('m')}",(atividade_id,)).fetchall()
        risco_rows = conn.execute(
            f"SELECT * FROM acompanhamento_riscos WHERE atividade_id = ? AND {_active_db_clause()} ORDER BY CASE criticidade WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Média' THEN 2 ELSE 3 END, id DESC",
            (atividade_id,)
        ).fetchall()
        decisao_rows = conn.execute(
            f"SELECT * FROM acompanhamento_decisoes WHERE atividade_id = ? AND {_active_db_clause()} ORDER BY CASE status WHEN 'Pendente' THEN 0 WHEN 'Em análise' THEN 1 WHEN 'Decidida' THEN 2 ELSE 3 END, COALESCE(prazo,'9999-12-31'), id DESC",
            (atividade_id,)
        ).fetchall()
        dependencia_rows = conn.execute(
            f"SELECT * FROM acompanhamento_dependencias WHERE atividade_id = ? AND {_active_db_clause()} ORDER BY CASE status WHEN 'Ativa' THEN 0 ELSE 1 END, id DESC",
            (atividade_id,)
        ).fetchall()
        dependencias = [_dependency_to_dict(conn, row) for row in dependencia_rows]

        focal_rows = conn.execute(
            f"SELECT * FROM acompanhamento_pontos_focais_v2 WHERE acompanhamento_id = ? AND {_active_db_clause()} ORDER BY id",
            (atividade_id,)
        ).fetchall()
        reprog_row = conn.execute(
            "SELECT COUNT(*) AS total FROM acompanhamento_marcos_reprogramacoes WHERE atividade_id = ?",
            (atividade_id,)
        ).fetchone()

    adata = dict(atividade)
    pendencias = [acompanhamento_pendencia_to_dict(r) for r in pend_rows]
    marcos = [acompanhamento_marco_to_dict(dict(r), dict(r).get('reprogramacoes') or 0) for r in marco_rows]
    riscos = [_risk_to_dict(r) for r in risco_rows]
    decisoes = [_decision_to_dict(r) for r in decisao_rows]
    pontos_focais = [acompanhamento_ponto_focal_v2_to_dict(r) for r in focal_rows]

    marco_counts = {"total": len(marcos), "concluidos": 0, "em_andamento": 0, "atrasados": 0, "reprogramados": 0}
    for item in marcos:
        if item.get("status") == "Concluído": marco_counts["concluidos"] += 1
        if item.get("status") == "Em andamento": marco_counts["em_andamento"] += 1
        if item.get("data_fim") and item.get("data_fim") < hoje and item.get("status") != "Concluído": marco_counts["atrasados"] += 1
        if item.get("reprogramacoes"): marco_counts["reprogramados"] += 1

    pend_counts = {"abertas": 0, "concluidas": 0, "canceladas": 0}
    for item in pendencias:
        st = item.get("status")
        if st == "Concluída": pend_counts["concluidas"] += 1
        elif st == "Cancelada": pend_counts["canceladas"] += 1
        else: pend_counts["abertas"] += 1

    saude = _calcular_saude_dados(atividade_id, adata, pendencias, marcos, riscos, decisoes, dependencias, int(dict(reprog_row or {}).get('total') or 0), hoje)

    return {
        "ok": True,
        "atividade_id": atividade_id,
        "saude": saude,
        "marcos": {"items": marcos, "counts": marco_counts, "progresso_eap": _progresso_eap(marcos,eap_rows)},
        "pendencias": {"items": pendencias, "counts": pend_counts},
        "riscos": riscos,
        "decisoes": decisoes,
        "dependencias": dependencias,
        "pontos_focais": pontos_focais,
        "cache_ttl_seconds": 45,
        "build": "4160-dashboard-agregado",
    }


@app.get("/api/agenda/acompanhamentos-pendencias")
def agenda_acompanhamentos_pendencias(data: str = Query(...)):
    selected = normalize_request_date(data)
    items = query_acompanhamento_pendencias_agenda(data_value=selected, incluir_atrasadas_hoje=True)
    return {"ok": True, "data": selected, "total": len(items), "items": items}


@app.get("/api/acompanhamentos/{atividade_id}/pendencias")
def listar_pendencias_acompanhamento(atividade_id: int):
    init_db()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT *
              FROM acompanhamento_pendencias
             WHERE atividade_id = ?
             ORDER BY
                CASE status WHEN 'Aberta' THEN 0 WHEN 'Concluída' THEN 1 WHEN 'Cancelada' THEN 2 ELSE 3 END,
                CASE prioridade WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Média' THEN 2 WHEN 'Baixa' THEN 3 ELSE 4 END,
                COALESCE(prazo, '9999-12-31'),
                id DESC
            """,
            (atividade_id,),
        ).fetchall()
    items = [acompanhamento_pendencia_to_dict(row) for row in rows]
    counts = {"abertas": 0, "concluidas": 0, "canceladas": 0}
    for item in items:
        st = item.get("status")
        if st == "Concluída":
            counts["concluidas"] += 1
        elif st == "Cancelada":
            counts["canceladas"] += 1
        else:
            counts["abertas"] += 1
    return {"ok": True, "items": items, "total": len(items), "counts": counts}


@app.post("/api/acompanhamentos/{atividade_id}/pendencias")
def criar_pendencia_acompanhamento(atividade_id: int, payload: AcompanhamentoPendenciaPayload | None = None):
    init_db()
    payload = payload or AcompanhamentoPendenciaPayload(atividade_id=atividade_id)
    descricao = normalize_text(payload.descricao)
    if not descricao:
        raise HTTPException(status_code=400, detail="Descrição da pendência é obrigatória.")
    responsavel = normalize_text(payload.responsavel)
    prazo = normalize_text(payload.prazo)[:10] if normalize_text(payload.prazo) else None
    prioridade = _normalize_pendencia_prioridade(payload.prioridade)
    status = _normalize_pendencia_status(payload.status)
    observacao = normalize_text(payload.observacao)
    timestamp = datetime.now().isoformat(timespec="seconds")
    with get_conn() as conn:
        sql = """
            INSERT INTO acompanhamento_pendencias
                (atividade_id, descricao, responsavel, prazo, prioridade, status, observacao, concluida_em, cancelada_em, criado_em, atualizado_em)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """
        if using_postgres():
            sql += " RETURNING id"
        concluida_em = timestamp if status == "Concluída" else None
        cancelada_em = timestamp if status == "Cancelada" else None
        cur = conn.execute(sql, (atividade_id, descricao, responsavel, prazo, prioridade, status, observacao, concluida_em, cancelada_em, timestamp, timestamp))
        if using_postgres():
            row = cur.fetchone()
            pendencia_id = int(row["id"])
        else:
            pendencia_id = int(cur.lastrowid)
        saved = conn.execute("SELECT * FROM acompanhamento_pendencias WHERE id = ? AND atividade_id = ?", (pendencia_id, atividade_id)).fetchone()
    return {"ok": True, "item": acompanhamento_pendencia_to_dict(saved)}




@app.post("/api/acompanhamentos/pendencias/salvar")
def salvar_pendencia_acompanhamento(payload: AcompanhamentoPendenciaPayload | None = None):
    """Cria ou atualiza pendência usando o atividade_id no corpo.

    Esta rota evita falhas de front/cache em que o id do acompanhamento entra
    incorretamente na URL e o FastAPI devolve erro estruturado 422.
    """
    try:
        payload = payload or AcompanhamentoPendenciaPayload()
        pendencia_id = _parse_positive_int(payload.id)
        atividade_id = _parse_positive_int(payload.atividade_id)
        if pendencia_id:
            return atualizar_pendencia_acompanhamento(pendencia_id, payload)
        if not atividade_id:
            raise HTTPException(status_code=400, detail="Não foi possível identificar o acompanhamento da pendência.")
        return criar_pendencia_acompanhamento(atividade_id, payload)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erro ao salvar pendência: {exc}")


@app.put("/api/acompanhamentos/pendencias/{pendencia_id}")
def atualizar_pendencia_acompanhamento(pendencia_id: int, payload: AcompanhamentoPendenciaPayload | None = None):
    init_db()
    payload = payload or AcompanhamentoPendenciaPayload()
    descricao = normalize_text(payload.descricao)
    if not descricao:
        raise HTTPException(status_code=400, detail="Descrição da pendência é obrigatória.")
    atividade_id = _parse_positive_int(payload.atividade_id)
    responsavel = normalize_text(payload.responsavel)
    prazo = normalize_text(payload.prazo)[:10] if normalize_text(payload.prazo) else None
    prioridade = _normalize_pendencia_prioridade(payload.prioridade)
    status = _normalize_pendencia_status(payload.status)
    observacao = normalize_text(payload.observacao)
    timestamp = datetime.now().isoformat(timespec="seconds")
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM acompanhamento_pendencias WHERE id = ?", (pendencia_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Pendência não encontrada.")
        if atividade_id and int(dict(existing).get("atividade_id") or 0) != atividade_id:
            raise HTTPException(status_code=400, detail="Pendência não pertence ao acompanhamento informado.")
        concluida_em = dict(existing).get("concluida_em")
        cancelada_em = dict(existing).get("cancelada_em")
        if status == "Concluída" and not normalize_text(concluida_em):
            concluida_em = timestamp
        if status != "Concluída":
            concluida_em = None
        if status == "Cancelada" and not normalize_text(cancelada_em):
            cancelada_em = timestamp
        if status != "Cancelada":
            cancelada_em = None
        conn.execute(
            """
            UPDATE acompanhamento_pendencias
               SET descricao = ?, responsavel = ?, prazo = ?, prioridade = ?, status = ?, observacao = ?,
                   concluida_em = ?, cancelada_em = ?, atualizado_em = ?
             WHERE id = ?
            """,
            (descricao, responsavel, prazo, prioridade, status, observacao, concluida_em, cancelada_em, timestamp, pendencia_id),
        )
        saved = conn.execute("SELECT * FROM acompanhamento_pendencias WHERE id = ?", (pendencia_id,)).fetchone()
    return {"ok": True, "item": acompanhamento_pendencia_to_dict(saved)}


def _set_pendencia_status(pendencia_id: int, status: str) -> dict[str, Any]:
    init_db()
    timestamp = datetime.now().isoformat(timespec="seconds")
    status = _normalize_pendencia_status(status)
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM acompanhamento_pendencias WHERE id = ?", (pendencia_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Pendência não encontrada.")
        concluida_em = timestamp if status == "Concluída" else None
        cancelada_em = timestamp if status == "Cancelada" else None
        conn.execute(
            "UPDATE acompanhamento_pendencias SET status = ?, concluida_em = ?, cancelada_em = ?, atualizado_em = ? WHERE id = ?",
            (status, concluida_em, cancelada_em, timestamp, pendencia_id),
        )
        saved = conn.execute("SELECT * FROM acompanhamento_pendencias WHERE id = ?", (pendencia_id,)).fetchone()
    return {"ok": True, "item": acompanhamento_pendencia_to_dict(saved)}


@app.post("/api/acompanhamentos/pendencias/{pendencia_id}/concluir")
def concluir_pendencia_acompanhamento(pendencia_id: int):
    return _set_pendencia_status(pendencia_id, "Concluída")


@app.post("/api/acompanhamentos/pendencias/{pendencia_id}/reabrir")
def reabrir_pendencia_acompanhamento(pendencia_id: int):
    return _set_pendencia_status(pendencia_id, "Aberta")


@app.post("/api/acompanhamentos/pendencias/{pendencia_id}/cancelar")
def cancelar_pendencia_acompanhamento(pendencia_id: int):
    return _set_pendencia_status(pendencia_id, "Cancelada")


@app.delete("/api/acompanhamentos/pendencias/{pendencia_id}")
def excluir_pendencia_acompanhamento(pendencia_id: int):
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM acompanhamento_pendencias WHERE id = ?", (pendencia_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Pendência não encontrada.")
        conn.execute("DELETE FROM acompanhamento_pendencias WHERE id = ?", (pendencia_id,))
    return {"ok": True, "id": pendencia_id}


class AcompanhamentoPontoFocalPayload(BaseModel):
    id: int = 0
    atividade_id: int = Field(default=0, alias="atividade_id")
    nome: str = ""
    area: str = ""
    contato: str = ""
    ordem: int | None = None


@app.get("/api/acompanhamentos/pontos-focais")
def listar_pontos_focais_acompanhamento(atividade_id: int = Query(..., gt=0)):
    init_db()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT *
              FROM acompanhamento_pontos_focais
             WHERE atividade_id = ?
             ORDER BY COALESCE(ordem, 0), id
            """,
            (atividade_id,),
        ).fetchall()
    items = [acompanhamento_ponto_focal_to_dict(row) for row in rows]
    return {"ok": True, "items": items, "total": len(items)}


@app.post("/api/acompanhamentos/pontos-focais")
def salvar_ponto_focal_acompanhamento(payload: AcompanhamentoPontoFocalPayload):
    init_db()
    atividade_id = _parse_positive_int(payload.atividade_id)
    if atividade_id <= 0:
        raise HTTPException(status_code=400, detail="atividade_id é obrigatório.")

    contact_id = _parse_positive_int(payload.id)
    nome = normalize_text(payload.nome)
    area = normalize_text(payload.area)
    contato = normalize_text(payload.contato)
    if not nome:
        raise HTTPException(status_code=400, detail="Informe o nome do ponto focal.")

    timestamp = datetime.now().isoformat(timespec="seconds")

    with get_conn() as conn:
        ordem_value = payload.ordem
        if ordem_value is None:
            if contact_id > 0:
                existing = conn.execute(
                    "SELECT ordem FROM acompanhamento_pontos_focais WHERE id = ? AND atividade_id = ?",
                    (contact_id, atividade_id),
                ).fetchone()
                ordem = int(dict(existing or {}).get("ordem") or 0) if existing else 0
            else:
                row = conn.execute(
                    "SELECT COALESCE(MAX(ordem), 0) AS max_ordem FROM acompanhamento_pontos_focais WHERE atividade_id = ?",
                    (atividade_id,),
                ).fetchone()
                ordem = int(dict(row or {}).get("max_ordem") or 0) + 1
        else:
            ordem = max(0, int(ordem_value or 0))

        if contact_id > 0:
            row = conn.execute(
                "SELECT id FROM acompanhamento_pontos_focais WHERE id = ? AND atividade_id = ?",
                (contact_id, atividade_id),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Ponto focal não encontrado.")
            conn.execute(
                """
                UPDATE acompanhamento_pontos_focais
                   SET nome = ?, area = ?, contato = ?, ordem = ?, atualizado_em = ?
                 WHERE id = ? AND atividade_id = ?
                """,
                (nome, area, contato, ordem, timestamp, contact_id, atividade_id),
            )
            saved_row = conn.execute(
                "SELECT * FROM acompanhamento_pontos_focais WHERE id = ? AND atividade_id = ?",
                (contact_id, atividade_id),
            ).fetchone()
        else:
            sql = """
                INSERT INTO acompanhamento_pontos_focais (atividade_id, nome, area, contato, ordem, criado_em, atualizado_em)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """
            if using_postgres():
                sql += " RETURNING id"
                cur = conn.execute(sql, (atividade_id, nome, area, contato, ordem, timestamp, timestamp))
                row = cur.fetchone()
                saved_id = int(row["id"])
            else:
                cur = conn.execute(sql, (atividade_id, nome, area, contato, ordem, timestamp, timestamp))
                saved_id = int(cur.lastrowid)
            saved_row = conn.execute(
                "SELECT * FROM acompanhamento_pontos_focais WHERE id = ? AND atividade_id = ?",
                (saved_id, atividade_id),
            ).fetchone()

    item = acompanhamento_ponto_focal_to_dict(saved_row)
    return {"ok": True, "item": item}


@app.delete("/api/acompanhamentos/pontos-focais/{contato_id}")
def excluir_ponto_focal_acompanhamento(contato_id: int, atividade_id: int = Query(..., gt=0)):
    init_db()
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM acompanhamento_pontos_focais WHERE id = ? AND atividade_id = ?",
            (contato_id, atividade_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Ponto focal não encontrado.")
        conn.execute(
            "DELETE FROM acompanhamento_pontos_focais WHERE id = ? AND atividade_id = ?",
            (contato_id, atividade_id),
        )
    return {"ok": True, "id": contato_id, "atividade_id": atividade_id}








class AcompanhamentoPontoFocalV2Payload(BaseModel):
    id: int = 0
    acompanhamento_id: int = 0
    projeto_ref: str = ""
    titulo_ref: str = ""
    nome: str = ""
    area: str = ""
    contato: str = ""
    observacao: str = ""


@app.get("/api/acompanhamentos/pontos-focais-v2/status")
def status_pontos_focais_v2():
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT COUNT(*) AS total FROM acompanhamento_pontos_focais_v2 WHERE ativo = TRUE").fetchone() if using_postgres() else conn.execute("SELECT COUNT(*) AS total FROM acompanhamento_pontos_focais_v2 WHERE ativo = 1").fetchone()
    return {"ok": True, "build": "4000-acompanhamentos-prod", "schema": "ok", "total": int(dict(row or {}).get("total") or 0)}


@app.get("/api/acompanhamentos/pontos-focais-v2")
def listar_pontos_focais_v2(
    acompanhamento_id: int = Query(0),
    projeto_ref: str = Query(""),
    titulo_ref: str = Query(""),
):
    init_db()
    acomp_id = _parse_positive_int(acompanhamento_id)
    projeto = normalize_text(projeto_ref)
    titulo = normalize_text(titulo_ref)
    if acomp_id <= 0 and not projeto and not titulo:
        raise HTTPException(status_code=400, detail="Informe o acompanhamento para listar os pontos focais.")

    params: list[Any] = []
    active_expr = "ativo = TRUE" if using_postgres() else "ativo = 1"
    if acomp_id > 0:
        # O ID do acompanhamento e a chave autoritativa e possui indice proprio.
        # Evita OR/LOWER sobre referencias textuais em toda abertura do detalhe.
        where_ref = "acompanhamento_id = ?"
        params.append(acomp_id)
    else:
        clauses: list[str] = []
        if projeto:
            clauses.append("LOWER(COALESCE(projeto_ref, '')) = LOWER(?)")
            params.append(projeto)
        if titulo:
            clauses.append("LOWER(COALESCE(titulo_ref, '')) = LOWER(?)")
            params.append(titulo)
        where_ref = "(" + " OR ".join(clauses) + ")"
    sql = f"""
        SELECT *
          FROM acompanhamento_pontos_focais_v2
         WHERE {active_expr}
           AND {where_ref}
         ORDER BY id
    """
    with get_conn() as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
    seen: set[int] = set()
    items = []
    for row in rows:
        item = acompanhamento_ponto_focal_v2_to_dict(row)
        if item["id"] in seen:
            continue
        seen.add(item["id"])
        items.append(item)
    return {"ok": True, "items": items, "total": len(items), "build": "4000-acompanhamentos-prod"}


@app.post("/api/acompanhamentos/pontos-focais-v2")
def salvar_ponto_focal_v2(payload: AcompanhamentoPontoFocalV2Payload):
    init_db()
    acomp_id = _parse_positive_int(payload.acompanhamento_id)
    contact_id = _parse_positive_int(payload.id)
    projeto = normalize_text(payload.projeto_ref)
    titulo = normalize_text(payload.titulo_ref)
    nome = normalize_text(payload.nome)
    area = normalize_text(payload.area)
    contato = normalize_text(payload.contato)
    observacao = normalize_text(payload.observacao)
    if acomp_id <= 0:
        raise HTTPException(status_code=400, detail="acompanhamento_id é obrigatório.")
    if not nome:
        raise HTTPException(status_code=400, detail="Informe o nome do ponto focal.")
    timestamp = datetime.now().isoformat(timespec="seconds")
    with get_conn() as conn:
        if contact_id > 0:
            row = conn.execute(
                "SELECT id FROM acompanhamento_pontos_focais_v2 WHERE id = ? AND ativo = ?",
                (contact_id, True if using_postgres() else 1),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Ponto focal não encontrado.")
            conn.execute(
                """
                UPDATE acompanhamento_pontos_focais_v2
                   SET acompanhamento_id = ?, projeto_ref = ?, titulo_ref = ?, nome = ?, area = ?, contato = ?, observacao = ?, atualizado_em = ?
                 WHERE id = ?
                """,
                (acomp_id, projeto, titulo, nome, area, contato, observacao, timestamp, contact_id),
            )
            saved_id = contact_id
        else:
            sql = """
                INSERT INTO acompanhamento_pontos_focais_v2
                    (acompanhamento_id, projeto_ref, titulo_ref, nome, area, contato, observacao, ativo, criado_em, atualizado_em)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """
            params = (acomp_id, projeto, titulo, nome, area, contato, observacao, True if using_postgres() else 1, timestamp, timestamp)
            if using_postgres():
                cur = conn.execute(sql + " RETURNING id", params)
                row = cur.fetchone()
                saved_id = int(row["id"])
            else:
                cur = conn.execute(sql, params)
                saved_id = int(cur.lastrowid)
        saved_row = conn.execute("SELECT * FROM acompanhamento_pontos_focais_v2 WHERE id = ?", (saved_id,)).fetchone()
    return {"ok": True, "item": acompanhamento_ponto_focal_v2_to_dict(saved_row), "build": "4000-acompanhamentos-prod"}


@app.delete("/api/acompanhamentos/pontos-focais-v2/{contato_id}")
def excluir_ponto_focal_v2(contato_id: int):
    init_db()
    contact_id = _parse_positive_int(contato_id)
    if contact_id <= 0:
        raise HTTPException(status_code=400, detail="ID inválido.")
    timestamp = datetime.now().isoformat(timespec="seconds")
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM acompanhamento_pontos_focais_v2 WHERE id = ?", (contact_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Ponto focal não encontrado.")
        if using_postgres():
            conn.execute("UPDATE acompanhamento_pontos_focais_v2 SET ativo = FALSE, atualizado_em = ? WHERE id = ?", (timestamp, contact_id))
        else:
            conn.execute("UPDATE acompanhamento_pontos_focais_v2 SET ativo = 0, atualizado_em = ? WHERE id = ?", (timestamp, contact_id))
    return {"ok": True, "id": contact_id, "build": "4000-acompanhamentos-prod"}

class AcompanhamentoMarcoPayload(BaseModel):
    marco: str = ""
    status: str = "A fazer"
    data_inicio: str = ""
    data_fim: str = ""
    justificativa_reprogramacao: str = ""


@app.get("/api/acompanhamentos/{atividade_id}/marcos")
def listar_marcos_acompanhamento(atividade_id: int):
    init_db()
    atividade_id = _parse_positive_int(atividade_id)
    if atividade_id <= 0:
        raise HTTPException(status_code=400, detail="Acompanhamento inválido.")
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT m.*,
                   (SELECT COUNT(*) FROM acompanhamento_marcos_reprogramacoes r WHERE r.marco_id = m.id) AS reprogramacoes,
                   (SELECT COUNT(*) FROM acompanhamento_marcos_atividades a
                     WHERE a.marco_id = m.id AND LOWER(COALESCE(CAST(a.ativo AS TEXT), '1')) IN ('1','true','t','yes','sim')) AS atividades_total
              FROM acompanhamento_marcos m
             WHERE m.atividade_id = ? AND LOWER(COALESCE(CAST(m.ativo AS TEXT), '1')) IN ('1', 'true', 't', 'yes', 'sim')
             ORDER BY COALESCE(m.data_inicio, '9999-12-31'), m.ordem, m.id
            """,
            (atividade_id,),
        ).fetchall()
        eap_rows = conn.execute(f"SELECT a.id, a.marco_id, a.parent_id, a.status FROM acompanhamento_marcos_atividades a JOIN acompanhamento_marcos m ON m.id=a.marco_id WHERE m.atividade_id=? AND {_active_db_clause('a')} AND {_active_db_clause('m')}",(atividade_id,)).fetchall()
    grupos = {}
    for row in eap_rows:
        grupos.setdefault(int(row["marco_id"]), []).append(row)
    items=[]
    for row in rows:
        data=dict(row)
        item = acompanhamento_marco_to_dict(data, data.get('reprogramacoes') or 0)
        item["progresso_eap"] = _progresso_eap([data], grupos.get(int(data["id"]), []))
        items.append(item)
    hoje=date.today().isoformat()
    counts={"total":len(items),"concluidos":0,"em_andamento":0,"atrasados":0,"reprogramados":0}
    for item in items:
        if item["status"] == "Concluído":
            counts["concluidos"] += 1
        if item["status"] == "Em andamento":
            counts["em_andamento"] += 1
        if item["data_fim"] and item["data_fim"] < hoje and item["status"] != "Concluído":
            counts["atrasados"] += 1
        if item["reprogramacoes"]:
            counts["reprogramados"] += 1
    return {"ok": True, "items": items, "counts": counts, "progresso_eap": _progresso_eap(rows, eap_rows), "build": "4020-marcos-teste"}


@app.post("/api/acompanhamentos/{atividade_id}/marcos")
def criar_marco_acompanhamento(atividade_id: int, payload: AcompanhamentoMarcoPayload):
    init_db()
    atividade_id = _parse_positive_int(atividade_id)
    if atividade_id <= 0:
        raise HTTPException(status_code=400, detail="Acompanhamento inválido.")
    marco = normalize_text(payload.marco).strip()
    if not marco:
        raise HTTPException(status_code=400, detail="O nome do marco é obrigatório.")
    status = _normalize_marco_status(payload.status)
    data_inicio = _optional_marco_date(payload.data_inicio)
    data_fim = _optional_marco_date(payload.data_fim)
    if data_inicio and data_fim and data_fim < data_inicio:
        raise HTTPException(status_code=400, detail="A data fim não pode ser anterior à data de início.")
    timestamp = now_iso()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not row or not _activity_is_acompanhamento_python(row):
            raise HTTPException(status_code=404, detail="Acompanhamento não encontrado.")
        max_row = conn.execute("SELECT COALESCE(MAX(ordem), 0) AS max_ordem FROM acompanhamento_marcos WHERE atividade_id = ?", (atividade_id,)).fetchone()
        ordem = int(dict(max_row).get("max_ordem") or 0) + 1 if max_row else 1
        sql = """
            INSERT INTO acompanhamento_marcos
                (atividade_id, marco, status, data_inicio, data_inicio_original, data_fim_original, data_fim, ordem, ativo, criado_em, atualizado_em, concluido_em)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """
        if using_postgres():
            sql += " RETURNING id"
        cur = conn.execute(sql, (
            atividade_id, marco, status, db_date_value(data_inicio), db_date_value(data_inicio), db_date_value(data_fim), db_date_value(data_fim), ordem,
            True if using_postgres() else 1, timestamp, timestamp, timestamp if status == "Concluído" else None,
        ))
        if using_postgres():
            marco_id = int(cur.fetchone()["id"])
        else:
            marco_id = int(cur.lastrowid)
        saved = conn.execute("SELECT * FROM acompanhamento_marcos WHERE id = ?", (marco_id,)).fetchone()
    return {"ok": True, "item": acompanhamento_marco_to_dict(saved), "build": "4020-marcos-teste"}


@app.put("/api/acompanhamentos/marcos/{marco_id}")
def atualizar_marco_acompanhamento(marco_id: int, payload: AcompanhamentoMarcoPayload):
    init_db()
    marco_id = _parse_positive_int(marco_id)
    if marco_id <= 0:
        raise HTTPException(status_code=400, detail="Marco inválido.")
    marco = normalize_text(payload.marco).strip()
    if not marco:
        raise HTTPException(status_code=400, detail="O nome do marco é obrigatório.")
    status = _normalize_marco_status(payload.status)
    data_inicio = _optional_marco_date(payload.data_inicio)
    data_fim_nova = _optional_marco_date(payload.data_fim)
    if data_inicio and data_fim_nova and data_fim_nova < data_inicio:
        raise HTTPException(status_code=400, detail="A data fim não pode ser anterior à data de início.")
    justificativa = normalize_text(payload.justificativa_reprogramacao).strip()
    timestamp = now_iso()
    with get_conn() as conn:
        existing = conn.execute(f"SELECT * FROM acompanhamento_marcos WHERE id = ? AND {_active_db_clause()}", (marco_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Marco não encontrado.")
        current = dict(existing)
        atividade_id = int(current.get("atividade_id") or 0)
        data_fim_anterior = normalize_db_date(current.get("data_fim"))[:10]
        data_fim_original = normalize_db_date(current.get("data_fim_original"))[:10]
        mudou_data_fim = bool(data_fim_anterior) and data_fim_nova != data_fim_anterior
        if mudou_data_fim and not justificativa:
            raise HTTPException(status_code=400, detail="Informe a justificativa da reprogramação para alterar a data fim.")
        if mudou_data_fim:
            conn.execute(
                """
                INSERT INTO acompanhamento_marcos_reprogramacoes
                    (marco_id, atividade_id, data_fim_anterior, data_fim_nova, justificativa, criado_em)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (marco_id, atividade_id, db_date_value(data_fim_anterior), db_date_value(data_fim_nova), justificativa, timestamp),
            )
        if not data_fim_original and data_fim_nova:
            data_fim_original = data_fim_nova
        concluido_em = current.get('concluido_em')
        if status == 'Concluído' and not normalize_text(concluido_em):
            concluido_em = timestamp
        elif status != 'Concluído':
            concluido_em = None
        conn.execute(
            """
            UPDATE acompanhamento_marcos
               SET marco = ?, status = ?, data_inicio = ?, data_fim_original = ?, data_fim = ?, concluido_em = ?, atualizado_em = ?
             WHERE id = ?
            """,
            (marco, status, db_date_value(data_inicio), db_date_value(data_fim_original), db_date_value(data_fim_nova), concluido_em, timestamp, marco_id),
        )
        saved = conn.execute("SELECT * FROM acompanhamento_marcos WHERE id = ?", (marco_id,)).fetchone()
        count_row = conn.execute("SELECT COUNT(*) AS total FROM acompanhamento_marcos_reprogramacoes WHERE marco_id = ?", (marco_id,)).fetchone()
        count = int(dict(count_row).get("total") or 0) if count_row else 0
    return {"ok": True, "item": acompanhamento_marco_to_dict(saved, count), "reprogramado": mudou_data_fim, "build": "4020-marcos-teste"}


@app.delete("/api/acompanhamentos/marcos/{marco_id}")
def excluir_marco_acompanhamento(marco_id: int):
    init_db()
    marco_id = _parse_positive_int(marco_id)
    if marco_id <= 0:
        raise HTTPException(status_code=400, detail="Marco inválido.")
    timestamp = now_iso()
    with get_conn() as conn:
        existing = conn.execute("SELECT id FROM acompanhamento_marcos WHERE id = ?", (marco_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Marco não encontrado.")
        if using_postgres():
            conn.execute("UPDATE acompanhamento_marcos SET ativo = FALSE, atualizado_em = ? WHERE id = ?", (timestamp, marco_id))
        else:
            conn.execute("UPDATE acompanhamento_marcos SET ativo = 0, atualizado_em = ? WHERE id = ?", (timestamp, marco_id))
    return {"ok": True, "id": marco_id, "build": "4020-marcos-teste"}


class AcompanhamentoMarcoAtividadePayload(BaseModel):
    parent_id: int = 0
    titulo: str = ""
    status: str = "A fazer"
    prioridade: str = "Média"
    responsavel: str = ""
    data_inicio: str = ""
    data_fim: str = ""


def _exigir_marco_ativo(conn: Any, marco_id: int) -> None:
    row = conn.execute(
        f"SELECT id FROM acompanhamento_marcos WHERE id = ? AND {_active_db_clause()}",
        (marco_id,),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Marco não encontrado ou excluído.")


def _validar_parent_marco(conn: Any, marco_id: int, parent_id: int, child_id: int = 0) -> int:
    """Valida a cadeia marco > atividade > subatividade > tarefa (ate tres niveis)."""
    if parent_id < 0:
        raise HTTPException(status_code=400, detail="Vinculo de atividade invalido.")
    if not parent_id:
        return 1
    seen = {child_id} if child_id else set()
    level = 1
    cursor = parent_id
    while cursor:
        if cursor in seen:
            raise HTTPException(status_code=400, detail="Nao e permitido criar um ciclo de atividades.")
        seen.add(cursor)
        parent = conn.execute(
            f"SELECT id, marco_id, parent_id FROM acompanhamento_marcos_atividades WHERE id = ? AND {_active_db_clause()}",
            (cursor,),
        ).fetchone()
        if not parent or int(parent["marco_id"]) != marco_id:
            raise HTTPException(status_code=400, detail="A atividade superior nao pertence a este marco.")
        level += 1
        if level > 3:
            raise HTTPException(status_code=400, detail="O limite e de tres niveis abaixo do marco: atividade, subatividade e tarefa.")
        cursor = int(parent["parent_id"] or 0)
    return level


@app.get("/api/acompanhamentos/marcos/{marco_id}/atividades")
def listar_atividades_do_marco(marco_id: int):
    init_db()
    marco_id = _parse_positive_int(marco_id)
    if marco_id <= 0:
        raise HTTPException(status_code=400, detail="Marco inválido.")
    with get_conn() as conn:
        _exigir_marco_ativo(conn, marco_id)
        rows = conn.execute(
            f"""SELECT * FROM acompanhamento_marcos_atividades
                 WHERE marco_id = ? AND {_active_db_clause()}
                 ORDER BY ordem, id""",
            (marco_id,),
        ).fetchall()
    items = [acompanhamento_marco_atividade_to_dict(r) for r in rows]
    return {"ok": True, "items": items, "total": len(items), "build": "4211-atividades-marco"}


@app.post("/api/acompanhamentos/marcos/{marco_id}/atividades")
def criar_atividade_do_marco(marco_id: int, payload: AcompanhamentoMarcoAtividadePayload):
    init_db()
    marco_id = _parse_positive_int(marco_id)
    if marco_id <= 0:
        raise HTTPException(status_code=400, detail="Marco inválido.")
    titulo, status, prioridade, responsavel, inicio, fim = _marco_atividade_input(payload)
    timestamp = now_iso()
    with get_conn() as conn:
        _exigir_marco_ativo(conn, marco_id)
        parent_id = int(payload.parent_id or 0)
        _validar_parent_marco(conn, marco_id, parent_id)
        last = conn.execute(
            "SELECT COALESCE(MAX(ordem), 0) AS ultima FROM acompanhamento_marcos_atividades WHERE marco_id = ? AND parent_id = ?",
            (marco_id, parent_id),
        ).fetchone()
        ordem = int(dict(last).get("ultima") or 0) + 1 if last else 1
        sql = """INSERT INTO acompanhamento_marcos_atividades
                  (marco_id, parent_id, titulo, status, prioridade, responsavel, data_inicio, data_fim,
                   ordem, ativo, criado_em, atualizado_em)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"""
        if using_postgres():
            sql += " RETURNING id"
        cur = conn.execute(sql, (
            marco_id, parent_id, titulo, status, prioridade, responsavel, db_date_value(inicio), db_date_value(fim),
            ordem, True if using_postgres() else 1, timestamp, timestamp,
        ))
        child_id = int(cur.fetchone()["id"]) if using_postgres() else int(cur.lastrowid)
        saved = conn.execute("SELECT * FROM acompanhamento_marcos_atividades WHERE id = ?", (child_id,)).fetchone()
    return {"ok": True, "item": acompanhamento_marco_atividade_to_dict(saved), "build": "4211-atividades-marco"}


@app.put("/api/acompanhamentos/marcos/atividades/{child_id}")
def atualizar_atividade_do_marco(child_id: int, payload: AcompanhamentoMarcoAtividadePayload):
    init_db()
    child_id = _parse_positive_int(child_id)
    if child_id <= 0:
        raise HTTPException(status_code=400, detail="Atividade inválida.")
    titulo, status, prioridade, responsavel, inicio, fim = _marco_atividade_input(payload)
    with get_conn() as conn:
        row = conn.execute(
            f"""SELECT a.marco_id FROM acompanhamento_marcos_atividades a
                  JOIN acompanhamento_marcos m ON m.id = a.marco_id
                 WHERE a.id = ? AND {_active_db_clause('a')} AND {_active_db_clause('m')}""",
            (child_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Atividade do marco não encontrada ou excluída.")
        conn.execute(
            """UPDATE acompanhamento_marcos_atividades
                  SET titulo = ?, status = ?, prioridade = ?, responsavel = ?,
                      data_inicio = ?, data_fim = ?, atualizado_em = ?
                WHERE id = ?""",
            (titulo, status, prioridade, responsavel, db_date_value(inicio), db_date_value(fim), now_iso(), child_id),
        )
        saved = conn.execute("SELECT * FROM acompanhamento_marcos_atividades WHERE id = ?", (child_id,)).fetchone()
    return {"ok": True, "item": acompanhamento_marco_atividade_to_dict(saved), "build": "4211-atividades-marco"}


@app.delete("/api/acompanhamentos/marcos/atividades/{child_id}")
def excluir_atividade_do_marco(child_id: int):
    init_db()
    child_id = _parse_positive_int(child_id)
    if child_id <= 0:
        raise HTTPException(status_code=400, detail="Atividade inválida.")
    with get_conn() as conn:
        row = conn.execute(
            f"""SELECT a.id, a.marco_id FROM acompanhamento_marcos_atividades a
                  JOIN acompanhamento_marcos m ON m.id = a.marco_id
                 WHERE a.id = ? AND {_active_db_clause('a')} AND {_active_db_clause('m')}""",
            (child_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Atividade do marco não encontrada ou excluída.")
        descendants = conn.execute(
            f"SELECT id FROM acompanhamento_marcos_atividades WHERE parent_id = ? AND {_active_db_clause()}",
            (child_id,),
        ).fetchone()
        if descendants:
            raise HTTPException(status_code=409, detail="Esta atividade possui itens filhos. Exclua ou conclua os filhos antes de remover a atividade superior.")
        conn.execute(
            "UPDATE acompanhamento_marcos_atividades SET ativo = ?, atualizado_em = ? WHERE id = ?",
            (False if using_postgres() else 0, now_iso(), child_id),
        )
    return {"ok": True, "id": child_id, "marco_id": int(dict(row)["marco_id"]), "build": "4211-atividades-marco"}


@app.get("/api/acompanhamentos/marcos/{marco_id}/reprogramacoes")
def listar_reprogramacoes_marco(marco_id: int):
    init_db()
    marco_id = _parse_positive_int(marco_id)
    if marco_id <= 0:
        raise HTTPException(status_code=400, detail="Marco inválido.")
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT * FROM acompanhamento_marcos_reprogramacoes
             WHERE marco_id = ?
             ORDER BY id DESC
            """,
            (marco_id,),
        ).fetchall()
    items = [acompanhamento_marco_reprogramacao_to_dict(row) for row in rows]
    return {"ok": True, "items": items, "total": len(items), "build": "4020-marcos-teste"}


def _require_admin(request: Request) -> str:
    user = current_auth_user(request)
    if not is_admin_user_value(user):
        raise HTTPException(status_code=403, detail="Acesso restrito ao administrador.")
    return user


def _user_to_dict(row: Any) -> dict[str, Any]:
    data = dict(row or {})
    return {
        "id": int(data.get("id") or 0),
        "nome": normalize_text(data.get("nome")),
        "login": normalize_text(data.get("login")),
        "email": normalize_text(data.get("email")),
        "perfil": normalize_text(data.get("perfil") or "usuario"),
        "ativo": int(data.get("ativo") or 0),
        "criado_em": normalize_text(data.get("criado_em")),
        "atualizado_em": normalize_text(data.get("atualizado_em")),
        "ultimo_acesso_em": normalize_text(data.get("ultimo_acesso_em")),
    }


def _delegacao_to_dict(row: Any) -> dict[str, Any]:
    data = dict(row or {})
    return {
        "id": int(data.get("id") or 0),
        "dono_login": normalize_text(data.get("dono_login")),
        "delegado_login": normalize_text(data.get("delegado_login")),
        "pode_criar_tarefa": int(data.get("pode_criar_tarefa") or 0),
        "pode_ver_status": int(data.get("pode_ver_status") or 0),
        "pode_editar_tarefa_criada": int(data.get("pode_editar_tarefa_criada") or 0),
        "pode_cancelar_tarefa_criada": int(data.get("pode_cancelar_tarefa_criada") or 0),
        "ativo": int(data.get("ativo") or 0),
        "criado_em": normalize_text(data.get("criado_em")),
        "atualizado_em": normalize_text(data.get("atualizado_em")),
    }


@app.get("/api/admin/usuarios")
def admin_listar_usuarios(request: Request):
    _require_admin(request)
    init_db()
    with get_conn() as conn:
        ensure_auth_tables_schema(conn)
        bootstrap_auth_users(conn)
        rows = conn.execute("SELECT * FROM usuarios ORDER BY ativo DESC, perfil, nome, login").fetchall()
    return {"ok": True, "items": [_user_to_dict(row) for row in rows]}


@app.post("/api/admin/usuarios")
def admin_salvar_usuario(request: Request, payload: Optional[dict[str, Any]] = Body(default=None)):
    _require_admin(request)
    payload = dict(payload or {})
    login = normalize_text(payload.get("login") or "").lower()
    nome = normalize_text(payload.get("nome") or login)
    email = normalize_text(payload.get("email") or "")
    perfil = normalize_text(payload.get("perfil") or "usuario").lower()
    senha = str(payload.get("senha") or "")
    ativo = 1 if str(payload.get("ativo", "1")).lower() not in {"0", "false", "nao", "não", "no"} else 0
    user_id = int(payload.get("id") or 0)
    if not login:
        raise HTTPException(status_code=400, detail="Informe o login.")
    if perfil not in {"admin", "usuario"}:
        raise HTTPException(status_code=400, detail="Perfil inválido.")
    if senha and len(senha) < 12:
        raise HTTPException(status_code=400, detail="Senha deve ter pelo menos 12 caracteres.")
    timestamp = now_iso()
    with get_conn() as conn:
        ensure_auth_tables_schema(conn)
        if user_id:
            row = conn.execute("SELECT * FROM usuarios WHERE id = ?", (user_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Usuário não encontrado.")
            if dict(row).get("login") == current_auth_user(request) and (not ativo or perfil != "admin" or login != dict(row).get("login")):
                raise HTTPException(status_code=400, detail="Nao altere seu proprio perfil, login ou status de administrador.")
            if senha:
                conn.execute("""
                    UPDATE usuarios
                       SET nome = ?, login = ?, email = ?, perfil = ?, ativo = ?, senha_hash = ?, atualizado_em = ?
                     WHERE id = ?
                """, (nome, login, email, perfil, ativo, hash_password(senha), timestamp, user_id))
            else:
                conn.execute("""
                    UPDATE usuarios
                       SET nome = ?, login = ?, email = ?, perfil = ?, ativo = ?, atualizado_em = ?
                     WHERE id = ?
                """, (nome, login, email, perfil, ativo, timestamp, user_id))
            saved = conn.execute("SELECT * FROM usuarios WHERE id = ?", (user_id,)).fetchone()
        else:
            if not senha:
                raise HTTPException(status_code=400, detail="Informe a senha inicial.")
            existing = conn.execute("SELECT id FROM usuarios WHERE login = ?", (login,)).fetchone()
            if existing:
                raise HTTPException(status_code=409, detail="Login já cadastrado.")
            sql = "INSERT INTO usuarios (nome, login, email, senha_hash, perfil, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            if using_postgres():
                sql += " RETURNING id"
                cur = conn.execute(sql, (nome, login, email, hash_password(senha), perfil, ativo, timestamp, timestamp))
                saved_id = int(cur.fetchone()["id"])
            else:
                cur = conn.execute(sql, (nome, login, email, hash_password(senha), perfil, ativo, timestamp, timestamp))
                saved_id = int(cur.lastrowid)
            saved = conn.execute("SELECT * FROM usuarios WHERE id = ?", (saved_id,)).fetchone()
    return {"ok": True, "item": _user_to_dict(saved)}


@app.patch("/api/admin/usuarios/{user_id}/status")
def admin_alterar_status_usuario(request: Request, user_id: int, payload: Optional[dict[str, Any]] = Body(default=None)):
    _require_admin(request)
    payload = dict(payload or {})
    ativo = 1 if int(payload.get("ativo") or 0) == 1 else 0
    with get_conn() as conn:
        ensure_auth_tables_schema(conn)
        row = conn.execute("SELECT * FROM usuarios WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Usuário não encontrado.")
        if normalize_text(dict(row).get("login")) in {AUTH_USER, current_auth_user(request)} and ativo == 0:
            raise HTTPException(status_code=400, detail="Não desative o usuário administrador inicial.")
        conn.execute("UPDATE usuarios SET ativo = ?, atualizado_em = ? WHERE id = ?", (ativo, now_iso(), user_id))
        saved = conn.execute("SELECT * FROM usuarios WHERE id = ?", (user_id,)).fetchone()
    return {"ok": True, "item": _user_to_dict(saved)}


@app.get("/api/admin/delegacoes")
def admin_listar_delegacoes(request: Request):
    _require_admin(request)
    init_db()
    with get_conn() as conn:
        ensure_auth_tables_schema(conn)
        rows = conn.execute("SELECT * FROM agenda_delegacoes ORDER BY ativo DESC, dono_login, delegado_login").fetchall()
    return {"ok": True, "items": [_delegacao_to_dict(row) for row in rows]}


@app.post("/api/admin/delegacoes")
def admin_salvar_delegacao(request: Request, payload: Optional[dict[str, Any]] = Body(default=None)):
    _require_admin(request)
    payload = dict(payload or {})
    deleg_id = int(payload.get("id") or 0)
    dono_login = normalize_text(payload.get("dono_login") or "").lower()
    delegado_login = normalize_text(payload.get("delegado_login") or "").lower()
    if not dono_login or not delegado_login:
        raise HTTPException(status_code=400, detail="Informe dono e delegado.")
    flags = {
        "pode_criar_tarefa": 1 if int(payload.get("pode_criar_tarefa", 1) or 0) == 1 else 0,
        "pode_ver_status": 1 if int(payload.get("pode_ver_status", 1) or 0) == 1 else 0,
        "pode_editar_tarefa_criada": 1 if int(payload.get("pode_editar_tarefa_criada", 1) or 0) == 1 else 0,
        "pode_cancelar_tarefa_criada": 1 if int(payload.get("pode_cancelar_tarefa_criada", 1) or 0) == 1 else 0,
        "ativo": 1 if int(payload.get("ativo", 1) or 0) == 1 else 0,
    }
    timestamp = now_iso()
    with get_conn() as conn:
        ensure_auth_tables_schema(conn)
        dono = conn.execute("SELECT id FROM usuarios WHERE login = ? AND ativo = 1", (dono_login,)).fetchone()
        delegado = conn.execute("SELECT id FROM usuarios WHERE login = ? AND ativo = 1", (delegado_login,)).fetchone()
        if not dono or not delegado:
            raise HTTPException(status_code=400, detail="Dono ou delegado não encontrado/ativo.")
        if deleg_id:
            row = conn.execute("SELECT id FROM agenda_delegacoes WHERE id = ?", (deleg_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Delegação não encontrada.")
            conn.execute("""
                UPDATE agenda_delegacoes
                   SET dono_login = ?, delegado_login = ?, pode_criar_tarefa = ?, pode_ver_status = ?,
                       pode_editar_tarefa_criada = ?, pode_cancelar_tarefa_criada = ?, ativo = ?, atualizado_em = ?
                 WHERE id = ?
            """, (dono_login, delegado_login, flags["pode_criar_tarefa"], flags["pode_ver_status"], flags["pode_editar_tarefa_criada"], flags["pode_cancelar_tarefa_criada"], flags["ativo"], timestamp, deleg_id))
            saved = conn.execute("SELECT * FROM agenda_delegacoes WHERE id = ?", (deleg_id,)).fetchone()
        else:
            existing = conn.execute("SELECT id FROM agenda_delegacoes WHERE dono_login = ? AND delegado_login = ?", (dono_login, delegado_login)).fetchone()
            if existing:
                raise HTTPException(status_code=409, detail="Delegação já cadastrada para este par.")
            sql = """
                INSERT INTO agenda_delegacoes (dono_login, delegado_login, pode_criar_tarefa, pode_ver_status, pode_editar_tarefa_criada, pode_cancelar_tarefa_criada, ativo, criado_em, atualizado_em)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """
            if using_postgres():
                sql += " RETURNING id"
                cur = conn.execute(sql, (dono_login, delegado_login, flags["pode_criar_tarefa"], flags["pode_ver_status"], flags["pode_editar_tarefa_criada"], flags["pode_cancelar_tarefa_criada"], flags["ativo"], timestamp, timestamp))
                saved_id = int(cur.fetchone()["id"])
            else:
                cur = conn.execute(sql, (dono_login, delegado_login, flags["pode_criar_tarefa"], flags["pode_ver_status"], flags["pode_editar_tarefa_criada"], flags["pode_cancelar_tarefa_criada"], flags["ativo"], timestamp, timestamp))
                saved_id = int(cur.lastrowid)
            saved = conn.execute("SELECT * FROM agenda_delegacoes WHERE id = ?", (saved_id,)).fetchone()
    return {"ok": True, "item": _delegacao_to_dict(saved)}


@app.delete("/api/admin/delegacoes/{deleg_id}")
def admin_remover_delegacao(request: Request, deleg_id: int):
    _require_admin(request)
    with get_conn() as conn:
        ensure_auth_tables_schema(conn)
        row = conn.execute("SELECT * FROM agenda_delegacoes WHERE id = ?", (deleg_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Delegação não encontrada.")
        conn.execute("DELETE FROM agenda_delegacoes WHERE id = ?", (deleg_id,))
    return {"ok": True, "id": deleg_id}


def _delegate_active_delegations(user: str) -> list[dict[str, Any]]:
    init_db()
    with get_conn() as conn:
        ensure_auth_tables_schema(conn)
        rows = conn.execute(
            """
            SELECT d.*, u.nome AS dono_nome
              FROM agenda_delegacoes d
              LEFT JOIN usuarios u ON u.login = d.dono_login
             WHERE d.delegado_login = ? AND d.ativo = 1 AND d.pode_criar_tarefa = 1
             ORDER BY u.nome, d.dono_login
            """,
            (normalize_text(user).lower(),),
        ).fetchall()
    return [dict(row) for row in rows]


@app.get("/api/delegado/contexto")
def contexto_delegado(request: Request):
    user = _delegate_require_enabled(request)
    delegacoes = _delegate_active_delegations(user)
    return {
        "ok": True,
        "delegado": current_user_info(request).get("nome") or user,
        "delegacoes": [
            {"dono_login": d.get("dono_login"), "dono_nome": d.get("dono_nome") or d.get("dono_login")}
            for d in delegacoes
        ],
    }

def _delegate_item_to_dict(row: Any) -> dict[str, Any]:
    item = row_to_item(row)
    item["criado_por_delegado"] = True
    item["delegado_nome"] = DELEGATE_NAME or DELEGATE_USER or "Delegado"
    return item


def _delegate_require_enabled(request: Request) -> str:
    user = current_auth_user(request)
    if not is_delegate_user_value(user):
        raise HTTPException(status_code=403, detail="Use um login com perfil delegado para acessar esta função.")
    return user


@app.get("/api/delegado/tarefas")
def listar_tarefas_delegadas(request: Request):
    user = _delegate_require_enabled(request)
    init_db()
    fonte = delegate_source_for(user)
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT * FROM atividades
             WHERE fonte = ?
             ORDER BY data DESC, COALESCE(hora_inicio, '') DESC, id DESC
             LIMIT 200
            """,
            (fonte,),
        ).fetchall()
    items = [_delegate_item_to_dict(row) for row in rows]
    return {"ok": True, "items": items, "delegado": current_user_info(request).get("nome") or user}


@app.post("/api/delegado/tarefas")
def criar_tarefa_delegada(request: Request, payload: Optional[dict[str, Any]] = Body(default=None)):
    user = _delegate_require_enabled(request)
    payload = dict(payload or {})
    delegacoes = _delegate_active_delegations(user)
    if not delegacoes:
        raise HTTPException(status_code=403, detail="Este usuário delegado não possui agenda autorizada para criar tarefas.")
    requested_owner = normalize_text(payload.get("dono_login") or "").lower()
    delegacao = None
    if requested_owner:
        delegacao = next((d for d in delegacoes if normalize_text(d.get("dono_login")).lower() == requested_owner), None)
        if not delegacao:
            raise HTTPException(status_code=403, detail="Delegação não autorizada para esta agenda.")
    else:
        delegacao = delegacoes[0]
    dono_login = normalize_text(delegacao.get("dono_login")).lower()

    titulo = normalize_text(payload.get("titulo") or payload.get("title"))
    if not titulo:
        raise HTTPException(status_code=400, detail="Informe o título da tarefa.")
    data_value = normalize_db_date(payload.get("data") or date.today().isoformat())
    parse_date(data_value)
    prioridade = normalize_text(payload.get("prioridade") or "Média")
    projeto = normalize_text(payload.get("projeto") or "Tarefa delegada")
    descricao = normalize_text(payload.get("descricao") or payload.get("observacao") or "")
    delegated_by = current_user_info(request).get("nome") or user
    descricao_html = (
        f"<section class='note-history-entry'><div class='note-history-entry-body'>"
        f"<strong>{datetime.now().strftime('%d/%m/%Y, %H:%M')} — {delegated_by}</strong>"
        f"<p><span class='badge blue'>Tarefa delegada</span></p>"
        f"<p>{descricao or 'Tarefa criada pelo acesso delegado.'}</p>"
        f"</div></section>"
    )
    card_payload = {
        "data": data_value,
        "hora_inicio": normalize_text(payload.get("hora") or payload.get("hora_inicio") or ""),
        "titulo": titulo,
        "projeto": projeto,
        "tipo": "Tarefa",
        "status": normalize_text(payload.get("status") or "Pendente"),
        "prioridade": prioridade,
        "responsaveis": dono_login or normalize_text(payload.get("responsavel") or payload.get("responsaveis") or "Jackeline"),
        "pessoas": dono_login or normalize_text(payload.get("responsavel") or payload.get("responsaveis") or "Jackeline"),
        "descricao": descricao_html,
        "origem": delegate_source_for(user),
        "usuario_login": dono_login,
        "criado_por_login": normalize_text(user).lower(),
        "delegado_para_login": dono_login,
    }
    return salvar_card_agenda_executiva(card_payload)


@app.patch("/api/delegado/tarefas/{atividade_id}")
def atualizar_status_tarefa_delegada(request: Request, atividade_id: int, payload: Optional[dict[str, Any]] = Body(default=None)):
    user = _delegate_require_enabled(request)
    payload = dict(payload or {})
    status = normalize_text(payload.get("status") or "")
    if not status:
        raise HTTPException(status_code=400, detail="Informe o status.")
    fonte = delegate_source_for(user)
    timestamp = now_iso()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM atividades WHERE id = ? AND fonte = ?", (atividade_id, fonte)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Tarefa delegada não encontrada.")
        conn.execute("UPDATE atividades SET status = ?, atualizado_em = ? WHERE id = ? AND fonte = ?", (status, timestamp, atividade_id, fonte))
        saved = conn.execute("SELECT * FROM atividades WHERE id = ? AND fonte = ?", (atividade_id, fonte)).fetchone()
    return {"ok": True, "item": _delegate_item_to_dict(saved)}


@app.delete("/api/delegado/tarefas/{atividade_id}")
def cancelar_tarefa_delegada(request: Request, atividade_id: int):
    user = _delegate_require_enabled(request)
    fonte = delegate_source_for(user)
    timestamp = now_iso()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM atividades WHERE id = ? AND fonte = ?", (atividade_id, fonte)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Tarefa delegada não encontrada.")
        conn.execute("UPDATE atividades SET status = 'Cancelado', arquivada = 1, arquivado_em = ?, atualizado_em = ? WHERE id = ? AND fonte = ?", (timestamp, timestamp, atividade_id, fonte))
    return {"ok": True, "id": atividade_id}


@app.get("/api/projetos-registro/{atividade_id}")
def consultar_registro_projeto(atividade_id: int, request: Request, limite: int = Query(20, ge=1, le=100)):
    _require_admin(request)
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM projetos WHERE atividade_legada_id=?", (atividade_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Projeto não encontrado.")
        project = dict(row)
        history = conn.execute("SELECT * FROM projeto_historico WHERE projeto_id=? ORDER BY versao DESC LIMIT ?", (project['id'], limite)).fetchall()
        return {"projeto": project, "historico": [dict(entry) for entry in history]}


@app.post("/api/acompanhamentos/descricao")
def salvar_descricao_acompanhamento(request: Request, payload: dict[str, Any]):
    """Atualiza somente o campo descricao/pauta de um acompanhamento.

    Rota resiliente para o histórico de atualizações: evita recriar o acompanhamento
    inteiro quando a tela só precisa gravar uma nova entrada de histórico.
    """
    init_db()
    payload = dict(payload or {})
    raw_id = normalize_text(payload.get("atividade_id") or payload.get("id"))
    if not raw_id or not raw_id.isdigit():
        raise HTTPException(status_code=400, detail="Identificador do acompanhamento não informado.")
    atividade_id = int(raw_id)
    descricao = normalize_text(payload.get("descricao") or payload.get("historico") or "")
    timestamp = now_iso()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Acompanhamento não encontrado para atualizar histórico.")
        if not _activity_is_acompanhamento_python(row):
            raise HTTPException(status_code=400, detail="Registro não é um acompanhamento.")
        conn.execute(
            "UPDATE atividades SET descricao = ?, pauta = ?, atualizado_em = ? WHERE id = ?",
            (descricao, descricao, timestamp, atividade_id),
        )
        saved = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not saved:
            raise HTTPException(status_code=500, detail="Histórico salvo, mas não foi relido do banco.")
        project_uuid = sync_project(conn, saved, timestamp, 'Atualização de projeto', current_auth_user(request))
        item = row_to_item(saved)
        item["tipo"] = "Acompanhamento"
        item["projeto_uuid"] = project_uuid
    return {"ok": True, "id": atividade_id, "atividade_id": atividade_id, "item": item, "mensagem": "Histórico atualizado."}


@app.get("/api/acompanhamentos/historico")
def historico_acompanhamentos(
    status: str = Query("todos"),
    ano: int = Query(0, ge=0),
    busca: str = Query(""),
    limite: int = Query(250, ge=1, le=500),
):
    """Projetos encerrados preservados para consulta histórica."""
    init_db()
    status_norm = normalize_text(status).lower() or "todos"
    busca_norm = normalize_text(busca).lower()
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT * FROM atividades
                 WHERE (LOWER(COALESCE(tipo,'')) LIKE '%acomp%' OR LOWER(COALESCE(fonte,'')) LIKE '%acomp%')
                   AND (LOWER(COALESCE(status,'')) IN ('concluído','concluido','cancelado','cancelada','arquivada','arquivado','finalizado','finalizada')
                        OR LOWER(COALESCE(CAST(arquivada AS TEXT),'0')) IN ('1','true','t','yes','sim'))
                 ORDER BY COALESCE(
                     NULLIF(TRIM(CAST(concluido_em AS TEXT)), ''),
                     NULLIF(TRIM(CAST(arquivado_em AS TEXT)), ''),
                     NULLIF(TRIM(CAST(atualizado_em AS TEXT)), ''),
                     NULLIF(TRIM(CAST(criado_em AS TEXT)), ''),
                     CAST(data AS TEXT)
                 ) DESC, id DESC
                 LIMIT ?""",
            (limite,),
        ).fetchall()
        result=[]
        for row in rows:
            item=row_to_item(row)
            tipo_fonte=f"{normalize_text(item.get('tipo'))} {normalize_text(item.get('fonte'))}".lower()
            if 'acomp' not in tipo_fonte:
                continue
            st=normalize_text(item.get('status')).lower()
            if status_norm in ('concluidos','concluido','concluídos') and 'conclu' not in st:
                continue
            if status_norm in ('cancelados','cancelado') and 'cancel' not in st:
                continue
            ref=normalize_text(item.get('concluido_em') or item.get('arquivado_em') or item.get('atualizado_em') or item.get('data'))
            if ano:
                try:
                    if int(ref[:4]) != ano:
                        continue
                except Exception:
                    continue
            hay=' '.join([normalize_text(item.get('titulo')),normalize_text(item.get('projeto')),normalize_text(item.get('resumo_encerramento')),normalize_text(item.get('licoes_aprendidas'))]).lower()
            if busca_norm and busca_norm not in hay:
                continue
            aid=int(item.get('id') or 0)
            counts={}
            try:
                counts['entregas']=int(dict(conn.execute("SELECT COUNT(*) total FROM acompanhamento_marcos WHERE atividade_id=?",(aid,)).fetchone() or {}).get('total') or 0)
                counts['pendencias']=int(dict(conn.execute("SELECT COUNT(*) total FROM acompanhamento_pendencias WHERE atividade_id=?",(aid,)).fetchone() or {}).get('total') or 0)
                counts['riscos']=int(dict(conn.execute("SELECT COUNT(*) total FROM acompanhamento_riscos WHERE atividade_id=?",(aid,)).fetchone() or {}).get('total') or 0)
                counts['reprogramacoes']=int(dict(conn.execute("SELECT COUNT(*) total FROM acompanhamento_marcos_reprogramacoes WHERE atividade_id=?",(aid,)).fetchone() or {}).get('total') or 0)
            except Exception:
                counts={'entregas':0,'pendencias':0,'riscos':0,'reprogramacoes':0}
            item['historico_counts']=counts
            result.append(item)
    concluidos=sum(1 for x in result if 'conclu' in normalize_text(x.get('status')).lower())
    cancelados=sum(1 for x in result if 'cancel' in normalize_text(x.get('status')).lower())
    return {'ok':True,'total':len(result),'concluidos':concluidos,'cancelados':cancelados,'items':result,'build':'4180-historico-projetos'}


@app.get("/api/acompanhamentos/{atividade_id}/historico-detalhe")
def detalhe_historico_acompanhamento(atividade_id: int):
    init_db()
    with get_conn() as conn:
        row=conn.execute("SELECT * FROM atividades WHERE id=?",(atividade_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404,detail='Projeto histórico não encontrado.')
    item=row_to_item(row); item['tipo']='Acompanhamento'
    return {'ok':True,'item':item}


@app.post("/api/acompanhamentos/{atividade_id}/concluir")
def concluir_acompanhamento(request: Request, atividade_id: int, payload: Optional[dict[str, Any]] = Body(default=None)):
    """Conclui o projeto preservando memória de encerramento e todo o histórico."""
    init_db()
    if atividade_id <= 0:
        raise HTTPException(status_code=400, detail="Acompanhamento inválido.")
    payload=dict(payload or {})
    timestamp = now_iso()
    data_conclusao = normalize_db_date(payload.get('data_conclusao') or date.today().isoformat())
    parse_date(data_conclusao)
    resumo_encerramento=normalize_text(payload.get('resumo_encerramento'))
    licoes_aprendidas=normalize_text(payload.get('licoes_aprendidas'))
    concluido_por=normalize_text(payload.get('concluido_por')) or 'Usuário do sistema'
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Acompanhamento não encontrado.")
        atual = dict(row or {})
        tipo_fonte = f"{normalize_text(atual.get('tipo'))} {normalize_text(atual.get('fonte'))}".lower()
        if "acomp" not in tipo_fonte:
            raise HTTPException(status_code=400, detail="O registro informado não é um acompanhamento.")
        descricao_atual = normalize_text(atual.get("descricao"))
        nota = (
            '<hr><section class="note-history-entry"><div class="note-history-entry-body">'
            f'<strong>{timestamp} — Agenda Executiva</strong>'
            '<p><span class="badge green">Projeto concluído</span></p>'
            f'<p>Projeto concluído em {data_conclusao} por {concluido_por}.</p>'
            + (f'<p><strong>Resumo de encerramento:</strong> {resumo_encerramento}</p>' if resumo_encerramento else '')
            + (f'<p><strong>Lições aprendidas:</strong> {licoes_aprendidas}</p>' if licoes_aprendidas else '')
            + '</div></section>'
        )
        descricao_nova = descricao_atual if "Projeto concluído em" in descricao_atual[-2500:] else descricao_atual + nota
        conn.execute(
            """UPDATE atividades
                  SET status='Concluído', arquivada=1, arquivado_em=?, concluido_em=?, concluido_por=?,
                      resumo_encerramento=?, licoes_aprendidas=?, status_final='Concluído',
                      descricao=?, pauta=?, atualizado_em=?
                WHERE id=?""",
            (timestamp,data_conclusao,concluido_por,resumo_encerramento,licoes_aprendidas,descricao_nova,descricao_nova,timestamp,atividade_id),
        )
        saved=conn.execute("SELECT * FROM atividades WHERE id=?",(atividade_id,)).fetchone()
        project_uuid = sync_project(conn, saved, timestamp, 'Encerramento', current_auth_user(request))
        item=row_to_item(saved); item['tipo']='Acompanhamento'
        item["projeto_uuid"] = project_uuid
    return {'ok':True,'id':atividade_id,'atividade_id':atividade_id,'item':item,'status':'Concluído','arquivada':True,'mensagem':'Projeto concluído e enviado para o Histórico.','build':'4180-encerramento'}


@app.post("/api/acompanhamentos/{atividade_id}/reabrir")
def reabrir_acompanhamento(request: Request, atividade_id: int):
    """Reabre um projeto encerrado, mantendo intacta a memória do encerramento anterior."""
    init_db(); timestamp=now_iso()
    with get_conn() as conn:
        row=conn.execute("SELECT * FROM atividades WHERE id=?",(atividade_id,)).fetchone()
        if not row: raise HTTPException(status_code=404,detail='Projeto não encontrado.')
        if not _activity_is_acompanhamento_python(row):
            raise HTTPException(status_code=400, detail="Registro não é um acompanhamento.")
        atual=dict(row or {}); descricao=normalize_text(atual.get('descricao'))
        nota=(
            '<hr><section class="note-history-entry"><div class="note-history-entry-body">'
            f'<strong>{timestamp} — Agenda Executiva</strong><p><span class="badge blue">Projeto reaberto</span></p>'
            '<p>Projeto reaberto a partir do Histórico de Projetos.</p></div></section>'
        )
        conn.execute(
            """UPDATE atividades SET status='Em acompanhamento', arquivada=0, arquivado_em='',
                       status_final='', descricao=?, pauta=?, atualizado_em=? WHERE id=?""",
            (descricao+nota,descricao+nota,timestamp,atividade_id),
        )
        saved=conn.execute("SELECT * FROM atividades WHERE id=?",(atividade_id,)).fetchone()
        project_uuid = sync_project(conn, saved, timestamp, 'Reabertura', current_auth_user(request))
        item=row_to_item(saved); item['tipo']='Acompanhamento'
        item["projeto_uuid"] = project_uuid
    return {'ok':True,'item':item,'mensagem':'Projeto reaberto com sucesso.'}


@app.get("/api/acompanhamentos/{atividade_id}/report-final")
def report_final_acompanhamento(atividade_id: int):
    base=report_executivo_acompanhamento(atividade_id, dias=90)
    with get_conn() as conn:
        row=conn.execute("SELECT * FROM atividades WHERE id=?",(atividade_id,)).fetchone()
        if not row: raise HTTPException(status_code=404,detail='Projeto não encontrado.')
    item=dict(row or {})
    base.update({
        'tipo_report':'final',
        'data_conclusao':normalize_text(item.get('concluido_em') or item.get('arquivado_em') or item.get('atualizado_em'))[:10],
        'concluido_por':normalize_text(item.get('concluido_por')),
        'resumo_encerramento':normalize_text(item.get('resumo_encerramento')),
        'licoes_aprendidas':normalize_text(item.get('licoes_aprendidas')),
        'status_final':normalize_text(item.get('status_final') or item.get('status')),
    })
    return base


@app.delete("/api/acompanhamentos/{atividade_id}")
def excluir_acompanhamento(atividade_id: int, request: Request):
    """Arquiva um acompanhamento cancelado sem apagar seu historico.

    Build 3991: a exclusao passa a ser persistida no banco. O front-end nao
    depende mais do localStorage para manter o card oculto entre navegadores.
    """
    _require_admin(request)
    init_db()
    if atividade_id <= 0:
        raise HTTPException(status_code=400, detail="Acompanhamento invalido.")
    timestamp = now_iso()
    data_exclusao = date.today().isoformat()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Acompanhamento nao encontrado.")
        atual = dict(row or {})
        if not _acomp_is_project_record(atual):
            raise HTTPException(status_code=400, detail="O registro informado nao e um acompanhamento.")
        # O painel consolida registros por chave de projeto, nao por ID fisico.
        # Arquivar somente o ID exibido permite que outro registro do grupo reapareca.
        key = _acomp_title_key(atual)
        candidates = conn.execute("SELECT * FROM atividades").fetchall()
        archived_ids = []
        project_uuid = None
        actor = current_auth_user(request)
        for candidate in candidates:
            record = dict(candidate)
            rid = int(record['id'])
            if rid != atividade_id and (not key or _acomp_title_key(record) != key or not _acomp_is_project_record(record)):
                continue
            terminal = _acomp_norm_key(record.get('status')) in {'cancelado','cancelada','concluido','concluida','concluda','arquivado','arquivada','finalizado','finalizada'}
            archived = str(record.get('arquivada') or '0').lower() in {'1','true','t','yes','sim'}
            if rid != atividade_id and (terminal or archived):
                continue
            descricao_atual = normalize_text(record.get('descricao'))
            nota = (
                '<hr><section class="note-history-entry"><div class="note-history-entry-body">'
                f'<strong>{timestamp} — Agenda Executiva</strong>'
                '<p><span class="badge cancel">Projeto excluido</span></p>'
                f'<p>Projeto cancelado e arquivado em {data_exclusao}.</p></div></section>'
            )
            descricao_nova = descricao_atual if 'Projeto cancelado e arquivado' in descricao_atual else descricao_atual + nota
            conn.execute("""UPDATE atividades SET status='Cancelado', arquivada=1,
                arquivado_em=?, descricao=?, pauta=?, atualizado_em=? WHERE id=?""",
                (timestamp, descricao_nova, descricao_nova, timestamp, rid))
            saved = conn.execute("SELECT * FROM atividades WHERE id=?", (rid,)).fetchone()
            if not saved:
                raise HTTPException(status_code=500, detail="Nao foi possivel confirmar o arquivamento.")
            uuid = sync_project(conn, saved, timestamp, 'Arquivamento', actor)
            archived_ids.append(rid)
            if rid == atividade_id:
                project_uuid = uuid
                item = row_to_item(saved)
                item['tipo'] = 'Acompanhamento'
                item['projeto_uuid'] = project_uuid
        if atividade_id not in archived_ids:
            raise HTTPException(status_code=500, detail="Arquivamento nao confirmado.")

    return {
        "ok": True,
        "id": atividade_id,
        "arquivados_ids": archived_ids,
        "atividade_id": atividade_id,
        "item": item,
        "status": "Cancelado",
        "arquivada": True,
        "mensagem": "Projeto excluido da lista ativa e mantido no historico.",
        "build": "4000-acompanhamentos-prod",
    }


@app.post("/api/acompanhamentos/salvar")
def salvar_acompanhamento_independente(request: Request, payload: dict[str, Any]):
    """Cria ou atualiza um acompanhamento sem depender da Linha do Dia.

    Este endpoint é propositalmente independente de /api/agenda/salvar-card para evitar
    que salvar acompanhamento altere filtros, data, arquivamento ou deduplicação da Agenda.
    """
    init_db()
    payload = dict(payload or {})

    def clean(value: Any, default: str = "") -> str:
        value = normalize_text(value)
        return value if value else default

    raw_id = clean(payload.get("atividade_id") or payload.get("id"), "")
    if raw_id and (not raw_id.isdigit() or int(raw_id) <= 0):
        raise HTTPException(status_code=400, detail="Identificador inválido.")
    atividade_id: Optional[int] = int(raw_id) if raw_id.isdigit() else None
    data_value = normalize_db_date(payload.get("data") or date.today().isoformat())
    titulo = clean(payload.get("titulo") or payload.get("projeto"), "Novo acompanhamento")
    projeto = clean(payload.get("projeto") or titulo, titulo)
    status = clean(payload.get("status"), "Em acompanhamento")
    status_norm = normalize_text(status).lower()
    should_archive = status_norm in {"cancelada", "cancelado", "concluida", "concluído", "concluída", "finalizada", "finalizado", "arquivada", "arquivado"}
    pessoas = clean(payload.get("pessoas") or payload.get("responsaveis") or payload.get("responsáveis"), "")
    descricao = clean(payload.get("descricao") or payload.get("anotacoes") or payload.get("anotações"), "")
    timestamp = now_iso()
    # V4240: etiqueta explicita so e aplicada quando enviada. Atualizar
    # historico, escopo ou resumo nao altera a etapa de portfolio.
    tags_requested = _acomp_clean_tags(payload.get("tags")) if "tags" in payload else None

    with get_conn() as conn:
        if atividade_id:
            exists = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
            if exists:
                if not _activity_is_acompanhamento_python(exists):
                    raise HTTPException(status_code=400, detail="Registro não é um acompanhamento.")
                conn.execute(
                    """
                    UPDATE atividades
                       SET data = ?, hora_inicio = NULL, hora_fim = NULL, titulo = ?, tipo = 'Acompanhamento',
                           status = ?, prioridade = 'Média', projeto = ?, pessoas = ?, descricao = ?, pauta = ?,
                           fonte = 'Acompanhamentos', arquivada = ?, arquivado_em = ?, atualizado_em = ?
                     WHERE id = ?
                    """,
                    (db_date_value(data_value), titulo, status, projeto, pessoas, descricao, descricao,
                     db_archived_value(should_archive), timestamp if should_archive else "", timestamp, atividade_id),
                )
            else:
                raise HTTPException(status_code=404, detail="Acompanhamento não encontrado. Recarregue a página.")

        if not atividade_id:
            sql = """
                INSERT INTO atividades (
                    data, hora_inicio, hora_fim, titulo, tipo, status, prioridade,
                    projeto, pessoas, outlook_emails, descricao, objetivo, pauta,
                    decisao_esperada, checklist, proximo_passo, teams_link,
                    recorrente, frequencia_recorrencia, ocorrencias_recorrencia,
                    recorrencia_grupo, recorrencia_indice, fonte, outlook_entry_id,
                    arquivada, criado_em, atualizado_em, arquivado_em
                ) VALUES (?, NULL, NULL, ?, 'Acompanhamento', ?, 'Média', ?, ?, '', ?, '', ?, '', '', '', '', 0, '', 1, '', 0, 'Acompanhamentos', '', ?, ?, ?, ?)
            """
            if using_postgres():
                sql += " RETURNING id"
            cur = conn.execute(
                sql,
                (db_date_value(data_value), titulo, status, projeto, pessoas, descricao, descricao,
                 db_archived_value(should_archive), timestamp, timestamp, timestamp if should_archive else ""),
            )
            if using_postgres():
                atividade_id = int(cur.fetchone()["id"])
            else:
                atividade_id = int(cur.lastrowid)

        # Grava projeto e classificacao na mesma transacao. Isso impede
        # que uma solicitacao em Descoberta seja criada temporariamente
        # como Ativo caso o segundo POST falhe.
        if tags_requested is not None:
            tags_json = json.dumps(tags_requested, ensure_ascii=False)
            if using_postgres():
                conn.execute(
                    """INSERT INTO acompanhamento_painel_preferencias (acompanhamento_id, ordem, tags, atualizado_em)
                       VALUES (?, 0, ?, NOW())
                       ON CONFLICT (acompanhamento_id) DO UPDATE SET tags = EXCLUDED.tags, atualizado_em = NOW()""",
                    (atividade_id, tags_json),
                )
            else:
                conn.execute(
                    """INSERT INTO acompanhamento_painel_preferencias (acompanhamento_id, ordem, tags, atualizado_em)
                       VALUES (?, 0, ?, ?)
                       ON CONFLICT(acompanhamento_id) DO UPDATE SET tags = excluded.tags, atualizado_em = excluded.atualizado_em""",
                    (atividade_id, tags_json, timestamp),
                )
        preference = conn.execute(
            "SELECT tags FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?",
            (atividade_id,),
        ).fetchone()
        saved = conn.execute("SELECT * FROM atividades WHERE id = ?", (atividade_id,)).fetchone()
        if not saved:
            raise HTTPException(status_code=500, detail="Acompanhamento salvo, mas não foi relido do banco.")
        project_uuid = sync_project(conn, saved, timestamp, 'Cadastro ou edição', current_auth_user(request))
        item = row_to_item(saved)
        item["tipo"] = "Acompanhamento"
        item["projeto_uuid"] = project_uuid
        # Retorna a classificacao real para que salvar uma atualizacao
        # mantenha o card na mesma aba sem regressao de interface.
        item["tags"] = _acomp_clean_tags(dict(preference).get("tags")) if preference else ["Ativo"]
    return {"ok": True, "id": atividade_id, "atividade_id": atividade_id, "item": item, "mensagem": "Acompanhamento salvo no banco."}



@app.patch("/api/acompanhamentos/{atividade_id}/nome")
def renomear_projeto(atividade_id: int, request: Request, payload: dict[str, Any]):
    nome = str(payload.get("nome") or "").strip()
    if not nome or len(nome) > 250:
        raise HTTPException(status_code=400, detail="Informe um nome de 1 a 250 caracteres.")
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM atividades WHERE id=?", (atividade_id,)).fetchone()
        if not row or not _activity_is_acompanhamento_python(row):
            raise HTTPException(status_code=404, detail="Projeto não encontrado.")
        timestamp = now_iso()
        conn.execute("UPDATE atividades SET titulo=?, projeto=?, atualizado_em=? WHERE id=?", (nome, nome, timestamp, atividade_id))
        saved = conn.execute("SELECT * FROM atividades WHERE id=?", (atividade_id,)).fetchone()
        uid = sync_project(conn, saved, timestamp, "Renomeação", current_auth_user(request))
        return {"ok": True, "projeto_uuid": uid, "item": row_to_item(saved)}


@app.get("/api/agenda/linha-dia-resgate")
def linha_dia_resgate(data: Optional[str] = Query(None), incluir_todos_abertos: bool = Query(False)):
    """Endpoint de resgate e diagnóstico da Linha do Dia.

    Se a data exata estiver vazia, retorna também a recuperação ampla de itens
    abertos para impedir perda visual de tarefas/anotações.
    """
    init_db()
    selected = normalize_request_date(data or date.today().isoformat())
    exact_rows = query_rows_exact_date_failsafe(selected, include_done=False)
    exact_items = _items_from_rows_with_visibility_rescue(exact_rows, allow_acompanhamentos=False)
    line_rows = query_rows_for_line_day_failsafe(selected, include_done=False)
    line_items = _items_from_rows_with_visibility_rescue(line_rows, allow_acompanhamentos=False)
    recovery_rows = query_rows_open_recovery(selected, include_done=False) if incluir_todos_abertos or not line_items else []
    recovery_items = _items_from_rows_with_visibility_rescue(recovery_rows, allow_acompanhamentos=False)
    forced_items = _force_line_day_items_from_db(selected, include_done=False, allow_acompanhamentos=False) if (incluir_todos_abertos or not (line_items or recovery_items or exact_items)) else []

    diagnostico: dict[str, Any] = {"erro": ""}
    try:
        with get_conn() as conn:
            total_row = conn.execute("SELECT COUNT(*) AS total FROM atividades").fetchone()
            total_atividades = int(dict(total_row or {}).get("total") or 0)
            recent_rows = conn.execute(
                "SELECT id, data, hora_inicio, titulo, tipo, status, projeto, fonte, arquivada, atualizado_em FROM atividades ORDER BY id DESC LIMIT 25"
            ).fetchall()
            date_rows = conn.execute(
                "SELECT CAST(data AS TEXT) AS data_txt, COUNT(*) AS total FROM atividades GROUP BY CAST(data AS TEXT) ORDER BY CAST(data AS TEXT) DESC LIMIT 25"
            ).fetchall()
            diagnostico = {
                "total_atividades_banco": total_atividades,
                "datas_mais_recentes": [dict(r) for r in date_rows],
                "ultimos_registros": [dict(r) for r in recent_rows],
                "observacao": "Se total_atividades_banco for 0, o Render está apontando para banco vazio ou diferente do banco anterior.",
            }
    except Exception as exc:
        diagnostico = {"erro": str(exc)}

    pendencias_projeto = query_acompanhamento_pendencias_agenda(data_value=selected, incluir_atrasadas_hoje=True)
    base_items = line_items or recovery_items or exact_items or forced_items
    final_items = _dedupe_agenda_items_in_memory([*base_items, *pendencias_projeto])
    return {
        "status": "ok",
        "data": selected,
        "total": len(final_items),
        "total_dia": len(exact_items),
        "total_recuperacao_abertos": len(recovery_items),
        "total_resgate_forcado": len(forced_items),
        "items": final_items,
        "items_dia_exato": exact_items,
        "items_recuperacao_abertos": recovery_items,
        "items_resgate_forcado": forced_items,
        "resumo": resumo_from_items(final_items),
        "total_pendencias_projeto": len(pendencias_projeto),
        "diagnostico": diagnostico,
    }


@app.get("/api/agenda/debug-cards")
def debug_cards_agenda(data: Optional[str] = Query(None), titulo: str = Query("")):
    """Diagnóstico temporário para validar se o card existe no banco antes dos filtros."""
    init_db()
    where: list[str] = []
    params: list[Any] = []
    if data:
        d = normalize_db_date(data)
        parse_date(d)
        where.append("data = ?")
        params.append(d)
    if titulo:
        where.append("LOWER(COALESCE(titulo, '')) LIKE ?")
        params.append("%" + normalize_text(titulo).lower() + "%")
    sql = "SELECT * FROM atividades"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY data DESC, COALESCE(hora_inicio, '') DESC, id DESC LIMIT 100"
    with get_conn() as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
        raw = [row_to_item(r) for r in rows]
    visible = filter_hidden_agenda_items(_dedupe_agenda_items_in_memory(raw))
    return {"total_banco": len(raw), "total_visivel": len(visible), "items_banco": raw, "items_visiveis": visible}


# PulseOS V4230 - Central de Contatos: modulo isolado, sem migracao destrutiva.
from contatos_api import register_contatos_module
register_contatos_module(
    app, get_conn, using_postgres, init_db,
    current_auth_user, user_profile, is_authenticated, html_page_with_admin_sidebar,
)


# PulseOS V4231 - resgate seletivo de Implantacao Torniquetes.
# Mantem intactos os registros da Agenda Executiva e demais acompanhamentos.
from recuperacao_torniquetes import register_torniquetes_recovery
_recuperar_torniquetes_v4231 = register_torniquetes_recovery(
    app, get_conn, init_db, now_iso,
    current_auth_user, user_profile, is_authenticated,
)

@app.on_event("startup")
def startup_resgate_torniquetes_v4231() -> None:
    # Historical recovery must be deliberate, not a side effect of starting the app.
    if os.getenv("PULSEOS_ENABLE_LEGACY_STARTUP_RECOVERY", "0") != "1":
        return
    try:
        result = _recuperar_torniquetes_v4231()
        print("[PulseOS V4231] Resgate Torniquetes:", result.get("situacao"), result.get("id", ""))
    except Exception as exc:
        # Falha de resgate jamais deve impedir a Agenda de iniciar.
        print("[PulseOS V4231] Resgate nao executado:", str(exc))


# 05C.3: private workspace, isolated from all legacy activity routes.
from uuid import uuid4 as _private_uuid

class PrivateAgendaInput(BaseModel):
    titulo: str
    data: str
    concluida: bool = False


def _private_owner(request: Request) -> int:
    user = current_user_info(request)
    if not user or user.get("perfil") not in {"admin", "usuario"}:
        raise HTTPException(403, "Acesso restrito.")
    return int(user["id"])


def _private_schema(conn):
    conn.execute("CREATE TABLE IF NOT EXISTS agenda_privada (id TEXT PRIMARY KEY, usuario_id BIGINT NOT NULL, titulo TEXT NOT NULL, data TEXT NOT NULL, concluida INTEGER NOT NULL DEFAULT 0)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_agenda_privada_usuario_data ON agenda_privada(usuario_id, data)")


def _private_values(payload):
    title = payload.titulo.strip()
    if not title or len(title) > 300:
        raise HTTPException(422, "Informe um titulo de ate 300 caracteres.")
    try:
        day = date.fromisoformat(payload.data).isoformat()
        if day != payload.data:
            raise ValueError()
    except ValueError:
        raise HTTPException(422, "Data invalida.")
    return title, day, int(payload.concluida)


@app.get("/colaborador", include_in_schema=False)
def private_workspace(request: Request):
    _private_owner(request)
    return HTMLResponse((STATIC_DIR / "colaborador.html").read_text(encoding="utf-8"))


@app.get("/api/colaborador/agenda")
def private_list(request: Request):
    owner = _private_owner(request)
    with get_conn() as conn:
        _private_schema(conn)
        rows = conn.execute("SELECT id,titulo,data,concluida FROM agenda_privada WHERE usuario_id=? ORDER BY data,id", (owner,)).fetchall()
        return {"items": [dict(row) for row in rows]}


@app.post("/api/colaborador/agenda")
def private_create(request: Request, payload: PrivateAgendaInput):
    owner = _private_owner(request)
    values = _private_values(payload)
    item_id = _private_uuid().hex
    with get_conn() as conn:
        _private_schema(conn)
        conn.execute("INSERT INTO agenda_privada(id,usuario_id,titulo,data,concluida) VALUES(?,?,?,?,?)", (item_id,owner,*values))
    return {"id": item_id}


@app.put("/api/colaborador/agenda/{item_id}")
def private_update(request: Request, item_id: str, payload: PrivateAgendaInput):
    owner = _private_owner(request)
    values = _private_values(payload)
    with get_conn() as conn:
        _private_schema(conn)
        result = conn.execute("UPDATE agenda_privada SET titulo=?,data=?,concluida=? WHERE id=? AND usuario_id=?", (*values,item_id,owner))
        if not result.rowcount:
            raise HTTPException(404, "Registro nao encontrado.")
    return {"ok": True}


@app.delete("/api/colaborador/agenda/{item_id}")
def private_delete(request: Request, item_id: str):
    owner = _private_owner(request)
    with get_conn() as conn:
        _private_schema(conn)
        result = conn.execute("DELETE FROM agenda_privada WHERE id=? AND usuario_id=?", (item_id,owner))
        if not result.rowcount:
            raise HTTPException(404, "Registro nao encontrado.")
    return {"ok": True}


@app.get("/api/colaborador/projetos")
def private_shared_projects(request: Request):
    _private_owner(request)
    init_db()
    with get_conn() as conn:
        rows = conn.execute("SELECT nome,status FROM projetos WHERE arquivado=0 ORDER BY nome LIMIT 500").fetchall()
        return {"items": [dict(row) for row in rows]}


# 05C.4: explicit shared project surface; never expose arbitrary legacy activity IDs.
class SharedProjectRename(BaseModel):
    nome: str

def _shared_project_row(conn, project_id):
    row = conn.execute("SELECT a.* FROM projetos p JOIN atividades a ON a.id=p.atividade_legada_id WHERE p.id=? AND p.arquivado=0", (project_id,)).fetchone()
    if not row or not _activity_is_acompanhamento_python(row) or bool(dict(row).get("arquivada")):
        raise HTTPException(404, "Projeto ativo nao encontrado.")
    return row

@app.get("/api/colaborador/carteira")
def shared_portfolio(request: Request):
    _private_owner(request)
    init_db()
    with get_conn() as conn:
        rows = conn.execute("SELECT p.id,p.nome,p.status FROM projetos p JOIN atividades a ON a.id=p.atividade_legada_id WHERE p.arquivado=0 ORDER BY p.nome").fetchall()
        items = []
        for row in rows:
            try:
                _shared_project_row(conn, row["id"])
            except HTTPException:
                continue
            items.append(dict(row))
        return {"items": items}

@app.get("/api/colaborador/projetos/{project_id}")
def shared_project_detail(request: Request, project_id: str):
    _private_owner(request)
    init_db()
    with get_conn() as conn:
        row = dict(_shared_project_row(conn, project_id))
        return {"id": project_id, "nome": row["titulo"], "status": row["status"]}

@app.patch("/api/colaborador/projetos/{project_id}")
def shared_project_rename(request: Request, project_id: str, payload: SharedProjectRename):
    _private_owner(request)
    name = payload.nome.strip()
    if not name or len(name)>250:
        raise HTTPException(422, "Informe um nome de 1 a 250 caracteres.")
    init_db()
    with get_conn() as conn:
        row = _shared_project_row(conn, project_id)
        timestamp = now_iso()
        conn.execute("UPDATE atividades SET titulo=?, projeto=?, atualizado_em=? WHERE id=?", (name,name,timestamp,row["id"]))
        saved = conn.execute("SELECT * FROM atividades WHERE id=?", (row["id"],)).fetchone()
        sync_project(conn,saved,timestamp,"Renomeacao colaborativa",current_auth_user(request))
        return {"ok": True, "id": project_id, "nome": name}

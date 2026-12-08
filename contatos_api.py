"""PulseOS - Central de Contatos (v4230).

MVP single-tenant, with permissions inherited from the PulseOS session.
Creates only new tables; never modifies existing business records.
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import threading
import unicodedata
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.parse import urlparse

from fastapi import Body, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field


class EmpresaContatoPayload(BaseModel):
    nome: str = Field(min_length=2, max_length=150)
    tipo: str = Field(default="Fornecedor", max_length=20)
    especialidade: str = Field(default="", max_length=130)
    cidade: str = Field(default="", max_length=90)
    uf: str = Field(default="", max_length=2)
    filiais: list[str] = Field(default_factory=list, max_length=80)
    plantao: bool = False
    observacoes: str = Field(default="", max_length=3000)


class PessoaContatoPayload(BaseModel):
    nome: str = Field(min_length=2, max_length=140)
    funcao: str = Field(default="", max_length=120)
    telefone: str = Field(default="", max_length=32)
    whatsapp: str = Field(default="", max_length=32)
    email: str = Field(default="", max_length=180)
    canal_preferencial: str = Field(default="", max_length=16)


class SituacaoContatoPayload(BaseModel):
    ativo: bool


class FavoritoContatoPayload(BaseModel):
    favorito: bool


def _clean(value: Any) -> str:
    return " ".join(str(value or "").strip().split())


def _key(value: Any) -> str:
    return "".join(ch for ch in unicodedata.normalize("NFKD", _clean(value).casefold()) if not unicodedata.combining(ch))


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _data(row: Any) -> dict[str, Any]:
    return dict(row)


def _check_phone(value: str, label: str) -> str:
    value = _clean(value)
    if not value:
        return ""
    if not re.fullmatch(r"\+?[\d() .\-]{8,32}", value):
        raise HTTPException(422, f"{label}: utilize apenas números, espaços, parênteses, + ou hífen.")
    digits = re.sub(r"\D", "", value)
    if not 8 <= len(digits) <= 15:
        raise HTTPException(422, f"{label}: informe um número válido (8 a 15 dígitos).")
    return value


def _company_values(payload: EmpresaContatoPayload) -> dict[str, Any]:
    name = _clean(payload.nome)
    if len(name) < 2:
        raise HTTPException(422, "Informe o nome do fornecedor, prestador ou colaborador.")
    t = _clean(payload.tipo)
    if t not in ("Fornecedor", "Prestador", "Ambos", "Colaborador"):
        raise HTTPException(422, "Tipo inválido. Escolha Fornecedor, Prestador, Ambos ou Colaborador.")
    uf = _clean(payload.uf).upper()
    if uf and not re.fullmatch(r"[A-Z]{2}", uf):
        raise HTTPException(422, "UF inválida. Use duas letras.")
    branches = list(dict.fromkeys(_clean(v) for v in payload.filiais if _clean(v)))
    if len(branches) > 80 or any(len(n) > 100 for n in branches):
        raise HTTPException(422, "O cadastro aceita até 80 filiais, com até 100 caracteres cada.")
    return {"nome": name, "nome_chave": _key(name), "tipo": t,
            "especialidade": _clean(payload.especialidade), "cidade": _clean(payload.cidade),
            "uf": uf, "filiais": branches, "plantao": int(payload.plantao),
            "observacoes": str(payload.observacoes or "").strip()}


def _person_values(payload: PessoaContatoPayload) -> dict[str, Any]:
    name = _clean(payload.nome)
    if len(name) < 2:
        raise HTTPException(422, "Informe o nome da pessoa de contato.")
    email = _clean(payload.email).lower()
    if email and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(422, "Informe um e-mail válido.")
    phone = _check_phone(payload.telefone, "Telefone")
    whats = _check_phone(payload.whatsapp, "WhatsApp")
    pref = _clean(payload.canal_preferencial)
    if pref and pref not in ("WhatsApp", "Telefone", "E-mail"):
        raise HTTPException(422, "Canal preferencial inválido.")
    if pref == "WhatsApp" and not whats or pref == "Telefone" and not phone or pref == "E-mail" and not email:
        raise HTTPException(422, "Preencha o canal de comunicação indicado como preferencial.")
    if not (phone or whats or email):
        raise HTTPException(422, "Informe pelo menos um canal de comunicação.")
    return {"nome": name, "nome_chave": _key(name), "funcao": _clean(payload.funcao),
            "telefone": phone, "whatsapp": whats, "email": email, "canal_preferencial": pref}


def _csv_safe(value: Any) -> str:
    """Neutralize formula injection when opening exported CSV in spreadsheets."""
    s = str(value if value is not None else "")
    if s.lstrip().startswith(("=", "+", "-", "@")) or s.startswith(("\t", "\r", "\n")):
        return "'" + s
    return s


def register_contatos_module(
    app: Any,
    get_conn: Callable,
    using_postgres: Callable[[], bool],
    init_db: Callable[[], None],
    current_auth_user: Callable,
    user_profile: Callable,
    is_authenticated: Callable,
    html_page_with_admin_sidebar: Callable,
) -> None:
    schema_ready = False
    schema_lock = threading.Lock()

    def ready() -> None:
        nonlocal schema_ready
        if schema_ready:
            return
        with schema_lock:
            if schema_ready:
                return
            init_db()
            id_type = "BIGSERIAL PRIMARY KEY" if using_postgres() else "INTEGER PRIMARY KEY AUTOINCREMENT"
            fk_id_type = "BIGINT" if using_postgres() else "INTEGER"
            with get_conn() as conn:
                conn.execute(f"""CREATE TABLE IF NOT EXISTS contatos_empresas (
                    id {id_type}, nome TEXT NOT NULL, nome_chave TEXT NOT NULL UNIQUE,
                    tipo TEXT NOT NULL DEFAULT 'Fornecedor', especialidade TEXT NOT NULL DEFAULT '',
                    cidade TEXT NOT NULL DEFAULT '', uf TEXT NOT NULL DEFAULT '',
                    plantao INTEGER NOT NULL DEFAULT 0, observacoes TEXT NOT NULL DEFAULT '',
                    ativo INTEGER NOT NULL DEFAULT 1,
                    criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL)""")
                conn.execute(f"""CREATE TABLE IF NOT EXISTS contatos_pessoas (
                    id {id_type}, empresa_id {fk_id_type} NOT NULL REFERENCES contatos_empresas(id),
                    nome TEXT NOT NULL, nome_chave TEXT NOT NULL,
                    funcao TEXT NOT NULL DEFAULT '', telefone TEXT NOT NULL DEFAULT '',
                    whatsapp TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
                    canal_preferencial TEXT NOT NULL DEFAULT '', ativo INTEGER NOT NULL DEFAULT 1,
                    criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL,
                    UNIQUE(empresa_id, nome_chave))""")
                conn.execute(f"""CREATE TABLE IF NOT EXISTS contatos_filiais (
                    empresa_id {fk_id_type} NOT NULL REFERENCES contatos_empresas(id),
                    filial TEXT NOT NULL, PRIMARY KEY(empresa_id, filial))""")
                conn.execute(f"""CREATE TABLE IF NOT EXISTS contatos_favoritos (
                    usuario_login TEXT NOT NULL,
                    empresa_id {fk_id_type} NOT NULL REFERENCES contatos_empresas(id),
                    PRIMARY KEY(usuario_login, empresa_id))""")
                conn.execute(f"""CREATE TABLE IF NOT EXISTS contatos_auditoria (
                    id {id_type}, usuario_login TEXT NOT NULL, entidade TEXT NOT NULL,
                    entidade_id INTEGER NOT NULL, acao TEXT NOT NULL,
                    campos TEXT NOT NULL DEFAULT '[]', criado_em TEXT NOT NULL)""")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_contatos_pessoas_empresa ON contatos_pessoas(empresa_id)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_contatos_empresas_ativo ON contatos_empresas(ativo)")
            schema_ready = True

    def auth(request: Request, write: bool = False) -> str:
        # Falha segura: dados pessoais nao ficam publicos se o login global for desativado.
        if os.getenv("AGENDA_GP_AUTH_ENABLED", "1").strip().lower() in {"0", "false", "no", "off"}:
            raise HTTPException(503, "Ative a autenticacao do PulseOS para utilizar a Central de Contatos.")
        if not is_authenticated(request):
            raise HTTPException(401, "Sessão expirada. Entre novamente no PulseOS.")
        login = current_auth_user(request)
        if not login:
            raise HTTPException(401, "Sessão inválida.")
        if write and user_profile(login) != "admin":
            raise HTTPException(403, "Somente administradores podem alterar a Central de Contatos.")
        if write:
            origin = request.headers.get("origin", "")
            if origin:
                site = urlparse(str(request.base_url)).netloc
                if urlparse(origin).netloc != site or urlparse(origin).scheme not in {"http", "https"}:
                    raise HTTPException(403, "Origem da solicitação não autorizada.")
        return login

    def audit(conn: Any, login: str, entity: str, ident: int, action: str, fields: list[str]) -> None:
        conn.execute("INSERT INTO contatos_auditoria (usuario_login,entidade,entidade_id,acao,campos,criado_em) VALUES (?,?,?,?,?,?)",
                     (login, entity, ident, action, json.dumps(fields, ensure_ascii=False), _now()))

    def ident_from_insert(conn: Any, statement: str, values: tuple[Any, ...]) -> int:
        if using_postgres():
            row = conn.execute(statement + " RETURNING id", values).fetchone()
            return int(row["id"])
        cur = conn.execute(statement, values)
        return int(cur.lastrowid)

    def checked_company(conn: Any, company_id: int) -> dict:
        row = conn.execute("SELECT * FROM contatos_empresas WHERE id = ?", (company_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Empresa não encontrada.")
        return _data(row)

    def checked_person(conn: Any, person_id: int) -> dict:
        row = conn.execute("SELECT * FROM contatos_pessoas WHERE id = ?", (person_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Pessoa de contato não encontrada.")
        return _data(row)

    def check_duplicate(conn: Any, table: str, key: str, self_id: int = 0, company_id: int = 0):
        if table == "contatos_empresas":
            row = conn.execute("SELECT id FROM contatos_empresas WHERE nome_chave = ?", (key,)).fetchone()
        else:
            row = conn.execute("SELECT id FROM contatos_pessoas WHERE empresa_id = ? AND nome_chave = ?", (company_id, key)).fetchone()
        if row and int(row["id"]) != self_id:
            raise HTTPException(409, "Já existe um registro com esse nome. Edite ou reative o cadastro existente.")

    def replace_branches(conn: Any, company_id: int, branches: list[str]) -> None:
        conn.execute("DELETE FROM contatos_filiais WHERE empresa_id = ?", (company_id,))
        for branch in branches:
            conn.execute("INSERT INTO contatos_filiais (empresa_id, filial) VALUES (?, ?)", (company_id, branch))

    def query_companies(login: str, include_inactive: bool = False) -> tuple[list[dict], dict]:
        ready()
        with get_conn() as conn:
            rows = conn.execute("SELECT * FROM contatos_empresas WHERE ativo = 1 OR ? = 1 ORDER BY nome LIMIT 5001", (int(include_inactive),)).fetchall()
            truncated = len(rows) > 5000
            rows = rows[:5000]
            ids = [int(r["id"]) for r in rows]
            if not ids:
                return [], {"empresas": 0, "pessoas": 0, "filiais": 0, "favoritos": 0, "truncado": False}
            all_branches = conn.execute("SELECT empresa_id, filial FROM contatos_filiais ORDER BY filial").fetchall()
            all_people = conn.execute("SELECT * FROM contatos_pessoas ORDER BY nome").fetchall()
            all_favs = conn.execute("SELECT empresa_id FROM contatos_favoritos WHERE usuario_login = ?", (login,)).fetchall()
        companies = []
        by_id: dict[int, dict] = {}
        for row in rows:
            c = _data(row); c["id"] = int(c["id"])
            c["plantao"] = bool(c.get("plantao")); c["ativo"] = bool(c.get("ativo"))
            c["filiais"] = []; c["pessoas"] = []
            c["favorito"] = False
            companies.append(c); by_id[c["id"]] = c
        for row in all_branches:
            c = by_id.get(int(row["empresa_id"]))
            if c: c["filiais"].append(row["filial"])
        for row in all_people:
            c = by_id.get(int(row["empresa_id"]))
            if not c: continue
            p = _data(row); p["id"] = int(p["id"]); p["empresa_id"] = int(p["empresa_id"])
            p["ativo"] = bool(p.get("ativo"))
            if not include_inactive and not p["ativo"]:
                continue
            c["pessoas"].append(p)
        fav_ids = {int(row["empresa_id"]) for row in all_favs}
        for c in companies: c["favorito"] = c["id"] in fav_ids
        valid = [c for c in companies if c["ativo"]]
        branches = set(b for c in valid for b in c["filiais"])
        return companies, {"empresas": len(valid), "pessoas": sum(sum(1 for p in c["pessoas"] if p["ativo"]) for c in valid),
                           "filiais": len(branches), "favoritos": sum(1 for c in valid if c["favorito"]), "truncado": truncated}

    @app.get("/contatos", include_in_schema=False)
    def contatos_page(request: Request):
        auth(request)
        return html_page_with_admin_sidebar("contatos.html")

    @app.get("/api/contatos/listar")
    def contatos_list(request: Request, incluir_inativos: bool = Query(False)):
        login = auth(request)
        is_admin = user_profile(login) == "admin"
        companies, metrics = query_companies(login, include_inactive=is_admin and incluir_inativos)
        return {"ok": True, "empresas": companies, "indicadores": metrics, "pode_editar": is_admin}

    @app.post("/api/contatos/empresas", status_code=201)
    def create_company(request: Request, payload: EmpresaContatoPayload):
        login = auth(request, True)
        data = _company_values(payload); ready(); now = _now()
        with get_conn() as conn:
            check_duplicate(conn, "contatos_empresas", data["nome_chave"])
            ident = ident_from_insert(conn, """INSERT INTO contatos_empresas
                (nome,nome_chave,tipo,especialidade,cidade,uf,plantao,observacoes,ativo,criado_em,atualizado_em)
                VALUES (?,?,?,?,?,?,?,?,1,?,?)""",
                (data["nome"],data["nome_chave"],data["tipo"],data["especialidade"],data["cidade"],data["uf"],
                 data["plantao"],data["observacoes"],now,now))
            replace_branches(conn, ident, data["filiais"])
            audit(conn, login, "empresa", ident, "criar", list(data))
        return {"ok": True, "id": ident}

    @app.put("/api/contatos/empresas/{empresa_id}")
    def edit_company(request: Request, empresa_id: int, payload: EmpresaContatoPayload):
        login = auth(request, True); data = _company_values(payload); ready()
        with get_conn() as conn:
            checked_company(conn, empresa_id)
            check_duplicate(conn, "contatos_empresas", data["nome_chave"], empresa_id)
            conn.execute("""UPDATE contatos_empresas SET nome=?,nome_chave=?,tipo=?,especialidade=?,cidade=?,uf=?,
                plantao=?,observacoes=?,atualizado_em=? WHERE id=?""",
                (data["nome"],data["nome_chave"],data["tipo"],data["especialidade"],data["cidade"],data["uf"],
                 data["plantao"],data["observacoes"],_now(),empresa_id))
            replace_branches(conn, empresa_id, data["filiais"])
            audit(conn, login, "empresa", empresa_id, "editar", list(data))
        return {"ok": True, "id": empresa_id}

    @app.patch("/api/contatos/empresas/{empresa_id}/situacao")
    def company_status(request: Request, empresa_id: int, payload: SituacaoContatoPayload):
        login = auth(request, True); ready()
        with get_conn() as conn:
            checked_company(conn, empresa_id)
            conn.execute("UPDATE contatos_empresas SET ativo = ?, atualizado_em = ? WHERE id = ?",
                         (int(payload.ativo), _now(), empresa_id))
            audit(conn, login, "empresa", empresa_id, "reativar" if payload.ativo else "inativar", ["ativo"])
        return {"ok": True, "id": empresa_id, "ativo": payload.ativo}

    @app.post("/api/contatos/empresas/{empresa_id}/pessoas", status_code=201)
    def create_person(request: Request, empresa_id: int, payload: PessoaContatoPayload):
        login = auth(request, True); data = _person_values(payload); ready(); now = _now()
        with get_conn() as conn:
            company = checked_company(conn, empresa_id)
            if not int(company["ativo"]):
                raise HTTPException(409, "Reative a empresa antes de adicionar novos contatos.")
            check_duplicate(conn, "contatos_pessoas", data["nome_chave"], company_id=empresa_id)
            person_id = ident_from_insert(conn, """INSERT INTO contatos_pessoas
                (empresa_id,nome,nome_chave,funcao,telefone,whatsapp,email,canal_preferencial,ativo,criado_em,atualizado_em)
                VALUES (?,?,?,?,?,?,?,?,1,?,?)""",
                (empresa_id,data["nome"],data["nome_chave"],data["funcao"],data["telefone"],data["whatsapp"],
                 data["email"],data["canal_preferencial"],now,now))
            audit(conn, login, "pessoa", person_id, "criar", list(data))
        return {"ok": True, "id": person_id}

    @app.put("/api/contatos/pessoas/{pessoa_id}")
    def edit_person(request: Request, pessoa_id: int, payload: PessoaContatoPayload):
        login = auth(request, True); data = _person_values(payload); ready()
        with get_conn() as conn:
            current = checked_person(conn, pessoa_id)
            check_duplicate(conn, "contatos_pessoas", data["nome_chave"], pessoa_id, int(current["empresa_id"]))
            conn.execute("""UPDATE contatos_pessoas SET nome=?,nome_chave=?,funcao=?,telefone=?,whatsapp=?,email=?,
                canal_preferencial=?,atualizado_em=? WHERE id=?""",
                (data["nome"],data["nome_chave"],data["funcao"],data["telefone"],data["whatsapp"],data["email"],
                 data["canal_preferencial"],_now(),pessoa_id))
            audit(conn, login, "pessoa", pessoa_id, "editar", list(data))
        return {"ok": True, "id": pessoa_id}

    @app.patch("/api/contatos/pessoas/{pessoa_id}/situacao")
    def person_status(request: Request, pessoa_id: int, payload: SituacaoContatoPayload):
        login = auth(request, True); ready()
        with get_conn() as conn:
            current = checked_person(conn, pessoa_id)
            if payload.ativo and not int(checked_company(conn, int(current["empresa_id"]))["ativo"]):
                raise HTTPException(409, "Reative a empresa antes de reativar o contato.")
            conn.execute("UPDATE contatos_pessoas SET ativo = ?, atualizado_em = ? WHERE id = ?", (int(payload.ativo), _now(), pessoa_id))
            audit(conn, login, "pessoa", pessoa_id, "reativar" if payload.ativo else "inativar", ["ativo"])
        return {"ok": True, "id": pessoa_id, "ativo": payload.ativo}

    @app.post("/api/contatos/empresas/{empresa_id}/favorito")
    def company_favorite(request: Request, empresa_id: int, payload: FavoritoContatoPayload):
        login = auth(request)  # Every signed-in, non-delegated user may save own favorites.
        origin = request.headers.get("origin", "")
        if origin and (urlparse(origin).netloc != urlparse(str(request.base_url)).netloc or urlparse(origin).scheme not in {"http", "https"}):
            raise HTTPException(403, "Origem da solicitação não autorizada.")
        ready()
        with get_conn() as conn:
            checked_company(conn, empresa_id)
            if payload.favorito:
                row = conn.execute("SELECT 1 FROM contatos_favoritos WHERE usuario_login=? AND empresa_id=?", (login,empresa_id)).fetchone()
                if not row:
                    conn.execute("INSERT INTO contatos_favoritos(usuario_login,empresa_id) VALUES (?,?)", (login,empresa_id))
            else:
                conn.execute("DELETE FROM contatos_favoritos WHERE usuario_login=? AND empresa_id=?", (login,empresa_id))
        return {"ok": True, "favorito": payload.favorito}

    @app.get("/api/contatos/exportar.csv", include_in_schema=False)
    def export_csv(request: Request):
        login = auth(request, True)
        companies, _ = query_companies(login, include_inactive=False)
        buf = io.StringIO(newline="")
        writer = csv.writer(buf, delimiter=";", quoting=csv.QUOTE_ALL)
        writer.writerow(["Empresa", "Tipo", "Especialidade", "Cidade", "UF", "Filiais atendidas", "Plantão",
                         "Contato", "Função", "Telefone", "WhatsApp", "E-mail", "Canal preferencial"])
        for c in companies:
            contacts = [p for p in c["pessoas"] if p["ativo"]] or [None]
            for p in contacts:
                row = [c["nome"], c["tipo"], c["especialidade"], c["cidade"], c["uf"], ", ".join(c["filiais"]),
                       "Sim" if c["plantao"] else "Não", (p or {}).get("nome",""), (p or {}).get("funcao",""),
                       (p or {}).get("telefone",""), (p or {}).get("whatsapp",""), (p or {}).get("email",""),
                       (p or {}).get("canal_preferencial","")]
                writer.writerow([_csv_safe(v) for v in row])
        return Response(content="\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="pulseos_contatos.csv"',
                                 "Cache-Control": "no-store"})

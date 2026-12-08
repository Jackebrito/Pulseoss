"""Additive project identity and history bridge; legacy IDs remain authoritative."""
from uuid import uuid4
import json


def ensure_schema(conn):
    conn.execute('''CREATE TABLE IF NOT EXISTS projetos (
        id TEXT PRIMARY KEY, atividade_legada_id BIGINT NOT NULL UNIQUE,
        nome TEXT NOT NULL, status TEXT NOT NULL, arquivado INTEGER NOT NULL,
        atualizado_em TEXT NOT NULL)''')
    conn.execute('''CREATE TABLE IF NOT EXISTS projeto_historico (
        id TEXT PRIMARY KEY, projeto_id TEXT NOT NULL REFERENCES projetos(id),
        versao INTEGER NOT NULL,
        ocorrido_em TEXT NOT NULL, categoria TEXT NOT NULL, titulo TEXT NOT NULL,
        autor TEXT NOT NULL, conteudo TEXT NOT NULL, UNIQUE(projeto_id, versao))''')
    conn.execute('CREATE INDEX IF NOT EXISTS idx_projeto_historico ON projeto_historico(projeto_id, ocorrido_em)')


def sync_project(conn, row, timestamp, category='Importacao legada', author=''):
    row = dict(row)
    legacy = int(row['id'])
    name = str(row.get('titulo') or row.get('projeto') or '')
    status = str(row.get('status') or '')
    archived = int(bool(row.get('arquivada')))
    conn.execute('''INSERT INTO projetos(id, atividade_legada_id, nome, status, arquivado, atualizado_em)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(atividade_legada_id) DO NOTHING''',
        (str(uuid4()), legacy, name, status, archived, timestamp))
    project = dict(conn.execute('SELECT * FROM projetos WHERE atividade_legada_id=?', (legacy,)).fetchone())
    content = json.dumps({'descricao': str(row.get('descricao') or ''), 'nome': name,
                          'status': status, 'arquivado': archived}, ensure_ascii=False, sort_keys=True)
    conn.execute("UPDATE projetos SET id=id WHERE id=?", (project['id'],))
    previous = conn.execute('SELECT conteudo, versao FROM projeto_historico WHERE projeto_id=? ORDER BY versao DESC LIMIT 1', (project['id'],)).fetchone()
    if previous is None or previous['conteudo'] != content:
        conn.execute('INSERT INTO projeto_historico(id, projeto_id, versao, ocorrido_em, categoria, titulo, autor, conteudo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                     (str(uuid4()), project['id'], int(previous['versao']) + 1 if previous else 1, timestamp, category, category, author, content))
        conn.execute('UPDATE projetos SET nome=?, status=?, arquivado=?, atualizado_em=? WHERE id=?',
                     (name, status, archived, timestamp, project['id']))
    return project['id']

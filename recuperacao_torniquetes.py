"""PulseOS V4234 - verificacao e recuperacao assistida de Implantacao Torniquetes.

Nenhum projeto e inserido; registros da Agenda e vinculos dos marcos ficam
intactos. O startup e somente leitura. Reabertura manual exige administrador,
conferencia de ID e confirmacao explicita.
"""
from __future__ import annotations

import os
import re
import json
import unicodedata
from typing import Any, Callable

from fastapi import Body, HTTPException, Request

_TARGET_NAMES = frozenset({
    'implantacao torniquetes',
    'implantacao de torniquetes',
    'implantacao dos torniquetes',
    'implantacao de torniquete',
    'projeto implantacao torniquetes',
    'projeto implantacao de torniquetes',
    'projeto implantacao dos torniquetes',
})
_DONE_NAMES = frozenset({
    'cancelado', 'cancelada', 'arquivado', 'arquivada',
    'concluido', 'concluida', 'finalizado', 'finalizada',
})


def _key(value: Any) -> str:
    value = str(value or '').casefold()
    value = ''.join(c for c in unicodedata.normalize('NFKD', value)
                    if not unicodedata.combining(c))
    return ' '.join(re.findall(r'[a-z0-9]+', value))


def _is_archived(row: dict[str, Any]) -> bool:
    archived = str(row.get('arquivada') or '').strip().casefold()
    return (archived in {'1', 'true', 't', 'yes', 'sim'}
            or row.get('arquivada') is True
            or _key(row.get('status')) in _DONE_NAMES)


def _is_target(row: dict[str, Any]) -> bool:
    return (_key(row.get('projeto')) in _TARGET_NAMES
            or _key(row.get('titulo')) in _TARGET_NAMES)


def _is_project_record(row: dict[str, Any]) -> bool:
    """Nao selecionar reunioes/tarefas da Agenda com o mesmo nome."""
    kind = _key(row.get('tipo'))
    source = _key(row.get('fonte'))
    # Tipo de Agenda explicito e identificador Outlook sempre prevalecem.
    if kind in {'reuniao', 'tarefa', 'compromisso', 'evento', 'lembrete'}:
        return False
    if 'outlook' in source or str(row.get('outlook_entry_id') or '').strip():
        return False
    if 'acomp' in kind or 'acomp' in source or kind in {'projeto', 'projeto de ti'}:
        return True
    # Uma base legada pode ter perdido a classificacao, mas so e elegivel
    # quando o titulo E o projeto sao inequivocamente iguais ao alvo, sem
    # horario de agenda e sem referencia ao Outlook.
    return (not kind and source in {'', 'local'}
            and _key(row.get('titulo')) in _TARGET_NAMES
            and _key(row.get('projeto')) in _TARGET_NAMES
            and not str(row.get('hora_inicio') or '').strip()
            and not str(row.get('outlook_entry_id') or '').strip())


def _locate(conn: Any) -> list[dict[str, Any]]:
    rows = conn.execute(
        """SELECT id, titulo, projeto, tipo, fonte, status, arquivada,
                  arquivado_em, atualizado_em, concluido_em,
                  hora_inicio, outlook_entry_id
             FROM atividades
            WHERE LOWER(COALESCE(CAST(titulo AS TEXT), '')) LIKE ?
               OR LOWER(COALESCE(CAST(projeto AS TEXT), '')) LIKE ?
            ORDER BY id ASC LIMIT 2500""",
        ('%torniq%', '%torniq%'),
    ).fetchall()
    result: list[dict[str, Any]] = []
    for row in rows:
        item = dict(row)
        if not _is_target(item):
            continue
        item['e_projeto'] = _is_project_record(item)
        item['arquivado'] = _is_archived(item)
        result.append(item)
    return result


# V4232: classificacao guardada no portfolio pode ocultar um registro ja
# reativado. Corrige-se UMA VEZ, apenas para este projeto inequivoco.
_PORTFOLIO_STATES = {'ativo', 'backlog', 'pausado', 'descartado'}


def _tags_from_db(value: Any) -> list[str]:
    if isinstance(value, list):
        source = value
    elif isinstance(value, (str, bytes)):
        try:
            source = json.loads(value)
        except (ValueError, TypeError):
            source = []
    else:
        source = []
    if not isinstance(source, list):
        return []
    return [str(tag).strip() for tag in source if isinstance(tag, str) and tag.strip()]


def _portfolio_bucket(tags: list[str]) -> str:
    keys = {_key(tag) for tag in tags}
    for name in ('descartado', 'pausado', 'backlog'):
        if name in keys:
            return name
    return 'ativo'


def _ensure_active_visibility(conn: Any, row: dict[str, Any], now_iso: Callable[[], str]) -> dict[str, Any]:
    """One-time repair: preserves identity, order and non-portfolio tags.

    Never changes a meeting, an Outlook item, an archived record or another
    project's data. The marker prevents future intentional reclassification
    from being undone at every restart.
    """
    if not _is_target(row) or not _is_project_record(row) or _is_archived(row):
        return {'corrigido': False, 'motivo': 'nao_e_projeto_ativo'}
    aid = int(row['id'])
    conn.execute(
        """CREATE TABLE IF NOT EXISTS pulseos_torniquetes_visibilidade_v4232 (
            atividade_id BIGINT PRIMARY KEY,
            tipo_anterior TEXT NOT NULL DEFAULT '',
            fonte_anterior TEXT NOT NULL DEFAULT '',
            tags_anteriores TEXT NOT NULL DEFAULT '',
            corrigido_em TEXT NOT NULL
        )"""
    )
    marker = conn.execute(
        'SELECT atividade_id FROM pulseos_torniquetes_visibilidade_v4232 WHERE atividade_id = ?',
        (aid,),
    ).fetchone()
    if marker:
        return {'corrigido': False, 'motivo': 'ja_verificado', 'id': aid}

    before_tipo = str(row.get('tipo') or '')
    before_fonte = str(row.get('fonte') or '')
    legacy = 'acomp' not in _key(before_tipo) and 'acomp' not in _key(before_fonte)
    if legacy:
        # Somente registros legados previamente classificados em _is_project_record.
        conn.execute(
            'UPDATE atividades SET tipo = ?, fonte = ? WHERE id = ?',
            ('Acompanhamento', 'Acompanhamentos', aid),
        )

    pref = conn.execute(
        'SELECT tags FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?',
        (aid,),
    ).fetchone()
    old_tags = _tags_from_db(dict(pref).get('tags')) if pref else []
    new_tags = ['Ativo'] + [
        tag for tag in old_tags if _key(tag) not in _PORTFOLIO_STATES
    ]
    old_bucket = _portfolio_bucket(old_tags)
    # Sem preferencias, o frontend ja interpreta o projeto como Ativo.
    if pref and old_bucket != 'ativo':
        conn.execute(
            'UPDATE acompanhamento_painel_preferencias SET tags = ?, atualizado_em = ? WHERE acompanhamento_id = ?',
            (json.dumps(new_tags, ensure_ascii=False), now_iso(), aid),
        )

    conn.execute(
        """INSERT INTO pulseos_torniquetes_visibilidade_v4232
           (atividade_id, tipo_anterior, fonte_anterior, tags_anteriores, corrigido_em)
           VALUES (?, ?, ?, ?, ?) ON CONFLICT(atividade_id) DO NOTHING""",
        (aid, before_tipo, before_fonte, json.dumps(old_tags, ensure_ascii=False), now_iso()),
    )
    return {
        'corrigido': bool(legacy or (pref and old_bucket != 'ativo')),
        'motivo': 'visibilidade_corrigida' if legacy or (pref and old_bucket != 'ativo') else 'ja_visivel',
        'id': aid, 'classificacao_anterior': old_bucket,
    }


def _public_row(item: dict[str, Any]) -> dict[str, Any]:
    return {
        'id': int(item['id']),
        'projeto': str(item.get('projeto') or item.get('titulo') or ''),
        'titulo': str(item.get('titulo') or ''),
        'tipo': str(item.get('tipo') or ''),
        'status': str(item.get('status') or ''),
        'arquivado': bool(item['arquivado']),
        'identificado_como_projeto': bool(item['e_projeto']),
    }


def register_torniquetes_recovery(
    app: Any,
    get_conn: Callable,
    init_db: Callable[[], None],
    now_iso: Callable[[], str],
    current_auth_user: Callable,
    user_profile: Callable,
    is_authenticated: Callable,
) -> Callable[[], dict[str, Any]]:
    """Registra endpoints e devolve callback somente leitura para o startup."""

    def execute_recovery(requested_id: int | None = None) -> dict[str, Any]:
        init_db()
        with get_conn() as conn:
            # Marcador duravel: o resgate ocorre UMA UNICA VEZ. Se o usuario
            # encerrar o projeto novamente, nenhum reinicio ira reabri-lo.
            conn.execute("""CREATE TABLE IF NOT EXISTS pulseos_resgates_torniquetes (
                atividade_id BIGINT PRIMARY KEY,
                status_anterior TEXT NOT NULL DEFAULT '',
                arquivada_anterior TEXT NOT NULL DEFAULT '',
                recuperado_em TEXT NOT NULL
            )""")
            candidates = _locate(conn)
            eligible = [row for row in candidates if row['e_projeto']]
            active = [row for row in eligible if not row['arquivado']]
            archived = [row for row in eligible if row['arquivado']]

            if not eligible:
                return {'ok': False, 'situacao': 'nao_encontrado',
                        'mensagem': 'Nao existe um acompanhamento Implantacao Torniquetes identificavel neste banco. Sem alteracoes.',
                        'candidatos': len(candidates)}
            if active:
                # Uma reativacao anterior podia deixar o projeto marcado como
                # Descartado/Pausado/Backlog ou com tipo legado. Isso faz o
                # card desaparecer apos a troca do cache pela resposta da API.
                if len(active) != 1:
                    return {'ok': False, 'situacao': 'ambiguo_ativos',
                            'ids': [int(row['id']) for row in active],
                            'mensagem': 'Multiplos IDs ativos: sem reparacao automatica.'}
                visibility = _ensure_active_visibility(conn, active[0], now_iso)
                return {
                    'ok': True,
                    'situacao': 'visibilidade_corrigida' if visibility.get('corrigido') else 'ja_ativo',
                    'mensagem': 'Acompanhamento ativo; carteira verificada sem alterar a Agenda.',
                    'ids': [int(active[0]['id'])], 'visibilidade': visibility,
                }
            if requested_id is None and len(archived) > 1:
                # So escolhemos automaticamente entre duplicados quando
                # EXATAMENTE um deles possui marcos vinculados. O id original
                # dos marcos nao pode ser modificado nem substituido por outro.
                with_marcos = []
                for candidate in archived:
                    count = conn.execute(
                        'SELECT COUNT(*) AS n FROM acompanhamento_marcos WHERE atividade_id = ?',
                        (int(candidate['id']),),
                    ).fetchone()
                    if int(dict(count or {}).get('n') or 0) > 0:
                        with_marcos.append(candidate)
                if len(with_marcos) == 1:
                    archived = with_marcos
                else:
                    return {'ok': False, 'situacao': 'ambiguo',
                            'mensagem': 'Foram encontrados registros duplicados sem proprietario unico dos marcos. Recuperacao automatica bloqueada.',
                            'ids': [int(row['id']) for row in archived]}

            row = next((r for r in archived if int(r['id']) == requested_id), None) if requested_id is not None else archived[0]
            if row is None:
                return {'ok': False, 'situacao': 'id_invalido',
                        'mensagem': 'O ID informado nao corresponde a um acompanhamento arquivado com este nome.'}

            already = conn.execute(
                'SELECT atividade_id FROM pulseos_resgates_torniquetes WHERE atividade_id = ?',
                (int(row['id']),),
            ).fetchone()
            if already:
                return {'ok': True, 'situacao': 'ja_recuperado_anteriormente',
                        'id': int(row['id']),
                        'mensagem': 'Este projeto ja foi recuperado pela V4231. Novo arquivamento foi respeitado.'}

            # UPDATE cirurgico: preserva ID, titulo, projeto, data, descricao,
            # pauta, anotacoes, concluido_em e os dados de todos os outros IDs.
            # NULL funciona em PostgreSQL com arquivado_em TEXT ou TIMESTAMPTZ.
            # Legado sem tipo/fonte so e normalizado se _is_project_record
            # confirmou que nao e um item de Agenda/Outlook.
            legacy = 'acomp' not in _key(row.get('tipo')) and 'acomp' not in _key(row.get('fonte'))
            sql = """UPDATE atividades
                        SET status = ?, arquivada = 0, arquivado_em = NULL, atualizado_em = ?"""
            vals: list[Any] = ['Em acompanhamento', now_iso()]
            if legacy:
                sql += ", tipo = 'Acompanhamento', fonte = 'Acompanhamentos'"
            sql += " WHERE id = ?"
            vals.append(int(row['id']))
            conn.execute(sql, tuple(vals))
            conn.execute(
                """INSERT INTO pulseos_resgates_torniquetes (
                       atividade_id, status_anterior, arquivada_anterior, recuperado_em
                   ) VALUES (?, ?, ?, ?) ON CONFLICT(atividade_id) DO NOTHING""",
                (int(row['id']), str(row.get('status') or ''),
                 str(row.get('arquivada') or ''), now_iso()),
            )
            restored = dict(row, status='Em acompanhamento', arquivada=0)
            # A V4231 ja normalizava registros legados nesta etapa; essa
            # funcao preserva tipo/fonte quando o projeto foi classificado.
            visibility = _ensure_active_visibility(conn, restored, now_iso)
            return {
                'ok': True, 'situacao': 'recuperado', 'id': int(row['id']),
                'status_anterior': str(row.get('status') or ''),
                'visibilidade': visibility,
                'mensagem': 'Implantacao Torniquetes reativado e visivel, sem modificar a Agenda.',
            }

    def require_admin(request: Request) -> None:
        if os.getenv('AGENDA_GP_AUTH_ENABLED', '1').strip().lower() in {'0', 'false', 'no', 'off'}:
            raise HTTPException(503, 'Ative a autenticacao do PulseOS para consultar ou executar um resgate.')
        origin = request.headers.get('origin', '').strip()
        if request.method != 'GET' and origin:
            from urllib.parse import urlsplit
            if urlsplit(origin).hostname != request.url.hostname:
                raise HTTPException(403, 'Origem HTTP nao autorizada.')
        if not is_authenticated(request):
            raise HTTPException(401, 'Entre no PulseOS para consultar o resgate.')
        if user_profile(current_auth_user(request)) != 'admin':
            raise HTTPException(403, 'Somente administradores podem consultar ou executar resgates.')

    @app.get('/api/acompanhamentos/resgate-torniquetes/diagnostico')
    def diagnostico(request: Request):
        require_admin(request)
        init_db()
        with get_conn() as conn:
            candidates = _locate(conn)
            public = []
            for row in candidates:
                aid = int(row['id'])
                p = conn.execute(
                    'SELECT tags FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?',
                    (aid,),
                ).fetchone()
                tags = _tags_from_db(dict(p).get('tags')) if p else []
                one = _public_row(row)
                one['categoria_portfolio'] = _portfolio_bucket(tags)
                one['tags'] = tags
                one['elegivel_listagem_formal'] = (
                    bool(row['e_projeto']) and not row['arquivado']
                    and ('acomp' in _key(row.get('tipo')) or 'acomp' in _key(row.get('fonte')))
                )
                public.append(one)
            return {
                'ok': True, 'projeto': 'Implantacao Torniquetes',
                'encontrados': len(candidates),
                'elegiveis': sum(1 for row in candidates if row['e_projeto']),
                'candidatos': public,
                'observacao': 'Consulta somente de leitura. Confirme categoria_portfolio, elegivel_listagem_formal e arquivado.',
            }

    @app.post('/api/acompanhamentos/resgate-torniquetes/restaurar')
    def restaurar(request: Request, payload: dict[str, Any] = Body(...)):
        require_admin(request)
        if payload.get('confirmacao') != 'RECUPERAR TORNIQUETES':
            raise HTTPException(400, 'Confirmacao invalida.')
        try:
            requested_id = int(payload.get('id'))
            if requested_id < 1:
                raise ValueError()
        except (ValueError, TypeError):
            raise HTTPException(400, 'Selecione um ID valido do diagnostico.')
        return execute_recovery(requested_id)

    # PulseOS V4234 - the real PostgreSQL diagnostic showed #19586 as a
    # cancelled formal Acompanhamento and #29378 only in the browser cache.
    # The historic exact-name matcher does not necessarily include #19586.
    # Review the known IDs directly. Never restore a project at startup.
    _REVIEW_IDS = (19586, 29378)

    def _review_one(conn: Any, aid: int) -> dict[str, Any]:
        row = conn.execute(
            """SELECT id, titulo, projeto, tipo, fonte, status, arquivada,
                      arquivado_em, status_final, criado_em, atualizado_em,
                      descricao, outlook_entry_id
                 FROM atividades WHERE id = ?""", (aid,)
        ).fetchone()
        if row is None:
            return {'id': aid, 'existe': False,
                    'mensagem': 'ID nao encontrado neste banco.'}
        item = dict(row)
        status = _key(item.get('status'))
        is_project = _is_project_record(item)
        matches = ('torniq' in _key(item.get('projeto'))
                   or 'torniq' in _key(item.get('titulo')))
        counts: dict[str, int] = {}
        for label, table in (
            ('marcos', 'acompanhamento_marcos'),
            ('pendencias', 'acompanhamento_pendencias'),
            ('riscos', 'acompanhamento_riscos'),
            ('decisoes', 'acompanhamento_decisoes'),
            ('dependencias', 'acompanhamento_dependencias'),
        ):
            count_row = conn.execute(
                f'SELECT COUNT(*) AS total FROM {table} WHERE atividade_id = ?',
                (aid,),
            ).fetchone()
            counts[label] = int(dict(count_row or {}).get('total') or 0)
        count_row = conn.execute(
            """SELECT COUNT(*) AS total FROM acompanhamento_marcos_atividades a
               JOIN acompanhamento_marcos m ON a.marco_id = m.id
              WHERE m.atividade_id = ?""", (aid,)
        ).fetchone()
        counts['atividades_dos_marcos'] = int(dict(count_row or {}).get('total') or 0)
        pref = conn.execute(
            'SELECT tags FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?',
            (aid,),
        ).fetchone()
        tags = _tags_from_db(dict(pref).get('tags')) if pref else []
        return {
            'id': aid, 'existe': True,
            'titulo': str(item.get('titulo') or ''),
            'projeto': str(item.get('projeto') or ''),
            'tipo': str(item.get('tipo') or ''),
            'fonte': str(item.get('fonte') or ''),
            'status': str(item.get('status') or ''),
            'arquivada': str(item.get('arquivada') if item.get('arquivada') is not None else ''),
            'arquivado_em': str(item.get('arquivado_em') or ''),
            'criado_em': str(item.get('criado_em') or ''),
            'atualizado_em': str(item.get('atualizado_em') or ''),
            'caracteres_historico': len(str(item.get('descricao') or '')),
            'e_acompanhamento': is_project,
            'e_torniquetes': matches,
            'pode_reabrir': is_project and matches and status in {'cancelado', 'cancelada'},
            'contagens': counts, 'tags': tags,
            'categoria_portfolio': _portfolio_bucket(tags),
        }

    @app.get('/api/acompanhamentos/resgate-torniquetes/avaliacao-v4234')
    def avaliacao_assistida_v4234(request: Request):
        require_admin(request)
        init_db()
        with get_conn() as conn:
            items = [_review_one(conn, aid) for aid in _REVIEW_IDS]
        return {
            'ok': True, 'somente_leitura': True, 'ids': items,
            'observacao': (
                'A presenca de #19586 no banco nao comprova que seja o card '
                'original #29378. Compare nome, datas, historico e marcos.'
            ),
        }

    @app.post('/api/acompanhamentos/resgate-torniquetes/reativar-v4234')
    def reativar_assistido_v4234(request: Request, payload: dict[str, Any] = Body(...)):
        require_admin(request)
        try:
            aid = int(payload.get('id'))
        except (TypeError, ValueError):
            raise HTTPException(400, 'ID de acompanhamento invalido.')
        if aid not in _REVIEW_IDS:
            raise HTTPException(400, 'Somente os IDs identificados no diagnostico podem ser avaliados.')
        if payload.get('confirmacao') != f'REABRIR TORNIQUETES {aid}':
            raise HTTPException(400, 'Confirmacao explicita incorreta.')
        init_db()
        with get_conn() as conn:
            item = _review_one(conn, aid)
            if not item.get('existe'):
                raise HTTPException(404, 'ID nao encontrado no banco conectado.')
            if not item.get('e_acompanhamento') or not item.get('e_torniquetes'):
                raise HTTPException(409, 'Registro nao e um projeto de Torniquetes. Nenhuma alteracao realizada.')
            if not item.get('pode_reabrir'):
                raise HTTPException(409, 'Somente um acompanhamento CANCELADO pode ser reaberto por este fluxo.')
            # Do not reactivate the older record when the cached ID is a
            # distinct, existing formal Torniquetes project.
            if aid == 19586:
                other = _review_one(conn, 29378)
                if other.get('existe') and other.get('e_acompanhamento') and other.get('e_torniquetes'):
                    raise HTTPException(409, 'O ID 29378 tambem existe como projeto. Revise o card original antes de reabrir 19586.')

            timestamp = now_iso()
            conn.execute(
                """CREATE TABLE IF NOT EXISTS pulseos_resgate_assistido_v4234 (
                       atividade_id BIGINT PRIMARY KEY,
                       status_anterior TEXT NOT NULL,
                       arquivada_anterior TEXT NOT NULL,
                       arquivado_em_anterior TEXT NOT NULL DEFAULT '',
                       reativado_em TEXT NOT NULL
                   )"""
            )
            existing = conn.execute(
                'SELECT atividade_id FROM pulseos_resgate_assistido_v4234 WHERE atividade_id = ?',
                (aid,),
            ).fetchone()
            if existing:
                raise HTTPException(409, 'Este ID ja foi reaberto pelo fluxo V4234. Novo cancelamento deve ser respeitado.')
            previous = conn.execute(
                'SELECT status, arquivada, arquivado_em FROM atividades WHERE id = ?',
                (aid,),
            ).fetchone()
            old = dict(previous or {})
            result = conn.execute(
                """UPDATE atividades SET status = 'Em acompanhamento', arquivada = 0,
                       arquivado_em = NULL, status_final = '', atualizado_em = ?
                    WHERE id = ? AND LOWER(COALESCE(status, '')) IN ('cancelado','cancelada')
                      AND (LOWER(COALESCE(tipo, '')) LIKE '%acomp%'
                           OR LOWER(COALESCE(fonte, '')) LIKE '%acomp%')""",
                (timestamp, aid),
            )
            if getattr(result, 'rowcount', 1) == 0:
                raise HTTPException(409, 'Estado alterado durante a consulta. Nenhum projeto foi reaberto.')
            saved_status = conn.execute(
                'SELECT status FROM atividades WHERE id = ?', (aid,),
            ).fetchone()
            if not saved_status or _key(dict(saved_status).get('status')) != 'em acompanhamento':
                raise HTTPException(409, 'Nao foi possivel confirmar a reabertura no banco.')
            conn.execute(
                """INSERT INTO pulseos_resgate_assistido_v4234
                    (atividade_id, status_anterior, arquivada_anterior, arquivado_em_anterior, reativado_em)
                    VALUES (?, ?, ?, ?, ?)""",
                (aid, str(old.get('status') or ''), str(old.get('arquivada') or ''),
                 str(old.get('arquivado_em') or ''), timestamp),
            )
            # Only the selected project's optional portfolio preference is
            # normalized; tags unrelated to portfolio state are retained.
            pref = conn.execute(
                'SELECT tags FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?',
                (aid,),
            ).fetchone()
            tags = _tags_from_db(dict(pref).get('tags')) if pref else []
            if pref and _portfolio_bucket(tags) != 'ativo':
                updated_tags = ['Ativo'] + [
                    tag for tag in tags if _key(tag) not in _PORTFOLIO_STATES
                ]
                conn.execute(
                    'UPDATE acompanhamento_painel_preferencias SET tags = ?, atualizado_em = ? WHERE acompanhamento_id = ?',
                    (json.dumps(updated_tags, ensure_ascii=False), timestamp, aid),
                )
            after = _review_one(conn, aid)
        return {
            'ok': True, 'situacao': 'reativado_com_confirmacao', 'id': aid,
            'status_anterior': old.get('status'), 'status_atual': after.get('status'),
            'contagens_preservadas': after.get('contagens'),
            'mensagem': 'Somente o acompanhamento selecionado foi reaberto; Agenda nao foi modificada.',
        }

    # PulseOS V4235 - importacao manual do backup LOCAL ORIGINAL #29378.
    # Nao e executada no startup. Nao armazena JSON no repositorio e nao
    # altera qualquer registro preexistente da Agenda ou de Acompanhamentos.
    def _validate_backup_v4235(doc: Any) -> dict[str, Any]:
        from datetime import date as dt_date, datetime as dt_datetime
        from html.parser import HTMLParser

        if not isinstance(doc, dict) or doc.get('origem') != 'localStorage/ae-cache-acompanhamentos-v4000':
            raise HTTPException(400, 'Formato de backup inesperado. Use o JSON exportado da V4234.')
        if doc.get('id') != 29378 or not isinstance(doc.get('registro'), dict):
            raise HTTPException(400, 'Este importador aceita somente o backup original do ID 29378.')
        raw = doc['registro']
        try:
            if int(raw.get('id')) != 29378 or int(raw.get('atividade_id')) != 29378:
                raise ValueError()
        except (TypeError, ValueError):
            raise HTTPException(400, 'O ID interno do backup nao corresponde a 29378.')
        if _key(raw.get('titulo')) != 'implantacao torniquetes' or _key(raw.get('projeto')) != 'implantacao torniquetes':
            raise HTTPException(400, 'Nome do projeto nao corresponde ao card original confirmado.')
        if _key(raw.get('tipo')) != 'acompanhamento' or _key(raw.get('origem')) != 'acompanhamentos':
            raise HTTPException(400, 'O arquivo nao e um registro formal de Acompanhamentos.')
        if _key(raw.get('status')) != 'em acompanhamento':
            raise HTTPException(400, 'O backup nao corresponde ao card original ativo.')
        try:
            dt_date.fromisoformat(raw['data'])
            dt_datetime.fromisoformat(raw['criado_em'].replace('Z', '+00:00'))
            dt_datetime.fromisoformat(raw['atualizado_em'].replace('Z', '+00:00'))
        except (TypeError, ValueError, KeyError, AttributeError):
            raise HTTPException(400, 'O backup contem datas invalidas.')
        history = raw.get('descricao')
        if not isinstance(history, str) or not (100 <= len(history) <= 200000):
            raise HTTPException(400, 'Historico ausente ou fora do limite seguro.')
        # Confere exatamente o historico do arquivo analisado nesta conversa.
        # O conteudo sensivel nunca e incluido nos arquivos de deploy.
        import hashlib
        if hashlib.sha256(history.encode('utf-8')).hexdigest() != '958a16e1cbd174257be28ec75a174d6f8e369bc1df4ebca0018d5703e9f3005a':
            raise HTTPException(400, 'O historico do arquivo difere da copia original conferida. Nenhum dado sera importado.')
        if raw.get('pauta') not in (history, None, ''):
            raise HTTPException(400, 'Os campos historicos do backup apresentam divergencia.')

        # A descricao sera exibida como HTML no PulseOS. Aceitar apenas as
        # tags e atributos necessarios aos 12 registros do backup recebido.
        class StrictHistoryHTML(HTMLParser):
            ALLOWED = {'section', 'div', 'strong', 'b', 'em', 'i', 'u', 'p',
                       'span', 'br', 'hr', 'h3', 'h4', 'ul', 'ol', 'li'}
            ATTRS = {'class', 'data-acomp-meta', 'data-scope',
                     'data-summary', 'style'}
            def __init__(self):
                super().__init__(convert_charrefs=True)
                self.notes = 0
            def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
                if tag not in self.ALLOWED:
                    raise ValueError('Tag HTML nao permitida.')
                if any(k not in self.ATTRS for k, _ in attrs):
                    raise ValueError('Atributo HTML nao permitido.')
                for k, v in attrs:
                    if k == 'style' and (tag != 'section' or (v or '').replace(' ', '').lower() != 'display:none'):
                        raise ValueError('Estilo HTML nao permitido.')
                if tag == 'section' and any(k == 'class' and 'note-history-entry' in (v or '').split() for k,v in attrs):
                    self.notes += 1
            def handle_startendtag(self, tag, attrs):
                self.handle_starttag(tag, attrs)
        try:
            parser = StrictHistoryHTML()
            parser.feed(history)
            parser.close()
            if parser.notes < 1:
                raise ValueError('Historico nao reconhecido.')
        except ValueError as exc:
            raise HTTPException(400, f'Historico HTML invalido: {exc}')
        if len(str(raw.get('responsaveis') or '')) > 600:
            raise HTTPException(400, 'Responsaveis excedem o tamanho esperado.')
        tags = raw.get('tags') or []
        if not isinstance(tags, list) or len(tags) > 30 or any(not isinstance(t, str) or len(t) > 80 for t in tags):
            raise HTTPException(400, 'Tags invalidas no backup.')
        return {
            'id': 29378,
            'data': raw['data'],
            'titulo': raw['titulo'], 'projeto': raw['projeto'],
            'status': 'Em acompanhamento',
            'pessoas': str(raw.get('responsaveis') or ''),
            'descricao': history,
            'criado_em': raw['criado_em'],
            'atualizado_em': raw['atualizado_em'],
            'tags': [t.strip() for t in tags if t.strip()],
            'ordem': max(0, min(50000, int(raw.get('ordem_painel') or 0))),
            'quantidade_registros': parser.notes,
        }

    @app.get('/api/acompanhamentos/resgate-torniquetes/estado-v4235')
    def consultar_restauracao_backup_v4235(request: Request):
        require_admin(request)
        init_db()
        with get_conn() as conn:
            rows = conn.execute(
                'SELECT id, titulo, projeto, tipo, status FROM atividades WHERE id IN (?, ?) ORDER BY id',
                (19586, 29378),
            ).fetchall()
            found = {int(dict(r)['id']): dict(r) for r in rows}
            pref = conn.execute(
                'SELECT ordem, tags FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?',
                (29378,),
            ).fetchone()
            tags = _tags_from_db(dict(pref).get('tags')) if pref else []
        return {'ok': True, 'somente_leitura': True,
                'id_original': 29378, 'existe_original': 29378 in found,
                'id_cancelado': 19586, 'existe_cancelado': 19586 in found,
                'status_cancelado': found.get(19586, {}).get('status'),
                'tags_original': tags,
                'pode_importar': 29378 not in found,
                'mensagem': 'A importacao nao substitui nenhum registro existente.'}

    @app.post('/api/acompanhamentos/resgate-torniquetes/importar-backup-v4235')
    def importar_backup_v4235(request: Request, payload: dict[str, Any] = Body(...)):
        require_admin(request)
        if payload.get('confirmacao') != 'IMPORTAR TORNIQUETES 29378':
            raise HTTPException(400, 'Confirmacao explicita incorreta.')
        import hashlib
        backup = payload.get('backup')
        encoded = json.dumps(backup, ensure_ascii=False, sort_keys=True).encode('utf-8')
        if len(encoded) > 500000:
            raise HTTPException(413, 'Backup grande demais para este importador.')
        prepared = _validate_backup_v4235(backup)
        file_hash = hashlib.sha256(encoded).hexdigest()
        init_db()
        with get_conn() as conn:
            # Todo o fluxo e transacional: em qualquer erro, get_conn desfaz.
            existing = conn.execute('SELECT id FROM atividades WHERE id = ?', (29378,)).fetchone()
            if existing:
                raise HTTPException(409, 'O ID 29378 ja existe neste banco. Nenhum dado foi sobrescrito.')
            conn.execute('''CREATE TABLE IF NOT EXISTS pulseos_importacoes_backup_v4235 (
                atividade_id BIGINT PRIMARY KEY,
                sha256 TEXT NOT NULL,
                importado_por TEXT NOT NULL,
                importado_em TEXT NOT NULL
            )''')
            # Evita concorrencia/reimportacao e preserva o ID original.
            insert = conn.execute('''INSERT INTO atividades
                (id, data, titulo, tipo, status, prioridade, projeto, pessoas,
                 descricao, pauta, fonte, arquivada, criado_em, atualizado_em)
                VALUES (?, ?, ?, 'Acompanhamento', ?, 'Media', ?, ?, ?, ?,
                        'Acompanhamentos', 0, ?, ?)
                ON CONFLICT (id) DO NOTHING''',
                (29378, prepared['data'], prepared['titulo'], prepared['status'],
                 prepared['projeto'], prepared['pessoas'], prepared['descricao'],
                 prepared['descricao'], prepared['criado_em'], prepared['atualizado_em']))
            if getattr(insert, 'rowcount', 0) != 1:
                raise HTTPException(409, 'Outro registro ocupou o ID 29378. Nenhum dado foi substituido.')
            pref = conn.execute(
                'SELECT ordem, tags FROM acompanhamento_painel_preferencias WHERE acompanhamento_id = ?',
                (29378,),
            ).fetchone()
            if not pref:
                new_tags = ['Ativo'] + [t for t in prepared['tags'] if _key(t) not in _PORTFOLIO_STATES]
                conn.execute('''INSERT INTO acompanhamento_painel_preferencias
                    (acompanhamento_id, ordem, tags, atualizado_em) VALUES (?, ?, ?, ?)''',
                    (29378, prepared['ordem'], json.dumps(new_tags, ensure_ascii=False), now_iso()))
            else:
                old_tags = _tags_from_db(dict(pref).get('tags'))
                if _portfolio_bucket(old_tags) != 'ativo':
                    new_tags = ['Ativo'] + [t for t in old_tags if _key(t) not in _PORTFOLIO_STATES]
                    conn.execute('''UPDATE acompanhamento_painel_preferencias
                        SET tags = ?, atualizado_em = ? WHERE acompanhamento_id = ?''',
                        (json.dumps(new_tags, ensure_ascii=False), now_iso(), 29378))
            conn.execute('''INSERT INTO pulseos_importacoes_backup_v4235
                (atividade_id, sha256, importado_por, importado_em) VALUES (?, ?, ?, ?)''',
                (29378, file_hash, str(current_auth_user(request)), now_iso()))
            saved = conn.execute('SELECT id, titulo, tipo, status, descricao FROM atividades WHERE id = ?', (29378,)).fetchone()
            if not saved or len(str(dict(saved).get('descricao') or '')) != len(prepared['descricao']):
                raise HTTPException(500, 'Falha ao confirmar importacao; transacao desfeita.')
            count = conn.execute(
                'SELECT COUNT(*) AS total FROM acompanhamento_marcos WHERE atividade_id = ?', (29378,),
            ).fetchone()
            marcos = int(dict(count or {}).get('total') or 0)
        return {'ok': True, 'id': 29378, 'status': 'Em acompanhamento',
                'registros_historico': prepared['quantidade_registros'],
                'caracteres_historico': len(prepared['descricao']),
                'marcos_existentes_no_banco': marcos,
                'sha256': file_hash,
                'mensagem': 'Card original #29378 restaurado sem alterar o #19586 ou a Agenda.'}

    # V4234: remove automatic writes on each Render restart. The previous
    # startup hook in main.py now gets a read-only callback, while explicit
    # admin recovery routes remain available for deliberate actions.
    def startup_audit_only_v4234() -> dict[str, Any]:
        init_db()
        with get_conn() as conn:
            count = conn.execute(
                'SELECT COUNT(*) AS total FROM atividades WHERE id IN (?, ?)',
                _REVIEW_IDS,
            ).fetchone()
        return {'ok': True, 'situacao': 'somente_diagnostico_v4234',
                'ids_presentes': int(dict(count or {}).get('total') or 0)}

    return startup_audit_only_v4234

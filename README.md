# PulseOS 5.0 RC1 — candidato para homologacao em Render
Base: 05C.4 homologada localmente. Nao e uma release LTS aprovada para producao.

## Render (servico Python existente)
- Build: `pip install -r requirements.txt`
- Start: `uvicorn main:app --host 0.0.0.0 --port $PORT --workers 1`
- Health Check Path: `/health`
- Configure as variaveis no painel Environment. Nao publique `.env`.
- Preserve a DATABASE_URL do banco correto; para homologacao use um PostgreSQL separado.
- AGENDA_GP_ENV=production, DATABASE_MODE=postgres, AGENDA_GP_AUTH_ENABLED=1,
  AGENDA_GP_DB_AUTH_ENABLED=1, AGENDA_GP_SECURE_COOKIE=1.
- Preserve o segredo de sessao existente se forte (>=32 caracteres aleatorios).
- O administrador existente no banco tem precedencia sobre a senha de ambiente.
  Se inexistente, o bootstrap exige AGENDA_GP_USER e AGENDA_GP_PASSWORD (>=12 caracteres).
  Um administrador ativo e obrigatorio para startup de producao.
- Outlook e delegacao legada continuam bloqueados; colaborador opera apenas no espaco isolado.
- Startup executa inicializacao de schema e sincronizacao do registro paralelo de projetos.
  Backup PostgreSQL verificavel e teste em clone sao obrigatorios antes de conectar a producao.
- Nenhum banco SQLite, credencial real ou script Windows incluido neste pacote.

## Publicacao
Desligue Auto-Deploy no Render; preserve commit e configuracoes atuais. Crie branch de release no GitHub,
substitua arquivos mantendo estrutura, confira diff, valide em servico de homologacao com banco separado.
Somente depois de testes aprovados, merge e Manual Deploy no servico principal. Configure janela de mudanca.
Rollback do Render restaura codigo, nao restaura schema ou dados do Supabase.

## Validacao
20 testes automatizados locais aprovados (SQLite descartavel, simulacao de adaptador PostgreSQL e guardas de producao).
PostgreSQL real, Supabase, Render e dados reais nao foram testados. Dependencias ainda sem lock completo.
A seguranca multiusuario integral e auditoria de producao ainda nao foram concluidas.

## Candidato Railway — 5.0.0-rc1-railway.1
Esta revisão preserva o código de negócio e adiciona Dockerfile, compressão HTTP, cache de assets com hash, reutilização de conexões, ajustes de sessão e configuração de fuso horário. Consulte `docs/MIGRACAO_RAILWAY.md` para o roteiro completo. O banco deve ser restaurado antes do primeiro startup. Não utilize a versão como LTS ou produção validada antes da homologação em PostgreSQL real.

Teste local: `python -m pip install -r requirements.txt httpx` e `python -m unittest discover -s tests -v`. Os testes usam SQLite temporário; não apontar para o banco real.

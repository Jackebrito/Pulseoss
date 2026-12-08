# PulseOS — migração Render + Supabase para Railway

Versão candidata 5.0.0-rc1-railway.1. Não publique credenciais ou dumps no GitHub. Mantenha Render e Supabase intactos até a homologação. O pacote contém o código, não os dados.

## 1. GitHub
Crie repositório privado `pulseos-cloud`, vazio. Extraia o ZIP e envie todos os arquivos da pasta (incluindo os arquivos ocultos `.gitignore`, `.dockerignore` e `.env.example`). GitHub Desktop: File > Add Local Repository; se a pasta não for um repositório, crie um nela; Commit to main; Publish repository (Keep this code private). Não apague o repositório anterior.

## 2. Railway: banco primeiro
Crie projeto vazio `PulseOS`, adicione PostgreSQL, e selecione a mesma região para aplicação e banco. Não adicione a aplicação antes de restaurar o banco: o startup cria e altera tabelas. Selecione PostgreSQL compatível com a versão de origem (mesma major ou superior). No Supabase SQL Editor execute `SHOW server_version;`, liste schemas e extensões:

```sql
SELECT schemaname, tablename FROM pg_tables ORDER BY 1,2;
SELECT extname, extversion FROM pg_extension ORDER BY 1;
```

O código usa tabelas SQL sem schema explícito, normalmente `public`. Confirme que não existem tabelas da aplicação fora desse schema, dependências de `auth`, Storage, extensões ou funções do Supabase antes de prosseguir. Se houver, não use a migração genérica sem análise específica.

## 3. Backup e restauração
Instale as ferramentas de linha de comando PostgreSQL no Windows (pg_dump, pg_restore, psql), versão igual ou superior à origem e compatível com o destino. Abra PowerShell; se os comandos não estiverem no PATH, use o caminho completo da pasta bin da instalação. No Supabase > Connect, escolha Session pooler (porta 5432) ou Direct connection se IPv6 funcionar. Não use Transaction pooler. Railway > Postgres > Variables: copie DATABASE_PUBLIC_URL (apenas para migração externa). Não cole URLs em chats, GitHub ou scripts versionados. Para uso local, preencha variáveis em uma sessão privada do PowerShell.

```powershell
$env:PG_SOURCE = Read-Host 'URI Supabase (session pooler ou direct)'
$env:PG_TARGET = Read-Host 'URI publica PostgreSQL Railway'
pg_dump --version
psql "$env:PG_SOURCE" -X -c 'SHOW server_version;'
psql "$env:PG_TARGET" -X -c 'SHOW server_version;'
pg_dump --dbname="$env:PG_SOURCE" --format=custom --schema=public --no-owner --no-privileges --file=pulseos.dump
if ($LASTEXITCODE -ne 0) { throw 'Backup falhou' }
pg_restore --list pulseos.dump
```

Revise a lista de objetos. O dump é da aplicação no schema public, não uma cópia integral de todos os serviços gerenciados do Supabase. Guarde-o em local privado. Para o corte definitivo, interrompa todas as escritas no ambiente antigo, inclusive integrações, e gere novamente o dump. O destino precisa estar vazio (sem tabelas da aplicação); se já houver um ensaio, crie um PostgreSQL novo para o corte, não use --clean em banco com dados.

```powershell
pg_restore --dbname="$env:PG_TARGET" --no-owner --no-privileges --exit-on-error --single-transaction pulseos.dump
if ($LASTEXITCODE -ne 0) { throw 'Restauracao falhou; nao publique a aplicacao' }
psql "$env:PG_SOURCE" -X -f scripts/contagem.sql -o origem.txt
psql "$env:PG_TARGET" -X -f scripts/contagem.sql -o destino.txt
Compare-Object (Get-Content origem.txt) (Get-Content destino.txt)
Remove-Item Env:PG_SOURCE, Env:PG_TARGET
```

Execute na pasta raiz do código. Compare-Object sem saída indica contagens iguais; também verifique registros de amostra, IDs, sequências, usuários e relacionamentos. Se houver erros por extensões, roles, políticas RLS ou schemas, pare e analise o dump; não ignore erros. Não envie `origem.txt`, `destino.txt` ou `pulseos.dump` ao GitHub.

## 4. Aplicação
No mesmo projeto Railway, adicione serviço pelo GitHub e selecione `pulseos-cloud`. O Dockerfile é detectado automaticamente. Em Variables configure:

```
AGENDA_GP_ENV=production
DATABASE_MODE=postgres
DATABASE_URL=${{Postgres.DATABASE_URL}}
AGENDA_GP_AUTH_ENABLED=1
AGENDA_GP_DB_AUTH_ENABLED=1
AGENDA_GP_SECURE_COOKIE=1
AGENDA_GP_USER=SEU_LOGIN_EXISTENTE
AGENDA_GP_SESSION_SECRET=SEGREDO_ALEATORIO_DE_64_CARACTERES
DB_POOL_MIN=2
DB_POOL_MAX=4
TZ=America/Sao_Paulo
OUTLOOK_LIVE_ENABLED=false
OUTLOOK_PERSONAL_SYNC_ENABLED=false
OUTLOOK_BROWSER_AUTO_SYNC_ENABLED=false
PULSEOS_ENABLE_LEGACY_STARTUP_RECOVERY=0
```

A referência pressupõe que o serviço se chama `Postgres`; selecione a referência real pelo painel. Para gerar segredo, no PowerShell: `python -c "import secrets; print(secrets.token_hex(32))"`. Se já existe administrador ativo no banco, mantenha login/senha existentes. Caso não exista, configure também AGENDA_GP_PASSWORD com senha forte (>=12 caracteres) para bootstrap. Nunca use valores de exemplo em produção. Outlook/Graph permanece desativado por padrão conforme a base; não habilite sem revisão.

Settings: Healthcheck Path `/health`, timeout 300s, uma réplica, Serverless/App Sleeping desativado. Dockerfile já define start; caso o painel exija comando, `uvicorn main:app --host 0.0.0.0 --port $PORT --workers 1`. Gere domínio Railway em Networking > Generate Domain. Confira Deploy Logs e `/health` (status ok, database_mode postgres). Configure backups do volume do PostgreSQL e mantenha dump independente. Restrinja/remova o acesso público do banco quando a migração terminar, se não for necessário para administração externa.

## 5. Validação e domínio
Teste login, Agenda Executiva, Linha do Dia (inclusive atrasados), Acompanhamentos (histórico, pendências, marcos, exclusão somente em card de teste), métricas, contatos, relatório PDF e temas claro/escuro. Compare dados e tempos com o ambiente antigo. Não altere o domínio até a aprovação. Adicione `app.pulseoss.com.br` em Networking > Custom Domain, e configure os registros DNS exatos apresentados pelo Railway no provedor do domínio. Aguarde a validação/HTTPS. O domínio precisa estar registrado e disponível.

## 6. Corte e reversão
Para ensaio, utilize uma cópia e não escreva dados reais no Railway. Para o corte final, congele escritas no Render, faça novo dump, restaure em banco vazio, atualize a referência privada do aplicativo e valide. Após aprovação, utilize apenas Railway. Mantenha o ambiente anterior e o backup por um período de segurança. Se houver escrita no Railway após o corte, não volte simplesmente ao Render: será necessário reconciliar as alterações. Rollback de código não restaura banco.

## Limites da validação
Cinco testes automatizados locais com SQLite descartável; compilação Python e verificação sintática dos JS em static. Não foi possível validar PostgreSQL real, build Docker, DNS, browser, dados reais ou medir latência ponta a ponta. O código legado e as regras de negócio foram preservados; não foi feita auditoria integral de segurança nem reestruturação de todos os SQLs. A implantação deve começar por uma cópia do banco.

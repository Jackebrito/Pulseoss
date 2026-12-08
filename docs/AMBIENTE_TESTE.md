# V14.1 - Ambiente de Teste Estável

## Objetivo
Consolidar a versão local do Assistente de Projetos para testes previsíveis antes das etapas de responsividade, servidor e domínio.

## Estrutura principal

```text
agenda-gp/
├── main.py                  # Backend FastAPI
├── requirements.txt          # Dependências Python
├── iniciar_agenda.bat        # Inicialização rápida no Windows
├── iniciar_agenda.ps1        # Inicialização via PowerShell
├── scripts/start_server.py   # Inicializador com leitura de .env
├── .env.example              # Modelo de configuração local
├── data/                     # Banco SQLite local
└── static/                   # Frontend HTML/CSS/JS
```

## Execução recomendada

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe .\scripts\start_server.py
```

Ou use dois cliques no arquivo:

```text
iniciar_agenda.bat
```

## Endpoints de verificação

```text
http://127.0.0.1:8000/health
http://127.0.0.1:8000/versao
```

## Rede local
Para liberar o acesso na rede local, copie `.env.example` para `.env` e ajuste:

```text
AGENDA_GP_HOST=0.0.0.0
AGENDA_GP_PORT=8000
```

Depois acesse pelo IP da máquina que hospeda o sistema.

## Critérios de estabilidade
- Aplicação sobe sem erro.
- Página principal carrega.
- Painel de acompanhamento abre.
- `/health` retorna `status: ok`.
- Banco `data/agenda_gp.db` é criado automaticamente.
- Arquivos temporários e `__pycache__` não entram no pacote.

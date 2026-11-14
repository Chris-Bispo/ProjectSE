# SE RPG

Fichas de RPG baseadas em fórmulas, com mesas, jogadores e mestre. O primeiro sistema embutido é **Sete Estações** (ficha Rakhan/Asura); novos sistemas são arquivos JSON em `systems/`.

## Rodar no seu computador

### Opção 1: WSL Ubuntu (Recomendado — zero problemas de build nativo)

```bash
# No PowerShell/Terminal do Windows:
wsl --install -d Ubuntu
# Reinicie o terminal, abra o Ubuntu e crie seu usuário UNIX

# Dentro do Ubuntu:
cd /mnt/c/Users/Christofer/Documents/ProjectSE/se-rpg
sudo apt update && sudo apt install -y nodejs npm build-essential
npm install
npm start          # → http://127.0.0.1:3000
npm test           # 18 testes passam
```

### Opção 2: Windows Nativo (requer Visual Studio Build Tools)

```powershell
# PowerShell como Administrador:
npm install --global windows-build-tools
# Reinicie o terminal

cd C:\Users\Christofer\Documents\ProjectSE\se-rpg
npm install
npm start
```

### Opção 3: Docker (Produção)

```bash
docker build -t se-rpg .
docker run -d -p 3000:3000 -v $(pwd)/data:/app/data --name se-rpg se-rpg
# Acesse http://localhost:3000
```

---

## Variáveis de Ambiente

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `PORT` | `3000` | Porta do servidor |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` para rede local |
| `DB_FILE` | `data/se-rpg.db` | Caminho do SQLite |
| `NODE_ENV` | `development` | `production` ativa cookie `Secure` |

---

## Como usar

1. **Crie uma conta** — Acesse `http://localhost:3000`, clique em "Criar conta"
2. **Crie uma mesa** — Você vira o **Mestre**; copie o código de convite (ex: `A7K9M2P4`)
3. **Jogadores entram** — Eles criam contas e usam "Entrar com código de convite"
4. **Crie fichas** — Em branco ou a partir do exemplo (Rakhan/Asura)
5. **Jogue!** — Mestre vê tudo; jogadores só sua ficha (a menos que o Mestre libere leitura)

### Papéis
- **Mestre (GM)**: Edita qualquer ficha, cria NPCs/monstros (invisíveis), promove/rebaixa mestres, remove jogadores, exclui mesa
- **Jogador**: Edita só sua ficha, vê NPCs apenas se o Mestre permitir

---

## Estrutura do Projeto

```
se-rpg/
├── server/
│   ├── index.js      # Entry point: abre DB → cria app → listen
│   ├── db.js         # better-sqlite3 (WAL, FK), schema: users, sessions, campaigns, members, characters
│   └── app.js        # Express 5: auth, systems, campaigns, members, characters, static files
├── shared/
│   ├── engine.js     # Compilador + executor de fórmulas (browser + Node, zero deps)
│   └── sheet.js      # Escopo de variáveis, recursos, modos, habilidades, validateSystem()
├── systems/
│   └── sete-estacoes.json   # Sistema canônico (attrs, formulas, recursos, modos, habilidades, modelo, exemplos)
├── web/
│   ├── index.html    # Shell HTML
│   ├── style.css     # CSS variables, dark mode auto, grid responsivo
│   └── app.js        # SPA: hash router, api(), views (auth, home, campaign, sheet), state
└── test/
    ├── engine.test.js  # Unit: dados, precedência, fórmulas, validação de sistema
    └── api.test.js     # Integração: fluxo completo via DB em memória
```

---

## API Endpoints

### Autenticação
| Método | Rota | Body | Descrição |
|--------|------|------|-----------|
| `POST` | `/api/register` | `{email, name, password}` | Cria conta + sessão |
| `POST` | `/api/login` | `{email, password}` | Login + sessão |
| `POST` | `/api/logout` | — | Destroi sessão |
| `GET` | `/api/me` | — | Usuário logado |

### Sistemas
| Método | Rota | Descrição |
|--------|------|-----------|
| `GET` | `/api/systems` | Lista sistemas (`id`, `nome`, `versao`) |
| `GET` | `/api/systems/:id` | Definição completa do sistema |

### Mesas (Campaigns)
| Método | Rota | Body | Permissão |
|--------|------|------|-----------|
| `GET` | `/api/campaigns` | — | Qualquer membro |
| `POST` | `/api/campaigns` | `{name, systemId}` | Qualquer usuário (vira GM) |
| `POST` | `/api/campaigns/join` | `{code}` | Qualquer usuário |
| `GET` | `/api/campaigns/:id` | — | Membro da mesa |
| `PATCH` | `/api/campaigns/:id` | `{name?, sheetsVisible?}` | GM |
| `DELETE` | `/api/campaigns/:id` | — | GM |

### Membros
| Método | Rota | Body | Permissão |
|--------|------|------|-----------|
| `PATCH` | `/api/campaigns/:id/members/:uid` | `{role: 'gm'|'player'}` | GM |
| `DELETE` | `/api/campaigns/:id/members/:uid` | — | GM ou próprio usuário |

### Fichas (Characters)
| Método | Rota | Body | Permissão |
|--------|------|------|-----------|
| `GET` | `/api/campaigns/:id/characters` | — | Membro (filtra visibilidade) |
| `POST` | `/api/campaigns/:id/characters` | `{name, isNpc?, template?}` | Membro (NPC só GM) |
| `GET` | `/api/characters/:id` | — | Quem pode ver |
| `PUT` | `/api/characters/:id` | `{version, name?, data?, isNpc?}` | Dono ou GM |
| `DELETE` | `/api/characters/:id` | — | Dono ou GM |

**Controle de versão**: `PUT` exige `version` atual; retorna `409` se mudou (conflito).

---

## Notação de Fórmulas

| Sintaxe | Significado |
|---------|-------------|
| `2d20` | Soma de 2d20 |
| `2#d20` | Melhor de 2d20 (vantagem) |
| `d10` | Atalho para `1d10` |
| `mod(x)` | `round(x/10)` — modificador de atributo |
| `dados(x)` | `floor(x/10)` — qtd de dados de perícia |

**Funções built-in**: `floor`, `ceil`, `round`, `min`, `max`, `abs`
**Variáveis**: Atributos (`FOR`, `DES`...), Perícias (`Espadas`, `Corpo_a_corpo`...), `bonus` (por habilidade), recursos atuais (`HP`, `Mana`, `Stamina`)

---

## Sistema "Sete Estações" (Embutido)

### Atributos
`FOR`, `DES`, `CON`, `INT`, `SAB`, `CAR` (base 10–20, Kakusei 40–50)

### Recursos
- **HP**: Max definido por modo
- **Mana**: `INT + SAB` (fórmula)
- **Stamina**: Max definido por modo

### Modos
- **Base (Normal)**: Atributos 10, HP 10, Stamina 5
- **Kakusei**: Atributos 40–50, HP 120, Stamina 37

### Habilidades
| Nome | Custo | Acerto | Dano | Crítico | Ameaça | Perícia |
|------|-------|--------|------|---------|--------|---------|
| Hikari Onikiri | 3 Stamina | `dados(DES)#d20+Espadas+mod(DES)+bonus` (+2) | `d10+1d6` | `3d10+1d6` | 2 | Espadas |
| Chute | — | `dados(DES)#d20+Corpo_a_corpo+mod(DES)+bonus` | `d4+2` | `(d4+2)*2` | 0 | Corpo-a-corpo |

**Crítico**: Natural no d20 ≥ `20 - pericia_bonus - ameaça`. Ex: Espadas 5 → crítico no 15+.

### Exemplo: Rakhan / Asura
Pré-carregado como template. Atributos 20/15 (Base) e 50/40 (Kakusei), perícias até 5, Stamina 26/37.

---

## Testes

```bash
npm test
# Roda:
# - test/engine.test.js   (10 testes: dados, precedência, fórmulas, sistema)
# - test/api.test.js      (1 teste integração: fluxo completo auth→campaign→chars→perms)
```

---

## Próximos Marcos (Roadmap)

### Fase 1 — Polish & Harden
- [ ] Auditoria XSS (sanitizar `notas`, nomes, chat)
- [ ] Rate-limit mais estrito + backoff exponencial
- [ ] Script de backup/migração do SQLite (`npm run backup`)
- [ ] Dockerfile + docker-compose.yml
- [ ] CI GitHub Actions (test + lint)

### Fase 2 — Core Features (do README original)
- [ ] **Tempo real (WebSocket)**: Log de rolagens compartilhado, sync de fichas ao vivo, presença
- [ ] **Campos travados pelo Mestre**: `locked: string[]` na ficha; só GM edita
- [ ] **Importar/Exportar JSON**: Campanha + fichas; validação na importação
- [ ] **Editor visual de sistemas**: Builder para attrs, formulas, recursos, modos, habilidades
- [ ] **PWA + Export PDF**: Service worker, manifest, `html2pdf.js` para fichas impressas

### Fase 3 — Scale & Ops
- [ ] Logs estruturados (pino) + request IDs
- [ ] Métricas Prometheus + `/health`
- [ ] Painel admin (gestão usuários, aprovação sistemas)
- [ ] Sistemas caseiros por mesa (homebrew)

---

## Segurança (Checklist Pré-Produção)

- [ ] Helmet.js ou CSP mais restrito (hoje permite `'unsafe-inline'` styles)
- [ ] CSRF tokens para POST/PUT/DELETE state-changing
- [ ] Medidor de força de senha + HaveIBeenPwned
- [ ] Log de auditoria para ações de GM (kick, role change, NPC create)
- [ ] Revogação de sessão em troca de senha
- [ ] CORS restrito (hoje aberto para dev local)
- [ ] HTTPS obrigatório (`NODE_ENV=production` + reverse proxy nginx/Caddy)

---

## Desenvolvimento

### Adicionar novo sistema
1. Crie `systems/meu-sistema.json` seguindo o schema de `sete-estacoes.json`
2. `validateSystem()` em `shared/sheet.js` valida na carga
3. Reinicie o servidor — aparece automaticamente em `/api/systems`

### Estrutura de ficha (modelo)
```json
{
  "modo": "base",
  "modos": {
    "base": { "attrs": { "FOR": 10 }, "max": { "HP": 10 } }
  },
  "pericias": { "Espadas": 0 },
  "cur": { "HP": 10, "Mana": 0, "Stamina": 5 },
  "bonus": { "Habilidade": 2 },
  "notas": ""
}
```

### Debug de fórmulas no console do browser
```js
import { run } from '/shared/engine.js'
run('2#d20+mod(DES)+Espadas', { vars: { DES: 20, Espadas: 5 }, formulas: { mod: 'round(x/10)' } })
// { v: 27, rolls: [...] }
```

---

## Licença

ISC — Use livremente para suas mesas de RPG.

---

## Créditos

Desenvolvido com Claude Code (Anthropic). Sistema "Sete Estações" de Christofer.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
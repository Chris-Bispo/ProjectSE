# Plano de Implementação - Novas Funcionalidades SE RPG

## 1. Remover Exemplo Rakhan/Asura ✅
- Remover o array `exemplos` do `sete-estacoes.json`
- O modelo base continua com atributos 10/10 e perícias 0

## 2. Sistema de Notas/História Estilo Obsidian (Players)
**Nova aba: "História" ou "Diário"**
- Editor de texto rico (Markdown) para anotações da história
- Suporte a links internos estilo [[wiki-link]]
- Tags para organização (#sessão1, #NPC, #missão)
- Busca full-text nas notas
- Histórico de versões (auto-save)
- Exportar/Importar como Markdown

**Backend:**
- Novo campo `storyNotes` no character data
- API para salvar/carregar notas separadamente (maior que 64KB)

## 3. Sistema de Mapas (Mestre)
**Nova aba/visualização: "Mapa" (só GM vê)**
- Canvas para desenhar mapa
- Grid ajustável (tamanho, cor, opacidade, snap)
- Ferramentas: desenho livre, formas, texto, tokens
- Camadas: grid, terreno, tokens, neblina de guerra
- Salvar/carregar mapas por campanha
- Exportar como imagem

**Backend:**
- Nova tabela `maps` (campaignId, name, data, gridConfig, layers, ownerId)
- API CRUD para mapas

## 4. Aba de Perícias com Sistema de Upgrade/Compra
**Nova aba: "Perícias" (redesenhada)**
- Lista todas as perícias do sistema
- Colunas: Nome, Atributo-base, Valor atual, Custo próximo nível, "Comprar"
- Custo configurável por fórmula (ex: `nivel * 5` ou `nivel^2 * 10`)
- XP/Points pool para gastar
- Pré-requisitos (nível mínimo, outras perícias)
- Log de compras

**Sistema de Custos (definível no JSON do sistema):**
```json
"periciaCustos": {
  "formula": "nivel * 10",
  "maxNivel": 10,
  "preRequisitos": { "Espadas": { "Corpo-a-corpo": 2 } }
}
```

**Backend:**
- Adicionar `periciaCustos` no system JSON
- Validar compras no servidor (anti-cheat)
- Campo `xp` ou `pontosPericia` na ficha

## 5. Biblioteca de Magia / Spellbook
**Nova aba: "Magias" (visível para jogadores da mesa)**
- Biblioteca compartilhada por campanha
- GM adiciona/edita/remove magias
- Jogadores veem e podem "aprender" (adicionar à sua lista)
- Filtros: círculo/nível, escola, componente, ritual
- Busca por nome, efeito, tags
- Ficha de magia detalhada (modal)
- Sistema de slots/mana por círculo

**Estrutura de Magia:**
```json
{
  "id": "bola-de-fogo",
  "nome": "Bola de Fogo",
  "circulo": 3,
  "escola": "Evocação",
  "tempo": "1 ação",
  "alcance": "45m",
  "componentes": "V, S, M (enxofre)",
  "duracao": "Instantânea",
  "descricao": "...",
  "ritual": false,
  "concentracao": false,
  "tags": ["fogo", "área", "dano"],
  "upcast": "Dano +1d6 por círculo acima de 3"
}
```

**Backend:**
- Nova tabela `spells` (campaignId, data, createdBy, isPublic)
- API CRUD para magias
- Relação character-spells (learned spells)

---

## Ordem de Implementação Sugerida

### Fase 1: Limpeza e Base
1. [ ] Remover exemplos do sete-estacoes.json
2. [ ] Atualizar modelo base para atributos 10

### Fase 2: Sistema de Notas (Frontend + Backend)
3. [ ] Adicionar aba "História" no frontend
4. [ ] Implementar editor Markdown simples
5. [ ] Salvar/carregar via API existente (campo `notas` ou novo `storyNotes`)

### Fase 3: Aba Perícias com Upgrade
6. [ ] Redesenhar aba Perícias
7. [ ] Adicionar `periciaCustos` no system JSON
8. [ ] Implementar lógica de compra no frontend
9. [ ] Validar no backend

### Fase 4: Biblioteca de Magias
10. [ ] Criar tabela `spells` no banco
11. [ ] API CRUD para magias
12. [ ] Interface de biblioteca (GM + Players)
13. [ ] Sistema de "aprender" magias

### Fase 5: Sistema de Mapas (Mais complexo)
14. [ ] Criar tabela `maps`
15. [ ] API para mapas
16. [ ] Canvas editor no frontend
17. [ ] Grid configurável
18. [ ] Tokens e neblina de guerra

---

## Mudanças no Banco de Dados (server/db.js)

```sql
-- Tabela de magias por campanha
CREATE TABLE spells (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL, -- JSON com toda a estrutura da magia
  created_by INTEGER NOT NULL REFERENCES users(id),
  is_public BOOLEAN DEFAULT 1, -- GM pode criar magias "secretas"
  created_at INTEGER DEFAULT (strftime('%s','now')),
  updated_at INTEGER DEFAULT (strftime('%s','now'))
);

-- Tabela de mapas por campanha
CREATE TABLE maps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL, -- JSON com canvas data, grid, layers
  grid_config TEXT NOT NULL, -- JSON com size, color, opacity, snap
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER DEFAULT (strftime('%s','now')),
  updated_at INTEGER DEFAULT (strftime('%s','now'))
);

-- Relação personagem-magias aprendidas
CREATE TABLE character_spells (
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  spell_id INTEGER NOT NULL REFERENCES spells(id) ON DELETE CASCADE,
  learned_at INTEGER DEFAULT (strftime('%s','now')),
  PRIMARY KEY (character_id, spell_id)
);

-- Adicionar colunas na tabela characters
ALTER TABLE characters ADD COLUMN xp INTEGER DEFAULT 0;
ALTER TABLE characters ADD COLUMN story_notes TEXT DEFAULT '';
```

---

## Mudanças no System JSON (sete-estacoes.json)

```json
{
  ...
  "periciaCustos": {
    "formula": "nivel * 10",
    "maxNivel": 10,
    "preRequisitos": {}
  },
  "magiaConfig": {
    "usaCirculos": true,
    "maxCirculo": 9,
    "atributoChave": "INT",
    "slotsPorCirculo": {
      "base": [4, 3, 2, 1, 0, 0, 0, 0, 0],
      "kakusei": [6, 5, 4, 3, 2, 1, 1, 0, 0]
    }
  }
}
```
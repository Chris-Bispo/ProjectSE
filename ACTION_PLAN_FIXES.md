# Plano de Ação Técnico — Correção de Bugs, Segurança e Migração Visual (`se-rpg`)

Este documento contém as especificações técnicas exatas, mapeamento de arquivos e critérios de aceite para corrigir os bugs críticos de backend/frontend, falhas de segurança e finalizar a migração para o tema **Dark Fantasy** do projeto **ProjectSE (`se-rpg`)**.

---

## Diretrizes Gerais para Execução
1. **Preservação de Arquitetura:** Mantenha a stack atual (Node.js + Express + SQLite no backend; Vanilla JS SPA + HTML5 + CSS3 no frontend; regras compartilhadas em `shared/`).
2. **Ordem de Execução:** Execute rigorosamente da **Fase 1** até a **Fase 5**, validando que não há quebras de contrato entre `server/app.js` e `web/app.js`.
3. **Sem Dependências Externas Desnecessárias:** Utilize os módulos nativos e o avaliador matemático já existente em `shared/engine.js`.

---

## Fase 1: Segurança e Correções Críticas de Backend (`server/app.js` e `server/db.js`)

### 1.1. Eliminar RCE (`new Function`) no Cálculo de Custo de Perícias
* **Arquivo:** `server/app.js` (rota `POST /api/characters/:id/skills/buy`)
* **Problema:** Uso de `new Function('nivel', \`return ${costCfg.formula}\`)(nextLevel)` permite execução arbitrária de código.
* **Solução:** Importar e utilizar a função `run()` de `shared/engine.js` passando `{ nivel: nextLevel }` no contexto de variáveis para avaliar `costCfg.formula` de forma segura.

### 1.2. Corrigir Escopo de Autorização nas Rotas de Magias e Mapas
* **Arquivo:** `server/app.js`
* **Problema:** As rotas `PATCH /api/spells/:id`, `DELETE /api/spells/:id`, `PATCH /api/maps/:id` e `DELETE /api/maps/:id` chamam `campaignFor(req)`, que lê `req.params.id` como se fosse `campaign_id`, resultando em `404` ou validação na campanha errada.
* **Solução:**
  1. Antes de validar a permissão da campanha, buscar o registro da magia (`SELECT campaign_id, created_by FROM spells WHERE id = ?`) ou do mapa (`SELECT campaign_id FROM maps WHERE id = ?`).
  2. Se não existir, retornar `404`.
  3. Validar a participação/papel do usuário na `campaign_id` obtida do registro (exigir `role === 'gm'` ou `created_by === req.user.id` para magias, e `role === 'gm'` para mapas).

### 1.3. Retornar `memberCount` na Listagem de Campanhas
* **Arquivo:** `server/app.js` (helper `campJson` e rota `GET /api/campaigns`)
* **Problema:** O frontend exibe `${c.memberCount || 0} membros`, mas o backend não envia `memberCount`.
* **Solução:** Incluir uma subquery ou `COUNT(cm.user_id) AS memberCount` na query de campanhas e expor `memberCount: Number(row.memberCount || 0)` no objeto retornado por `campJson()`.

### 1.4. Garantir Incremento de `version` na Compra de Perícias
* **Arquivo:** `server/app.js` (rota `POST /api/characters/:id/skills/buy`)
* **Problema:** Ao comprar uma perícia, o `version` da ficha no banco precisa ser incrementado e retornado na resposta JSON.
* **Solução:** Atualizar `version = version + 1` no `UPDATE characters` e retornar `{ ok: true, newLevel, xpRemaining, version: updatedRow.version }`.

---

## Fase 2: Correções de Bugs Críticos e Segurança no Frontend (`web/app.js` e `web/index.html`)

### 2.1. Corrigir Sanitização HTML (`esc()`)
* **Arquivo:** `web/app.js`
* **Problema:** A função `esc()` mapeia `'&': '&'` e `'<' : '<'` (literais em vez de entidades HTML), anulando a proteção contra XSS.
* **Solução:** Substituir o mapa de escape por entidades HTML reais:
  ```javascript
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  ```

### 2.2. Corrigir Roteamento do Hub da Campanha e Views de Magias/Mapas
* **Arquivo:** `web/app.js` (`route()` e `viewCampaignHub()`)
* **Problema:** Os links `#/c/${c.id}/hub#spells` e `#/c/${c.id}/hub#map` falham na regex do roteador (`^#/c/(\d+)/hub$`), redirecionando para `#/hub`. Além disso, magias e mapas só são acessíveis dentro de uma ficha de personagem.
* **Solução:**
  1. Atualizar a regex do roteador para suportar sub-rotas ou âncoras da campanha: `^#/c/(\d+)/hub(?:#(spells|map))?$` (ou rotas dedicadas `#/c/(\d+)/spells` e `#/c/(\d+)/map`).
  2. Permitir que `viewCampaignHub(campaignId, initialTab)` renderize diretamente os painéis de **Biblioteca de Magias** (`loadSpellPanel`) e **Mapa Tático** (`loadMapPanel`) no nível da campanha (sem exigir que o Mestre crie um personagem para gerenciar magias/mapas).

### 2.3. Alinhar Payload de Criação/Edição de Magias
* **Arquivo:** `web/app.js` (`openSpellModal()`)
* **Problema:** O modal envia `{ nome, circulo, escola, ..., isPublic }` na raiz, enquanto o backend exige `{ name, data: { ... }, isPublic }`.
* **Solução:** Estruturar o payload enviado para `POST /api/campaigns/:id/spells` e `PATCH /api/spells/:id` exatamente como:
  ```javascript
  {
    name: nomeInput.trim(),
    isPublic: Boolean(isPublicCheckbox.checked),
    data: {
      circulo,
      escola,
      execucao,
      alcance,
      duracao,
      custo,
      descricao
    }
  }
  ```

### 2.4. Sincronizar Estado em Memória após Compra de Perícia e Remover `new Function`
* **Arquivo:** `web/app.js` (aba de perícias)
* **Problema:**
  1. Uso de `new Function` no frontend para calcular custo de perícia.
  2. Após comprar perícia via API, `sheet.data.xp`, `sheet.data.pericias` e `sheet.ch.version` não são atualizados em memória, causando erro `409 Conflict` no próximo auto-save.
* **Solução:**
  1. Substituir `new Function` pelo avaliador seguro importado/compartilhado (`run()`).
  2. No callback de sucesso de `POST /api/characters/:id/skills/buy`, atualizar:
     ```javascript
     sheet.data.xp = res.xpRemaining;
     sheet.data.pericias[skillName] = res.newLevel;
     if (res.version) sheet.ch.version = res.version;
     drawSheet();
     ```

### 2.5. Corrigir Parser Markdown e Vazamento de Listeners na Aba de História
* **Arquivo:** `web/app.js` (`simpleMarkdown()` e `setupStoryNotes()`)
* **Problema:**
  1. Regex greedy `/(<li>.*<\/li>)/s` engloba parágrafos inteiros entre duas listas diferentes em uma única `<ul>`.
  2. `setupStoryNotes()` adiciona `addEventListener` repetidamente a cada troca de aba.
* **Solução:**
  1. Corrigir `simpleMarkdown()` para agrupar apenas blocos contíguos de `<li>...</li>` (`/(?:<li>.*?<\/li>\n?)+/g`).
  2. Usar delegação de eventos ou marcar o container com `dataset.bound = 'true'` para evitar múltiplos listeners duplicados.

### 2.6. Corrigir Ferramentas e Vazamento de Memória no Mapa Tático (`loadMapPanel`)
* **Arquivo:** `web/app.js` (`loadMapPanel()`)
* **Problema:**
  1. Erro de sintaxe no CSS inline (`color: var(--color-foreground-subtle;` sem fechar `)`).
  2. A ferramenta `fog` sobrescreve o mesmo círculo no `mousemove` em vez de registrar um traço contínuo.
  3. Não há como selecionar, arrastar ou remover tokens no canvas.
  4. `window.addEventListener('resize', resizeCanvas)` acumula listeners a cada abertura da aba.
* **Solução:**
  1. Corrigir o parêntese do CSS inline: `color: var(--color-foreground-subtle);`.
  2. No modo `fog`, adicionar um novo ponto `{ x: pos.x, y: pos.y, r: brushRadius }` ao array `fogRevealed` sempre que a distância do último ponto for `> brushRadius * 0.3`.
  3. Adicionar suporte a arrastar tokens existentes (hit-test por raio no `mousedown`) e botão/atalho (`Delete` ou clique direito) para remover o token selecionado, além de inputs para nome e cor antes de adicionar um novo token.
  4. Armazenar a referência do listener `resizeCanvas` e removê-la via `window.removeEventListener` ao sair da view ou antes de registrar um novo.

### 2.7. Limpar Tags Duplicadas no HTML
* **Arquivo:** `web/index.html`
* **Problema:** Tags `</body>` e `</html>` duplicadas no final do arquivo.
* **Solução:** Remover as tags de fechamento duplicadas ao final do documento.

---

## Fase 3: Finalização do Redesign Dark Fantasy (`web/style.css` e Cores Inline)

### 3.1. Migrar `web/style.css` para a Paleta e Tipografia Dark Fantasy
* **Arquivo:** `web/style.css`
* **Problema:** O arquivo ainda usa tokens Cyberpunk/Neon (`Russo One`, `Chakra Petch`, `#7C3AED`, `#F43F5E`), conflitando com o `web/index.html` já migrado para `Cinzel` + `DM Sans` e fundo `#0A0806`.
* **Solução:**
  1. Atualizar `:root` para os tokens Dark Fantasy:
     * Fundos: `--bg-void: #0A0806`, `--bg-surface: #13100D`, `--bg-elevated: #1C1713`, `--bg-input: #0F0C0A`.
     * Destaques: `--accent-crimson: #8B1A1A`, `--accent-crimson-hover: #A62121`, `--accent-gold: #C9A84C`, `--accent-gold-muted: rgba(201, 168, 76, 0.25)`.
     * Textos: `--text-primary: #EDE6D6`, `--text-secondary: #A89F91`, `--text-muted: #6E655A`.
     * Bordas: `--border-subtle: rgba(201, 168, 76, 0.16)`, `--border-strong: rgba(201, 168, 76, 0.4)`.
     * Tipografia: `--font-display: 'Cinzel', Georgia, serif` e `--font-body: 'DM Sans', system-ui, sans-serif`.
  2. Implementar as animações e estilos das camadas atmosféricas já presentes no `web/index.html`:
     * `.atmosphere` (`position: fixed; inset: 0; pointer-events: none; z-index: 0; overflow: hidden;`)
     * `.ember` (partículas flutuantes com brilho âmbar/carmesim e keyframes `@keyframes floatEmber`)
     * `.mist` (gradientes radiais lentos simulando névoa rasteira)
     * `.runes` (marca d'água sutil com opacidade baixa)
  3. Garantir que `#app` tenha `position: relative; z-index: 1;` para ficar acima da atmosfera.

### 3.2. Remover Cores Hexadecimais Antigas (`#7C3AED`, `#4C1D95`) em `web/app.js`
* **Arquivo:** `web/app.js`
* **Problema:** Existem cores roxas/neon hardcoded em strings HTML e no renderizador do `<canvas>` do mapa.
* **Solução:** Substituir todas as ocorrências de cores neon/roxas em `web/app.js` por variáveis CSS (`var(--accent-gold)`, `var(--accent-crimson)`, `var(--bg-surface)`) no DOM, e pelos equivalentes Dark Fantasy (`#C9A84C`, `#8B1A1A`, `#13100D`, `rgba(10, 8, 6, 0.92)`) no contexto 2D do `<canvas>`.

---

## Fase 4: Dados do Sistema e Limpeza do Repositório

### 4.1. Limpar Objeto `exemplos` em `systems/sete-estacoes.json`
* **Arquivo:** `systems/sete-estacoes.json`
* **Problema:** O campo `exemplos` (`Rakhan` / `Asura`) ainda permanece no JSON do sistema como um objeto indexado (`"0"`, `"1"`), contrariando a especificação de limpeza do sistema base.
* **Solução:** Remover a chave `"exemplos"` de `systems/sete-estacoes.json` e validar se o JSON permanece válido e compatível com `shared/sheet.js`.

### 4.2. Organizar Arquivos Temporários e Atualizar `.gitignore`
* **Arquivos na raiz de `se-rpg/`:** `cookies*.txt`, `final_cookies.txt`, `server*.log`, `localhost.har`, `test_*.js`.
* **Solução:**
  1. Remover os arquivos de log, `.har` e `cookies*.txt` da raiz do repositório.
  2. Mover os scripts de teste (`test_delete.js`, `test_full.js`, `test_skills.js`) para a pasta `test/` (ou integrá-los ao suite oficial).
  3. Adicionar `*.log`, `*.har`, `*cookies*.txt` e `*.sqlite*` ao `.gitignore`.

---

## Checklist de Validação Final (Critérios de Aceite)
- [ ] Criar, editar e excluir magias funciona sem erro `400` ou `404` tanto pela ficha quanto pelo Hub da campanha.
- [ ] Criar, editar e excluir mapas funciona e o pincel de Neblina de Guerra revela áreas contínuas suavemente.
- [ ] Tokens no mapa podem ser inseridos com nome/cor, arrastados e excluídos.
- [ ] Comprar perícias atualiza o XP, o nível da perícia e a `version` imediatamente sem gerar erro `409` ao editar outros campos em seguida.
- [ ] Nenhum uso de `eval` ou `new Function` existe no frontend ou backend.
- [ ] A interface renderiza 100% no tema Dark Fantasy (`#0A0806`, `#C9A84C`, `#8B1A1A`, fontes `Cinzel` e `DM Sans`) com efeitos atmosféricos ativos e sem contraste quebrado.
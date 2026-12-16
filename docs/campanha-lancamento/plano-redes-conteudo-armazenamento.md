# Plano de Redes, Esteira Automatizada de Conteúdo & Gestão de Disco — Rei do FPS

> **Referência:** inspirado na arquitetura validada do *Playbook Completo — Cardápio de Cinema* (esteira R$ 0 em `sox-video-studio` / Remotion 4 + HTML/Edge, lotes semanais com aprovação no `/admin` e limpeza automática por timer).

---

## 1. Plano de Criação das Redes (Captação Imediata)

Ordem de abertura (custo R$ 0, zero dependência de Direct manual):

1. **YouTube (`@reidofps`)** — *Canal principal* (Shorts `9:16` + futuros comparativos `16:9`).
2. **TikTok (`@reidofps`)** — Espelho direto dos mesmos MP4 `9:16` do Shorts.
3. **Página do Facebook (`Rei do FPS` — Trilha A SOX)** — Espelho automático dos mesmos MP4 `9:16` em **Facebook Reels** + distribuição em grupos BR de PC gamer (dentro do Portfólio verificado da SOX, zero `@instagram` novo, zero plantão de Messenger). Criar em: https://www.facebook.com/pages/create/
4. **Canal de Telegram (`t.me/reidofps`)** — Canal de alertas de queda de R$/FPS (alimentado depois pelo `sync_prices.py`).
5. *(Opcional / futuro)* **Instagram (`@reidofps`)** — Só abrir na Trilha C após validação orgânica.

**Kit padrão para todas as contas:**
- **Avatar:** `D:\venture\ReiFps\apps\web\public\logo-reidofps.png`
- **Bio:** `Qual PC entrega mais FPS por real? Montador 3D em mm, fluxo de ar real e estimativas de FPS sem hype. Teste grátis: reidofps.com.br`
- **Link com UTM:** `https://reidofps.com.br/wizard?utm_source=youtube|tiktok|facebook|telegram`
- **CTA fixo na descrição:** `Envie um clipe da sua build: https://reidofps.com.br/enviar-clipe`

---

## 2. Esteira Automatizada de Conteúdo (Fontes → Produção → Publicação)

```text
[1. FONTES DE PAUTA]
  ├── Radar Gringo RSS (radar_pautas.py) ──► P0 (fura fila) / P1 / P2
  ├── Anomalias R$/FPS (/admin/anomalies) ──► Top GPUs & quedas reais
  ├── Banco Evergreen (banco-pautas-br.md) ─► 34 pautas base
  └── Clipes Comunidade (/enviar-clipe) ────► Moderação no /admin
          │
          ▼
[2. MOTOR DE RENDER R$ 0 (D:\venture\sox-video-studio)]
  └── 1 JSON (dados do pcb_api + hook 0-3s "Prova Primeiro")
        ├── MP4 9:16 (1080×1920, < 20s, legenda queimada, safe zone)
        └── PNG 4:5 (1080×1350, zona segura lateral 104px)
          │
          ▼
[3. PORTÃO HUMANO (/admin)]
  └── Lote semanal (3 vídeos + 2 artes) nasce `pendente` ─► Aprovação 1-clique
          │
          ▼
[4. PUBLICAÇÃO & TELEMETRIA]
  └── YouTube Shorts + TikTok + Facebook Reels + Telegram ─► Medição Umami → /go/{id}
```

---

## 3. Orçamento de Espaço em Disco (Medido em 16/12/2026)

- **Disco `D:` local (estação de render):** **`305,8 GB` livres** (`625,7 GB` usados).
- **VPS (`37.60.236.227`):** **`98 GB` livres** de `193 GB` (compartilhada com ~15 serviços — **nunca** usar a VPS como arquivo morto de mídia).

### Estimativa real de consumo
| Tipo de Ativo | Peso Médio | Quantidade / Cadência | Espaço Total |
|---|---|---|---|
| Banco base (`media-bank/`: CC0 + Press Kits + `Viewer3D`) | ~25–35 MB/clipe | ~50–60 clipes reutilizáveis | **~1,5 – 2,5 GB** |
| Vídeo curto final `9:16` (`15–20s`, H.264 1080p) | ~10–15 MB | 12–20 vídeos/mês | **~200 – 300 MB/mês** |
| Carrossel / Arte `4:5` (PNGs 1080×1350) | ~3–5 MB | 8–10 peças/mês | **~30 – 50 MB/mês** |
| Cache temporário de render (Remotion / FFmpeg) | ~1–3 GB | Só durante o batch | **0 GB** (apagado pós-render) |

**Resumo prático:** a operação inteira cabe em **~5 GB de fila ativa** e **~3,5 GB/ano** de vídeos finais — menos de **2% do espaço livre** atual no disco `D:`.

---

## 4. Política de Retenção, Reciclagem, Arquivamento e Exclusão

Inspirada no `limpeza.timer` do Cardápio IA:

| Camada | Onde fica | Prazo | Ação Automática / Regra |
|---|---|---|---|
| **Temporários de render** (`_tmp/`) | `D:\venture\` | **0 dias** | Apagar imediatamente após validar o `.mp4` final. |
| **Fila publicada na VPS** | `/opt/pc-builder-br/media-queue/` | **14 dias** | Após publicado nas redes, apagar o `.mp4`/`.png` da VPS (manter apenas o JSON/roteiro leve). |
| **Banco reutilizável (`Viewer3D`, CC0, Press Kits)** | `D:\venture\ReiFps\media-bank\` | **Permanente (revisão 180d)** | Indexado por tag (`gpu`, `airflow`, `cs2`) para recombinar com novos hooks; podar aos 180 dias o que perdeu relevância. |
| **Clipes da comunidade** | `D:\venture\ReiFps\media-bank\community\` | **90 dias** | Baixar só os aprovados; após 90 dias, deletar o arquivo local (o link original e o `@arroba` ficam salvos no Postgres). |
| **Vídeos finais publicados** | `D:\venture\ReiFps\media-bank\published\` | **30d → 90d** | Aos **90 dias**: manter apenas os **Top 20% campeões** (para reciclar alterando só o hook `0–3s`) e **deletar os 80% restantes** (o JSON leve permite re-renderizar se um dia precisar). |

---

## 5. Comandos Operacionais Prontos (VPS `pcb_api`)

```bash
# 1. Sincronizar preços e fotos (KaBuM Awin + Mercado Livre)
docker exec -w /app pcb_api python -m seed.sync_prices

# 2. Disparar alertas de queda via Brevo (apenas ofertas reais)
docker exec -w /app pcb_api python -m seed.dispatch_alerts

# 3. Atualizar fila de pautas gringas (P0 fura fila)
docker exec -w /app pcb_api python -m seed.radar_pautas --days 7

# 4. Exportar lote semanal JSON pronto para o sox-video-studio (Remotion 4)
docker exec -w /app pcb_api python -m seed.export_content_batch --days 7
```

---

## 6. Monetização no YouTube & Política de Mídia Paga (Tração)

### YouTube Shorts vs. Vídeo Longo Horizontal (`16:9`)
- **Regra de monetização:** AdSense puro de Shorts no Brasil paga pouco (centavos de US$ por 1k views) e exige 10M de views em 90 dias para o YPP.
- **Papel dos Shorts (`3x/semana`):** descoberta rápida e **tráfego direto para cliques de afiliado** em `reidofps.com.br/wizard` e `/pecas`.
- **Papel do Vídeo Longo (`1x/semana`, `16:9`):** comparativos e guias semanais (*"Melhor PC até R$ 4.500 hoje — preços reais"*) para capturar busca eterna no YouTube/Google, bater **4.000h assistidas** mais rápido e gerar RPM superior no AdSense.

### Mídia Paga — Ordem de Eficiência (Somente Pós-Dados Reais)
- **Trava obrigatória:** **R$ 0** em mídia paga antes dos preços reais estarem ativos e **nunca** comprar seguidores (lição S3 do Cardápio de Cinema).
- **Quando um criativo orgânico já provar retenção + cliques em `/go/{id}`, testar nesta ordem:**
  1. **TikTok Ads:** menor CPM para vídeo curto de hardware/games no BR.
  2. **YouTube Ads (Google Ads):** CPV baixo com segmentação direta em vídeos/canais de review de GPU e montagem de PC.
  3. **Facebook Reels (Trilha A SOX):** reaproveita a estrutura Meta já validada na SOX para clique em link e remarketing.

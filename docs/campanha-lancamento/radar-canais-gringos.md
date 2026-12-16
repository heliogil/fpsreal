# Radar de Canais Gringos — Fonte de Pautas para o Rei do FPS

> **Regra de ouro de adaptação (Brasil):** nunca traduzir recomendação em US$ 1:1. No Brasil, imposto, estoque e frete mudam o custo-benefício. Toda pauta gringa entra pelo filtro **Rei do FPS**:
> 1. Existe a peça (ou equivalente) no catálogo BR (`KaBuM` / `ML` / `Amazon`)?
> 2. O ganho se sustenta na conta de **R$ por FPS** em 1080p/1440p?
> 3. Dá para provar visualmente no **3D em mm / airflow / `/vs` / `/upgrade`**?

---

## 1. Os 8 Canais Monitorados (O que extrair de cada um)

| Canal | Foco principal | O que copiar / adaptar para o BR | Frequência de cheque |
|---|---|---|---|
| **Gamers Nexus** (`@GamersNexus`) | Testes térmicos, airflow de gabinetes, falhas de projeto, reviews profundos | Pautas de **armadilha de calor (vidro frontal)**, testes de cooler e alertas urgentes de defeito/driver (**P0**) | Diária (RSS) |
| **Hardware Unboxed** (`@Hardwareunboxed`) | Custo por frame, comparativos de 10–40 GPUs, VRAM 8GB vs 12GB/16GB, CPU scaling | **Ouro puro para o Rei do FPS:** gráficos de R$/FPS, *"8GB de VRAM já era?"*, *"CPU gargala em 1080p?"* | Diária (RSS) |
| **Zach's Tech Turf** (`@ZachsTechTurf`) | Builds de orçamento enxuto, Shorts rápidos, combos CPU+GPU equilibrados | Formato **Shorts < 20s** com gancho direto (*"Pare de combinar esse CPU com essa GPU"*), builds de entrada | Diária (RSS) |
| **PC Builder (Jason)** (`@PCBuilderChannel`) | Otimização de build por faixa de preço, *"Boost My Build"*, erros de montagem | Pautas do `/wizard` e `/upgrade` (*"Onde você está jogando dinheiro fora no seu PC"*) | 2x/semana (RSS) |
| **Daniel Owen** (`@danielowentech`) | Duelos GPU vs GPU em jogos reais, upscaling, upgrades práticos | Pautas diretas para **`/vs/{gpu-a}/{gpu-b}`** e upgrades de geração antiga → nova | 2x/semana (RSS) |
| **JayzTwoCents** (`@Jayztwocents`) | Erros de montagem, tamanho físico de GPU/cooler, fontes, manutenção | Pautas visuais no **Viewer 3D** (*"Placa de 3 slots que não cabe no gabinete"*, folga de fonte) | 2x/semana (RSS) |
| **Linus Tech Tips** (`@LinusTechTips`) | Tendências macro, lançamentos de geração, experimentos extremos | Apenas lançamentos de GPU/CPU (**P0**) e mitos populares para desmentir com dados | Semanal (RSS) |
| **Optimum Tech** (`@OptimumTech`) | Gabinetes compactos, fluxo de ar limpo, estética minimalista | Pautas de **estética + airflow** (combina com o modo vitrine do nosso 3D) | Semanal (RSS) |

---

## 2. Pautas Passadas que Continuam 100% Válidas no Brasil (Estudo Evergreen)

1. **8 GB de VRAM em 2026+ (Hardware Unboxed):** continua atualíssimo no Brasil porque RTX 3060 12GB, RX 7600 8GB e RTX 4060 8GB disputam a mesma faixa de preço; dá ótimo debate com dados de `/vs`.
2. **CPU Scaling / Gargalo em 1080p (Hardware Unboxed / Daniel Owen):** explicar por que comprar GPU cara mantendo Ryzen 5 5600 / i5 antigo em 1080p competitivo trava FPS — conecta direto ao seletor de CPU em `/pecas` e `/upgrade`.
3. **Gabinete "Aquário" / Frontal de Vidro vs Mesh (Gamers Nexus):** o mercado brasileiro ama gabinete com vidro na frente cheio de RGB e 0 fluxo de ar; nosso simulador `/interior/estimate` prova visualmente em segundos.
4. **"Não compre fonte pela potência do rótulo / deixe folga" (PC Builder / JayzTwoCents):** conecta direto à regra de *headroom* (`1.25x` / `1.5x`) do nosso `/wizard`.
5. **"Equilíbrio de Build" — gastar demais em cooler/SSD/placa-mãe e faltar na GPU (Zach's Tech Turf / PC Builder):** a essência do modo `Melhor custo (R$/FPS)` do Rei do FPS.

---

## 3. Regra de Prioridade (Fura-Fila Automático)

Ao rodar `python -m seed.radar_pautas` dentro de `pcb_api`:
- **`P0 — FURAR FILA (Publicar em 24–48h)`:** lançamentos de GPU/CPU (`RTX 5060`, `RX 9060`, `Ryzen`), alertas de bug/driver/conector derretendo, recall, ou queda brusca de preço. Passa na frente de todo o estoque evergreen.
- **`P1 — ESTA SEMANA (Publicar em até 7 dias)`:** novos benchmarks comparativos (`vs`), testes de VRAM, CPU scaling e novas análises de custo/frame.
- **`P2 — ESTOQUE EVERGREEN`:** dicas atemporais de montagem, airflow, gabinete e upgrade.

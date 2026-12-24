# Manual de Modelagem Física e CAD Paramétrico — Túnel de Vento 3D (Rei do FPS)

> **Propósito:** transformar tudo o que validamos empiricamente na montagem de referência (**DeepCool CH170 PLUS + Ryzen 7 9700X + Mystique 240 + RX 9060 XT 3-Fan**) em um **padrão único, declarativo e replicável** para cadastrar dezenas ou centenas de gabinetes, GPUs, coolers e fans sem escrever código 3D customizado caso a caso.

---

## 1. Princípio Fundamental (Volumes + Entradas/Saídas)

Estética de gabinete não altera 1 °C. Fisicamente, qualquer PC do mercado é 100% definido por **4 blocos de dados puros em milímetros e Watts**:

1. **Volume útil da câmara interna** (`depthMm × heightMm × widthMm` → Litros reais).
2. **Volumes sólidos internos** (Fonte PSU, shroud, GPU, radiador, bloco/torre — onde `solid = 1` e o ar **não** atravessa).
3. **Entradas e saídas permeáveis** (`meshFaces` com arrasto poroso `porousDrag`, slots `120/140 mm` disponíveis e `blockedSlots` automáticos).
4. **Fontes de calor reais** (GPU, CPU/AIO, VRM, RAM DDR5/PMIC e perdas térmicas da PSU).

---

## 2. As 6 Leis de Engenharia (Validadas em Produção)

### Lei 1 — Escala CAD Uniforme (`1 unidade = 100 mm`)
- **Proibido** aplicar `scale(sx, sy, sz)` não-uniforme sobre grupos que contenham peças internas (isso achata mangueiras e transforma fans em ovais).
- Toda peça nasce diretamente em **milímetros reais (`MM = 0.01`)**:
  - Fan `120 mm`: **`120 × 120 × 25 mm`** com **moldura quadrada sólida** e furo circular `Ø112 mm` (barreira real nos cantos).
  - Fonte ATX: **`145 × 86 × 140 mm`** (ou SFX: `125 × 63,5 × 100 mm`).
  - Radiador AIO 240 mm: **`275–282 × 27 × 120 mm`**.
  - Cabeçote LCD AIO (ex.: DeepCool Mystique): **`77 × 93 × 62 mm`**; mangueiras cilíndricas **`Ø12 mm`**.
  - Memória RAM DDR5: **`133 × 34 × 7 mm`** por pente.
  - GPU: dimensões oficiais `lengthMm × thicknessMm × widthMm` da placa escolhida.

### Lei 2 — Câmara Interna Útil vs. Medida Externa
- Fichas oficiais publicam a altura **externa** (incluindo pés, display digital, tampas e painéis).
- Para o túnel de vento e encaixe 3D, sempre registrar a **câmara interna útil** (`depthMm`, `heightMm`, `widthMm`) e guardar as externas em `extDimsLabel` para transparência na UI.
- **Regra prática de conversão quando a ficha não dá a interna:** descontar `18–25 mm` em profundidade/largura e `25–35 mm` em altura (ou `~50–80 mm` se houver base elevada/display digital, como no CH170 PLUS: `424,5 mm` ext. → `395 mm` útil).

### Lei 3 — Ordem Física de Montagem (Zero Interpenetração)
- **AIO (Radiador + Fans):** radiador **sempre por fora** encostado na chapa/mesh; fans presas na **face interna** do radiador; tanque superior (+25–30 mm acima da fan) **vedado** contra a base da fonte/teto (`solid = 1`, zero escape de partículas).
- **Mangueiras AIO:** saem do tanque superior por cima das fans, fazem arco suave e entram **por baixo** do cabeçote da CPU.
- **GPU vertical/horizontal:** respeitar a folga real até a parede lateral (`~35 mm` em torres verticais compactas), renderizar **1×, 2× ou 3× rotores girando** com anéis visíveis e aplicar **jatos individuais por fan** na direção escolhida (`Exaustão →`, `Entrada ←` ou `Axial ↑`).
- **Fonte (PSU):** sempre suportar os 2 modos reais: **`Isolada`** (puxa ar de fora e joga fora) ou **`Exaustora`** (puxa ~24 CFM internos e joga fora).

### Lei 4 — Domínio Expandido + Painéis Mesh Porosos
- A grade física (`68 × 58`) deve ser **~20% maior que o gabinete nos 4 lados** (`CASE_X0 = 0.18..0.82`, `CASE_Y0 = 0.16..0.84`).
- Bordas externas do domínio = **ar ambiente aberto (`p = 0`, `T = ambientC`)**.
- Paredes do gabinete: chapa fechada = `solid = 1`; painel *mesh* = `porousDrag` (`0.14–0.30`).
- Streamlines começam **fora do gabinete** (ar frio sugado através do mesh) e terminam **fora** nas saídas (pluma quente visível).

### Lei 5 — Estabilidade Numérica & Regime Estacionário Térmico
- **Navier-Stokes (*Stable Fluids* + Chorin + Vorticidade + Boussinesq):** manter número de Courant seguro **`CFL = v · dt / dx < 2,2`** (`dt ≈ 0,0052 s`, `68 passos`) e reimpor os jatos de entrada antes da projeção de pressão para o fluxo cruzar o gabinete inteiro sem morrer no canto.
- **Calor real em regime estacionário:** após convergir `(ux, uy)`, rodar ~95 iterações térmicas com **Lei de Resfriamento de Newton por tempo de residência** (`1 / (1 + v·0.45)`) sobre GPU, CPU/AIO, VRM, RAM (~15 W) e contorno da PSU (~36–50 W). Assim zonas lentas/mortas aquecem de verdade e fans em `Turbo` esfriam visivelmente a pluma.

### Lei 6 — UX & Integridade (Padrão Rei do FPS)
- **Compatibilidade automática:** todo gabinete declara `blockedSlots` e `maxGpuMm`. Trocar de gabinete desliga automaticamente fans em slots bloqueados, oculta-os no 3D e avisa se a GPU escolhida não cabe.
- **Menu espacial adaptativo:** mapa visual padronizado (`w-full h-12`) que muda entre layout **Vertical (2 colunas)** e **Horizontal (3 colunas)**; velocidades em perfis discretos (`Silêncio / Normal / Turbo / Máx`), nunca sliders contínuos desconectados do recálculo.
- **Métricas compreensíveis:** sempre mostrar **`~XX °C` estimados em jogo** + selo **`● Seguro / ● Quente / ⚠ Limite`** + referência explícita **`vs. bancada ~XX °C · máx XX °C`** + controle de **temperatura ambiente real (18–36 °C)** pensando no verão brasileiro.

---

## 3. Checklist de 5 Minutos para Cadastrar Qualquer Nova Peça

### Novo Gabinete (`apps/web/src/lib/hardware-dimensions.ts` → `CASE_PROFILES`)
1. Abrir a ficha oficial do fabricante e anotar: `L × W × H` externos (`extDimsLabel`), `maxGpuMm`, posição da fonte (`vertical-tower` ou `mid-tower`).
2. Calcular a câmara interna útil (`depthMm`, `heightMm`, `widthMm`) seguindo a **Lei 2** e o `volumeL = round(D*H*W / 1e6)`.
3. Listar `meshFaces` (`front`, `top`, `bottom`, `rear`) e `blockedSlots` com o motivo físico real (`Ocupado pela Fonte ATX`, `Frente 2×120 mm`, etc.).
4. Preencher `source` com o nome da ficha oficial. **Pronto — o 3D, os cadeados, o mapa e o túnel de vento funcionam automaticamente!**

### Nova GPU (`GPU_PROFILES`)
1. Anotar da ficha oficial: `lengthMm`, `thicknessMm`, `widthMm`, `fanCount` (`1 | 2 | 3`) e `tdpW`.
2. Definir `benchTempC` (referência típica em bancada a 24 °C) e `maxSafeC` (`83 °C` NVIDIA / `85–86 °C` AMD/Intel).
3. Testar se `matchGpuProfileByName` reconhece a string WebGL da placa (para auto-detecção em 1 clique).

### Nova Fan (`apps/web/src/lib/fan-profiles.ts` → `FAN_PROFILES`)
1. Anotar da ficha oficial: `minRpm`, `maxRpm`, `maxCfm`, `maxPressureMmH2o`, `maxDba`, `refPriceBrl` e `source`.

---

## 4. Evolução Futura (Banco de Dados Único)

Quando o catálogo crescer além de ~30 gabinetes/GPUs, o próximo passo natural é migrar `CASE_PROFILES`, `GPU_PROFILES` e `FAN_PROFILES` de `hardware-dimensions.ts` diretamente para a coluna `products.specs` (JSONB) já existente no PostgreSQL (`pcb_db`), servidos via `GET /products/?category=case|gpu|cooler` — mantendo **100% do motor 3D e do túnel de vento inalterados**.

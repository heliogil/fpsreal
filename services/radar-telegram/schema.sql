-- Tabelas estritamente aditivas do Radar Telegram (Rei do FPS).
-- Nao altera nenhuma tabela existente de catalogo/ofertas.

CREATE TABLE IF NOT EXISTS public.radar_telegram_state (
    channel character varying(100) PRIMARY KEY,
    last_post_id bigint NOT NULL DEFAULT 0,
    last_ok_at timestamp with time zone,
    last_failure_at timestamp with time zone,
    consecutive_failures integer NOT NULL DEFAULT 0,
    last_error text,
    degraded boolean NOT NULL DEFAULT false,
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.radar_telegram_runs (
    id bigserial PRIMARY KEY,
    channel character varying(100) NOT NULL,
    ok boolean NOT NULL,
    http_status integer,
    posts_fetched integer NOT NULL DEFAULT 0,
    posts_new integer NOT NULL DEFAULT 0,
    matches_count integer NOT NULL DEFAULT 0,
    alerts_created integer NOT NULL DEFAULT 0,
    error text,
    ran_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_radar_telegram_runs_channel_ran_at
    ON public.radar_telegram_runs (channel, ran_at DESC);

CREATE TABLE IF NOT EXISTS public.radar_telegram_observations (
    id bigserial PRIMARY KEY,
    channel character varying(100) NOT NULL,
    post_id bigint NOT NULL,
    url_post text NOT NULL,
    sku character varying(100) NOT NULL,
    produto_post text NOT NULL,
    preco_post numeric(12, 2),
    loja character varying(100),
    cupom character varying(100),
    motivo character varying(60),
    raw_text text NOT NULL,
    observed_at timestamp with time zone NOT NULL DEFAULT now(),
    UNIQUE (channel, post_id, sku)
);

ALTER TABLE public.radar_telegram_observations
    ADD COLUMN IF NOT EXISTS motivo character varying(60);

CREATE INDEX IF NOT EXISTS idx_radar_telegram_obs_sku_time
    ON public.radar_telegram_observations (sku, observed_at DESC);

CREATE TABLE IF NOT EXISTS public.radar_telegram_alerts (
    id bigserial PRIMARY KEY,
    channel character varying(100) NOT NULL,
    post_id bigint NOT NULL,
    url_post text NOT NULL,
    sku character varying(100) NOT NULL,
    produto_post text NOT NULL,
    preco_post numeric(12, 2),
    loja character varying(100),
    cupom character varying(100),
    preco_referencia_rei numeric(12, 2),
    diferenca_pct numeric(8, 2),
    motivo character varying(60) NOT NULL,
    raw_text text NOT NULL,
    criado_em timestamp with time zone NOT NULL DEFAULT now(),
    conferido boolean NOT NULL DEFAULT false,
    UNIQUE (channel, post_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_radar_telegram_alerts_conferido_criado
    ON public.radar_telegram_alerts (conferido, criado_em DESC);

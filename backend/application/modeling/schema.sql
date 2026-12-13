CREATE TABLE IF NOT EXISTS onto_models (
    id text PRIMARY KEY,
    title text NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    published integer NOT NULL DEFAULT 0,
    dirty boolean NOT NULL DEFAULT true,
    draft bytea NOT NULL,
    updated_by bigint NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS onto_model_versions (
    model_id text NOT NULL REFERENCES onto_models(id),
    number integer NOT NULL CHECK (number > 0),
    title text NOT NULL,
    document bytea NOT NULL,
    digest text NOT NULL,
    note text NOT NULL,
    author text NOT NULL,
    actor_id bigint NOT NULL,
    published_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (model_id, number)
);

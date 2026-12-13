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

CREATE TABLE IF NOT EXISTS onto_instances (
    model_id text NOT NULL,
    version integer NOT NULL,
    key text NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    attributes jsonb NOT NULL,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_by bigint NOT NULL,
    updated_by bigint NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (model_id, version, key),
    FOREIGN KEY (model_id, version) REFERENCES onto_model_versions(model_id, number)
);
CREATE TABLE IF NOT EXISTS onto_connections (
    ref bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    model_id text NOT NULL,
    version integer NOT NULL,
    kind text NOT NULL,
    source text NOT NULL,
    target text NOT NULL,
    attributes jsonb NOT NULL,
    created_by bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    removed_by bigint,
    removed_at timestamptz,
    FOREIGN KEY (model_id, version, source) REFERENCES onto_instances(model_id, version, key),
    FOREIGN KEY (model_id, version, target) REFERENCES onto_instances(model_id, version, key)
);
CREATE UNIQUE INDEX IF NOT EXISTS onto_active_connections
    ON onto_connections(model_id, version, source, kind, target) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS onto_incoming_connections
    ON onto_connections(model_id, version, target) WHERE removed_at IS NULL;

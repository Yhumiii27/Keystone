CREATE TABLE "codex_index_fingerprints" (
	"number" text PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "codex_index_fingerprints_number_filled" CHECK (length(btrim("codex_index_fingerprints"."number")) > 0),
	CONSTRAINT "codex_index_fingerprints_fingerprint_shape" CHECK ("codex_index_fingerprints"."fingerprint" ~ '^[0-9a-f]{64}$')
);

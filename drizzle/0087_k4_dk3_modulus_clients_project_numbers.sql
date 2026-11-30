CREATE TABLE "project_number_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"code" text NOT NULL,
	"client_code3" text NOT NULL,
	"client_name" text,
	"tool" text NOT NULL,
	"reference" text NOT NULL,
	"purpose" text NOT NULL,
	"reserved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_number_reservations_number_unique" UNIQUE("number"),
	CONSTRAINT "project_number_reservations_code_unique" UNIQUE("code"),
	CONSTRAINT "project_number_reservations_tool_reference_unique" UNIQUE("tool","reference"),
	CONSTRAINT "project_number_reservations_number_shape" CHECK ("project_number_reservations"."number" ~ '^#[0-9]{3,}$'),
	CONSTRAINT "project_number_reservations_code_shape" CHECK ("project_number_reservations"."code" ~ '^[A-Z]{3}-[0-9]{3,}$'),
	CONSTRAINT "project_number_reservations_code3_shape" CHECK ("project_number_reservations"."client_code3" ~ '^[A-Z]{3}$'),
	CONSTRAINT "project_number_reservations_code_number" CHECK ("project_number_reservations"."code" = "project_number_reservations"."client_code3" || '-' || substring("project_number_reservations"."number" from 2)),
	CONSTRAINT "project_number_reservations_tool_domain" CHECK ("project_number_reservations"."tool" in ('vector', 'modulus')),
	CONSTRAINT "project_number_reservations_reference_filled" CHECK (length(btrim("project_number_reservations"."reference")) > 0),
	CONSTRAINT "project_number_reservations_purpose_filled" CHECK (length(btrim("project_number_reservations"."purpose")) > 0),
	CONSTRAINT "project_number_reservations_lengths" CHECK (length("project_number_reservations"."reference") <= 80 and length("project_number_reservations"."purpose") <= 200 and coalesce(length("project_number_reservations"."client_name"), 0) <= 200)
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "modulus_id" uuid;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "modulus_code" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "modulus_status" text;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "modulus_archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "modulus_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "modulus_missing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_modulus_id_unique" UNIQUE("modulus_id");--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_modulus_code_unique" UNIQUE("modulus_code");--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_modulus_code_shape" CHECK ("clients"."modulus_code" ~ '^[A-Z0-9][A-Z0-9-]{1,23}$');--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_modulus_status_domain" CHECK ("clients"."modulus_status" in ('prospect', 'client'));--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_modulus_link_check" CHECK (("clients"."modulus_id" is null) = ("clients"."modulus_code" is null) and ("clients"."modulus_id" is null) = ("clients"."modulus_status" is null) and ("clients"."modulus_id" is null) = ("clients"."modulus_synced_at" is null));--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_modulus_archived_check" CHECK ("clients"."modulus_archived_at" is null or "clients"."modulus_id" is not null);
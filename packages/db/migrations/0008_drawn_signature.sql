ALTER TABLE "authorizations" ADD COLUMN "signature_enc" "bytea";--> statement-breakpoint
ALTER TABLE "authorizations" ADD COLUMN "signature_method" text;
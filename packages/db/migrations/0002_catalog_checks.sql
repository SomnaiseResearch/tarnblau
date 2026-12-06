CREATE TABLE "catalog_checks" (
	"broker_id" text NOT NULL,
	"kind" text NOT NULL,
	"target" text NOT NULL,
	"status" text NOT NULL,
	"detail" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_checks_broker_id_kind_target_pk" PRIMARY KEY("broker_id","kind","target")
);
--> statement-breakpoint
CREATE INDEX "catalog_checks_status_idx" ON "catalog_checks" USING btree ("status");
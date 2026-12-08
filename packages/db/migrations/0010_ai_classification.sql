CREATE TABLE "broker_template_cache" (
	"broker_domain" text NOT NULL,
	"template_hash" text NOT NULL,
	"label" text NOT NULL,
	"requested_details" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source" text NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "broker_template_cache_broker_domain_template_hash_pk" PRIMARY KEY("broker_domain","template_hash")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_classification" boolean DEFAULT true NOT NULL;
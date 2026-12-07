-- Earlier versions could store the same received mail twice when two pollers raced; keep the first copy.
DELETE FROM "messages" AS "later" USING "messages" AS "first"
WHERE "later"."direction" = 'inbound' AND "first"."direction" = 'inbound'
  AND "later"."message_id_header" IS NOT NULL AND "later"."message_id_header" = "first"."message_id_header"
  AND "later"."id" > "first"."id";--> statement-breakpoint
CREATE UNIQUE INDEX "messages_inbound_message_id_unique" ON "messages" USING btree ("message_id_header") WHERE "messages"."direction" = 'inbound' and "messages"."message_id_header" is not null;--> statement-breakpoint
-- Earlier versions stored a plain SHA-256 of the content here. It cannot be told apart from the keyed digest that
-- replaced it, so every value is cleared once; new letters get the keyed digest.
UPDATE "messages" SET "content_sha256" = NULL;

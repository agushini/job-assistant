CREATE TABLE "eeo_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"gender" text,
	"race_ethnicity" text,
	"hispanic_latino" text,
	"veteran_status" text,
	"disability_status" text,
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "eeo_responses_profile_id_unique" UNIQUE("profile_id")
);
--> statement-breakpoint
ALTER TABLE "eeo_responses" ADD CONSTRAINT "eeo_responses_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;
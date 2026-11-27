CREATE TYPE "public"."tray_allocation_kind" AS ENUM('personnel', 'jete');--> statement-breakpoint
CREATE TABLE "tray_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "tray_allocation_kind" NOT NULL,
	"occurred_on" date NOT NULL,
	"trays" integer NOT NULL,
	"bin_number" text,
	"note" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tray_allocations_trays_positive" CHECK ("tray_allocations"."trays" > 0)
);
--> statement-breakpoint
ALTER TABLE "surplus_entries" ALTER COLUMN "import_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "surplus_entries" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "surplus_entries" ADD COLUMN "created_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "tray_allocations" ADD CONSTRAINT "tray_allocations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tray_allocations_date_idx" ON "tray_allocations" USING btree ("occurred_on");--> statement-breakpoint
ALTER TABLE "surplus_entries" ADD CONSTRAINT "surplus_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Lignes des fichiers déjà déposés : pas d'auteur ni d'heure de saisie.
UPDATE "surplus_entries" SET "created_at" = NULL WHERE "import_id" IS NOT NULL;--> statement-breakpoint
-- Droit et rôle de la répartition des barquettes en attente (décision du 27/11/2026) ; l'administrateur a tous les droits.
INSERT INTO "permissions" ("code", "label") VALUES ('surplus.allocate', 'Répartir les barquettes en attente')
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "roles" ("code", "label") VALUES ('repartition', 'Répartition des surplus') ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "role_permissions" ("role_code", "permission_code")
SELECT r.code, 'surplus.allocate' FROM "roles" r WHERE r.code IN ('repartition', 'admin')
ON CONFLICT DO NOTHING;

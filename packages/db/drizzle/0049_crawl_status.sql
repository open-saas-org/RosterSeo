CREATE TABLE "crawl_status_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"sitemap_url" text,
	"urls_total" integer DEFAULT 0 NOT NULL,
	"urls_checked" integer DEFAULT 0 NOT NULL,
	"urls_skipped" integer DEFAULT 0 NOT NULL,
	"budget_limit" integer DEFAULT 200 NOT NULL,
	"error_message" text,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "crawl_status_urls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"url" text NOT NULL,
	"source_sitemap" text,
	"sitemap_lastmod" timestamp,
	"status" text DEFAULT 'unchecked' NOT NULL,
	"verdict" text,
	"coverage_state" text,
	"indexing_state" text,
	"page_fetch_state" text,
	"robots_txt_state" text,
	"crawled_as" text,
	"last_crawled_at" timestamp,
	"google_canonical" text,
	"user_canonical" text,
	"referring_urls" jsonb,
	"sitemaps" jsonb,
	"inspection_result_link" text,
	"mobile_verdict" text,
	"mobile_issues" jsonb,
	"rich_results_verdict" text,
	"rich_results_items" jsonb,
	"last_error" text,
	"last_checked_at" timestamp,
	"indexnow_submitted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "crawl_status_urls_project_id_url_unique" UNIQUE("project_id","url")
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "sitemap_url" text;--> statement-breakpoint
ALTER TABLE "crawl_status_runs" ADD CONSTRAINT "crawl_status_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crawl_status_urls" ADD CONSTRAINT "crawl_status_urls_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE crawl_status_urls ENABLE ROW LEVEL SECURITY;
ALTER TABLE crawl_status_urls FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON crawl_status_urls
  USING (
    project_id IN (
      SELECT id FROM projects WHERE organization_id IN (
        SELECT organization_id FROM organization_members
        WHERE user_id = current_setting('app.current_user_id', true)
      )
    )
  );
--> statement-breakpoint
ALTER TABLE crawl_status_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE crawl_status_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON crawl_status_runs
  USING (
    project_id IN (
      SELECT id FROM projects WHERE organization_id IN (
        SELECT organization_id FROM organization_members
        WHERE user_id = current_setting('app.current_user_id', true)
      )
    )
  );
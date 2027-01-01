CREATE TABLE `indexnow_receipts` (
	`owner` text NOT NULL,
	`site` text NOT NULL,
	`path` text NOT NULL,
	`stamp` integer NOT NULL,
	`at` integer NOT NULL,
	`lang` text NOT NULL,
	`state` text NOT NULL,
	`code` integer,
	`attempt` integer DEFAULT 1 NOT NULL,
	`retry` integer DEFAULT 0 NOT NULL,
	`due` integer DEFAULT 0 NOT NULL,
	`lease` integer DEFAULT 0 NOT NULL,
	`checks` text DEFAULT '{}' NOT NULL,
	`evidence` text DEFAULT '' NOT NULL,
	`crawled` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`owner`, `site`, `at`, `path`)
);
--> statement-breakpoint
CREATE INDEX `inow_due` ON `indexnow_receipts` (`owner`,`due`);--> statement-breakpoint
CREATE INDEX `inow_path` ON `indexnow_receipts` (`owner`,`site`,`path`,`stamp`);--> statement-breakpoint
CREATE INDEX `inow_retention` ON `indexnow_receipts` (`owner`,`at`);
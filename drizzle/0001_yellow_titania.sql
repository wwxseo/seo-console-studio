CREATE TABLE `search_days` (
	`owner` text NOT NULL,
	`site` text NOT NULL,
	`dataset` text NOT NULL,
	`channel` text NOT NULL,
	`day` text NOT NULL,
	`source` text NOT NULL,
	`clicks` integer,
	`impressions` integer,
	`position` real,
	`extra` text NOT NULL,
	`collected` integer NOT NULL,
	PRIMARY KEY(`owner`, `site`, `dataset`, `channel`, `day`)
);
--> statement-breakpoint
CREATE TABLE `search_runs` (
	`owner` text NOT NULL,
	`site` text NOT NULL,
	`started` integer NOT NULL,
	`id` text NOT NULL,
	`dataset` text NOT NULL,
	`channel` text NOT NULL,
	`start` text NOT NULL,
	`end` text NOT NULL,
	`source` text NOT NULL,
	`state` text NOT NULL,
	`row_count` integer NOT NULL,
	`detail` text NOT NULL,
	`finished` integer NOT NULL,
	PRIMARY KEY(`owner`, `site`, `started`, `id`)
);
--> statement-breakpoint
CREATE TABLE `search_windows` (
	`owner` text NOT NULL,
	`site` text NOT NULL,
	`dataset` text NOT NULL,
	`channel` text NOT NULL,
	`start` text NOT NULL,
	`end` text NOT NULL,
	`part` integer NOT NULL,
	`parts` integer NOT NULL,
	`source` text NOT NULL,
	`collected` integer NOT NULL,
	`row_count` integer NOT NULL,
	`clipped` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`owner`, `site`, `dataset`, `channel`, `start`, `end`, `part`)
);

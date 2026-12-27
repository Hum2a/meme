import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

/**
 * Cloudflare D1 schema skeleton (PRJ-4293, PRJ-4294, PRJ-4318..PRJ-4322).
 * Migrations will be generated via drizzle-kit when D1 is provisioned.
 */

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").unique(),
  username: text("username").unique(),
  role: text("role").notNull().default("registered"), // guest | registered | curator | admin | owner | agent
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const apiKeys = sqliteTable("api_keys", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopesJson: text("scopes_json").notNull().default("[]"),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const templates = sqliteTable("templates", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  license: text("license").notNull(), // original | cc0 | licensed
  source: text("source").notNull(),
  assetKey: text("asset_key"),
  defaultLayersJson: text("default_layers_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const memes = sqliteTable("memes", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  templateId: text("template_id").notNull().references(() => templates.id),
  ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  documentJson: text("document_json").notNull(),
  captionMode: text("caption_mode").notNull().default("short"),
  captionText: text("caption_text"),
  visibility: text("visibility").notNull().default("unlisted"), // private | unlisted | public
  createdBy: text("created_by").notNull().default("human"), // human | agent
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

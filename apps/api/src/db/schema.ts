import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

/**
 * Cloudflare D1 schema (PRJ-4293, PRJ-4294, PRJ-4318..PRJ-4322).
 * Auth tables follow Better Auth conventions supporting email/password,
 * magic link, and OAuth (GitHub, Google; Discord later).
 */

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  name: text("name"),
  username: text("username").unique(),
  role: text("role").notNull().default("registered"), // guest | registered | curator | admin | owner | agent
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  providerId: text("provider_id").notNull(), // credential | github | google | discord
  accountId: text("account_id").notNull(),
  passwordHash: text("password_hash"),
  accessTokenEnc: text("access_token_enc"),
  refreshTokenEnc: text("refresh_token_enc"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const verifications = sqliteTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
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

export const aiUsageLedger = sqliteTable("ai_usage_ledger", {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  kind: text("kind").notNull(),
  provider: text("provider").notNull(),
  estimatedCostUsd: real("estimated_cost_usd").notNull().default(0),
  approvedBy: text("approved_by"),
  status: text("status").notNull().default("quoted"), // quoted | approved | executed | blocked
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const igQueueItems = sqliteTable("ig_queue_items", {
  id: text("id").primaryKey(),
  memeId: text("meme_id").notNull().references(() => memes.id, { onDelete: "cascade" }),
  accountHandle: text("account_handle").notNull().default("@unsolicited.lore.drops"),
  caption: text("caption").notNull(),
  altText: text("alt_text").notNull().default(""),
  status: text("status").notNull().default("draft"), // draft | approved | scheduled | published | rejected
  scheduledFor: integer("scheduled_for", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

import { integer, sqliteTable, text, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const voiceExamples = sqliteTable("voice_examples", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  text: text("text").notNull(),
  createdAt: integer("created_at").notNull(),
}, t => [uniqueIndex("voice_examples_user_text").on(t.userId,t.text)]);

export const accounts = sqliteTable("accounts", {
  userId: text("user_id").primaryKey(),
  dayKey: text("day_key").notNull().default(""),
  freeUsed: integer("free_used").notNull().default(0),
  credits: integer("credits").notNull().default(0),
  temporaryCredits: integer("temporary_credits").notNull().default(0),
  activeJob: text("active_job"),
  activeSource: text("active_source"),
  activeSince: integer("active_since"),
});

export const conversations = sqliteTable("conversations", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  title: text("title").notNull(),
  source: text("source").notNull(),
  rawSource: text("raw_source").notNull().default(""),
  personId: text("person_id"),
  threadId: text("thread_id"),
  purpose: text("purpose").notNull().default(""),
  mustInclude: text("must_include").notNull().default(""),
  checkedText: text("checked_text").notNull().default(""),
  checksJson: text("checks_json").notNull().default("[]"),
  relationship: text("relationship").notNull().default(""),
  repliesJson: text("replies_json").notNull(),
  selectedIndex: integer("selected_index"),
  feeling: text("feeling").notNull().default(""),
  tone: text("tone").notNull().default(""),
  finalText: text("final_text").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (t) => [index("conversations_user_updated").on(t.userId, t.updatedAt)]);

export const people = sqliteTable("people", {
  id: text("id").primaryKey(), userId: text("user_id").notNull(),
  name: text("name").notNull(), relationship: text("relationship").notNull().default(""),
  notes: text("notes").notNull().default(""), myTone: text("my_tone").notNull().default(""),
  createdAt: integer("created_at").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [index("people_user_updated").on(t.userId, t.updatedAt)]);

export const jobs = sqliteTable("jobs", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  conversationId: text("conversation_id"),
  kind: text("kind").notNull(),
  inputHash: text("input_hash").notNull(),
  status: text("status").notNull().default("pending"),
  responseJson: text("response_json"),
  createdAt: integer("created_at").notNull(),
}, (t) => [index("jobs_user_conversation").on(t.userId, t.conversationId)]);

export const orders = sqliteTable("orders", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  amount: integer("amount").notNull(),
  credits: integer("credits").notNull(),
  status: text("status").notNull().default("pending"),
  paymentKey: text("payment_key").unique(),
  createdAt: integer("created_at").notNull(),
  paidAt: integer("paid_at"),
});

export const temporaryTickets = sqliteTable("temporary_tickets", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  packId: text("pack_id").notNull(),
  credits: integer("credits").notNull(),
  previewAmount: integer("preview_amount").notNull(),
  createdAt: integer("created_at").notNull(),
}, t => [index("temporary_tickets_user_created").on(t.userId, t.createdAt)]);

export const styleAnalyses = sqliteTable("style_analyses", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  source: text("source").notNull(),
  rawSource: text("raw_source").notNull().default(""),
  target: text("target").notNull(),
  relationship: text("relationship").notNull().default(""),
  reportJson: text("report_json").notNull(),
  createdAt: integer("created_at").notNull(),
}, t => [index("style_analyses_user_created").on(t.userId, t.createdAt)]);

export const textRevisions = sqliteTable("text_revisions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  original: text("original").notNull(),
  feeling: text("feeling").notNull().default(""),
  tone: text("tone").notNull().default(""),
  resultText: text("result_text").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, t => [index("text_revisions_user_created").on(t.userId, t.createdAt)]);

export const judgeAnalyses = sqliteTable("judge_analyses", {
  id: text("id").primaryKey(), userId: text("user_id").notNull(),
  source: text("source").notNull(), rawSource: text("raw_source").notNull().default(""),
  relationship: text("relationship").notNull().default(""), reportJson: text("report_json").notNull(),
  createdAt: integer("created_at").notNull(),
}, t => [index("judge_analyses_user_created").on(t.userId, t.createdAt)]);

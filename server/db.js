import Database from 'better-sqlite3'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { migrateMembersToSlots } from './migrations.js'

// Where the Railway volume is mounted; a local folder when running the server by hand
const DATA_DIR = process.env.DATA_DIR ?? './data'
const here = dirname(fileURLToPath(import.meta.url))

// The volume is empty on the first deploy
mkdirSync(DATA_DIR, { recursive: true })

export const db = new Database(join(DATA_DIR, 'spending-planner.db'))

// WAL keeps reads working while a write is in flight, foreign keys are off by default in SQLite
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

const schema = readFileSync(join(here, 'schema.sql'), 'utf8')

// A database from the first schema is rebuilt before schema.sql, which would fail on its old columns
migrateMembersToSlots(db, schema)

// Creating the tables is idempotent, so it runs on every boot
db.exec(schema)

/**
 * Brings a table created by an older schema up to date: SQLite has no "add column if not exists"
 * @param {string} table
 * @param {string} column
 * @param {string} definition
 * @returns {boolean} whether the column was just added
 */
function addColumnIfMissing(table, column, definition) {
  const columns = db.pragma(`table_info(${table})`)

  if (columns.some((candidate) => candidate.name === column)) {
    return false
  }

  db.exec(`alter table ${table} add column ${column} ${definition}`)
  return true
}

addColumnIfMissing('plan_lines', 'auto_book', 'integer not null default 0 check (auto_book in (0, 1))')
addColumnIfMissing('users', 'show_savings', 'integer not null default 1 check (show_savings in (0, 1))')
addColumnIfMissing('users', 'show_taxes', 'integer not null default 1 check (show_taxes in (0, 1))')
addColumnIfMissing('users', 'tutorial_done', 'integer not null default 1 check (tutorial_done in (0, 1))')
addColumnIfMissing('users', 'main_currency', "text not null default 'CHF'")
addColumnIfMissing('expenses', 'settlement_id', 'text references settlements (id) on delete set null')

// The annual budget came after the monthly one: every group and line saved before it stays monthly
const PERIOD_COLUMN = "text not null default 'monthly' check (period in ('monthly', 'yearly'))"

addColumnIfMissing('plan_groups', 'period', PERIOD_COLUMN)
addColumnIfMissing('plan_lines', 'period', PERIOD_COLUMN)

// Each place inherits the timing its plan used to set for everyone
if (addColumnIfMissing('plan_slots', 'tax_timing', "text not null default 'monthly' check (tax_timing in ('monthly', 'yearly'))")) {
  db.exec('update plan_slots set tax_timing = (select tax_timing from plans where plans.id = plan_slots.plan_id)')
}

// Existing plans start their settlements from zero: older common expenses are left out
if (addColumnIfMissing('plans', 'settlements_since', "text not null default ''")) {
  db.prepare('update plans set settlements_since = ?').run(new Date().toISOString())
}

// Created here rather than in schema.sql, the column not existing yet on older databases when it runs
db.exec('create index if not exists expenses_settlement_idx on expenses (settlement_id)')

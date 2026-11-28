import { applyMigrations } from './schema.mjs';
applyMigrations();
console.log('Migración local SQLite v0.5 aplicada (PRAGMA user_version=6, paridad Supabase, sin eliminar datos previos). NO APTA PARA DATOS REALES.');

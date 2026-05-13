const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, 'outfit_oracle.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error("Database connection error: ", err.message);
    } else {
        console.log("Connected to the SQLite database.");
    }
});

db.serialize(() => {
    // 1. Create Users Table
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT,
        email TEXT UNIQUE,
        password TEXT,
        role TEXT DEFAULT 'user'
    )`);

    // 2. Create Outfits Table
    db.run(`CREATE TABLE IF NOT EXISTS outfits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        image_url TEXT,
        mood TEXT,
        occasion TEXT,
        gender TEXT CHECK(gender IN ('male', 'female')), 
        weather TEXT,
        price REAL DEFAULT 0.0
    )`);

    // 3. Saved Outfits Table
    db.run(`CREATE TABLE IF NOT EXISTS saved_outfits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        outfit_id INTEGER,
        status TEXT DEFAULT 'saved',
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (outfit_id) REFERENCES outfits(id)
    )`);

    // 4. Bought Outfits Table
    db.run(`CREATE TABLE IF NOT EXISTS bought_outfits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        outfit_id INTEGER,
        size TEXT,
        address TEXT,
        phone TEXT,
        email TEXT,
        card_number TEXT,
        price REAL,
        purchase_date DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (outfit_id) REFERENCES outfits(id)
    )`);

    // --- MIGRATION CHECKS ---

    // Ensure 'outfits' table has the price column
    db.all("PRAGMA table_info(outfits)", (err, columns) => {
        if (columns && !columns.some(col => col.name === 'price')) {
            db.run("ALTER TABLE outfits ADD COLUMN price REAL DEFAULT 0.0");
            console.log("Migration: Added price column to outfits table.");
        }
    });

    // NEW MIGRATION: Ensure 'bought_outfits' table has the price column
    db.all("PRAGMA table_info(bought_outfits)", (err, columns) => {
        if (columns && !columns.some(col => col.name === 'price')) {
            db.run("ALTER TABLE bought_outfits ADD COLUMN price REAL");
            console.log("Migration: Added price column to bought_outfits table.");
        }
    });

    console.log("Tables initialized successfully.");
});

module.exports = db;
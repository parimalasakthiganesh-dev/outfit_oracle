const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const session = require('express-session'); 
const db = require('./database'); 
const app = express();

// --- 1. SETTINGS & MIDDLEWARE ---
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(express.static(path.join(__dirname, 'public'))); 
app.use(express.urlencoded({ extended: true }));
app.use(express.json()); 

app.use(session({
    secret: 'outfit_oracle_secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 } // 24 hours
}));

// --- 2. UPLOAD CONFIGURATION ---
const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => { cb(null, uploadDir); },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

const WEATHER_API_KEY = '78fcc79d3ff5ec5f5b0044f4ca2a9c2e';

// --- 3. AUTH MIDDLEWARE ---
const isAdmin = (req, res, next) => {
    if (req.session.role === 'admin') return next();
    res.redirect('/login');
};

const isUser = (req, res, next) => {
    if (req.session.userId) return next();
    res.redirect('/login');
};

// --- 4. ROUTES ---

app.get('/', (req, res) => res.redirect('/login'));

app.get('/wardrobe', isUser, (req, res) => {
    res.redirect('/weather-home');
});

app.get('/signup', (req, res) => res.render('signup'));
app.get('/admin-signup', (req, res) => res.render('admin_signup'));

app.post('/signup', (req, res) => {
    const { username, email, password, adminCode } = req.body;
    let role = (adminCode === "VARSHINI2026") ? 'admin' : 'user';
    const sql = `INSERT INTO users (username, email, password, role) VALUES (?, ?, ?, ?)`;
    db.run(sql, [username, email, password, role], (err) => {
        if (err) return res.status(500).send("Error: Email already exists.");
        res.redirect('/login');
    });
});

app.get('/login', (req, res) => res.render('login'));

app.post('/login', (req, res) => {
    const { email, password } = req.body;
    const sql = `SELECT * FROM users WHERE email = ? AND password = ?`;
    db.get(sql, [email, password], (err, row) => {
        if (err || !row) return res.send("Invalid email or password.");
        req.session.userId = row.id;
        req.session.username = row.username;
        req.session.userEmail = row.email;
        req.session.role = row.role; 
        if (row.role === 'admin') res.redirect('/admin-upload');
        else res.redirect('/weather-home');
    });
});

// --- 5. ADMIN MANAGEMENT ---
app.get('/admin-upload', isAdmin, (req, res) => res.render('admin_upload'));

app.get('/admin-manage', isAdmin, (req, res) => {
    db.all("SELECT * FROM outfits ORDER BY id DESC", [], (err, rows) => {
        if (err) return res.status(500).send("Database error.");
        res.render('admin_manage', { outfits: rows || [] });
    });
});

app.post('/admin/upload', upload.single('outfitImage'), isAdmin, (req, res) => {
    if (!req.file) return res.send("Please select an image.");
    const { mood, occasion, gender, weather, price } = req.body; 
    const imageUrl = '/uploads/' + req.file.filename;
    const sql = `INSERT INTO outfits (image_url, mood, occasion, gender, weather, price) VALUES (?, ?, ?, ?, ?, ?)`;
    db.run(sql, [imageUrl, mood, occasion, gender, weather, price], (err) => {
        if (err) return res.send("Database error.");
        res.redirect('/admin-manage');
    });
});
// Route for Admins to view all user orders
app.get('/admin-orders', isAdmin, (req, res) => {
    const sql = `
        SELECT users.username, outfits.image_url, outfits.occasion, bought_outfits.* FROM bought_outfits
        JOIN users ON bought_outfits.user_id = users.id
        JOIN outfits ON bought_outfits.outfit_id = outfits.id
        ORDER BY bought_outfits.id DESC`;
        
    db.all(sql, [], (err, rows) => {
        if (err) {
            console.error("Error fetching orders:", err);
            return res.status(500).send("Error fetching orders from database.");
        }
        res.render('admin_orders', { orders: rows || [] });
    });
});

// --- 6. USER FEATURES ---
app.get('/weather-home', isUser, (req, res) => res.render('weather_home'));

app.post('/get-recommendation', isUser, async (req, res) => {
    const { city, mood, occasion, gender } = req.body; 
    try {
        const weatherUrl = `https://api.openweathermap.org/data/2.5/weather?q=${city}&units=metric&appid=${WEATHER_API_KEY}`;
        const response = await axios.get(weatherUrl);
        const temp = Math.round(response.data.main.temp);
        const mainWeather = response.data.weather[0].main;

        let category = 'pleasant';
        if (['Rain', 'Drizzle', 'Thunderstorm'].includes(mainWeather)) category = 'rainy';
        else if (temp > 25) category = 'hot';
        else if (temp < 18) category = 'cold';

        const sql = `SELECT * FROM outfits WHERE weather = ? AND mood = ? AND occasion = ? AND gender = ?`;
        db.all(sql, [category, mood, occasion, gender], (err, rows) => {
            if (err) return res.status(500).send("Database query error.");
            res.render('recommendations', { 
                outfits: rows, temp, city, category, gender, occasion 
            });
        });
    } catch (error) {
        res.send("Error: City not found.");
    }
});

// ADDED: Logic to handle saving an outfit
app.post('/save-outfit', isUser, (req, res) => {
    const { outfitId } = req.body;
    const sql = `INSERT INTO saved_outfits (user_id, outfit_id) VALUES (?, ?)`;
    db.run(sql, [req.session.userId, outfitId], (err) => {
        if (err) return res.status(500).send("Could not save outfit.");
        res.redirect('/profile');
    });
});

// CHECKOUT & PROFILE
app.get('/checkout/:id', isUser, (req, res) => {
    const outfitId = req.params.id;
    db.get("SELECT * FROM outfits WHERE id = ?", [outfitId], (err, row) => {
        if (err || !row) return res.status(404).send("Outfit not found.");
        res.render('checkout', { 
            outfit: row, 
            userEmail: req.session.userEmail || '' 
        });
    });
});
// HANDLES THE FINAL PURCHASE SUBMISSION
app.post('/confirm-purchase', isUser, (req, res) => {
    const { outfitId, size, address, phone, email, card_number } = req.body; 
    
    // Fetch price from outfits table to ensure accuracy
    db.get("SELECT price FROM outfits WHERE id = ?", [outfitId], (err, row) => {
        if (err || !row) return res.status(500).send("Item not found in database.");
        
        const finalPrice = row.price;
        const sql = `INSERT INTO bought_outfits (user_id, outfit_id, size, address, phone, email, card_number, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
        
        db.run(sql, [req.session.userId, outfitId, size, address, phone, email, card_number, finalPrice], (err) => {
            if (err) return res.status(500).send("Purchase failed. Check database connection.");
            
            // Redirect to profile to show the newly 'bought' item
            res.redirect('/profile');
        });
    });
});

// MODIFIED: Added savedSql to fetch saved outfits for the profile screen
app.get('/profile', isUser, (req, res) => {
    const savedSql = `SELECT outfits.* FROM outfits JOIN saved_outfits ON outfits.id = saved_outfits.outfit_id WHERE saved_outfits.user_id = ?`;
    const boughtSql = `SELECT outfits.*, bought_outfits.size, bought_outfits.price as paid_price FROM outfits JOIN bought_outfits ON outfits.id = bought_outfits.outfit_id WHERE bought_outfits.user_id = ?`;
    
    db.all(savedSql, [req.session.userId], (err, savedRows) => {
        db.all(boughtSql, [req.session.userId], (err, boughtRows) => {
            res.render('profile', { 
                saved: savedRows || [], 
                bought: boughtRows || [], 
                username: req.session.username 
            });
        });
    });
});

app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/login');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`--- Outfit Oracle Server Active on Port ${PORT} ---`);
});
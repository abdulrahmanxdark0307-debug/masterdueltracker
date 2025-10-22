const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const cors = require('cors');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// إنشاء مجلد uploads إذا لم يكن موجوداً
if (!fs.existsSync('/tmp/uploads')) {
  fs.mkdirSync('/tmp/uploads', { recursive: true });
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));
app.use('/uploads', express.static('/tmp/uploads'));

// الاتصال بـ MongoDB
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://dark_ygo:Abdo@2007@cluster0.dr38xes.mongodb.net/duelist_tracker?retryWrites=true&w=majority&appName=Cluster0';

mongoose.connect(MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => {
  console.log('Connected to MongoDB');
}).catch(err => {
  console.error('MongoDB connection error:', err);
});

// النماذج (Schemas) - نفس المخططات السابقة
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, default: 'user' },
  createdAt: { type: Date, default: Date.now }
});

const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  matches: [{
    deck: String,
    opp: String,
    result: String,
    turn: String,
    pointsBefore: Number,
    pointsAfter: Number,
    customPointsAfter: Number,
    createdAt: { type: Date, default: Date.now }
  }],
  decks: [String],
  pointsStart: Number,
  defaultDeck: String,
  peakPoints: Number
});

const deckListSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true },
  image: String,
  description: String,
  createdAt: { type: Date, default: Date.now },
  stats: {
    matches: Number,
    wins: Number,
    overallWR: String,
    wrGoing1st: String,
    wrGoing2nd: String
  }
});

const tierListItemSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true },
  description: String,
  imageUrl: { type: String, required: true },
  likes: { type: Number, default: 0 },
  dislikes: { type: Number, default: 0 },
  userVotes: {
    type: Map,
    of: String,
    default: {}
  },
  createdAt: { type: Date, default: Date.now }
});

// النماذج (Models)
const User = mongoose.model('User', userSchema);
const Session = mongoose.model('Session', sessionSchema);
const DeckList = mongoose.model('DeckList', deckListSchema);
const TierListItem = mongoose.model('TierListItem', tierListItemSchema);

// Middleware للمصادقة
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key', (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid token' });
    }
    req.user = user;
    next();
  });
};

// مسارات المصادقة - نفس المسارات السابقة
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    const existingUser = await User.findOne({ username });
    if (existingUser) {
      return res.status(400).json({ error: 'Username already exists' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = new User({ username, password: hashedPassword });
    await user.save();
    
    const token = jwt.sign(
      { id: user._id, username: user.username, role: user.role },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '24h' }
    );
    
    res.json({ 
      token, 
      user: { id: user._id, username: user.username, role: user.role } 
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }
    
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }
    
    const token = jwt.sign(
      { id: user._id, username: user.username, role: user.role },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '24h' }
    );
    
    res.json({ 
      token, 
      user: { id: user._id, username: user.username, role: user.role } 
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json({ user: { id: user._id, username: user.username, role: user.role } });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// مسارات الجلسات
app.get('/api/sessions/user/:userId', authenticateToken, async (req, res) => {
  try {
    const sessions = await Session.find({ userId: req.params.userId });
    res.json(sessions);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/sessions', authenticateToken, async (req, res) => {
  try {
    const session = new Session(req.body);
    await session.save();
    res.json(session);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.put('/api/sessions/:id', authenticateToken, async (req, res) => {
  try {
    const session = await Session.findByIdAndUpdate(
      req.params.id, 
      req.body, 
      { new: true }
    );
    res.json(session);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.delete('/api/sessions/:id', authenticateToken, async (req, res) => {
  try {
    await Session.findByIdAndDelete(req.params.id);
    res.json({ message: 'Session deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// مسارات اللاعبين
app.get('/api/players', async (req, res) => {
  try {
    const users = await User.find({}, 'username');
    
    const playersWithStats = await Promise.all(users.map(async (user) => {
      const sessions = await Session.find({ userId: user._id });
      
      let ratedPoints = 1500;
      let dcPoints = 0;
      let ratedMatches = 0;
      let dcMatches = 0;
      let wins = 0;
      
      sessions.forEach(session => {
        session.matches.forEach(match => {
          if (session.pointsStart === 1500) {
            ratedMatches++;
            ratedPoints = match.pointsAfter;
          } else {
            dcMatches++;
            dcPoints = match.pointsAfter;
          }
          
          if (match.result === 'Win') wins++;
        });
      });
      
      return {
        id: user._id,
        username: user.username,
        ratedPoints,
        dcPoints,
        ratedMatches,
        dcMatches,
        wins
      };
    }));
    
    res.json(playersWithStats);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/players/:id/stats', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'Player not found' });
    }
    
    const sessions = await Session.find({ userId: user._id });
    const deckLists = await DeckList.find({ userId: user._id });
    
    const allMatches = sessions.flatMap(session => session.matches);
    const recentMatches = allMatches
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 20);
    
    res.json({
      username: user.username,
      deckLists,
      recentMatches,
      totalMatches: allMatches.length,
      totalWins: allMatches.filter(m => m.result === 'Win').length
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// إعداد multer للتخزين المؤقت
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, '/tmp/uploads/');
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  }
});

const upload = multer({ storage });

// مسارات Tier List
app.get('/api/tierlist', async (req, res) => {
  try {
    const items = await TierListItem.find()
      .populate('userId', 'username')
      .sort({ createdAt: -1 });
    
    res.json(items);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/tierlist', authenticateToken, upload.single('image'), async (req, res) => {
  try {
    const { title, description } = req.body;
    
    if (!req.file) {
      return res.status(400).json({ error: 'Image is required' });
    }
    
    const item = new TierListItem({
      userId: req.user.id,
      title,
      description,
      imageUrl: `/uploads/${req.file.filename}`
    });
    
    await item.save();
    res.json(item);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/tierlist/:id/vote', authenticateToken, async (req, res) => {
  try {
    const { voteType } = req.body;
    const item = await TierListItem.findById(req.params.id);
    
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    
    const previousVote = item.userVotes.get(req.user.id.toString());
    
    if (previousVote === voteType) {
      if (voteType === 'like') {
        item.likes--;
      } else {
        item.dislikes--;
      }
      item.userVotes.delete(req.user.id.toString());
    } else {
      if (previousVote === 'like') {
        item.likes--;
      } else if (previousVote === 'dislike') {
        item.dislikes--;
      }
      
      if (voteType === 'like') {
        item.likes++;
      } else {
        item.dislikes++;
      }
      
      item.userVotes.set(req.user.id.toString(), voteType);
    }
    
    await item.save();
    res.json(item);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// مسار رئيسي لتقديم التطبيق
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// تشغيل الخادم
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;
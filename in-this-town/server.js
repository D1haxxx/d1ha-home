import "dotenv/config";
import express from "express";
import session from "express-session";
import { google } from "googleapis";
import {YOUTUBE_SCOPES, channelAnalytics, reportingRange, youtubeError} from "./youtube-analytics.js";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import { openDatabase } from "./database.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import multer from "multer";
import { createReadStream } from "node:fs";
import { promises as fsPromises } from "node:fs";
import fsSync from "node:fs";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(__dirname, "data");
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "20mb" }));
fsSync.mkdirSync(path.join(dataDir), { recursive: true });
if (
  process.env.NODE_ENV === "production" &&
  (!process.env.SESSION_SECRET ||
    !process.env.AUTH_SECRET ||
    !process.env.SETUP_KEY)
)
  throw new Error(
    "Set SESSION_SECRET, AUTH_SECRET, and SETUP_KEY before production startup.",
  );
const db = await openDatabase(dataDir);
await db.exec(
  `CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', score INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS submissions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, approved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id)); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS scheduled_videos(id INTEGER PRIMARY KEY,video_id TEXT NOT NULL,title TEXT NOT NULL,publish_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'scheduled',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`,
);
const TOKEN_SECRET =
  process.env.AUTH_SECRET ||
  process.env.SESSION_SECRET ||
  "change-this-before-deploy";
app.use(
  session({
    secret: process.env.SESSION_SECRET || "change-this-before-deploy",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 14 * 864e5,
    },
  }),
);
const upload = multer({
  dest: path.join(dataDir, "uploads"),
  limits: { fileSize: 1024 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, file.mimetype === "video/mp4"),
});
const tokenFor = (u) =>
  jwt.sign({ id: u.id, username: u.username, role: u.role }, TOKEN_SECRET, {
    expiresIn: "7d",
  });
function auth(req, res, next) {
  const h = req.headers.authorization || "";
  try {
    req.user = jwt.verify(
      h.startsWith("Bearer ") ? h.slice(7) : "",
      TOKEN_SECRET,
    );
    next();
  } catch {
    return res.status(401).json({ error: "Sign in required" });
  }
}
function admin(req, res, next) {
  if (req.user?.role !== "admin")
    return res.status(403).json({ error: "Admin access required" });
  next();
}
app.get("/api/setup/status", async (req, res) =>
  res.json({
    needsSetup:
      (
        await db.get(
          "SELECT CAST(COUNT(*) AS INTEGER) n FROM users WHERE role='admin'",
          [],
        )
      ).n === 0,
    setupKeyRequired: process.env.NODE_ENV === "production",
  }),
);
app.post("/api/setup/admin", async (req, res) => {
  if (
    (
      await db.get(
        "SELECT CAST(COUNT(*) AS INTEGER) n FROM users WHERE role='admin'",
        [],
      )
    ).n
  )
    return res.status(409).json({ error: "Admin setup is already complete" });
  if (
    process.env.NODE_ENV === "production" &&
    (!process.env.SETUP_KEY || req.body.setupKey !== process.env.SETUP_KEY)
  )
    return res.status(403).json({
      error:
        "Invalid setup key. Set SETUP_KEY in the server environment and enter that key here.",
    });
  const username = String(req.body.username || "")
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(username))
    return res
      .status(400)
      .json({ error: "Username must be 3–24 letters, numbers or underscores" });
  const password = String(req.body.password || "");
  if (password.length < 12)
    return res
      .status(400)
      .json({ error: "Choose a password with at least 12 characters" });
  const hash = await bcrypt.hash(password, 12);
  try {
    const info = await db.run(
      "INSERT INTO users(username,display_name,password_hash,role) VALUES(?,?,?,?)",
      [
        username,
        String(req.body.displayName || "In This Town Official").slice(0, 60),
        hash,
        "admin",
      ],
    );
    const u = await db.get(
      "SELECT id,username,display_name,role FROM users WHERE id=?",
      [info.lastInsertRowid],
    );
    res
      .status(201)
      .json({ user: u, token: tokenFor(u), message: "Admin account created." });
  } catch (e) {
    if (String(e).includes("UNIQUE"))
      return res.status(409).json({ error: "That username is already taken" });
    throw e;
  }
});
app.post("/api/auth/login", async (req, res) => {
  const u = await db.get("SELECT * FROM users WHERE username=?", [
    String(req.body.username || "")
      .trim()
      .toLowerCase(),
  ]);
  if (
    !u ||
    !(await bcrypt.compare(String(req.body.password || ""), u.password_hash))
  )
    return res.status(401).json({ error: "Username or password is incorrect" });
  res.json({
    user: {
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      role: u.role,
      score: u.score,
    },
    token: tokenFor(u),
  });
});
app.get("/api/auth/me", auth, async (req, res) => {
  const u = await db.get(
    "SELECT id,username,display_name,role,score FROM users WHERE id=?",
    [req.user.id],
  );
  res.json({ user: u });
});
app.post("/api/admin/users", auth, admin, async (req, res) => {
  const username = String(req.body.username || "")
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(username))
    return res
      .status(400)
      .json({ error: "Username must be 3–24 letters, numbers or underscores" });
  const password = crypto.randomBytes(10).toString("base64url");
  try {
    const hash = await bcrypt.hash(password, 12);
    const info = await db.run(
      "INSERT INTO users(username,display_name,password_hash,role) VALUES(?,?,?,?)",
      [
        username,
        String(req.body.displayName || username).slice(0, 60),
        hash,
        req.body.role === "admin" ? "admin" : "member",
      ],
    );
    res.status(201).json({
      user: await db.get(
        "SELECT id,username,display_name,role FROM users WHERE id=?",
        [info.lastInsertRowid],
      ),
      temporaryPassword: password,
      message: "Share this temporary password securely; it is shown only once.",
    });
  } catch (e) {
    if (String(e).includes("UNIQUE"))
      return res.status(409).json({ error: "That username is already taken" });
    throw e;
  }
});
app.post("/api/auth/password", auth, async (req, res) => {
  const current = String(req.body.currentPassword || ""),
    next = String(req.body.newPassword || "");
  if (next.length < 12)
    return res
      .status(400)
      .json({ error: "New password must be at least 12 characters" });
  const u = await db.get("SELECT password_hash FROM users WHERE id=?", [
    req.user.id,
  ]);
  if (!u || !(await bcrypt.compare(current, u.password_hash)))
    return res.status(403).json({ error: "Current password is incorrect" });
  await db.run("UPDATE users SET password_hash=? WHERE id=?", [
    await bcrypt.hash(next, 12),
    req.user.id,
  ]);
  res.json({ ok: true });
});
app.get("/api/admin/users", auth, admin, async (req, res) =>
  res.json(
    await db.all(
      "SELECT id,username,display_name,role,score,created_at FROM users ORDER BY created_at DESC",
      [],
    ),
  ),
);
app.get("/api/leaderboard", async (req, res) =>
  res.json(
    await db.all(
      `SELECT u.username,u.display_name,u.score,COUNT(s.id) videos,COALESCE(SUM(s.views),0) views,COALESCE(SUM(s.likes),0) likes FROM users u LEFT JOIN submissions s ON s.user_id=u.id AND s.approved=1 GROUP BY u.id ORDER BY u.score DESC,views DESC LIMIT 100`,
      [],
    ),
  ),
);
app.post("/api/leaderboard/submissions", auth, async (req, res) => {
  const title = String(req.body.title || "")
    .trim()
    .slice(0, 120);
  if (!title) return res.status(400).json({ error: "Video title required" });
  const info = await db.run(
    "INSERT INTO submissions(user_id,title,views,likes,approved) VALUES(?,?,?,?,0)",
    [req.user.id, title, 0, 0],
  );
  res.status(201).json({
    id: info.lastInsertRowid,
    title,
    status: "pending review",
    points: 0,
  });
});
app.get("/api/admin/submissions", auth, admin, async (req, res) =>
  res.json(
    await db.all(
      "SELECT s.*,u.username FROM submissions s JOIN users u ON u.id=s.user_id ORDER BY s.created_at DESC",
      [],
    ),
  ),
);
app.patch(
  "/api/admin/submissions/:id/approve",
  auth,
  admin,
  async (req, res) => {
    await db.run("UPDATE submissions SET approved=1 WHERE id=?", [
      req.params.id,
    ]);
    await db.run(
      "UPDATE users SET score=score+? WHERE id=(SELECT user_id FROM submissions WHERE id=?)",
      [10, req.params.id],
    );
    res.json({ approved: true, pointsAwarded: 10 });
  },
);
const oauth = () =>
  new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI ||
      "http://localhost:3001/api/youtube/callback",
  );
const getTokens = async () => {
  try {
    return JSON.parse(
      (
        await db.get("SELECT value FROM settings WHERE key=?", [
          "youtube_tokens",
        ])
      )?.value || "null",
    );
  } catch {
    return null;
  }
};
const setTokens = async (t) =>
  await db.run(
    "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["youtube_tokens", JSON.stringify(t)],
  );
app.get('/api/health',async(req,res)=>{try{await db.get('SELECT 1 AS ok');res.json({ok:true,claude:!!process.env.ANTHROPIC_API_KEY,chatgpt:!!process.env.OPENAI_API_KEY,youtubeConfigured:!!(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET),youtubeConnected:!!(await getTokens())});}catch{res.status(503).json({ok:false,error:'Database unavailable'});}});
const queueFile = path.join(dataDir, "videos.json");
async function readQueue() {
  try {
    return JSON.parse(await fs.readFile(queueFile, "utf8"));
  } catch {
    return [];
  }
}
app.get("/api/videos", auth, admin, async (req, res) =>
  res.json(await readQueue()),
);
app.post("/api/videos", auth, admin, async (req, res) => {
  const rows = await readQueue();
  const row = {
    id: Date.now(),
    createdAt: new Date().toISOString(),
    status: "Idea",
    ...req.body,
  };
  const next = [row, ...rows];
  await fs.mkdir(path.dirname(queueFile), { recursive: true });
  await fs.writeFile(queueFile, JSON.stringify(next, null, 2));
  res.status(201).json(row);
});
app.patch("/api/videos/:id", auth, admin, async (req, res) => {
  const rows = await readQueue();
  const next = rows.map((v) =>
    String(v.id) === req.params.id
      ? { ...v, ...req.body, updatedAt: new Date().toISOString() }
      : v,
  );
  await fs.mkdir(path.dirname(queueFile), { recursive: true });
  await fs.writeFile(queueFile, JSON.stringify(next, null, 2));
  res.json(next.find((v) => String(v.id) === req.params.id) || null);
});
app.post("/api/claude/idea", auth, admin, async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY)
    return res.status(503).json({ error: "Claude is not configured" });
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const m = await client.messages.create({
      model: process.env.CLAUDE_MODEL || "claude-sonnet-4-5",
      max_tokens: 1200,
      system:
        "You help develop original short-form Roblox stories for the In This Town channel. Keep the idea fresh, visually filmable in Roblox Studio, and organize it as a three-part arc with each part independently understandable, an immediate opening hook, a second midpoint hook, cliffhangers in parts 1 and 2, and an earned payoff in part 3. Give a concise premise and beat outline, not full scripts unless asked.",
      messages: [
        {
          role: "user",
          content: String(
            req.body.prompt || "Give me a strange In This Town story premise.",
          ).slice(0, 5000),
        },
      ],
    });
    res.json({
      text: m.content
        .filter((x) => x.type === "text")
        .map((x) => x.text)
        .join("\n"),
    });
  } catch (e) {
    console.error('Provider request failed:', e.code || e.name || 'Error');
    res.status(502).json({ error: "Claude request failed" });
  }
});
app.post("/api/chatgpt/idea", auth, admin, async (req, res) => {
  if (!process.env.OPENAI_API_KEY)
    return res.status(503).json({ error: "ChatGPT API is not configured" });
  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const r = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-5-mini",
      instructions:
        "You help develop original short-form Roblox stories for the In This Town channel. Keep ideas fresh and visually filmable. Use a three-part arc, standalone intros, immediate hooks, midpoint second hooks, cliffhangers in parts 1 and 2 and an earned final payoff.",
      input: String(
        req.body.prompt || "Give me a strange In This Town story premise.",
      ).slice(0, 5000),
    });
    res.json({ text: r.output_text || "" });
  } catch (e) {
    console.error('Provider request failed:', e.code || e.name || 'Error');
    res.status(502).json({ error: "ChatGPT API request failed" });
  }
});
app.post("/api/chatgpt/plan", auth, admin, async (req, res) => {
  if (!process.env.OPENAI_API_KEY)
    return res.status(503).json({
      error: "Add OPENAI_API_KEY to the private server environment first.",
    });
  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const r = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-5-mini",
      instructions:
        'You are a short-form YouTube publishing planner. Recommend a publish date and local time in the Asia/Nicosia timezone, based on the creator audience/context supplied. Current date is supplied in the request. Return valid JSON only: {"date":"YYYY-MM-DD","time":"HH:MM","timezone":"Asia/Nicosia","reason":"brief honest rationale","confidence":"low|medium|high"}. Do not claim access to channel analytics unless supplied.',
      input: JSON.stringify({
        currentDate: new Date().toLocaleDateString("en-CA", {
          timeZone: "Asia/Nicosia",
        }),
        title: String(req.body.title || "").slice(0, 100),
        description: String(req.body.description || "").slice(0, 1200),
        audience: String(
          req.body.audience || "Roblox gaming and story Shorts viewers",
        ).slice(0, 400),
        preferences: String(req.body.preferences || "").slice(0, 500),
      }),
    });
    const raw = r.output_text || "{}";
    const parsed = JSON.parse(
      raw.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, ""),
    );
    res.json(parsed);
  } catch (e) {
    console.error('Provider request failed:', e.code || e.name || 'Error');
    res
      .status(502)
      .json({ error: "Could not create a publishing plan. Try again." });
  }
});
app.post("/api/chatgpt/chat", auth, admin, async (req, res) => {
  if (!process.env.OPENAI_API_KEY)
    return res.status(503).json({
      error:
        "ChatGPT is not configured yet. Add OPENAI_API_KEY to the private server environment.",
    });
  const incoming = Array.isArray(req.body.messages)
    ? req.body.messages.slice(-20)
    : [];
  const messages = incoming
    .filter(
      (m) =>
        ["user", "assistant"].includes(m?.role) &&
        typeof m?.content === "string",
    )
    .map((m) => ({ role: m.role, content: m.content.slice(0, 6000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user")
    return res.status(400).json({ error: "Send a message to start the chat." });
  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-5-mini",
      instructions: `You are In This Town Studio's creative producer and publishing assistant. Help make original, filmable short-form Roblox stories and videos. When creating a story, structure it as three parts that each make sense on their own, with an immediate first hook, a second hook or reveal around the midpoint, escalating stakes, cliffhangers in parts 1 and 2, and a satisfying payoff in part 3. Give precise beat timings when useful. For production requests, write clear prompts and practical steps for Claude/Claude Code, Roblox Studio Luau, and ComfyUI. For publishing-time requests, recommend a specific future date and time in Asia/Nicosia (${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Nicosia" })} is today's date there), explain the rationale, and clearly say it is an estimate unless channel analytics were supplied. Never claim to have access to YouTube analytics or to upload/publish from chat. Keep answers direct, creative, and actionable.`,
      input: messages,
    });
    res.json({
      text:
        response.output_text || "I could not create a reply. Please try again.",
    });
  } catch (e) {
    console.error('Provider request failed:', e.code || e.name || 'Error');
    res.status(502).json({
      error:
        "ChatGPT could not reply. Check the API key, model setting, and API billing.",
    });
  }
});
app.post("/api/youtube/connect", auth, admin, async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)
    return res.status(503).json({
      error:
        "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the private server environment first.",
    });
  const authClient = oauth();
  const state = crypto.randomUUID();
  await db.run(
    "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ["youtube_oauth_state", state],
  );
  const url = authClient.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: YOUTUBE_SCOPES,
    include_granted_scopes: true,
    state,
  });
  res.json({ url });
});
app.get("/api/youtube/callback", async (req, res) => {
  const savedState = (
    await db.get("SELECT value FROM settings WHERE key=?", [
      "youtube_oauth_state",
    ])
  )?.value;
  if (!req.query.code || !req.query.state || req.query.state !== savedState)
    return res
      .status(400)
      .send(
        "YouTube connection state check failed. Start Connect YouTube again.",
      );
  try {
    const { tokens } = await oauth().getToken(String(req.query.code));
    await setTokens({ ...(await getTokens()), ...tokens });
    await db.run("DELETE FROM settings WHERE key=?", ["youtube_oauth_state"]);
    res.redirect("/?youtube=connected");
  } catch (e) {
    console.error('Provider request failed:', e.code || e.name || 'Error');
    res.status(502).send("YouTube authorization failed.");
  }
});
app.get("/api/youtube/status", async (req, res) =>
  res.json({
    connected: !!(await getTokens()),
    configured: !!(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ),
  }),
);
async function authorizedYoutube(){
  const tokens=await getTokens();
  if(!tokens)throw Object.assign(new Error('Connect your YouTube channel in Settings first.'),{status:401,safe:true});
  const client=oauth();client.setCredentials(tokens);
  client.on('tokens',refreshed=>{getTokens().then(saved=>{
    if(!saved||saved.refresh_token!==tokens.refresh_token)return;
    return db.run('UPDATE settings SET value=? WHERE key=? AND value=?',[JSON.stringify({...saved,...refreshed}),'youtube_tokens',JSON.stringify(saved)]);
  }).catch(()=>console.error('Could not save refreshed YouTube authorization.'));});
  return client;
}
app.get('/api/youtube/analytics',auth,admin,async(req,res)=>{
  res.set('Cache-Control','no-store');
  const days=req.query.days===undefined?28:Number(req.query.days);
  try{reportingRange(days);}catch{return res.status(400).json({error:'Choose 7, 28, or 90 days.'});}
  try{
    const client=await authorizedYoutube();
    const report=await channelAnalytics({youtube:google.youtube({version:'v3',auth:client}),analytics:google.youtubeAnalytics({version:'v2',auth:client}),days});
    res.json(report);
  }catch(error){const result=youtubeError(error);res.status(result.status).json(result);}
});
app.post('/api/youtube/disconnect',auth,admin,async(req,res)=>{
  const tokens=await getTokens();let revoked=true;
  try{if(tokens?.refresh_token||tokens?.access_token)await oauth().revokeToken(tokens.refresh_token||tokens.access_token);}catch{revoked=false;}
  await db.run('DELETE FROM settings WHERE key IN (?,?)',['youtube_tokens','youtube_oauth_state']);
  res.json({disconnected:true,revoked});
});
app.get("/api/youtube/scheduled", auth, admin, async (req, res) =>
  res.json(
    await db.all(
      "SELECT id,video_id AS \"videoId\",title,publish_at AS \"publishAt\",status FROM scheduled_videos ORDER BY publish_at",
      [],
    ),
  ),
);
app.post(
  "/api/youtube/upload",
  auth,
  admin,
  upload.single("video"),
  async (req, res) => {
    if (req.body.approved !== "true") {
      if (req.file) await fsPromises.unlink(req.file.path).catch(() => {});
      return res.status(403).json({
        error:
          "Confirm the upload and scheduled time before sending it to YouTube.",
      });
    }
    const tokens = await getTokens();
    if (!tokens) {
      if (req.file) await fsPromises.unlink(req.file.path).catch(() => {});
      return res
        .status(401)
        .json({ error: "Connect your YouTube channel first." });
    }
    if (!req.file)
      return res.status(400).json({ error: "Choose an MP4 video file." });
    const title = String(req.body.title || "")
      .trim()
      .slice(0, 100);
    if (!title) {
      await fsPromises.unlink(req.file.path).catch(() => {});
      return res.status(400).json({ error: "Video title required." });
    }
    const scheduledAt = req.body.scheduledAt
      ? new Date(req.body.scheduledAt)
      : null;
    if (
      !scheduledAt ||
      !Number.isFinite(scheduledAt.getTime()) ||
      scheduledAt <= new Date()
    ) {
      await fsPromises.unlink(req.file.path).catch(() => {});
      return res
        .status(400)
        .json({ error: "Choose a valid future date and time." });
    }
    try {
      const authClient = await authorizedYoutube();
      const yt = google.youtube({ version: "v3", auth: authClient });
      const response = await yt.videos.insert({
        part: ["snippet", "status"],
        requestBody: {
          snippet: {
            title,
            description: String(req.body.description || "").slice(0, 5000),
            tags: String(req.body.tags || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 25),
            categoryId: "20",
          },
          status: {
            privacyStatus: "private",
            publishAt: scheduledAt.toISOString(),
            selfDeclaredMadeForKids: false,
          },
        },
        media: { body: createReadStream(req.file.path) },
      });
      await fsPromises.unlink(req.file.path).catch(() => {});
      const videoId = response.data.id;
      await db.run(
        "INSERT INTO scheduled_videos(video_id,title,publish_at,status) VALUES(?,?,?,?)",
        [videoId, title, scheduledAt.toISOString(), "scheduled"],
      );
      res.status(201).json({
        videoId,
        title,
        privacyStatus: "private",
        publishAt: scheduledAt.toISOString(),
        url: `https://youtube.com/shorts/${videoId}`,
      });
    } catch (e) {
      await fsPromises.unlink(req.file.path).catch(() => {});
      console.error('Provider request failed:', e.code || e.name || 'Error');
      res.status(502).json({
        error:
          "YouTube upload failed. Check your channel authorization, Google API setup and quota.",
      });
    }
  },
);
app.use(express.static(path.join(__dirname, "dist")));
app.use( async (req, res) =>
  res.sendFile(path.join(__dirname, "dist", "index.html")),
);
app.use((error,req,res,next)=>{console.error('Request failed:',error.code||error.name||'Error');if(res.headersSent)return next(error);res.status(500).json({error:'The request failed. Please try again.'});});
const port = Number(process.env.PORT || 3001);
const host = process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";
app.listen(port, host, () =>
  console.log(`In This Town Studio listening on http://${host}:${port}`),
);

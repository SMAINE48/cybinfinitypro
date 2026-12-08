const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

const {
  GITHUB_TOKEN,
  GITHUB_OWNER,
  GITHUB_REPO,
  GITHUB_BRANCH = "main",
  GITHUB_PATH = "cybinfinitypro-site-config.json",
  ADMIN_PIN
} = process.env;

const allowedOrigins = [
  "https://cybinfinitypro.onrender.com",
  "https://cybinfinitypro.netlify.app",
  "http://localhost:3000",
  "http://127.0.0.1:5500"
];

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
  }
}));

app.use(express.json({ limit: "3mb" }));

// فحص عمل الخادم
app.get("/health", (req, res) => {
  res.json({ ok: true, service: "cybinfinitypro-config-api" });
});

// قراءة ملف JSON مباشرة من GitHub بدون كاش
app.get("/api/config", async (req, res) => {
  try {
    if (!GITHUB_TOKEN || !GITHUB_OWNER || !GITHUB_REPO) {
      return res.status(500).json({ error: "Missing GitHub environment variables" });
    }

    const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${GITHUB_PATH}?ref=${encodeURIComponent(GITHUB_BRANCH)}`;
    const ghRes = await fetch(apiUrl, {
      cache: "no-store",
      headers: {
        "Authorization": `Bearer ${GITHUB_TOKEN}`,
        "Accept": "application/vnd.github+json"
      }
    });

    if (ghRes.status === 404) {
      return res.json(null);
    }

    if (!ghRes.ok) {
      const err = await ghRes.json().catch(() => ({}));
      return res.status(ghRes.status).json({ error: err.message || "GitHub read failed" });
    }

    const fileData = await ghRes.json();
    const decoded = Buffer.from(fileData.content || "", "base64").toString("utf8");
    const parsed = JSON.parse(decoded);

    res.setHeader("Cache-Control", "no-store");
    return res.json(parsed);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Read server error" });
  }
});

// كتابة وتحديث ملف JSON تلقائياً داخل GitHub
app.post("/api/publish-config", async (req, res) => {
  try {
    if (!GITHUB_TOKEN || !GITHUB_OWNER || !GITHUB_REPO) {
      return res.status(500).json({ error: "Missing GitHub environment variables" });
    }

    if (ADMIN_PIN && req.headers["x-admin-pin"] !== ADMIN_PIN) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { config, message } = req.body;
    if (!config || typeof config !== "object") {
      return res.status(400).json({ error: "Invalid config payload" });
    }

    const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${GITHUB_PATH}`;
    const ghHeaders = {
      "Authorization": `Bearer ${GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "Content-Type": "application/json"
    };

    let sha;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(GITHUB_BRANCH)}`, {
      cache: "no-store",
      headers: ghHeaders
    });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    }

    const payloadToWrite = {
      ...config,
      updatedAt: Date.now()
    };

    const base64Content = Buffer.from(JSON.stringify(payloadToWrite, null, 2), "utf8").toString("base64");

    const putRes = await fetch(apiUrl, {
      method: "PUT",
      headers: ghHeaders,
      body: JSON.stringify({
        message: message || "Auto-update site config JSON via Render API",
        content: base64Content,
        branch: GITHUB_BRANCH,
        ...(sha ? { sha } : {})
      })
    });

    const result = await putRes.json();
    if (!putRes.ok) {
      return res.status(putRes.status).json({ error: result.message || "GitHub write failed" });
    }

    return res.json({
      ok: true,
      updatedAt: payloadToWrite.updatedAt,
      commitUrl: result.commit?.html_url
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Write server error" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
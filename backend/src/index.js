import "dotenv/config"; // must be first: imported modules (e.g. cloudinary.config.js) read process.env at load time
import express from "express";
import { createServer } from "node:http";
import cors from "cors";
import helmet from "helmet";
import { connectDB } from "./config/db.js";
import { authRouter, userRouter } from "./routes/authRoutes.js";
import productRouter from "./routes/productRoutes.js";
import interestRouter from "./routes/interestRoutes.js";
import transactionRouter from "./routes/transactionRoutes.js";
import adminRouter from "./routes/adminRoutes.js";
import reportRouter from "./routes/reportRoutes.js";
import aiRouter from "./routes/aiRoutes.js";
import chatRouter from "./routes/chatRoutes.js";
import { apiLimiter, authLimiter } from "./middleware/rateLimiter.js";
import { initRealtime } from "./services/realtime.js";
import { retryFailedNotifications } from "./services/messageNotification.service.js";

const app = express();

// On Render the app sits behind one proxy. Trusting it makes req.ip the real client IP,
// so the rate limiter counts each user separately. Locally there is no proxy, so it stays off.
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

// Comma-separated list of allowed browser origins, e.g. "http://localhost:5173,https://campuskart.app"
const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(helmet());
app.use(
  cors({
    // No Origin header means a non-browser client (Postman, curl), which is allowed.
    // A disallowed origin gets no CORS headers, so the browser blocks the response.
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
  })
);
app.use(express.json({ limit: "100kb" }));
app.use("/api", apiLimiter);
app.post(["/api/auth/login", "/api/auth/register"], authLimiter);

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "CampusKart backend is running" });
});

app.use("/api/auth", authRouter);
app.use("/api/users", userRouter);
app.use("/api/products", productRouter);
app.use("/api/interests", interestRouter);
app.use("/api/transactions", transactionRouter);
app.use("/api/reports", reportRouter);
app.use("/api/admin", adminRouter);
app.use("/api/ai", aiRouter);
app.use("/api/conversations", chatRouter);

// Unknown API route: JSON instead of Express's default HTML page
app.use("/api", (req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Fallback error handler (malformed JSON, unexpected DB errors, ...). Never sends stack traces.
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  let message = status >= 500 ? "Internal server error" : err.message;
  if (err.type === "entity.parse.failed") message = "Request body is not valid JSON";
  res.status(status).json({ success: false, message });
});

const PORT = process.env.PORT || 5000;

async function start() {
  try {
    await connectDB();
  } catch (err) {
    console.error("Failed to connect to MongoDB:", err.message);
    process.exit(1);
  }
  // Express and Socket.IO share one HTTP server (and one port)
  const server = createServer(app);
  initRealtime(server, allowedOrigins);
  server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  // Re-send chat-notification emails that failed earlier (mail outage, wrong key)
  setInterval(() => retryFailedNotifications().catch((err) => console.error("[notify] retry failed:", err.message)), 2 * 60 * 1000).unref();
}

start();

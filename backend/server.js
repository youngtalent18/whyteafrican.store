import 'dotenv/config';
import express from 'express';
import {connectDB} from './config/db.js';
import userRoute from './routes/userRoute.js';
import productRoute from './routes/productRoute.js';
import cartRoute from './routes/cartRoute.js';
import couponRoute from './routes/couponRoute.js';
import paymentRoute from './routes/paymentRoute.js';
import analyticsRoute from './routes/analyticsRoute.js';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { connectRabbitMQ, disconnectRabbitMQ } from './config/rabbitmq.js';
import { startNotificationWorker } from './notifications/notification.worker.js';

const app = express();
const configuredClientOrigin = process.env.CLIENT_URL?.replace(/\/+$/, '');
app.use(cookieParser());
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(
  cors({
    origin: [
      configuredClientOrigin,
      "https://whyte-african-full-stack-store.vercel.app",
      "http://localhost:5173",
    ].filter(Boolean),
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(express.urlencoded({extended: true}));


const PORT = process.env.PORT || 3000;


app.use(
  "/api/payment/webhook",
  express.raw({ type: "*/*" })
);
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", (_, res) => {
  res.status(200).json({ status: "ok", message: "Server is running" });
});
app.get("/", (_, res) => {
  res.send("welcome to whyteafrican.store backend server");
});

app.use('/api/auth', userRoute);
app.use('/api/products', productRoute);
app.use('/api/cart', cartRoute);
app.use('/api/coupon', couponRoute);
app.use('/api/payment', paymentRoute);
app.use('/api/analytics', analyticsRoute);



await connectDB();
await connectRabbitMQ();
await startNotificationWorker();

const server = await new Promise((resolve, reject) => {
  const listener = app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    resolve(listener);
  });
  listener.once('error', reject);
});

const shutdown = async (signal) => {
  console.log(`${signal} received; shutting down`);
  server.close(async () => {
    await disconnectRabbitMQ();
    process.exit(0);
  });
};

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

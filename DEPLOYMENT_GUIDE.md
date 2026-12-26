<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./DEPLOYMENT_GUIDE.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./DEPLOYMENT_GUIDE.ar.md">العربية</a></sub>
</div>

---

# 🚀 Full Deployment Guide — JOE Store & WhatsApp Engine

Complete deployment strategy optimized for performance and low operating cost:
1. **Storefront (`joe-store`):** React + Vite + Tailwind SPA with Serverless APIs.
2. **WhatsApp Automation Engine (`whatsapp-pro-automation`):** Persistent Node.js + Baileys WebSocket backend.

---

## 📌 Where to Deploy Each Service & Why

| Service | Recommended Host | Alternative | Est. Cost | Technical Reason |
| :--- | :--- | :--- | :--- | :--- |
| **Storefront (`joe-store`)** | **Vercel** | Cloudflare Pages / Netlify | **Free tier** | Fast Global CDN in Egypt/MENA, automatic SSL, instant Git deploys. |
| **WhatsApp Engine (`whatsapp-pro`)** | **Railway.app** | VPS (Hetzner / DigitalOcean) | **~\$5/month** | **Cannot run on Vercel Serverless** because Baileys needs a persistent 24/7 WebSocket and durable storage for session keys. |

---

## 🛠️ 1. Push Both Repositories to GitHub

Maintain two separate repositories:
1. `joe-store` (storefront, APIs, Admin ERP, AI Sales Agent)
2. `whatsapp-pro-automation` (Baileys CRM backend)

---

## 🌐 2. Deploy `joe-store` on Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub → **Add New → Project**.
2. Import `joe-store` (Framework: `Vite`, Build: `npm run build`, Output: `dist`, Install: `npm install`).
3. Configure required **Environment Variables** (`DATABASE_URL`, `CRON_SECRET`, payment/mail/CRM keys — never commit `.env`).
4. Click **Deploy** (SPA routing and rewrites are preconfigured in `vercel.json`).
5. Under **Settings → Domains**, attach your custom domain (e.g., `joestore-eg.com`) and configure DNS records.

---

## 🤖 3. Deploy `whatsapp-pro-automation` on Railway

> [!IMPORTANT]
> **Why not Vercel?** Baileys requires a long-lived WebSocket connection to WhatsApp servers plus persistent session storage (`auth_info/` or Postgres `baileys_auth_store`) so you don't re-scan QR codes on every restart.

1. Sign in at [railway.com](https://railway.com) → **New Project → Deploy from GitHub repo** (`whatsapp-pro-automation`).
2. Railway automatically detects the `Dockerfile`.
3. Under **Volumes**, mount persistent paths (`/app/auth_info`, `/app/data`) if not using Postgres auth storage.
4. Under **Variables**, set:
   - `PORT=5000`
   - `NODE_ENV=production`
   - `JWT_SECRET=<STRONG_RANDOM_JWT_SECRET>`
   - `CORS_ORIGIN=https://joestore-eg.com`
5. Under **Settings → Networking**, click **Generate Domain** and verify the CRM dashboard loads.

---

## 🔗 4. Connect JOE Store to the Live WhatsApp Server

1. Open the JOE Store **Admin Dashboard → WhatsApp / AI Sales Agent Settings**.
2. Paste your Railway public URL and configure the shared HMAC webhook secret.
3. Click **Save** and **Sync Webhook to CRM**.
4. Order notifications, watchdog alerts, and the AI Sales Agent now run end-to-end.

---

## 💡 Budget Alternative: Standalone VPS (Hetzner / Contabo)

1. Provision an **Ubuntu 22.04 LTS** VPS (~4–5 EUR/month).
2. Install Docker, Nginx, and Certbot:
   ```bash
   sudo apt update && sudo apt upgrade -y
   sudo apt install -y docker.io docker-compose git nginx certbot python3-certbot-nginx
   ```
3. Build and run the container:
   ```bash
   git clone https://github.com/<your-user>/whatsapp-pro-automation.git
   cd whatsapp-pro-automation
   docker build -t joe-whatsapp .
   docker run -d --name joe-whatsapp-app --restart always -p 5000:5000 -v $(pwd)/auth_info:/app/auth_info -v $(pwd)/data:/app/data joe-whatsapp
   ```
4. Terminate TLS with Nginx + Let's Encrypt on a subdomain (e.g., `api.joestore-eg.com`).

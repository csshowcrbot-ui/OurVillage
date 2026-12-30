# ==========================================
# OurVillage (咱的里) Railway Production Dockerfile
# Multi-stage build with Next.js standalone + Prisma + sharp
# ==========================================

FROM node:20-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# 1. Install dependencies
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci --include=dev || npm install

# 2. Generate Prisma Client & Build Next.js
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

RUN npx prisma generate
RUN npm run build

# Collect Prisma CLI and its transitive runtime dependencies (e.g. @prisma/config, effect, c12)
RUN node -e 'const fs=require("fs"),p=require("path"),s=new Set();const w=n=>{if(s.has(n))return;s.add(n);const f=p.join("node_modules",n,"package.json");if(!fs.existsSync(f))return;for(const d of Object.keys(JSON.parse(fs.readFileSync(f,"utf8")).dependencies||{}))w(d);};w("prisma");for(const n of s){const src=p.join("node_modules",n),dst=p.join("/tmp/prisma-node-modules",n);if(fs.existsSync(src))fs.cpSync(src,dst,{recursive:true});}'

# 3. Production runtime image
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN groupadd --system --gid 1001 nodejs && useradd --system --uid 1001 nextjs

# Copy standalone server & static assets
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Copy Prisma schema, generated client, and Prisma CLI with transitive runtime dependencies
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /tmp/prisma-node-modules ./node_modules

# Prepare default upload directories (mounted by Railway Volume at runtime)
RUN mkdir -p /data/uploads /app/data/uploads && chown -R nextjs:nodejs /data/uploads /app/data/uploads

USER nextjs

EXPOSE 3000

CMD ["sh", "-c", "node ./node_modules/prisma/build/index.js db push --skip-generate && node server.js"]

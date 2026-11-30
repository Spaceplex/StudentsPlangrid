FROM oven/bun:latest

WORKDIR /app

# Copy package files and install production dependencies
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile

# Copy application code
COPY . .

# Expose port (Render sets the PORT env variable dynamically)
EXPOSE 3000

CMD ["bun", "run", "src/index.tsx"]

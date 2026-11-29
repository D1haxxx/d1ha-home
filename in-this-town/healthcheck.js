// Runs in both Docker and Coolify without requiring curl or wget.
try {
  const response = await fetch(
    `http://127.0.0.1:${process.env.PORT || 8000}/api/health`,
    { signal: AbortSignal.timeout(4000) },
  );
  process.exit(response.ok ? 0 : 1);
} catch {
  process.exit(1);
}

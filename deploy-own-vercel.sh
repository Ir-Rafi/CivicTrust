#!/usr/bin/env bash
# Deploy tracked working-tree files to the project behind civictrust-eight.vercel.app.
# Secrets are parsed as data from web/.env.local, passed through stdin, and never uploaded as files.
# Usage: bash deploy-own-vercel.sh [--dry-run]
# Override the destination explicitly with VERCEL_PROJECT and VERCEL_SCOPE if needed.
# Set OPEN311_PRODUCTION_API_TOKEN in web/.env.local to sync a separate production token.
set -euo pipefail

case "${1:-}" in
  --dry-run) DRY_RUN=true ;;
  "") DRY_RUN=false ;;
  -h|--help)
    echo 'Usage: bash deploy-own-vercel.sh [--dry-run]'
    echo 'Default: civictrust in jahidul-islams-projects-59e937e5 (civictrust-eight.vercel.app).'
    exit 0 ;;
  *) echo 'Unknown option. Use --help.' >&2; exit 1 ;;
esac
[ "$#" -le 1 ] || { echo 'Too many arguments.' >&2; exit 1; }

PROJECT="${VERCEL_PROJECT:-civictrust}"
SCOPE="${VERCEL_SCOPE:-jahidul-islams-projects-59e937e5}"
REPO="$(cd "$(dirname "$0")" && pwd)"

# The repo uses Node 24. Load the installed nvm version if the terminal defaults to Node 20.
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]; then
  if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
    # Older nvm versions are not compatible with nounset while being sourced.
    set +u
    source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    nvm use --silent 24
    set -u
  fi
fi
command -v node >/dev/null || { echo 'Install Node 24 first.' >&2; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" = 24 ] || { echo 'Use Node 24 (nvm use 24).' >&2; exit 1; }
command -v git >/dev/null || { echo 'Install Git first.' >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Prepare an isolated upload directory. A separate private manifest stays outside web/.
node - "$REPO" "$WORK" "$DRY_RUN" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseEnv } = require('node:util');
const [repo, work, dryRun] = process.argv.slice(2);
try {
  const env = parseEnv(fs.readFileSync(path.join(repo, 'web/.env.local'), 'utf8'));
  const token = env.MCP_AUTH_TOKEN;
  if (!token || token.length < 32 || /\s/.test(token)) throw new Error('Set MCP_AUTH_TOKEN to a separate random token of at least 32 characters, without whitespace.');
  const open311Token = process.env.OPEN311_PRODUCTION_API_TOKEN ?? env.OPEN311_PRODUCTION_API_TOKEN;
  if (open311Token && (open311Token.length < 32 || /\s/.test(open311Token) || open311Token === token || open311Token === env.OPEN311_API_TOKEN)) {
    throw new Error('Set OPEN311_PRODUCTION_API_TOKEN to a separate random token of at least 32 characters, without whitespace.');
  }
  const open311Base = process.env.OPEN311_PRODUCTION_BASE_URL ?? env.OPEN311_PRODUCTION_BASE_URL;
  if (open311Base && (!URL.canParse(open311Base) || new URL(open311Base).protocol !== 'https:')) {
    throw new Error('Set OPEN311_PRODUCTION_BASE_URL to the public HTTPS URL.');
  }
  const open311Coordinates = env.OPEN311_COORDINATES?.trim();
  if (open311Coordinates && !['cell', 'omit'].includes(open311Coordinates)) {
    throw new Error('Set OPEN311_COORDINATES to cell or omit.');
  }
  const untracked = execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard', '--', 'web'], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean);
  if (untracked.length) {
    if (dryRun !== 'true') throw new Error('Stage or commit new web/ files first so they are included in the deployment.');
    console.warn(`Stage or commit ${untracked.length} untracked web/ files before deploying.`);
  }
  const files = execFileSync('git', ['ls-files', '-z', '--', 'web'], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean);
  let copied = 0;
  for (const file of files) {
    const relative = file.slice('web/'.length);
    if (relative.split('/').some(part => ['node_modules', '.next', '.vercel'].includes(part))) continue;
    if (relative.split('/').some(part => part.startsWith('.env') && part !== '.env.example')) continue;
    const source = path.join(repo, file);
    if (!fs.existsSync(source)) continue; // Respect working-tree deletions.
    if (!fs.lstatSync(source).isFile()) throw new Error('Deployment source contains a non-regular file; review tracked web/ files.');
    const target = path.join(work, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    copied++;
  }
  const names = [
    'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'AUTH_GOOGLE_ENABLED',
    'GEMINI_API_KEY', 'GEMINI_API_KEYS', 'GEMINI_VISION_MODEL', 'GEMINI_VISION_FALLBACK_MODELS', 'GEMINI_HEDGE_MS', 'GEMINI_EMBEDDING_MODEL',
    'GROQ_API_KEY', 'GROQ_API_KEYS', 'GROQ_TEXT_MODEL',
    'GLM_API_KEY', 'GLM_API_BASE', 'GLM_TEXT_MODEL', 'GLM_REASONING_EFFORT', 'KPI_SINCE',
    'DOCS_ENABLED', 'DOCS_FROM', 'DOCS_UNTIL', 'MCP_AUTH_TOKEN', 'MCP_ALLOWED_ORIGINS',
    'PRIVACY_SERVICE_URL', 'PRIVACY_SERVICE_TOKEN', 'PRIVACY_TIMEOUT_MS',
    'YOLOX_MODE', 'ROAD_DAMAGE_SERVICE_URL', 'ROAD_DAMAGE_SERVICE_TOKEN', 'ROAD_DAMAGE_TIMEOUT_MS',
  ];
  // Preserve absent/blank optional remote settings. Set a nonblank value to replace one.
  // MCP_URL is a client setting and must not be uploaded to the server environment.
  const settings = names.filter(name => typeof env[name] === 'string' && env[name].trim() !== '').map(name => [name, env[name]]);
  if (open311Token) settings.push(['OPEN311_API_TOKEN', open311Token]);
  if (open311Base) settings.push(['OPEN311_BASE_URL', open311Base]);
  if (open311Coordinates) settings.push(['OPEN311_COORDINATES', open311Coordinates]);
  fs.writeFileSync(path.join(work, 'deploy-env.json'), JSON.stringify(settings), { mode: 0o600 });
  console.log(`Prepared ${copied} tracked files and ${settings.length} environment variables. Secret values were not printed.`);
  console.log(open311Token ? 'Open311 production token is ready to sync.' : 'Keeping the existing Vercel Open311 token setting. Set OPEN311_PRODUCTION_API_TOKEN to configure it through this script.');
} catch (error) {
  // Never include raw dotenv content or child-process output in error messages.
  console.error(error instanceof Error && /^(Set (?:MCP_AUTH_TOKEN|OPEN311_)|Stage or commit|Deployment source)/.test(error.message)
    ? error.message : 'Could not prepare deployment. Check web/.env.local and Git access.');
  process.exit(1);
}
NODE

echo "Destination: $SCOPE/$PROJECT (production)"
if [ "$DRY_RUN" = true ]; then
  echo 'Dry run passed. No Vercel settings or deployments were changed.'
  exit 0
fi

command -v vercel >/dev/null || { echo 'Install the Vercel CLI first.' >&2; exit 1; }
cd "$WORK/web"

# Verify an existing project; do not hide authentication errors or create a different project.
vercel project inspect "$PROJECT" --scope "$SCOPE" >/dev/null
vercel link --yes --project "$PROJECT" --scope "$SCOPE" >/dev/null

# Replace variables directly; removing one first could leave the project without it after a failure.
node - "$WORK/deploy-env.json" "$SCOPE" "$WORK/web" <<'NODE'
const fs = require('node:fs');
const { execFileSync, spawnSync } = require('node:child_process');
const [manifest, scope, cwd] = process.argv.slice(2);
const versionOut = execFileSync('vercel', ['--version'], { encoding: 'utf8' });
const majorMatch = versionOut.match(/\b(\d+)\.\d+\.\d+/);
const cliMajor = majorMatch ? Number(majorMatch[1]) : 0;
for (const [name, value] of JSON.parse(fs.readFileSync(manifest, 'utf8'))) {
  const envArgs = cliMajor >= 50
    ? ['env', 'add', name, '--environment', 'production', '--force', '--sensitive', '--yes', '--scope', scope]
    : ['env', 'add', name, 'production', '--force', '--sensitive', '--scope', scope];
  const result = spawnSync('vercel', envArgs, {
    cwd, input: value, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.error || result.status !== 0) {
    console.error(`Failed to configure ${name}; deployment stopped. Check Vercel access and CLI version.`);
    process.exit(1);
  }
  console.log(`Set ${name}`);
}
NODE

vercel deploy --prod --yes --scope "$SCOPE"

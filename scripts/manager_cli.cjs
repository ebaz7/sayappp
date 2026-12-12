const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { execSync, execFileSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const BACKUPS_DIR = path.join(ROOT_DIR, 'backups');
const PM2_HOME = path.join(ROOT_DIR, '.pm2');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function getExecEnv(extra = {}) {
  return {
    ...process.env,
    PM2_HOME,
    ...extra
  };
}

function formatDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
}

function runCmd(cmd, options = {}) {
  const { silent = false, env = {}, ...rest } = options;
  if (!silent) {
    console.log(`\n> ${cmd}`);
  }
  try {
    execSync(cmd, {
      stdio: silent ? 'pipe' : 'inherit',
      cwd: ROOT_DIR,
      env: getExecEnv(env),
      ...rest
    });
    return true;
  } catch (err) {
    if (!silent) {
      console.error(`\n[ERROR] Error executing command: ${cmd}`);
      if (err.message) console.error(err.message);
    }
    return false;
  }
}

function getLocalPm2Path() {
  return path.join(
    ROOT_DIR,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'pm2.cmd' : 'pm2'
  );
}

function getPm2Bin() {
  const localPm2 = getLocalPm2Path();
  if (fs.existsSync(localPm2)) {
    return `"${localPm2}"`;
  }
  if (runCmd('pm2 --version', { silent: true })) {
    return 'pm2';
  }
  return 'npx --yes pm2';
}

function ensureLocalPm2() {
  const localPm2 = getLocalPm2Path();
  if (fs.existsSync(localPm2) || runCmd('pm2 --version', { silent: true })) {
    return true;
  }
  console.log('\n[INFO] Installing PM2 locally for offline & instant Windows boot...');
  return runCmd('npm install pm2 --no-save');
}

function verifyEntryFiles() {
  const mainPath = path.join(ROOT_DIR, 'src', 'main.tsx');
  const appPath = path.join(ROOT_DIR, 'src', 'App.tsx');

  if (!fs.existsSync(appPath) && fs.existsSync(path.join(ROOT_DIR, '.git'))) {
    console.log('[WARNING] src/App.tsx missing — attempting recovery from git HEAD...');
    runCmd('git checkout HEAD -- src/App.tsx src/main.tsx', { silent: true });
  }

  if (!fs.existsSync(mainPath)) {
    console.error(`[ERROR] Missing entry file: ${mainPath}`);
    return false;
  }
  if (!fs.existsSync(appPath)) {
    console.error(`[ERROR] Missing component file: ${appPath}`);
    console.error('        Please make sure src/App.tsx exists before building.');
    return false;
  }
  return true;
}

function verifyBuildArtifacts() {
  const distHtml = path.join(ROOT_DIR, 'dist', 'index.html');
  const distServer = path.join(ROOT_DIR, 'dist', 'server.cjs');

  if (!fs.existsSync(distHtml) || !fs.existsSync(distServer)) {
    console.error('[ERROR] Build artifacts missing after build (dist/index.html or dist/server.cjs).');
    return false;
  }
  return true;
}

function normalizePort(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(String(val).trim());
  if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
  return num;
}

function parsePortFromArgv() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--port=')) {
      const p = normalizePort(a.slice('--port='.length));
      if (p) return p;
    } else if ((a === '--port' || a === '-p') && args[i + 1]) {
      const p = normalizePort(args[i + 1]);
      if (p) return p;
    }
  }
  return null;
}

function readPortFromEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return null;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    const match = content.match(/^\s*PORT\s*=\s*"?(\d{1,5})"?/m);
    if (match) return normalizePort(match[1]);
  } catch (e) {}
  return null;
}

function readPortFromEcosystemFile() {
  const ecoPath = path.join(ROOT_DIR, 'ecosystem.config.cjs');
  if (!fs.existsSync(ecoPath)) return null;
  try {
    const content = fs.readFileSync(ecoPath, 'utf8');
    const envMatch = content.match(/PORT\s*:\s*(\d{1,5})/);
    if (envMatch) {
      const p = normalizePort(envMatch[1]);
      if (p) return p;
    }
    const argMatch = content.match(/--port\s+(\d{1,5})/);
    if (argMatch) return normalizePort(argMatch[1]);
  } catch (e) {}
  return null;
}

function getSavedPort(fallback = 5000) {
  return parsePortFromArgv() || readPortFromEnvFile() || readPortFromEcosystemFile() || fallback;
}

function savePortConfig(port) {
  const validPort = normalizePort(port);
  if (!validPort) {
    throw new Error(`Invalid port number: ${port}`);
  }

  // 1) Persist PORT in .env cleanly while preserving existing env variables
  const envPath = path.join(ROOT_DIR, '.env');
  let envContent = '';
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, 'utf8');
  }
  const portLine = `PORT=${validPort}`;
  if (/^\s*PORT\s*=.*$/m.test(envContent)) {
    envContent = envContent.replace(/^\s*PORT\s*=.*$/m, portLine);
  } else {
    const suffix = envContent.length > 0 && !envContent.endsWith('\n') ? '\n' : '';
    envContent = `${envContent}${suffix}${portLine}\n`;
  }
  fs.writeFileSync(envPath, envContent, 'utf8');

  // 2) Update ecosystem.config.cjs with the selected port
  const ecoPath = path.join(ROOT_DIR, 'ecosystem.config.cjs');
  const ecoContent = `module.exports = {
  apps: [
    {
      name: "sayan-api",
      cwd: __dirname,
      script: "dist/server.cjs",
      args: "--port ${validPort}",
      env: {
        PORT: ${validPort},
        NODE_ENV: "production"
      },
      watch: false,
      autorestart: true,
      windowsHide: true,
      exec_mode: "fork",
      instances: 1,
      max_memory_restart: "500M"
    }
  ]
};
`;
  fs.writeFileSync(ecoPath, ecoContent, 'utf8');

  // 3) Sync localConfig.baseUrl if it points to localhost or is unset
  const storagePath = path.join(ROOT_DIR, 'gateway_storage.json');
  if (fs.existsSync(storagePath)) {
    try {
      const data = JSON.parse(fs.readFileSync(storagePath, 'utf8'));
      if (data && data.localConfig) {
        const cur = String(data.localConfig.baseUrl || '');
        if (!cur || /^https?:\/\/(localhost|127\.0\.0\.1):\d+\/api\/v1\/?$/.test(cur)) {
          data.localConfig.baseUrl = `http://localhost:${validPort}/api/v1`;
          fs.writeFileSync(storagePath, JSON.stringify(data, null, 2), 'utf8');
        }
      }
    } catch (e) {}
  }

  return validPort;
}

function startOrReloadPm2(portOverride = null) {
  const activePort = normalizePort(portOverride) || getSavedPort();
  const pm2 = getPm2Bin();
  const ecoFile = path.join(ROOT_DIR, 'ecosystem.config.cjs');
  const ecoExists = fs.existsSync(ecoFile);

  runCmd(`${pm2} delete sayan-api`, { silent: true });

  const startCmd = ecoExists
    ? `${pm2} start "${ecoFile}" --update-env`
    : `${pm2} start dist/server.cjs --name sayan-api --update-env -- --port ${activePort}`;

  const started = runCmd(startCmd, {
    env: {
      PORT: String(activePort),
      NODE_ENV: 'production',
      PM2_HOME
    }
  });

  if (started) {
    runCmd(`${pm2} save --force`, { silent: true }) || runCmd(`${pm2} save`, { silent: true });
  }
  return started;
}

function doBackup(reason = 'manual') {
  console.log(`\n[INFO] Creating automatic backup before action (${reason})...`);
  ensureDir(BACKUPS_DIR);
  const timestamp = formatDate();
  const backupFolder = path.join(BACKUPS_DIR, `backup_${timestamp}`);
  ensureDir(backupFolder);

  const filesToBackup = [
    'gateway_storage.json',
    '.env',
    'package.json',
    'ecosystem.config.cjs',
    'sayan_collection.json',
    'sayan_endpoints.json'
  ];

  let backedUpCount = 0;
  for (const file of filesToBackup) {
    const src = path.join(ROOT_DIR, file);
    if (fs.existsSync(src)) {
      const dest = path.join(backupFolder, file);
      fs.copyFileSync(src, dest);
      backedUpCount++;
    }
  }

  const manifest = {
    timestamp,
    reason,
    backedUpFiles: filesToBackup.filter(f => fs.existsSync(path.join(ROOT_DIR, f))),
    createdAt: new Date().toISOString()
  };

  fs.writeFileSync(
    path.join(backupFolder, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );

  console.log(`[OK] Backup created successfully at: ${backupFolder}`);
  console.log(`     (${backedUpCount} configuration files secured)\n`);
  return backupFolder;
}

function doRestore() {
  console.log('\n[INFO] Searching for available backups...');
  if (!fs.existsSync(BACKUPS_DIR)) {
    console.log('[ERROR] No backups directory found.');
    return false;
  }

  const entries = fs.readdirSync(BACKUPS_DIR).filter(e => {
    const fullPath = path.join(BACKUPS_DIR, e);
    return fs.statSync(fullPath).isDirectory() && e.startsWith('backup_');
  }).sort().reverse();

  if (entries.length === 0) {
    console.log('[ERROR] No backup folders found.');
    return false;
  }

  console.log('\nAvailable Backups:');
  entries.forEach((e, idx) => {
    console.log(`  [${idx + 1}] ${e}`);
  });

  const latest = entries[0];
  console.log(`\nRestoring latest backup: ${latest}...`);
  const targetBackupFolder = path.join(BACKUPS_DIR, latest);

  const filesToRestore = fs.readdirSync(targetBackupFolder).filter(f => f !== 'manifest.json');
  for (const file of filesToRestore) {
    const src = path.join(targetBackupFolder, file);
    const dest = path.join(ROOT_DIR, file);
    fs.copyFileSync(src, dest);
    console.log(`  [RESTORED] ${file}`);
  }

  console.log('\n[OK] Restore completed successfully!\n');
  return true;
}

function promptLine(questionText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(questionText, (answer) => {
      rl.close();
      resolve(String(answer || '').trim());
    });
  });
}

function promptHidden(questionText) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      return resolve('');
    }
    process.stdout.write(questionText);
    const chars = [];
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    const cleanup = () => {
      process.stdin.removeListener('data', onData);
      try { process.stdin.setRawMode(false); } catch (e) {}
      process.stdin.pause();
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          return resolve(chars.join(''));
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u0008' || ch === '\u007f') {
          if (chars.length > 0) {
            chars.pop();
            process.stdout.write('\b \b');
          }
          continue;
        }
        chars.push(ch);
        process.stdout.write('*');
      }
    };

    process.stdin.on('data', onData);
  });
}

function saveAdminCredentialsToStorage(username, password) {
  const storagePath = path.join(ROOT_DIR, 'gateway_storage.json');
  let data = {};
  if (fs.existsSync(storagePath)) {
    try {
      data = JSON.parse(fs.readFileSync(storagePath, 'utf8'));
    } catch (e) {
      data = {};
    }
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
  data.adminAuth = {
    username: username.toLowerCase(),
    passwordHash,
    salt,
    createdAt: new Date().toISOString()
  };
  fs.writeFileSync(storagePath, JSON.stringify(data, null, 2), 'utf8');
}

async function promptAndSaveAdminCredentials(forceAsk = false) {
  if (!process.stdin.isTTY || process.argv.includes('--no-prompt')) {
    return;
  }

  const storagePath = path.join(ROOT_DIR, 'gateway_storage.json');
  let existingAdmin = null;
  if (fs.existsSync(storagePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(storagePath, 'utf8'));
      existingAdmin = parsed.adminAuth || null;
    } catch (e) {}
  }

  console.log('\n--- Admin Panel Credentials Setup ---');
  if (existingAdmin && existingAdmin.passwordHash && !forceAsk) {
    const overwrite = await promptLine(
      `Admin account (${existingAdmin.username || 'configured'}) already exists. Reset username/password now? (y/N): `
    );
    if (overwrite.toLowerCase() !== 'y') {
      console.log('[OK] Keeping existing admin credentials.');
      return;
    }
  } else if (!forceAsk) {
    const setupNow = await promptLine(
      'Set Admin Panel Username & Password now? (Y/n, or press n to set via browser on first open): '
    );
    if (setupNow.toLowerCase() === 'n') {
      console.log('[INFO] Skipped. You will be prompted to set them when you first open the panel.');
      return;
    }
  }

  let username = '';
  while (username.length < 3) {
    const entered = await promptLine('Admin Username (min 3 chars, default "admin"): ');
    username = entered || 'admin';
    if (username.length < 3) {
      console.log('[WARN] Username must be at least 3 characters.');
    }
  }

  let password = '';
  while (true) {
    password = await promptHidden('Admin Password (min 8 chars): ');
    if (password.length < 8) {
      console.log('[WARN] Password must be at least 8 characters.');
      continue;
    }
    const confirm = await promptHidden('Confirm Admin Password: ');
    if (password !== confirm) {
      console.log('[WARN] Passwords do not match. Please try again.');
      continue;
    }
    break;
  }

  saveAdminCredentialsToStorage(username, password);
  console.log(`[OK] Admin credentials saved securely (hashed) for user "${username.toLowerCase()}".`);
}

async function promptForPort(defaultPort = 5000) {
  const cliPort = parsePortFromArgv();
  if (cliPort) {
    savePortConfig(cliPort);
    console.log(`[OK] App port set to ${cliPort}.`);
    return cliPort;
  }

  if (!process.stdin.isTTY || process.argv.includes('--no-prompt')) {
    return savePortConfig(defaultPort);
  }

  console.log('\n--- App Server Port Configuration ---');
  while (true) {
    const raw = await promptLine(`App Port (1-65535, press Enter to use ${defaultPort}): `);
    if (!raw) {
      savePortConfig(defaultPort);
      console.log(`[OK] Using port ${defaultPort}.`);
      return defaultPort;
    }
    const parsed = normalizePort(raw);
    if (!parsed) {
      console.log('[WARN] Invalid port. Please enter a number between 1 and 65535.');
      continue;
    }
    savePortConfig(parsed);
    console.log(`[OK] App port configured to ${parsed}.`);
    return parsed;
  }
}

async function doInstall() {
  console.log('\n[INFO] Starting full installation & setup...');
  ensureDir(PM2_HOME);

  console.log('Step 1: Installing dependencies...');
  if (!runCmd('npm install')) {
    console.error('\n[FATAL] npm install failed. Installation aborted.');
    process.exitCode = 1;
    return false;
  }

  ensureLocalPm2();

  console.log('\nStep 2: Verifying source files & building production bundle...');
  if (!verifyEntryFiles() || !runCmd('npm run build') || !verifyBuildArtifacts()) {
    console.error('\n[FATAL] Build failed. Fix the error above and retry installation.');
    process.exitCode = 1;
    return false;
  }

  const chosenPort = await promptForPort(getSavedPort(5000));
  await promptAndSaveAdminCredentials(false);

  console.log(`\nStep 3: Registering and starting PM2 service on Port ${chosenPort} (production mode)...`);
  if (startOrReloadPm2(chosenPort)) {
    console.log('\nStep 4: Configuring Windows Auto-Start on reboot...');
    doAutoStart(chosenPort);
    console.log(`\n[OK] Installation & Auto-Start complete! Service is running on http://localhost:${chosenPort}`);
    return true;
  } else {
    console.error('\n[ERROR] PM2 failed to start sayan-api.');
    process.exitCode = 1;
    return false;
  }
}

const DEFAULT_REPO_URL = 'https://github.com/ebaz7/amfer.git';

function ensureGitInPath() {
  if (runCmd('git --version', { silent: true })) {
    return true;
  }
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'cmd'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'cmd'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin')
    ];
    for (const dir of candidates) {
      if (dir && fs.existsSync(path.join(dir, 'git.exe'))) {
        process.env.PATH = `${dir}${path.delimiter}${process.env.PATH || ''}`;
        if (runCmd('git --version', { silent: true })) {
          return true;
        }
      }
    }
  }
  return false;
}

function parseGitHubRepoUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  const httpsMatch = cleaned.match(
    /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/tree\/([^/#?]+))?$/i
  );
  if (httpsMatch) {
    return {
      owner: httpsMatch[1],
      repo: httpsMatch[2].replace(/\.git$/i, ''),
      branch: httpsMatch[3] || null
    };
  }
  const sshMatch = cleaned.match(/^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i);
  if (sshMatch) {
    return {
      owner: sshMatch[1],
      repo: sshMatch[2].replace(/\.git$/i, ''),
      branch: null
    };
  }
  return null;
}

function copyDirPreserving(srcDir, destDir) {
  const skipTopEntries = new Set([
    '.git',
    'node_modules',
    'backups',
    '.pm2',
    'gateway_storage.json',
    '.env'
  ]);

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (destDir === ROOT_DIR && skipTopEntries.has(entry.name)) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      ensureDir(destPath);
      copyDirPreserving(srcPath, destPath);
    } else if (entry.isFile()) {
      ensureDir(path.dirname(destPath));
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function downloadAndExtractGitHubZip(repoUrl) {
  const parsed = parseGitHubRepoUrl(repoUrl);
  if (!parsed) {
    console.error(`[FATAL] Cannot download ZIP archive for non-GitHub URL: ${repoUrl}`);
    return false;
  }

  const branchCandidates = [];
  if (parsed.branch) branchCandidates.push(parsed.branch);

  try {
    const metaRes = await fetch(`https://api.github.com/repos/${parsed.owner}/${parsed.repo}`, {
      headers: { 'User-Agent': 'Sayan-Gateway-Updater' }
    });
    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (meta && meta.default_branch && !branchCandidates.includes(meta.default_branch)) {
        branchCandidates.push(meta.default_branch);
      }
    }
  } catch (e) {}

  for (const fallbackBranch of ['main', 'master']) {
    if (!branchCandidates.includes(fallbackBranch)) {
      branchCandidates.push(fallbackBranch);
    }
  }

  const tmpWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sayan-upd-'));
  const zipPath = path.join(tmpWorkDir, 'repo.zip');
  const extractDir = path.join(tmpWorkDir, 'extracted');
  ensureDir(extractDir);

  try {
    let downloadedBranch = null;
    for (const branch of branchCandidates) {
      const archiveUrl = `https://github.com/${parsed.owner}/${parsed.repo}/archive/refs/heads/${encodeURIComponent(branch)}.zip`;
      console.log(`[INFO] Downloading GitHub archive (${branch}): ${archiveUrl}`);
      const res = await fetch(archiveUrl, {
        headers: { 'User-Agent': 'Sayan-Gateway-Updater' },
        redirect: 'follow'
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(zipPath, buf);
        downloadedBranch = branch;
        break;
      }
    }

    if (!downloadedBranch) {
      console.error('[FATAL] Failed to download GitHub archive from any branch (main/master).');
      return false;
    }

    console.log(`[INFO] Extracting archive (${downloadedBranch})...`);
    let extractedOk = false;
    try {
      execFileSync('tar', ['-xf', zipPath, '-C', extractDir], { stdio: 'pipe' });
      extractedOk = true;
    } catch (e) {
      if (process.platform === 'win32') {
        try {
          const psCmd = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`;
          execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd], { stdio: 'pipe' });
          extractedOk = true;
        } catch (psErr) {
          console.error('[ERROR] Failed to extract ZIP archive:', psErr.message);
        }
      } else {
        try {
          execFileSync('unzip', ['-q', '-o', zipPath, '-d', extractDir], { stdio: 'pipe' });
          extractedOk = true;
        } catch (uErr) {}
      }
    }

    if (!extractedOk) {
      console.error('[FATAL] Could not extract downloaded GitHub ZIP archive.');
      return false;
    }

    const innerEntries = fs.readdirSync(extractDir, { withFileTypes: true }).filter(e => e.isDirectory());
    const sourceRoot = innerEntries.length === 1 ? path.join(extractDir, innerEntries[0].name) : extractDir;

    console.log('[INFO] Applying updated files to workspace...');
    copyDirPreserving(sourceRoot, ROOT_DIR);
    console.log('[OK] GitHub archive files applied successfully.');
    return true;
  } finally {
    try {
      fs.rmSync(tmpWorkDir, { recursive: true, force: true });
    } catch (e) {}
  }
}

async function doUpdate(repoUrl, noRestart = false) {
  console.log('\n[INFO] Updating Sayan Gateway from GitHub...');
  ensureDir(PM2_HOME);

  const currentPort = getSavedPort(5000);
  const chosenPort = await promptForPort(currentPort);

  // MANDATORY AUTOMATIC BACKUP BEFORE UPDATE
  const backupFolder = doBackup('auto_update_github');
  const preserveFiles = ['gateway_storage.json', '.env'];

  const cleanUrl = repoUrl && repoUrl.trim().length > 0 ? repoUrl.trim().replace(/\/+$/, '') : '';
  const hasGitCli = ensureGitInPath();
  let effectiveRepoUrl = cleanUrl || DEFAULT_REPO_URL;
  let syncedViaGit = false;

  if (hasGitCli) {
    const gitDir = path.join(ROOT_DIR, '.git');
    if (!fs.existsSync(gitDir)) {
      console.log(`[INFO] Initializing Git repository for ${effectiveRepoUrl}...`);
      if (runCmd('git init')) {
        runCmd(`git remote add origin "${effectiveRepoUrl}"`, { silent: true });
      }
    } else if (cleanUrl) {
      console.log(`[INFO] Using custom repository URL: ${cleanUrl}`);
      runCmd(`git remote set-url origin "${cleanUrl}"`, { silent: true }) ||
        runCmd(`git remote add origin "${cleanUrl}"`, { silent: true });
    } else {
      try {
        const existingOrigin = execSync('git remote get-url origin', { cwd: ROOT_DIR, stdio: 'pipe' }).toString().trim();
        if (existingOrigin) {
          effectiveRepoUrl = existingOrigin;
          console.log(`[INFO] Using configured remote (origin): ${effectiveRepoUrl}`);
        } else {
          runCmd(`git remote add origin "${DEFAULT_REPO_URL}"`, { silent: true });
        }
      } catch (e) {
        console.log(`[INFO] No remote configured. Using default repository: ${DEFAULT_REPO_URL}`);
        runCmd(`git remote add origin "${DEFAULT_REPO_URL}"`, { silent: true });
      }
    }

    console.log('Fetching latest code from GitHub via Git...');
    if (runCmd('git fetch origin --prune')) {
      let targetBranch = null;
      try {
        const headRef = execSync('git symbolic-ref refs/remotes/origin/HEAD', { cwd: ROOT_DIR, stdio: 'pipe' })
          .toString()
          .trim();
        if (headRef.startsWith('refs/remotes/origin/')) {
          targetBranch = headRef.slice('refs/remotes/origin/'.length);
        }
      } catch (e) {}

      if (!targetBranch) {
        if (runCmd('git rev-parse --verify origin/main', { silent: true })) {
          targetBranch = 'main';
        } else if (runCmd('git rev-parse --verify origin/master', { silent: true })) {
          targetBranch = 'master';
        }
      }

      if (targetBranch) {
        const targetRef = `origin/${targetBranch}`;
        console.log(`Syncing workspace with ${targetRef}...`);
        if (
          runCmd(`git checkout -f -B "${targetBranch}" "${targetRef}"`) ||
          runCmd(`git reset --hard "${targetRef}"`)
        ) {
          syncedViaGit = true;
        }
      }
    }

    if (!syncedViaGit) {
      console.warn('[WARN] Git sync could not complete cleanly. Trying direct GitHub ZIP download fallback...');
    }
  } else {
    console.log('[INFO] Git CLI is not installed on this system. Downloading update directly as GitHub ZIP...');
  }

  if (!syncedViaGit) {
    const zipOk = await downloadAndExtractGitHubZip(effectiveRepoUrl);
    if (!zipOk) {
      console.error('\n[FATAL] Failed to download update from GitHub. Check internet connection or repository URL.');
      process.exitCode = 1;
      return false;
    }
  }

  // Always preserve user's saved DB config, API keys, and .env across updates
  for (const file of preserveFiles) {
    const src = path.join(backupFolder, file);
    const dest = path.join(ROOT_DIR, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dest);
      console.log(`[OK] Preserved existing ${file}.`);
    }
  }

  // Re-apply configured custom port after sync so ecosystem.config.cjs & .env stay synced
  savePortConfig(chosenPort);
  console.log(`[OK] Applied configured App Port: ${chosenPort}`);

  console.log('Verifying source files & dependencies...');
  if (!verifyEntryFiles()) {
    console.error('\n[FATAL] Source integrity check failed. Aborting update.');
    process.exitCode = 1;
    return false;
  }

  if (!runCmd('npm install --no-audit --no-fund')) {
    console.error('\n[FATAL] npm install failed. Aborting update.');
    process.exitCode = 1;
    return false;
  }

  ensureLocalPm2();

  console.log('Building production bundle...');
  if (!runCmd('npm run build') || !verifyBuildArtifacts()) {
    console.error('\n[FATAL] Build failed! Existing running service was NOT replaced with a broken build.');
    process.exitCode = 1;
    return false;
  }

  if (!noRestart) {
    console.log(`Restarting PM2 process on Port ${chosenPort} in production mode...`);
    if (!startOrReloadPm2(chosenPort)) {
      console.error('\n[ERROR] Failed to restart PM2 service.');
      process.exitCode = 1;
      return false;
    }
    doAutoStart(chosenPort);
  }

  console.log(`\n[OK] Update completed successfully! Service configured on http://localhost:${chosenPort}`);
  return true;
}

function doUninstall() {
  console.log('\n[INFO] Uninstalling Sayan Gateway...');

  // MANDATORY AUTOMATIC BACKUP BEFORE UNINSTALL
  doBackup('auto_uninstall_safety');

  const pm2 = getPm2Bin();
  console.log('Stopping and deleting PM2 service...');
  runCmd(`${pm2} stop sayan-api`, { silent: true });
  runCmd(`${pm2} delete sayan-api`, { silent: true });
  runCmd(`${pm2} save --force`, { silent: true });

  if (process.platform === 'win32') {
    runCmd('schtasks /Delete /TN "SayanGatewayAutoStart" /F', { silent: true });
    runCmd('schtasks /Delete /TN "SayanGatewayAutoStartLogon" /F', { silent: true });
    const startupBat = path.join(
      process.env.APPDATA || 'C:\\',
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'Startup',
      'sayan-gateway-autostart.bat'
    );
    if (fs.existsSync(startupBat)) {
      try {
        fs.unlinkSync(startupBat);
      } catch (e) {}
    }
  }

  console.log('\n[OK] PM2 service and Windows auto-start tasks removed.');
  console.log('Your configurations have been safely backed up in the "backups/" directory.');
}

function doRestartPingFix() {
  console.log('\n[INFO] Restarting Service & Optimizing Database Latency...');

  if (process.platform === 'win32') {
    console.log('Flushing Windows DNS Cache...');
    runCmd('ipconfig /flushdns');
  }

  console.log('Restarting PM2 sayan-api service...');
  if (!startOrReloadPm2()) {
    process.exitCode = 1;
    return false;
  }

  console.log('\n[OK] Service restarted and memory refreshed!');
  return true;
}

function doAutoStart(portOverride = null) {
  const activePort = normalizePort(portOverride) || getSavedPort(5000);
  console.log(`\n[INFO] Setting up instant Windows Auto-Start after reboot (Port ${activePort})...`);
  ensureDir(PM2_HOME);

  if (process.platform === 'win32') {
    const scriptsDir = path.join(ROOT_DIR, 'scripts');
    ensureDir(scriptsDir);

    const autoStartBat = path.join(scriptsDir, 'sayan-autostart.bat');
    const hiddenVbs = path.join(scriptsDir, 'sayan-autostart-hidden.vbs');
    const nodeDir = path.dirname(process.execPath);

    // Fast boot script: no npm install, no build, checks configured port, starts production server directly
    const fastBatContent = `@echo off
setlocal
cd /d "${ROOT_DIR}"
set "PATH=${nodeDir};%PATH%"
set "PM2_HOME=${PM2_HOME}"
set "PORT=${activePort}"
set "NODE_ENV=production"

if not exist "dist\\server.cjs" (
  echo [Sayan Gateway] dist\\server.cjs missing. Please run install once.
  exit /b 1
)

rem Skip duplicate launch if Port ${activePort} is already listening
netstat -ano | findstr ":${activePort} " | findstr "LISTENING" >nul 2>&1
if %errorlevel% equ 0 (
  exit /b 0
)

set "PM2_CMD="
if exist "node_modules\\.bin\\pm2.cmd" (
  set "PM2_CMD=${ROOT_DIR}\\node_modules\\.bin\\pm2.cmd"
) else (
  where pm2 >nul 2>&1
  if %errorlevel% equ 0 set "PM2_CMD=pm2"
)

if defined PM2_CMD (
  call "%PM2_CMD%" resurrect >nul 2>&1
  call "%PM2_CMD%" describe sayan-api >nul 2>&1
  if %errorlevel% neq 0 (
    call "%PM2_CMD%" start "${ROOT_DIR}\\ecosystem.config.cjs" --update-env
    call "%PM2_CMD%" save --force >nul 2>&1
  )
) else (
  start /b "" node "dist\\server.cjs" --port ${activePort}
)
endlocal
`;

    const vbsContent = `Set WshShell = CreateObject("WScript.Shell")
WshShell.Run """${autoStartBat}""", 0, False
`;

    try {
      fs.writeFileSync(autoStartBat, fastBatContent.replace(/\r?\n/g, '\r\n'), 'utf8');
      fs.writeFileSync(hiddenVbs, vbsContent.replace(/\r?\n/g, '\r\n'), 'utf8');
      console.log(`[OK] Created fast boot runner: ${autoStartBat}`);
    } catch (e) {
      console.error('[ERROR] Failed to write boot runner scripts:', e.message);
      return false;
    }

    // 1) Try System-wide ONSTART Scheduled Task (boots before login when running as Admin)
    const sysTaskCmd = `schtasks /Create /TN "SayanGatewayAutoStart" /TR "\\"${autoStartBat}\\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F`;
    const sysTaskOk = runCmd(sysTaskCmd, { silent: true });
    if (sysTaskOk) {
      console.log('[OK] Registered Windows Boot Task (SayanGatewayAutoStart - starts automatically on power-on before login).');
    } else {
      console.log('[INFO] Could not register SYSTEM boot task (run manager-bot.bat as Administrator for pre-login boot). Registering logon fallback...');
      const logonTaskCmd = `schtasks /Create /TN "SayanGatewayAutoStartLogon" /TR "wscript.exe \\"${hiddenVbs}\\"" /SC ONLOGON /F`;
      runCmd(logonTaskCmd, { silent: true });
    }

    // 2) Also place silent launcher in Windows Startup folder as guaranteed fallback
    const startupFolder = path.join(
      process.env.APPDATA || 'C:\\',
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'Startup'
    );
    ensureDir(startupFolder);
    const shortcutBatPath = path.join(startupFolder, 'sayan-gateway-autostart.bat');
    const startupBatContent = `@echo off\r\nwscript.exe "${hiddenVbs}"\r\n`;
    try {
      fs.writeFileSync(shortcutBatPath, startupBatContent, 'utf8');
      console.log(`[OK] Startup fallback created at: ${shortcutBatPath}`);
    } catch (e) {
      console.warn('[WARNING] Could not write Startup folder fallback:', e.message);
    }

    console.log('[OK] Sayan Gateway is configured to start automatically and instantly on Windows reboot without re-installation.');
    return true;
  } else {
    const pm2 = getPm2Bin();
    runCmd(`${pm2} startup`, { silent: true });
    runCmd(`${pm2} save --force`, { silent: true });
    return true;
  }
}

// CLI Command Parser
(async () => {
  const action = process.argv[2];
  const args = process.argv.slice(3);
  const noRestart = args.includes('--no-restart');
  let param = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--port' || a === '-p') {
      i++;
      continue;
    }
    if (a.startsWith('--')) continue;
    if (!param) param = a;
  }

  switch (action) {
    case 'backup':
      doBackup('manual_cli');
      break;
    case 'restore':
      doRestore();
      break;
    case 'install':
      await doInstall();
      break;
    case 'set-admin':
      await promptAndSaveAdminCredentials(true);
      break;
    case 'set-port': {
      const explicit = normalizePort(param) || parsePortFromArgv();
      const targetPort = explicit || (await promptForPort(getSavedPort(5000)));
      if (explicit) savePortConfig(explicit);
      if (!noRestart) {
        startOrReloadPm2(targetPort);
        doAutoStart(targetPort);
      }
      break;
    }
    case 'update':
      await doUpdate(param, noRestart);
      break;
    case 'uninstall':
      doUninstall();
      break;
    case 'restart':
      doRestartPingFix();
      break;
    case 'autostart':
      doAutoStart();
      break;
    default:
      console.log(`
Usage: node scripts/manager_cli.cjs <command> [param] [--port=<1-65535>]

Commands:
  backup      - Back up configuration & storage
  restore     - Restore from latest backup
  install     - Install, choose custom port, configure admin login, build, start & enable Windows auto-start
  set-admin   - Set or reset admin username & password
  set-port    - Change app TCP port, update PM2 & auto-start, and restart
  update      - Auto-backup, pull from GitHub, preserve/set port, rebuild & restart
  uninstall   - Auto-backup and remove PM2 & auto-start services
  restart     - Flush DNS and restart PM2 service
  autostart   - Register instant auto-start on Windows reboot
`);
  }
})();

const fs = require('fs');
const axios = require('axios');

const envFile = '.env.local';
const targetUrl = 'https://movix.fun';
const timeoutMs = 8000;

function loadProxies() {
  if (!fs.existsSync(envFile)) {
    throw new Error(`Fichier introuvable: ${envFile}`);
  }

  const content = fs.readFileSync(envFile, 'utf8');
  const match = content.match(/OUTBOUND_PROXY_URLS=(.*)/);
  if (!match) {
    throw new Error('OUTBOUND_PROXY_URLS introuvable dans .env.local');
  }

  return match[1]
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .filter((value) => /^https?:\/\//i.test(value));
}

function parseProxy(proxyUrl) {
  const parsed = new URL(proxyUrl);
  return {
    protocol: parsed.protocol.replace(':', ''),
    host: parsed.hostname,
    port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
  };
}

async function testProxy(proxyUrl) {
  const parsed = parseProxy(proxyUrl);

  try {
    const start = Date.now();
    const response = await axios.get(targetUrl, {
      proxy: {
        protocol: parsed.protocol,
        host: parsed.host,
        port: parsed.port,
      },
      timeout: timeoutMs,
      validateStatus: () => true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
    });

    return {
      proxy: proxyUrl,
      ok: response.status >= 200 && response.status < 500,
      status: response.status,
      ms: Date.now() - start,
    };
  } catch (error) {
    return {
      proxy: proxyUrl,
      ok: false,
      status: 'ERROR',
      error: error.code || error.message,
    };
  }
}

async function main() {
  const proxies = loadProxies();
  console.log(`Vérification de ${proxies.length} proxies vers ${targetUrl}`);

  const results = [];
  for (const proxy of proxies) {
    const result = await testProxy(proxy);
    results.push(result);
    if (result.ok) {
      console.log(`OK  ${result.proxy} -> ${result.status} (${result.ms} ms)`);
    } else {
      console.log(`BAD ${result.proxy} -> ${result.status} ${result.error || ''}`);
    }
  }

  const valid = results.filter((r) => r.ok).map((r) => r.proxy);
  console.log('\n--- PROXIES VALIDES ---');
  if (valid.length) {
    console.log(valid.join(','));
  } else {
    console.log('Aucun proxy valide');
  }

  fs.writeFileSync('.env.local.valid', valid.join(',') + (valid.length ? '\n' : ''), 'utf8');
  console.log('\nListe sauvegardée dans .env.local.valid');
}

main().catch((error) => {
  console.error('Erreur globale:', error.message);
  process.exit(1);
});

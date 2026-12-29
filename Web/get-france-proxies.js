// get-france-proxies.js
const fs = require("fs");

const API_URL =
  "https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&country=FR&protocol=http&proxy_format=protocolipport&format=text";

async function main() {
  try {
    const response = await fetch(API_URL, {
      headers: {
        "User-Agent": "Mozilla/5.0",
      },
      timeout: 20000,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const text = await response.text();

    const proxies = [...new Set(
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => line.startsWith("http://") || line.startsWith("https://"))
    )];

    const selected = proxies.slice(0, 10);

    if (!selected.length) {
      throw new Error("Aucun proxy France trouvé.");
    }

    const envLine = `OUTBOUND_PROXY_URLS=${selected.join(",")}`;

    console.log(envLine);

    fs.writeFileSync(".env.local", `${envLine}\n`, { flag: "w" });
    console.log("\n✅ Fichier .env.local créé avec les proxies France.");
  } catch (error) {
    console.error("Erreur:", error.message);
    process.exit(1);
  }
}

main();
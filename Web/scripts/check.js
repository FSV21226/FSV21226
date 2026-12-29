const { readFileSync, readdirSync, statSync } = require("fs");
const { join, relative } = require("path");
const { spawnSync } = require("child_process");
const { Script } = require("vm");
const cheerio = require("cheerio");

const racine = join(__dirname, "..");
const exclus = new Set([
  "node_modules",
  ".git",
  ".metadata",
  ".buildResult",
  ".build",
  ".package",
  ".sign",
  "dist",
]);

function fichiersJavaScript(dossier) {
  return readdirSync(dossier).flatMap((nom) => {
    if (exclus.has(nom)) return [];
    const chemin = join(dossier, nom);
    return statSync(chemin).isDirectory()
      ? fichiersJavaScript(chemin)
      : chemin.endsWith(".js")
        ? [chemin]
        : [];
  });
}

let erreurs = 0;
for (const fichier of fichiersJavaScript(racine)) {
  const resultat = spawnSync(process.execPath, ["--check", fichier], {
    encoding: "utf8",
  });
  if (resultat.status !== 0) {
    erreurs += 1;
    process.stderr.write(`${relative(racine, fichier)}\n${resultat.stderr}`);
  }
}
for (const nom of readdirSync(racine).filter((fichier) =>
  fichier.endsWith(".html"),
)) {
  const chemin = join(racine, nom);
  const $ = cheerio.load(readFileSync(chemin, "utf8"));
  $("script:not([src])").each((index, element) => {
    const type = String($(element).attr("type") || "").toLowerCase();
    if (type && type !== "text/javascript") return;
    try {
      new Script($(element).html() || "", {
        filename: `${nom}:script-${index + 1}`,
      });
    } catch (erreur) {
      erreurs += 1;
      process.stderr.write(`${erreur.stack}\n`);
    }
  });
}
if (erreurs) process.exit(1);
console.log("Tous les fichiers JavaScript sont valides.");

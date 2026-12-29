const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function validateCatalog(value) {
  if (!value || !Array.isArray(value.series) || !Array.isArray(value.commentaires)) {
    throw new Error('Catalogue local invalide: series et commentaires doivent être des tableaux');
  }
  const ids = new Set();
  for (const item of value.series) {
    if (!item.id || !item.titre || ids.has(String(item.id))) throw new Error('Catalogue local invalide: titre ou identifiant manquant/dupliqué');
    ids.add(String(item.id));
  }
  return value;
}

function createLocalCatalog(file) {
  return {
    read() {
      // Une erreur de lecture ne doit jamais transformer le catalogue en liste vide.
      return validateCatalog(JSON.parse(fs.readFileSync(file, 'utf8')));
    },
    write(value) {
      validateCatalog(value);
      const temp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomUUID()}.tmp`);
      try {
        fs.writeFileSync(temp, serializeCatalog(value), { flag: 'wx' });
        fs.renameSync(temp, file);
      } finally {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
      }
    },
  };
}

// Une fiche par ligne : les épisodes ne font pas gonfler le fichier par indentation.
function serializeCatalog(value) {
  const { series, ...rest } = value;
  return '{\n"series":[\n' + series.map(item => JSON.stringify(item)).join(',\n') +
    '\n],\n' + JSON.stringify(rest).slice(1, -1) + '\n}\n';
}

module.exports = { createLocalCatalog, validateCatalog, serializeCatalog };

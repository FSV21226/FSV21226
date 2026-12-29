const URL_PUB_PROPELLERADS = "https://omg10.com/4/11637423";

function afficherGatePub(idContenu, onValide) {
  const cle = `adgate_v4_${idContenu}`;
  if (sessionStorage.getItem(cle) === "valide") {
    onValide();
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "ad-gate-overlay";
  overlay.innerHTML = `
    <div class="ad-gate-box">
      <h2>Juste une petite étape avant de lancer la vidéo…</h2>
      <p>Clique sur le bouton ci-dessous, une fenêtre va s'ouvrir. Tu peux la fermer dès qu'elle apparaît.</p>
      <button type="button" class="ad-gate-btn" id="ad-gate-btn">Voir une publicité</button>
    </div>
  `;
  document.body.appendChild(overlay);

  const bouton = overlay.querySelector("#ad-gate-btn");
  let pubOuverte = false;

  bouton.addEventListener("click", () => {
    if (!pubOuverte) {
      window.open(URL_PUB_PROPELLERADS, "_blank", "noopener,noreferrer");
      pubOuverte = true;
      overlay.querySelector("h2").textContent = "Merci pour ton aide ! 🙏";
      overlay.querySelector("p").textContent = "Clique à nouveau pour lancer la vidéo.";
      bouton.textContent = "Lecture";
    } else {
      sessionStorage.setItem(cle, "valide");
      overlay.remove();
      onValide();
    }
  });
}

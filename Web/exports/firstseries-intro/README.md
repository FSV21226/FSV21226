# FirstSeries — intro

Intro de 5 secondes, 1920 × 1080, 30 images/s. MP4 H.264 avec son AAC stéréo et démarrage rapide pour le Web.

Le logo vectoriel et la palette du site sont repris : fond #0b1016, cyan #36d6eb, blanc #f4f6f8. Animation géométrique sans image générée, signature sonore synthétisée spécialement pour cette intro, sans échantillon musical externe.

Le fichier `FirstSeries-intro-1080p.mp4` est prêt à être placé avant une vidéo. Le fichier `signature.wav` contient le son séparé. L'intégration automatique au lecteur du site n'est pas incluse.

Reproduction depuis la racine du projet : `node scripts/render-brand-intro.cjs --audio-only`, puis `python scripts/render-brand-intro.py` (Pillow, NumPy, police Arial de Windows et FFmpeg dans le PATH).
